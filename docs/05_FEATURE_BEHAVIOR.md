# 05 – Fachregeln und genaue Funktionsabläufe

## 1. Portionsskalierung

Formel für numerische Zutatenmengen:

`neue Menge = ursprüngliche Menge × gewünschte Portionen / Standard-Portionen`

- Mengen ohne numerischen Wert bleiben unverändert.
- Einheiten werden nicht automatisch ineinander umgerechnet.
- Anzeige darf sinnvolle Bruchteile/Rundungen verwenden, gespeicherte Rezeptbasis bleibt unverändert.
- Wiederholtes Verändern der Portionenzahl muss immer von der Originalmenge ausgehen, damit sich keine Rundungsfehler aufaddieren.

## 2. Wochenplanung

- Pro Datum und Slot zunächst genau ein Gericht.
- Slots sind unabhängig voneinander.
- Ein Gericht kann in unterschiedlichen Tagen mehrfach geplant werden.
- Ein Planvorgang erzeugt noch keinen Kochhistorieneintrag.
- Planänderungen aktualisieren den Plan, aber löschen keine bereits entstandenen Kochereignisse.

## 3. Shuffle-Algorithmus (Vorschlag)

1. Kandidaten nach Rezeptkategorie laden.
2. Kandidaten entfernen, die ein ausgewähltes Familienmitglied als „mag ich nicht“ markiert hat, sofern die Vorliebenfilter aktiviert sind.
3. Optional kürzlich gekochte Rezepte aus dem Kandidatenpool ausschließen (konfigurierbarer Zeitraum; Standardentscheidung beim Prototyp festlegen).
4. Optionale Gewichtung anwenden: Lieblingsgerichte dürfen höhere Ziehungswahrscheinlichkeit erhalten.
5. Zufällige Kandidaten ohne Duplikate innerhalb derselben Vorschlagskarte auswählen, sofern genügend Kandidaten existieren.
6. Drei Vorschlagskarten A/B/C erzeugen.
7. Ergebnis als temporären Vorschlag im UI halten; noch nichts in den Wochenplan schreiben.
8. Beim Bestätigen genau den gewählten Vorschlag/Tag in einer Transaktion übernehmen.
9. Beim Neumischen nur das ausgewählte Menü bzw. die ausgewählte Kategorie neu ziehen; alle bestätigten Vorschläge unverändert lassen.
10. Wenn keine Kandidaten passen, eine verständliche Meldung mit Ursache zeigen.

Wichtig: Der Zufallsalgorithmus ist deterministisch testbar, wenn ein Seed in Tests injiziert werden kann. Produktiv wird ein normaler Zufalls-Seed verwendet. Der Algorithmus soll zuerst nachvollziehbar und korrekt sein; keine undurchsichtige „KI-Magie“.

## 4. Familienvorlieben

- Jede Person kann pro Rezept „mag ich“ oder „mag ich nicht“ festlegen.
- Shuffle berücksichtigt standardmäßig alle angelegten Familienmitglieder.
- Ein Gericht, das mindestens eine aktive Person nicht mag, wird standardmäßig ausgeschlossen.
- Später kann eine Option „Vorlieben bestimmter Personen berücksichtigen“ ergänzt werden; für Version 1.0 nicht zwingend.
- Manuelle Auswahl bleibt möglich.
- Beim Entfernen eines Familienmitglieds dessen Vorlieben löschen; Kochhistorie soll nicht stillschweigend gelöscht werden.

## 5. Gekocht markieren / rückgängig machen

Markieren:
- Prüfen, dass Planeintrag noch `planned` ist.
- In einer Transaktion ein `cooking_events`-Element erzeugen.
- Planeintrag auf `cooked` setzen.
- Optional Person, Portionen und Foto erfassen.
- UI aktualisieren.

Rückgängig:
- Nur das mit diesem Planeintrag verknüpfte, automatisch erzeugte Event zurücknehmen.
- Nicht andere unabhängige Historieneinträge des gleichen Rezepts löschen.
- Planeintrag wieder auf `planned` setzen.
- Bei nicht mehr vorhandenem Planeintrag stattdessen klar erklären, dass nur der Historieneintrag entfernt werden kann.

## 6. Letztes Kochdatum

- Aus dem neuesten relevanten `cooking_events.cooked_at` je Rezept ermitteln.
- Nicht aus dem Wochenplan ableiten.
- Eine geplante Mahlzeit zählt nicht als gekocht.

## 7. Vorratsorte

- Lagerorte als Baum speichern.
- Jede Ebene kann umbenannt oder verschoben werden.
- Vor Löschen eines Lagerortes prüfen, ob Unterorte oder Vorräte vorhanden sind.
- Nutzer muss entscheiden: Vorräte an einen anderen Ort verschieben oder Ort löschen und Lagerortzuweisung entfernen.
- Angezeigter Pfad wird aus der Hierarchie gebildet.
- Foto des Produkts und Foto des Lagerorts dürfen nicht verwechselt werden.

## 8. Importkonflikte

- Identische UUID bedeutet derselbe ursprünglich exportierte Datensatz.
- Wenn UUID und Inhalt identisch: überspringen.
- Wenn UUID gleich, aber Inhalt unterschiedlich: Konflikt anzeigen; Nutzer wählt behalten oder importierte Version übernehmen.
- Andere UUID, aber gleicher normalisierter Name: als möglicher Doppelgänger markieren; nicht automatisch verschmelzen.
- Beziehungen und Medienreferenzen beim Import neu validieren.

## 9. Löschregeln

- Rezept löschen: Bestätigung; verknüpfte Zutaten/Schritte/Vorlieben entfernen; historische Kochereignisse nicht unbemerkt löschen. Vor endgültiger Entscheidung festlegen, ob Rezept mit anonymisiertem Snapshot erhalten bleibt.
- Familie löschen: Vorlieben entfernen; historische Personenzuordnung nicht ohne Anzeige verschwinden lassen.
- Vorrat löschen: Eintrag entfernen; Foto-Datei nur löschen, wenn kein anderer Datensatz sie verwendet.
- Medien-Datei erst löschen, wenn keine Datenbankreferenz mehr existiert.
