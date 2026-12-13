# Release-Hinweise: Familienkochbuch v1.2.0-beta.1

- **Version:** `1.2.0-beta.1`
- **Vorgesehener Git-Tag:** `v1.2.0-beta.1`
- **Branch:** `master`
- **Release-Typ:** Beta / Pre-release
- **Release-Datum:** `2026-12-12`
- **Android-Konfiguration (`app/android/app/build.gradle`):**
  - `applicationId`: `de.familienkochbuch.app`
  - `versionCode`: `3` (erhöht von `2`)
  - `versionName`: `1.2.0-beta.1`
- **Eigenständige technische Formate (unverändert gegenüber App-Versionssprung):**
  - Datenbankschema-Version: `16` (`app/src/services/database-service.ts`)
  - Backup-Dateiformat: `familienkochbuch-archive`, Formatversion `1` (`app/src/services/backup-service.ts`)

> **Wichtiger Beta-Hinweis:** Diese Vorabversion (Pre-release) wurde auf Web-/TypeScript- und simulierter SQLite-/Transport-Ebene umfassend automatisiert getestet, enthält aber **noch keinen** in dieser Umgebung ausgeführten nativen Android-Gradle-Build und **noch keine** abgeschlossenen Hardwaretests auf zwei physischen Android-Smartphones.

---

## 1. Neue Funktionen gegenüber `v1.1.0-beta.1`

### Dezentrale lokale WLAN-Synchronisierung & bidirektionale QR-Geräteaufnahme
- Direkter Peer-to-Peer-Abgleich innerhalb desselben lokalen WLANs ohne Cloudserver, Relay-Server, Benutzerkonten oder Mobilfunkübertragung (`LanSyncPlugin`, `SyncEngineService`, `SyncDeviceService`, `PairingService`, `MediaSyncService`).
- Dienstsuche über mDNS / Android NSD (`_famkochbuch._tcp.`, Port `41891`) sowie Wi-Fi-gebundene Socket-Kommunikation (`NetworkCapabilities.TRANSPORT_WIFI`) mit RFC1918-/ULA-Adressprüfung.
- Gleichberechtigte Familiengeräte nach dem Beitritt ohne dauerhafte Erreichbarkeitspflicht des ersten Geräts.
- Bidirektionale QR-Code-Aufnahme (`mode = 'invite'` und `mode = 'join'`) ohne dauerhafte private Schlüssel oder Datenbankschlüssel im QR-Code (120 s Gültigkeit, Einmalverwendung, ephemere ECDH-Schlüssel, 6-stelliger SAS-Vergleichscode).
- Gerätewiderruf mit automatischer Epochenrotation (`epoch++`) und bidirektionalem Epochen-Upgrade.
- Fortsetzbare Chunk-Synchronisierung für Rezept-, Vorrats-, Lagerort- und Kochhistorien-Fotos mit SHA-256-Prüfung.

### Gemeinsame Essens-Timer
- Mehrere parallele Essens-Timer mit optionalem Rezept- oder Wochenplan-Bezug (`SharedTimerService`, `TimersView.vue`, `SharedTimersCard.vue`).
- UTC-basierter Countdown (`target_finished_at`), unabhängig vom Sekunden-Tick und widerstandsfähig gegen vorübergehenden WLAN-Ausfall.
- Native Android-Ausführung über `SharedTimerPlugin`, `TimerForegroundService`, `SharedTimerAlarmReceiver` und `SharedTimerBootReceiver` (Wiederherstellung nach App-/Geräteneustart und Zeitumstellung).

### Vollständige Einkaufsliste & automatische Vorratsübernahme
- Eigener Navigationsbereich **Einkaufsliste** mit Zähler für offene Artikel, 9 konfigurierbaren Supermarkt-Kategorien, Mengen-Stepper, Rückgängig-Löschen sowie Rezept- und Wochenplan-Vorschau mit optionalem Vorratsabzug (`ShoppingRepository`, `shopping-planner-service.ts`, `ShoppingListView.vue`, `ShoppingPreviewModal.vue`).
- Offline-Teilen per formatierter Textkopie/Textdatei und JSON-Export/Vorschau-Merge-Import (ohne externe APIs oder Cloud).
- Strikte Unterscheidung zwischen „Erledigt, nicht gekauft“ (`done`) und „Gekauft“ (`bought`); automatische Vorratsübernahme findet ausschließlich bei „Gekauft“ statt (`ShoppingPurchaseService`).
- Freiwillige Lagerortzuweisung („Noch keinem Lagerort zugeordnet“) mit eigenem Bereich **„Noch einzuräumen“** in `PantryView.vue` (Einzel- und Sammelzuweisung), Teilkauf-Unterstützung (`keep-remaining-open` / `complete`), sicherem Kauf-Storno ohne Negativbestand sowie kommutativer Bestandsbewegung im LAN-Sync.

### Flexible Mahlzeitenplanung
- Konfigurierbare Mahlzeiten (`Frühstück`, `Mittagessen`, `Abendessen`, `Snack` sowie eigene Mahlzeiten) und Gerichtsfelder (`Suppe`, `Hauptgericht`, `Beilage`, `Salat`, `Dessert`, eigene Felder) inklusive vollständiger Aktivierung/Deaktivierung und Tages-Auslassungen (`MealConfigRepository`).
- Standardmäßig bleibt ausschließlich `Abendessen` (Suppe, Hauptgericht, Beilage) aktiv, damit bestehende Haushalte ihren gewohnten Ablauf nahtlos behalten.

---

## 2. Technische Änderungen & Sicherheit

- **Verschlüsselung & Schlüsselverwaltung:**
  - `DatabaseService.openDatabase()` erzeugt auf Neugeräten automatisch einen zufälligen 256-Bit-SQLCipher-Schlüssel (`setEncryptionSecret`), wenn noch kein Schlüssel vorliegt; bestehende Datenbanken ohne hinterlegten Schlüssel werden weiterhin sicher abgewiesen.
  - EC-P-256-Geräteidentitäten (`LanIdentityKeyStore`) und Epochen-Schlüssel-Wrapping liegen im `AndroidKeyStore`; zusätzlich zu TLS 1.3 (ab API 29) bzw. TLS 1.2 ECDHE-ECDSA PFS (API 24–28) mit SPKI-Pinning werden Sync-Nutzdaten pro Epoche mit AES-256-GCM verschlüsselt.
  - `.kochbuch`-Backups nutzen weiterhin PBKDF2-SHA-256 (600.000 Iterationen) + AES-256-GCM und prüfen Daten- sowie Medien-SHA-256-Prüfsummen.
- **Versionierte Release-Anpassungen:**
  - `app/package.json` & `app/package-lock.json`: `1.2.0-beta.1`
  - `app/android/app/build.gradle`: `versionCode 3`, `versionName "1.2.0-beta.1"`
  - `app/src/services/backup-service.ts`: Standard-`appVersion` im Backup-Manifest auf `1.2.0-beta.1` angehoben
  - `CHANGELOG.md`, `README.md` und dieses Release-Dokument aktualisiert.

---

## 3. Datenbankmigrationen

Alle Schemaänderungen laufen transaktional und datenerhaltend über `DatabaseService`:
- **v12:** Sync-Tabellen (`sync_groups`, `sync_device_identity`, `sync_devices`, `sync_group_memberships`, `sync_peer_watermarks`, `sync_state_kv`, `sync_entity_meta`, `sync_outbox`, `sync_tombstones`, `sync_applied_events`, `sync_conflicts`, `sync_media_transfers`) sowie `shared_timers` und `media_assets.plain_sha256`.
- **v13:** Erweiterte Zeitstempel- und Steuerfelder an `shared_timers` (`started_at`, `target_finished_at`, `paused_at`, `completed_at`, `completion_source`, `created_by_device_id`).
- **v14:** `shopping_items` und `shopping_category_orders`.
- **v15:** `meal_types`, `meal_slots`, `meal_day_skips` sowie nicht-destruktive Slot-Migration an `planned_items`, `week_template_items`, `cooking_events` und `recipes.suitable_meal_type_ids_json`.
- **v16:** Erweiterung von `pantry_items` (`brand`, `barcode`, `purchase_price`, `last_purchased_at`, `applied_movement_ids_json`) und `shopping_items` (`bought`-Status und Kauf-/Produktspalten) sowie neue Tabellen `shopping_purchases` und `pantry_stock_movements`.

---

## 4. Android-Berechtigungen (`app/android/app/src/main/AndroidManifest.xml`)

Für den lokalen WLAN-Abgleich, QR-Scan und lokale Timer-Benachrichtigungen sind ausschließlich folgende Berechtigungen deklariert:
- `android.permission.INTERNET` *(hart im Code über `NetworkCapabilities.TRANSPORT_WIFI` + RFC1918-/ULA-Filter auf lokales WLAN beschränkt; keine Cloud-/Mobilfunkverbindungen)*
- `android.permission.ACCESS_NETWORK_STATE`
- `android.permission.ACCESS_WIFI_STATE`
- `android.permission.CHANGE_WIFI_MULTICAST_STATE`
- `android.permission.ACCESS_LOCAL_NETWORK`
- `android.permission.CAMERA`
- `android.permission.POST_NOTIFICATIONS`
- `android.permission.RECEIVE_BOOT_COMPLETED`
- `android.permission.SCHEDULE_EXACT_ALARM`
- `android.permission.FOREGROUND_SERVICE`
- `android.permission.FOREGROUND_SERVICE_SPECIAL_USE`

`android:allowBackup="false"` bleibt unverändert aktiv (`backup_rules.xml` und `data_extraction_rules.xml` schließen sämtliche Domains aus).

---

## 5. Testergebnisse

### Erfolgreich ausgeführte automatisierte Prüfungen
- `npm --prefix app run lint` (`vue-tsc -b --noEmit`): **bestanden** (0 TypeScript-/Template-Fehler).
- `npm --prefix app run test` (`vitest run`): **28 von 28 Testdateien / 249 von 249 Tests bestanden**, darunter:
  - verlustfreie Migrationstests von v11 / v13 / v14 / v15 auf v16 (`database-service.spec.ts`, `sync-phase4.spec.ts`, `shopping-list.spec.ts`, `meal-config.spec.ts`, `shopping-purchase-pantry.spec.ts`);
  - vollständige QA- und Sicherheitsmatrix (`phase12-qa-security.spec.ts`, `sync-phase5-7.spec.ts`, `sync-phase8-media.spec.ts`);
  - Timer-Neustart-/Uhrzeit-/Offline-Konflikttests (`shared-timer-service.spec.ts`);
  - Einkaufslisten-, Teilkauf-, Vorratsabgleich-, Storno- und Multi-Device-Sync-Tests (`shopping-list.spec.ts`, `shopping-purchase-pantry.spec.ts`);
  - verschlüsselter Backup-/Restore- und Selective-Merge-Zyklus (`backup-service.spec.ts` + jeweilige Fach-Specs).
- `npm --prefix app run build` (`vue-tsc -b && vite build`): **bestanden** (Produktions-Web-Bundle unter `app/dist/` erstellt).

### Nicht in dieser Umgebung ausführbare Prüfungen
- **Nativer Android-Gradle-Build (`./gradlew assembleDebug`):** In der Container-Umgebung sind weder Java JDK 21 noch Android SDK installiert (`java: not found`).
- **Signierter Release-Build (`assembleRelease` / `bundleRelease`):** Keine Release-Signing-Konfiguration (`signingConfigs.release` / Keystore) im Repository vorhanden.

---

## 6. Bekannte Einschränkungen & noch offene Hardwaretests

Folgende Prüfungen müssen vor einer späteren stabilen Freigabe noch auf **mindestens zwei physischen Android-Geräten** durchgeführt werden:
1. **Nativer Gradle-Debug-Build & Update-Installation:** Bau via GitHub Actions (`.github/workflows/android-apk.yml`) oder lokal mit Android SDK / Java 21 sowie Direkt-Update über eine bestehende Installation von `v1.0.0-beta.1` / `v1.1.0-beta.1` (gleiche `applicationId`, gleiche Signatur, `versionCode 3`).
2. **Echtes Heim-WLAN & Discovery:** mDNS/`NsdManager`-Erkennung zwischen zwei Smartphones im selben WLAN, Verhalten bei deaktiviertem Internet, blockierter Übertragung über Mobilfunk, AP-Isolation / manueller IP-Prüfung und Wiederaufbau nach WLAN-Abbruch.
3. **Bidirektionales QR-Pairing live:** Kamera-Scan mit `jsqr` in beide Richtungen (`invite` und `join`), SAS-Bestätigung, Ablauf nach 120 s und Ablehnung abgelaufener/wiederverwendeter Codes.
4. **Live-mTLS, Medien-Transfer & Widerruf:** Erster Vollabgleich inkl. verschlüsselter Fotos (`MediaVaultPlugin` + `MediaSyncService`) sowie Gerätewiderruf mit Epochenwechsel auf realen Geräten.
5. **Timer & Erinnerungen unter Android-Energieverwaltung:** Verhalten von `TimerForegroundService`, `SCHEDULE_EXACT_ALARM`, Doze-Modus, Hersteller-Akkuoptimierungen und `BOOT_COMPLETED` nach Geräteneustart.
6. **Hinweis für Android 7–9 (API 24–28):** Plattform-JSSE nutzt dort TLS 1.2 mit strengen ECDHE-ECDSA-AES-GCM-Suiten; TLS 1.3 wird ab Android 10 (API 29) erzwungen (`docs/11_DECISIONS_OPEN_QUESTIONS.md`).

---

## 7. Installations-, Release-Artefakt- & Backup-Hinweise

### Debug-APK vs. signiertes Release
- Eine **Debug-APK** für interne Familientests entsteht in GitHub Actions (`.github/workflows/android-apk.yml`) oder lokal über:
  ```bash
  cd app
  npm ci
  npm run build
  npx cap sync android
  cd android
  ./gradlew --no-daemon assembleDebug
  ```
  Ausgabe: `app/android/app/build/outputs/apk/debug/app-debug.apk` (mit Debug-Zertifikat signiert, **nicht** als signiertes Produktionsrelease deklarieren).
- Für ein **signiertes Release (`.apk` oder `.aab`)** werden ein lokaler, außerhalb von Git sicher aufbewahrter Release-Keystore sowie entsprechende lokale Gradle-Signaturparameter benötigt. Private Schlüssel und Passwörter gehören niemals ins Repository.

### Update von älteren Versionen & Backup-Empfehlung
- **Vor jedem Update unbedingt ein verschlüsseltes `.kochbuch`-Komplettbackup erstellen** (*Mehr → Backup, Export & Import*) und extern sichern.
- Bei einem regulären App-Update muss das Installationspaket mit derselben Signatur wie die vorher installierte App (`v1.0.0-beta.1` / `v1.1.0-beta.1`) signiert sein; bei unterschiedlichem Debug-/Release-Zertifikat erlaubt Android kein direktes Drüberinstallieren.
- Die bestehenden Daten (`recipes`, Familienmitglieder, Wochenpläne, Vorlagen, Kochhistorie, Vorräte, Einkaufsliste, Timer) werden bei Schema-Migration bis `v16` automatisch und verlustfrei übernommen; nicht zuvor geöffnete Neugeräte legen beim ersten Start automatisch einen eigenen SQLCipher-Schlüssel an.
