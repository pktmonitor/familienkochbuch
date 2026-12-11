# ADR-004: Ende-zu-Ende-Verschlüsselung, Schlüsselkapselung, Gerätewiderruf und Rotation

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 4) und `docs/06_PRIVACY_SECURITY.md`

## Kontext
Obwohl alle Datenübertragungen ausschließlich im lokalen WLAN bleiben, können Heim- oder Gäste-WLANs weitere Endgeräte (Smart-TV, Gäste, Nachbarn) enthalten. Zudem können Familiengeräte verloren gehen, verkauft oder ersetzt werden. Gleichzeitig gelten die bestehenden Regeln für `AndroidKeyStore`, `MediaVaultPlugin` und `SQLCipher` weiter.

## Entscheidung
1. **Strikte Schlüsseltrennung (vier getrennte Ebenen):**
   - **Geräte-Identitätsschlüssel (`AndroidKeyStore`, EC P-256 `secp256r1`):** Nicht exportierbar, lokal auf dem jeweiligen Gerät erzeugt (`PURPOSE_SIGN | PURPOSE_VERIFY`), Grundlage für mTLS-Client-/Serverzertifikate (SPKI-Pinning) und signierte Mitgliedschafts-Events. (EC P-256 statt Ed25519/X25519 gewählt, weil Ed25519/X25519 im `AndroidKeyStore` erst ab API 31/33 verfügbar sind, die App aber aktuell `minSdkVersion 24` nutzt.)
   - **Gruppen-Epochenschlüssel (`GroupEpochKey`, AES-256-GCM):** Zufälliger 256-Bit-Gruppenschlüssel je Epoche, lokal mittels `AndroidKeyStore`-Wrapping-Key geschützt gespeichert, für E2E-Verschlüsselung bzw. kryptografische Epochen-Durchsetzung bei Replikation.
   - **Datenbankschlüssel (SQLCipher):** Bleibt lokal pro Gerät. *Voraussetzung vor Phase 4:* Bereinigung der bestehenden Initialisierungslücke in `DatabaseService` (produktive Key-Erzeugung/Speicherung außerhalb des reinen Prototyps).
   - **Mediendateischlüssel (`MediaVaultPlugin`):** Gerätespezifisch in `AndroidKeyStore`, **niemals exportiert**. Medien werden über die mTLS-Session übertragen, per SHA-256 geprüft und auf dem Empfänger neu mit dessen lokalem Keystore-Schlüssel im `MediaVaultPlugin` abgelegt.
2. **Kein System-CA-Vertrauen:** Der mTLS-`X509TrustManager` vertraut ausschließlich aktiven `spkiSha256`-Einträgen aus dem replizierten `sync_devices`-Register (oder im aktiven QR-Beitritt `senderSpkiSha256`).
3. **Gerätewiderruf & Schlüsselrotation:**
   - Ein Widerruf markiert das Zielgerät im replizierten Register dauerhaft als `revoked` (Tombstone mit `epoch = current + 1` und Signatur des widerrufenden aktiven Geräts), schließt offene Verbindungen sofort und entfernt den `spkiSha256`-Eintrag aus der lokalen mTLS-Allowlist.
   - Das widerrufende Gerät erzeugt sofort einen neuen `GroupEpochKey(epoch+1)` und verteilt ihn direkt an alle übrigen aktiven Geräte.
   - Da TLS 1.3 ECDHE-Vorwärtssicherheit bietet und das widerrufene Gerät den neuen Epochenschlüssel nicht erhält, ist zukünftige Sync-Teilnahme ausgeschlossen.

## Betrachtete Alternativen
- **Weitergabe des lokalen `MediaVaultPlugin`- oder SQLCipher-Schlüssels an andere Geräte:** Verworfen; verletzt das Keystore-Nicht-Export-Prinzip und vermischt Gerätesicherheit mit Gruppensynchronisierung.
- **Widerruf ohne Schlüsselrotation (reine Sperrliste):** Schwächer bei noch nicht überall synchronisierten Geräten; Kombination aus signiertem Widerrufs-Tombstone + Epochen-Schlüsselrotation verhindert Re-Integration zuverlässig.

## Konsequenzen
- **Positiv:** Verlust eines Geräts erfordert keinen Komplett-Reset der übrigen Familiengeräte; keine System-CA-Abhängigkeit; kompatibel mit `AndroidKeyStore` ab API 24.
- **Negativ / Risiko:** Falls ein Gerät offline war, während es widerrufen wurde, und ein anderes ebenfalls lange offline gewesenes Gerät vor Erhalt des Widerrufs noch kurz mit ihm im WLAN spricht, akzeptiert es bis zum ersten Kontakt mit einem aktualisierten Peer die alte Epoche (typisches Problem dezentraler Offline-Systeme; durch schnelle Gossip-Verbreitung der signierten Widerrufs-Tombstones minimiert).
