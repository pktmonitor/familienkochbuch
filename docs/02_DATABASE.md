# 02 – Datenbankentwurf (Vorschlag)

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
- `category` TEXT NOT NULL CHECK IN (`soup`, `main`, `side`, `other`)
- `main_photo_id` TEXT NULL REFERENCES `media_assets(id)`
- `default_servings` REAL NOT NULL DEFAULT 4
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
- `key` TEXT PRIMARY KEY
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

## 6. Mögliche spätere Erweiterungen

Schemaänderungen nur durch Migrationen. Neue Felder/Tabellen können später ergänzt werden, ohne vorhandene Datensätze zu löschen. Keine hypothetischen Felder nur für denkbare Zukunftsfeatures hinzufügen; Erweiterbarkeit über stabile IDs und Migrationen reicht.
