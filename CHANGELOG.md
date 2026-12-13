# Änderungsverlauf

Alle nachvollziehbaren Änderungen am Familienkochbuch werden in dieser Datei dokumentiert.

## [Unreleased]

## [1.2.0-beta.1] - 2026-12-12

Beta-Release mit dezentraler lokaler WLAN-Synchronisierung, bidirektionaler QR-Geräteaufnahme, gemeinsamen Essens-Timern, vollständiger Einkaufsliste inklusive automatischer Vorratsübernahme, flexibler Mahlzeitenplanung sowie umfassender Sicherheits- und Qualitätsprüfung (Phasen 4 bis 12, Datenbankschema v12 bis v16).

### Added
- **Datenbank-Synchronisierungsgrundlage (`Schema v12` & `v13`, `DatabaseService`, `SyncTrackingService`, `SyncConflictResolver`)**:
  - Einheitliche UUIDv4-IDs über alle fachlichen Repositories (`uuid.ts`), HLC-Zeitstempel (`hlc_ts`), Änderungsmetadaten (`sync_entity_meta`), zuverlässige Outbox (`sync_outbox`), Tombstones (`sync_tombstones`), Idempotenz-Log (`sync_applied_events`), Konfliktprotokoll (`sync_conflicts`), Peer-Watermarks (`sync_peer_watermarks`) und Medien-Transferstatus (`sync_media_transfers`).
  - Gerätemodell (`sync_groups`, `sync_device_identity`, `sync_devices`, `sync_group_memberships`) ohne dauerhafte Abhängigkeit vom Gründungsgerät.
  - Tabelle `shared_timers` (v12) und erweiterte UTC-Timer-Spalten (`started_at`, `target_finished_at`, `paused_at`, `completed_at`, `completion_source`, `created_by_device_id` in Schema v13).
- **Direkte lokale WLAN-Synchronisierung & QR-Beitritt (`LanSyncPlugin`, `LanIdentityKeyStore`, `PairingService`, `SyncDeviceService`, `SyncEngineService`, `MediaSyncService`)**:
  - Natives Android-Plugin `LanSyncPlugin` mit `NsdManager` (`_famkochbuch._tcp.`), Wi-Fi-gebundener Socket-Kommunikation (`NetworkCapabilities.TRANSPORT_WIFI`), RFC1918/ULA-Adressfilter und EC-P-256-Geräteidentität im `AndroidKeyStore`.
  - Bidirektionaler QR-Beitritt (`mode = 'invite'` und `mode = 'join'`), 120s-Ablaufzeit, Einmalverwendung, ephemere ECDH-Schlüssel mit 6-stelligem SAS-Vergleichscode sowie ausdrücklicher Gerätebestätigung.
  - Ende-zu-Ende-Verschlüsselung pro Gruppenepoche (`AES-256-GCM`) zusätzlich zum mTLS-Transport, Hardware-Wrapping der Epochenschlüssel via `AndroidKeyStore`, Gerätewiderruf mit Epochenrotation (`epoch++`) und bidirektionalem Epochen-Upgrade (`sync_epoch_upgrade_v1`).
  - Bedarfsgesteuerte, fortsetzbare Chunk-Synchronisierung von Rezept-, Vorrats-, Lagerort- und Kochhistorien-Fotos inkl. SHA-256-Integritätsprüfung und Hash-Deduplizierung.
  - Neue Sync-Oberfläche (`SyncSettingsView.vue`, Sync-Status im `MoreHubView.vue`).
- **Gemeinsame Essens-Timer (`SharedTimerService`, `SharedTimerPlugin`, `TimerForegroundService`, `SharedTimerScheduler`, `SharedTimerAlarmReceiver`, `SharedTimerBootReceiver`, `TimersView.vue`, `SharedTimersCard.vue`)**:
  - Mehrere parallele Essens-Timer mit optionaler Rezept-/Wochenplan-Verknüpfung, UTC-Fertigstellungszeitpunkt, Berechnung unabhängig von Sekunden-Ticks, Pause/Fortsetzen/Umbenennen/Abschließen/Abbrechen/Löschen.
  - Native Android-Ausführung über `TimerForegroundService`, exakte Alarme (`SharedTimerAlarmReceiver`) und Wiederherstellung nach Geräteneustart oder Systemzeitänderung (`SharedTimerBootReceiver`), synchronisiert auf alle aktiven Familiengeräte.
- **Vollständige gemeinsame Einkaufsliste (`Schema v14`, `ShoppingRepository`, `shopping-planner-service.ts`, `ShoppingListView.vue`, `ShoppingPreviewModal.vue`)**:
  - Eigener Menüpunkt **Einkaufsliste** mit Zähler für offene Artikel in Bottom-Navigation, App-Header und Startseite; Schnelleingabe (Produktname genügt), Menge/Einheit, Notiz, bevorzugter Laden, optionaler Rezeptbezug, 9 Supermarkt-Kategorien mit synchronisierbarer Reihenfolge, Statusverwaltung (`open` / `done` / `archived`), Mengen-Stepper, Rückgängig-Banner beim Löschen sowie Filter „Nur offene Artikel“, Suche und Fortschrittsanzeige.
  - Rezept- („Zutaten zur Einkaufsliste hinzufügen“) und Wochenplan-Anbindung („Einkauf für diese Woche erstellen“) über `ShoppingPreviewModal.vue` mit Portionsskalierung, Mehrfach-Rezept-Zusammenführung, optionalem Vorratsabzug, strikter Einheiten-Sicherheitsprüfung und Duplikat-Zusammenführung ohne automatisches Überschreiben.
  - Vollständige WLAN-P2P-Synchronisierung (`shopping_item`, `shopping_category_order` inkl. Tombstones und HLC-Konfliktauflösung) sowie vollständige Integration in verschlüsselte `.kochbuch`-Backups und selektive Wiederherstellung/Merge (`BackupService`, `BackupRestoreView.vue`).
  - Lokale Share-/Export-Vorbereitung in `ShoppingListView.vue`: formatierte Klartext-Kopie/-Exportdatei und strukturierter JSON-Export mit Artikel-IDs und Versionsinformationen sowie Vorschau-basierter JSON-Import-Merge (ohne WhatsApp-/E-Mail-APIs, Server oder Cloud).
- **Flexible Mahlzeitenplanung (`Schema v15`, `MealConfigRepository`, `meal-config-types.ts`)**:
  - Frei konfigurierbare Mahlzeiten (`meal_types`, Standard-Vorgaben Frühstück, Mittagessen, Abendessen, Snack plus eigene Mahlzeiten) und Gerichtsfelder (`meal_slots`, z. B. Suppe, Hauptgericht, Beilage, Salat, Dessert) mit vollständiger Aktivierung/Deaktivierung und Tages-Auslassungen (`meal_day_skips`) ohne Verlust bestehender Pläne, Vorlagen oder Kochhistorie.
  - Synchronisierung (`meal_type`, `meal_slot`, `meal_day_skip`) und vollständige Integration in `.kochbuch`-Backup und Wiederherstellung.
- **Einkaufsstatus „Gekauft“ & automatische Vorratsübernahme (`Schema v16`, `ShoppingPurchaseService`, `PantryView.vue`)**:
  - Strikte Trennung der 4 Einkaufsstatus (`open`, `bought`, `done`, `archived`): Abhaken (`done` = „Erledigt, nicht gekauft“) verändert niemals den Vorrat; die Übernahme erfolgt ausschließlich über „Gekauft“ (`bought`).
  - Transaktionale Übernahme per Kauf-Dialog mit Abgleich über Barcode/Name und kompatible Einheiten (`g`/`kg`, `ml`/`l`, Stückeinheiten), Rückfrage bei Mehrdeutigkeit oder Marken-/MHD-Abweichungen (MHD wird niemals automatisch erfunden), Teilkauf (`keep-remaining-open` oder `complete`), optionaler Erfassung von Marke/Barcode/Preis/Foto sowie sicherem Storno („Kauf rückgängig“ inkl. 0-Untergrenze und Korrekturbewegung).
  - Freiwilliger Lagerort (`Noch keinem Lagerort zugeordnet`) samt Bereich „Noch einzuräumen“ in `PantryView.vue` mit Einzel- und Sammelzuweisung sowie kommutativer, idempotenter Bestandsbewegung (`shopping_purchases`, `pantry_stock_movements`, `applied_movement_ids_json`) über LAN-Sync und `.kochbuch`-Backup.

### Changed
- **Release-Versionierung**: App-Paketversion (`app/package.json`, `app/package-lock.json`), Android `versionName` auf `1.2.0-beta.1`, Android `versionCode` von `2` auf `3` (`app/android/app/build.gradle`) sowie Standard-`appVersion` im Backup-Manifest (`backup-service.ts`) aktualisiert; Datenbankschema (`DATABASE_VERSION = 16`) und Backup-Format (`BACKUP_FORMAT_VERSION = 1`) bleiben eigenständige technische Versionssysteme.

### Security
- **QR- und Pairing-Härtung (`PairingService`, `SyncEngineService`)**: Striktes SPKI-Hex-Format, Validierung öffentlicher Schlüssel, Ablehnung nicht-privater `hostHint`-Adressen und öffentlicher Ports bereits beim QR-Scan sowie Authentifizierung/Entschlüsselungsprüfung vor dem Verbrauch von `join`-Sitzungen.
- **SQLCipher-Schlüsselinitialisierung auf Neugeräten**: `DatabaseService.openDatabase()` erzeugt bei fehlendem gespeichertem Schlüssel auf Neugeräten einen zufälligen 256-Bit-Schlüssel und legt ihn über `setEncryptionSecret` ab; bestehende Datenbanken ohne hinterlegten Schlüssel schlagen weiterhin sicher fehl.
- **Lokale Netzwerkbeschränkung**: Explizite WLAN-/NSD-/Kamera-/Timer-Berechtigungen in `AndroidManifest.xml`, kombiniert mit strikter `TRANSPORT_WIFI`-Socketbindung und öffentlichem IP-Filter; unverändert keine Cloudserver, Relays oder Mobilfunkübertragungen.

### Tested
- **Automatisierte Test- und Qualitätssicherung (`shopping-purchase-pantry.spec.ts`, `meal-config.spec.ts`, `shopping-list.spec.ts`, `phase12-qa-security.spec.ts`, `test-sqljs-helper.ts`)**: 28 Vitest-Testsuiten (249 Tests inkl. Schema-Migrationen v12–v16, Einkaufslisten-CRUD/Kategorien/Archiv/Undo, Status „Gekauft“ vs. „Erledigt“ & automatischer Vorratsübernahme, „Noch einzuräumen“, Teilkäufen, Storno, Einheiten-Sicherheit, Rezept- & Wochenplan-Vorschau mit Vorratsabzug, flexiblen Mahlzeiten, 2-Geräte-LAN-Sync/Tombstones/Konflikten/kommutativen Bestandsbewegungen, `.kochbuch`-Backup/Restore, Share-Text/JSON-Export-Import-Merge, QR-Manipulation, bidirektionalem Gerätewiderruf sowie parallelen/offline ablaufenden Essens-Timern), `vue-tsc`-Typprüfung (`npm run lint`) und Vite-Produktionsbuild (`npm run build`) erfolgreich ausgeführt (nativer Android-Gradle-Build und Zwei-Geräte-Hardwaretest stehen auf Zielhardware noch aus).

### Documentation
- **Technischer & fachlicher Dokumentationsabgleich (`README.md`, `docs/RELEASE_1.2.0-beta.1.md`, `docs/00`, `01`, `02`, `06`, `08`, `09`, `11`, `12`, `14`)**: Release-Dokumentation `docs/RELEASE_1.2.0-beta.1.md` erstellt sowie Umfang, Architektur, Datenbankschema (`v16`), Sicherheit, Migrationen, Testplan, Entscheidungen und Roadmap dokumentiert; native Android-Share-Sheet-Übergabe bleibt als optionaler Plattform-Ausbau vorgemerkt.

## [1.1.0-beta.1]

Änderungen seit dem Basis-Testrelease `v1.0.0-beta.1` (umgesetzte Ausbauphasen 1 bis 4 sowie UI- und Workflow-Verbesserungen).

### Added
- **Startseite mit Tagesübersicht & Kennzahlen**: Neue ruhige Einstiegsansicht („Heute auf dem Tisch“, Kennzahlen für Rezepte, Favoriten und Familie sowie Bereich für Lieblingsrezepte).
- **Verschlüsseltes Backup & Teilen (`.kochbuch`)**:
  - Vollständiges Offline-Backup aller Rezepte, Zutaten, Schritte, Familienprofile, Vorlieben, Wochenpläne, Wochenvorlagen, Kochhistorie, Vorräte, Lagerorte und Mediendateien (`BackupService`, `BackupRestoreView.vue`).
  - Separater Export einzelner oder mehrerer ausgewählter Rezepte zum Teilen (optional mit Familienvorlieben).
  - Mehrstufiger Import mit Entschlüsselung, Integritätsprüfung und Vorschau vor jeder Übernahme (selektiver Merge mit Konfliktlösung oder vollständige Wiederherstellung inklusive automatischer Sicherheitskopie vor dem Überschreiben).
- **A4-PDF-Rezeptexport**: Vollständig offline erzeugter PDF-Export für einzelne Rezepte mit aktueller skalierter Portionszahl, Zutaten, Zubereitungsschritten und optionalem eingebettetem Rezeptfoto (`pdf-export-service.ts`).
- **Vorrats- & Lagerortverwaltung (`PantryView.vue`, `pantry-repository.ts`)**:
  - Vorräte mit Menge, Einheit, optionalem Mindesthaltbarkeitsdatum (MHD) inklusive Statuskennzeichnung („Abgelaufen“, „Bald fällig“) sowie Suche und Filterung.
  - Hierarchische Lagerorte (z. B. Raum → Schrank → Fach) mit geschütztem Löschen (Verschieben in Zielort oder Hochstufen von Unterorten).
  - Strikt getrennte Verwaltung von Produktfotos und Ortsfotos.
- **Wochenvorlagen & Woche kopieren (`weekly-template-repository.ts`, `WeeklyPlanView.vue`)**:
  - Bestehende Wochen als benannte Vorlagen speichern, umbenennen, löschen und in beliebige Kalenderwochen übernehmen.
  - Vorherige, nächste, aktuelle oder per Datum gewählte Woche direkt in die Zielwoche kopieren – ausschließlich mit geplanten (nie bereits gekochten) Mahlzeiten und mit Konfliktvorschau vor dem Überschreiben.
- **Kochstatistiken (`HistoryStatisticsSection.vue`, `cooking-stats-service.ts`)**:
  - Auswertung tatsächlicher Kochvorgänge (automatisch abgeschlossene Einträge bleiben ausgeschlossen): Kennzahlen, Top-10-Rezepte mit letztem Kochdatum, monatliche Übersicht, 12-Monats-Jahresübersicht, meistgekochte Kategorien, lange nicht gekochte Rezepte (≥ 30 / 60 / 90 Tage) und noch nie gekochte Rezepte.
- **Zutaten-Schnelleingabe (`ingredient-parser.ts`, `RecipeFormModal.vue`)**: Mehrzeilige Texteingabe für Zutaten mit Live-Vorschau, automatischer Mengen-/Einheitenerkennung, Korrekturmöglichkeit und Wahl zwischen Anhängen oder Ersetzen.
- **Persönliche Darstellung & lokale Erinnerungen (`DisplaySettingsView.vue`, `display-settings.ts`, `meal-reminder-service.ts`)**:
  - Pro Gerät anpassbares Design („Warmes Kochbuch“ / Dunkles Design), Schriftgröße (Normal / Groß / Sehr groß), Karten-Bildgröße (16:9 / 4:3 / 1:1) und Kartenabstand.
  - Optionale lokale Essensplan-Erinnerungen für Android über natives Plugin (`MealReminderPlugin`, `AlarmManager` + `BootReceiver`, standardmäßig deaktiviert und ohne Benachrichtigung an ungeplanten Tagen).
- **Rezeptarchiv & Duplikat-Prüfung**: Archivieren statt endgültigem Löschen mit Rückgängig-Aktion im Banner und Wiederherstellung aus dem Archiv; Hinweis bei der Neuanlage auf exakte oder ähnliche vorhandene Rezeptnamen (`recipe-similarity.ts`).

### Improved
- **Wochenplanung ohne Mitessenden-Zwang**: Die Personenauswahl pro geplanter Mahlzeit sowie entsprechende Pflichtprüfungen und Fehlermeldungen beim Planen oder Shuffle-Übernehmen wurden aus dem Wochenplan-Workflow entfernt.
- **Direkte Shuffle-Steuerung & Vorschlagsfenster**:
  - Zwei direkt sichtbare Aktionen für **Tages-Shuffle** („Tag / Neu mischen“) und **Wochen-Shuffle** („Woche mischen“) inklusive direkter Auswahl berücksichtigter Familienmitglieder (`Alle`, einzelne Personen, `Ohne Vorlieben`) und Zeitraum-Ausschluss kürzlich gekochter Gerichte.
  - Separates Vorschlags-Pop-up mit Wechsel zwischen vorbereiteten Tagen, Einzel-Neuwürfeln pro Gang (`↻ Neu`), komplettem Neuwürfeln und expliziter Rückfrage vor dem Ersetzen bereits geplanter Gerichte.
  - Strikte Berücksichtigung von Vorlieben im Shuffle: Gerichte, die mindestens eine ausgewählte Person nicht mag, werden nicht vorgeschlagen; positive Vorlieben erhöhen die Auswahlchance.
- **Familienvorlieben gezielt getrennt**: Verwaltung der Familienmitglieder, Vorlieben pro Person/Rezept, Anzeige in der Rezeptdetailansicht und Personenfilter in der Rezeptsammlung sowie im Shuffle bleiben vollständig erhalten.
- **Deutsche Vereinheitlichung & Rezeptpflege**:
  - Einheitliche deutsche Kategorien (`Hauptgericht`, `Suppe / Vorspeise`, `Beilage`) mit Erkennung historischer türkischer Bezeichnungen (`recipe-categories.ts`) bei Erhalt individueller Kategorien sowie deutsches Datums- und Zahlenformat.
  - Direktes Umschalten des Favoritenstatus auch in der geöffneten Rezeptdetailansicht, schneller Favoriten-Filter, Sortierung (Standard, Zuletzt gekocht, Name A–Z, Favoriten zuerst) und dauerhaft speicherbare Portionsskalierung (`recipe-scaling.ts`).
- **Erweiterte Kochhistorie**: Monats-, Wochen- und Tageskalender, globale Suche nach Rezept oder kochender Person, nachträgliches Eintragen und Bearbeiten von Einträgen inklusive optionaler Angabe von Person und Kochfoto.
- **Release-Konfiguration**: Android `versionCode` auf `2` und `versionName` auf `1.1.0-beta.1` aktualisiert; Paket- und Backup-Versionsangaben angeglichen.

### Fixed
- **Rezept- und UI-Korrekturen**:
  - Favoritenstatus wird nach Änderungen unmittelbar und konsistent in Karten und geöffneter Detailansicht aktualisiert.
  - Historische Rezepteinträge bleiben beim Archivieren von Rezepten erhalten und lassen sich auch aus Suche und Statistiken direkt öffnen.
  - Konfliktfreies Rückgängigmachen bzw. Ersetzen bereits geplanter Gerichte im Shuffle ohne versehentliches Überschreiben bereits gekochter Einträge.
  - Fehlerbehebungen beim TypeScript-/Vite-Produktionsbuild und der Test-Suite (u. a. typsichere Props für die extrahierten Views, korrekte Datumsbehandlung in Statistiken sowie bereinigte Mock-Bridges in SQLite- und Backup-Tests).

### Design
- **Neues zentrales Designsystem (`app/src/styles/tokens.css`)**: Harmonische Kochbuch-Farbpalette mit warmem Creme (`#FAF7F2`), Weiß (`#FFFFFF`), warmem Beige (`#F1EDE5`), gedecktem Salbeigrün (`#3D6B58`), Terrakotta (`#C46D4E`) und warmem Anthrazit (`#2B2A28`) sowie vollständigem Dark-Theme.
- **Mobile Navigation & aufgeräumte Startseite**: Feste 5-Tab-Bottom-Navigation (`Heute`, `Rezepte`, `Wochenplan`, `Vorrat`, `Mehr`), kompakter App-Header und Entfernung doppelter Navigationskacheln auf der Startseite.
- **Fokussierte Heute-Ansicht (`TodayView.vue`)**: Bei geplanten Gerichten wird der einleitende Überschriftenblock ausgeblendet, sodass die großen Rezeptbilder und Aktionsbuttons im Vordergrund stehen.
- **Modulare Komponentenstruktur**: Aufteilung der Oberflächen in eigene Vue-SFCs (`TodayView`, `WeeklyPlanView`, `HistoryView`, `HistoryStatisticsSection`, `FamilyView`, `RecipesView`, `PantryView`, `BackupRestoreView`, `DisplaySettingsView`, `MoreHubView`, `RecipeDetailModal`, `RecipeFormModal`, `RecipeCard`, `AppHeader`, `BottomNavigation`).

### Security
- **Offline-Only-Durchsetzung**: `android.permission.INTERNET` bleibt per `tools:node="remove"` im `AndroidManifest.xml` entfernt; keine externen Schriftarten, APIs, Cloud-Dienste oder Telemetrie; `android:allowBackup="false"` bleibt aktiv.
- **Verschlüsselte Backups**: `.kochbuch`-Archive nutzen AES-256-GCM mit PBKDF2-SHA-256 (`600.000` Iterationen), Zufalls-Salt/IV sowie SHA-256-Daten- und Medien-Prüfsummen.
- **Geräteschutz ohne Keystore-Export**: Gerätespezifische Android-Keystore-Schlüssel des `MediaVault` werden niemals exportiert; beim Import/Wiederherstellen werden Medien auf dem Zielgerät neu in den jeweiligen lokalen Vault verschlüsselt.

---

## [1.0.0-beta.1]
- Erstes funktionales Test-Release des Familienkochbuchs (Grundfunktionen für Rezepte, Zutaten, Fotos, Familienmitglieder/Vorlieben, Wochenplan, Shuffle, Kochhistorie und lokale SQLite-Speicherung).

## [Planung 0.1] – 2026-11-08
- Erste strukturierte technische Projektdokumentation erstellt.
- Umfang aus den abgestimmten Anforderungen abgebildet.
- Architektur, Datenbankmodell, UI/UX, Sicherheit, Import/Export, Backup, Updates, Tests und KI-Arbeitsweise dokumentiert.
- Technische Entscheidungen, die noch einen Prototyp oder Gerätestest benötigen, als offen markiert.
