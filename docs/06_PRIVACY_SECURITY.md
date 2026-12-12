# 06 – Datenschutz, Sicherheitsmodell und Grenzen

## 1. Schutzziel

Die Kochbuch-App baut niemals Verbindungen zu Cloudservern, externen Synchronisierungsdiensten, Relay-Servern oder dem öffentlichen Internet auf und nutzt keine mobilen Daten. Alle Familienrezepte, Fotos, Planungen und Vorräte liegen lokal auf jedem Gerät; ein Datenaustausch erfolgt ausschließlich auf expliziten Wunsch (Backup/Export) oder direkt Ende-zu-Ende-verschlüsselt zwischen autorisierten Familiengeräten im selben lokalen WLAN. Andere normale Android-Apps sollen keinen direkten Zugriff auf den privaten App-Speicher erhalten.

## 2. Bedrohungsmodell

### Zu reduzieren
- Unbeabsichtigte Netzwerkübertragung ins Internet oder über mobile Daten.
- Mitlesen oder Verändern von Synchronisierungsdaten und Medien durch unbeteiligte Geräte im lokalen WLAN.
- Unautorisierter Gruppenbeitritt durch abgefangene, abgelaufene oder wiederverwendete QR-Codes.
- Zugriff normaler Drittanbieter-Apps auf private App-Dateien.
- Verlust durch fehlerhafte App-Updates.
- Unbefugter Zugriff auf Exportdateien/Backups.
- Fehlerhafte oder manipulierte Importarchive bzw. Sync-Nachrichten.
- Unbeabsichtigte Datenlöschung oder Weiternutzung widerrufener Geräte.

### Nicht vollständig durch die App kontrollierbar
- Kompromittiertes oder manipuliertes Betriebssystem/Firmware.
- Root-Zugriff oder privilegierte Schadsoftware.
- Auslesen eines entsperrten oder physisch kompromittierten Geräts.
- Betriebssystem-Sicherheitslücken.
- Nutzer teilt eine Exportdatei absichtlich über eine Online-App.

Keine absolute Spionageschutz- oder Datenverlustgarantie versprechen.

## 3. Netzwerk- und Berechtigungsregeln

- Netzwerkkommunikation ist ausschließlich direkt zwischen Geräten der Familiengruppe innerhalb desselben lokalen WLANs erlaubt (inkl. lokaler Dienstsuche über mDNS / Android `NsdManager`).
- Keine Cloudserver, keine externen Synchronisierungsdienste, keine Relay-Server, keine externen APIs, keine externen Datenbanken, keine Benutzerkonten und keine Datenübertragung über mobile Daten oder öffentlich erreichbare Internetserver.
- Android-Netzwerkberechtigungen (`INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`) dürfen ausschließlich für den lokalen WLAN-P2P-Betrieb deklariert werden. Ausgehende Verbindungen sind technisch auf WLAN-Netzwerke (`TRANSPORT_WIFI`) und lokale/private Zieladressen sowie autorisierte Gruppen-Peers zu beschränken.
- Manifest bei jedem Release automatisiert oder manuell prüfen, damit keine unerwarteten Berechtigungen durch Abhängigkeiten hinzukommen.
- Keine Telemetrie, Analytics, Crash-Reporting mit Netzübertragung oder Werbe-SDKs.
- Keine Remote-Webfonts, Remote-Bilder, Remote-Skripte oder externen APIs.
- Keine unnötigen Berechtigungen: Standort, Kontakte, Mikrofon, Telefon, SMS usw. (`CAMERA` bzw. System-Kamera-/Bildauswahl nur bedarfsgerecht für Fotos und QR-Code-Scan).
- Manueller Dateiexport nur nach expliziter Nutzeraktion.

## 4. App-Speicher

- Datenbank und Medien in app-spezifischem privatem internem Speicher ablegen.
- Keine privaten Dateien in öffentliche gemeinsame Ordner schreiben, außer ein Nutzer exportiert ausdrücklich eine Datei.
- Externe Datei-URIs nicht als dauerhafte private Datenpfade speichern; importierte Medien in den App-Speicher kopieren.
- Temporäre entschlüsselte Dateien vermeiden und nach Nutzung sicher löschen, soweit Android dies unterstützt.

## 5. Datenbank-, Datei- und Transportverschlüsselung (Ist-Stand)

- **SQLite-Datenbank (SQLCipher):** Auf Android erzwingt `DatabaseService` `isInConfigEncryption() === true` (`androidIsEncryption: true`). Auf Neugeräten ohne gespeicherten Schlüssel wird ein zufälliger 256-Bit-Schlüssel erzeugt (`crypto.getRandomValues`) und sicher hinterlegt; bei bereits existierender Datenbank ohne hinterlegten Schlüssel schlägt das Öffnen kontrolliert fehl.
- **Lokale Mediendateien (`MediaVaultPlugin`):** Fotos werden separat mit AES-256-GCM (`AES/GCM/NoPadding`) verschlüsselt im `noBackupFilesDir/recipe_media/` abgelegt; der zugehörige Key (`de.familienkochbuch.app.media.aesgcm.v1`) verlässt den `AndroidKeyStore` nicht.
- **Geräteidentität & WLAN-Sync (`LanIdentityKeyStore` & `LanSyncPlugin`):**
  - Jedes Gerät erzeugt ein nicht exportierbares EC-P-256-Schlüsselpaar (`secp256r1`) im `AndroidKeyStore` (`de.familienkochbuch.app.sync.identity.v1`) nebst selbstsigniertem X.509-Zertifikat für gegenseitiges mTLS-SPKI-Pinning.
  - Gruppen-Epochenschlüssel (256 Bit) werden lokal durch einen AES-256-GCM-Keystore-Schlüssel (`de.familienkochbuch.app.sync.epochwrap.v1`) geschützt; jede Sync-Nachricht wird zusätzlich auf Anwendungsebene mit dem aktuellen Epochenschlüssel (`AES-256-GCM`) authentifiziert verschlüsselt.
  - Auf Android 10+ (API 29+) nutzt mTLS TLS 1.3; auf Android 7–9 (API 24–28) greift der Plattform-Fallback auf TLS 1.2 mit streng begrenzten ECDHE-ECDSA-AES-GCM-Suites (PFS).
- **QR-Beitritt (`PairingService`):** QR-Codes (`fkpair://v1/...`) enthalten nur ephemere ECDH-Schlüssel, ein Einmal-`pairingSecret` (max. 120s TTL), SPKI-Fingerabdruck und eine strikt geprüfte private WLAN-Adresse – niemals private Geräteschlüssel, Epochenschlüssel oder DB-Schlüssel.
- **Backup-Verschlüsselung (`.kochbuch`):** PBKDF2-SHA-256 (`600.000` Iterationen) + AES-256-GCM mit Zufalls-Salt/IV und SHA-256-Prüfsummen.
- Nach Neuinstallation gehen gerätegebundene `AndroidKeyStore`-Schlüssel verloren; Wiederherstellung erfolgt über `.kochbuch`-Backups bzw. erneutes QR-Pairing.

## 6. Android-Backups und Geräteübertragung

- `android:allowBackup="false"` als Basiseinstellung verwenden.
- `dataExtractionRules` schließen private Daten sowohl von Cloud-Backups
  als auch von Geräte-zu-Geräte-Übertragungen aus.
- `fullBackupContent` enthält ergänzende Ausschlüsse für Android 11 und älter.
- Die zusammengeführte Release-Manifestdatei vor jeder APK-Freigabe prüfen.
- Ausschlussregeln auf einem echten Zielgerät kontrollieren; das Verhalten
  der Gerätehersteller kann abweichen.
- Die manuelle, passwortgeschützte Export-/Backup-Funktion bleibt davon
  unabhängig und ist der vorgesehene Sicherungsweg.

## 7. Import-Sicherheit

- Nur ein eigenes versioniertes Exportformat akzeptieren.
- ZIP-Slip/Pfadmanipulation verhindern: keine Archivpfade direkt als Dateipfade verwenden.
- Maximale Dateigröße, Einzeldateigröße und Anzahl von Medien begrenzen.
- Manifest, Schema-Version, Checksummen, Dateitypen und UUIDs prüfen.
- Bilder anhand tatsächlichen Formats prüfen, nicht nur Dateiendung.
- Import zuerst in temporären Bereich entpacken und validieren.
- Erst nach Vorschau und Bestätigung in die Datenbank übernehmen.
- Transaktion bzw. Rollback-Strategie vorsehen.
- Keine ausführbaren Dateien aus Importarchiven starten.

## 8. Export-Sicherheit

- Verschlüsselte Exportdateien mit Passwort schützen.
- Verschlüsselungsformat versionieren.
- Passwort nicht speichern oder übertragen.
- Bei Passwortverlust keine Entschlüsselung versprechen.
- Teilen an Online-Dienste ist eine bewusste Nutzeraktion; die Ziel-App kann Daten übertragen. Das muss in der UI klar sein.
- Auch für manuelle Einkaufslisten-Exporte und optionale spätere Android-Teilen-Menü-Übergaben gelten strikt: keine direkten WhatsApp-/E-Mail-APIs, keine automatische Nachrichtenüberwachung, kein eigener Server und keine Cloud-Synchronisierung; Versand und JSON-Import-Merge erfolgen ausschließlich nach manueller Auswahl, Vorschau und Bestätigung und bleiben vom lokalen WLAN-Sync unabhängig.

## 9. Release-Sicherheitsprüfung

Vor jeder APK-Freigabe:
- Zusammengeführtes Manifest auf ausschließlich erlaubte Berechtigungen (lokales WLAN/NSD, Benachrichtigungen, Kamera/Foreground-Service nach Bedarf) prüfen.
- Abhängigkeitsliste auf Analytics-/Cloud-/Netzwerk-SDKs prüfen.
- App im Flugmodus für alle lokalen Funktionen testen (Offline-first).
- Lokale WLAN-Synchronisierung, QR-Aufnahme (Variante A & B) und Gerätewiderruf im lokalen WLAN testen; prüfen, dass bei deaktiviertem WLAN über Mobilfunk keinerlei Sync-Verbindung aufgebaut wird.
- Android Auto Backup und Geräteübertragung testen.
- App-Speicherort prüfen.
- Exportdatei ohne Passwort/mit falschem Passwort testen.
- beschädigte/manipulierte Exportdateien testen.
- Datenbank- und Medienspeicherung im App-Speicher prüfen.
