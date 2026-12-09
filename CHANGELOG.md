# Änderungsverlauf

Alle nachvollziehbaren Änderungen am Familienkochbuch werden in dieser Datei dokumentiert.

## [1.1.0-beta.1]

Änderungen seit dem Basis-Testrelease `v1.0.0-beta.1` (umgesetzte Ausbauphasen 1 bis 4 sowie UI- und Workflow-Verbesserungen).

### Added
- **Startseite mit Tagesübersicht & Kennzahlen**: Neue ruhige Einstiegsansicht („Heute auf dem Tisch“, Kennzahlen für Rezepte, Favoriten und Familie sowie Bereich für Lieblingsrezepte).
- **Verschlüsseltes Backup & Teilen (`.kochbuch`)**:
  - Vollständiges Offline-Backup aller Rezepte, Zutaten, Schritte, Familienprofile, Vorlieben, Wochenpläne, Wochenvorlagen, Kochhistorie, Vorräte, Lagerorte und Mediendateien (`BackupService`, `BackupRestoreView.vue`).
  - Separater Export einzelner oder mehrerer ausgewählter Rezepte zum Teilen (optional mit Familienvorlieben).
  - Mehrstufiger Import mit Entschlüsselung, Integritätsprüfung und Vorschau vor jeder Übernahme (selektiver Merge mit Konfliktlösung oder vollständige Wiederherstellung inklusive automatischer Sicherheitskopie vor dem Überschreiben).
- **A4-PDF-Rezeptexport**: Vollständig offline erzeugter PDF-Export für einzelne Rezepte mit aktueller skalierter Portionszahl, Zutaten, Zubereitungsschritten und optionalem eingebettetem Rezeptfoto (`pdf-export-service.ts`).
- **Vorrats- & Lagerortverwaltung (`PantryView.vue`, `pantry-repository.ts`)**:
  - Vorräte mit Menge, Einheit, optionalem Mindesthaltbarkeitsdatum (MHD) inklusive Statuskennzeichnung („Abgelaufen“, „Bald fällig“) sowie Suche und Filterung.
  - Hierarchische Lagerorte (z. B. Raum → Schrank → Fach) mit geschütztem Löschen (Verschieben in Zielort oder Hochstufen von Unterorten).
  - Strikt getrennte Verwaltung von Produktfotos und Ortsfotos.
- **Wochenvorlagen & Woche kopieren (`weekly-template-repository.ts`, `WeeklyPlanView.vue`)**:
  - Bestehende Wochen als benannte Vorlagen speichern, umbenennen, löschen und in beliebige Kalenderwochen übernehmen.
  - Vorherige, nächste, aktuelle oder per Datum gewählte Woche direkt in die Zielwoche kopieren – ausschließlich mit geplanten (nie bereits gekochten) Mahlzeiten und mit Konfliktvorschau vor dem Überschreiben.
- **Kochstatistiken (`HistoryStatisticsSection.vue`, `cooking-stats-service.ts`)**:
  - Auswertung tatsächlicher Kochvorgänge (automatisch abgeschlossene Einträge bleiben ausgeschlossen): Kennzahlen, Top-10-Rezepte mit letztem Kochdatum, monatliche Übersicht, 12-Monats-Jahresübersicht, meistgekochte Kategorien, lange nicht gekochte Rezepte (≥ 30 / 60 / 90 Tage) und noch nie gekochte Rezepte.
- **Zutaten-Schnelleingabe (`ingredient-parser.ts`, `RecipeFormModal.vue`)**: Mehrzeilige Texteingabe für Zutaten mit Live-Vorschau, automatischer Mengen-/Einheitenerkennung, Korrekturmöglichkeit und Wahl zwischen Anhängen oder Ersetzen.
- **Persönliche Darstellung & lokale Erinnerungen (`DisplaySettingsView.vue`, `display-settings.ts`, `meal-reminder-service.ts`)**:
  - Pro Gerät anpassbares Design („Warmes Kochbuch“ / Dunkles Design), Schriftgröße (Normal / Groß / Sehr groß), Karten-Bildgröße (16:9 / 4:3 / 1:1) und Kartenabstand.
  - Optionale lokale Essensplan-Erinnerungen für Android über natives Plugin (`MealReminderPlugin`, `AlarmManager` + `BootReceiver`, standardmäßig deaktiviert und ohne Benachrichtigung an ungeplanten Tagen).
- **Rezeptarchiv & Duplikat-Prüfung**: Archivieren statt endgültigem Löschen mit Rückgängig-Aktion im Banner und Wiederherstellung aus dem Archiv; Hinweis bei der Neuanlage auf exakte oder ähnliche vorhandene Rezeptnamen (`recipe-similarity.ts`).

### Improved
- **Wochenplanung ohne Mitessenden-Zwang**: Die Personenauswahl pro geplanter Mahlzeit sowie entsprechende Pflichtprüfungen und Fehlermeldungen beim Planen oder Shuffle-Übernehmen wurden aus dem Wochenplan-Workflow entfernt.
- **Direkte Shuffle-Steuerung & Vorschlagsfenster**:
  - Zwei direkt sichtbare Aktionen für **Tages-Shuffle** („Tag / Neu mischen“) und **Wochen-Shuffle** („Woche mischen“) inklusive direkter Auswahl berücksichtigter Familienmitglieder (`Alle`, einzelne Personen, `Ohne Vorlieben`) und Zeitraum-Ausschluss kürzlich gekochter Gerichte.
  - Separates Vorschlags-Pop-up mit Wechsel zwischen vorbereiteten Tagen, Einzel-Neuwürfeln pro Gang (`↻ Neu`), komplettem Neuwürfeln und expliziter Rückfrage vor dem Ersetzen bereits geplanter Gerichte.
  - Strikte Berücksichtigung von Vorlieben im Shuffle: Gerichte, die mindestens eine ausgewählte Person nicht mag, werden nicht vorgeschlagen; positive Vorlieben erhöhen die Auswahlchance.
- **Familienvorlieben gezielt getrennt**: Verwaltung der Familienmitglieder, Vorlieben pro Person/Rezept, Anzeige in der Rezeptdetailansicht und Personenfilter in der Rezeptsammlung sowie im Shuffle bleiben vollständig erhalten.
- **Deutsche Vereinheitlichung & Rezeptpflege**:
  - Einheitliche deutsche Kategorien (`Hauptgericht`, `Suppe / Vorspeise`, `Beilage`) mit Erkennung historischer türkischer Bezeichnungen (`recipe-categories.ts`) bei Erhalt individueller Kategorien sowie deutsches Datums- und Zahlenformat.
  - Direktes Umschalten des Favoritenstatus auch in der geöffneten Rezeptdetailansicht, schneller Favoriten-Filter, Sortierung (Standard, Zuletzt gekocht, Name A–Z, Favoriten zuerst) und dauerhaft speicherbare Portionsskalierung (`recipe-scaling.ts`).
- **Erweiterte Kochhistorie**: Monats-, Wochen- und Tageskalender, globale Suche nach Rezept oder kochender Person, nachträgliches Eintragen und Bearbeiten von Einträgen inklusive optionaler Angabe von Person und Kochfoto.
- **Release-Konfiguration**: Android `versionCode` auf `2` und `versionName` auf `1.1.0-beta.1` aktualisiert; Paket- und Backup-Versionsangaben angeglichen.

### Fixed
- **Rezept- und UI-Korrekturen**:
  - Favoritenstatus wird nach Änderungen unmittelbar und konsistent in Karten und geöffneter Detailansicht aktualisiert.
  - Historische Rezepteinträge bleiben beim Archivieren von Rezepten erhalten und lassen sich auch aus Suche und Statistiken direkt öffnen.
  - Konfliktfreies Rückgängigmachen bzw. Ersetzen bereits geplanter Gerichte im Shuffle ohne versehentliches Überschreiben bereits gekochter Einträge.
  - Fehlerbehebungen beim TypeScript-/Vite-Produktionsbuild und der Test-Suite (u. a. typsichere Props für die extrahierten Views, korrekte Datumsbehandlung in Statistiken sowie bereinigte Mock-Bridges in SQLite- und Backup-Tests).

### Design
- **Neues zentrales Designsystem (`app/src/styles/tokens.css`)**: Harmonische Kochbuch-Farbpalette mit warmem Creme (`#FAF7F2`), Weiß (`#FFFFFF`), warmem Beige (`#F1EDE5`), gedecktem Salbeigrün (`#3D6B58`), Terrakotta (`#C46D4E`) und warmem Anthrazit (`#2B2A28`) sowie vollständigem Dark-Theme.
- **Mobile Navigation & aufgeräumte Startseite**: Feste 5-Tab-Bottom-Navigation (`Heute`, `Rezepte`, `Wochenplan`, `Vorrat`, `Mehr`), kompakter App-Header und Entfernung doppelter Navigationskacheln auf der Startseite.
- **Fokussierte Heute-Ansicht (`TodayView.vue`)**: Bei geplanten Gerichten wird der einleitende Überschriftenblock ausgeblendet, sodass die großen Rezeptbilder und Aktionsbuttons im Vordergrund stehen.
- **Modulare Komponentenstruktur**: Aufteilung der Oberflächen in eigene Vue-SFCs (`TodayView`, `WeeklyPlanView`, `HistoryView`, `HistoryStatisticsSection`, `FamilyView`, `RecipesView`, `PantryView`, `BackupRestoreView`, `DisplaySettingsView`, `MoreHubView`, `RecipeDetailModal`, `RecipeFormModal`, `RecipeCard`, `AppHeader`, `BottomNavigation`).

### Security
- **Offline-Only-Durchsetzung**: `android.permission.INTERNET` bleibt per `tools:node="remove"` im `AndroidManifest.xml` entfernt; keine externen Schriftarten, APIs, Cloud-Dienste oder Telemetrie; `android:allowBackup="false"` bleibt aktiv.
- **Verschlüsselte Backups**: `.kochbuch`-Archive nutzen AES-256-GCM mit PBKDF2-SHA-256 (`600.000` Iterationen), Zufalls-Salt/IV sowie SHA-256-Daten- und Medien-Prüfsummen.
- **Geräteschutz ohne Keystore-Export**: Gerätespezifische Android-Keystore-Schlüssel des `MediaVault` werden niemals exportiert; beim Import/Wiederherstellen werden Medien auf dem Zielgerät neu in den jeweiligen lokalen Vault verschlüsselt.

---

## [1.0.0-beta.1]
- Erstes funktionales Test-Release des Familienkochbuchs (Grundfunktionen für Rezepte, Zutaten, Fotos, Familienmitglieder/Vorlieben, Wochenplan, Shuffle, Kochhistorie und lokale SQLite-Speicherung).

## [Planung 0.1] – 2026-11-08
- Erste strukturierte technische Projektdokumentation erstellt.
- Umfang aus den abgestimmten Anforderungen abgebildet.
- Architektur, Datenbankmodell, UI/UX, Sicherheit, Import/Export, Backup, Updates, Tests und KI-Arbeitsweise dokumentiert.
- Technische Entscheidungen, die noch einen Prototyp oder Gerätestest benötigen, als offen markiert.
