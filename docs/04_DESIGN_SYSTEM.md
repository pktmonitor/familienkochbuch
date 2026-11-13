# 04 – Designsystem und Responsive Regeln

## 1. Designrichtung

**Warmes, familiäres, ruhiges Kochbuchdesign.** Die Oberfläche soll freundlich und modern sein, ohne verspielt oder überladen zu wirken.

Vorgeschlagene Grundpalette (vor Umsetzung in einem Prototyp visuell prüfen):

- Hintergrund: warmes Creme/Elfenbein.
- Karten/Flächen: Weiß bis helles Beige.
- Primärfarbe: gedecktes Salbeigrün.
- Akzent: dezentes Terrakotta.
- Text: dunkles warmes Grau/Braun.
- Warn- und Fehlerfarben: klare, gut unterscheidbare Systemfarben; nicht nur über Farbe kommunizieren.

Die Hex-Werte werden in einer zentralen Token-Datei festgelegt. Einzelne Seiten dürfen keine eigenen, unkoordinierten Farbcodes erfinden.

## 2. Design-Tokens

Zentral definieren:
- Farben
- Schriftfamilien und Schriftgewichte
- Schriftgrößen
- Icon-Größen
- Abstände
- Rundungen
- Schatten
- Rahmen
- Bildformate und Bildhöhen
- Animationen und Übergänge

Keine verstreuten Hardcodes in Feature-Komponenten. Änderungen sollen global möglich sein.

## 3. Einstellbare Darstellung

Mindestens folgende Einstellungen vorsehen:
- Icon-Größe: klein/normal/groß.
- Schriftgröße: normal/groß/sehr groß.
- Rezeptbildgröße/-darstellung: kompakt/normal/groß.
- Warmes Theme als Standard.
- Theme-System so bauen, dass später alternative Themes ergänzt werden können.

Einstellungen persistent lokal speichern. Standardwerte müssen auch ohne abgeschlossene Einrichtung sinnvoll sein.

## 4. Responsive Design

- Mobile-first.
- Flexbox/Grid statt fixer Bildschirmbreiten.
- Keine fest verdrahteten Pixelbreiten für ganze Seiten.
- CSS `min()`, `max()`, `clamp()` und relative Einheiten sinnvoll einsetzen.
- Auf schmalen Geräten Inhalte untereinander darstellen.
- Bei breiteren Fenstern Karten/Spalten nebeneinander anordnen.
- Hoch- und Querformat testen.
- Android-Schriftgrößen-/Display-Skalierung respektieren.
- Touch-Ziele groß genug gestalten und nicht nur Icons ohne Beschriftung verwenden, wo Verwechslungen drohen.
- Text darf nicht abgeschnitten werden; bei langen Rezeptnamen umbrechen.

## 5. Drei-Tage-Wochenplan

- In schmaler Portraitansicht drei Tageskarten untereinander innerhalb eines navigierbaren Drei-Tage-Fensters.
- Wischen links/rechts verschiebt das Fenster um genau einen Tag.
- Pfeile und Datumsüberschrift als Alternative zu Gesten anbieten.
- Auf breiteren Displays dürfen die drei Tage nebeneinander stehen.
- Slot-Zeilen müssen auch bei großer Schrift lesbar bleiben.

## 6. Bilder

- Rezeptbilder mit einheitlichem Seitenverhältnis in Karten.
- Detailansicht mit größerem Bild.
- Vorratsbilder und Lagerortbilder getrennt zuordnen.
- Bildausschnitt nicht-destruktiv speichern bzw. darstellungsseitig zuschneiden.
- Bilddateien vor Speicherung auf Größe und unterstütztes Format prüfen.
- Originaldatei nur behalten, wenn die Größe sinnvoll ist; bei Bedarf lokal ein Vorschaubild erzeugen.

## 7. Zugänglichkeit

- Ausreichender Kontrast.
- Schaltflächen mit Text oder zugänglicher Beschriftung.
- Fokuszustände für Tastatur/Assistive Technik.
- Schriftvergrößerung testen.
- Status nicht nur durch Farbe darstellen.
- Touch-Bedienung auch für Personen mit weniger präziser Eingabe ermöglichen.

## 8. Designänderungen später

Eine spätere optische Änderung soll möglichst nur Token, Komponenten und UI betreffen. Datenbank und Rezeptdaten dürfen nicht verändert werden, wenn nur Farben, Icons, Abstände oder Bildgrößen angepasst werden.
