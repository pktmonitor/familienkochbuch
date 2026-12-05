# Familienkochbuch – Android-App

Die eigentliche Anwendung des Familienkochbuchs.

Technologien: Vue 3, TypeScript, Vite, Capacitor und SQLite.

## Entwicklung

Im App-Verzeichnis:

- `npm install`
- `npm run dev`
- `npm run test`
- `npm run build`

## Android-Build

Zuerst `npx cap sync android` ausführen.
Danach im Verzeichnis `android/` den Befehl `./gradlew assembleDebug` ausführen.

Weitere technische Informationen stehen im Ordner `docs/`
des übergeordneten Projektverzeichnisses.
