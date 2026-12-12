# 00 – Produktumfang und Anforderungen

## 1. Ziel

Eine einfache, warm gestaltete Android-App für Familienrezepte, Wochenplanung, Kochhistorie und die Verwaltung vorhandener Vorräte samt genauer Lagerorte. Jedes Smartphone arbeitet lokal und eigenständig offline-first mit eigener Datenbank; autorisierte Familiengeräte können ihre Daten direkt und Ende-zu-Ende-verschlüsselt innerhalb desselben lokalen WLANs miteinander synchronisieren sowie gemeinsame Essens-Timer nutzen.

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
- Keine Resteverwaltung; Vorräte werden beim Übernehmen von Rezept- oder Wochenplanzutaten auf Wunsch nur nach ausdrücklicher Vorschau mit der Einkaufsliste abgeglichen (kein stiller automatischer Vorratsabzug beim Kochen).

### 2.7 Import und Export (manuelles Archiv)
- Einzelne oder mehrere Rezepte einschließlich Fotos teilen.
- Ausgewählte Datenbereiche optional exportieren: Familienmitglieder/Vorlieben, Wochenplan, Historie und Vorräte.
- Vollständigen Datenexport für ein anderes Gerät ermöglichen.
- Import mit Vorschau, Duplikaterkennung und Konfliktentscheidung.
- Import darf vorhandene Daten niemals stillschweigend löschen oder überschreiben.
- Manuelle Übertragung über Android-Dateiauswahl/Teilen, USB oder Bluetooth/Dateiübertragung (ergänzend zur direkten WLAN-Synchronisierung).

### 2.8 Einstellungen und Datensicherheit
- Darstellung: Icon-Größe, Bilddarstellung, Schriftgröße, Designmodus.
- Manuelles verschlüsseltes Backup und Wiederherstellung.
- PDF-Export für Rezepte.
- Lokale Essensplan-Erinnerungen.
- Keine Cloudserver, keine externen Synchronisierungsdienste, keine Relay-Server, keine Konten und keine Datenübertragung über mobile Daten oder öffentlich erreichbare Internetserver.
- Android-Netzwerkberechtigungen ausschließlich für direkten lokalen WLAN-Betrieb zwischen Familiengeräten und lokale Dienstsuche (mDNS / Android NSD).

### 2.9 Dezentrale Familien-Synchronisierung und Geräteaufnahme
- Jedes Gerät besitzt eine eigene lokale SQLite-Datenbank und eigene Geräteidentität und arbeitet vollständig offline-fähig.
- Das erste Gerät erstellt die Familiengruppe; weitere autorisierte Geräte werden gleichberechtigte Teilnehmer. Das ursprüngliche Hauptgerät muss nicht dauerhaft erreichbar sein.
- Direkte Peer-to-Peer-Kommunikation ausschließlich innerhalb desselben lokalen WLANs (inkl. mDNS / Android NSD zur lokalen Dienstsuche).
- Bidirektionale QR-Code-basierte Geräteaufnahme:
  - **Variante A:** Ein bereits autorisiertes Gerät zeigt einen temporären Einladungs-QR-Code; das neue Gerät scannt ihn und tritt nach Bestätigung bei.
  - **Variante B:** Das neue Gerät zeigt einen temporären Beitritts-QR-Code; ein bereits autorisiertes Gerät scannt ihn, bestätigt die Aufnahme und autorisiert das neue Gerät.
  - Ein QR-Code darf niemals dauerhaft gültige private Schlüssel oder Datenbankschlüssel enthalten.
- Ende-zu-Ende-verschlüsselte direkte Gerätekommunikation inkl. Gerätewiderruf.
- Dezentrale Synchronisierung sämtlicher gemeinsamer Familiendaten (Rezepte, Fotos, Familienmitglieder und Vorlieben, Wochenpläne, Wochenvorlagen, Kochhistorie, Vorräte/Lagerorte, gemeinsame Einkaufsliste, gemeinsame Timer) mit Konflikterkennung und zuverlässigem Datenabgleich.

### 2.10 Gemeinsame Essens-Timer
- Gemeinsame Essens-Timer innerhalb der Familiengruppe mit Synchronisierung von Timer-Zuständen (Start, Pause, Verlängerung/Anpassung, Abbruch/Abschluss).
- Unabhängiger, verlässlicher lokaler Countdown auf jedem teilnehmenden Gerät (auch wenn die WLAN-Verbindung während des Countdowns abreißt).
- Lokale Fertig-Benachrichtigungen auf jedem teilnehmenden Gerät.

### 2.11 Gemeinsame Einkaufsliste
- Eigener Hauptmenüpunkt **Einkaufsliste** mit Zähler für noch offene Artikel (`Einkaufsliste (N)`).
- Manuelles Hinzufügen von Artikeln (Produktname genügt; optional Menge, Einheit, Kategorie, Notiz, bevorzugter Laden und Rezeptzuordnung).
- Artikel bearbeiten, Menge schnell anpassen (`−`/`+`), abhaken (`done`), reaktivieren (`open`), mit Rückgängig-Möglichkeit löschen (`Tombstone`), erledigte Artikel archivieren (`archived`) und nach Supermarkt-Kategorien gruppieren/sortieren (9 Standardkategorien mit konfigurierbarer Reihenfolge).
- Verbindung zu Rezepten („Zutaten zur Einkaufsliste hinzufügen“) und Wochenplan („Einkauf für diese Woche erstellen“) stets über eine explizite Vorschau mit Mengen-/Portionsanpassung, optionalem Vorratsabzug (nur bei kompatiblen Einheiten), Duplikatzusammenführung und manueller Bestätigung.
- Dezentrale WLAN-Synchronisierung der Einkaufsartikel und Kategoriereihenfolge auf alle aktiven Familiengeräte inkl. Konfliktbehandlung sowie vollständige Sicherung im verschlüsselten `.kochbuch`-Backup.
- Vorbereitung zum Offline-Teilen über formatierte Textkopie/-export und strukturierten JSON-Export (inkl. Artikel-IDs und Versionsinformationen) sowie Vorschau-basierten Import-Merge ohne externe APIs oder Cloud.

## 3. Ausdrücklich zurückgestellt bzw. nicht Teil der App

### Ausdrücklich zurückgestellt
- Direkte Übergabe aus der App heraus über das native Android-Teilen-Menü (`Share Sheet` / `ACTION_SEND`) an WhatsApp oder E-Mail-Apps *(Text-/JSON-Export und Import-Merge mit Vorschau sind lokal bereits vorbereitet; die native Android-Share-Sheet-Einbindung bleibt ohne WhatsApp-/E-Mail-APIs optional vorgemerkt)*.
- KI-Funktionen.
- Automatischer Rezeptimport.
- Barcode-Scanner.
- Kochmodus als zusätzliche Schritt-für-Schritt-Funktion (gemeinsame Essens-Timer sind zulässig und ausdrücklich Teil des Umfangs).
- Integration von Mealie oder Tandoor.

### Verbindliche Abgrenzungen beim externen Teilen der Einkaufsliste
- Keine direkte Integration von WhatsApp- oder E-Mail-APIs.
- Keine automatische Nachrichtenüberwachung oder Hintergrundabrufe.
- Kein eigener Server und keine Cloud-Synchronisierung.
- Versand und Import erfolgen ausschließlich nach manueller Auswahl und ausdrücklicher Bestätigung durch den Benutzer.
- Die lokale WLAN-Synchronisierung bleibt hiervon vollständig unabhängig.

### Dauerhaft ausgeschlossen
- Allergien oder Unverträglichkeiten verwalten.
- Sternebewertungen oder persönliche Rezeptnotizen.
- Resteplanung oder Mehrtages-Resteverwaltung.
- Vorratsverbrauch automatisch aus Rezepten ableiten.
- Cloudserver, externe Synchronisierungsdienste, Relay-Server, externe APIs, externe Datenbanken, Benutzerkonten/Registrierungen oder Datenübertragung über mobile Daten.
- Werbung, Tracking, Analyse oder Telemetrie.

## 4. Zielgruppe und Bedienprinzip

Die App soll auch von technisch unerfahrenen Personen bedienbar sein. Wichtige Aktionen sind klar beschriftet. Unwiderrufliche Löschungen und Importe brauchen Bestätigung. Normale Navigation und einfache Änderungen sollen nicht mit unnötigen Dialogen überladen werden.

## 5. Definition Version 1.0

Version 1.0 umfasst alle oben genannten Kernbereiche. Die Roadmap teilt nur die Bau- und Testreihenfolge ein; sie streicht keine bestätigte Funktion aus dem Endumfang von 1.0.
