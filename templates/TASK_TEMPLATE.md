# KI-Aufgabe: [Kurzer Titel]

## 1. Auftrag und Ziel

- **Aufgabentyp:** [Analyse / Planung / Implementierung / Fehlerbehebung / Dokumentation]
- **Ziel:** [Eine konkrete, überprüfbare Aufgabe]
- **Ausgangslage:** [Bekannte Fakten; keine Vermutungen als Fakten formulieren]
- **Ergebnis:** [Was am Ende vorliegen soll]

## 2. Relevante Regeln und Dokumente

- `AGENTS.md`
- `README.md`
- `docs/00_SCOPE.md`
- `docs/11_DECISIONS_OPEN_QUESTIONS.md`
- [Weitere passende Fach-/Technikdokumente]

## 3. Technische Bestandsaufnahme – vor Änderungen ausfüllen

- Tatsächlich betroffene Dateien und aktuelle Zeilennummern:
- Relevante Aufrufstellen und Abhängigkeiten:
- Installierte Paketversionen / Lockfile-Nachweis:
- Verwendete APIs und Nachweis ihrer Verfügbarkeit:
- Vorhandene Tests und verfügbare npm-Skripte:
- Bestehende Git-Änderungen, die geschützt werden müssen:
- **Bestätigte Befunde:**
- **Schlussfolgerungen:**
- **Offene Annahmen / fehlende Informationen:**

## 4. Umfang und Anforderungen

### Erlaubter Änderungsumfang

- [Bekannte betroffene Dateien/Module; nach Analyse begründet ergänzen]

### Anforderungen

- [Anforderung 1]
- [Anforderung 2]

### Nicht-Ziele / verbotene Änderungen

- Keine fachfremden Module ändern.
- Keine Datenbank löschen, zurücksetzen oder neu anlegen.
- Keine vorhandenen Benutzerdaten still überschreiben oder löschen.
- Keine Netzwerkberechtigung, Cloudfunktion oder externe Laufzeitressource hinzufügen.
- Keine Sandbox- oder Datenschutzregel umgehen.
- Keine Pakete ohne technische Prüfung und Freigabe installieren, aktualisieren oder entfernen.
- Keine bestehenden Funktionen eigenmächtig entfernen.
- Keine Git-Commits, Pushes oder Veröffentlichungen ohne ausdrückliche Freigabe.
- [Weitere aufgabenspezifische Verbote]

## 5. Akzeptanzkriterien

- [ ] [Prüfbares Kriterium 1]
- [ ] [Prüfbares Kriterium 2]
- [ ] Nur erforderliche Dateien wurden geändert.
- [ ] Änderungen sind durch tatsächliche Prüfungen nachvollziehbar.

## 6. Plan und Risiken – vor größeren Änderungen

- Geplante Lösung in kleinen Schritten:
- Betroffene Dateien/Module:
- Technische Risiken und mögliche Nebenwirkungen:
- Auswirkungen auf andere Module und Schnittstellen:
- Sicherheits- und Datenschutzrisiken:
- Bedingungen, bei denen die Arbeit stoppen muss:

## 7. Datenbank- und Datenintegrität

- Betroffene Tabellen / Daten / Medien:
- Tatsächliches Schema und relevante Migrationen geprüft:
- Geplante Schemaänderungen:
- Migrationsbedarf und Versionsstrategie:
- Erhalt vorhandener Benutzerdaten:
- Transaktions- und Wiederherstellungsstrategie:
- Verhalten bei fehlgeschlagener Migration:
- Falls nicht zutreffend: **Nicht betroffen – mit kurzer Begründung.**

## 8. Umsetzung

- [ ] Bestandsaufnahme und Nachweise abgeschlossen.
- [ ] Plan und Risiken vor größeren Änderungen genannt.
- [ ] Kleinste sinnvolle Änderung umgesetzt.
- [ ] Keine unaufgeforderten Refactorings oder Zusatzfunktionen.
- [ ] Relevante Dokumentation aktualisiert.

## 9. Erforderliche Prüfungen

Nur die zur Aufgabe passenden vorhandenen Prüfungen ausführen. Nicht vorhandene Skripte nicht erfinden.

- [ ] TypeScript / Typprüfung – Befehl und Ergebnis:
- [ ] Linter – Befehl und Ergebnis:
- [ ] Unit-Tests – Befehl und Ergebnis:
- [ ] Integrationstests – Befehl und Ergebnis:
- [ ] Build – Befehl und Ergebnis:
- [ ] UI-/Android-Gerätetest, falls erforderlich – Ergebnis oder Grund, warum nicht ausgeführt:
- [ ] Weitere gezielte Prüfungen:

## 10. Abschlussprüfung und Bericht

- Tatsächlich geänderte Dateien:
- Zusammenfassung der Änderungen:
- Tatsächlich ausgeführte Befehle und Testergebnisse:
- Nicht ausgeführte Prüfungen und Begründung:
- Git-Diff geprüft: Ja/Nein – Ergebnis:
- Akzeptanzkriterien erfüllt: Ja/Nein/Teilweise:
- Offene Probleme, Risiken und Annahmen:
- Dokumentation aktualisiert: Ja/Nein – welche?
- Benötigte Nutzerentscheidung oder nächste Freigabe:

**Wichtig:** Keine Prüfung als bestanden melden, wenn sie nicht tatsächlich ausgeführt wurde. Bei unklarer API, fehlenden entscheidenden Informationen, Sicherheitsrisiko oder möglichem Datenverlust stoppen und den Befund melden.
