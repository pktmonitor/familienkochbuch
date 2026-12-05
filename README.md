# Familienkochbuch

Ein digitales Familienkochbuch zur Verwaltung von Rezepten,
Familienvorlieben, Essensplanung und Kochhistorie.

## Funktionen

- Rezepte anlegen, bearbeiten und organisieren
- Zutaten und Rezeptbilder verwalten
- Familienmitglieder und Essensvorlieben berücksichtigen
- Wochenplanung und Tagesübersicht
- Zufällige Essensvorschläge mit Shuffle
- Kochhistorie mit automatischem Tagesabschluss
- Lokale Datenspeicherung

## Technologien

- Vue 3
- TypeScript
- Vite
- Capacitor
- SQLite
- Vitest

## Projektstruktur

- `app/` – eigentliche Anwendung
- `app/src/` – Vue-Komponenten und Anwendungslogik
- `app/src/services/` – Datenbank und Fachlogik
- `app/android/` – Android-Projekt
- `docs/` – technische und fachliche Dokumentation
- `templates/` – Entwicklungsvorlagen
- `AGENTS.md` – Arbeitsanweisungen für Coding-Agenten

## Entwicklung

Im Ordner `app/` ausführen:
`npm install`, `npm run test` und `npm run build`.

## Android-Debug-APK

Im Ordner `app/` zunächst `npx cap sync android` ausführen.
Danach in `app/android/` den Befehl `./gradlew assembleDebug` ausführen.

Die APK liegt anschließend unter:
`app/android/app/build/outputs/apk/debug/app-debug.apk`

Private Signaturschlüssel gehören nicht in dieses Repository.

## Datenschutz

Die Anwendung verwendet eine lokale SQLite-Datenbank
und verfolgt einen Offline-first-Ansatz.

## Projektstatus

Das Familienkochbuch wird aktiv weiterentwickelt.
Technische Details und Funktionen sind in `docs/` dokumentiert.


## Feedback und Mitarbeit

Fehlerberichte und Verbesserungsvorschläge können über GitHub Issues
eingereicht werden. Für Code-Beiträge gelten die Hinweise in
[CONTRIBUTING.md](CONTRIBUTING.md).

Bitte keine privaten Familien- oder Zugangsdaten veröffentlichen.


## Lizenz

Copyright (C) 2026 pktmonitor

Dieses Projekt ist unter der GNU General Public License
Version 3.0 (GPL-3.0-only) lizenziert.

Die vollständigen Lizenzbedingungen stehen in der Datei `LICENSE`.
Drittanbieter-Komponenten behalten ihre jeweiligen Lizenzbedingungen.
