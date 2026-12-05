# 03 – Navigation, Bildschirme und Bedienabläufe

## 1. Hauptnavigation

Vorschlag für eine Smartphone-Oberfläche mit vier Haupteinstiegen:

1. **Rezepte**
2. **Wochenplan** (mit gut sichtbarem Shuffle-Einstieg)
3. **Vorrat**
4. **Mehr** (Kochhistorie, Familie, Import/Export, Einstellungen)

Die Navigation soll unten als gut erreichbare Leiste gestaltet sein. Auf breiteren Displays kann ergänzend eine Seitenleiste verwendet werden.

## 2. Rezeptbereich

### Rezeptübersicht
- Suchfeld oben.
- Rezeptsammlung nach Abschnitten: Hauptgerichte, Suppen & Vorspeisen, Beilagen und Ohne Kategorie.
- Lieblingsfilter.
- Rezeptkarten mit großem Foto links, Name und kompakten Angaben rechts; maximal drei Spalten auf großen Displays.
- Primäre Aktion „Rezept hinzufügen“.

### Rezeptdetails
- großes Rezeptfoto.
- Name und Kategorie.
- Zutatenliste mit Mengen/Einheiten.
- Portionsauswahl mit plus/minus und aktueller Skalierung.
- Zubereitungstext.
- Letztes Kochdatum.
- Aktionen: Bearbeiten, Als Favorit markieren, PDF exportieren, Löschen.

### Rezeptformular
- Validierung für Namen, Kategorie und Portionsgröße.
- Zutaten dynamisch hinzufügen/entfernen und sortieren.
- Schritte als mehrzeilige Textfelder oder sortierbare Liste.
- Foto aus Kamera oder Android-Bildauswahl.
- Vor endgültigem Löschen Bestätigung.

## 3. Wochenplan

### Drei-Tage-Fenster
- Standard zeigt drei aufeinanderfolgende Tage.
- Schmale Smartphoneansicht: drei Tageskarten untereinander, damit jede Karte lesbar und bedienbar bleibt.
- Auf breiteren Displays können die drei Tageskarten nebeneinander erscheinen.
- Horizontalwischen links/rechts verschiebt das Fenster um einen Tag.
- Pfeile für Personen, die nicht wischen möchten.
- Anzeige des Datumsbereichs, z. B. „Montag–Mittwoch“.
- Aktion „Zur Woche“/„Zum Wochenanfang“.

### Tageskarte
- Datum/Wochentag.
- Drei Slots: Suppe, Hauptgericht, Beilage.
- Rezeptname oder Platzhalter „Gericht auswählen“.
- Portionenzahl.
- Aktionen je Slot: Auswählen, Ersetzen, Entfernen, Gekocht markieren.
- Ungeliebtes Gericht bei manueller Auswahl nicht blockieren; dezenter Hinweis möglich.

## 4. Shuffle-Bildschirm

- Auswahl: einzelner Tag oder ganze Woche.
- Drei Vorschlagskarten A/B/C.
- Innerhalb jeder Karte separate Zeilen/Kacheln für Suppe, Hauptgericht und Beilage.
- Aktionen je Vorschlag: „Übernehmen“ und „Neu mischen“.
- Jede Kategorie einzeln neu mischen.
- Bestätigte Karte visuell als übernommen kennzeichnen und sperren.
- Wochen-Shuffle: jeder Tag wird separat bestätigt; bereits bestätigte Tage bleiben unverändert.
- Fehlermeldung, wenn keine passende Auswahl vorhanden ist.
- Shuffle darf niemals direkt und ohne Bestätigung den Wochenplan verändern.

## 5. Kochhistorie

- Chronologische Liste nach tatsächlichem Kochdatum.
- Foto optional.
- Gericht, Datum, Portionen und optional kochendes Familienmitglied.
- Filter/Suche nach Rezept und Zeitraum.
- Eintrag bearbeiten oder löschen.
- Rückgängigmachen einer Gekocht-Markierung mit klarer Erklärung, welche Planänderung rückgängig wird.

## 6. Vorrat

### Übersicht
- Suchfeld.
- Filter nach Raum/Lagerort.
- Karten mit Produktfoto, Name und kurzem Lagerort.
- Aktion „Vorrat hinzufügen“.

### Vorratsdetail
- Produktfoto.
- Name und optionale Menge/Einheit.
- Lagerort als lesbarer Pfad, z. B. „Küche › Schrank 2 › Fach 3“.
- Optional Foto vom Schrank/Regal/Fach.
- Optional Haltbarkeitsdatum.
- Bearbeiten und Löschen.

### Lagerortverwaltung
- Räume als oberste Ebene.
- Schränke, Regale, Schubladen und Fächer als Unterebenen.
- Lagerort kann optional ein Foto besitzen.
- Bei Verschieben eines Lagerorts müssen alle darunterliegenden Vorräte korrekt ihren Pfad aktualisieren.

## 7. Familie

- Liste aller Familienmitglieder.
- Mitglied hinzufügen/bearbeiten/löschen.
- Pro Mitglied Liste „Mag ich“ und „Mag ich nicht“.
- Gericht suchen und zur Vorliebenliste hinzufügen.
- Beim Löschen einer Person abhängige Vorlieben entfernen; historische Kochereignisse behalten den Namen als historischen Text-Snapshot oder behalten den Datensatz anonymisiert. Diese genaue Löschregel vor Implementierung festlegen.

## 8. Mehr / Einstellungen

- Kochhistorie
- Familie
- Importieren
- Exportieren
- Backup erstellen
- Backup wiederherstellen
- Darstellung
- Datenschutzinformationen
- App-Version und Lizenzhinweise

## 9. Darstellungseinstellungen

- Icon-Größe: klein / normal / groß.
- Schriftgröße in der App: normal / groß / sehr groß; zusätzlich Android-Systemskalierung respektieren.
- Rezeptbilddarstellung: kompakt / normal / groß.
- Warmes Design als Standard.
- Spätere alternative Themes über zentrale Design-Tokens.
- Kalenderdarstellung: Standard 3-Tage-Fenster; Einstellung für sichtbare Anzahl kann später ergänzt werden, wenn sie praktisch getestet wurde.

## 10. Dialogprinzip

Dialoge nur bei sinnvollen Entscheidungen:
- Löschen eines Rezepts/Eintrags: bestätigen.
- Übernehmen eines Shuffle-Vorschlags: bewusste Aktion, kein weiterer redundanter Dialog nötig.
- Import: Vorschau und Bestätigung obligatorisch.
- Vollständige Wiederherstellung/Ersetzen vorhandener Daten: deutliche Bestätigung.
- Normale Navigation und kleinere Textänderungen: keine zusätzliche Bestätigung.


## Vollbildansichten für Rezepte

Die Rezeptdetailansicht sowie die Formulare zum Erstellen und Bearbeiten füllen den gesamten verfügbaren Bildschirm. Sie berücksichtigen die Android-Sicherheitsabstände und besitzen eigene Schließen-Aktionen. Die Löschbestätigung bleibt ein kompakter Dialog.


## Suche und Filter in der Rezeptübersicht

- Das Suchfeld bleibt dauerhaft sichtbar und durchsucht Namen, Beschreibung, Kategorien und Zutaten.
- Ein einzelner Filter-Button öffnet und schließt Kategorie-, Favoriten- und Zutatenfilter.
- Mehrere Zutaten können gleichzeitig ausgewählt werden.
- Zutaten-Auswahl ist eine Sortierhilfe, kein Ausschlussfilter: Alle sonst passenden Rezepte bleiben sichtbar.
- Rezepte werden nach der Anzahl übereinstimmender ausgewählter Zutaten absteigend sortiert.
- Die Rezeptkarte zeigt die Treffer kompakt als `Treffer/ausgewählte Zutaten`, zum Beispiel `3/5` oder `0/5`.
- Bei gleicher Trefferzahl bleibt die bisherige Reihenfolge erhalten.
- Kategorie- und Favoritenfilter können mit der Suche und der Zutaten-Sortierung kombiniert werden.
- Leere Kategorien sind über „Kategorisiz“ filterbar; ältere deutsche Kategorienwerte bleiben gruppiert.
- Aktive Such- und Filterbedingungen erscheinen als Chips und können einzeln über `×` entfernt werden.
- „Alle löschen“ setzt die gesamte Auswahl zurück.
- Die Auswahl von Familienmitgliedern und deren Rezeptvorlieben wird in Phase 4 mit der Familienverwaltung umgesetzt.
