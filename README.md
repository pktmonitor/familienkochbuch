# Familienkochbuch – Technischer Projektplan

**Dokumentationsstand:** 0.1 (Planungsgrundlage, noch kein Programmcode)  
**Zielplattform:** Android, ein Smartphone pro Installation  
**Arbeitsprinzip:** Offline-first, lokale Datenhaltung, manueller Datenaustausch

## Wozu dieses Paket dient

Dieses Verzeichnis ist die dauerhafte Wissensbasis für die Entwicklung. Es ersetzt nicht den Quellcode und ist auch kein einzelner Riesenprompt. Die KI soll jeweils nur die Dokumente lesen, die für die aktuelle Aufgabe nötig sind.

## Dokumente

- `AGENTS.md` – dauerhafte Regeln für KI-Coding-Agenten
- `docs/00_SCOPE.md` – verbindlicher Funktionsumfang und Ausschlüsse
- `docs/01_ARCHITECTURE.md` – Architektur und technische Bausteine
- `docs/02_DATABASE.md` – vorgeschlagenes Datenmodell
- `docs/03_SCREENS_UX.md` – Navigation, Seiten und Bedienabläufe
- `docs/04_DESIGN_SYSTEM.md` – warmes Design und responsive Regeln
- `docs/05_FEATURE_BEHAVIOR.md` – genaue Funktionsregeln für Planer, Shuffle, Historie und Vorrat
- `docs/06_PRIVACY_SECURITY.md` – Datenschutz, Bedrohungsmodell und Grenzen
- `docs/07_IMPORT_EXPORT_BACKUP.md` – Austauschdateien, Backup und Wiederherstellung
- `docs/08_UPDATES_MIGRATIONS.md` – App-Updates und Datenbankmigrationen
- `docs/09_TEST_PLAN.md` – Teststrategie und Abnahmekriterien
- `docs/10_AI_WORKFLOW_GIT.md` – lokaler KI-Arbeitsablauf und Git/GitHub
- `docs/11_DECISIONS_OPEN_QUESTIONS.md` – getroffene Vorschläge und offene Entscheidungen
- `docs/12_IMPLEMENTATION_ROADMAP.md` – empfohlene Entwicklungsreihenfolge
- `docs/13_REFERENCE.md` – offizielle technische Referenzen zur erneuten Prüfung
- `docs/features/` – Platz für detaillierte Spezifikationen einzelner Funktionen
- `templates/TASK_TEMPLATE.md` – Vorlage für einzelne KI-Aufgaben

## Wichtig: Status der technischen Entscheidungen

Die fachlichen Anforderungen sind aus dem Gespräch übernommen. Einige technische Entscheidungen sind als **Vorschlag** markiert und müssen vor dem Projektstart anhand des tatsächlichen Android-Smartphones und eines kleinen technischen Prototyps geprüft werden. Insbesondere SQLite-Plugin, SQLCipher, Schlüsselverwaltung und Foto-Verschlüsselung dürfen nicht nur auf dem Papier beschlossen werden.

## Erste Verwendung

1. Dieses Verzeichnis als Projektordner verwenden.
2. `AGENTS.md` als dauerhafte Arbeitsanweisung für den Coding-Agenten einrichten.
3. Vor jeder Aufgabe `docs/11_DECISIONS_OPEN_QUESTIONS.md` und die betroffenen Fach-/Technikdokumente prüfen.
4. Erst nach dem technischen Prototyp die konkreten Paketversionen festlegen.
5. Jede abgeschlossene Aufgabe testen und dokumentieren.

## Nicht enthalten

Dies ist ein Planungspaket. Es enthält noch keine fertige App, keine APK, keine installierbaren Abhängigkeiten und keine persönliche Rezeptdatenbank.
