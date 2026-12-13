# Familienkochbuch

Ein lokales, offline-first arbeitendes digitales Familienkochbuch für Android (mit lokalem Web-Preview-Modus) zur Verwaltung von Rezepten, Familienvorlieben, Wochenplanung, Vorräten, gemeinsamer Einkaufsliste, Kochhistorie und verschlüsselten Backups – erweitert um dezentrale Peer-to-Peer-Synchronisierung im selben lokalen WLAN sowie gemeinsame Essens-Timer.

## Funktionen

- **Startseite & Tagesansicht („Heute“)**: Übersicht über heutige geplante Gerichte mit großen Rezeptfotos, Status „Gekocht“ und schnellem Einstieg in Lieblingsrezepte.
- **Rezeptverwaltung**:
  - Rezepte mit Foto, Kategorie, Zeiten, Zutaten und Arbeitsschritten anlegen, bearbeiten, archivieren und wiederherstellen.
  - Einheitliche deutsche Kategorien (`Hauptgericht`, `Suppe / Vorspeise`, `Beilage`) bei Erhalt individueller Kategorien und Erkennung früherer Bezeichnungen.
  - Zutaten-Schnelleingabe aus mehrzeiligem Text mit Live-Vorschau, flexible Portionsskalierung (temporär oder dauerhaft speicherbar) und Duplikat-Hinweis bei der Neuanlage.
  - Favoriten, Suche, Sortierung (Standard, Zuletzt gekocht, Name A–Z, Favoriten zuerst) sowie Filter nach Kategorie, Zutaten und Familienvorlieben.
  - Offline-Export einzelner Rezepte als **A4-PDF**.
- **Familie & Vorlieben**: Familienmitglieder anlegen und persönliche Vorlieben (`Mag ich`, `Neutral`, `Mag ich nicht`) pro Rezept verwalten.
- **Wochenplanung, Shuffle & Vorlagen**:
  - Flexibel konfigurierbare Mahlzeiten und Gerichtsfelder (Standard `Abendessen`; Frühstück, Mittagessen, Snack oder eigene Mahlzeiten/Felder einzeln aktivier- und deaktivierbar sowie tageweise auslassbar).
  - Wochenplan mit 3-Tage-Fenster, Wochentags-Strip und Kalenderwochen-Navigation (ohne Pflicht zur Personenauswahl pro geplanter Mahlzeit).
  - Tages- und Wochen-Shuffle mit konfigurierbarer Berücksichtigung ausgewählter Familienmitglieder (strikter Ausschluss von Ablehnungen), Ausschluss kürzlich gekochter Gerichte und geschütztem Überschreib-Dialog.
  - Lieblingswochen als **Wochenvorlagen** speichern/verwalten sowie bestehende Wochen mit Konfliktvorschau in andere Wochen kopieren.
- **Vorrat & Lagerorte**: Vorräte mit Menge, Einheit, Mindesthaltbarkeitsdatum (MHD-Warnstatus), optionalen Produktdetails (Marke, Barcode, letztes Kaufdatum/Preis), hierarchischen Lagerorten (inkl. getrennter Produkt- und Ortsfotos sowie geschütztem Löschen) und Bereich **Noch einzuräumen** für neu gekaufte Artikel ohne Lagerort.
- **Gemeinsame Einkaufsliste & automatische Vorratsübernahme**: Eigener Navigationsbereich **Einkaufsliste** mit Zähler für offene Artikel, Schnelleingabe, 9 konfigurierbaren Supermarkt-Kategorien, 4 Status (`Offen`, `Gekauft`, `Erledigt, nicht gekauft`, `Archiviert`), automatischer Vorratsübernahme ausschließlich beim Kauf (inkl. Teilkauf, Storno und optionalem Lagerort), Rezept- und Wochenplan-Übernahme mit Vorschau und optionalem Vorratsabgleich (inkl. strenger Einheitenprüfung), lokalem Text-/JSON-Austausch sowie WLAN-Synchronisierung und verschlüsseltem Backup.
- **Kochhistorie & Statistiken**: Monats-, Wochen- und Tageskalender, globale Suche, manuelles Nachtragen und Bearbeiten (inkl. Person und Kochfoto) sowie Auswertungen zu tatsächlichen Kochvorgängen (Top 10, Monats- & 12-Monats-Übersicht, Kategorien, lange nicht oder noch nie gekochte Rezepte).
- **Verschlüsseltes Backup & Teilen (`.kochbuch`)**: Passwortgeschütztes Komplettbackup und Teilen einzelner Rezepte mit Vorschau und Konfliktprüfung beim Import.
- **Darstellung & lokale Erinnerungen**: Umschaltbares helles/dunkles Design, anpassbare Schrift-, Bild- und Kartengrößen sowie optionale lokale Android-Essensplan-Erinnerungen.
- **Dezentrale WLAN-Synchronisierung & gemeinsame Essens-Timer**: Direkter, Ende-zu-Ende-verschlüsselter P2P-Abgleich (`mTLS` + `AES-256-GCM`) im selben lokalen WLAN per bidirektionaler QR-Code-Aufnahme (ohne Cloud, Relay-Server oder Konten) inkl. Gerätewiderruf & Schlüsselrotation sowie gemeinsame Essens-Timer mit unabhängigem lokalem Countdown und nativen Benachrichtigungen je Gerät.

## Technologien

- Vue 3 & TypeScript
- Vite & Vitest
- Capacitor (Android)
- SQLite / SQLCipher (auf Android) sowie `sql.js` im lokalen Web-Preview-Modus
- Natives Android-Java-Stack: `MediaVaultPlugin`, `MealReminderPlugin`, `LanSyncPlugin` (`NsdManager` + `AndroidKeyStore` + Wi-Fi-gebundenes mTLS), `SharedTimerPlugin` & `TimerForegroundService`
- Offline-QR-Code-Erzeugung & -Auswertung (`qrcode`, `jsqr`)

## Projektstruktur

- `app/` – Vue-/Capacitor-Anwendung
- `app/src/components/` – modulare UI-Komponenten (Ansichten, Karten, Modale, Navigation inkl. Sync & Timer)
- `app/src/services/` – Datenbankzugriff (Schema v16), Repositories, Einkaufslisten- und Kauf-/Vorratsservice, flexible Mahlzeitenplanung, Backup/Crypto, PDF-Export, Shuffle, Statistiken, Pairing, Sync-Engine und Timer-Service
- `app/src/styles/` – Designsystem-Tokens (`tokens.css`) und globales Styling
- `app/android/` – natives Android-Projekt inkl. `MediaVaultPlugin`, `MealReminderPlugin`, `LanSyncPlugin`, `LanIdentityKeyStore`, `SharedTimerPlugin` und `TimerForegroundService`
- `docs/` – technische und fachliche Dokumentation
- `templates/` – Entwicklungsvorlagen
- `AGENTS.md` – Arbeitsanweisungen für Coding-Agenten

## Entwicklung

Im Ordner `app/` ausführen:
```bash
npm install
npm run lint
npm run test
npm run build
```

## Android-Debug-APK

Im Ordner `app/` zunächst:
```bash
npm run build
npx cap sync android
```
Danach in `app/android/`:
```bash
./gradlew assembleDebug
```

Die APK liegt anschließend unter:
`app/android/app/build/outputs/apk/debug/app-debug.apk`

Private Signaturschlüssel gehören nicht in dieses Repository.

## Datenschutz & lokaler Betrieb

- Die App arbeitet offline-first ohne Cloudserver, externe Synchronisierungsdienste, Relay-Server, Benutzerkonten, Tracking oder Telemetrie.
- Netzwerkkommunikation findet ausschließlich direkt per Peer-to-Peer (`_famkochbuch._tcp.` mDNS/Android NSD + TLS/mTLS + AES-256-GCM) innerhalb desselben lokalen WLANs statt. Ausgehende Sockets werden hart an `NetworkCapabilities.TRANSPORT_WIFI` gebunden; öffentliche IP-Adressen sowie Übertragungen über Mobilfunk werden abgewiesen.
- `app/android/app/src/main/AndroidManifest.xml` deklariert ausschließlich die für den lokalen WLAN-Sync, QR-Scan und Timer-Betrieb benötigten Berechtigungen (`INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `ACCESS_LOCAL_NETWORK`, `CAMERA`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`).
- Auf Android werden Daten lokal in SQLCipher gespeichert, Fotos separat über das `MediaVaultPlugin` (AES-GCM mit `AndroidKeyStore`) verschlüsselt abgelegt und `.kochbuch`-Archive mit PBKDF2-SHA-256 + AES-256-GCM geschützt; `android:allowBackup="false"` bleibt aktiv und `backup_rules.xml` / `data_extraction_rules.xml` schließen sämtliche Domains aus.

## Projektstatus

Aktueller vorbereiteter Beta-/Pre-Release-Stand: **`v1.2.0-beta.1`** (`versionCode 3`, Release-Datum `2026-12-12`).

> **Hinweis zum Beta-Status:** Ein Release als Beta-Version bedeutet nicht automatisch, dass bereits alle physischen Android-Geräte- und Hardwaretests abgeschlossen sind. Während Typprüfung, Build und automatisierte Vitest-/SQLite-Suiten erfolgreich ausgeführt wurden, stehen der native Android-Gradle-APK-Build sowie Praxisprüfungen mit zwei physischen Android-Smartphones im echten Heim-WLAN (mDNS/NSD, Live-QR-Kamera-Scan, mTLS, Gerätewiderruf, Hintergrund-/Doze-/Neustart-Timer und APK-Update-Installation) noch aus. Details stehen in [`docs/RELEASE_1.2.0-beta.1.md`](docs/RELEASE_1.2.0-beta.1.md).

## Feedback und Mitarbeit

Fehlerberichte und Verbesserungsvorschläge können über GitHub Issues eingereicht werden. Für Code-Beiträge gelten die Hinweise in [CONTRIBUTING.md](CONTRIBUTING.md).

Bitte keine privaten Familien- oder Zugangsdaten veröffentlichen.

## Lizenz

Copyright (C) 2026 pktmonitor

Dieses Projekt ist unter der GNU General Public License Version 3.0 (GPL-3.0-only) lizenziert.

Die vollständigen Lizenzbedingungen stehen in der Datei `LICENSE`.
Drittanbieter-Komponenten behalten ihre jeweiligen Lizenzbedingungen.
