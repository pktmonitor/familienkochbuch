# 10 – Lokaler KI-Entwicklungsablauf, Kontext und Git/GitHub

## 1. Grundprinzip

Die KI soll nicht bei jeder Aufgabe den ganzen Gesprächsverlauf oder alle Projektdokumente im Kontext halten. Der dauerhafte Projektstand liegt in Markdown-Dokumenten und im Code-Repository. Pro Aufgabe werden nur die relevanten Dokumente gelesen.

## 2. Vorschlag für lokale Werkzeuge

- VS Code als Editor.
- Ollama zum lokalen Ausführen des Coding-Modells.
- Aider oder ein vergleichbarer Coding-Agent, der lokale Projektdateien lesen und bearbeiten kann.
- Git zur lokalen Versionsverwaltung.
- Optional privates GitHub-Repository als zusätzliche Sicherung des reinen Quellcodes und der Dokumentation.

Lokales Modell zunächst mit einem quantisierten Coding-Instruct-Modell der 7B-Klasse testen. Auf dem vorhandenen Rechner mit RX 6800 XT 16 GB VRAM und 16 GB RAM zunächst moderates Kontextfenster (z. B. 8K–16K) testen; bei stabiler Leistung auf 24K/32K erhöhen. 14B-Modell erst nach Speicher- und Geschwindigkeitstest probieren. Modellname und Kontextgrenze bei Projektstart anhand des tatsächlichen Ollama-Model-Tags prüfen.

## 3. Kontextmanagement

- Dauerhafte Grundregeln: `AGENTS.md`.
- Gesamter Funktionsumfang: `docs/00_SCOPE.md`.
- Architektur: `docs/01_ARCHITECTURE.md`.
- Pro Aufgabe nur passende Fachdatei(en) lesen.
- `README.md` und offene Entscheidungen bei jeder größeren Aufgabe berücksichtigen.
- Nach Architektur-/Schemaänderung Dokumentation aktualisieren.
- `CHANGELOG.md` bei jeder abgeschlossenen Funktion ergänzen.
- Lange Gespräche nicht als einzige Wissensquelle verwenden.

Das Kontextfenster ist Arbeitsgedächtnis, nicht Projektspeicher. 8K kann für kleine, eng eingegrenzte Aufgaben reichen; für Aufgaben mit mehreren Dateien sind 16K–32K ein sinnvolleres Ziel. Das tatsächliche Limit hängt vom Modell, Quantisierung, Tooling und Prompt ab.

## 4. Einzelaufgaben statt Mega-Prompt

Jede Aufgabe bekommt:
- Ziel
- betroffene Dokumente
- betroffene Module
- klare Akzeptanzkriterien
- verbotene Änderungen
- erwartete Tests

Vor größeren Änderungen soll der Agent erst einen Plan zeigen. Erst nach Prüfung implementieren.

## 5. Git-Strategie

- Git lokal ab dem ersten Arbeitstag verwenden.
- Kleine Commits nach funktionierenden, getesteten Meilensteinen.
- Branch für größere Features.
- Vor riskanten Datenbank-/Security-Änderungen einen sauberen Commit und zusätzliches Backup.
- Fehlerhafte KI-Änderungen per Git zurücksetzen, nicht durch manuelles Löschen beliebiger Dateien.

## 6. Privates GitHub

Empfohlen als zusätzliche Sicherung für Quellcode und Dokumentation, nicht als Datenserver.

Nie hochladen:
- SQLite-Datenbank mit Familiendaten.
- Rezept- und Vorratsfotos.
- Export-/Backupdateien.
- APK-Signaturschlüssel oder `keystore.properties`.
- Passwörter, Token oder private `.env`-Dateien.
- lokale Konfigurationsdateien mit Geheimnissen.

`.gitignore` mindestens für:
- `node_modules/`, Build-Ausgaben, temporäre Dateien.
- lokale Datenbanken `*.db`, `*.sqlite`, `*.sqlite3`.
- Nutzerfotos und Medienordner.
- `*.kochbuch`, Backup-Archive und Exportdateien.
- `*.jks`, `*.keystore`, `keystore.properties`.
- `.env*` (außer dokumentierte `.env.example` ohne Geheimnisse).
- APK/AAB-Dateien, sofern sie nicht bewusst als Release-Artefakt separat behandelt werden.

Privates GitHub verhindert öffentlichen Zugriff, ist aber weiterhin ein Online-Dienst. Nur Code/Dokumentation ohne private Familieninhalte hochladen.

## 7. Qualitätsregeln für den Agenten

- Keine Paketversionen erfinden.
- Vor Installation offizielle Dokumentation und Kompatibilität prüfen.
- Änderungen klein halten.
- Linter, Typprüfung und Tests ausführen.
- Fehlgeschlagene Tests ehrlich berichten.
- Keine `any`-Flächen, Platzhalterfunktionen oder Pseudocode als fertig ausgeben.
- Kein Commit ohne Nutzerfreigabe, solange nichts anderes vereinbart ist.
