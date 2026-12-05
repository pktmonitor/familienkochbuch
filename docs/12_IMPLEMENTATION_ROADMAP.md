# 12 – Implementierungsreihenfolge

Diese Roadmap beschreibt die Reihenfolge. Ziel bleibt der gesamte definierte Umfang von Version 1.0.

## Phase 0 – Geräte- und Toolprüfung

- Smartphone-Modell/Android-Version erfassen.
- Linux-Distribution erfassen.
- Node.js, Android Studio und Android SDK prüfen.
- Ollama und lokales Coding-Modell testen.
- Git initialisieren.
- Projektordner und Dokumentation ins Repo aufnehmen.

**Ergebnis:** reproduzierbare Entwicklungsumgebung.

## Phase 1 – Technik-Prototyp

- Capacitor-Projekt mit Vue/TypeScript aufsetzen.
- Android-App im Emulator und auf echtem Gerät starten.
- SQLite-Plugin-Kandidaten testen.
- Daten speichern, App schließen, neu starten, Daten wieder lesen.
- App-Manifest prüfen: keine INTERNET-Berechtigung.
- Dateispeicherung und Fotoauswahl testen.
- SQLCipher- und Keystore-Prototyp evaluieren.

**Ergebnis:** Entscheidung für Framework-/Pluginversionen und Security-Design.

## Phase 2 – Grundgerüst und Designsystem

- Navigation und Seitenrahmen.
- warme Farbpalette, Typografie, Tokens.
- responsive Komponenten.
- Darstellungseinstellungen.
- Basis für Tests und Fehlerbehandlung.

**Ergebnis:** navigierbare App mit finaler Designgrundlage.

## Phase 3 – Datenbank und Rezepte

- Migrationen und Repositories.
- Rezept-CRUD.
- Zutaten, Einheiten, Schritte und Fotos.
- Suche, Filter, Favoriten.
- Portionsskalierung mit ausdrücklich bestätigbarer Übernahme als neuer Rezeptstandard (Unit-Tests vorhanden; Android-Gerätetest offen).
- PDF-Export.

**Ergebnis:** vollständige Rezeptverwaltung.

## Phase 4 – Familie und Wochenplanung

- Familienmitglieder.
- Vorlieben.
- Wochenplan mit drei Slots je Tag.
- Drei-Tage-Fenster mit Gesten und Pfeilen.
- Portionen je Plan-Eintrag.

**Ergebnis:** manuelle Essensplanung.

## Phase 5 – Shuffle und Kochhistorie

- Zufallslogik.
- A/B/C-Vorschläge.
- Kategorie separat neu mischen.
- Annahme/Sperren bestätigter Vorschläge.
- Wochen-Shuffle mit Einzelbestätigung.
- Gekocht-Markierung, Historie und Rückgängigmachen.

**Ergebnis:** Planung und Kochhistorie verbunden.

## Phase 6 – Vorrat

- Lagerort-Hierarchie.
- Vorratseinträge und Mengen.
- Produkt- und Lagerortfotos.
- Suche und Filter.

**Ergebnis:** digitale Vorratsübersicht.

## Phase 7 – Sicherheit, Import/Export und Backup

- finaler Verschlüsselungspfad.
- passwortgeschütztes Exportformat.
- selektiver Rezeptexport.
- Importvorschau und Konfliktregeln.
- vollständiges manuelles Backup/Restore.
- PDF- und Medienprüfung.

**Ergebnis:** Datenaustausch und Wiederherstellung.

## Phase 8 – Update- und Qualitätssicherung

- Migrationstest über Versionen.
- Update der installierten APK.
- Offline-/Manifest-/Backup-Test.
- UI-Tests bei verschiedenen Schrift- und Displaygrößen.
- Fehlerbehebung und Release-Checkliste.

**Ergebnis:** freigabefähige Version 1.0 APK.

## Regel für jede Phase

Kein Übergang zur nächsten Phase, solange die Akzeptanztests der aktuellen Phase nicht bestanden sind. Jede Phase endet mit aktualisierter Dokumentation und einem getesteten Git-Stand.
