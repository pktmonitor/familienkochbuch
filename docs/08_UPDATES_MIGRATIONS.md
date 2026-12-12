# 08 – App-Updates, Datenbankmigrationen und Schlüsselkontinuität

## 1. Android-App-Update

Für normale Updates müssen folgende Bedingungen dauerhaft erhalten bleiben:
- gleiche Android Application ID / Package ID
- gleicher Signaturschlüssel bzw. kompatible Signatur
- höhere `versionCode`
- keine Deinstallation der bisherigen App
- Datenbank- und Medienpfade stabil halten

Der Signaturschlüssel ist kritisch. Er muss offline und verschlüsselt gesichert werden; nicht in Git oder in Cloud-CI-Geheimnissen ohne bewusstes Sicherheitskonzept ablegen.

## 2. Datenbankmigrationen

- Jede Schemaänderung bekommt eine neue fortlaufende Migration (`CURRENT_SCHEMA_VERSION = 14` in `app/src/services/database-service.ts`).
- Bestehende Migrationen v1–v11 (Kernschema, Familie/Vorlieben, Wochenplan/Vorlagen, Historie, Vorrat, Reminder), v12 (Sync-Grundlage: `sync_groups`, `sync_devices`, `sync_local_identity`, `sync_epoch_keys`, `sync_oplog`, `sync_peer_watermarks`, `sync_tombstones`, `sync_conflicts`, `sync_media_transfers`, `shared_timers`), v13 (Erweiterungen an `shared_timers` für Restzeit/Status/Gerätezuordnung) sowie v14 (`shopping_items` und `shopping_category_orders`) laufen idempotent und transaktional über `DatabaseService`.
- Vor destruktiven Änderungen interne Sicherung plus Empfehlung für externes Backup.
- Migration möglichst transaktional durchführen.
- Bei Fehlern Rollback und verständliche Fehlermeldung.
- Migration nie durch Löschen/Neuerstellung der Datenbank umgehen.
- Nach Migration Integritätsprüfung und Smoke-Test.
- Upgrade-Tests von vorherigen Schema-Versionen laufen automatisiert in `database-service.spec.ts` und `sync-phase4.spec.ts` (realer APK-Update-Test auf Android noch erforderlich).

## 3. Medienmigrationen

- Medienpfade sind relative IDs (`mediaId` UUIDv4), keine absoluten Dateisystempfade.
- Bei Verschlüsselungsänderungen Medien schrittweise migrieren.
- Alte Datei erst löschen, wenn neue Datei geprüft und Datenbankreferenz aktualisiert ist.
- Stromausfall/App-Abbruch während Migration berücksichtigen (`sync_media_transfers` protokolliert unterbrochene Chunks zur Wiederaufnahme).

## 4. Schlüsselverwaltung

- SQLCipher-Datenbankschlüssel wird auf Neugeräten automatisch als 256-Bit-Zufallsschlüssel über `@capacitor-community/sqlite` (`setEncryptionSecret`) erzeugt (`database-service.ts`), wenn noch kein Schlüssel gespeichert ist.
- Gerätespezifische Medienverschlüsselung (`de.familienkochbuch.app.media.aesgcm.v1`), Sync-Geräteidentität (`de.familienkochbuch.app.sync.identity.v1`) und Epochen-Schlüsselschutz (`de.familienkochbuch.app.sync.wrap.v1`) liegen nicht-exportierbar im `AndroidKeyStore`.
- Keystore-Schlüssel nicht exportieren.
- Bei Neuinstallation oder Gerätewechsel ist der alte Keystore-Schlüssel nicht automatisch verfügbar; das Gerät wird per QR neu in die Familiengruppe gekoppelt oder per `.kochbuch`-Backup wiederhergestellt.
- Schlüsselrotation bei Gerätewiderruf erhöht automatisch `epoch` und verteilt einen neuen 256-Bit-`GroupEpochKey` an verbleibende aktive Geräte.

## 5. Update-Testfälle

- Update von leerer Datenbank.
- Update mit vielen Rezepten und Fotos.
- Update mit Wochenplan und Historie.
- Update während/kurz nach Dateneingabe.
- Migration schlägt absichtlich fehl: vorhandene Daten bleiben nutzbar.
- Signatur/Package ID bleibt gleich.
- APK lässt sich als Update über bestehende Installation installieren.
- Nur ausdrücklich freigegebene lokale WLAN-Berechtigungen im finalen Manifest; keine Cloud-, Tracking- oder Mobilfunkverbindungen.
