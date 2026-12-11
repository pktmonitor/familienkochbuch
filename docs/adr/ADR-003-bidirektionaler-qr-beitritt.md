# ADR-003: Bidirektionaler QR-Code-Beitritt (Variante A & B) über einheitliches Pairing-Protokoll

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 2 & 6.2)

## Kontext
Neue Familiengeräte müssen flexibel im selben Raum hinzugefügt werden können:
- **Variante A:** Ein bestehendes Familiengerät zeigt einen Einladungs-QR-Code; das neue Gerät scannt ihn.
- **Variante B:** Ein neues Gerät zeigt einen Beitritts-QR-Code; ein bestehendes Familiengerät scannt ihn.

Dabei dürfen über den QR-Code niemals langfristige private Schlüssel, Gruppen-Epochenschlüssel oder der lokale SQLCipher-Datenbankschlüssel übertragen werden.

## Entscheidung
1. **Einheitliche Zustandsmaschine (`PairingSession`):** Beide Varianten nutzen dieselbe kryptografische Session-Logik; nur der `mode` (`'invite'` vs. `'join'`) sowie die Richtung des initialen Scans unterscheiden sich.
2. **Kompaktes QR-Format (`fkpair://v1/...` / JSON bis ~350 Bytes):** Enthält ausschließlich Version, `mode`, `sessionId` (UUIDv4), optional `groupId` (nur bei `'invite'`), `senderDeviceId`, `senderName`, `senderSpkiSha256`, ephemeren P-256-ECDH-Public-Key (`ephPubKeyB64`), Einmalgeheimnis `pairingSecretB64` (128 Bit Zufall), lokalen `hostHint` + `port` sowie `expiresAtMs`.
3. **Kurze Lebensdauer & Einmalverwendung:** Jede `PairingSession` ist maximal **120 Sekunden** gültig, erlaubt genau **einen** erfolgreichen Abschluss und löscht danach sofort Listener, `sessionId` und ephemere ECDH-Schlüssel aus dem Arbeitsspeicher.
4. **Aktive Bestätigung mit SAS-Prüfcode:** Nach TLS-Verbindungsaufbau (gepinnt gegen `senderSpkiSha256`) leiten beide Seiten aus `HKDF(ECDH(eph_A, eph_N) || pairingSecret)` einen 6-stelligen bzw. 4-Wort-SAS-Code ab. Erst nach expliziter Bestätigung auf dem bestehenden Familiengerät A werden `sync_devices` signiert und `groupId`, aktive Vertrauensliste sowie `GroupEpochKey` verschlüsselt an Gerät N übergeben.
5. **Sauberer Abbruch:** Bei „Abbrechen“, Timeout, ungültigem Proof oder WLAN-Verlust vor Bestätigung speichert Gerät N keine Gruppenzugehörigkeit; Gerät A speichert keinen Geräteeintrag.
6. **Offline-QR-Bibliotheken:** Kein Cloud-Dienst, keine Google-Play-Services-ML-Kit-Downloads; vor Implementierung Evaluation von z. B. rein lokalem `CameraX` + `com.google.zxing:core` (Scan) und leichtgewichtiger Offline-QR-Erzeugung (`qrcode` / `zxing`).

## Betrachtete Alternativen
- **Zwei getrennte Protokolle für Variante A und B:** Verworfen wegen höherer Fehleranfälligkeit und doppeltem Testaufwand.
- **Statischer Gruppen-QR-Code ohne Ablaufzeit:** Verworfen, da abfotografierte QR-Codes zeitlich unbegrenzt Beitritte ermöglichen würden.
- **Übertragung von Klartext-Passphrasen ohne Bestätigungsdialog am Bestandsgerät:** Verworfen wegen Risiko unbemerkten Mitschnitts im Raum oder MITM im WLAN.

## Konsequenzen
- **Positiv:** Hohe Bedienflexibilität im Alltag (auch falls ein Gerät defekten Kamerasensor oder kleinen Bildschirm hat) bei einheitlicher Sicherheitsgarantie; keine Geheimnisse im QR-Code.
- **Negativ / Aufwand:** Nutzer muss beim Hinzufügen einmalig den kurzen SAS-Code vergleichen und am Bestandsgerät bestätigen.
