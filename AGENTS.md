# Arbeitsregeln für KI-Coding-Agenten

## 1. Vor jeder Änderung

1. Lies `README.md`.
2. Lies `docs/00_SCOPE.md` und `docs/11_DECISIONS_OPEN_QUESTIONS.md`.
3. Lies die zur Aufgabe passenden Dateien. Lies nicht blind das ganze Projekt, wenn nur ein Modul betroffen ist.
4. Untersuche zuerst den vorhandenen Code und die Tests. Erfinde keine bereits vorhandenen APIs neu.
5. Schreibe vor größeren Änderungen einen kurzen Umsetzungsplan mit Dateien, Datenbankauswirkungen und Tests.

## 2. Nicht verhandelbare Projektregeln

- Android-App für ein einzelnes Gerät je Installation.
- Vollständig offline; keine Server-, Cloud-, Tracking-, Werbe- oder Telemetrie-Funktionen.
- Keine `INTERNET`-Berechtigung. Nach jeder Änderung an Android-Abhängigkeiten das zusammengeführte Manifest kontrollieren.
- Keine Rezepte, Fotos, Datenbanken, Backups, Exportdateien, Kennwörter oder Schlüssel in Git einchecken.
- Keine Datenbank löschen oder neu anlegen, um einen Fehler zu umgehen.
- Bestehende Benutzerdaten bei Updates und normalen Änderungen erhalten.
- Import niemals ohne Vorschau und ausdrückliche Bestätigung ausführen.
- Import darf vorhandene Datensätze nicht stillschweigend überschreiben.
- Löschungen klar bestätigen; reversible Bedienaktionen möglichst rückgängig machen können.
- Die fachlichen Ausschlüsse aus `docs/00_SCOPE.md` nicht eigenmächtig wieder einführen.
- Keine externe Webressource, Schriftart, Bilddatei, JavaScript-Datei oder API zur Laufzeit laden.

## 3. Architekturregeln

- UI, Anwendungslogik, Datenzugriff, Dateispeicher und native Plattformfunktionen trennen.
- Komponenten greifen nicht direkt auf SQL zu. Datenzugriff läuft über Repository-/Service-Schichten.
- Keine SQL-Abfragen in UI-Komponenten.
- Datenbankänderungen ausschließlich über versionierte Migrationen.
- IDs stabil und eindeutig erzeugen (UUID).
- Zeitstempel einheitlich speichern; Anzeige in lokaler Gerätezeit.
- Fotos als private Medienobjekte verwalten, nicht als zufällige verstreute Pfade.
- Datei- und Datenbankänderungen möglichst transaktional oder mit Wiederherstellungsstrategie durchführen.
- Designwerte zentral über Design-Tokens steuern.
- Responsive Layouts und Android-Schriftvergrößerung berücksichtigen.

## 4. Qualitätsregeln

- TypeScript strikt verwenden; `any` nur begründet und lokal begrenzen.
- Eingaben validieren, Fehler verständlich anzeigen und intern protokollieren, ohne persönliche Inhalte zu protokollieren.
- Für Geschäftslogik Unit-Tests schreiben.
- Für Datenbankfunktionen Integrationstests schreiben.
- Für kritische Abläufe UI-/Gerätetests vorsehen.
- Nach jeder Änderung Linter, Typprüfung und relevante Tests ausführen.
- Keine Tests überspringen oder abschwächen, nur damit ein Build grün wird.
- Keine Paketversionen raten. Aktuelle offizielle Dokumentation und Paketkompatibilität prüfen.
- Sicherheitsbehauptungen nie als absolute Garantie formulieren.

## 5. Arbeitsablauf

1. Anforderungen und Akzeptanzkriterien benennen.
2. Betroffene Dateien nennen.
3. Kleinste sinnvolle Änderung implementieren.
4. Tests ausführen und Ergebnis berichten.
5. Dokumentation aktualisieren, falls Verhalten, Schema oder Architektur sich ändern.
6. Keine Git-Commits ohne ausdrückliche Freigabe des Nutzers, sofern der Nutzer nicht später einen automatisierten Commit-Ablauf festlegt.

## 6. Ausgabe jeder Coding-Aufgabe

Berichte kurz:
- Was wurde geändert?
- Welche Dateien wurden geändert?
- Welche Tests wurden ausgeführt und mit welchem Ergebnis?
- Gibt es offene Punkte oder Risiken?
- Muss ein Dokument aktualisiert werden?
