# 14 – Technisches Gesamtkonzept: Dezentrale Familien-Synchronisierung und gemeinsame Essens-Timer

> **Status:** Implementierung in TypeScript/Vue und nativem Android-Java abgeschlossen (Phasen 4–12). Automatisierte Integrations- und Sicherheitstests laufen unter Vitest/sql.js; **reale Zwei-Geräte-Android-Tests und nativer Gradle-Build stehen auf Zielhardware noch aus.**  
> **Grundentscheidung:** Das Familienkochbuch bleibt eine lokale Android-App (offline-first). Kommunikation findet ausschließlich direkt zwischen autorisierten Familiengeräten innerhalb desselben lokalen WLANs statt – ohne Cloudserver, ohne Relay-Server, ohne Konten, ohne externe APIs und ohne Übertragung über Mobilfunk.

---

## 1. Gerätearchitektur

### 1.1 Grundmodell (Mesh-Peer-to-Peer ohne Serverrolle)
- **Eigenständiges Gerät:** Jedes Smartphone besitzt eine eigene lokale SQLCipher-Datenbank (`familienkochbuch`), einen eigenen privaten `MediaVaultPlugin`-Ordner (`noBackupFilesDir/recipe_media/`) und eigene `AndroidKeyStore`-Schlüssel. Alle Funktionen (Rezepte, Planung, Shuffle, Historie, Vorrat, Timer) funktionieren auch ohne WLAN vollständig offline.
- **Gruppengründung:** Das erste Gerät erstellt eine neue Familiengruppe (`group_id`: UUIDv4, initialer Gruppenzustand `epoch = 1`) und wird zunächst das erste Verwaltungs- und Vertrauensankergerät.
- **Gleichberechtigte Peers:** Jedes über QR aufgenommene Gerät erhält eigene Schreib-, Lese-, Sync- und Timer-Rechte sowie eine eigene kryptografische Geräteidentität. Das ursprüngliche Gründungsgerät muss danach **nicht** dauerhaft erreichbar oder eingeschaltet sein: Gerät B und Gerät C synchronisieren direkt miteinander, sobald sie gemeinsam im selben WLAN sind.
- **Geräteidentität:** Jedes Gerät erzeugt bei Erstaktivierung der Sync-Funktion lokal ein nicht exportierbares Schlüsselpaar im `AndroidKeyStore` (ECDSA / ECDH P-256, `secp256r1`). Der SHA-256-Fingerprint der öffentlichen SubjectPublicKeyInfo (`device_fingerprint`) dient zusammen mit einer eindeutigen `device_id` (UUIDv4) und einem benutzerlesbaren Gerätenamen (z. B. „Mamas Handy“, „Tablet Küche“) als unverwechselbare Geräteidentität.

### 1.2 Gruppenzugehörigkeit ohne Abhängigkeit vom Hauptgerät
- Die Mitgliedschaft der Familiengruppe wird als **signiertes, repliziertes Geräteregister (`sync_devices`)** innerhalb der Datenbank (bzw. signierten Gruppenzustands-Events `sync_membership_events`) geführt.
- Jedes autorisierte aktive Gerät (`status = 'active'`) besitzt ein eigenes Gerätekonto im Register und kennt den öffentlichen SPKI-Fingerprint aller anderen aktiven und widerrufenen Geräte (`status = 'revoked'`).
- Da alle autorisierten Geräte die Mitgliedschaftsliste und die Signaturkette lokal replizieren, prüft beim direkten Abgleich B ↔ C jedes Gerät lokal anhand seiner replizierten Vertrauensliste, ob der Peer aktiv autorisiert ist – ohne Rückfrage beim Gründungsgerät A.

---

## 2. QR-Code-Beitritt (Variante A & B über einheitliches Protokoll)

Beide Richtungen nutzen exakt dieselbe kryptografische Zustandsmaschine (`PairingSession`). Der QR-Code dient ausschließlich als **vertrauenswürdiger Out-of-Band-Bootstrap** (optische Sichtweite im selben Raum) und enthält **niemals** dauerhafte private Schlüssel, Gruppen-Epochenschlüssel oder den SQLCipher-Datenbankschlüssel.

### 2.1 Format des QR-Codes
Kompaktes, versioniertes JSON/URI-Format (`fkpair://v1/<base64url(payload)>` oder direktes JSON bis ca. 350 Bytes, damit auch ältere Smartphone-Kameras stabil scannen):

```json
{
  "v": 1,
  "mode": "invite",
  "sessionId": "6f2a2d18-9d2a-4d6f-9c83-3b5c1a9f0e11",
  "groupId": "a9c8f11e-7a4b-4b64-9a43-1c7e4f8c2102",
  "senderDeviceId": "1c0d98ef-...",
  "senderName": "Kuechen-Tablet",
  "senderSpkiSha256": "<hex-sha256>",
  "senderPublicKeyB64": "<base64-SPKI-P256>",
  "ephPubKeyB64": "<base64-SPKI-P256>",
  "pairingSecretB64": "<base64-128bit-random>",
  "hostHint": "192.168.178.42",
  "port": 41891,
  "expiresAtMs": 1796800120000
}
```

- **`mode`**: `'invite'` (Variante A: Bestandsgerät zeigt QR) oder `'join'` (Variante B: neues Gerät zeigt QR; `groupId` ist dort leer/`null`).
- **`pairingSecretB64`**: zufälliges 128-Bit-Einmalgeheimnis (nur für diesen einen Handshake gültig).
- **`ephPubKeyB64`**: öffentlicher Teil eines kurzlebigen ECDH-P-256-Schlüsselpaars (nur im RAM der aktiven `PairingSession`, niemals auf Platte persistiert).
- **`senderSpkiSha256`**: SHA-256-Hash des dauerhaften öffentlichen Geräteschlüssels (zur Bindung der mTLS-Identität im Handshake).
- **`hostHint` & `port`**: aktuelle lokale WLAN-IP + temporärer Pairing-Port als schneller Direkteinstieg; alternativ Discovery über mDNS (`_famkochbuch._tcp.`) mit Filter auf `sessionId`.
- **`expiresAtMs`**: kurze Gültigkeitsdauer (**120 Sekunden**).

### 2.2 Lebensdauer und Einmalverwendung
1. Jede `PairingSession` hat eine maximale TTL von **120 Sekunden** und akzeptiert genau **einen** erfolgreichen Abschluss.
2. Nach erfolgreichem Abschluss, manuellem Abbruch, Zeitablauf oder ungültigem Beweis wird die `sessionId` sofort entwertet, der temporäre Pairing-Socket geschlossen und das ephemere ECDH-Schlüsselpaar aus dem Arbeitsspeicher gelöscht.
3. Ein bereits verwendeter oder abgelaufener QR-Code wird von beiden Seiten mit Fehlermeldung abgewiesen.

### 2.3 Gemeinsamer sicherer Beitrittsprozess (Variante A & B)
- **Variante A (Bestandsgerät zeigt QR):**
  1. Bestandsgerät A startet `PairingSession(mode = 'invite')`, öffnet temporären TLS-1.3-Listener auf WLAN-Schnittstelle und zeigt den QR-Code.
  2. Neues Gerät N scannt QR-Code, prüft Gültigkeit und baut eine TLS-Verbindung direkt zur WLAN-IP/Port von A (oder via NSD `sessionId`) auf; N prüft dabei das TLS-Serverzertifikat gegen `senderSpkiSha256` aus dem QR-Code (Schutz vor fremdem Server im WLAN).
  3. N sendet seine Geräteidentität (`deviceId`, `deviceName`, `spkiSha256`, `ephPubKey_N`) + HMAC-Beweis über `pairingSecret` + Transcript.
  4. Auf **Gerät A** erscheint ein ausdrücklicher Bestätigungsdialog mit Gerätename + 6-stelligem/4-Wort-Prüfcode (SAS aus `HKDF(ECDH(eph_A, eph_N) || pairingSecret)`), den auch Gerät N anzeigt.
  5. Erst nach aktiver Bestätigung durch den Nutzer auf Gerät A signiert A den Aufnahme-Eintrag (`sync_devices`), überträgt die aktuelle Gruppen-Mitgliedschaftsliste sowie den aktuellen Gruppen-Epochenschlüssel verschlüsselt im Kanal und startet die initiale Vollsynchronisierung.
- **Variante B (Neues Gerät zeigt QR):**
  1. Neues Gerät N (noch ohne Gruppe) startet `PairingSession(mode = 'join')`, öffnet temporären TLS-1.3-Listener auf seiner WLAN-Schnittstelle und zeigt seinen QR-Code.
  2. Bestandsgerät A scannt den QR-Code von N, prüft `expiresAtMs` und baut eine TLS-Verbindung zu N auf (Zertifikat von N gegen `senderSpkiSha256` aus QR gepinnt).
  3. Beide führen denselben ECDH + `pairingSecret` + SAS-Prüfcode-Handshake durch.
  4. Auf **Gerät A** (dem bereits autorisierten Gerät) bestätigt der Nutzer die Aufnahme explizit („Gerät *XYZ* in Familiengruppe aufnehmen?“).
  5. Gerät A trägt N in das signierte Geräteregister ein, übergibt Gruppen-ID, aktives Geräteregister und aktuellen Epochenschlüssel über die bestehende verschlüsselte Session an N und stößt den Initialabgleich an.

### 2.4 Abbruch und Widerruf
- **Abgebrochene Beitritte:** Scheitert der Handshake vor der finalen Bestätigung (oder tippt der Nutzer auf „Abbrechen“ / Timeout / WLAN-Verlust), wird auf dem neuen Gerät N **keine** Gruppenzugehörigkeit gespeichert und alle Zwischenartefakte verworfen; auf Gerät A wird kein Eintrag in `sync_devices` persistiert.
- **Widerruf von Geräten (`Gerätewiderruf`):**
  - Jedes aktive Gerät kann (nach ausdrücklicher Bestätigungsabfrage in den Sync-Einstellungen) ein anderes Gerät dauerhaft widerrufen (`status = 'revoked'`, `revoked_at`, `revoked_by_device_id`, `epoch = current_epoch + 1`).
  - Eine bestehende TCP/TLS-Verbindung zu diesem Gerät wird sofort geschlossen; seine `spkiSha256` fliegt aus der TLS-TrustManager-Allowlist.
  - Die verbleibenden aktiven Geräte erhalten das Widerrufs-Event bei nächster Erreichbarkeit (Tombstone bleibt dauerhaft im Register, damit ein veraltetes Gerät nicht re-aktiviert wird) und rotieren automatisch den Gruppen-Epochenschlüssel (siehe Abschnitt 4.4).

---

## 3. Netzwerkarchitektur (ausschließlich lokales WLAN)

### 3.1 Technische Bausteine auf Android
1. **Netzwerkbindung an WLAN (`ConnectivityManager` + `NetworkCapabilities`):**
   - Vor jedem Öffnen eines Listening-Sockets und vor jedem ausgehenden Verbindungsaufbau prüft der native Netzwerkdienst, ob ein aktives Netzwerk mit `NetworkCapabilities.TRANSPORT_WIFI` vorliegt.
   - Über `Network.bindSocket(socket)` (bzw. `SocketFactory` des Wi-Fi-`Network`-Objekts) wird jeder Socket **hart an die WLAN-Schnittstelle gebunden**. Selbst bei aktivem Mobilfunk und WLAN ohne Internetzugang routet Android dadurch niemals über `TRANSPORT_CELLULAR`.
   - Zusätzliche Zieladress-Prüfung (Defense-in-Depth): Es werden ausschließlich lokale RFC1918-IPv4- (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) oder Link-Local-/ULA-IPv6-Adressen (`fe80::/10`, `fc00::/7`) im eigenen WLAN-Subnetz akzeptiert; öffentliche IPs werden vor `connect()` verworfen.
2. **Lokale Dienstsuche (`Android NsdManager` / mDNS):**
   - Diensttyp: `_famkochbuch._tcp.` in der lokalen Domain `local.`.
   - Service-Name enthält anonymisierte Kurzkennung (keine Klartext-Rezeptnamen oder persönliche Daten in mDNS-TXT-Records!), TXT-Felder nur technische Meta-Infos (`v=1`, `gid=<shortGroupHash>`, `did=<deviceIdPrefix>`, `mode=sync|pair`, `epoch=<int>`).
   - **Hinweis zu Android-API-Unterschieden:** `NsdManager.resolveService()` ist ab API 34 deprecated und auf API < 34 global serialisiert (nur ein gleichzeitiges Resolve, sonst `FAILURE_ALREADY_ACTIVE`). Der native `NsdManager`-Wrapper muss daher eine interne Resolve-Queue (für API 24–33) bzw. `registerServiceInfoCallback` (ab API 34) kapseln.
   - `WifiManager.MulticastLock` wird **nur** während aktiver Peer-Suche angefordert und nach Abschluss/App-Hintergrund wieder freigegeben (Akkuschonung).
   - Fallback für Router mit eingeschränktem mDNS: optionale Anzeige/Eingabe der lokalen WLAN-IPv4-Adresse + Port im selben Subnetz.
3. **Direkte TCP-Verbindungen + TLS 1.3 (mTLS):**
   - Protokoll: binäres Frame-Protokoll (Längenpräfix + Typ + JSON/CBOR-Header + Payload) über direktes **TCP + TLS 1.3**.
   - Gegenseitige Authentifizierung (`SSLServerSocket.setNeedClientAuth(true)`): Sowohl Server- als auch Client-Seite präsentieren ihr im `AndroidKeyStore` verankertes X.509-Gerätezertifikat.
   - **Wichtige Plattform-Einschränkung (`minSdkVersion = 24`):** Laut `app/android/variables.gradle` liegt `minSdkVersion` aktuell bei `24` (Android 7.0). Die integrierte Android-JSSE-Plattform unterstützt **TLS 1.3 erst ab API 29 (Android 10)**. Auf API 24–28 wäre ohne Zusatzprovider nur TLS 1.2 verfügbar (siehe Abschnitt 8 & ADR-002).

### 3.2 Netzwerkdiagramm

```mermaid
flowchart TB
    subgraph WLAN["Lokales Heim-WLAN (RFC1918 / ULA, kein Internet erforderlich)"]
        direction LR
        subgraph A["Gerät A (z. B. Tablet Küche)"]
            A_NSD["NsdManager\n_famkochbuch._tcp."]
            A_TLS["TLS 1.3 mTLS\nServer/Client (Wi-Fi Network bound)"]
        end
        subgraph B["Gerät B (Smartphone)"]
            B_NSD["NsdManager\n_famkochbuch._tcp."]
            B_TLS["TLS 1.3 mTLS\nServer/Client (Wi-Fi Network bound)"]
        end
        subgraph C["Gerät C (Smartphone)"]
            C_NSD["NsdManager\n_famkochbuch._tcp."]
            C_TLS["TLS 1.3 mTLS\nServer/Client (Wi-Fi Network bound)"]
        end

        A_NSD <-. "mDNS (UDP 5353)" .-> B_NSD
        B_NSD <-. "mDNS (UDP 5353)" .-> C_NSD
        A_TLS <== "E2E TLS 1.3 mTLS\n(TCP direkt im LAN)" ==> B_TLS
        B_TLS <== "E2E TLS 1.3 mTLS\n(TCP direkt im LAN)" ==> C_TLS
        A_TLS <== "E2E TLS 1.3 mTLS\n(TCP direkt im LAN)" ==> C_TLS
    end

    CELL["Mobilfunknetz\n(TRANSPORT_CELLULAR)"] -. "GESPERRT (Socket an Wi-Fi gebunden)" .-x WLAN
    CLOUD["Internet / Cloud / Relay"] -. "VERBOTEN (Adressfilter + keine Server)" .-x WLAN
```

---

## 4. Verschlüsselung und Sicherheits-/Bedrohungsmodell

### 4.1 Schlüsselarchitektur und `AndroidKeyStore`
Auf jedem Smartphone bleiben vier Schlüsselkategorien streng getrennt:
1. **Geräte-Identitätsschlüssel (neu, `AndroidKeyStore`):**
   - Alias `de.familienkochbuch.app.sync.identity.v1`
   - Typ: **EC P-256 (`KeyProperties.KEY_ALGORITHM_EC`, `secp256r1`)**, nicht exportierbar (`AndroidKeyStore`), Zwecke `PURPOSE_SIGN | PURPOSE_VERIFY` (ECDSA SHA-256) und zugehöriges selbstsigniertes X.509-Zertifikat für die TLS-1.3-mTLS-Authentifizierung.
2. **Gruppen-Epochenschlüssel (`GroupEpochKey`, AES-256-GCM):**
   - Erzeugt per `SecureRandom` (256 Bit), ausschließlich lokal durch den `AndroidKeyStore`-Wrapping-Schlüssel (`de.familienkochbuch.app.sync.wrap.v1`, AES-256-GCM) geschützt abgelegt.
   - Dient als zusätzliche Ende-zu-Ende-Anwendungsschicht für Sync-Objekte bzw. als kryptografische Epochen-Schranke beim Gerätewiderruf.
3. **Datenbankschlüssel (SQLCipher, bestehend):**
   - Verwaltet durch `@capacitor-community/sqlite` (`androidIsEncryption: true`). *Hinweis aus Phase-1-Befund:* Die produktive Schlüsselanlage in `DatabaseService` (Ergänzung zur bisherigen Prototyp-Logik) muss vor Sync-Implementierung abgesichert werden.
4. **Mediendateischlüssel (`MediaVaultPlugin`, bestehend):**
   - Alias `de.familienkochbuch.app.media.aesgcm.v1` in `AndroidKeyStore`, **gerätespezifisch und niemals exportiert**. Bilder werden im Transport über die TLS-1.3-mTLS-Verbindung übertragen, per SHA-256 geprüft und auf dem Zielgerät direkt über `MediaVaultPlugin` mit dessen eigenem Keystore-Schlüssel verschlüsselt abgelegt.

### 4.2 Authentifizierter Verbindungsaufbau & E2E-Schutz
- **Transportebene:** TLS 1.3 (`TLS_AES_256_GCM_SHA384` / `TLS_CHACHA20_POLY1305_SHA256`) mit erzwingender Client-Authentifizierung (`needClientAuth = true`). Der eigene `X509TrustManager` akzeptiert **keine** öffentlichen System-CAs, sondern prüft das Peer-Zertifikat strikt gegen:
  1. den SHA-256-Fingerprint (`spkiSha256`) aus dem replizierten, signierten `sync_devices`-Register (`status = 'active'`), oder
  2. bei laufendem QR-Beitritt gegen `senderSpkiSha256` aus dem gescannten QR-Code.
- **Anwendungsebene (Session-Verifikation):** Nach TLS-Handshake tauschen beide Peers eine signierte Session-Bestätigung inkl. aktueller `groupId` und `epoch` aus, sodass veraltete oder widerrufene Epochen sofort auffallen.

### 4.3 Gerätewiderruf und Schlüsselrotation
1. Nutzer auf beliebigem aktivem Gerät widerruft Gerät X → lokaler Eintrag `sync_devices.status = 'revoked'`, `epoch = epoch + 1`, neuer 256-Bit-`GroupEpochKey(epoch+1)` wird generiert und signiert.
2. Alle noch aktiven Peers werden bei Kontakt (mTLS prüft weiterhin nur `status = 'active'` anhand signierter Widerrufe mit höherer Epoche) aktualisiert und erhalten den neuen `GroupEpochKey(epoch+1)`.
3. Gerät X besitzt weder den neuen Epochenschlüssel noch besteht es den mTLS-`TrustManager` bei irgendeinem aktualisierten Peer. Da TLS 1.3 zudem perfekte Vorwärtssicherheit (PFS via ECDHE) pro Verbindung erzwingt, lassen sich abgefangene frühere Verbindungen nicht nachträglich entschlüsseln.

### 4.4 Sicherheits- und Bedrohungsmodell

| Bedrohung | Auswirkung ohne Schutz | Gegenmaßnahme im Konzept |
|---|---|---|
| Passiver Sniffer im WLAN (z. B. Gäste-WLAN) | Mitlesen von Rezepten, Familiennamen, Fotos | TLS 1.3 mit PFS + keine Klartext-Metadaten in mDNS TXT-Records |
| Aktiver MITM-Angreifer im WLAN (ARP-Spoofing) | Abfangen/Manipulieren von Daten oder Pairing | mTLS mit SPKI-Pinning; beim QR-Beitritt zusätzlich QR-`pairingSecret` + `ephPubKey` + manuelle SAS-Bestätigung |
| Fremder scannt unbemerkt QR-Code | Unbefugter Gruppenbeitritt | QR-TTL max. 120 s, Einmalverwendung, aktive Bestätigung am Bestandsgerät mit SAS-Vergleich erforderlich |
| Gestohlenes/verlorenes Familiengerät | Dauerhafter Weiterzugriff | Gerätewiderruf mit signiertem Tombstone + Sofort-Trennung + Schlüsselrotation (`epoch++`) |
| Replay alter Sync-Pakete / alter Timer | Überschreiben neuer Daten oder falsche Alarme | TLS 1.3 Session-Keys + Hybrid Logical Clocks (HLC) + monotone `seq`-Watermarks je Gerät |
| Unbeabsichtigter Traffic über Mobilfunk/Cloud | Verstoß gegen Datenschutzregel | Socket-Bindung an `TRANSPORT_WIFI` + RFC1918/ULA-Adressprüfung + keine Cloud-/Domain-Konfiguration |
| Manipulierte/übergroße Bilddateien über LAN | OOM / DoS / korrupte Daten | Größenlimits (wie `MediaVaultPlugin` max. 25 MB), Magic-Byte- & Pixel-Validierung, SHA-256-Prüfung vor Import |
| Kompromittiertes OS / Root auf Gerät selbst | Auslesen entschlüsselter App-Daten im RAM | Betriebssystem-Grenze (nicht vollständig verhinderbar; siehe `docs/06_PRIVACY_SECURITY.md`) |

---

## 5. Synchronisierungsarchitektur & gemeinsame Essens-Timer

### 5.1 Mesh-P2P-Synchronisierung (ohne Master-Knoten)
- **Zustandsbasierte Pull/Push-Delta-Synchronisierung:** Jedes Gerät führt für eigene lokale Schreibvorgänge eine **Hybrid Logical Clock (`hlc_ts`)** sowie eine lokal streng monoton steigende Sequenznummer (`local_seq`) auf jeder Änderung in einem Sync-Änderungslog (`sync_oplog` bzw. Sync-Spalten + `sync_tombstones`).
- **Watermark-Abgleich bei Kontakt (Peer A ↔ Peer B):**
  1. Peer A und B tauschen ihren **Version-Vector** aus: eine kompakte Map `{ originDeviceId -> maxAppliedSeq }`.
  2. Jeder Peer ermittelt sofort alle fehlenden Operationen (inklusive Änderungen, die A indirekt von Gerät C erhalten hat – **transitives Gossip/Mesh-Verfahren**!) und sendet die fehlenden Deltas geordnet an den Peer.
  3. Mediendateien (`media_assets`) werden bedarfsgesteuert nachgezogen: Fehlen zu einer empfangenen Rezept-, Kochhistorien-, Vorrats- oder Lagerort-Änderung die zugehörigen `mediaId`-Dateien lokal, fordert der Empfänger die Bild-Chunks separat über den mTLS-Kanal an und speichert sie unter **derselben kanonischen `mediaId` (UUID)** lokal via `MediaVaultPlugin`.
- **Reaktivität:** Nach Übernahme von Sync-Deltas in eine SQLite-Transaktion benachrichtigt der `SyncService` das Frontend (`App.vue`/Repositories), sodass UI-Ansichten ohne Neustart aktualisiert werden; ein aktiver Sync unterbricht laufende Bearbeitungsformulare nicht stillschweigend.

### 5.2 Erforderliche Datenmodell-Anpassungen (für Phase 4+, hier nur konzipiert)
Auf Basis der Bestandsaufnahme (Phase 1) ergeben sich folgende konkrete Anpassungen gegenüber dem Ist-Stand `v1.1.0-beta.1`:
1. **Einheitliche UUIDv4-IDs:** Umstellung der verbliebenen `makeId()`-Aufrufe (`RecipeRepository`, `FamilyRepository`, `WeeklyPlanRepository`) auf UUIDv4, damit ID-Kollisionen zwischen Geräten ausgeschlossen sind.
2. **Tombstones statt stiller Löschungen:** Einführung einer Tombstone-Tabelle (`sync_tombstones` mit `entity_type`, `entity_id`, `deleted_hlc`, `origin_device_id`) für alle löschbaren Entitäten (`family_members`, `member_recipe_preferences`, `planned_items`, `week_templates`, `cooking_events`, `storage_locations`, `pantry_items`, `shared_timers`).
3. **Stabile `recipe_ingredients` / `recipe_steps`:** Bei `RecipeRepository.update()` werden Zutaten und Schritte künftig entweder über ihre UUIDs gemerged oder als atomares Rezept-Revisionspaket (`recipe_revision_hlc`) repliziert, statt IDs blind zu rotieren.
4. **Konfliktlösung bei Eindeutigkeits-Constraints:**
   - `weekly_plans` (`UNIQUE(week_start_date)`) & `weekly_plan_days` (`UNIQUE(plan_id, plan_date)`): deterministische Ableitung einer kanonischen ID aus `week_start_date` bzw. `(week_start_date, plan_date)` (oder Mapping beim Merge), sodass zwei offline erzeugte Wochenpläne für dieselbe Woche sich nahtlos zusammenführen lassen.
   - `planned_items` (`UNIQUE(plan_date, slot) WHERE status = 'planned'`): deterministische LWW-Regel über `(hlc_ts, origin_device_id)`. Wurde lokal ein anderes noch nicht gekochtes Gericht für denselben Slot verdrängt, protokolliert die App einen sichtbaren Konflikthinweis (ohne Datenverlust bei bereits gekochten `cooking_events`).
   - `media_assets`: Erhalt der ursprünglichen UUID (`mediaId`) beim Sync zwischen Familiengeräten (im Gegensatz zum bisherigen `.kochbuch`-Import, der neue UUIDs vergibt).
5. **Einstellungen:** Lokale Gerätepräferenzen (`display-settings`, persönliche App-Darstellung) bleiben gerätelokal; gemeinsame Familiendaten und Timer werden synchronisiert.

### 5.3 Gemeinsame Essens-Timer (unabhängiger lokaler Countdown)
- **Datenmodell (`shared_timers`):**
  - `id` (UUIDv4), `title` (z. B. „Nudeln“, „Ofen“), optional `recipe_id` / `planned_item_id`, `duration_ms`, `remaining_ms_at_anchor`, `state` (`'running' | 'paused' | 'completed' | 'cancelled'`), `anchor_hlc`, `updated_by_device_id`, `hlc_ts`.
- **Unabhängiger Countdown ohne Uhrzeit-Abhängigkeit:**
  - Da Smartphone-Systemuhren im Heimnetz leicht voneinander abweichen können, tauscht das syncende Paket beim Start/Fortsetzen eines Timers die **aktuell noch verbleibende Restzeit (`remainingMs`)** aus (bei Bedarf zusätzlich mit einfacher LAN-Ping/Pong-RTT-Halbierung kompensiert).
  - Jedes empfangende Gerät rechnet sofort in seine eigene **monotone lokale Hardware-Uhr (`SystemClock.elapsedRealtime() + remainingMs`)** um und startet darauf basierend seinen eigenen Countdown.
  - **Vorteil:** Reißt das WLAN ab oder verlässt ein Gerät die Küche, laufen Countdown, Restzeit-Anzeige, Benachrichtigung und Fertig-Alarm auf jedem teilnehmenden Gerät absolut unabhängig und exakt weiter.
- **Native Android-Ausführung (gegen Doze / Hintergrund-Drosselung):**
  - Ein nativer `TimerForegroundService` (sichtbare laufende Benachrichtigung mit Restzeit/Steuerbuttons) plus exakter Wecker (`AlarmManager` – `setExactAndAllowWhileIdle` / `setAlarmClock` je nach Berechtigungsgestaltung) garantiert pünktliches Auslösen auch bei gesperrtem Bildschirm.

---

## 6. Architektur-, Sequenz- und Datenflussdiagramme

### 6.1 Schichtenarchitektur (Zielbild)

```mermaid
flowchart TB
    UI["Vue 3 UI (App.vue, Views, SyncView, SharedTimerBanner)"]
    APP["Anwendungsschicht\nSyncOrchestrator · PairingManager · ConflictResolver · SharedTimerService"]
    REPO["Repositories & Datenzugriff\nRecipe · Family · WeeklyPlan · Template · History · Pantry · Media · Timer · Oplog"]
    STORAGE["Lokaler Speicher (Offline-first)\nDatabaseService (SQLCipher / sql.js) · MediaVaultPlugin (AndroidKeyStore + AES-GCM)"]
    NATIVE["Native Android-Plugins\nNsdDiscoveryPlugin · LanMeshTlsPlugin (mTLS, Wi-Fi bound) · QrScanner · TimerForegroundService"]

    UI --> APP
    APP --> REPO
    REPO --> STORAGE
    APP --> NATIVE
    NATIVE <-->|"Ausschließlich lokales WLAN\n(mDNS + TCP/TLS 1.3 mTLS)"| PEERS["Andere autorisierte\nFamiliengeräte"]
```

### 6.2 Sequenzdiagramm QR-Beitritt (Variante A & B)

```mermaid
sequenceDiagram
    autonumber
    participant UserA as Nutzer am Bestandsgerät A
    participant DevA as Gerät A (Bestand)
    participant DevN as Gerät N (Neu)
    participant UserN as Nutzer am Neugerät N

    rect rgb(240, 248, 255)
        Note over UserA,UserN: Variante A: Bestandsgerät A zeigt Einladungs-QR
        UserA->>DevA: "Gerät einladen" tippen
        DevA->>DevA: PairingSession(invite, 120s, ephA, pairingSecret) + TLS-Listener auf Wi-Fi
        DevA-->>UserA: Zeigt QR-Code (keine Private-/DB-Keys)
        UserN->>DevN: QR-Code von A scannen
        DevN->>DevA: TLS 1.3 Connect (Wi-Fi bound, pinnt senderSpkiSha256)
    end

    rect rgb(245, 250, 240)
        Note over UserA,UserN: Variante B: Neues Gerät N zeigt Beitritts-QR
        UserN->>DevN: "Gruppe beitreten (QR zeigen)" tippen
        DevN->>DevN: PairingSession(join, 120s, ephN, pairingSecret) + TLS-Listener auf Wi-Fi
        DevN-->>UserN: Zeigt QR-Code (keine Private-/DB-Keys)
        UserA->>DevA: QR-Code von N scannen
        DevA->>DevN: TLS 1.3 Connect (Wi-Fi bound, pinnt senderSpkiSha256)
    end

    Note over DevA,DevN: Einheitliches sicheres Pairing-Protokoll (für A und B identisch)
    DevA<->DevN: Ephemeres ECDH(P-256) + HMAC(pairingSecret) + Austausch SPKI-Identitäten
    DevA->>DevA: Berechnet 6-stelligen SAS-Prüfcode
    DevN->>DevN: Berechnet identischen 6-stelligen SAS-Prüfcode
    DevA-->>UserA: Bestätigungsdialog: Gerätename N + SAS-Code prüfen
    UserA->>DevA: Aufnahme explizit bestätigen
    DevA->>DevA: Signiert sync_devices-Eintrag für N
    DevA->>DevN: Überträgt groupId, signiertes sync_devices-Register & GroupEpochKey (E2E)
    DevN->>DevN: Speichert Mitgliedschaft + Epochenschlüssel (Keystore-wrapped)
    DevA<->DevN: Initiale Delta- & Mediensynchronisierung
    DevA->>DevA: PairingSession + ephKeys sofort vernichten
    DevN->>DevN: PairingSession + ephKeys sofort vernichten
```

### 6.3 Datenflussdiagramm (Sync & Gemeinsame Timer)

```mermaid
flowchart LR
    LOC_WRITE["Lokale Nutzeränderung\n(Rezept, Plan, Vorrat, Timer)"] --> TX["SQLite-Transaktion\nRepository + sync_oplog / Tombstone + HLC"]
    TX -->|"Wenn Timer-Event"| T_LOCAL["Nativer TimerForegroundService\nelapsedRealtime + AlarmManager"]
    TX -->|"Wenn WLAN-Peers erreichbar"| MESH["LanMeshTlsPlugin\nTLS 1.3 mTLS (Wi-Fi bound)"]
    MESH -->|"Delta-Vektor & Deltas\n(+ angeforderte Medien-Bytes)"| PEER["Autorisierter Peer\n(Gerät B / C)"]
    PEER -->|"Empfangene Deltas\n+ GroupEpochKey-Check"| MERGE["ConflictResolver (HLC / LWW / Schema-Regeln)\n+ MediaVaultPlugin (gleiche mediaId)"]
    MERGE --> PEER_DB["Lokale SQLCipher-DB (Peer)"]
    MERGE -->|"Falls Timer-Delta"| PEER_TIMER["Peer TimerForegroundService\nRestzeit -> lokaler elapsedRealtime Countdown"]
    PEER_TIMER -->|"Bei 00:00 auch offline"| NOTIF["Lokale Fertig-Benachrichtigung\nauf jedem teilnehmenden Gerät"]
```

---

## 7. Übersicht der umgesetzten Android-Berechtigungen (`AndroidManifest.xml`)

| Berechtigung | Status im Code (`app/android/app/src/main/AndroidManifest.xml`) | Begründung & Schutzgrenze |
|---|---|---|
| `android.permission.POST_NOTIFICATIONS` | Aktiv (Z. 87) | Lokale Essensplan-Erinnerungen und Fertig-Benachrichtigungen gemeinsamer Timer (API 33+). |
| `android.permission.RECEIVE_BOOT_COMPLETED` | Aktiv (Z. 88) | Neuregistrierung geplanter Erinnerungen (`MealReminderBootReceiver`) und laufender Timer (`SharedTimerBootReceiver`) nach Geräteneustart. |
| `android.permission.INTERNET` | Aktiv, strikt WLAN-gebunden (Z. 84) | Nötig für lokale TCP/TLS-Sockets zwischen Familiengeräten im WLAN; ausschließlich mit `TRANSPORT_WIFI`-Bindung + RFC1918/Link-Local/ULA-Adressprüfung in `LanSyncPlugin`. |
| `android.permission.ACCESS_NETWORK_STATE` | Aktiv (Z. 85) | Prüfung auf aktives WLAN-Netzwerk (`ConnectivityManager`) vor Sync/Discovery. |
| `android.permission.ACCESS_WIFI_STATE` | Aktiv (Z. 86) | Ermitteln der lokalen WLAN-Verfügbarkeit / Schnittstelle für LAN-Bindung. |
| `android.permission.CHANGE_WIFI_MULTICAST_STATE` | Aktiv (Z. 90) | Temporärer `MulticastLock` während `NsdManager`/mDNS-Gerätesuche auf Geräten mit Multicast-Filter. |
| `android.permission.ACCESS_LOCAL_NETWORK` | Aktiv (Z. 91) | Laufzeit-Berechtigung für lokalen Netzwerkzugriff ab Android 16 (API 36). |
| `android.permission.CAMERA` | Aktiv (Z. 89) | Ausschließlich für Fotoauswahl/Aufnahme sowie lokalen QR-Scan im Pairing-Dialog. |
| `android.permission.FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_SPECIAL_USE` | Aktiv (Z. 93–94) | Stabiler lokaler Countdown durch `TimerForegroundService` bei ausgeschaltetem Bildschirm/App-Wechsel. |
| `android.permission.SCHEDULE_EXACT_ALARM` | Aktiv (Z. 92) | Präzises Wecken beim Ablauf eines gemeinsamen Essens-Timers (`SharedTimerAlarmReceiver`, mit `setAndAllowWhileIdle`-Fallback). |
| `ACCESS_FINE_LOCATION` / `NEARBY_WIFI_DEVICES` | Nicht verwendet | Bei `NsdManager` + TCP im bestehenden WLAN-Router-Netz nicht erforderlich. |

---

## 8. Prüfung tatsächlich installierter Bibliotheken und Kompatibilität

Alle folgenden Angaben wurden gegen `app/package.json`, `app/package-lock.json` und `app/android/` geprüft:

| Komponente / Paket | Festgestellte Version (`package-lock.json` / Gradle) | Implementierter Stand für LAN-Sync & Essens-Timer |
|---|---|---|
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` | `8.6.3` (Java 21, `compileSdk 36`, `targetSdk 36`, `minSdk 24`) | Integriert eigene native Java-Plugins in `MainActivity.java`: `MediaVaultPlugin`, `MealReminderPlugin`, `LanSyncPlugin`, `SharedTimerPlugin`. |
| `@capacitor-community/sqlite` | `8.1.1` (mit `sql.js` `1.16.0` im Web) | Schema-Version `13`; automatische 256-Bit-SQLCipher-Schlüsselerzeugung (`setEncryptionSecret`) auf Neugeräten in `DatabaseService` umgesetzt. |
| `@capacitor/camera` & `@capacitor/filesystem` | `8.2.6` / `8.1.5` | Für Fotos/Dateitransfer vorhanden. |
| `qrcode` & `jsqr` | `1.5.4` & `1.4.0` (`@types/qrcode` `1.5.6`) | Rein lokale Offline-QR-Erzeugung und Offline-Kamera-Decodierung ohne Play-Services-Netzwerkabhängigkeit umgesetzt. |
| `AndroidKeyStore` / `javax.crypto` / `java.security` | Plattform-API ab `minSdkVersion 24` | EC P-256 (`secp256r1`, ECDSA + ECDH) und AES-256-GCM über `LanIdentityKeyStore` implementiert. |
| TLS (`SSLSocket` / `SSLServerSocket`) | Plattform-JSSE (TLS 1.3 ab API 29; `minSdkVersion = 24`) | `LanSyncPlugin` aktiviert auf API 29+ **TLS 1.3** und fällt auf API 24–28 kontrolliert auf **TLS 1.2 mit strengen ECDHE-ECDSA-AES-GCM-PFS-Suiten** zurück (ohne `conscrypt`-Bündel). |
| `androidx.appcompat` / `androidx.core` | `1.7.1` / `1.17.0` (`variables.gradle`) | Genutzt für `NotificationCompat`, `TimerForegroundService` und `NsdManager`. |

---

## 9. Umgesetzte Protokoll-Frames & verbleibender Hardware-Testbedarf

1. **Umgesetzte Protokoll-Frames (`SyncEngineService`):** `pair_hello_v1`, `pair_hello_ack_v1`, `pair_fetch_v1`, `pair_fetch_ack_v1`, `pair_deliver_bundle_v1`, `sync_hello_v1`, `sync_epoch_upgrade_v1` (bidirektionaler Epochen-Abgleich inkl. sofortiger Widerrufs-Weitergabe), `sync_pull_events_v1`, `sync_push_events_v1`, `media_info_req_v1`, `media_chunk_req_v1`.
2. **Gerätepflicht für Abschlussfreigabe:** Echter nativer Android-Gradle-Build sowie reale Tests mit mindestens zwei physischen Android-Smartphones im selben Heim-WLAN (Router-mDNS/Multicast, `TRANSPORT_WIFI`-Bindung bei aktivem Mobilfunk, Live-QR-Kamera-Scan A & B, TLS-mTLS, Gerätewiderruf live, Doze-/Reboot-Timer und APK-Update) sind außerhalb dieser Linux-Container-Umgebung zwingend durchzuführen.
