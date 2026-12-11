# Arbeitsregeln für KI-Coding-Agenten

Diese Datei enthält die verbindlichen Projektregeln für alle Coding-Aufgaben im Familienkochbuch. Sie gilt zusammen mit `docs/10_AI_WORKFLOW_GIT.md`. Bei Widersprüchen haben Datenschutz, Datenerhalt und die ausdrücklich vom Nutzer festgelegten Anforderungen Vorrang. Unklare Widersprüche sind vor riskanten Änderungen zu klären.

## 1. Vor jeder Aufgabe

1. Lies `README.md`, `docs/00_SCOPE.md` und `docs/11_DECISIONS_OPEN_QUESTIONS.md`.
2. Lies die für die konkrete Aufgabe relevanten Fach- und Technikdokumente.
3. Untersuche den tatsächlich vorhandenen Quellcode und die vorhandenen Tests. Verlasse dich nicht allein auf Dokumentation, frühere Chats oder Modellwissen.
4. Prüfe `git status` sowie bei Bedarf sowohl `git diff` als auch `git diff --cached`. Unterscheide bereits vorhandene, vorgemerkte und neue Änderungen. Überschreibe oder entferne keine fremden bzw. vorher vorhandenen Änderungen.
5. Lies nicht blind das ganze Projekt, wenn eine begrenzte Untersuchung ausreicht. Suche aber alle relevanten Aufrufstellen, Schnittstellen und Abhängigkeiten.
6. Bei größeren Änderungen erstelle vor der Umsetzung einen kurzen Plan mit betroffenen Dateien, Lösung, Risiken, Datenbankauswirkungen und Tests.

## 2. Nicht verhandelbare Projektregeln

- Lokale Android-App mit lokaler Datenbank und eigenem Medienspeicher je Smartphone; jedes Gerät kann unabhängig offline arbeiten.
- **Erlaubte Netzwerkkommunikation (ausschließlich lokales WLAN):**
  - Direkte Peer-to-Peer-Kommunikation zwischen autorisierten Familiengeräten innerhalb desselben lokalen WLANs.
  - Lokale Dienstsuche über mDNS / Android NSD (`NsdManager`), sofern technisch geeignet.
  - Ende-zu-Ende-verschlüsselte direkte Verbindungen (TLS 1.3 / mTLS bzw. etablierte Kryptografie ohne eigene Algorithmen).
  - QR-Code-basiertes Hinzufügen von Geräten in beide Richtungen (ohne dauerhafte private Schlüssel oder Datenbankschlüssel im QR-Code).
  - Lokale Android-Benachrichtigungen (inkl. lokaler Countdown- und Fertig-Benachrichtigungen für gemeinsame Essens-Timer).
- **Verbotene Funktionen und Verbindungen:**
  - Keine Cloudserver, keine externen Synchronisierungsdienste und keine Relay-Server.
  - Keine externen APIs, externen Datenbanken, Benutzerkonten oder Registrierungen.
  - Keine Werbung, kein Tracking, keine Analyse und keine Telemetrie.
  - Keine Datenübertragung über mobile Daten (Mobilfunk) oder öffentlich erreichbare Internetserver.
- Android-Netzwerkberechtigungen (z. B. `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`) dürfen ausschließlich für den tatsächlichen lokalen WLAN-Betrieb angepasst werden. Darüber dürfen niemals externe Internetverbindungen aufgebaut werden. Nach Änderungen an Android-Abhängigkeiten oder dem Manifest ist das zusammengeführte Manifest zu prüfen.
- Keine externe Webressource, Schriftart, Bilddatei, JavaScript-Datei oder API aus dem Internet zur Laufzeit laden.
- Keine Rezepte, Fotos, Datenbanken, Backups, Exportdateien, Kennwörter, Geräteschlüssel oder Gruppengeheimnisse in Git einchecken.
- Keine Datenbank löschen, zurücksetzen oder neu anlegen, um einen Fehler zu umgehen.
- Bestehende Benutzerdaten bei Updates und normalen Änderungen erhalten.
- Manuellen Datei-Import niemals ohne Vorschau und ausdrückliche Bestätigung ausführen. Vorhandene Datensätze nicht stillschweigend überschreiben.
- Löschungen (inkl. Gerätewiderruf und Löschen gemeinsamer Daten) klar bestätigen; reversible Bedienaktionen möglichst rückgängig machen können.
- Die zurückgestellten/ausgeschlossenen Funktionen aus `docs/00_SCOPE.md` (z. B. gemeinsame Einkaufsliste, KI-Funktionen, automatischer Rezeptimport, Barcode-Scanner, Kochmodus, Mealie/Tandoor-Integration) nicht eigenmächtig wieder einführen.
- Die bestehende systemd-Sandbox, lokale Sicherheits- und Zugriffsgrenzen des Coding-Agenten niemals umgehen, lockern oder deaktivieren.
- Keine externen KI-Dienste oder kostenpflichtigen API-Aufrufe verwenden.

## 3. Architekturregeln

- UI, Anwendungslogik, Datenzugriff, Dateispeicher und native Plattformfunktionen trennen.
- Komponenten greifen nicht direkt auf SQL zu. Datenzugriff läuft über Repository-/Service-Schichten.
- Keine SQL-Abfragen in UI-Komponenten.
- Datenbankänderungen ausschließlich über versionierte Migrationen.
- IDs gemäß verbindlichem Datenmodell stabil und eindeutig erzeugen (UUID, sofern keine begründete und bestätigte Entscheidung etwas anderes festlegt).
- Zeitstempel einheitlich speichern; Anzeige in lokaler Gerätezeit.
- Fotos als private Medienobjekte verwalten, nicht als zufällige verstreute Pfade.
- Datei- und Datenbankänderungen möglichst transaktional oder mit nachvollziehbarer Wiederherstellungsstrategie durchführen.
- Designwerte zentral über Design-Tokens steuern.
- Responsive Layouts und Android-Schriftvergrößerung berücksichtigen.
- Vorgeschlagene Architekturentscheidungen in `docs/01_ARCHITECTURE.md` und `docs/11_DECISIONS_OPEN_QUESTIONS.md` nicht als bereits umgesetzt behandeln.

## 4. Qualitätsregeln

- TypeScript strikt verwenden; `any` nur begründet und lokal begrenzen.
- Eingaben validieren und Fehler verständlich anzeigen. Keine persönlichen Inhalte oder Geheimnisse protokollieren.
- Geschäftslogik mit Unit-Tests prüfen.
- Datenbankfunktionen mit Integrationstests prüfen, soweit die vorhandene Testumgebung dies ermöglicht.
- Kritische Abläufe mit UI-/Gerätetests prüfen bzw. offene Gerätetests ausdrücklich benennen.
- Vorhandene TypeScript-, Linter-, Test- und Build-Befehle ermitteln und für die Änderung passend ausführen.
- Keine Tests überspringen, abschwächen oder löschen, nur damit ein Build grün wird.
- Keine Paketversionen raten oder ohne technische Prüfung ändern.
- Sicherheitsbehauptungen nie als absolute Garantie formulieren.

## 5. Belegpflicht und API-Prüfung

- Technische Feststellungen müssen auf tatsächlich untersuchtem Quellcode, installierten Abhängigkeiten, offizieller lokaler Paketdokumentation oder ausgeführten Prüfungen beruhen.
- Wichtige Codebefunde mit Dateipfad und konkreten Zeilennummern belegen. Zeilennummern vor dem Bericht aktuell ermitteln; sie können sich durch Änderungen verschieben.
- Fakten, Schlussfolgerungen und unbestätigte Annahmen ausdrücklich unterscheiden.
- Eine Fehlermeldung nicht allein aufgrund einer Vermutung als bestätigten Fehler bezeichnen. Fehler anhand des Codes, einer reproduzierbaren Prüfung oder tatsächlicher Ausgabe verifizieren.
- Vor Verwendung einer Bibliotheks-API die tatsächlich installierte Version aus Lockdatei und Paketinstallation feststellen und prüfen, ob die verwendeten Methoden, Typen, Parameter und Rückgabewerte zu dieser Version passen.
- Vorhandene APIs und Implementierungen suchen, statt sie neu zu erfinden oder parallel dazu eine zweite Lösung aufzubauen.
- Ist eine API lokal nicht verifizierbar und darf die Sandbox nicht auf externe Quellen zugreifen, nicht raten: Arbeit stoppen, den fehlenden Nachweis nennen und gezielt um die benötigte Information bitten.

## 6. Kontrollierte Umsetzung

- Anforderungen und prüfbare Akzeptanzkriterien vor der Änderung benennen.
- Nur die kleinste sinnvolle, aufgabenbezogene Änderung durchführen.
- Keine fachfremden Refactorings, Formatierungsaktionen über große Dateibereiche oder zusätzlichen Funktionen ohne Auftrag.
- Betroffene Dateien und Auswirkungen vor größeren Änderungen nennen.
- Bestehende Funktionen, öffentliche Schnittstellen und Benutzerdaten erhalten, sofern eine Änderung nicht ausdrücklich beauftragt und abgestimmt ist.
- Keine Pakete installieren, aktualisieren oder entfernen, ohne dass dies für die Aufgabe erforderlich und freigegeben ist.
- Bei Änderungen an Datenbank, Verschlüsselung, Medien oder Import/Export zuerst Datenverlust- und Wiederherstellungsrisiken klären.

## 7. Selbstkontrolle und Wiederholungsschleifen

- Nach Änderungen den tatsächlichen Diff prüfen und jede Änderung einer Anforderung zuordnen.
- Kontrollieren, ob nur aufgabenbezogene Dateien geändert wurden und keine vorher vorhandenen Änderungen verloren gingen.
- Nach einem fehlgeschlagenen Befehl zuerst die konkrete Fehlermeldung auswerten. Nicht denselben unveränderten Befehl wiederholt ausführen.
- Höchstens zwei gezielte Wiederholungsversuche für dasselbe Fehlerbild. Wenn es danach nicht gelöst ist, stoppen und Befund, bereits versuchte Schritte und benötigte Information berichten.
- Keine Endlosschleifen, wiederholten Selbstkommentare oder mehrfachen identischen Prüfungen. Keine internen Gedankengänge ausgeben; stattdessen kurze Pläne, Belege, Ergebnisse und offene Punkte nennen.
- Bei fehlenden Dateien, unklarer API, unklarer Anforderung oder möglichem Datenverlust stoppen, statt eigenmächtig eine Annahme in Code umzusetzen.

## 8. Git-Regeln

- Vorhandene Änderungen im Arbeitsbaum schützen; nie pauschal zurücksetzen, bereinigen oder überschreiben.
- Keine Git-Commits, Branch-Wechsel, Pushes oder Veröffentlichungen ohne ausdrückliche Freigabe des Nutzers.
- `git diff` und `git diff --cached` getrennt berücksichtigen.
- Keine Geheimnisse, Nutzerdaten, Datenbanken, Fotos, Backups, Signaturschlüssel oder Exportdateien einchecken.

## 9. Sicherheit und Datenschutz

- Sandbox- und Betriebssystemschutz nicht verändern oder umgehen.
- Keine Netzwerkfreigabe erteilen, um optionale Paket-, Modell- oder Metadatenabrufe zu ermöglichen.
- Keine Sperren, Berechtigungsprüfungen, Verschlüsselung oder Importbestätigungen entfernen, um Tests oder Builds zu erleichtern.
- Schlüssel und persönliche Daten weder in Quellcode noch Logs oder Git schreiben.
- Unbekannte Sicherheits- oder Verschlüsselungseigenschaften als ungeklärt kennzeichnen und vor Implementierung stoppen.

## 10. Abschlussbericht jeder Coding-Aufgabe

Berichte auf Deutsch und knapp, aber vollständig:

- Was wurde geändert und warum?
- Welche Dateien wurden tatsächlich geändert?
- Welche Prüfungen und Tests wurden tatsächlich ausgeführt?
- Welche Ergebnisse und Fehlermeldungen gab es?
- Welche Prüfungen wurden nicht ausgeführt und warum?
- Welche Risiken, Annahmen und offenen Punkte bleiben?
- Welche Dokumentation musste aktualisiert werden?

Niemals Tests, Builds, Codeprüfungen oder erfolgreiche Ergebnisse behaupten, die nicht tatsächlich ausgeführt und beobachtet wurden.
