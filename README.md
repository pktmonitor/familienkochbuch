# Familienkochbuch

Ein vollständig offline arbeitendes digitales Familienkochbuch für Android (mit lokalem Web-Preview-Modus) zur Verwaltung von Rezepten, Familienvorlieben, Wochenplanung, Vorräten, Kochhistorie und verschlüsselten Backups.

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
  - Wochenplan mit 3-Tage-Fenster, Wochentags-Strip und Kalenderwochen-Navigation (ohne Pflicht zur Personenauswahl pro geplanter Mahlzeit).
  - Tages- und Wochen-Shuffle mit konfigurierbarer Berücksichtigung ausgewählter Familienmitglieder (strikter Ausschluss von Ablehnungen), Ausschluss kürzlich gekochter Gerichte und geschütztem Überschreib-Dialog.
  - Lieblingswochen als **Wochenvorlagen** speichern/verwalten sowie bestehende Wochen mit Konfliktvorschau in andere Wochen kopieren.
- **Vorrat & Lagerorte**: Vorräte mit Menge, Einheit, Mindesthaltbarkeitsdatum (MHD-Warnstatus) und hierarchischen Lagerorten (inkl. getrennter Produkt- und Ortsfotos sowie geschütztem Löschen).
- **Kochhistorie & Statistiken**: Monats-, Wochen- und Tageskalender, globale Suche, manuelles Nachtragen und Bearbeiten (inkl. Person und Kochfoto) sowie Auswertungen zu tatsächlichen Kochvorgängen (Top 10, Monats- & 12-Monats-Übersicht, Kategorien, lange nicht oder noch nie gekochte Rezepte).
- **Verschlüsseltes Backup & Teilen (`.kochbuch`)**: Passwortgeschütztes Komplettbackup und Teilen einzelner Rezepte mit Vorschau und Konfliktprüfung beim Import.
- **Darstellung & lokale Erinnerungen**: Umschaltbares helles/dunkles Design, anpassbare Schrift-, Bild- und Kartengrößen sowie optionale lokale Android-Essensplan-Erinnerungen.

## Technologien

- Vue 3 & TypeScript
- Vite & Vitest
- Capacitor (Android)
- SQLite / SQLCipher (auf Android) sowie `sql.js` im lokalen Web-Preview-Modus
- Natives Android-Java-Plugin für verschlüsselten Medienspeicher (`MediaVaultPlugin`) und lokale Benachrichtigungen (`MealReminderPlugin`)

## Projektstruktur

- `app/` – Vue-/Capacitor-Anwendung
- `app/src/components/` – modulare UI-Komponenten (Ansichten, Karten, Modale, Navigation)
- `app/src/services/` – Datenbankzugriff, Repositories, Backup/Crypto, PDF-Export, Shuffle, Statistiken und Parser
- `app/src/styles/` – Designsystem-Tokens (`tokens.css`) und globales Styling
- `app/android/` – natives Android-Projekt inkl. `MediaVaultPlugin` und `MealReminderPlugin`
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

## Datenschutz & Offline-Betrieb

- Die App arbeitet vollständig offline ohne eigene Server, Cloud-Dienste, Tracking oder Telemetrie.
- Im `AndroidManifest.xml` ist `android.permission.INTERNET` per `tools:node="remove"` deaktiviert und `android:allowBackup="false"` gesetzt.
- Auf Android werden Daten lokal in SQLCipher gespeichert, Fotos separat über das `MediaVaultPlugin` (AES-GCM mit Android Keystore) verschlüsselt abgelegt und `.kochbuch`-Archive mit PBKDF2-SHA-256 + AES-256-GCM geschützt.

## Projektstatus

Aktueller vorbereiteter Teststand: `v1.1.0-beta.1` (`versionCode 2`).
Technische Details und offene Geräteprüfungen sind in `docs/` dokumentiert.

## Feedback und Mitarbeit

Fehlerberichte und Verbesserungsvorschläge können über GitHub Issues eingereicht werden. Für Code-Beiträge gelten die Hinweise in [CONTRIBUTING.md](CONTRIBUTING.md).

Bitte keine privaten Familien- oder Zugangsdaten veröffentlichen.

## Lizenz

Copyright (C) 2026 pktmonitor

Dieses Projekt ist unter der GNU General Public License Version 3.0 (GPL-3.0-only) lizenziert.

Die vollständigen Lizenzbedingungen stehen in der Datei `LICENSE`.
Drittanbieter-Komponenten behalten ihre jeweiligen Lizenzbedingungen.
