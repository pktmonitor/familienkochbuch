# 11 – Entscheidungen und offene Punkte

## 1. Verbindlich durch Nutzer festgelegt

- Lokale Android-App (offline-first, lokale SQLite-Datenbank und privater Medienspeicher je Smartphone).
- Direkte Peer-to-Peer-Synchronisierung ausschließlich im selben lokalen WLAN (keine Cloudserver, keine externen Sync- oder Relay-Server, keine externen APIs/Datenbanken, keine Konten/Registrierungen, keine Übertragung über mobile Daten).
- Erste Einrichtung erstellt die Familiengruppe; weitere autorisierte Geräte werden gleichberechtigte Teilnehmer ohne dauerhafte Erreichbarkeitspflicht des ersten Geräts.
- Bidirektionale QR-Code-basierte Geräteaufnahme (Variante A: Bestandsgerät zeigt QR; Variante B: neues Gerät zeigt QR), ohne dauerhafte private Schlüssel oder Datenbankschlüssel im QR-Code.
- Ende-zu-Ende-verschlüsselte direkte Gerätekommunikation inkl. Gerätewiderruf und Schlüsselrotation.
- Gemeinsame Essens-Timer mit unabhängigem lokalem Countdown und lokalen Fertig-Benachrichtigungen auf jedem teilnehmenden Gerät.
- Manuelles `.kochbuch`-Teilen/Import/Export sowie PDF-Export bleiben vollständig erhalten.
- Hauptmodule: Rezepte, Familie/Vorlieben, Wochenplan, Shuffle, Wochenvorlagen, Kochhistorie/Statistiken, interaktiver Schritt-für-Schritt-Kochmodus, Vorrat (inkl. Barcode-/QR-Scan & Offline-Verpackungs-OCR), gemeinsame Einkaufsliste, Backup/Import/Export, Einstellungen, WLAN-Synchronisierung & gemeinsame Essens-Timer.
- **Ausdrücklich zurückgestellt:** native Android-Share-Sheet-Übergabe der Einkaufsliste an Dritt-Apps, KI-Funktionen, automatischer Rezeptimport, Mealie-/Tandoor-Integration.
- **Lokale Vorbereitung & Grenzen für externes Teilen der Einkaufsliste:** Formatierte Klartext-Kopie/-Exportdatei sowie JSON-Export mit Artikel-IDs und Versionsinformationen samt Vorschau-basiertem Import-Merge sind lokal in `ShoppingListView.vue` umgesetzt; eine spätere Übergabe über das native Android-Teilen-Menü bleibt optional vorgemerkt. Verbindlich untersagt bleiben direkte WhatsApp-/E-Mail-APIs, automatische Nachrichtenüberwachung, eigene Server und Cloud-Synchronisierung; Versand erfolgt nur nach manueller Auswahl und Bestätigung durch den Benutzer, vollständig unabhängig vom lokalen WLAN-Sync (`docs/00_SCOPE.md`).
- **Dauerhaft ausgeschlossen:** Allergie-/Unverträglichkeitsverwaltung, Sternebewertungen und separate Kommentar-Threads (optionale Koch-Bemerkungen direkt am abgeschlossenen Kochereignis sind zulässig), Resteplanung, stilles Vorratsabbuchen beim bloßen Planen/Ansehen/Auto-Archivieren, Werbung/Tracking/Telemetrie.

## 2. Bestätigter Implementierungsstand (`v1.1.0-beta.1` + Sync/Timer/Einkaufsliste/Kategorien/Vorrat/Kochmodus)

| Entscheidung | Aktueller Stand | Status |
|---|---|---|
| UI | Vue `3.5.47` + TypeScript `6.0.3` + Vite `8.4.2` | Umgesetzt |
| Navigation & State | Reaktive Ansichtswahl in `App.vue` + Views (inkl. 6. Haupttab **Einkaufsliste**) | Umgesetzt |
| App-Hülle | Capacitor `8.6.3` (`minSdkVersion 24`, `targetSdkVersion 36`) | Umgesetzt |
| Datenbank | `@capacitor-community/sqlite` `8.1.1` (Android, Schema v20) / `sql.js` `1.16.0` (Web) | Umgesetzt |
| DB-Verschlüsselung | SQLCipher aktiviert (`androidIsEncryption: true`) + automatische 256-Bit-Schlüsselerzeugung in `DatabaseService` (`setEncryptionSecret`) | Umgesetzt (Gerätetest offen) |
| Mediendateien | `MediaVaultPlugin` (`AndroidKeyStore` + AES-256-GCM in `noBackupFilesDir`) + `MediaSyncService` | Umgesetzt (Gerätetest offen) |
| Erinnerungen | `MealReminderPlugin` (`AlarmManager.setAndAllowWhileIdle` + `MealReminderBootReceiver`) | Umgesetzt |
| PDF | Lokaler A4-PDF-Export (`pdf-export-service.ts`) | Umgesetzt |
| Einkaufsliste | `ShoppingRepository`, `shopping-planner-service.ts`, `ShoppingListView.vue`, `ShoppingPreviewModal.vue` (inkl. LAN-Sync, Backup & Share-Export/Import-Merge) | Umgesetzt (Android-UI-/Gerätetest offen) |
| Vorratsverbrauch beim Kochen | `CookingConsumptionService`, `CookConfirmationModal.vue`, Zutat-Vorrats-Verknüpfung, Einheitenumrechnung (`kg/g`, `l/ml`, `Stück`), Portionsskalierung, Undo, LAN-Sync & Backup | Umgesetzt (Android-UI-/Gerätetest offen) |
| Interaktiver Kochmodus | `CookingModeView.vue`, `CookingModeService`, `ScreenWakePlugin` (`FLAG_KEEP_SCREEN_ON`), Multi-Timer-Integration & `cooking_events.note` | Umgesetzt (Android-Gerätetest offen) |
| Barcode-/QR- & Produkterkennung | `ProductScannerPlugin` + `ProductBarcodeScannerActivity` (gebündeltes ML Kit Barcode-Scanning `17.3.0` + Text-Recognition `16.0.1` + CameraX `1.4.2`), `ProductScannerModal.vue`, `ProductCatalogRepository`, streng freiwilliger Open-Food-Facts-API-v3-Einzelabruf, LAN-Sync & Backup | Umgesetzt (Android-Gerätetest offen) |
| LAN-Transport & Discovery | `LanSyncPlugin` (`NsdManager` `_famkochbuch._tcp.`, `TRANSPORT_WIFI`-Bindung, Port `41891`, `LanIdentityKeyStore`) + offline QR (`qrcode` + `jsqr`) | Umgesetzt (Zwei-Geräte-Android-Test offen) |
| Sync & Konflikte | Dezentrales HLC-/Delta-Mesh über aktive Peers inkl. Tombstones, Konfliktprotokoll, Widerruf & Epochen-Upgrade | Umgesetzt (Gerätetest offen) |
| Essens-Timer | Synchronisierte Timer-Zustände + `SharedTimerPlugin` / `TimerForegroundService` / `SharedTimerAlarmReceiver` / `SharedTimerBootReceiver` | Umgesetzt (Gerätetest offen) |
| Lokale Sprachsteuerung (optional) | `LocalVoiceAiPlugin` (API 31+ On-Device Speech ohne Cloud-Fallback), `voice-command-parser.ts`, `LocalVoiceAiService`, `VoiceShoppingAdapter` (`ShoppingRepository`), `VoiceAssistantModal.vue`, `VoiceAiSettingsView.vue` & `docs/LOCAL_VOICE_AI_ARCHITECTURE.md` | Umgesetzt ohne gebündeltes LLM/`whisper.cpp` (Gerätetest offen) |

## 3. Getroffene technische Festlegungen & verbleibende Hardware-Prüfpunkte

1. **TLS 1.3 / TLS 1.2 bei `minSdkVersion 24`:** `LanSyncPlugin.java` nutzt nativ Plattform-JSSE ohne externes `conscrypt`-Paket: ab API 29 (`Android 10+`) wird **TLS 1.3** erzwungen, auf API 24–28 (`Android 7–9`) wird ausschließlich **TLS 1.2 mit strengen ECDHE-ECDSA-AES-GCM-PFS-Suiten** freigeschaltet. Soll auch auf Android 7–9 TLS 1.3 laufen, müsste später entweder `minSdkVersion` auf `29` angehoben oder `conscrypt-android` gebündelt werden.
2. **Offline-QR-Erzeugung & -Scan ohne Play Services:** Umgesetzt rein lokal über `qrcode` (Erzeugung) und `jsqr` über Live-Kamerabild/`<canvas>` in `pairing-service.ts`/`SyncDevicesView` ohne Google Play Services oder Internetzugriff.
3. **SQLCipher-Schlüsselanlage (`DatabaseService`):** Die frühere Lücke auf Neugeräten wurde durch automatische Erzeugung eines 256-Bit-Zufallsschlüssels (`setEncryptionSecret`) vor DB-Öffnung geschlossen (`app/src/services/database-service.ts`).
4. **Konfliktlösung bei simultanen Wochenplan-Slot-Belegungen & Rezepten:** Gelöst über deterministisches HLC-LWW inkl. Nachverfolgung in `sync_conflicts` (`SyncConflictResolver`), sodass keine Überschreibung stillschweigend verloren geht.
5. **Rechte für Geräteaufnahme und Widerruf:** Jedes aktive aufgenommene Familiengerät kann gleichberechtigt weitere Geräte aufnehmen (mit SAS-Bestätigung am Bestandsgerät) oder Geräte widerrufen (`epoch = epoch + 1` + Schlüsselrotation + bidirektionale Epochen-Angleichung).
6. **Zwingende physische Geräte- und APK-Tests (offen):** Native Android-Gradle-Builds (`./gradlew`) sowie Zwei-Geräte-Tests im realen Heim-WLAN (mDNS/Multicast, `TRANSPORT_WIFI`-Bindung bei aktivem Mobilfunk, Live-QR-Kamera-Scan A & B, ML-Kit-Barcode-/Verpackungs-OCR auf Produktverpackungen inkl. Ablehnung von Pairing-QR-Codes, freiwilliger Open-Food-Facts-Abruf bei aktivem Netz vs. Flugmodus, TLS-mTLS, Gerätewiderruf live, Doze/`AlarmManager`/Reboot-Timer, Update-APK über bestehende Installation) stehen noch auf echter Android-Hardware aus.

## 4. Risiken und technische Prüfung

- Android-Hersteller-Restriktionen (Aggressive Akku-Optimierung / Multicast-Filter auf manchen Routern oder Smartphones wie Xiaomi/Samsung/Huawei).
- mDNS/NSD-Zuverlässigkeit im Heim-WLAN (`AP Isolation` im Router blockiert direktes P2P; manueller LAN-IP-Fallback im selben Subnetz optional hilfreich).
- `AndroidKeyStore`-Schlüssel gehen bei Deinstallation verloren – Geräte müssen danach neu per QR gekoppelt werden; Datenwiederherstellung bleibt zusätzlich über `.kochbuch`-Backups gesichert.
- Keine Garantie gegen kompromittiertes Betriebssystem/Root/privilegierte Schadsoftware.
