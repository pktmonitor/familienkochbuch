# 06 – Datenschutz, Sicherheitsmodell und Grenzen

## 1. Schutzziel

Die Kochbuch-App soll selbst keine Internetverbindung aufbauen und Familienrezepte, Fotos und Lagerinformationen ausschließlich lokal halten. Andere normale Android-Apps sollen keinen direkten Zugriff auf den privaten App-Speicher erhalten.

## 2. Bedrohungsmodell

### Zu reduzieren
- Unbeabsichtigte Netzwerkübertragung durch die App.
- Zugriff normaler Drittanbieter-Apps auf private App-Dateien.
- Verlust durch fehlerhafte App-Updates.
- Unbefugter Zugriff auf Exportdateien/Backups.
- Fehlerhafte oder manipulierte Importarchive.
- Unbeabsichtigte Datenlöschung.

### Nicht vollständig durch die App kontrollierbar
- Kompromittiertes oder manipuliertes Betriebssystem/Firmware.
- Root-Zugriff oder privilegierte Schadsoftware.
- Auslesen eines entsperrten oder physisch kompromittierten Geräts.
- Betriebssystem-Sicherheitslücken.
- Nutzer teilt eine Exportdatei absichtlich über eine Online-App.

Keine absolute Spionageschutz- oder Datenverlustgarantie versprechen.

## 3. Netzwerk- und Berechtigungsregeln

- `android.permission.INTERNET` nicht in der App deklarieren.
- Keine INTERNET-Berechtigung darf durch eine Abhängigkeit unbemerkt in das zusammengeführte Manifest kommen.
- Manifest bei jedem Release automatisiert oder manuell prüfen.
- Keine Telemetrie, Analytics, Crash-Reporting mit Netzübertragung oder Werbe-SDKs.
- Keine Remote-Webfonts, Remote-Bilder, Remote-Skripte oder externen APIs.
- Keine unnötigen Berechtigungen: Standort, Kontakte, Mikrofon, Telefon, SMS usw.
- Kamera/Bildauswahl nur über bedarfsgerechte Android-Systemfunktionen.
- Dateiübertragung nur nach expliziter Nutzeraktion.

## 4. App-Speicher

- Datenbank und Medien in app-spezifischem privatem internem Speicher ablegen.
- Keine privaten Dateien in öffentliche gemeinsame Ordner schreiben, außer ein Nutzer exportiert ausdrücklich eine Datei.
- Externe Datei-URIs nicht als dauerhafte private Datenpfade speichern; importierte Medien in den App-Speicher kopieren.
- Temporäre entschlüsselte Dateien vermeiden und nach Nutzung sicher löschen, soweit Android dies unterstützt.

## 5. Datenbank- und Dateiverschlüsselung

Vorgeschlagene Zielarchitektur:
- SQLite-Datenbank über SQLCipher verschlüsseln, sofern Prototyp, Plugin, Lizenz und rechtliche Anforderungen geprüft sind.
- Fotos und andere private Medien separat verschlüsseln; SQLCipher schützt nicht automatisch externe Bilddateien.
- Einen zufälligen Datenschlüssel erzeugen.
- Datenschlüssel durch einen nicht exportierbaren Android-Keystore-Schlüssel schützen/wrappen.
- Schlüssel nicht im Quellcode, in Shared Preferences im Klartext, in Git oder in Exportmetadaten speichern.
- Schlüsselrotation und Versionskennung für Verschlüsselungsformat vorsehen.
- Nach Neuinstallation kann ein Keystore-Schlüssel verloren gehen; deshalb ist ein separates passwortgeschütztes Backupformat nötig.

Die konkrete Crypto-Bibliothek, Algorithmen und Parameter werden erst nach einem getesteten Prototyp festgelegt. Standardannahme ist ein etabliertes AEAD-Verfahren wie AES-256-GCM; keine selbst entworfene Kryptografie.

## 6. Android-Backups und Geräteübertragung

- `android:allowBackup="false"` als Basiseinstellung verwenden.
- `dataExtractionRules` schließen private Daten sowohl von Cloud-Backups
  als auch von Geräte-zu-Geräte-Übertragungen aus.
- `fullBackupContent` enthält ergänzende Ausschlüsse für Android 11 und älter.
- Die zusammengeführte Release-Manifestdatei vor jeder APK-Freigabe prüfen.
- Ausschlussregeln auf einem echten Zielgerät kontrollieren; das Verhalten
  der Gerätehersteller kann abweichen.
- Die manuelle, passwortgeschützte Export-/Backup-Funktion bleibt davon
  unabhängig und ist der vorgesehene Sicherungsweg.

## 7. Import-Sicherheit

- Nur ein eigenes versioniertes Exportformat akzeptieren.
- ZIP-Slip/Pfadmanipulation verhindern: keine Archivpfade direkt als Dateipfade verwenden.
- Maximale Dateigröße, Einzeldateigröße und Anzahl von Medien begrenzen.
- Manifest, Schema-Version, Checksummen, Dateitypen und UUIDs prüfen.
- Bilder anhand tatsächlichen Formats prüfen, nicht nur Dateiendung.
- Import zuerst in temporären Bereich entpacken und validieren.
- Erst nach Vorschau und Bestätigung in die Datenbank übernehmen.
- Transaktion bzw. Rollback-Strategie vorsehen.
- Keine ausführbaren Dateien aus Importarchiven starten.

## 8. Export-Sicherheit

- Verschlüsselte Exportdateien mit Passwort schützen.
- Verschlüsselungsformat versionieren.
- Passwort nicht speichern oder übertragen.
- Bei Passwortverlust keine Entschlüsselung versprechen.
- Teilen an Online-Dienste ist eine bewusste Nutzeraktion; die Ziel-App kann Daten übertragen. Das muss in der UI klar sein.

## 9. Release-Sicherheitsprüfung

Vor jeder APK-Freigabe:
- Manifest auf INTERNET und sonstige Berechtigungen prüfen.
- Abhängigkeitsliste auf Analytics/Netzwerk-SDKs prüfen.
- App im Flugmodus testen.
- Android Auto Backup und Geräteübertragung testen.
- App-Speicherort prüfen.
- Exportdatei ohne Passwort/mit falschem Passwort testen.
- beschädigte/manipulierte Exportdateien testen.
- Datenbank- und Medienspeicherung im App-Speicher prüfen.
