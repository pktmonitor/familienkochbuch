# 01 – Technische Architektur

## 1. Architekturziele

- Offline-first und ausschließlich lokale Datenhaltung.
- Keine Netzwerkkommunikation durch die App.
- Klare Trennung zwischen Oberfläche, Fachlogik, Datenbank und Dateispeicher.
- Module sollen unabhängig getestet und erweitert werden können.
- App-Updates dürfen Nutzerdaten nicht verlieren.
- Export/Import und Backup müssen versionierte, prüfbare Formate verwenden.

## 2. Vorgeschlagener Technologie-Stack

| Bereich | Vorschlag | Status |
|---|---|---|
| Android-Hülle | Capacitor, aktuelle stabile Version bei Projektstart | Vorschlag |
| UI-Framework | Vue 3 + TypeScript + Vite | Vorschlag, vor Bootstrap bestätigen |
| Navigation | Vue Router | Vorschlag |
| Zustandsverwaltung | Pinia oder schlanke modulare Stores | Vor Prototyp entscheiden |
| Datenbank | SQLite über geprüften Capacitor-Plugin-Adapter | Muss getestet werden |
| DB-Verschlüsselung | SQLCipher-Kandidat | Sicherheits-/Lizenz-/Kompatibilitätstest erforderlich |
| Lokale Medien | Capacitor Filesystem/native private Dateien | Festes Prinzip, Plugin offen |
| Schlüsselverwaltung | Android Keystore über native Bridge/Plugin | Prototyp erforderlich |
| Tests | Vitest plus Geräte-/UI-Tests | Vorschlag |
| Android-Build | Android Studio und SDK | Erforderlich |

Vue 3 + TypeScript + Vite ist eine Empfehlung, keine bereits installierte Abhängigkeit. Vor der endgültigen Wahl einen kleinen Proof of Concept erstellen und prüfen, ob das lokale Coding-Modell damit zuverlässig arbeitet.

## 3. Schichten

### UI-Schicht
- Seiten, Komponenten, Formulare, Navigation.
- Keine SQL-Abfragen und keine Dateisystemlogik in UI-Komponenten.
- UI ruft Anwendungsfälle/Services auf.

### Anwendungs-/Fachschicht
- Rezeptverwaltung
- Wochenplanung
- Shuffle-Engine
- Kochhistorie
- Familienvorlieben
- Vorratsverwaltung
- Import/Export
- Backup/Wiederherstellung
- PDF-Erstellung

Diese Schicht enthält nachvollziehbare Geschäftsregeln und soll möglichst ohne Android-UI testbar sein.

### Repository-Schicht
- `RecipeRepository`
- `FamilyRepository`
- `WeeklyPlanRepository`
- `CookingHistoryRepository`
- `PantryRepository`
- `MediaRepository`
- `SettingsRepository`
- `ImportExportRepository`

Repositories kapseln SQLite-Abfragen und liefern typisierte Datenobjekte.

### Infrastruktur-Schicht
- SQLite-Adapter und Migrationen
- privater Dateispeicher
- Fotoaufnahme/Bildauswahl
- Verschlüsselung und Schlüsselverwaltung
- Dateiauswahl/Android Share Sheet
- PDF-Generierung
- Backup-Archiv

## 4. Modulstruktur (Vorschlag)

```text
src/
  app/                 # App-Einstieg, Router, globale Stores
  components/          # wiederverwendbare UI-Komponenten
  features/
    recipes/
    family/
    planner/
    shuffle/
    history/
    pantry/
    transfer/
    settings/
  application/         # Use-Cases und Abläufe
  domain/              # fachliche Modelle und Regeln
  data/
    repositories/
    database/
    migrations/
  platform/
    files/
    camera/
    crypto/
    sharing/
  styles/              # globale Tokens und responsive Regeln
  utils/
tests/
```

## 5. Datenfluss

Beispiel: „Rezept als gekocht markieren“

UI → `MarkPlannedItemCooked` Use-Case → Transaktion im Repository → `planned_items` aktualisieren und `cooking_events` anlegen → UI aktualisieren.

Beispiel: „Foto hinzufügen“

UI → Bildauswahl/Kamera → Bildvalidierung und Kopie in privaten App-Speicher → optional verschlüsseln → Metadaten in `media_assets` speichern → Referenz an Rezept/Vorrat hängen.

## 6. Offline-Architektur

- Alle benötigten HTML-, CSS-, JavaScript- und Schriftdateien werden in der APK ausgeliefert.
- Keine extern geladenen Bibliotheken, Fonts, Bilder oder APIs zur Laufzeit.
- Keine Server-Synchronisierung.
- Keine INTERNET-Berechtigung im finalen Android-Manifest.
- Bei jeder neuen nativen Abhängigkeit das zusammengeführte Manifest und den finalen APK-Inhalt erneut prüfen.
- Die Android-Dateiauswahl und das Teilen-Menü dürfen für manuell vom Nutzer ausgelöste Vorgänge verwendet werden. Wählt der Nutzer eine Online-App zum Versenden, verarbeitet diese andere App die Datei; das ist keine automatische Netzwerkfunktion der Kochbuch-App.

## 7. Responsive Layout

- CSS Grid/Flexbox und relative Layouts verwenden.
- Schmale Smartphones als primäres Ziel.
- Android-Schriftgrößen-Skalierung berücksichtigen.
- Hoch- und Querformat testen.
- Bei breiteren Displays dürfen zusätzliche Spalten angezeigt werden; auf schmalen Geräten bleiben Inhalte gut bedienbar.

## 8. Plugin-Auswahl SQLite

Kandidaten für einen Prototyp:
- `@capacitor-community/sqlite`
- `@capawesome-team/capacitor-sqlite`

Vor der Auswahl prüfen:
- Kompatibilität mit der konkret gewählten Capacitor-Hauptversion.
- aktuelle Wartung und Issues.
- Android-Build/ABI-Kompatibilität.
- SQLCipher-Unterstützung, Lizenzhinweise und anwendbare Export-/Importpflichten.
- Transaktionen, Migrationen, WAL-Modus und Fehlerbehandlung.
- Datenbankdatei im privaten internen App-Speicher.

Die Anwendung verwendet eine eigene `DatabaseAdapter`-Schnittstelle, damit das Plugin später austauschbar bleibt.

## 9. Prototyp vor der Hauptentwicklung

Der erste technische Prototyp soll nur:
1. leere Capacitor-App starten,
2. Vue/TypeScript-Oberfläche anzeigen,
3. SQLite-Datenbank öffnen,
4. einen Datensatz schreiben und lesen,
5. App beenden und neu starten,
6. denselben Datensatz weiter lesen,
7. das Netzwerk-/Manifest-Prüfverfahren demonstrieren.

Erst nach erfolgreichem Prototyp werden endgültige Paketversionen und Datenbank-Plugin festgelegt.
