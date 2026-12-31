# 02 – Datenbankschema (Ist-Stand Version 20)

## 1. Grundregeln

- Relationale SQLite-Datenbank.
- Primärschlüssel als UUID-Text.
- `created_at` und `updated_at` als UTC-Zeitstempel (ISO-8601 oder einheitlich Unix-Millisekunden; vor Implementierung eine Form wählen und durchgehend nutzen).
- Fremdschlüssel aktivieren.
- Löschverhalten je Beziehung explizit definieren.
- Datenbankversion in `schema_migrations` verwalten.
- Fotos nicht als große BLOBs in Tabellen speichern; Datei im privaten Medienordner speichern, Metadaten in SQLite.

## 2. Tabellen

### `recipes`
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL
- `category` TEXT NOT NULL DEFAULT `''` (kommagetrennter Text-Cache für Suche, Altkompatibilität und Abwärtskompatibilität; primäre Referenz über `category_id` / `category_ids_json`)
- `category_id` TEXT NULL (primäre Rezeptkategorie-ID, seit v17)
- `category_ids_json` TEXT NOT NULL DEFAULT `'[]'` (geordnete Liste zugewiesener Kategorie-IDs aus `recipe_categories`, seit v17)
- `suitable_meal_type_ids_json` TEXT NOT NULL DEFAULT `'[]'` (zugeordnete Mahlzeitentypen, seit v15)
- `main_photo_id` TEXT NULL REFERENCES `media_assets(id)`
- `default_servings` REAL NOT NULL DEFAULT 5
- `is_favorite` INTEGER NOT NULL DEFAULT 0
- `created_at`, `updated_at` TEXT NOT NULL
- optional `deleted_at` nur falls Soft-Delete später begründet wird; nicht ohne Bedarf einführen

### `ingredient_catalog`
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL
- `normalized_name` TEXT NOT NULL
- optional `default_unit` TEXT
- `created_at`, `updated_at`

### `recipe_ingredients`
- `id` TEXT PRIMARY KEY
- `recipe_id` TEXT NOT NULL REFERENCES `recipes(id)` ON DELETE CASCADE
- `ingredient_id` TEXT NULL REFERENCES `ingredient_catalog(id)`
- `display_name` TEXT NOT NULL (bewahrt Originalschreibweise)
- `quantity` REAL NULL
- `unit` TEXT NULL
- `sort_order` INTEGER NOT NULL
- `pantry_item_id` TEXT NULL (optionale direkte Verknüpfung auf `pantry_items.id`, seit v18)
- `pantry_link_mode` TEXT NOT NULL DEFAULT `'auto'` (`'auto' | 'linked' | 'none'`, seit v18)
- optional `preparation_note` TEXT nur falls fachlich gewünscht; kein persönlicher Rezeptkommentar

### `recipe_steps`
- `id` TEXT PRIMARY KEY
- `recipe_id` TEXT NOT NULL REFERENCES `recipes(id)` ON DELETE CASCADE
- `step_text` TEXT NOT NULL
- `sort_order` INTEGER NOT NULL

### `family_members`
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL
- `created_at`, `updated_at`

### `member_recipe_preferences`
- `id` TEXT PRIMARY KEY
- `member_id` TEXT NOT NULL REFERENCES `family_members(id)` ON DELETE CASCADE
- `recipe_id` TEXT NOT NULL REFERENCES `recipes(id)` ON DELETE CASCADE
- `preference` TEXT NOT NULL CHECK IN (`likes`, `dislikes`)
- UNIQUE (`member_id`, `recipe_id`)

### `weekly_plans`
- `id` TEXT PRIMARY KEY
- `week_start_date` TEXT NOT NULL (Montag als ISO-Datum)
- `created_at`, `updated_at`
- UNIQUE (`week_start_date`)

### `planned_items`
- `id` TEXT PRIMARY KEY
- `plan_id` TEXT NOT NULL REFERENCES `weekly_plans(id)` ON DELETE CASCADE
- `plan_date` TEXT NOT NULL
- `slot` TEXT NOT NULL CHECK IN (`soup`, `main`, `side`)
- `recipe_id` TEXT NOT NULL REFERENCES `recipes(id)`
- `servings` REAL NOT NULL
- `status` TEXT NOT NULL CHECK IN (`planned`, `cooked`)
- `created_at`, `updated_at`
- maximal ein aktiver Eintrag je `plan_date` + `slot`, sofern die Produktentscheidung keine Mehrfachgerichte pro Slot vorsieht

### `cooking_events`
- `id` TEXT PRIMARY KEY
- `recipe_id` TEXT NOT NULL REFERENCES `recipes(id)`
- `planned_item_id` TEXT NULL REFERENCES `planned_items(id)` ON DELETE SET NULL
- `cooked_at` TEXT NOT NULL
- `servings` REAL NULL
- `cooked_by_member_id` TEXT NULL REFERENCES `family_members(id)` ON DELETE SET NULL
- `photo_id` TEXT NULL REFERENCES `media_assets(id)`
- `note` TEXT NOT NULL DEFAULT `''` (optionale Koch-Bemerkung zu diesem Kochvorgang, seit v19)
- `created_at`, `updated_at`

Regel: Eine Markierung „Gekocht“ erzeugt in einer Transaktion ein `cooking_events`-Element und setzt den Planeintrag auf `cooked`. Rückgängigmachen löscht/annulliert das verknüpfte Event nach Bestätigung und setzt den Planeintrag zurück auf `planned`. Historische Events, die manuell oder unabhängig angelegt wurden, werden dadurch nicht gelöscht.

### `storage_locations`
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL (z. B. Küche, Schrank 2, Fach 3)
- `parent_id` TEXT NULL REFERENCES `storage_locations(id)`
- `sort_order` INTEGER NOT NULL DEFAULT 0
- `photo_id` TEXT NULL REFERENCES `media_assets(id)`
- `created_at`, `updated_at`

Hierarchiebeispiel: Küche (parent NULL) → Schrank 2 (parent Küche) → Fach 3 (parent Schrank 2).

### `pantry_items`
- `id` TEXT PRIMARY KEY
- `name` TEXT NOT NULL
- `normalized_name` TEXT NOT NULL
- `quantity` REAL NULL
- `unit` TEXT NULL
- `storage_location_id` TEXT NULL REFERENCES `storage_locations(id)` ON DELETE SET NULL
- `product_photo_id` TEXT NULL REFERENCES `media_assets(id)`
- `best_before_date` TEXT NULL
- `brand` TEXT NOT NULL DEFAULT `''` (seit v16)
- `barcode` TEXT NOT NULL DEFAULT `''` (seit v16)
- `purchase_price` REAL NULL (seit v16)
- `last_purchased_at` TEXT NULL (seit v16)
- `applied_movement_ids_json` TEXT NOT NULL DEFAULT `'[]'` (seit v16, idempotente Sync-Bewegungsliste)
- `product_id` TEXT NULL (optionaler Verweis auf `product_catalog.id`, seit v20)
- `category` TEXT NOT NULL DEFAULT `''` (Produktkategorie, seit v20)
- `ingredients_text` TEXT NOT NULL DEFAULT `''` (Zutatenliste aus Katalog/OCR/OFF, seit v20)
- `allergens_json` TEXT NOT NULL DEFAULT `'[]'` (Allergene-/Spuren-Tags als JSON-Array, seit v20)
- `nutriments_json` TEXT NOT NULL DEFAULT `'{}'` (Nährwerte/Nutri-Score als JSON-Objekt, seit v20)
- `source_attribution` TEXT NOT NULL DEFAULT `''` (Quellen- und Lizenzvermerk, seit v20)
- `created_at`, `updated_at`

### `media_assets`
- `id` TEXT PRIMARY KEY
- `relative_path` TEXT NOT NULL UNIQUE (nur interner relativer Pfad, keine absolute Geräteadresse)
- `mime_type` TEXT NOT NULL
- `byte_size` INTEGER NOT NULL
- `sha256` TEXT NOT NULL
- `encryption_version` INTEGER NOT NULL
- `created_at` TEXT NOT NULL

### `app_settings`
- `key` TEXT PRIMARY KEY (`active_cooking_mode_session` für lokalen Kochmodus-Zustand seit Kochmodus-Ausbau, `pantry_cooking_deduction_settings` für Vorratsabbuchung seit v18 u. a.)
- `value_json` TEXT NOT NULL
- `updated_at` TEXT NOT NULL

### `schema_migrations`
- `version` INTEGER PRIMARY KEY
- `name` TEXT NOT NULL
- `applied_at` TEXT NOT NULL
- optional `checksum` TEXT NOT NULL

### `app_metadata`
- `key` TEXT PRIMARY KEY
- `value` TEXT NOT NULL

## 3. Indizes und Einschränkungen

- Index auf `recipes.normalized_name` und `recipes.category`.
- Index auf `recipe_ingredients.ingredient_id` und `recipe_ingredients.recipe_id`.
- Index auf `planned_items.plan_date`, `plan_id`, `status`.
- Index auf `cooking_events.recipe_id`, `cooked_at`.
- Index auf `pantry_items.normalized_name`, `storage_location_id`.
- Eindeutige Kombination von Familienmitglied und Rezeptvorliebe.
- Datenbank-Constraints zusätzlich in Anwendungslogik validieren.

## 4. Zutaten und Einheiten

- Originaltext der Zutat erhalten.
- Menge und Einheit separat speichern, wenn strukturierbar.
- Freitext-Zutaten ohne Menge erlauben (z. B. „Salz nach Geschmack“).
- Portionsskalierung multipliziert numerische Zutatenmengen proportional.
- Keine automatische Umrechnung zwischen inkompatiblen Einheiten.
- Rundungsregeln für Bruchteile erst in der Fachlogik festlegen und testen.

## 5. Datums- und Zeitregeln

- Plan-Datum als lokales Kalenderdatum `YYYY-MM-DD` behandeln.
- Kochzeitpunkt als eindeutigen Zeitstempel speichern.
- In der UI stets lokale Gerätezeit anzeigen.
- Tests für Zeitzonen- und Sommerzeitwechsel vorsehen.

## 6. Implementierte Sync- & Timer-Tabellen (Schema v12 & v13 in `database-service.ts`)

Seit Migration v12 und v13 umfasst die lokale Datenbank neben den Fach-Tabellen (inkl. `week_templates` und `week_template_items` seit v11) zusätzlich folgende Tabellen für die dezentrale Synchronisierung und gemeinsame Essens-Timer:

### `sync_groups`
- `id` TEXT PRIMARY KEY, `name` TEXT, `epoch` INTEGER DEFAULT 1, `created_by_device_id` TEXT, `created_at` TEXT, `updated_at` TEXT

### `sync_device_identity`
- `id` TEXT PRIMARY KEY (`CHECK (id = 'local')`), `device_id` TEXT UNIQUE, `device_name` TEXT, `is_primary` INTEGER, `spki_sha256` TEXT, `public_key_b64` TEXT, `cert_pem` TEXT, `group_id` TEXT NULL, `sync_enabled` INTEGER, `created_at` TEXT, `updated_at` TEXT

### `sync_devices` & `sync_group_memberships`
- `sync_devices`: `device_id` TEXT PRIMARY KEY, `group_id` TEXT, `device_name` TEXT, `role` (`'primary' | 'member'`), `permissions_json` TEXT, `spki_sha256` TEXT, `public_key_b64` TEXT, `cert_pem` TEXT, `status` (`'active' | 'revoked'`), `added_at_hlc`, `added_by_device_id`, `revoked_at_hlc`, `revoked_by_device_id`, `signature_b64`, `version`, `created_at`, `updated_at`
- `sync_group_memberships`: `id`, `group_id`, `device_id`, `role`, `permissions_json`, `status`, `epoch`, `updated_at_hlc`, `created_at`, `updated_at`, `UNIQUE(group_id, device_id)`

### `sync_entity_meta`, `sync_outbox`, `sync_tombstones`, `sync_applied_events`
- `sync_entity_meta`: `PRIMARY KEY (entity_type, entity_id)`, `created_at`, `updated_at`, `updated_by_device_id`, `hlc_ts`, `version`, `sync_status` (`'pending' | 'in_flight' | 'synced' | 'conflict'`), `deleted_at`
- `sync_outbox`: `seq` INTEGER PRIMARY KEY AUTOINCREMENT, `event_id` TEXT UNIQUE, `origin_device_id`, `origin_seq`, `hlc_ts`, `entity_type`, `entity_id`, `operation` (`'upsert' | 'delete'`), `version`, `payload_json`, `sync_status` (`'pending' | 'in_flight' | 'acked' | 'failed'`), `retry_count`, `last_attempt_at`, `created_at`, `UNIQUE(origin_device_id, origin_seq)`
- `sync_tombstones`: `PRIMARY KEY (entity_type, entity_id)`, `deleted_at`, `deleted_hlc`, `origin_device_id`, `version`
- `sync_applied_events`: `event_id` PRIMARY KEY, `origin_device_id`, `origin_seq`, `applied_at`, `UNIQUE(origin_device_id, origin_seq)`

### `sync_peer_watermarks`, `sync_state_kv`, `sync_conflicts`, `sync_media_transfers`
- `sync_peer_watermarks`: `PRIMARY KEY (peer_device_id, origin_device_id)`, `last_acked_seq`, `last_sync_at`, `last_status`, `last_error`
- `sync_state_kv`: `key` TEXT PRIMARY KEY (u. a. Keystore-gewrappte Gruppen-Epochenschlüssel und `last_sync_at`), `value`, `updated_at`
- `sync_conflicts`: `id` PRIMARY KEY, `entity_type`, `entity_id`, `summary`, `local_snapshot_json`, `remote_snapshot_json`, `winner` (`'local' | 'remote' | 'merged'`), `local_hlc`, `remote_hlc`, `local_device_id`, `remote_device_id`, `resolved`, `created_at`
- `sync_media_transfers`: `media_id` PRIMARY KEY, `peer_device_id`, `sha256`, `mime_type`, `total_bytes`, `received_bytes`, `chunk_size`, `chunks_received_json`, `temp_file_token`, `status` (`'pending' | 'in_progress' | 'completed' | 'failed'`), `updated_at`

### `shared_timers` (v12 + v13)
- `id` TEXT PRIMARY KEY, `title` TEXT, `recipe_id` TEXT NULL, `planned_item_id` TEXT NULL, `duration_ms` INTEGER, `remaining_ms` INTEGER, `state` (`'running' | 'paused' | 'completed' | 'cancelled'`), `started_at` TEXT, `target_finished_at` TEXT NULL, `paused_at` TEXT NULL, `completed_at` TEXT NULL, `completion_source` (`NULL | 'auto' | 'manual'`), `anchor_hlc` TEXT, `created_by_device_id` TEXT, `updated_by_device_id` TEXT, `version` INTEGER, `created_at` TEXT, `updated_at` TEXT

## 7. Implementierte Einkaufslisten-Tabellen (Schema v14 in `database-service.ts`)

### `shopping_items` (erweitert in v16)
- `id` TEXT PRIMARY KEY, `name` TEXT NOT NULL, `normalized_name` TEXT NOT NULL, `quantity` REAL NULL (`>= 0`), `unit` TEXT NOT NULL DEFAULT `''`, `category` TEXT NOT NULL DEFAULT `'Sonstiges'`, `note` TEXT NOT NULL DEFAULT `''`, `preferred_store` TEXT NOT NULL DEFAULT `''`, `recipe_id` TEXT NULL, `recipe_name` TEXT NOT NULL DEFAULT `''`, `status` TEXT NOT NULL DEFAULT `'open'` (`'open' | 'bought' | 'done' | 'archived'`), `checked_at` TEXT NULL, `archived_at` TEXT NULL
- Kauf- und Vorratsfelder seit v16: `bought_quantity` REAL NULL (`>= 0`), `bought_at` TEXT NULL, `bought_by_device_id` TEXT NOT NULL DEFAULT `''`, `purchase_id` TEXT NULL, `pantry_item_id` TEXT NULL, `brand` TEXT NOT NULL DEFAULT `''`, `barcode` TEXT NOT NULL DEFAULT `''`, `purchase_price` REAL NULL (`>= 0`), `best_before_date` TEXT NULL, `storage_location_id` TEXT NULL, `product_photo_id` TEXT NULL
- `created_by_device_id` TEXT NOT NULL DEFAULT `''`, `updated_by_device_id` TEXT NOT NULL DEFAULT `''`, `created_at` TEXT NOT NULL, `updated_at` TEXT NOT NULL
- Indizes: `idx_shopping_items_status_category (status, category, updated_at DESC)` und `idx_shopping_items_normalized_name (normalized_name, status)`

### `shopping_category_orders`
- `id` TEXT PRIMARY KEY (`CHECK (id = 'default')`), `order_json` TEXT NOT NULL, `updated_by_device_id` TEXT NOT NULL DEFAULT `''`, `created_at` TEXT NOT NULL, `updated_at` TEXT NOT NULL

## 8. Flexible Mahlzeiten (Schema v15 in `database-service.ts`)

### `meal_types`, `meal_slots`, `meal_day_skips`
- `meal_types`: `id` TEXT PRIMARY KEY, `name`, `sort_order`, `is_active`, `is_system`, `archived_at`, `created_at`, `updated_at`
- `meal_slots`: `id` TEXT PRIMARY KEY, `meal_type_id` REFERENCES `meal_types(id)` ON DELETE CASCADE, `name`, `slot_key`, `preferred_category_key` (`'soup' | 'main' | 'side' | 'any'`), `preferred_category_id` TEXT NULL (seit v17, optionaler Verweis auf `recipe_categories.id`), `sort_order`, `is_active`, `is_system`, `archived_at`, `created_at`, `updated_at`
- `meal_day_skips`: `id` TEXT PRIMARY KEY, `plan_date`, `meal_type_id` REFERENCES `meal_types(id)` ON DELETE CASCADE, `is_skipped`, `updated_by_device_id`, `created_at`, `updated_at`, `UNIQUE(plan_date, meal_type_id)`

## 9. Einkaufshistorie & Vorratsbewegungen (Schema v16 in `database-service.ts`)

### `shopping_purchases`
- `id` TEXT PRIMARY KEY, `shopping_item_id` TEXT NULL, `pantry_item_id` TEXT NULL, `item_name` TEXT NOT NULL, `bought_quantity` REAL NOT NULL (`> 0`), `unit` TEXT NOT NULL DEFAULT `''`, `purchased_at` TEXT NOT NULL, `device_id` TEXT NOT NULL DEFAULT `''`, `stock_movement_id` TEXT NOT NULL
- Status & Storno: `status` (`'active' | 'reverted'`), `reverted_at` TEXT NULL, `reverted_by_device_id` TEXT NOT NULL DEFAULT `''`, `correction_note` TEXT NOT NULL DEFAULT `''`
- Optionale Produktdetails: `best_before_date` TEXT NULL, `purchase_price` REAL NULL (`>= 0`), `brand` TEXT NOT NULL DEFAULT `''`, `barcode` TEXT NOT NULL DEFAULT `''`, `storage_location_id` TEXT NULL, `product_photo_id` TEXT NULL, `created_at`, `updated_at`
- Indizes: `idx_shopping_purchases_shopping_item (shopping_item_id, purchased_at DESC)`, `idx_shopping_purchases_pantry_item (pantry_item_id, purchased_at DESC)`

### `pantry_stock_movements`
- `id` TEXT PRIMARY KEY, `pantry_item_id` TEXT NOT NULL, `purchase_id` TEXT NULL, `cooking_consumption_id` TEXT NULL (seit v18), `movement_type` (`'purchase' | 'purchase_undo' | 'cooking' | 'cooking_undo' | 'manual_adjustment' | 'correction'`), `delta_quantity` REAL NOT NULL, `applied_delta` REAL NOT NULL, `unit` TEXT NOT NULL DEFAULT `''`, `occurred_at` TEXT NOT NULL, `device_id` TEXT NOT NULL DEFAULT `''`, `note` TEXT NOT NULL DEFAULT `''`, `created_at`, `updated_at`
- Indizes: `idx_pantry_stock_movements_pantry_item (pantry_item_id, occurred_at DESC)`, `idx_pantry_stock_movements_purchase_type (purchase_id, movement_type) WHERE purchase_id IS NOT NULL`, `idx_pantry_stock_movements_cooking_type (cooking_consumption_id, movement_type) WHERE cooking_consumption_id IS NOT NULL` (seit v18)

## 10. Individuelle Rezeptkategorien & Zusammenführungen (Schema v17 in `database-service.ts`)

### `recipe_categories`
- `id` TEXT PRIMARY KEY (feste System-UUIDs für `Hauptgericht`, `Suppe / Vorspeise`, `Beilage`, sonst UUIDv4 bzw. deterministische Legacy-UUID)
- `name` TEXT NOT NULL (`CHECK (length(trim(name)) > 0)`)
- `normalized_name` TEXT NOT NULL (Normalisierung ohne Akzente/Großschreibung zur Duplikaterkennung)
- `color` TEXT NOT NULL DEFAULT `'sage'` (CSS-Token-Schlüssel aus 10 vordefinierten Farben)
- `icon` TEXT NOT NULL DEFAULT `''` (Schlüssel aus lokalem SVG-Icon-Set)
- `sort_order` INTEGER NOT NULL DEFAULT 0
- `is_system` INTEGER NOT NULL DEFAULT 0 (`1` für geschützte Standardkategorien)
- `system_key` TEXT NULL (`'main' | 'soup' | 'side' | NULL`)
- `archived_at` TEXT NULL
- `created_at`, `updated_at` TEXT NOT NULL
- Indizes: `idx_recipe_categories_sort (sort_order, name)` und `idx_recipe_categories_normalized_name (normalized_name)`

### `recipe_category_merges`
- `source_category_id` TEXT PRIMARY KEY (zusammengeführte Quellkategorie-ID für Idempotenz bei Sync & Backup)
- `target_category_id` TEXT NOT NULL
- `source_name` TEXT NOT NULL DEFAULT `''`
- `merged_at` TEXT NOT NULL

## 11. Vorratsverbrauch beim Kochen (Schema v18 in `database-service.ts`)

### `cooking_pantry_consumptions`
- `id` TEXT PRIMARY KEY, `cooking_event_id` TEXT NOT NULL REFERENCES `cooking_events(id)` ON DELETE CASCADE, `recipe_id` TEXT NOT NULL, `recipe_name` TEXT NOT NULL DEFAULT `''`, `recipe_ingredient_id` TEXT NULL, `ingredient_name` TEXT NOT NULL
- Vorratsbezug & Mengen: `pantry_item_id` TEXT NULL, `pantry_item_name` TEXT NOT NULL DEFAULT `''`, `planned_servings` REAL NULL, `cooked_servings` REAL NOT NULL, `requested_quantity` REAL NULL, `requested_unit` TEXT NOT NULL DEFAULT `''`, `deducted_quantity` REAL NOT NULL DEFAULT 0, `deducted_unit` TEXT NOT NULL DEFAULT `''`, `shortfall_quantity` REAL NOT NULL DEFAULT 0
- Bewegungs- & Undo-Nachverfolgung: `stock_movement_id` TEXT NULL, `undo_movement_id` TEXT NULL, `status` (`'applied' | 'reverted' | 'skipped'`), `reason` TEXT NOT NULL DEFAULT `''`, `device_id` TEXT NOT NULL DEFAULT `''`, `reverted_at` TEXT NULL, `reverted_by_device_id` TEXT NOT NULL DEFAULT `''`, `created_at`, `updated_at`
- Indizes: `idx_cooking_pantry_consumptions_event (cooking_event_id, created_at ASC)`, `idx_cooking_pantry_consumptions_pantry (pantry_item_id, created_at DESC)`
- In `pantry_items` entfällt die harte SQL-`>= 0`-Sperre auf `quantity`, damit optionaler negativer Bestand je nach `app_settings` (`pantry_cooking_deduction_settings`) gesteuert werden kann.

## 12. Kochmodus & Koch-Bemerkungen (Schema v19 in `database-service.ts`)

- `cooking_events.note`: Neue Spalte (`TEXT NOT NULL DEFAULT ''`) für optionale kurze Bemerkungen zu einem abgeschlossenen Kochvorgang (erfassbar im Kochmodus-Abschluss sowie in der Kochhistorie). Die Spalte wird über `SyncTrackingService` und `SyncConflictResolver` im lokalen WLAN synchronisiert und in `.kochbuch`-Backups (`BackupService`) mitgesichert.
- `app_settings['active_cooking_mode_session']`: Lokale, rein gerätebezogene JSON-Speicherung des aktiven oder pausierten Kochmodus-Zustands (`recipeId`, `currentStepIndex`, `completedStepIndices`, `servings`, `state`, `linkedTimerIds`, optional `plannedItemId`, `mealSlotLabel`). Bleibt bewusst lokal pro Smartphone, damit ein laufender Kochvorgang auch nach App-Neustarts fortgesetzt werden kann.

## 13. Produktkatalog & Produkterkennung (Schema v20 in `database-service.ts`)

### `product_catalog`
- `id` TEXT PRIMARY KEY, `barcode` TEXT NOT NULL DEFAULT `''`, `name` TEXT NOT NULL (`CHECK (length(trim(name)) > 0)`), `normalized_name` TEXT NOT NULL
- Produktmetadaten: `brand` TEXT NOT NULL DEFAULT `''`, `category` TEXT NOT NULL DEFAULT `''`, `default_quantity` REAL NULL (`> 0`), `default_unit` TEXT NOT NULL DEFAULT `''`, `package_label` TEXT NOT NULL DEFAULT `''`, `ingredients_text` TEXT NOT NULL DEFAULT `''`, `allergens_json` TEXT NOT NULL DEFAULT `'[]'`, `nutriments_json` TEXT NOT NULL DEFAULT `'{}'`
- Medien, Herkunft & Nutzung: `product_photo_id` TEXT NULL REFERENCES `media_assets(id)` ON DELETE SET NULL, `source` (`'manual' | 'openfoodfacts' | 'ocr' | 'pantry'`), `source_attribution` TEXT NOT NULL DEFAULT `''`, `source_license` TEXT NOT NULL DEFAULT `''`, `external_product_url` TEXT NOT NULL DEFAULT `''`, `default_storage_location_id` TEXT NULL REFERENCES `storage_locations(id)` ON DELETE SET NULL, `cached_at` TEXT NULL, `last_used_at` TEXT NOT NULL, `use_count` INTEGER NOT NULL DEFAULT 1, `created_at`, `updated_at`
- Indizes: `idx_product_catalog_barcode (barcode)`, `idx_product_catalog_normalized_name (normalized_name)`, `idx_product_catalog_last_used (last_used_at DESC, use_count DESC)`
- Ergänzungen an `pantry_items` (seit v20, nicht-destruktiv über `ALTER TABLE`): `product_id`, `category`, `ingredients_text`, `allergens_json`, `nutriments_json`, `source_attribution` sowie Indizes `idx_pantry_items_barcode` und `idx_pantry_items_product_id`.

Schemaänderungen erfolgen ausschließlich über fortlaufende versionierte Migrationen (`schema_migrations`, aktuell Version `20`).

## 14. Intelligente Vorratsprüfung (keine neue Migration erforderlich)

Die intelligente Vorratsprüfung nutzt ausschließlich vorhandene Schema-v20-Tabellen und -Spalten:
- `recipe_ingredients.pantry_item_id` & `recipe_ingredients.pantry_link_mode` (`'auto' | 'linked' | 'none'`): Speichert dauerhafte manuelle Zuordnungen und Ausschlüsse („Zutat nicht verwalten“); bereits über `SyncTrackingService` im lokalen WLAN synchronisiert und in verschlüsselten `.kochbuch`-Backups enthalten.
- `pantry_items`, `storage_locations`, `shopping_items`, `weekly_plans`, `planned_items`, `meal_types`, `meal_slots`, `meal_day_skips`: Unveränderte maßgebliche Datenquellen. Die Prüfergebnisse werden je Gerät lokal im Arbeitsspeicher berechnet und nicht zyklisch synchronisiert.
- Gerätebezogene Benachrichtigungseinstellungen und Deduplizierungssignaturen liegen rein lokal in `localStorage` (`familienkochbuch.pantry-alerts.v1`, `familienkochbuch.pantry-alerts.dedup.v1`).



