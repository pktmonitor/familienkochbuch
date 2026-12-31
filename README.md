# Familienkochbuch

**[Projektwebseite](https://pktmonitor.github.io/familienkochbuch/) · [English Overview (`README.en.md`)](README.en.md) · [Releases](https://github.com/pktmonitor/familienkochbuch/releases) · [Datenschutz](docs/06_PRIVACY_SECURITY.md)**

![Familienkochbuch Social Preview](site/assets/social-preview.png)

Ein lokales, offline-first arbeitendes digitales Familienkochbuch für Android (mit lokalem Web-Preview-Modus) zur Verwaltung von Rezepten, Familienvorlieben, Wochenplanung, Vorräten, gemeinsamer Einkaufsliste, Kochhistorie und verschlüsselten Backups – erweitert um dezentrale Peer-to-Peer-Synchronisierung im selben lokalen WLAN sowie gemeinsame Essens-Timer.

## Funktionen

- **Startseite & Tagesansicht („Heute“)**: Übersicht über heutige geplante Gerichte mit großen Rezeptfotos, Status „Gekocht“ und schnellem Einstieg in Lieblingsrezepte.
- **Rezeptverwaltung**:
  - Rezepte mit Foto, Kategorie, Zeiten, Zutaten und Arbeitsschritten anlegen, bearbeiten, archivieren und wiederherstellen.
  - Einheitliche deutsche Kategorien (`Hauptgericht`, `Suppe / Vorspeise`, `Beilage`) bei Erhalt individueller Kategorien und Erkennung früherer Bezeichnungen.
  - Zutaten-Schnelleingabe aus mehrzeiligem Text mit Live-Vorschau, flexible Portionsskalierung (temporär oder dauerhaft speicherbar) und Duplikat-Hinweis bei der Neuanlage.
  - Favoriten, Suche, Sortierung (Standard, Zuletzt gekocht, Name A–Z, Favoriten zuerst) sowie Filter nach Kategorie, Zutaten und Familienvorlieben.
  - Offline-Export einzelner Rezepte als **A4-PDF**.
- **Interaktiver Schritt-für-Schritt-Kochmodus**: Start über „Jetzt kochen“ direkt aus den Rezeptdetails mit Einzelschritt-Fokus (`Schritt X von N`), automatisch zugeordneten und skalierten Zutaten, erkannten Zeitangaben samt direktem Start mehrerer paralleler Essens-Timer, Schrittübersicht („Alle Schritte“), Pause/Fortsetzen mit lokaler Zustandsspeicherung über App-Neustarts, aktivem Bildschirmschutz (`ScreenWakePlugin`) sowie Abschlussbildschirm („Rezept fertig gekocht!“) inkl. optionaler Koch-Bemerkung, Foto, Person und automatischer Vorratsabbuchung.
- **Familie & Vorlieben**: Familienmitglieder anlegen und persönliche Vorlieben (`Mag ich`, `Neutral`, `Mag ich nicht`) pro Rezept verwalten.
- **Wochenplanung, Shuffle & Vorlagen**:
  - Flexibel konfigurierbare Mahlzeiten und Gerichtsfelder (Standard `Abendessen`; Frühstück, Mittagessen, Snack oder eigene Mahlzeiten/Felder einzeln aktivier- und deaktivierbar sowie tageweise auslassbar).
  - Wochenplan mit 3-Tage-Fenster, Wochentags-Strip und Kalenderwochen-Navigation (ohne Pflicht zur Personenauswahl pro geplanter Mahlzeit).
  - Tages- und Wochen-Shuffle mit konfigurierbarer Berücksichtigung ausgewählter Familienmitglieder (strikter Ausschluss von Ablehnungen), Ausschluss kürzlich gekochter Gerichte und geschütztem Überschreib-Dialog.
  - Lieblingswochen als **Wochenvorlagen** speichern/verwalten sowie bestehende Wochen mit Konfliktvorschau in andere Wochen kopieren.
- **Vorrat & Lagerorte**: Vorräte mit Menge, Einheit, Mindesthaltbarkeitsdatum (MHD-Warnstatus), optionalen Produktdetails (Marke, Barcode, Kategorie, Zutaten, Allergene, Nährwerte, letztes Kaufdatum/Preis), hierarchischen Lagerorten (inkl. getrennter Produkt- und Ortsfotos sowie geschütztem Löschen) und Bereich **Noch einzuräumen** für neu gekaufte Artikel ohne Lagerort.
- **Barcode-, QR- & Produkterkennung**: Separater Produktscanner (`ProductScannerPlugin` mit gebündeltem ML Kit Barcode- und Text-Modell + CameraX auf Android, strikt getrennt vom Geräte-Pairing-QR `fkpair://v1/`) für EAN-13, EAN-8, UPC-A, UPC-E und Produkt-QR/GS1 sowie Offline-Verpackungs-OCR (Name, Marke, Nettofüllmenge/Multipacks, MHD, Zutaten) inklusive lokalem Produktkatalog, Duplikat-/Aufstockungsschutz, Wiederholbuchung bekannter Produkte und streng freiwilligem Einzelabruf über Open Food Facts API v3 (ODbL / DbCL 1.0 / CC BY-SA, niemals automatisch oder mit Nutzerfoto-Upload).
- **Automatischer Vorratsverbrauch beim Kochen**: Optionale, beim Upgrade bestätigungspflichtige Abbuchung von Vorräten ausschließlich beim tatsächlichen Markieren/Erfassen als „Gekocht“ (`CookConfirmationModal.vue`), inklusive Skalierung der gekochten Portionen, sicherer Einheitenumrechnung (`kg`/`g`, `l`/`ml`, `Stück`), fester oder einmaliger Zutatenzuordnung, Fehlbestands-Schutz und nachvollziehbarem Rückgängigmachen.
- **Gemeinsame Einkaufsliste & automatische Vorratsübernahme**: Eigener Navigationsbereich **Einkaufsliste** mit Zähler für offene Artikel, Schnelleingabe, 9 konfigurierbaren Supermarkt-Kategorien, 4 Status (`Offen`, `Gekauft`, `Erledigt, nicht gekauft`, `Archiviert`), automatischer Vorratsübernahme ausschließlich beim Kauf (inkl. Teilkauf, Storno und optionalem Lagerort), Rezept- und Wochenplan-Übernahme mit Vorschau und optionalem Vorratsabgleich (inkl. strenger Einheitenprüfung), lokalem Text-/JSON-Austausch sowie WLAN-Synchronisierung und verschlüsseltem Backup.
- **Kochhistorie & Statistiken**: Monats-, Wochen- und Tageskalender, globale Suche, manuelles Nachtragen und Bearbeiten (inkl. Person, Kochfoto und optionaler Bemerkung) sowie Auswertungen zu tatsächlichen Kochvorgängen (Top 10, Monats- & 12-Monats-Übersicht, Kategorien, lange nicht oder noch nie gekochte Rezepte).
- **Verschlüsseltes Backup & Teilen (`.kochbuch`)**: Passwortgeschütztes Komplettbackup und Teilen einzelner Rezepte mit Vorschau und Konfliktprüfung beim Import.
- **Darstellung & lokale Erinnerungen**: Umschaltbares helles/dunkles Design, anpassbare Schrift-, Bild- und Kartengrößen sowie optionale lokale Android-Essensplan-Erinnerungen.
- **Dezentrale WLAN-Synchronisierung & gemeinsame Essens-Timer**: Direkter, Ende-zu-Ende-verschlüsselter P2P-Abgleich (`mTLS` + `AES-256-GCM`) im selben lokalen WLAN per bidirektionaler QR-Code-Aufnahme (ohne Cloud, Relay-Server oder Konten) inkl. Gerätewiderruf & Schlüsselrotation sowie gemeinsame Essens-Timer mit unabhängigem lokalem Countdown und nativen Benachrichtigungen je Gerät.
- **Intelligente Vorratsprüfung & Einkaufslisten-Vorschau**: Automatischer Bedarfs- und Bestandsabgleich für **Heute** und **Woche** mit Aktionen A–D, alternativen Gerichten (regelbasierend, offline), optionalen lokalen Vorrats-Benachrichtigungen sowie einer Netto-Einkaufslisten-Vorschau (`max(0, Gesamtbedarf − Vorrat − bereits auf offener Einkaufsliste)`), die ausschließlich nach ausdrücklicher Benutzerbestätigung übernimmt.
- **Universal Recipe Converter (Offline)**: Import & Export über 8 Formate (`Familienkochbuch`, `Schema.org JSON-LD / HTML`, `Cooklang`, `Mealie`, `Tandoor`, `Paprika`, `Nextcloud Cookbook`, `RecipeSage`) inkl. ZIP-Archiven, Bilderordnern, Qualitäts-/Duplikatprüfung und Vorschau ohne automatische Web-Bild-Downloads.
- **Optionale lokale Sprachsteuerung & lokale KI (Phase 24)**: Standardmäßig deaktiviert und ohne Cloud-KI. Deterministischer Regel-Parser plus integrierte Anbindung für `LiteRT-LM 0.21.0` + `Qwen3-1.7B` (Dynamic INT4, HTTPS-Download nur nach ausdrücklicher Bestätigung & SHA-256-Prüfung, Tool-Allowlist, Bestätigung vor jeder Änderung). *Hinweis: Der native Android-Build und der physische Offline-Inferenztest auf Zielhardware stehen noch aus.*

## Technologien

- Vue 3 & TypeScript
- Vite & Vitest
- Capacitor (Android)
- SQLite / SQLCipher (auf Android) sowie `sql.js` im lokalen Web-Preview-Modus
- Natives Android-Java-Stack: `MediaVaultPlugin`, `MealReminderPlugin`, `ScreenWakePlugin` (`FLAG_KEEP_SCREEN_ON`), `ProductScannerPlugin` (gebündeltes ML Kit Barcode-Scanning + Text-Recognition + CameraX), `LanSyncPlugin` (`NsdManager` + `AndroidKeyStore` + Wi-Fi-gebundenes mTLS), `SharedTimerPlugin` & `TimerForegroundService`
- Offline-QR-Code-Erzeugung & -Auswertung (`qrcode`, `jsqr`)

## Projektstruktur

- `app/` – Vue-/Capacitor-Anwendung
- `app/src/components/` – modulare UI-Komponenten (Ansichten, Karten, Modale, Navigation inkl. Kochmodus, Produktscanner, Sync & Timer)
- `app/src/services/` – Datenbankzugriff (Schema v20), Repositories (inkl. `product_catalog`), intelligente Vorratsprüfung & lokale Vorrats-Benachrichtigungen, interaktiver Kochmodus, Einkaufslisten- und Kauf-/Vorratsservice, Produkterkennung & Verpackungs-OCR, automatischer Vorratsverbrauch beim Kochen, flexible Mahlzeitenplanung, Backup/Crypto, PDF-Export, Shuffle, Statistiken, Pairing, Sync-Engine und Timer-Service
- `app/src/styles/` – Designsystem-Tokens (`tokens.css`) und globales Styling
- `app/android/` – natives Android-Projekt inkl. `MediaVaultPlugin`, `MealReminderPlugin`, `ScreenWakePlugin`, `ProductScannerPlugin` & `ProductBarcodeScannerActivity`, `LanSyncPlugin`, `LanIdentityKeyStore`, `SharedTimerPlugin` und `TimerForegroundService`
- `docs/` – technische und fachliche Dokumentation (inkl. [`docs/PROMOTION.md`](docs/PROMOTION.md), [`docs/SEO_SEARCH_SETUP.md`](docs/SEO_SEARCH_SETUP.md) & [`docs/screenshots/README.md`](docs/screenshots/README.md))
- `site/` – statische, trackingfreie Projektwebseite für GitHub Pages (`de` & `en`, Sitemap, JSON-LD)
- `templates/` – Entwicklungsvorlagen
- `AGENTS.md` – Arbeitsanweisungen für Coding-Agenten

## Download & Installation

- **GitHub Releases**: Vorgefertigte Beta-Releases (sofern veröffentlicht) unter [github.com/pktmonitor/familienkochbuch/releases](https://github.com/pktmonitor/familienkochbuch/releases).
- **GitHub Actions Debug-APK**: Der Workflow [Android APK bauen](.github/workflows/android-apk.yml) erstellt zu `master`-Pushes automatisch das Artefakt `Familienkochbuch-Android-APK` (`app-debug.apk` + `.sha256`).
- **Update-Hinweis**: Vor jedem Update ein verschlüsseltes `.kochbuch`-Komplettbackup (*Mehr → Backup, Export & Import*) anlegen. Android erlaubt ein direktes Update nur bei gleicher APK-Signatur.

## Screenshots

Echte Gerätescreenshots (ohne erfundene Mockups oder personenbezogene Daten) gehören in [`docs/screenshots/`](docs/screenshots/README.md). Die zugehörige Aufnahmecheckliste ist dort dokumentiert.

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
- `app/android/app/src/main/AndroidManifest.xml` deklariert ausschließlich die für den lokalen WLAN-Sync, QR-/Produkt-Scan, optionale lokale Sprachsteuerung und Timer-Betrieb benötigten Berechtigungen (`INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `ACCESS_LOCAL_NETWORK`, `CAMERA`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`).
- Auf Android werden Daten lokal in SQLCipher gespeichert, Fotos separat über das `MediaVaultPlugin` (AES-GCM mit `AndroidKeyStore`) verschlüsselt abgelegt und `.kochbuch`-Archive mit PBKDF2-SHA-256 + AES-256-GCM geschützt; `android:allowBackup="false"` bleibt aktiv und `backup_rules.xml` / `data_extraction_rules.xml` schließen sämtliche Domains aus.

## Projektstatus

Aktueller vorbereiteter Beta-/Pre-Release-Stand: **`v1.3.0-beta.1`** (`versionCode 4`; unveröffentlichte Erweiterungen im Quellcode bis `2026-12-31`).

> **Hinweis zum Beta-Status:** Ein Release als Beta-Version bedeutet nicht automatisch, dass bereits alle physischen Android-Geräte- und Hardwaretests abgeschlossen sind. Während Typprüfung, Build und automatisierte Vitest-/SQLite-Suiten (**38 Testdateien, 328 Tests**) erfolgreich ausgeführt wurden, stehen der native Android-Gradle-APK-Build sowie Praxisprüfungen auf physischen Android-Smartphones (mDNS/NSD, Live-QR-Kamera-Scan, ML-Kit-Barcode-/Verpackungs-OCR, freiwilliger Open-Food-Facts-Abruf, mTLS, Gerätewiderruf, Hintergrund-/Doze-/Neustart-Timer, APK-Update-Installation sowie Offline-KI-Inferenz für Phase 24) noch aus. Details stehen in [`docs/RELEASE_1.3.0-beta.1.md`](docs/RELEASE_1.3.0-beta.1.md).

## Feedback und Mitarbeit

Fehlerberichte und Verbesserungsvorschläge können über GitHub Issues eingereicht werden. Für Code-Beiträge gelten die Hinweise in [CONTRIBUTING.md](CONTRIBUTING.md).

Bitte keine privaten Familien- oder Zugangsdaten veröffentlichen.

## Lizenz

Copyright (C) 2026 pktmonitor

Dieses Projekt ist unter der GNU General Public License Version 3.0 (GPL-3.0-only) lizenziert.

Die vollständigen Lizenzbedingungen stehen in der Datei `LICENSE`.
Drittanbieter-Komponenten behalten ihre jeweiligen Lizenzbedingungen.
