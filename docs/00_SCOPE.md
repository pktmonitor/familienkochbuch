# 00 – Produktumfang und Anforderungen

## 1. Ziel

Eine einfache, warm gestaltete Android-App für Familienrezepte, Wochenplanung, Kochhistorie und die Verwaltung vorhandener Vorräte samt genauer Lagerorte. Jede Installation arbeitet eigenständig und offline auf einem Smartphone.

## 2. Kernbereiche

### 2.1 Rezepte
Jedes Rezept kann enthalten:
- Name
- Hauptfoto des fertigen Gerichts
- Kategorie: Hauptgericht, Suppe / Vorspeise oder Beilage; optional ohne Kategorie
- Zutaten mit Menge und Einheit
- Zubereitungstext
- Standard-Portionsgröße
- Lieblingsmarkierung
- Erstellungs- und Änderungsdatum
- Anzeige des letzten tatsächlichen Kochdatums (aus der Kochhistorie berechnet)

Funktionen: anlegen, ansehen, bearbeiten, löschen, suchen, nach Kategorie/Zutat filtern, Portionsmengen skalieren, PDF exportieren. Doppelte oder ähnlich benannte Rezepte sollen erkannt und vor dem Speichern gemeldet werden.

### 2.2 Familienmitglieder und Vorlieben
- Familienmitglieder mit Namen anlegen, bearbeiten und löschen.
- Pro Person Rezepte als „mag ich“ oder „mag ich nicht“ kennzeichnen.
- Vorlieben beim Shuffle beachten.
- Manuelle Planung darf ein ungeliebtes Gericht weiterhin zulassen.
- Keine Allergie- oder Unverträglichkeitsverwaltung.

### 2.3 Wochenplan
- Montag bis Sonntag.
- Drei getrennte Slots pro Tag: Suppe, Hauptgericht, Beilage.
- Jeder Slot kann unabhängig aus der Rezeptdatenbank befüllt, geändert oder geleert werden.
- Portionenzahl pro geplantem Gericht.
- Standardansicht zeigt ein gleitendes Fenster von drei aufeinanderfolgenden Tagen.
- Wischen links/rechts oder Pfeile verschieben das Fenster um einen Tag.
- Alle sieben Tage bleiben erreichbar; es gibt eine Funktion „Zur Wochenübersicht/zum Wochenanfang“.

### 2.4 Shuffle
- Drei gleichzeitige Vorschläge A, B und C.
- Jeder Vorschlag kann – abhängig von der verfügbaren Auswahl – Suppe, Hauptgericht und Beilage enthalten.
- Einen Vorschlag einzeln annehmen oder neu mischen.
- Nur eine Kategorie eines Vorschlags neu mischen (Hauptgericht, Suppe / Vorspeise oder Beilage).
- Bereits bestätigte Vorschläge bleiben gesperrt und werden nicht überschrieben.
- Kein Vorschlag wird ohne Bestätigung in den Wochenplan eingetragen.
- Familienmitglieder, die ein Rezept nicht mögen, werden bei Vorschlägen berücksichtigt.
- Optionale Einstellungen: Lieblingsgerichte bevorzugen; kürzlich gekochte Rezepte für einen einstellbaren Zeitraum vermeiden; ausgewogen/zufällig.
- Wochen-Shuffle kann mehrere Tage vorschlagen; jeder Tag muss einzeln bestätigt werden.
- Wenn keine passenden Kandidaten existieren, klar melden statt ungeeignete Rezepte zu erzwingen.

### 2.5 Kochhistorie
- Geplante Gerichte und tatsächlich gekochte Gerichte getrennt betrachten.
- Bei einem geplanten Gericht „Gekocht“ auswählen.
- Einen Historieneintrag mit Datum, Rezept und optionaler Portionszahl erstellen.
- Optional Person, die gekocht hat, und Foto speichern.
- Falsche Gekocht-Markierung rückgängig machen; ursprünglichen Planeintrag wieder als geplant anzeigen.
- Historieneinträge bearbeiten und löschen.
- Gericht auch ohne vorherige Planung direkt als gekocht erfassen.
- Letztes tatsächliches Kochdatum pro Rezept anzeigen.

### 2.6 Vorrat / Lager
- Produkte oder Lebensmittel zu Hause erfassen.
- Produktfoto und optional Foto des Lagerorts.
- Name, optionale Menge und Einheit.
- Hierarchischer Lagerort: Raum → Schrank → Regal/Schublade → Fach.
- Optional Mindesthaltbarkeitsdatum.
- Einträge hinzufügen, bearbeiten, löschen, suchen und nach Lagerort filtern.
- Beim Öffnen eines Vorrats sofort den genauen Lagerort anzeigen.
- Keine Einkaufslistenfunktion, keine Resteverwaltung.

### 2.7 Import und Export
- Einzelne oder mehrere Rezepte einschließlich Fotos teilen.
- Ausgewählte Datenbereiche optional exportieren: Familienmitglieder/Vorlieben, Wochenplan, Historie und Vorräte.
- Vollständigen Datenexport für ein anderes Gerät ermöglichen.
- Import mit Vorschau, Duplikaterkennung und Konfliktentscheidung.
- Import darf vorhandene Daten niemals stillschweigend löschen oder überschreiben.
- Manuelle Übertragung über Android-Dateiauswahl/Teilen, USB oder Bluetooth/Dateiübertragung.
- Keine automatische Gerätesynchronisierung.

### 2.8 Einstellungen und Datensicherheit
- Darstellung: Icon-Größe, Bilddarstellung, Schriftgröße, Designmodus.
- Manuelles verschlüsseltes Backup und Wiederherstellung.
- PDF-Export für Rezepte.
- App vollständig offline und ohne Internetberechtigung.

## 3. Ausdrücklich nicht Teil der App

- Allergien oder Unverträglichkeiten verwalten.
- Kochmodus, Schritt-für-Schritt-Kochansicht oder Koch-Timer.
- Sternebewertungen oder persönliche Rezeptnotizen.
- Resteplanung oder Mehrtages-Resteverwaltung.
- Einkaufsliste.
- Vorratsverbrauch automatisch aus Rezepten ableiten.
- Cloud, Benutzerkonto, Webserver oder automatische Synchronisierung.
- Werbung, Tracking, Analyse oder Telemetrie.

## 4. Zielgruppe und Bedienprinzip

Die App soll auch von technisch unerfahrenen Personen bedienbar sein. Wichtige Aktionen sind klar beschriftet. Unwiderrufliche Löschungen und Importe brauchen Bestätigung. Normale Navigation und einfache Änderungen sollen nicht mit unnötigen Dialogen überladen werden.

## 5. Definition Version 1.0

Version 1.0 umfasst alle oben genannten Kernbereiche. Die Roadmap teilt nur die Bau- und Testreihenfolge ein; sie streicht keine bestätigte Funktion aus dem Endumfang von 1.0.
