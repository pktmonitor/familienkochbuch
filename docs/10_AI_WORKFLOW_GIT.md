# 10 – Lokaler KI-Entwicklungsablauf, Kontext und Git/GitHub

## 1. Zweck und Grundprinzip

Dieses Dokument beschreibt den verbindlichen Arbeitsablauf des lokalen Coding-Agenten `kochbuch-ai` mit Aider und Ollama. Die dauerhaften Projektregeln stehen in `AGENTS.md`; diese Datei beschreibt, wie sie bei einer konkreten Aufgabe angewendet werden.

Der Coding-Agent soll vorhandenen Code verstehen, belegte Befunde liefern, kleine Änderungen durchführen und deren Ergebnis prüfen. Er soll nicht möglichst viel Code erzeugen. Die lokale Entwicklungsumgebung und ihre Sandbox bleiben maßgeblich.

## 2. Lokale Werkzeug- und Sicherheitsumgebung

- Ollama stellt das lokale Modell bereit; externe KI-APIs sind nicht erlaubt.
- Aider ist der Coding-Agent. Seine Konfiguration liegt derzeit unter `/var/lib/kochbuch-ai/.aider.conf.yml`.
- Der Launcher `kochbuch-ai` startet Aider innerhalb der bestehenden systemd-Sandbox.
- Projektverzeichnis ist `/opt/familienkochbuch`; Agent-Benutzer und HOME sind in der bestehenden Systemkonfiguration festgelegt.
- Die Sandbox darf für keine Aufgabe umgangen oder gelockert werden.
- Netzwerkzugriffe dürfen nicht freigeschaltet werden, um optionale Metadaten-, Modell- oder Paketabrufe zu ermöglichen.
- Die App selbst arbeitet offline-first; direkte Peer-to-Peer-Kommunikation ist ausschließlich innerhalb desselben lokalen WLANs für Familiensynchronisierung und gemeinsame Essens-Timer zulässig. Keine Cloudserver, externen Sync-/Relay-Dienste, Konten, Tracking-, Werbe- oder Telemetriefunktionen und keine Übertragung über mobile Daten ergänzen.

Änderungen an Launcher, systemd-Einheit, Benutzerrechten, Sandbox, Firewall oder Netzwerkregeln sind nicht Teil normaler App-Aufgaben und benötigen einen gesonderten ausdrücklichen Auftrag.

## 3. Kontextmanagement und Aider

- `AGENTS.md` enthält die verbindlichen Regeln und muss bei jeder Aider-Sitzung als Read-only-Kontext geladen werden.
- Dieses Dokument `docs/10_AI_WORKFLOW_GIT.md` soll ebenfalls dauerhaft als Read-only-Kontext geladen werden.
- `templates/TASK_TEMPLATE.md` ist eine Vorlage und wird bei Bedarf für eine konkrete Aufgabe verwendet. Sie muss nicht bei jeder Sitzung vollständig geladen werden.
- Aider lädt solche Dateien nicht allein deshalb, weil sie im Projekt liegen. Sie müssen über `read:` in der Aider-Konfiguration oder über eine entsprechende Aider-Option eingebunden sein.
- Die vorhandene Konfiguration mit `model: ollama_chat/gemma4:12b`, `auto-commits: false` und `analytics-disable: true` bleibt erhalten, sofern der Nutzer keine andere Modellentscheidung trifft.
- Qwen 3.5 9B bleibt als installierte Rückfall- und Vergleichsoption erhalten. Modellwechsel erfolgen nur bewusst; Modelle nicht löschen.
- Kontext soll auf die aktuelle Aufgabe beschränkt bleiben: Grundregeln, Projektumfang, offene Entscheidungen und unmittelbar betroffene Fach-/Technikdokumente sowie benötigte Quellcodedateien lesen.
- Kein starres Kontextfenster als Qualitätsgarantie annehmen. Tatsächlich verfügbare Modell-, Aider- und Laufzeitgrenzen müssen anhand der aktiven Konfiguration beurteilt werden.
- Wenn Kontext knapp wird, zunächst irrelevante Dateien und Wiederholungen vermeiden und eine knappe Zusammenfassung von Fakten, Befunden, Änderungen und offenen Fragen erstellen. Nicht wiederholt denselben Inhalt ausgeben.

## 4. Verbindlicher Ablauf jeder Aufgabe

### Schritt 1 – Auftrag verstehen

- Ziel, Umfang und Akzeptanzkriterien aus dem Nutzerauftrag entnehmen.
- Bekannte Informationen aus Dokumentation und bisherigem Aufgabenstand verwenden; bereits beantwortete Fragen nicht erneut stellen.
- Fehlende entscheidende Informationen benennen. Nur nachfragen, wenn eine sichere oder korrekte Umsetzung sonst nicht möglich ist.
- Zwischen Analyseauftrag und Änderungsauftrag unterscheiden. Bei einem Analyseauftrag keine Dateien ändern.

### Schritt 2 – Projektzustand feststellen

- `README.md`, `AGENTS.md`, `docs/00_SCOPE.md` und `docs/11_DECISIONS_OPEN_QUESTIONS.md` berücksichtigen.
- Weitere fachlich passende Dokumente und tatsächliche Quellcode-/Testdateien gezielt lesen.
- `git status --short` prüfen; für bestehende Änderungen sowohl `git diff` als auch `git diff --cached` berücksichtigen.
- Vorhandene Änderungen nicht als eigene Änderungen ausgeben und nicht überschreiben.
- Vorhandene npm-Skripte, Paketversionen und Testwerkzeuge prüfen, bevor Befehle oder APIs angenommen werden.

### Schritt 3 – Belegte Bestandsaufnahme erstellen

- Relevante Definitionen, Aufrufstellen, Abhängigkeiten und Datenflüsse suchen.
- Technische Befunde mit Pfad und aktuellen Zeilennummern belegen.
- Aussagen als **bestätigter Befund**, **Schlussfolgerung** oder **offene Annahme** kennzeichnen.
- Dokumentationsvorschläge nicht mit dem tatsächlichen Implementierungsstand verwechseln.
- Paket- und API-Angaben gegen die tatsächlich installierte Version und lokale Typdefinitionen/Dokumentation prüfen. Keine Version oder API erfinden.

### Schritt 4 – Plan und Risiken nennen

Bei größeren Aufgaben vor dem ersten Editieren kurz nennen:

1. betroffene Dateien und Module;
2. geplante kleinste Änderung;
3. Risiken und mögliche Nebenwirkungen;
4. Auswirkungen auf Datenbank, Medien, Verschlüsselung und vorhandene Nutzerdaten;
5. Akzeptanzkriterien und passende Tests.

Bei Datenbank-, Import-/Export-, Verschlüsselungs- oder Dateispeicheränderungen ist dieser Planungsschritt immer erforderlich.

### Schritt 5 – Kontrolliert implementieren

- Nur die freigegebenen bzw. unmittelbar erforderlichen Dateien ändern.
- Keine unaufgeforderten Refactorings, Funktionsentfernungen, Paketupdates oder neuen Funktionen.
- Vorhandene Schnittstellen und Benutzerdaten erhalten.
- Datenbankänderungen nur über versionierte Migrationen. Niemals eine vorhandene Datenbank löschen, ersetzen oder neu erstellen, um einen Fehler zu umgehen.
- Bei nicht verifizierter API, unklarer Datenbankstruktur oder drohendem Datenverlust stoppen.

### Schritt 6 – Prüfungen ausführen

- Vorhandene Skripte und Tests verwenden; nicht ungeprüft `npm test`, `lint` oder andere nicht vorhandene Befehle voraussetzen.
- Die für die Änderung relevanten TypeScript-, Linter-, Unit-, Integrations- und Build-Prüfungen ausführen, soweit vorhanden und in der Sandbox möglich.
- Kritische Android-/Geräteprüfungen, die nicht am Entwicklungsrechner ausgeführt werden können, ausdrücklich als noch offen benennen.
- Fehlerausgaben nicht verschweigen und fehlgeschlagene Prüfungen nicht als bestanden darstellen.

### Schritt 7 – Selbstkontrolle

- `git status --short`, `git diff` und bei Bedarf `git diff --cached` erneut prüfen.
- Jede geänderte Datei einer Anforderung zuordnen; unbeabsichtigte Änderungen erkennen.
- Prüfen, ob Akzeptanzkriterien erfüllt sind und ob öffentliche Schnittstellen, Datenintegrität, Offline-first-/WLAN-Only-Verhalten oder Datenschutz beeinträchtigt wurden.
- Relevante Dokumentation aktualisieren, wenn Verhalten, Schema, Architektur, Sicherheitsannahmen oder Bedienabläufe verändert wurden.
- Keine automatische Commit-Erstellung.

### Schritt 8 – Abschlussbericht

Auf Deutsch berichten: Ziel und Ergebnis, geänderte Dateien, wesentliche Umsetzung, tatsächlich ausgeführte Prüfungen mit Ergebnissen, nicht ausgeführte Prüfungen, Risiken und offene Punkte. Nur beobachtete Ergebnisse als Tatsachen darstellen.

## 5. Fehler-, Wiederholungs- und Stop-Verfahren

- Nach einer Fehlermeldung zuerst deren genaue Ursache und den betroffenen Schritt prüfen.
- Nicht denselben unveränderten Befehl oder dieselbe erfolglose Lösung wiederholen.
- Für dasselbe Fehlerbild höchstens zwei gezielte Wiederholungsversuche durchführen, jeweils mit einer konkreten Änderung der Vorgehensweise.
- Wenn das Problem danach besteht, stoppen und Fehlerausgabe, bereits geprüfte Fakten, Versuche und benötigte Information nennen.
- Keine Endlosschleifen oder wiederholten Selbstkommentare. Keine internen Gedankengänge ausgeben; knappe Begründungen, Belege und nächste Schritte reichen.
- Bei unklarer API, fehlenden entscheidenden Dateien, widersprüchlichen Anforderungen, Sicherheitsrisiken oder möglichem Datenverlust nicht spekulieren und keine riskante Änderung ausführen.
- Niemals erfolgreiche Tests oder Änderungen behaupten, die nicht tatsächlich ausgeführt bzw. vorgenommen wurden.

## 6. Regeln für Datenbank- und Dateispeicherarbeiten

- Vor jeder Datenbankänderung tatsächliches Plugin, installierte Version, API, Schema, Aufrufstellen und bestehende Migrationen prüfen.
- Dokumentiertes Schema und tatsächliches Schema getrennt bewerten; Abweichungen ausdrücklich auflisten.
- Vor Migrationen klären, wie vorhandene Daten erhalten bleiben, wie die Migration atomar bzw. wiederholbar ausgeführt wird und wie Fehler erkannt werden.
- Keine destructive Migration, kein automatisches Löschen/Neuanlegen, kein stilles Überschreiben und kein Zurücksetzen vorhandener Daten.
- Datei- und Datenbankänderungen auf Konsistenz prüfen. Bei Medien insbesondere verwaiste Dateien, fehlende Dateien und Fehler zwischen Dateioperation und Datenbanktransaktion berücksichtigen.
- Verschlüsselung, Schlüsselverwaltung und Foto-Verschlüsselung getrennt prüfen. Keine Sicherheitseigenschaft behaupten, die nicht technisch nachgewiesen wurde.
- Bei unklarem Schlüsselzustand, nicht lesbarer Bestandsdatenbank oder möglicher Datenbeschädigung sofort stoppen und Nutzer informieren.

## 7. Git- und Sicherungsregeln

- Git dient zur nachvollziehbaren Versionskontrolle. Der Agent darf bestehende Änderungen nicht pauschal zurücksetzen oder bereinigen.
- Keine Commits, Branch-Wechsel, Pushes oder GitHub-Uploads ohne ausdrückliche Freigabe des Nutzers.
- Vor riskanten Arbeiten muss eine geeignete Sicherungs- und Wiederherstellungsstrategie geklärt werden. Ein Git-Commit ersetzt kein Backup einer Datenbank oder privater Medien.
- Nie Datenbanken, private Fotos, Backups, Exportdateien, Zugangsdaten, Signaturschlüssel oder sonstige Geheimnisse einchecken.
- GitHub ist ein Online-Dienst und nicht Teil des Offline-Betriebs der App. Uploads sind nur nach ausdrücklicher Nutzerentscheidung zulässig.

## 8. Dokumentationspflege

- `AGENTS.md` enthält dauerhafte Regeln.
- `docs/00_SCOPE.md` beschreibt den bestätigten Funktionsumfang und die Ausschlüsse.
- `docs/01_ARCHITECTURE.md` beschreibt Architektur und technische Bausteine; Vorschläge sind als Vorschläge zu kennzeichnen, bis sie implementiert und bestätigt sind.
- `docs/02_DATABASE.md` beschreibt das Datenmodell; nach bestätigten Schemaänderungen aktualisieren.
- `docs/11_DECISIONS_OPEN_QUESTIONS.md` hält offene und bestätigte Entscheidungen auseinander.
- `templates/TASK_TEMPLATE.md` strukturiert einzelne Aufgaben.
- Keine neuen Dokumente, Ordner oder ein `CHANGELOG.md` allein aus Gewohnheit anlegen. Bestehende Dokumentation gezielt aktualisieren, wenn es fachlich nötig ist.

## 9. Als nächster geplanter Entwicklungsauftrag: Datenbankarchitektur

Nach Abschluss und Aktivierung der Agentenregeln ist die nächste geplante Entwicklungsaufgabe die kontrollierte Untersuchung und Reparatur der vorhandenen Datenbankarchitektur. Der Auftrag umfasst:

- tatsächlich installierte `@capacitor-community/sqlite`-Version und dazu passende API;
- `DatabaseService`;
- `RecipeRepository`;
- `RecipePhotoService`;
- SQLite-Prototyp(e);
- tatsächliches Datenbankschema im Vergleich zu `docs/02_DATABASE.md`;
- Migrationen und Migrationsaufrufe;
- vorhandene Tests;
- App-Initialisierung und Aufrufstellen.

Prioritäten der späteren Umsetzung:

1. Korrekte SQLite-Verbindung.
2. Zuverlässige Datenbankinitialisierung.
3. Korrekte Singleton-Verwendung.
4. Vollständiges, zum bestätigten Produktmodell passendes Datenbankschema.
5. Saubere Repository-Schicht.
6. Versionierte, datenerhaltende Migrationen.

Vor Implementierung zuerst den Ist-Zustand vollständig belegen und einen Reparaturplan vorlegen. Keine Datenbank löschen oder neu erstellen, keine bestehenden Daten überschreiben, keine Paketversion ohne technische Prüfung ändern, keine externen APIs/Cloud-Dienste hinzufügen, keine Sandbox umgehen und keine Funktionen eigenmächtig entfernen. Vor größeren Änderungen Dateien, Lösung, Risiken und Datenbankauswirkungen nennen. Nach jeder abgeschlossenen Änderung passende TypeScript-Prüfung, Tests und Build ausführen, soweit vorhanden. Bei unbekannter API oder möglichem Datenverlust stoppen. Deutsch antworten und dokumentieren.

Dieser Folgeauftrag ist vorgemerkt; er darf nicht als bereits ausgeführt oder als Freigabe für eine Datenbankänderung missverstanden werden.
