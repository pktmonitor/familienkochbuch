# 01 – Technische Architektur

## 1. Architekturziele

- Offline-first mit vollständiger lokaler Datenhaltung (SQLite/SQLCipher und privater Medienspeicher) auf jedem Smartphone.
- Direkte Peer-to-Peer-Kommunikation ausschließlich innerhalb desselben lokalen WLANs (keine Cloudserver, keine externen Sync-/Relay-Server, kein Mobilfunk).
- Klare Trennung zwischen Oberfläche, Fachlogik, Datenbank, Dateispeicher und nativer Plattform-/Netzwerkschicht.
- Module sollen unabhängig getestet und erweitert werden können.
- App-Updates dürfen Nutzerdaten nicht verlieren.
- Export/Import, Backup und Gerätesynchronisierung verwenden versionierte, prüfbare und authentifiziert verschlüsselte Formate.

## 2. Technologie-Stack (Ist-Stand)

| Bereich | Aktueller Stand (`v1.1.0-beta.1` + Sync/Timer-Ausbau) | Status |
|---|---|---|
| Android-Hülle | Capacitor (`@capacitor/core`/`android` `8.6.3`), `minSdkVersion 24`, `targetSdkVersion 36` | Implementiert |
| UI-Framework | Vue `3.5.47` + TypeScript `6.0.3` + Vite `8.4.2` | Implementiert |
| Navigation | Reaktives `currentView`-Routing in `App.vue` (`vue-router` als Paket ungenutzt) | Implementiert |
| Zustandsverwaltung | Reaktiver Zustand in `App.vue` + spezialisierte Views | Implementiert |
| Datenbank | `@capacitor-community/sqlite` `8.1.1` (Android, Schema v14) / `sql.js` `1.16.0` (Web-Preview & Tests) über `DatabaseService` | Implementiert |
| DB-Verschlüsselung | SQLCipher aktiviert (`androidIsEncryption: true`); automatische 256-Bit-Schlüsselerzeugung (`setEncryptionSecret`) bei Neuanlage umgesetzt | Implementiert (Gerätetest offen) |
| Lokale Medien | `MediaVaultPlugin` (`AES/GCM/NoPadding`, `AndroidKeyStore`, `noBackupFilesDir`) + `WebPhotoVaultService` | Implementiert |
| Erinnerungen | `MealReminderPlugin` (`AlarmManager.setAndAllowWhileIdle` + `MealReminderBootReceiver`) | Implementiert |
| Tests | Vitest `5.1.2` (26 Testdateien inkl. Einkaufslisten-, Sync-, Medien-, Timer- und Sicherheits-Tests) + `vue-tsc` | Implementiert |
| LAN-Discovery & mTLS | `LanSyncPlugin` (`NsdManager` `_famkochbuch._tcp.`, `TRANSPORT_WIFI`-Socketbindung, TLS 1.3 ab API 29 / TLS 1.2 ECDHE-ECDSA PFS auf API 24–28, SPKI-Pinning, `LanIdentityKeyStore`) + offline QR (`qrcode` + `jsqr`) | Implementiert (Zwei-Geräte-Android-Test offen) |
| Sync & Timer | `SyncEngineService`, `SyncTrackingService`, `SyncConflictResolver`, `MediaSyncService`, `SharedTimerService` + `SharedTimerPlugin` / `TimerForegroundService` / `SharedTimerAlarmReceiver` | Implementiert (Gerätetest offen) |

## 3. Schichten

### UI-Schicht
- Seiten, Komponenten, Formulare, Navigation.
- Keine SQL-Abfragen und keine Dateisystemlogik in UI-Komponenten.
- UI ruft Anwendungsfälle/Services auf.

### Anwendungs-/Fachschicht
- Rezeptverwaltung
- Wochenplanung
- Shuffle-Engine
- Kochhistorie
- Familienvorlieben
- Vorratsverwaltung
- Gemeinsame Einkaufsliste & Rezept-/Wochenplan-Bedarfsplanung (`shopping-planner-service.ts`)
- Import/Export
- Backup/Wiederherstellung
- PDF-Erstellung

Diese Schicht enthält nachvollziehbare Geschäftsregeln und soll möglichst ohne Android-UI testbar sein.

### Repository-Schicht
- `RecipeRepository`
- `FamilyRepository`
- `WeeklyPlanRepository`
- `WeeklyTemplateRepository`
- `CookingHistoryRepository`
- `PantryRepository`
- `ShoppingRepository`
- `MediaRepository`
- `BackupService` / `PdfExportService` / `ShuffleService`
- `SyncTrackingService` / `SyncDeviceService` / `SyncConflictResolver` / `SyncEngineService` / `MediaSyncService` / `PairingService` / `SharedTimerService`

Repositories und Services kapseln SQLite-Abfragen über `DatabaseService` und liefern typisierte Datenobjekte.

### Infrastruktur-Schicht
- SQLite-Adapter und Migrationen
- privater Dateispeicher
- Fotoaufnahme/Bildauswahl
- Verschlüsselung und Schlüsselverwaltung
- Dateiauswahl/Android Share Sheet
- PDF-Generierung
- Backup-Archiv

## 4. Modulstruktur (Vorschlag)

```text
src/
  app/                 # App-Einstieg, Router, globale Stores
  components/          # wiederverwendbare UI-Komponenten
  features/
    recipes/
    family/
    planner/
    shuffle/
    history/
    pantry/
    transfer/
    settings/
  application/         # Use-Cases und Abläufe
  domain/              # fachliche Modelle und Regeln
  data/
    repositories/
    database/
    migrations/
  platform/
    files/
    camera/
    crypto/
    sharing/
  styles/              # globale Tokens und responsive Regeln
  utils/
tests/
```

## 5. Datenfluss

Beispiel: „Rezept als gekocht markieren“

UI → `MarkPlannedItemCooked` Use-Case → Transaktion im Repository → `planned_items` aktualisieren und `cooking_events` anlegen → UI aktualisieren.

Beispiel: „Foto hinzufügen“

UI → Bildauswahl/Kamera → Bildvalidierung und Kopie in privaten App-Speicher → optional verschlüsseln → Metadaten in `media_assets` speichern → Referenz an Rezept/Vorrat hängen.

## 6. Offline- und lokale WLAN-Architektur

- Alle benötigten HTML-, CSS-, JavaScript- und Schriftdateien werden lokal in der APK ausgeliefert.
- Keine extern geladenen Bibliotheken, Fonts, Bilder, Web-APIs oder Telemetrie zur Laufzeit.
- Keine Cloudserver, keine externen Synchronisierungsdienste, keine Relay-Server, keine Konten und keine Datenübertragung über mobile Daten.
- **Lokale WLAN-Synchronisierung:** Direkte Peer-to-Peer-Verbindungen zwischen autorisierten Geräten der Familiengruppe ausschließlich innerhalb desselben lokalen WLANs (`NsdManager` `_famkochbuch._tcp.`, Bindung an `NetworkCapabilities.TRANSPORT_WIFI`, gegenseitige mTLS-Authentifizierung per EC-P-256-SPKI-Pinning sowie zusätzliche E2E-Verschlüsselung mit AES-256-GCM pro Gruppenepoche).
- **Android-Berechtigungen:** `app/android/app/src/main/AndroidManifest.xml` deklariert ausschließlich lokal benötigte Rechte (`INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `ACCESS_LOCAL_NETWORK`, `CAMERA`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`). Ausgehende Verbindungen an öffentliche IP-Adressen oder Mobilfunknetze werden in `LanSyncPlugin.java` technisch blockiert.
- Die Android-Dateiauswahl und das Teilen-Menü dürfen weiterhin für manuell vom Nutzer ausgelöste `.kochbuch`-Exporte verwendet werden.
- Details zu Protokoll, QR-Beitritt, Keystore, Konfliktauflösung und Timern sind in `docs/14_SYNC_TIMER_ARCHITECTURE.md` dokumentiert.

## 7. Responsive Layout

- CSS Grid/Flexbox und relative Layouts verwenden.
- Schmale Smartphones als primäres Ziel.
- Android-Schriftgrößen-Skalierung berücksichtigen.
- Hoch- und Querformat testen.
- Bei breiteren Displays dürfen zusätzliche Spalten angezeigt werden; auf schmalen Geräten bleiben Inhalte gut bedienbar.

## 8. Plugin-Auswahl SQLite

Kandidaten für einen Prototyp:
- `@capacitor-community/sqlite`
- `@capawesome-team/capacitor-sqlite`

Vor der Auswahl prüfen:
- Kompatibilität mit der konkret gewählten Capacitor-Hauptversion.
- aktuelle Wartung und Issues.
- Android-Build/ABI-Kompatibilität.
- SQLCipher-Unterstützung, Lizenzhinweise und anwendbare Export-/Importpflichten.
- Transaktionen, Migrationen, WAL-Modus und Fehlerbehandlung.
- Datenbankdatei im privaten internen App-Speicher.

Die Anwendung verwendet eine eigene `DatabaseAdapter`-Schnittstelle, damit das Plugin später austauschbar bleibt.

## 9. Prototyp vor der Hauptentwicklung

Der erste technische Prototyp soll nur:
1. leere Capacitor-App starten,
2. Vue/TypeScript-Oberfläche anzeigen,
3. SQLite-Datenbank öffnen,
4. einen Datensatz schreiben und lesen,
5. App beenden und neu starten,
6. denselben Datensatz weiter lesen,
7. das Netzwerk-/Manifest-Prüfverfahren demonstrieren.

Erst nach erfolgreichem Prototyp werden endgültige Paketversionen und Datenbank-Plugin festgelegt.

## 10. Intelligente Vorratsprüfung (Heute & Woche)

- **Berechnungsschicht (`app/src/services/pantry-check-service.ts`)**: Reine, lokal laufende TypeScript-Logik ohne SQL in UI-Komponenten. Verwendet `extractWeeklyPlanMeals`, `resolveUnitSpec`, `combineQuantities`, `suggestShoppingCategory`, `scaleIngredientQuantity`, `normalizePantryName` und `normalizeShoppingItemName`.
- **UI-Schicht (`PantryCheckBanner.vue`, `PantryCheckDetailsModal.vue`)**: Eingebettet in `TodayView.vue` und `WeeklyPlanView.vue` (inkl. Statuspunkten je Tag im Wochenstreifen). `App.vue` lädt die benötigten Wochenrezepte inklusive Zutaten über `repository.getById` nach, aktualisiert bei Vorrats-, Einkaufs-, Plan-, Koch-, Sync- und Restore-Ereignissen und bindet die Aktionen A (Bestand ersetzen), B (Zugang addieren), C (Fehlmenge ohne Duplikat auf Einkaufsliste), D (`pantry_link_mode = 'none'`) sowie die regelbasierte Alternativsuche (`suggestAlternativeRecipes`).
- **Lokale Benachrichtigungen (`pantry-alert-service.ts`, `MealReminderPlugin.java`, `MealReminderScheduler.java`)**: Separate Alarm-Keys (`scheduled_pantry_alerts_v1`) und Notification-ID-Offset, damit bestehende Essensplan-Erinnerungen unberührt bleiben; änderungsbasierte Deduplizierung in `localStorage`.

