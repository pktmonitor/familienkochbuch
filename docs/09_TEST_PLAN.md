# 09 – Teststrategie und Abnahmekriterien

## 1. Testebenen

### Automatisierte Unit-, Integrations- und Sicherheitstests (`app/src/**/*.spec.ts`, Vitest)
- **Fachlogik & Bestandsmodule:** Portionsskalierung, Zutaten-Normalisierung, Shuffle-Kandidatenfilter und Gewichtung, Datumsermittlung/Kochhistorie, `.kochbuch`-Export/Import-Konfliktregeln, ZIP-/Pfadvalidierung, Lagerortpfad-Aufbau, Design-/Einstellungslogik, PDF-Export.
- **Datenbank & Migrationen (`database-service.spec.ts`, `sync-phase4.spec.ts`):** CRUD für alle Entitäten, Fremdschlüssel/Löschregeln, v1→v14-Upgrades ohne Datenverlust, Tombstones, Hybrid Logical Clock (`hlc`), `sync_oplog` und `sync_conflicts`.
- **Einkaufsliste (`shopping-list.spec.ts`, `backup-service.spec.ts`):** CRUD mit Minimal-Eingabe (nur Produktname), Mengen-Stepper, Abhaken/Reaktivieren/Archivieren, Löschen mit Rückgängig, konfigurierbare Supermarkt-Kategorien, strikte Einheiten-Sicherheit (`shopping-planner-service.ts`), Rezept- & Wochenplan-Vorschau mit Vorratsabzug und Duplikatzusammenführung, 2-Geräte-LAN-Synchronisierung (`shopping_item`, `shopping_category_order`, Tombstones, Offline-Konflikte), `.kochbuch`-Backup/Restore (inkl. Altformat-Abwärtskompatibilität) sowie lokaler Share-Text-/JSON-Export & Vorschau-Import-Merge.
- **Dezentrale Sync & Medien (`sync-phase5-7.spec.ts`, `sync-phase8-media.spec.ts`, `phase12-qa-security.spec.ts`):**
  - QR-Beitritt (Variante A `invite` & Variante B `join`), TTL/Ablauf, Einmalverwendung, Abweisung manipulierter QR-Nutzdaten (öffentliche IPs, Loopback, defekte SPKI-Fingerprints), Abbruch/ungültige Bundles ohne Sitzungsvergiftung, Authentifizierungsfehler (manipulierte AES-GCM-Tags).
  - Transitive Mesh-Synchronisierung über alle Entitäten (`recipe`, `family_member`, `member_recipe_preference`, `weekly_plan`, `planned_item`, `cooking_event`, `storage_location`, `pantry_item`, `shared_timers`, `shopping_item`, `shopping_category_order`), Idempotenz bei Mehrfachübertragung, parallele Offline-Änderungen mit Konfliktprotokollierung.
  - Gerätewiderruf inkl. bidirektionaler Epochen-Aktualisierung, Abweisung unbekannter/widerrufener Peers und verworfener Relays von widerrufenen Geräten.
  - Internetfreie LAN-Prüfung (`fetch` blockiert), Abweisung von Mobilfunk/ohne WLAN/nicht-privaten IPs/AP-Isolation sowie Wiederaufnahme nach simuliertem App-Neustart (SQLite-Snapshot).
  - Mediensynchronisierung (JPEG, PNG, WebP), SHA-256-Integrität und Chunk-Wiederaufnahme.
- **Essens-Timer (`shared-timer-service.spec.ts`, `phase12-qa-security.spec.ts`):** Parallele Timer, Pause/Fortsetzen/Abbrechen, Restzeitberechnung unabhängig von zwischenzeitlicher Offline-Phase/Neustart, Timer-Sync und Nebenläufigkeitskonflikte.

### Native Android- & Zwei-Geräte-Pflichtests *(im Linux-Container nicht ausführbar – auf echter Hardware erforderlich)*
- **UI-/Gerätetests:** Navigation, Fotoauswahl/Live-QR-Kamera, Drei-Tage-Fenster und Wischbewegung, Shuffle, Vorrat, Import/Export-Dialoge, Schriftvergrößerung und Querformat.
- **Echte Netzwerk- & Hardware-Sicherheitstests:**
  - Zwei physische Android-Smartphones im selben Heim-WLAN (Router-mDNS/`NsdManager`, `TRANSPORT_WIFI`-Socketbindung bei aktivem Mobilfunk, Verhalten bei Router-AP-Isolation).
  - Natives `LanIdentityKeyStore` / mTLS-Handshake (`TLS 1.3` ab API 29 bzw. `TLS 1.2` PFS auf API 24–28), SQLCipher-DB-Verschlüsselung am Gerät sowie `MediaVaultPlugin` (`noBackupFilesDir`).
  - Doze-/Hintergrund-Prüfung für `TimerForegroundService` und `SharedTimerAlarmReceiver` (`AlarmManager` + `BOOT_COMPLETED`) sowie Update-APK-Installation (`allowBackup="false"`).
- **Bereits statisch am Code verifiziert:** Zusammengeführtes `AndroidManifest.xml` (nur freigegebene lokale WLAN-/NSD-, Kamera- und Timer-/Benachrichtigungsrechte), keine externen Internet-URLs in App-Code/HTML, `allowBackup="false"` und `dataExtractionRules` (`android:enabled="false"` bzw. vollständiger Ausschluss).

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
21. QR-Beitritt Variante A (Bestandsgerät zeigt QR) und Variante B (neues Gerät zeigt QR) im lokalen WLAN testen.
22. Synchronisierung zwischen zwei später hinzugefügten Geräten testen, während das ursprüngliche erste Gerät ausgeschaltet ist.
23. Parallele Offline-Änderungen auf zwei Geräten und anschließenden Konfliktabgleich im WLAN testen.
24. Gerätewiderruf testen: widerrufenes Gerät erhält keinen Zugang und keine neuen Daten mehr.
25. Gemeinsamen Essens-Timer starten, WLAN trennen und verifizieren, dass Countdown und Fertig-Benachrichtigung auf jedem teilnehmenden Gerät lokal auslösen.
26. Einkaufsliste über den Hauptmenüpunkt öffnen, Artikel mit reinem Namen sowie mit Menge/Einheit/Kategorie/Laden anlegen, abhaken, rückgängig machen/archivieren und offene Artikelanzahl in Navigation/Header prüfen.
27. Zutaten aus einem Rezept sowie aus dem Wochenplan über die Vorschau (inkl. Portionsskalierung, optionalem Vorratsabzug ohne Einheiten-Rateversuche und Duplikat-Zusammenführung) erst nach ausdrücklicher Bestätigung übernehmen.
28. Einkaufslisten-Änderungen zwischen zwei Geräten im lokalen WLAN synchronisieren und über ein `.kochbuch`-Backup sowie JSON-Export/Import-Merge mit Vorschau sichern bzw. zusammenführen.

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
- Offline-first-, WLAN-Only- und Manifestprüfung erfolgreich.
- Backup/Restore und Update-Test erfolgreich.
- keine offenen kritischen Datenverlust- oder Sicherheitsfehler.
