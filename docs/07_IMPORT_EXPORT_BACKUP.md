# 07 – Import, Export, Backup und Wiederherstellung

## 1. Drei verschiedene Vorgänge

### A. Rezept-/Datenaustausch
Für das Teilen mit einem Familienmitglied. Nutzer wählt gezielt Rezepte oder Datenbereiche.

### B. Vollständiger Export
Für die Übertragung eines möglichst vollständigen Datenbestands auf ein anderes Smartphone. Muss nicht identisch mit einem Gerätebackup sein.

### C. Backup
Für die Wiederherstellung des eigenen Geräts nach Verlust, Defekt oder Neuinstallation. Enthält die vollständigen App-Daten und notwendige Medien.

Diese Vorgänge in der Oberfläche klar trennen.

## 2. Dateiformat

Vorgeschlagene Dateiendung: `.kochbuch`.

Archiv enthält logisch:
- `manifest.json` mit Formatversion, Exporttyp, Erstellungszeitpunkt, App-Version und enthaltenen Datenbereichen.
- strukturierte Datendateien (z. B. JSON je Entität oder eine versionierte SQLite-Datenkopie; vor Umsetzung festlegen).
- `media/` mit zugehörigen Fotos.
- Prüfsummen für Datendateien und Medien.
- verschlüsselten Container bzw. verschlüsselte Nutzdaten.

Keine Gerätepfade, Keystore-Schlüssel oder Klartextgeheimnisse exportieren.

## 3. Exportoptionen

- Ein Rezept.
- Mehrere ausgewählte Rezepte.
- Alle Rezepte.
- Optional Familienmitglieder und Vorlieben.
- Optional Wochenplan.
- Optional Kochhistorie.
- Optional Vorräte, Lagerorte und Fotos.
- Vollständiger Export.

Optionale personenbezogene Bereiche standardmäßig nicht ungefragt mitexportieren; vor Export eine klare Inhaltsübersicht zeigen.

## 4. Verschlüsselung

- Export wird vor dem Speichern verschlüsselt.
- Passwort wird vom Nutzer festgelegt.
- Etabliertes, versioniertes Verschlüsselungsverfahren verwenden.
- Für passwortbasierte Schlüsselableitung einen aktuellen, geprüften KDF verwenden; Algorithmus und Parameter nach Sicherheitsprüfung und Performance-Test festlegen.
- Authentifizierte Verschlüsselung verwenden, damit Manipulation erkannt wird.
- Passwort nicht im Export speichern.
- Ohne Passwort keine Wiederherstellung ermöglichen.

## 5. Importablauf

1. Datei über Android-Dateiauswahl wählen.
2. Dateityp und Größe prüfen.
3. Passwort abfragen.
4. Archiv authentifizieren und entschlüsseln.
5. Manifest, Versionen, Checksummen und Beziehungen prüfen.
6. Temporäre Vorschau erstellen.
7. Anzeigen, welche Datengruppen und wie viele Datensätze importiert werden.
8. Duplikate/Konflikte darstellen.
9. Nutzer wählt, was übernommen wird.
10. Nach Bestätigung Daten in Transaktion bzw. kontrolliertem Import übernehmen.
11. Ergebnisbericht anzeigen.
12. Temporäre Dateien bereinigen.

## 6. Konfliktregeln

- Gleiche UUID und gleicher Inhalt: überspringen.
- Gleiche UUID und unterschiedlicher Inhalt: Konflikt zeigen.
- Unterschiedliche UUID, ähnlicher Rezeptname/Zutaten: möglicher Doppelgänger; nicht automatisch zusammenführen.
- Medienreferenzen müssen nach Import auf gültige interne IDs zeigen.
- Ein Import darf bestehende Daten nicht pauschal ersetzen.

## 7. Manuelles Backup

- Alle Daten und alle zugehörigen Medien einbeziehen.
- Datenbankkonsistenz vor dem Export prüfen.
- Archiv verschlüsseln und Prüfsummen speichern.
- Speicherort über Android-Dateiauswahl wählen.
- Datum/Version/Größe in der App anzeigen, ohne Export automatisch hochzuladen.
- Nutzer soll Backups regelmäßig auf PC oder externem Datenträger ablegen können.

## 8. Wiederherstellung

- Backup vor dem Import vollständig prüfen.
- Aktuelle Daten vor einer vollständigen Ersetzung separat sichern.
- Vor Ersetzen klare Warnung und Bestätigung.
- Wiederherstellung auf temporärer Datenbank durchführen, dann kontrolliert aktivieren.
- Bei Fehlern ursprüngliche Datenbank unangetastet lassen.
- Nach Wiederherstellung Anzahl Rezepte, Medien und Datensätze gegen Manifest prüfen.

## 9. Datenschutz beim Teilen

Für das manuelle Teilen einer `.kochbuch`-Datei nutzt die App keine Cloud-Dienste; direkte Synchronisierung zwischen Familiengeräten erfolgt ausschließlich im selben lokalen WLAN. Wählt der Nutzer beim manuellen Export jedoch eine Online-App im Android-Teilen-Menü, wird die Datei über diesen Drittdienst versendet. Für möglichst lokale Übergabe direkt die WLAN-Synchronisierung, USB oder Offline-Dateiübertragung nutzen.


## 10. Android-Systembackups

Automatische Android-Systembackups und Geräteübertragungen sind für die App
nicht der vorgesehene Sicherungsweg.

Die Android-Konfiguration verwendet:
- `android:allowBackup="false"`
- `@xml/data_extraction_rules` mit Ausschlüssen für Cloud-Backup und
  Geräte-zu-Geräte-Übertragung
- `@xml/backup_rules` als Legacy-Regeln für ältere Android-Versionen

Die Regeln schließen die privaten Datei-, Datenbank- und Einstellungsbereiche
aus. Fotos liegen zusätzlich unter `noBackupFilesDir`.

Die manuelle Export-/Backup-Funktion bleibt davon unabhängig. Die endgültige
Konfiguration muss im zusammengeführten Android-Manifest und auf dem Zielgerät
überprüft werden.
