# 09 – Teststrategie und Abnahmekriterien

## 1. Testebenen

### Unit-Tests
- Portionsskalierung
- Zutaten-Normalisierung
- Shuffle-Kandidatenfilter und Gewichtung
- Datumsermittlung für letztes Kochdatum
- Import-Konfliktregeln
- Lagerortpfad-Aufbau
- Design-/Einstellungslogik

### Datenbank-Integrationstests
- CRUD für alle Entitäten
- Fremdschlüssel und Löschregeln
- Transaktion beim Gekocht-Markieren
- Rückgängigmachen
- Migrationen von jeder unterstützten Schema-Version
- gleichzeitiges Lesen/Schreiben und Fehlerfälle

### UI-/Gerätetests
- Navigation
- Fotoauswahl und Kamera
- Rezept anlegen und bearbeiten
- Drei-Tage-Fenster und Wischbewegung
- Shuffle übernehmen und neu mischen
- Vorrat und Lagerortpfad
- Import-/Exportdialoge
- Schriftvergrößerung und Querformat

### Sicherheitstests
- App im Flugmodus vollständig nutzbar.
- Manifest enthält keine INTERNET-Berechtigung.
- Keine unerwarteten Berechtigungen oder Netzwerk-SDKs.
- Cloud-Backup und Geräteübertragung gemäß Konfiguration ausgeschlossen.
- Datenbankdatei verschlüsselt, wenn SQLCipher freigegeben wurde.
- Medien sind verschlüsselt, falls die Sicherheitsarchitektur dies vorsieht.
- falsches Passwort/Manipulation am Export wird erkannt.
- ZIP-Pfadmanipulation und übergroße Archive werden abgewiesen.

## 2. Fachliche Akzeptanztests

1. Rezept mit Foto, Zutaten, Mengen, Kategorie und Zubereitung anlegen.
2. Rezept suchen und nach Kategorie/Zutat filtern.
3. Portionenzahl ändern; ursprüngliche Mengen bleiben unverändert.
4. Familienmitglied anlegen und Rezept als ungeliebt kennzeichnen.
5. Shuffle schlägt das ungeliebte Rezept bei aktiver Vorliebenfilterung nicht vor.
6. Shuffle A/B/C anzeigen; B neu mischen ohne A/C zu ändern.
7. Nur die Suppe neu mischen; Hauptgericht und Beilage bleiben gleich.
8. Vorschlag übernehmen; erst danach ist er im Wochenplan.
9. Wochen-Shuffle: bestätigte Tage bleiben beim Neumischen anderer Tage unverändert.
10. Geplantes Gericht als gekocht markieren; Historieneintrag entsteht.
11. Markierung rückgängig machen; Planeintrag wird wieder geplant und unabhängige Historie bleibt bestehen.
12. Manuell gekochtes Gericht ohne Planeintrag in Historie erfassen.
13. Vorrat mit Produktfoto, Lagerort und optional Lagerortfoto anlegen.
14. Vorrat über Suche finden und exakten Lagerpfad anzeigen.
15. Rezept exportieren, auf zweitem Gerät importieren und Foto korrekt anzeigen.
16. Dasselbe Exportpaket erneut importieren; keine unkontrollierten Duplikate.
17. Import mit falschem Passwort ablehnen.
18. Vollbackup erstellen und auf Testinstallation wiederherstellen.
19. Fehlerhaftes Backup darf existierende Daten nicht ersetzen.
20. APK-Update über bestehende Installation durchführen; sämtliche Daten bleiben erhalten.

## 3. Display- und Bedienbarkeitstests

- schmales Android-Smartphone im Hochformat.
- größeres Smartphone.
- Querformat.
- Android-Systemschrift klein/normal/groß.
- Icon-Einstellung klein/normal/groß.
- Rezeptbilddarstellung kompakt/normal/groß.
- Drei-Tage-Plan: Pfeile und Wischen funktionieren; Tage bleiben lesbar.

## 4. Release-Gate

Eine Version darf nur freigegeben werden, wenn:
- Build erfolgreich.
- Typprüfung und Linter erfolgreich.
- relevante Unit- und Integrationstests erfolgreich.
- kritische UI-Abläufe auf echtem Android-Gerät getestet.
- Offline-/Manifestprüfung erfolgreich.
- Backup/Restore und Update-Test erfolgreich.
- keine offenen kritischen Datenverlust- oder Sicherheitsfehler.
