import { Capacitor } from '@capacitor/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
  type ISQLiteDBConnection,
} from '@capacitor-community/sqlite';
import { WebSQLiteConnection } from './web-sqlite-connection';
import {
  DEFAULT_SEEDED_MEAL_SLOTS,
  DEFAULT_SEEDED_MEAL_TYPES,
  MEAL_SLOT_IDS,
  MEAL_TYPE_IDS,
} from './meal-config-types';
import {
  DEFAULT_SEEDED_RECIPE_CATEGORIES,
  RECIPE_CATEGORY_COLORS,
  deriveLegacyCategoryUuid,
} from './recipe-category-types';
import {
  getRecipeCategoryGroupKey,
  getStandardCategoryIdForText,
  normalizeCategoryNameForMatch,
  parseCategoryIdsJson,
} from './recipe-categories';

const DATABASE_NAME = 'familienkochbuch';
const DATABASE_VERSION = 20;

const MEDIA_ASSETS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY NOT NULL,
    relative_path TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    plain_sha256 TEXT,
    encryption_version INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
`;

const FAMILY_MEMBERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS family_members (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const MEMBER_RECIPE_PREFERENCES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS member_recipe_preferences (
    id TEXT PRIMARY KEY NOT NULL,
    member_id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    preference TEXT NOT NULL CHECK (preference IN ('likes', 'dislikes')),
    FOREIGN KEY (member_id) REFERENCES family_members(id) ON DELETE CASCADE,
    FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
    UNIQUE (member_id, recipe_id)
  );
`;

const MEMBER_RECIPE_PREFERENCES_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_member_recipe_preferences_recipe_id
  ON member_recipe_preferences(recipe_id);
`;


const WEEKLY_PLANS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS weekly_plans (
    id TEXT PRIMARY KEY NOT NULL,
    week_start_date TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const WEEKLY_PLAN_DAYS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS weekly_plan_days (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL,
    plan_date TEXT NOT NULL,
    FOREIGN KEY (plan_id)
      REFERENCES weekly_plans(id) ON DELETE CASCADE,
    UNIQUE (plan_id, plan_date)
  );
`;

const WEEKLY_PLAN_ATTENDEES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS weekly_plan_attendees (
    id TEXT PRIMARY KEY NOT NULL,
    plan_day_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    FOREIGN KEY (plan_day_id)
      REFERENCES weekly_plan_days(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id)
      REFERENCES family_members(id) ON DELETE CASCADE,
    UNIQUE (plan_day_id, member_id)
  );
`;

const MEAL_TYPES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS meal_types (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_system INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const MEAL_SLOTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS meal_slots (
    id TEXT PRIMARY KEY NOT NULL,
    meal_type_id TEXT NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    slot_key TEXT NOT NULL DEFAULT 'custom',
    preferred_category_key TEXT NOT NULL DEFAULT 'any'
      CHECK (preferred_category_key IN ('soup', 'main', 'side', 'any')),
    preferred_category_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_system INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (meal_type_id)
      REFERENCES meal_types(id) ON DELETE CASCADE
  );
`;

const MEAL_SLOTS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_meal_slots_meal_type
  ON meal_slots(meal_type_id, sort_order, name);
`;

const RECIPE_CATEGORIES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS recipe_categories (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'sage',
    icon TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_system INTEGER NOT NULL DEFAULT 0,
    system_key TEXT CHECK (system_key IS NULL OR system_key IN ('main', 'soup', 'side')),
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const RECIPE_CATEGORIES_SORT_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_recipe_categories_sort
  ON recipe_categories(sort_order, name);
`;

const RECIPE_CATEGORIES_NAME_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_recipe_categories_normalized_name
  ON recipe_categories(normalized_name);
`;

const RECIPE_CATEGORY_MERGES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS recipe_category_merges (
    source_category_id TEXT PRIMARY KEY NOT NULL,
    target_category_id TEXT NOT NULL,
    source_name TEXT NOT NULL DEFAULT '',
    merged_at TEXT NOT NULL
  );
`;

const MEAL_DAY_SKIPS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS meal_day_skips (
    id TEXT PRIMARY KEY NOT NULL,
    plan_date TEXT NOT NULL,
    meal_type_id TEXT NOT NULL,
    is_skipped INTEGER NOT NULL DEFAULT 1,
    updated_by_device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (meal_type_id)
      REFERENCES meal_types(id) ON DELETE CASCADE,
    UNIQUE (plan_date, meal_type_id)
  );
`;

const MEAL_DAY_SKIPS_DATE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_meal_day_skips_date
  ON meal_day_skips(plan_date, meal_type_id);
`;

const PLANNED_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS planned_items (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL,
    plan_date TEXT NOT NULL,
    meal_type_id TEXT NOT NULL DEFAULT '${MEAL_TYPE_IDS.dinner}',
    meal_slot_id TEXT NOT NULL DEFAULT '${MEAL_SLOT_IDS.dinner_main}',
    slot TEXT NOT NULL DEFAULT 'main',
    recipe_id TEXT NOT NULL,
    servings REAL NOT NULL CHECK (servings > 0),
    status TEXT NOT NULL DEFAULT 'planned'
      CHECK (status IN ('planned', 'cooked')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (plan_id)
      REFERENCES weekly_plans(id) ON DELETE CASCADE,
    FOREIGN KEY (recipe_id)
      REFERENCES recipes(id)
  );
`;

const PLANNED_ITEMS_DATE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_planned_items_plan_date
  ON planned_items(plan_date, plan_id, status);
`;

const PLANNED_ITEMS_MEAL_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_planned_items_meal_type
  ON planned_items(plan_date, meal_type_id, meal_slot_id);
`;

const PLANNED_ITEMS_ACTIVE_SLOT_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_planned_items_active_slot
  ON planned_items(plan_date, meal_slot_id)
  WHERE status = 'planned';
`;

const PLANNED_ITEM_ATTENDEES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS planned_item_attendees (
    id TEXT PRIMARY KEY NOT NULL,
    planned_item_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    FOREIGN KEY (planned_item_id)
      REFERENCES planned_items(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id)
      REFERENCES family_members(id) ON DELETE CASCADE,
    UNIQUE (planned_item_id, member_id)
  );
`;

const PLANNED_ITEM_ATTENDEES_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_planned_item_attendees_item
  ON planned_item_attendees(planned_item_id);
`;

const COOKING_EVENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS cooking_events (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT NOT NULL,
    planned_item_id TEXT,
    meal_type_id TEXT,
    meal_slot_id TEXT,
    meal_type_name TEXT NOT NULL DEFAULT '',
    meal_slot_name TEXT NOT NULL DEFAULT '',
    cooked_at TEXT NOT NULL,
    servings REAL CHECK (servings IS NULL OR servings > 0),
    cooked_by_member_id TEXT,
    photo_id TEXT,
    completion_type TEXT NOT NULL DEFAULT 'cooked'
      CHECK (completion_type IN ('cooked', 'auto_archived')),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (recipe_id) REFERENCES recipes(id),
    FOREIGN KEY (planned_item_id)
      REFERENCES planned_items(id) ON DELETE SET NULL,
    FOREIGN KEY (cooked_by_member_id)
      REFERENCES family_members(id) ON DELETE SET NULL,
    FOREIGN KEY (photo_id)
      REFERENCES media_assets(id) ON DELETE SET NULL
  );
`;

const COOKING_EVENTS_RECIPE_DATE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_cooking_events_recipe_cooked_at
  ON cooking_events(recipe_id, cooked_at DESC);
`;

const COOKING_EVENTS_DATE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_cooking_events_cooked_at
  ON cooking_events(cooked_at DESC, created_at DESC);
`;

const COOKING_EVENTS_PLANNED_ITEM_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_cooking_events_planned_item
  ON cooking_events(planned_item_id)
  WHERE planned_item_id IS NOT NULL;
`;

const WEEKLY_SHUFFLE_CONFIRMATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS weekly_shuffle_confirmations (
    plan_day_id TEXT PRIMARY KEY NOT NULL,
    proposal_key TEXT NOT NULL
      CHECK (proposal_key IN ('A', 'B', 'C')),
    confirmed_at TEXT NOT NULL,
    FOREIGN KEY (plan_day_id)
      REFERENCES weekly_plan_days(id) ON DELETE CASCADE
  );
`;

const STORAGE_LOCATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS storage_locations (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    parent_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    photo_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (parent_id)
      REFERENCES storage_locations(id) ON DELETE RESTRICT,
    FOREIGN KEY (photo_id)
      REFERENCES media_assets(id) ON DELETE SET NULL
  );
`;

const STORAGE_LOCATIONS_PARENT_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_storage_locations_parent
  ON storage_locations(parent_id, sort_order, name);
`;

const RECIPE_NEXT_TIME_NOTES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS recipe_next_time_notes (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT NOT NULL,
    cooking_event_id TEXT,
    scope TEXT NOT NULL CHECK (scope IN ('personal', 'family')),
    member_id TEXT,
    note_text TEXT NOT NULL CHECK (length(trim(note_text)) > 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    acknowledged_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (recipe_id)
      REFERENCES recipes(id) ON DELETE CASCADE,
    FOREIGN KEY (cooking_event_id)
      REFERENCES cooking_events(id) ON DELETE SET NULL,
    FOREIGN KEY (member_id)
      REFERENCES family_members(id) ON DELETE SET NULL
  );
`;

const RECIPE_NEXT_TIME_NOTES_RECIPE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_recipe_next_time_notes_recipe
  ON recipe_next_time_notes(recipe_id, status, updated_at);
`;

const RECIPE_NEXT_TIME_NOTES_EVENT_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_recipe_next_time_notes_event
  ON recipe_next_time_notes(cooking_event_id);
`;

const PANTRY_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pantry_items (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL,
    quantity REAL,
    unit TEXT NOT NULL DEFAULT '',
    storage_location_id TEXT,
    product_photo_id TEXT,
    best_before_date TEXT,
    expiry_type TEXT NOT NULL DEFAULT 'mhd' CHECK (expiry_type IN ('mhd', 'use_by')),
    brand TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '',
    purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
    last_purchased_at TEXT,
    applied_movement_ids_json TEXT NOT NULL DEFAULT '[]',
    product_id TEXT,
    category TEXT NOT NULL DEFAULT '',
    ingredients_text TEXT NOT NULL DEFAULT '',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    nutriments_json TEXT NOT NULL DEFAULT '{}',
    source_attribution TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (storage_location_id)
      REFERENCES storage_locations(id) ON DELETE SET NULL,
    FOREIGN KEY (product_photo_id)
      REFERENCES media_assets(id) ON DELETE SET NULL
  );
`;

const PANTRY_ITEMS_NAME_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_pantry_items_normalized_name
  ON pantry_items(normalized_name);
`;

const PANTRY_ITEMS_LOCATION_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_pantry_items_location
  ON pantry_items(storage_location_id);
`;

const PANTRY_ITEMS_BARCODE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_pantry_items_barcode
  ON pantry_items(barcode);
`;

const PANTRY_ITEMS_PRODUCT_ID_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_pantry_items_product_id
  ON pantry_items(product_id);
`;

const PRODUCT_CATALOG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS product_catalog (
    id TEXT PRIMARY KEY NOT NULL,
    barcode TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    default_quantity REAL CHECK (default_quantity IS NULL OR default_quantity > 0),
    default_unit TEXT NOT NULL DEFAULT '',
    package_label TEXT NOT NULL DEFAULT '',
    ingredients_text TEXT NOT NULL DEFAULT '',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    nutriments_json TEXT NOT NULL DEFAULT '{}',
    product_photo_id TEXT,
    source TEXT NOT NULL DEFAULT 'manual'
      CHECK (source IN ('manual', 'openfoodfacts', 'ocr', 'pantry')),
    source_attribution TEXT NOT NULL DEFAULT '',
    source_license TEXT NOT NULL DEFAULT '',
    external_product_url TEXT NOT NULL DEFAULT '',
    default_storage_location_id TEXT,
    cached_at TEXT,
    last_used_at TEXT NOT NULL,
    use_count INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (product_photo_id)
      REFERENCES media_assets(id) ON DELETE SET NULL,
    FOREIGN KEY (default_storage_location_id)
      REFERENCES storage_locations(id) ON DELETE SET NULL
  );
`;

const PRODUCT_CATALOG_BARCODE_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_product_catalog_barcode
  ON product_catalog(barcode);
`;

const PRODUCT_CATALOG_NAME_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_product_catalog_normalized_name
  ON product_catalog(normalized_name);
`;

const PRODUCT_CATALOG_LAST_USED_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_product_catalog_last_used
  ON product_catalog(last_used_at DESC, use_count DESC);
`;

const APP_SETTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const WEEK_TEMPLATES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS week_templates (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const WEEK_TEMPLATE_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS week_template_items (
    id TEXT PRIMARY KEY NOT NULL,
    template_id TEXT NOT NULL,
    day_offset INTEGER NOT NULL CHECK (day_offset >= 0 AND day_offset <= 6),
    meal_type_id TEXT NOT NULL DEFAULT '${MEAL_TYPE_IDS.dinner}',
    meal_slot_id TEXT NOT NULL DEFAULT '${MEAL_SLOT_IDS.dinner_main}',
    slot TEXT NOT NULL DEFAULT 'main',
    recipe_id TEXT NOT NULL,
    servings REAL NOT NULL CHECK (servings > 0),
    FOREIGN KEY (template_id)
      REFERENCES week_templates(id) ON DELETE CASCADE,
    FOREIGN KEY (recipe_id)
      REFERENCES recipes(id) ON DELETE CASCADE,
    UNIQUE (template_id, day_offset, meal_slot_id)
  );
`;

const WEEK_TEMPLATE_ITEMS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_week_template_items_template
  ON week_template_items(template_id, day_offset);
`;

const PLANNED_ITEM_ATTENDEES_BACKFILL = `
  INSERT OR IGNORE INTO planned_item_attendees
    (id, planned_item_id, member_id)
  SELECT lower(hex(randomblob(16))), item.id, attendee.member_id
  FROM planned_items item
  INNER JOIN weekly_plan_days day
    ON day.plan_id = item.plan_id
   AND day.plan_date = item.plan_date
  INNER JOIN weekly_plan_attendees attendee
    ON attendee.plan_day_id = day.id;
`;

const SYNC_GROUPS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_groups (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    epoch INTEGER NOT NULL DEFAULT 1,
    created_by_device_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SYNC_DEVICE_IDENTITY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_device_identity (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'local'),
    device_id TEXT NOT NULL UNIQUE,
    device_name TEXT NOT NULL CHECK (length(trim(device_name)) > 0),
    is_primary INTEGER NOT NULL DEFAULT 0,
    spki_sha256 TEXT NOT NULL DEFAULT '',
    public_key_b64 TEXT NOT NULL DEFAULT '',
    cert_pem TEXT NOT NULL DEFAULT '',
    group_id TEXT,
    sync_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SYNC_DEVICES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_devices (
    device_id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    device_name TEXT NOT NULL CHECK (length(trim(device_name)) > 0),
    role TEXT NOT NULL CHECK (role IN ('primary', 'member')),
    permissions_json TEXT NOT NULL,
    spki_sha256 TEXT NOT NULL,
    public_key_b64 TEXT NOT NULL,
    cert_pem TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
    added_at_hlc TEXT NOT NULL,
    added_by_device_id TEXT NOT NULL,
    revoked_at_hlc TEXT,
    revoked_by_device_id TEXT,
    signature_b64 TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SYNC_GROUP_MEMBERSHIPS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_group_memberships (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('primary', 'member')),
    permissions_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
    epoch INTEGER NOT NULL DEFAULT 1,
    updated_at_hlc TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (group_id, device_id)
  );
`;

const SYNC_PEER_WATERMARKS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_peer_watermarks (
    peer_device_id TEXT NOT NULL,
    origin_device_id TEXT NOT NULL,
    last_acked_seq INTEGER NOT NULL DEFAULT 0,
    last_sync_at TEXT,
    last_status TEXT,
    last_error TEXT,
    PRIMARY KEY (peer_device_id, origin_device_id)
  );
`;

const SYNC_STATE_KV_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_state_kv (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SYNC_ENTITY_META_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_entity_meta (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by_device_id TEXT NOT NULL,
    hlc_ts TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    sync_status TEXT NOT NULL DEFAULT 'pending'
      CHECK (sync_status IN ('pending', 'in_flight', 'synced', 'conflict')),
    deleted_at TEXT,
    PRIMARY KEY (entity_type, entity_id)
  );
`;

const SYNC_ENTITY_META_STATUS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_sync_entity_meta_status
  ON sync_entity_meta(sync_status, entity_type);
`;

const SYNC_OUTBOX_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL UNIQUE,
    origin_device_id TEXT NOT NULL,
    origin_seq INTEGER NOT NULL,
    hlc_ts TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
    version INTEGER NOT NULL DEFAULT 1,
    payload_json TEXT NOT NULL,
    sync_status TEXT NOT NULL DEFAULT 'pending'
      CHECK (sync_status IN ('pending', 'in_flight', 'acked', 'failed')),
    retry_count INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (origin_device_id, origin_seq)
  );
`;

const SYNC_OUTBOX_STATUS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_sync_outbox_status_seq
  ON sync_outbox(sync_status, origin_device_id, origin_seq);
`;

const SYNC_TOMBSTONES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_tombstones (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    deleted_hlc TEXT NOT NULL,
    origin_device_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (entity_type, entity_id)
  );
`;

const SYNC_APPLIED_EVENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_applied_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    origin_device_id TEXT NOT NULL,
    origin_seq INTEGER NOT NULL,
    applied_at TEXT NOT NULL,
    UNIQUE (origin_device_id, origin_seq)
  );
`;

const SYNC_CONFLICTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    local_snapshot_json TEXT NOT NULL,
    remote_snapshot_json TEXT NOT NULL,
    winner TEXT NOT NULL CHECK (winner IN ('local', 'remote', 'merged')),
    local_hlc TEXT NOT NULL,
    remote_hlc TEXT NOT NULL,
    local_device_id TEXT NOT NULL,
    remote_device_id TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
`;

const SHARED_TIMERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS shared_timers (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    recipe_id TEXT,
    planned_item_id TEXT,
    duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
    remaining_ms INTEGER NOT NULL CHECK (remaining_ms >= 0),
    state TEXT NOT NULL CHECK (state IN ('running', 'paused', 'completed', 'cancelled')),
    started_at TEXT NOT NULL DEFAULT '',
    target_finished_at TEXT,
    paused_at TEXT,
    completed_at TEXT,
    completion_source TEXT CHECK (completion_source IS NULL OR completion_source IN ('auto', 'manual')),
    anchor_hlc TEXT NOT NULL,
    created_by_device_id TEXT NOT NULL DEFAULT '',
    updated_by_device_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SYNC_MEDIA_TRANSFERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_media_transfers (
    media_id TEXT PRIMARY KEY NOT NULL,
    peer_device_id TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    total_bytes INTEGER NOT NULL,
    received_bytes INTEGER NOT NULL DEFAULT 0,
    chunk_size INTEGER NOT NULL,
    chunks_received_json TEXT NOT NULL DEFAULT '[]',
    temp_file_token TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed', 'failed')),
    updated_at TEXT NOT NULL
  );
`;

const SHOPPING_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS shopping_items (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL,
    quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
    unit TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Sonstiges',
    note TEXT NOT NULL DEFAULT '',
    preferred_store TEXT NOT NULL DEFAULT '',
    recipe_id TEXT,
    recipe_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open'
      CHECK (status IN ('open', 'bought', 'done', 'archived')),
    checked_at TEXT,
    archived_at TEXT,
    bought_quantity REAL CHECK (bought_quantity IS NULL OR bought_quantity >= 0),
    bought_at TEXT,
    bought_by_device_id TEXT NOT NULL DEFAULT '',
    purchase_id TEXT,
    pantry_item_id TEXT,
    brand TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '',
    purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
    best_before_date TEXT,
    storage_location_id TEXT,
    product_photo_id TEXT,
    created_by_device_id TEXT NOT NULL DEFAULT '',
    updated_by_device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SHOPPING_ITEMS_STATUS_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_shopping_items_status_category
  ON shopping_items(status, category, updated_at DESC);
`;

const SHOPPING_ITEMS_NAME_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_shopping_items_normalized_name
  ON shopping_items(normalized_name, status);
`;

const SHOPPING_CATEGORY_ORDERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS shopping_category_orders (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'default'),
    order_json TEXT NOT NULL,
    updated_by_device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SHOPPING_PURCHASES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS shopping_purchases (
    id TEXT PRIMARY KEY NOT NULL,
    shopping_item_id TEXT,
    pantry_item_id TEXT,
    item_name TEXT NOT NULL CHECK (length(trim(item_name)) > 0),
    bought_quantity REAL NOT NULL CHECK (bought_quantity > 0),
    unit TEXT NOT NULL DEFAULT '',
    purchased_at TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    stock_movement_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active', 'reverted')),
    reverted_at TEXT,
    reverted_by_device_id TEXT NOT NULL DEFAULT '',
    correction_note TEXT NOT NULL DEFAULT '',
    best_before_date TEXT,
    purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
    brand TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '',
    storage_location_id TEXT,
    product_photo_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SHOPPING_PURCHASES_SHOPPING_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_shopping_purchases_shopping_item
  ON shopping_purchases(shopping_item_id, purchased_at DESC);
`;

const SHOPPING_PURCHASES_PANTRY_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_shopping_purchases_pantry_item
  ON shopping_purchases(pantry_item_id, purchased_at DESC);
`;

const PANTRY_STOCK_MOVEMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pantry_stock_movements (
    id TEXT PRIMARY KEY NOT NULL,
    pantry_item_id TEXT NOT NULL,
    purchase_id TEXT,
    cooking_consumption_id TEXT,
    movement_type TEXT NOT NULL
      CHECK (movement_type IN ('purchase', 'purchase_undo', 'cooking', 'cooking_undo', 'manual_adjustment', 'correction')),
    delta_quantity REAL NOT NULL,
    applied_delta REAL NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    occurred_at TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const PANTRY_STOCK_MOVEMENTS_PANTRY_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_pantry_stock_movements_pantry_item
  ON pantry_stock_movements(pantry_item_id, occurred_at DESC);
`;

const PANTRY_STOCK_MOVEMENTS_PURCHASE_UNIQUE_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_pantry_stock_movements_purchase_type
  ON pantry_stock_movements(purchase_id, movement_type)
  WHERE purchase_id IS NOT NULL;
`;

const PANTRY_STOCK_MOVEMENTS_COOKING_UNIQUE_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_pantry_stock_movements_cooking_type
  ON pantry_stock_movements(cooking_consumption_id, movement_type)
  WHERE cooking_consumption_id IS NOT NULL;
`;

const COOKING_PANTRY_CONSUMPTIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS cooking_pantry_consumptions (
    id TEXT PRIMARY KEY NOT NULL,
    cooking_event_id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    recipe_name TEXT NOT NULL DEFAULT '',
    recipe_ingredient_id TEXT,
    ingredient_name TEXT NOT NULL DEFAULT '',
    pantry_item_id TEXT,
    pantry_item_name TEXT NOT NULL DEFAULT '',
    planned_servings REAL,
    cooked_servings REAL NOT NULL CHECK (cooked_servings > 0),
    requested_quantity REAL,
    requested_unit TEXT NOT NULL DEFAULT '',
    deducted_quantity REAL NOT NULL DEFAULT 0,
    deducted_unit TEXT NOT NULL DEFAULT '',
    shortfall_quantity REAL NOT NULL DEFAULT 0,
    stock_movement_id TEXT,
    undo_movement_id TEXT,
    status TEXT NOT NULL DEFAULT 'applied'
      CHECK (status IN ('applied', 'reverted', 'skipped')),
    reason TEXT NOT NULL DEFAULT '',
    device_id TEXT NOT NULL DEFAULT '',
    reverted_at TEXT,
    reverted_by_device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const COOKING_PANTRY_CONSUMPTIONS_EVENT_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_cooking_pantry_consumptions_event
  ON cooking_pantry_consumptions(cooking_event_id);
`;

const COOKING_PANTRY_CONSUMPTIONS_PANTRY_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_cooking_pantry_consumptions_pantry
  ON cooking_pantry_consumptions(pantry_item_id, created_at DESC);
`;

export class DatabaseService {
  private static instance: DatabaseService;
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: ISQLiteDBConnection | null = null;
  private initPromise: Promise<void> | null = null;

  private constructor() {}

  private isWebRuntime(): boolean {
    return (
      Capacitor.getPlatform() === 'web' &&
      typeof window !== 'undefined' &&
      !import.meta.env.VITEST
    );
  }

  public static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  public async initDatabase(): Promise<void> {
    if (this.db) {
      const status = await this.db.isDBOpen();
      if (status.result === true) {
        return;
      }
      this.db = null;
    }

    // Alle parallelen Aufrufer warten auf dieselbe Initialisierung.
    if (this.initPromise) {
      return this.initPromise;
    }

    const initialization = this.openDatabase();
    this.initPromise = initialization;

    try {
      await initialization;
    } catch (error) {
      this.db = null;
      console.error('Fehler beim Initialisieren der Datenbank:', error);
      throw error;
    } finally {
      // Nur genau die Promise entfernen, die wir selbst gestartet haben.
      if (this.initPromise === initialization) {
        this.initPromise = null;
      }
    }
  }

  private async openDatabase(): Promise<void> {
    if (this.isWebRuntime()) {
      const webConnection = new WebSQLiteConnection(DATABASE_NAME, false);
      await webConnection.open();
      await this.prepareSchema(webConnection);
      this.db = webConnection;
      return;
    }

    const encryption = await this.sqlite.isInConfigEncryption();
    if (encryption.result !== true) {
      throw new Error('SQLCipher ist nicht aktiviert.');
    }

    let secret = await this.sqlite.isSecretStored();
    if (secret.result !== true) {
      const dbExists = await this.sqlite.isDatabase(DATABASE_NAME);
      if (dbExists.result === true) {
        throw new Error('Der vorhandene Datenbankschlüssel fehlt.');
      }

      const key = new Uint8Array(32);
      globalThis.crypto.getRandomValues(key);
      const keyString = Array.from(key)
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
      await this.sqlite.setEncryptionSecret(keyString);
      secret = await this.sqlite.isSecretStored();
      if (secret.result !== true) {
        throw new Error('Der vorhandene Datenbankschlüssel fehlt.');
      }
    }

    // Migration vor createConnection registrieren.
    await this.sqlite.addUpgradeStatement(DATABASE_NAME, [
      {
        toVersion: 2,
        statements: [MEDIA_ASSETS_SCHEMA],
      },
      {
        toVersion: 3,
        statements: [
          FAMILY_MEMBERS_SCHEMA,
          MEMBER_RECIPE_PREFERENCES_SCHEMA,
          MEMBER_RECIPE_PREFERENCES_INDEX,
        ],
      },
      {
        toVersion: 4,
        statements: [
          WEEKLY_PLANS_SCHEMA,
          WEEKLY_PLAN_DAYS_SCHEMA,
          WEEKLY_PLAN_ATTENDEES_SCHEMA,
          PLANNED_ITEMS_SCHEMA,
          PLANNED_ITEMS_DATE_INDEX,
          PLANNED_ITEMS_ACTIVE_SLOT_INDEX,
        ],
      },
      {
        toVersion: 5,
        statements: [
          PLANNED_ITEM_ATTENDEES_SCHEMA,
          PLANNED_ITEM_ATTENDEES_INDEX,
          PLANNED_ITEM_ATTENDEES_BACKFILL,
        ],
      },
      {
        toVersion: 6,
        statements: [
          COOKING_EVENTS_SCHEMA,
          COOKING_EVENTS_RECIPE_DATE_INDEX,
          COOKING_EVENTS_PLANNED_ITEM_INDEX,
        ],
      },
      {
        toVersion: 7,
        statements: [
          WEEKLY_SHUFFLE_CONFIRMATIONS_SCHEMA,
        ],
      },
      {
        toVersion: 10,
        statements: [
          COOKING_EVENTS_DATE_INDEX,
          STORAGE_LOCATIONS_SCHEMA,
          STORAGE_LOCATIONS_PARENT_INDEX,
          PANTRY_ITEMS_SCHEMA,
          PANTRY_ITEMS_NAME_INDEX,
          PANTRY_ITEMS_LOCATION_INDEX,
          APP_SETTINGS_SCHEMA,
        ],
      },
      {
        toVersion: 11,
        statements: [
          WEEK_TEMPLATES_SCHEMA,
          WEEK_TEMPLATE_ITEMS_SCHEMA,
          WEEK_TEMPLATE_ITEMS_INDEX,
        ],
      },
      {
        toVersion: 12,
        statements: [
          SYNC_GROUPS_SCHEMA,
          SYNC_DEVICE_IDENTITY_SCHEMA,
          SYNC_DEVICES_SCHEMA,
          SYNC_GROUP_MEMBERSHIPS_SCHEMA,
          SYNC_PEER_WATERMARKS_SCHEMA,
          SYNC_STATE_KV_SCHEMA,
          SYNC_ENTITY_META_SCHEMA,
          SYNC_ENTITY_META_STATUS_INDEX,
          SYNC_OUTBOX_SCHEMA,
          SYNC_OUTBOX_STATUS_INDEX,
          SYNC_TOMBSTONES_SCHEMA,
          SYNC_APPLIED_EVENTS_SCHEMA,
          SYNC_CONFLICTS_SCHEMA,
          SHARED_TIMERS_SCHEMA,
          SYNC_MEDIA_TRANSFERS_SCHEMA,
        ],
      },
      {
        toVersion: 13,
        statements: [
          // SHARED_TIMERS_SCHEMA enthält ab v13 alle erweiterten Timer-Spalten bereits bei der
          // Neuanlage in toVersion 12. Doppelte ALTER TABLE-Anweisungen brechen das native
          // Android-onUpgrade (duplicate column name: started_at). Fehlende Spalten bei echten
          // Alt-v12-Datenbanken ergänzt prepareSchema() sicher über PRAGMA table_info().
          SHARED_TIMERS_SCHEMA,
        ],
      },
      {
        toVersion: 14,
        statements: [
          SHOPPING_ITEMS_SCHEMA,
          SHOPPING_ITEMS_STATUS_INDEX,
          SHOPPING_ITEMS_NAME_INDEX,
          SHOPPING_CATEGORY_ORDERS_SCHEMA,
        ],
      },
      {
        toVersion: 15,
        statements: [
          MEAL_TYPES_SCHEMA,
          MEAL_SLOTS_SCHEMA,
          MEAL_SLOTS_INDEX,
          MEAL_DAY_SKIPS_SCHEMA,
          MEAL_DAY_SKIPS_DATE_INDEX,
        ],
      },
      {
        toVersion: 16,
        statements: [
          SHOPPING_PURCHASES_SCHEMA,
          SHOPPING_PURCHASES_SHOPPING_INDEX,
          SHOPPING_PURCHASES_PANTRY_INDEX,
          PANTRY_STOCK_MOVEMENTS_SCHEMA,
          PANTRY_STOCK_MOVEMENTS_PANTRY_INDEX,
          PANTRY_STOCK_MOVEMENTS_PURCHASE_UNIQUE_INDEX,
        ],
      },
      {
        toVersion: 17,
        statements: [
          RECIPE_CATEGORIES_SCHEMA,
          RECIPE_CATEGORIES_SORT_INDEX,
          RECIPE_CATEGORIES_NAME_INDEX,
          RECIPE_CATEGORY_MERGES_SCHEMA,
        ],
      },
      {
        toVersion: 18,
        statements: [
          COOKING_PANTRY_CONSUMPTIONS_SCHEMA,
          COOKING_PANTRY_CONSUMPTIONS_EVENT_INDEX,
          COOKING_PANTRY_CONSUMPTIONS_PANTRY_INDEX,
        ],
      },
      {
        toVersion: 19,
        // @capacitor-community/sqlite UtilsUpgrade.java bricht bei leerem statements-Array mit
        // "Error: onUpgrade statement not given" ab. Idempotentes DDL verhindert den Absturz;
        // fehlende note-Spalten auf Alt-v18-Datenbanken ergänzt prepareSchema().
        statements: [
          COOKING_EVENTS_SCHEMA,
        ],
      },
      {
        toVersion: 20,
        statements: [
          PRODUCT_CATALOG_SCHEMA,
          PRODUCT_CATALOG_BARCODE_INDEX,
          PRODUCT_CATALOG_NAME_INDEX,
          PRODUCT_CATALOG_LAST_USED_INDEX,
        ],
      },
    ]);

    const exists = await this.sqlite.isConnection(
      DATABASE_NAME,
      false
    );

    let connection: ISQLiteDBConnection;

    if (exists.result === true) {
      connection = await this.sqlite.retrieveConnection(
        DATABASE_NAME,
        false
      );
    } else {
      connection = await this.sqlite.createConnection(
        DATABASE_NAME,
        true,
        'secret',
        DATABASE_VERSION,
        false
      );
    }

    const isOpen = await connection.isDBOpen();

    if (isOpen.result !== true) {
      await connection.open();
    }

    // Auch eine bereits bestehende In-Memory-Verbindung prüfen.
    // Der Plugin-Upgrade-Hook allein reicht für diesen Fall nicht aus.
    await this.prepareSchema(connection);
    this.db = connection;
  }

  private async createSchema(
    db: ISQLiteDBConnection
  ): Promise<void> {
    await db.execute('PRAGMA foreign_keys = ON;');

    await db.execute(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        category_id TEXT,
        category_ids_json TEXT NOT NULL DEFAULT '[]',
        suitable_meal_type_ids_json TEXT NOT NULL DEFAULT '[]',
        main_photo_id TEXT,
        default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0,
        cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS ingredient_catalog (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL UNIQUE
      );
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS recipe_ingredients (
        id TEXT PRIMARY KEY NOT NULL,
        recipe_id TEXT NOT NULL,
        name TEXT NOT NULL,
        quantity REAL,
        unit TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        pantry_item_id TEXT,
        pantry_link_mode TEXT NOT NULL DEFAULT 'auto'
          CHECK (pantry_link_mode IN ('auto', 'linked', 'none')),
        FOREIGN KEY (recipe_id)
          REFERENCES recipes(id) ON DELETE CASCADE
      );
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS recipe_steps (
        id TEXT PRIMARY KEY NOT NULL,
        recipe_id TEXT NOT NULL,
        instruction TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (recipe_id)
          REFERENCES recipes(id) ON DELETE CASCADE
      );
    `);

    await db.execute(MEDIA_ASSETS_SCHEMA);
    await db.execute(FAMILY_MEMBERS_SCHEMA);
    await db.execute(MEMBER_RECIPE_PREFERENCES_SCHEMA);
    await db.execute(MEMBER_RECIPE_PREFERENCES_INDEX);
    await db.execute(MEAL_TYPES_SCHEMA);
    await db.execute(MEAL_SLOTS_SCHEMA);
    await db.execute(MEAL_SLOTS_INDEX);
    await db.execute(MEAL_DAY_SKIPS_SCHEMA);
    await db.execute(MEAL_DAY_SKIPS_DATE_INDEX);
    await db.execute(WEEKLY_PLANS_SCHEMA);
    await db.execute(WEEKLY_PLAN_DAYS_SCHEMA);
    await db.execute(WEEKLY_PLAN_ATTENDEES_SCHEMA);
    await db.execute(PLANNED_ITEMS_SCHEMA);
    await db.execute(PLANNED_ITEMS_DATE_INDEX);
    await db.execute(PLANNED_ITEM_ATTENDEES_SCHEMA);
    await db.execute(PLANNED_ITEM_ATTENDEES_INDEX);
    await db.execute(COOKING_EVENTS_SCHEMA);
    await db.execute(COOKING_EVENTS_RECIPE_DATE_INDEX);
    await db.execute(COOKING_EVENTS_DATE_INDEX);
    await db.execute(COOKING_EVENTS_PLANNED_ITEM_INDEX);
    await db.execute(RECIPE_NEXT_TIME_NOTES_SCHEMA);
    await db.execute(RECIPE_NEXT_TIME_NOTES_RECIPE_INDEX);
    await db.execute(RECIPE_NEXT_TIME_NOTES_EVENT_INDEX);
    await db.execute(WEEKLY_SHUFFLE_CONFIRMATIONS_SCHEMA);
    await db.execute(STORAGE_LOCATIONS_SCHEMA);
    await db.execute(STORAGE_LOCATIONS_PARENT_INDEX);
    await db.execute(PANTRY_ITEMS_SCHEMA);
    await db.execute(PANTRY_ITEMS_NAME_INDEX);
    await db.execute(PANTRY_ITEMS_LOCATION_INDEX);
    await db.execute(PRODUCT_CATALOG_SCHEMA);
    await db.execute(PRODUCT_CATALOG_BARCODE_INDEX);
    await db.execute(PRODUCT_CATALOG_NAME_INDEX);
    await db.execute(PRODUCT_CATALOG_LAST_USED_INDEX);
    await db.execute(APP_SETTINGS_SCHEMA);
    await db.execute(WEEK_TEMPLATES_SCHEMA);
    await db.execute(WEEK_TEMPLATE_ITEMS_SCHEMA);
    await db.execute(WEEK_TEMPLATE_ITEMS_INDEX);
    await db.execute(SYNC_GROUPS_SCHEMA);
    await db.execute(SYNC_DEVICE_IDENTITY_SCHEMA);
    await db.execute(SYNC_DEVICES_SCHEMA);
    await db.execute(SYNC_GROUP_MEMBERSHIPS_SCHEMA);
    await db.execute(SYNC_PEER_WATERMARKS_SCHEMA);
    await db.execute(SYNC_STATE_KV_SCHEMA);
    await db.execute(SYNC_ENTITY_META_SCHEMA);
    await db.execute(SYNC_ENTITY_META_STATUS_INDEX);
    await db.execute(SYNC_OUTBOX_SCHEMA);
    await db.execute(SYNC_OUTBOX_STATUS_INDEX);
    await db.execute(SYNC_TOMBSTONES_SCHEMA);
    await db.execute(SYNC_APPLIED_EVENTS_SCHEMA);
    await db.execute(SYNC_CONFLICTS_SCHEMA);
    await db.execute(SHARED_TIMERS_SCHEMA);
    await db.execute(SYNC_MEDIA_TRANSFERS_SCHEMA);
    await db.execute(SHOPPING_ITEMS_SCHEMA);
    await db.execute(SHOPPING_ITEMS_STATUS_INDEX);
    await db.execute(SHOPPING_ITEMS_NAME_INDEX);
    await db.execute(SHOPPING_CATEGORY_ORDERS_SCHEMA);
    await db.execute(SHOPPING_PURCHASES_SCHEMA);
    await db.execute(SHOPPING_PURCHASES_SHOPPING_INDEX);
    await db.execute(SHOPPING_PURCHASES_PANTRY_INDEX);
    await db.execute(PANTRY_STOCK_MOVEMENTS_SCHEMA);
    await db.execute(PANTRY_STOCK_MOVEMENTS_PANTRY_INDEX);
    await db.execute(PANTRY_STOCK_MOVEMENTS_PURCHASE_UNIQUE_INDEX);
    await db.execute(COOKING_PANTRY_CONSUMPTIONS_SCHEMA);
    await db.execute(COOKING_PANTRY_CONSUMPTIONS_EVENT_INDEX);
    await db.execute(COOKING_PANTRY_CONSUMPTIONS_PANTRY_INDEX);
    await db.execute(RECIPE_CATEGORIES_SCHEMA);
    await db.execute(RECIPE_CATEGORIES_SORT_INDEX);
    await db.execute(RECIPE_CATEGORIES_NAME_INDEX);
    await db.execute(RECIPE_CATEGORY_MERGES_SCHEMA);

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [1, 'Initial recipe database', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [2, 'Add media assets', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [3, 'Add family members and recipe preferences', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [4, 'Add weekly plans and daily attendees', new Date().toISOString()]
    );
  }

  private async readUserVersion(
    db: ISQLiteDBConnection
  ): Promise<number> {
    const result = await db.query('PRAGMA user_version;');
    const row = (result.values ?? [])[0] as
      { user_version?: number | string } | undefined;

    const version = Number(row?.user_version ?? 0);

    if (!Number.isSafeInteger(version) || version < 0) {
      throw new Error('Die SQLite-Datenbankversion ist ungültig.');
    }

    return version;
  }

  private async prepareSchema(
    db: ISQLiteDBConnection
  ): Promise<void> {
    // Zuerst prüfen, damit eine unbekannte neuere Datenbankversion
    // nicht versehentlich durch ältere App-Versionen verändert wird.
    const currentVersion = await this.readUserVersion(db);

    if (currentVersion > DATABASE_VERSION) {
      throw new Error(
        `Die Datenbankversion ${currentVersion} ist neuer als ` +
        `die unterstützte Version ${DATABASE_VERSION}.`
      );
    }

    // Idempotenter Schema-Aufbau. Bei einer wiederverwendeten
    // Verbindung wird dadurch auch die Medientabelle sichergestellt.
    await this.createSchema(db);

    // Archivspalte für bestehende Datenbanken nachziehen.
    // Bei Neuinstallationen ist sie bereits in CREATE TABLE enthalten.
    // Die Spalte unabhängig von user_version prüfen.
    // So werden auch unvollständig migrierte Verbindungen erkannt.
    const recipeColumnsResult = await db.query(
      'PRAGMA table_info(recipes);'
    );

    const recipeColumns = (recipeColumnsResult.values ?? []) as
      { name?: string }[];

    const hasArchivedAt = recipeColumns.some(
      column => column.name === 'archived_at'
    );

    if (!hasArchivedAt) {
      await db.execute(
        'ALTER TABLE recipes ADD COLUMN archived_at TEXT;'
      );
    }

    const recipeColNames = new Set(recipeColumns.map(column => column.name).filter(Boolean));
    if (recipeColNames.size > 0 && !recipeColNames.has('suitable_meal_type_ids_json')) {
      await db.execute(
        "ALTER TABLE recipes ADD COLUMN suitable_meal_type_ids_json TEXT NOT NULL DEFAULT '[]';",
      );
    }
    if (recipeColNames.size > 0 && !recipeColNames.has('category_id')) {
      await db.execute('ALTER TABLE recipes ADD COLUMN category_id TEXT;');
    }
    if (recipeColNames.size > 0 && !recipeColNames.has('category_ids_json')) {
      await db.execute(
        "ALTER TABLE recipes ADD COLUMN category_ids_json TEXT NOT NULL DEFAULT '[]';",
      );
    }
    if (recipeColNames.size > 0 && !recipeColNames.has('is_demo')) {
      await db.execute(
        'ALTER TABLE recipes ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;',
      );
    }

    const mealSlotsColumnsResult = await db.query('PRAGMA table_info(meal_slots);');
    const mealSlotColNames = new Set(
      ((mealSlotsColumnsResult.values ?? []) as { name?: string }[])
        .map(column => column.name)
        .filter(Boolean),
    );
    if (mealSlotColNames.size > 0 && !mealSlotColNames.has('preferred_category_id')) {
      await db.execute('ALTER TABLE meal_slots ADD COLUMN preferred_category_id TEXT;');
    }

    // Bestehende Kochereignisse gelten weiterhin als tatsächlich gekocht.
    // DEFAULT 'cooked' übernimmt diese Klassifizierung bei der Migration.
    const cookingEventColumnsResult = await db.query(
      'PRAGMA table_info(cooking_events);'
    );

    const cookingEventColumns = (cookingEventColumnsResult.values ?? []) as
      { name?: string }[];

    const hasCompletionType = cookingEventColumns.some(
      column => column.name === 'completion_type'
    );

    if (!hasCompletionType) {
      await db.execute(
        "ALTER TABLE cooking_events ADD COLUMN completion_type TEXT NOT NULL DEFAULT 'cooked' CHECK (completion_type IN ('cooked', 'auto_archived'));"
      );
    }

    const cookingEventColNames = new Set(
      cookingEventColumns.map(column => column.name).filter(Boolean),
    );
    if (cookingEventColNames.size > 0) {
      if (!cookingEventColNames.has('meal_type_id')) {
        await db.execute('ALTER TABLE cooking_events ADD COLUMN meal_type_id TEXT;');
      }
      if (!cookingEventColNames.has('meal_slot_id')) {
        await db.execute('ALTER TABLE cooking_events ADD COLUMN meal_slot_id TEXT;');
      }
      if (!cookingEventColNames.has('meal_type_name')) {
        await db.execute(
          "ALTER TABLE cooking_events ADD COLUMN meal_type_name TEXT NOT NULL DEFAULT '';",
        );
      }
      if (!cookingEventColNames.has('meal_slot_name')) {
        await db.execute(
          "ALTER TABLE cooking_events ADD COLUMN meal_slot_name TEXT NOT NULL DEFAULT '';",
        );
      }
      if (!cookingEventColNames.has('note')) {
        await db.execute(
          "ALTER TABLE cooking_events ADD COLUMN note TEXT NOT NULL DEFAULT '';",
        );
      }
    }

    // Version 15: planned_items und week_template_items ohne hartes 3-Slot-CHECK neu aufbauen,
    // bestehende Abendessen-Einträge verlustfrei auf meal_type_id / meal_slot_id überführen.
    const plannedColumnsRes = await db.query('PRAGMA table_info(planned_items);');
    const plannedColNames = new Set(
      ((plannedColumnsRes.values ?? []) as { name?: string }[])
        .map(column => column.name)
        .filter(Boolean),
    );
    const needsPlannedItemsRebuild =
      plannedColNames.size > 0 && !plannedColNames.has('meal_slot_id');

    const templateItemColumnsRes = await db.query('PRAGMA table_info(week_template_items);');
    const templateItemColNames = new Set(
      ((templateItemColumnsRes.values ?? []) as { name?: string }[])
        .map(column => column.name)
        .filter(Boolean),
    );
    const needsTemplateItemsRebuild =
      templateItemColNames.size > 0 && !templateItemColNames.has('meal_slot_id');

    if (needsPlannedItemsRebuild || needsTemplateItemsRebuild) {
      await db.execute('PRAGMA foreign_keys = OFF;');
      const hasTxSupport = typeof db.beginTransaction === 'function';
      try {
        if (hasTxSupport) {
          await db.beginTransaction();
        }

        if (needsPlannedItemsRebuild) {
          await db.execute('DROP INDEX IF EXISTS idx_planned_items_active_slot;');
          await db.execute('DROP INDEX IF EXISTS idx_planned_items_plan_date;');
          await db.execute('DROP TABLE IF EXISTS planned_items_v15;');
          await db.execute(`
            CREATE TABLE planned_items_v15 (
              id TEXT PRIMARY KEY NOT NULL,
              plan_id TEXT NOT NULL,
              plan_date TEXT NOT NULL,
              meal_type_id TEXT NOT NULL DEFAULT '${MEAL_TYPE_IDS.dinner}',
              meal_slot_id TEXT NOT NULL DEFAULT '${MEAL_SLOT_IDS.dinner_main}',
              slot TEXT NOT NULL DEFAULT 'main',
              recipe_id TEXT NOT NULL,
              servings REAL NOT NULL CHECK (servings > 0),
              status TEXT NOT NULL DEFAULT 'planned'
                CHECK (status IN ('planned', 'cooked')),
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              FOREIGN KEY (plan_id)
                REFERENCES weekly_plans(id) ON DELETE CASCADE,
              FOREIGN KEY (recipe_id)
                REFERENCES recipes(id)
            );
          `);
          await db.execute(`
            INSERT INTO planned_items_v15 (
              id, plan_id, plan_date, meal_type_id, meal_slot_id,
              slot, recipe_id, servings, status, created_at, updated_at
            )
            SELECT
              id,
              plan_id,
              plan_date,
              '${MEAL_TYPE_IDS.dinner}',
              CASE slot
                WHEN 'soup' THEN '${MEAL_SLOT_IDS.dinner_soup}'
                WHEN 'side' THEN '${MEAL_SLOT_IDS.dinner_side}'
                ELSE '${MEAL_SLOT_IDS.dinner_main}'
              END,
              slot,
              recipe_id,
              servings,
              status,
              created_at,
              updated_at
            FROM planned_items;
          `);
          await db.execute('DROP TABLE planned_items;');
          await db.execute('ALTER TABLE planned_items_v15 RENAME TO planned_items;');
          await db.execute(PLANNED_ITEMS_DATE_INDEX);
        }

        if (needsTemplateItemsRebuild) {
          await db.execute('DROP INDEX IF EXISTS idx_week_template_items_template;');
          await db.execute('DROP TABLE IF EXISTS week_template_items_v15;');
          await db.execute(`
            CREATE TABLE week_template_items_v15 (
              id TEXT PRIMARY KEY NOT NULL,
              template_id TEXT NOT NULL,
              day_offset INTEGER NOT NULL CHECK (day_offset >= 0 AND day_offset <= 6),
              meal_type_id TEXT NOT NULL DEFAULT '${MEAL_TYPE_IDS.dinner}',
              meal_slot_id TEXT NOT NULL DEFAULT '${MEAL_SLOT_IDS.dinner_main}',
              slot TEXT NOT NULL DEFAULT 'main',
              recipe_id TEXT NOT NULL,
              servings REAL NOT NULL CHECK (servings > 0),
              FOREIGN KEY (template_id)
                REFERENCES week_templates(id) ON DELETE CASCADE,
              FOREIGN KEY (recipe_id)
                REFERENCES recipes(id) ON DELETE CASCADE,
              UNIQUE (template_id, day_offset, meal_slot_id)
            );
          `);
          await db.execute(`
            INSERT INTO week_template_items_v15 (
              id, template_id, day_offset, meal_type_id, meal_slot_id,
              slot, recipe_id, servings
            )
            SELECT
              id,
              template_id,
              day_offset,
              '${MEAL_TYPE_IDS.dinner}',
              CASE slot
                WHEN 'soup' THEN '${MEAL_SLOT_IDS.dinner_soup}'
                WHEN 'side' THEN '${MEAL_SLOT_IDS.dinner_side}'
                ELSE '${MEAL_SLOT_IDS.dinner_main}'
              END,
              slot,
              recipe_id,
              servings
            FROM week_template_items;
          `);
          await db.execute('DROP TABLE week_template_items;');
          await db.execute('ALTER TABLE week_template_items_v15 RENAME TO week_template_items;');
          await db.execute(WEEK_TEMPLATE_ITEMS_INDEX);
        }

        const fkCheck = await db.query('PRAGMA foreign_key_check;');
        if ((fkCheck.values ?? []).length > 0) {
          throw new Error('Fremdschlüsselprüfung bei Tabellenmigration fehlgeschlagen.');
        }

        if (hasTxSupport) {
          await db.commitTransaction();
        }
      } catch (error) {
        if (hasTxSupport) {
          await db.rollbackTransaction();
        }
        throw error;
      } finally {
        await db.execute('PRAGMA foreign_keys = ON;');
      }
    }

    await db.execute(PLANNED_ITEMS_MEAL_INDEX);
    await db.execute(PLANNED_ITEMS_ACTIVE_SLOT_INDEX);

    const mediaColumnsResult = await db.query(
      'PRAGMA table_info(media_assets);'
    );
    const mediaColumns = (mediaColumnsResult.values ?? []) as
      { name?: string }[];
    const hasPlainSha256 = mediaColumns.some(
      column => column.name === 'plain_sha256'
    );
    if (!hasPlainSha256) {
      await db.execute(
        'ALTER TABLE media_assets ADD COLUMN plain_sha256 TEXT;'
      );
    }

    const timerColumnsResult = await db.query(
      'PRAGMA table_info(shared_timers);'
    );
    const timerColumns = (timerColumnsResult.values ?? []) as { name?: string }[];
    const timerColNames = new Set(timerColumns.map(col => col.name).filter(Boolean));
    if (timerColNames.size > 0) {
      let addedTimerColumns = false;
      if (!timerColNames.has('started_at')) {
        await db.execute("ALTER TABLE shared_timers ADD COLUMN started_at TEXT NOT NULL DEFAULT '';");
        addedTimerColumns = true;
      }
      if (!timerColNames.has('target_finished_at')) {
        await db.execute('ALTER TABLE shared_timers ADD COLUMN target_finished_at TEXT;');
        addedTimerColumns = true;
      }
      if (!timerColNames.has('paused_at')) {
        await db.execute('ALTER TABLE shared_timers ADD COLUMN paused_at TEXT;');
        addedTimerColumns = true;
      }
      if (!timerColNames.has('completed_at')) {
        await db.execute('ALTER TABLE shared_timers ADD COLUMN completed_at TEXT;');
        addedTimerColumns = true;
      }
      if (!timerColNames.has('completion_source')) {
        await db.execute(
          "ALTER TABLE shared_timers ADD COLUMN completion_source TEXT CHECK (completion_source IS NULL OR completion_source IN ('auto', 'manual'));",
        );
        addedTimerColumns = true;
      }
      if (!timerColNames.has('created_by_device_id')) {
        await db.execute("ALTER TABLE shared_timers ADD COLUMN created_by_device_id TEXT NOT NULL DEFAULT '';");
        addedTimerColumns = true;
      }

      if (currentVersion < 13 || addedTimerColumns) {
        await db.execute(`
          UPDATE shared_timers
          SET
            started_at = CASE WHEN trim(started_at) = '' THEN created_at ELSE started_at END,
            created_by_device_id = CASE WHEN trim(created_by_device_id) = '' THEN updated_by_device_id ELSE created_by_device_id END,
            paused_at = CASE WHEN state = 'paused' AND paused_at IS NULL THEN updated_at ELSE paused_at END,
            completed_at = CASE WHEN state = 'completed' AND completed_at IS NULL THEN updated_at ELSE completed_at END
          WHERE trim(started_at) = '' OR trim(created_by_device_id) = '' OR (state = 'paused' AND paused_at IS NULL) OR (state = 'completed' AND completed_at IS NULL);
        `);
      }
    }

    // Version 16: Vorratseinträge um optionale Produkt- und Kaufmetadaten erweitern.
    const pantryColumnsResult = await db.query('PRAGMA table_info(pantry_items);');
    const pantryColNames = new Set(
      ((pantryColumnsResult.values ?? []) as { name?: string }[])
        .map(col => col.name)
        .filter(Boolean),
    );
    if (pantryColNames.size > 0) {
      if (!pantryColNames.has('expiry_type')) {
        await db.execute(
          "ALTER TABLE pantry_items ADD COLUMN expiry_type TEXT NOT NULL DEFAULT 'mhd' CHECK (expiry_type IN ('mhd', 'use_by'));",
        );
      }
      if (!pantryColNames.has('brand')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN brand TEXT NOT NULL DEFAULT '';");
      }
      if (!pantryColNames.has('barcode')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN barcode TEXT NOT NULL DEFAULT '';");
      }
      if (!pantryColNames.has('purchase_price')) {
        await db.execute(
          'ALTER TABLE pantry_items ADD COLUMN purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0);',
        );
      }
      if (!pantryColNames.has('last_purchased_at')) {
        await db.execute('ALTER TABLE pantry_items ADD COLUMN last_purchased_at TEXT;');
      }
      if (!pantryColNames.has('applied_movement_ids_json')) {
        await db.execute(
          "ALTER TABLE pantry_items ADD COLUMN applied_movement_ids_json TEXT NOT NULL DEFAULT '[]';",
        );
      }
    }

    // PROMPT 25C: Persönliche und gemeinsame „Beim nächsten Mal“-Notizen je Rezept.
    await db.execute(RECIPE_NEXT_TIME_NOTES_SCHEMA);
    await db.execute(RECIPE_NEXT_TIME_NOTES_RECIPE_INDEX);
    await db.execute(RECIPE_NEXT_TIME_NOTES_EVENT_INDEX);

    // Version 16: shopping_items um Status 'bought' und Kauf-Verknüpfungsfelder verlustfrei neu aufbauen.
    const shoppingColumnsResult = await db.query('PRAGMA table_info(shopping_items);');
    const shoppingColNames = new Set(
      ((shoppingColumnsResult.values ?? []) as { name?: string }[])
        .map(col => col.name)
        .filter(Boolean),
    );
    const needsShoppingItemsRebuild =
      shoppingColNames.size > 0 && !shoppingColNames.has('bought_at');

    if (needsShoppingItemsRebuild) {
      await db.execute('PRAGMA foreign_keys = OFF;');
      const hasTxSupport = typeof db.beginTransaction === 'function';
      try {
        if (hasTxSupport) {
          await db.beginTransaction();
        }

        await db.execute('DROP INDEX IF EXISTS idx_shopping_items_status_category;');
        await db.execute('DROP INDEX IF EXISTS idx_shopping_items_normalized_name;');
        await db.execute('DROP TABLE IF EXISTS shopping_items_v16;');
        await db.execute(`
          CREATE TABLE shopping_items_v16 (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL CHECK (length(trim(name)) > 0),
            normalized_name TEXT NOT NULL,
            quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
            unit TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'Sonstiges',
            note TEXT NOT NULL DEFAULT '',
            preferred_store TEXT NOT NULL DEFAULT '',
            recipe_id TEXT,
            recipe_name TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open', 'bought', 'done', 'archived')),
            checked_at TEXT,
            archived_at TEXT,
            bought_quantity REAL CHECK (bought_quantity IS NULL OR bought_quantity >= 0),
            bought_at TEXT,
            bought_by_device_id TEXT NOT NULL DEFAULT '',
            purchase_id TEXT,
            pantry_item_id TEXT,
            brand TEXT NOT NULL DEFAULT '',
            barcode TEXT NOT NULL DEFAULT '',
            purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
            best_before_date TEXT,
            storage_location_id TEXT,
            product_photo_id TEXT,
            created_by_device_id TEXT NOT NULL DEFAULT '',
            updated_by_device_id TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);
        await db.execute(`
          INSERT INTO shopping_items_v16 (
            id, name, normalized_name, quantity, unit, category, note,
            preferred_store, recipe_id, recipe_name, status, checked_at,
            archived_at, created_by_device_id, updated_by_device_id,
            created_at, updated_at
          )
          SELECT
            id, name, normalized_name, quantity, unit, category, note,
            preferred_store, recipe_id, recipe_name, status, checked_at,
            archived_at, created_by_device_id, updated_by_device_id,
            created_at, updated_at
          FROM shopping_items;
        `);
        await db.execute('DROP TABLE shopping_items;');
        await db.execute('ALTER TABLE shopping_items_v16 RENAME TO shopping_items;');
        await db.execute(SHOPPING_ITEMS_STATUS_INDEX);
        await db.execute(SHOPPING_ITEMS_NAME_INDEX);

        const fkCheck = await db.query('PRAGMA foreign_key_check;');
        if ((fkCheck.values ?? []).length > 0) {
          throw new Error('Fremdschlüsselprüfung bei Shopping-Migration fehlgeschlagen.');
        }

        if (hasTxSupport) {
          await db.commitTransaction();
        }
      } catch (error) {
        if (hasTxSupport) {
          await db.rollbackTransaction();
        }
        throw error;
      } finally {
        await db.execute('PRAGMA foreign_keys = ON;');
      }
    }

    // Version 18: recipe_ingredients um direkte Vorratszuordnung ergänzen.
    const recipeIngredientColumnsResult = await db.query(
      'PRAGMA table_info(recipe_ingredients);',
    );
    const recipeIngredientColNames = new Set(
      ((recipeIngredientColumnsResult.values ?? []) as { name?: string }[])
        .map(col => col.name)
        .filter(Boolean),
    );
    if (recipeIngredientColNames.size > 0) {
      if (!recipeIngredientColNames.has('pantry_item_id')) {
        await db.execute('ALTER TABLE recipe_ingredients ADD COLUMN pantry_item_id TEXT;');
      }
      if (!recipeIngredientColNames.has('pantry_link_mode')) {
        await db.execute(
          "ALTER TABLE recipe_ingredients ADD COLUMN pantry_link_mode TEXT NOT NULL DEFAULT 'auto';",
        );
      }
    }

    // Version 18: pantry_stock_movements um 'cooking' / 'cooking_undo' und cooking_consumption_id erweitern.
    const movementColsResult = await db.query('PRAGMA table_info(pantry_stock_movements);');
    const movementColNames = new Set(
      ((movementColsResult.values ?? []) as { name?: string }[])
        .map(col => col.name)
        .filter(Boolean),
    );
    if (movementColNames.size > 0 && !movementColNames.has('cooking_consumption_id')) {
      await db.execute('PRAGMA foreign_keys = OFF;');
      const hasTxSupport = typeof db.beginTransaction === 'function';
      try {
        if (hasTxSupport) {
          await db.beginTransaction();
        }
        await db.execute('DROP INDEX IF EXISTS idx_pantry_stock_movements_pantry_item;');
        await db.execute('DROP INDEX IF EXISTS idx_pantry_stock_movements_purchase_type;');
        await db.execute('DROP INDEX IF EXISTS idx_pantry_stock_movements_cooking_type;');
        await db.execute('DROP TABLE IF EXISTS pantry_stock_movements_v18;');
        await db.execute(`
          CREATE TABLE pantry_stock_movements_v18 (
            id TEXT PRIMARY KEY NOT NULL,
            pantry_item_id TEXT NOT NULL,
            purchase_id TEXT,
            cooking_consumption_id TEXT,
            movement_type TEXT NOT NULL
              CHECK (movement_type IN ('purchase', 'purchase_undo', 'cooking', 'cooking_undo', 'manual_adjustment', 'correction')),
            delta_quantity REAL NOT NULL,
            applied_delta REAL NOT NULL,
            unit TEXT NOT NULL DEFAULT '',
            occurred_at TEXT NOT NULL,
            device_id TEXT NOT NULL DEFAULT '',
            note TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);
        await db.execute(`
          INSERT INTO pantry_stock_movements_v18 (
            id, pantry_item_id, purchase_id, cooking_consumption_id, movement_type,
            delta_quantity, applied_delta, unit, occurred_at, device_id, note,
            created_at, updated_at
          )
          SELECT
            id, pantry_item_id, purchase_id, NULL, movement_type,
            delta_quantity, applied_delta, unit, occurred_at, device_id, note,
            created_at, updated_at
          FROM pantry_stock_movements;
        `);
        await db.execute('DROP TABLE pantry_stock_movements;');
        await db.execute('ALTER TABLE pantry_stock_movements_v18 RENAME TO pantry_stock_movements;');
        await db.execute(PANTRY_STOCK_MOVEMENTS_PANTRY_INDEX);
        await db.execute(PANTRY_STOCK_MOVEMENTS_PURCHASE_UNIQUE_INDEX);
        await db.execute(PANTRY_STOCK_MOVEMENTS_COOKING_UNIQUE_INDEX);

        if (hasTxSupport) {
          await db.commitTransaction();
        }
      } catch (error) {
        if (hasTxSupport) {
          await db.rollbackTransaction();
        }
        throw error;
      } finally {
        await db.execute('PRAGMA foreign_keys = ON;');
      }
    }
    await db.execute(PANTRY_STOCK_MOVEMENTS_COOKING_UNIQUE_INDEX);

    // Version 18: Optional negativen Bestand unterstützen (harte SQL >=0-Prüfung entfernen, App-Logik prüft Einstellung).
    const pantryTableSqlRes = await db.query(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pantry_items';",
    );
    const pantryTableSql = String(
      ((pantryTableSqlRes.values ?? [])[0] as { sql?: string } | undefined)?.sql ?? '',
    );
    if (/quantity\s*>=\s*0/i.test(pantryTableSql)) {
      await db.execute('PRAGMA foreign_keys = OFF;');
      const hasTxSupport = typeof db.beginTransaction === 'function';
      try {
        if (hasTxSupport) {
          await db.beginTransaction();
        }
        await db.execute('DROP INDEX IF EXISTS idx_pantry_items_normalized_name;');
        await db.execute('DROP INDEX IF EXISTS idx_pantry_items_location;');
        await db.execute('DROP TABLE IF EXISTS pantry_items_v18;');
        await db.execute(`
          CREATE TABLE pantry_items_v18 (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL CHECK (length(trim(name)) > 0),
            normalized_name TEXT NOT NULL,
            quantity REAL,
            unit TEXT NOT NULL DEFAULT '',
            storage_location_id TEXT,
            product_photo_id TEXT,
            best_before_date TEXT,
            brand TEXT NOT NULL DEFAULT '',
            barcode TEXT NOT NULL DEFAULT '',
            purchase_price REAL CHECK (purchase_price IS NULL OR purchase_price >= 0),
            last_purchased_at TEXT,
            applied_movement_ids_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (storage_location_id)
              REFERENCES storage_locations(id) ON DELETE SET NULL,
            FOREIGN KEY (product_photo_id)
              REFERENCES media_assets(id) ON DELETE SET NULL
          );
        `);
        await db.execute(`
          INSERT INTO pantry_items_v18 (
            id, name, normalized_name, quantity, unit, storage_location_id,
            product_photo_id, best_before_date, brand, barcode, purchase_price,
            last_purchased_at, applied_movement_ids_json, created_at, updated_at
          )
          SELECT
            id, name, normalized_name, quantity, unit, storage_location_id,
            product_photo_id, best_before_date, brand, barcode, purchase_price,
            last_purchased_at, applied_movement_ids_json, created_at, updated_at
          FROM pantry_items;
        `);
        await db.execute('DROP TABLE pantry_items;');
        await db.execute('ALTER TABLE pantry_items_v18 RENAME TO pantry_items;');
        await db.execute(PANTRY_ITEMS_NAME_INDEX);
        await db.execute(PANTRY_ITEMS_LOCATION_INDEX);

        if (hasTxSupport) {
          await db.commitTransaction();
        }
      } catch (error) {
        if (hasTxSupport) {
          await db.rollbackTransaction();
        }
        throw error;
      } finally {
        await db.execute('PRAGMA foreign_keys = ON;');
      }
    }

    // Version 20: Vorratsartikel um Produkt-ID, Kategorie, Zutaten, Allergene, Nährwerte & Quellenangabe erweitern.
    const pantryV20ColsRes = await db.query('PRAGMA table_info(pantry_items);');
    const pantryV20ColNames = new Set(
      ((pantryV20ColsRes.values ?? []) as { name?: string }[])
        .map(col => col.name)
        .filter(Boolean),
    );
    if (pantryV20ColNames.size > 0) {
      if (!pantryV20ColNames.has('product_id')) {
        await db.execute('ALTER TABLE pantry_items ADD COLUMN product_id TEXT;');
      }
      if (!pantryV20ColNames.has('category')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN category TEXT NOT NULL DEFAULT '';");
      }
      if (!pantryV20ColNames.has('ingredients_text')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN ingredients_text TEXT NOT NULL DEFAULT '';");
      }
      if (!pantryV20ColNames.has('allergens_json')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN allergens_json TEXT NOT NULL DEFAULT '[]';");
      }
      if (!pantryV20ColNames.has('nutriments_json')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN nutriments_json TEXT NOT NULL DEFAULT '{}';");
      }
      if (!pantryV20ColNames.has('source_attribution')) {
        await db.execute("ALTER TABLE pantry_items ADD COLUMN source_attribution TEXT NOT NULL DEFAULT '';");
      }
      await db.execute(PANTRY_ITEMS_BARCODE_INDEX);
      await db.execute(PANTRY_ITEMS_PRODUCT_ID_INDEX);
    }

    // Der normale createConnection-Pfad setzt die Version über den
    // SQLite-Upgrade-Mechanismus. Bei einer wiederverwendeten Verbindung
    // muss die erfolgreiche Schema-Vorbereitung sie selbst nachziehen.
    // Der Teilnehmer-Backfill gehört ausschließlich zum Upgrade
    // auf Version 6. Spätere Migrationen dürfen manuell angepasste
    // Teilnehmerlisten nicht erneut verändern.
    if (currentVersion < 6) {
      await db.execute(PLANNED_ITEM_ATTENDEES_BACKFILL);
    }

    const appliedVersionCheck = await db.query(
      'SELECT version FROM schema_migrations WHERE version <= 18;',
    );
    const appliedVersions = new Set(
      ((appliedVersionCheck.values ?? []) as { version?: number }[]).map(row =>
        Number(row.version),
      ),
    );
    const hasV15Migration = appliedVersions.has(15);
    const hasV17Migration = appliedVersions.has(17);
    const hasV18Migration = appliedVersions.has(18);
    const hasPriorSchemaHistory =
      (currentVersion > 0 && currentVersion < DATABASE_VERSION) ||
      Array.from(appliedVersions).some(v => v >= 5 && v < 18);

    if (!hasV15Migration) {
      const seedNow = new Date().toISOString();
      for (const mealType of DEFAULT_SEEDED_MEAL_TYPES) {
        await db.run(
          `INSERT OR IGNORE INTO meal_types (
            id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            mealType.id,
            mealType.name,
            mealType.sort_order,
            mealType.is_active ? 1 : 0,
            mealType.is_system ? 1 : 0,
            seedNow,
            seedNow,
          ],
        );
      }

      for (const slot of DEFAULT_SEEDED_MEAL_SLOTS) {
        await db.run(
          `INSERT OR IGNORE INTO meal_slots (
            id, meal_type_id, name, slot_key, preferred_category_key,
            sort_order, is_active, is_system, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            slot.id,
            slot.meal_type_id,
            slot.name,
            slot.slot_key,
            slot.preferred_category_key,
            slot.sort_order,
            slot.is_active ? 1 : 0,
            slot.is_system ? 1 : 0,
            seedNow,
            seedNow,
          ],
        );
      }

      if (plannedColNames.size > 0 && cookingEventColNames.size > 0) {
        await db.execute(`
          UPDATE cooking_events
          SET
            meal_type_id = COALESCE(
              meal_type_id,
              (SELECT p.meal_type_id FROM planned_items p WHERE p.id = cooking_events.planned_item_id)
            ),
            meal_slot_id = COALESCE(
              meal_slot_id,
              (SELECT p.meal_slot_id FROM planned_items p WHERE p.id = cooking_events.planned_item_id)
            ),
            meal_type_name = CASE
              WHEN trim(meal_type_name) = '' AND planned_item_id IS NOT NULL THEN 'Abendessen'
              ELSE meal_type_name
            END,
            meal_slot_name = CASE
              WHEN trim(meal_slot_name) = '' AND planned_item_id IS NOT NULL THEN
                CASE (SELECT p.slot FROM planned_items p WHERE p.id = cooking_events.planned_item_id)
                  WHEN 'soup' THEN 'Suppe'
                  WHEN 'side' THEN 'Beilage'
                  WHEN 'main' THEN 'Hauptgericht'
                  ELSE 'Gericht'
                END
              ELSE meal_slot_name
            END
          WHERE planned_item_id IS NOT NULL
            AND (
              meal_type_id IS NULL
              OR meal_slot_id IS NULL
              OR trim(meal_type_name) = ''
              OR trim(meal_slot_name) = ''
            );
        `);
      }
    }

    if (!hasV17Migration) {
      await this.migrateRecipeCategoriesV17(db);
    }

    if (!hasV18Migration) {
      const settingsNow = new Date().toISOString();
      const isFreshInstall = !hasPriorSchemaHistory;
      const defaultDeductionSettings = isFreshInstall
        ? {
            enabled: true,
            confirmedAt: settingsNow,
            allowNegativeStock: false,
            showCompactSummary: true,
          }
        : {
            enabled: false,
            confirmedAt: null,
            allowNegativeStock: false,
            showCompactSummary: true,
          };

      await db.run(
        `INSERT OR IGNORE INTO app_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)`,
        [
          'pantry_cooking_deduction_settings',
          JSON.stringify(defaultDeductionSettings),
          settingsNow,
        ],
      );
    }

    if (currentVersion < DATABASE_VERSION) {
      // Bei wiederverwendeten Verbindungen wird der Plugin-Upgrade-Hook
      // möglicherweise nicht erneut ausgeführt. Deshalb hier nachziehen.
      await db.execute(
        `PRAGMA user_version = ${DATABASE_VERSION};`
      );
    }

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [8, 'Add archived recipes', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [9, 'Distinguish cooked and auto-archived events', new Date().toISOString()]
    );

    const verifiedVersion = await this.readUserVersion(db);

    if (verifiedVersion !== DATABASE_VERSION) {
      throw new Error(
        `Die Datenbankmigration konnte nicht bestätigt werden. ` +
        `Erwartet: ${DATABASE_VERSION}, vorhanden: ${verifiedVersion}.`
      );
    }

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [5, 'Add individual planned item attendees', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [6, 'Add cooking history events', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [7, 'Add weekly shuffle confirmations', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [10, 'Add pantry items, storage locations, and app settings', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [11, 'Add weekly plan templates', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [12, 'Add decentralized sync foundation, devices, outbox, tombstones, and timers', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [13, 'Extend shared timers with start, target finish, pause timestamps, and creator device', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [14, 'Add family shopping list items and category ordering', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [15, 'Add flexible meal types, dish slots, day skips, and non-destructive slot migration', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [16, 'Add shopping purchase status, pantry stock transfer, purchase history, and stock movements', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [17, 'Add custom recipe categories, category references, and merge tracking', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [18, 'Add cooking pantry consumption tracking, ingredient pantry links, and deduction settings', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [19, 'Add optional cooking note to cooking events', new Date().toISOString()]
    );

    await db.run(
      `INSERT OR IGNORE INTO schema_migrations
       (version, name, applied_at) VALUES (?, ?, ?)`,
      [20, 'Add product catalog, scan history cache, and pantry product metadata links', new Date().toISOString()]
    );
  }

  private async migrateRecipeCategoriesV17(
    db: ISQLiteDBConnection,
  ): Promise<void> {
    const seedNow = new Date().toISOString();
    for (const category of DEFAULT_SEEDED_RECIPE_CATEGORIES) {
      await db.run(
        `INSERT OR IGNORE INTO recipe_categories (
          id, name, normalized_name, color, icon, sort_order, is_system, system_key, archived_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          category.id,
          category.name,
          category.normalized_name,
          category.color,
          category.icon,
          category.sort_order,
          category.is_system ? 1 : 0,
          category.system_key,
          seedNow,
          seedNow,
        ],
      );
    }

    const existingCatsRes = await db.query(
      'SELECT id, name, normalized_name, sort_order FROM recipe_categories;',
    );
    const categoriesByNormalized = new Map<string, { id: string; name: string }>();
    let maxSortOrder = 30;

    for (const row of (existingCatsRes.values ?? []) as {
      id: string;
      name: string;
      normalized_name: string;
      sort_order?: number;
    }[]) {
      const normalized = row.normalized_name || normalizeCategoryNameForMatch(row.name);
      categoriesByNormalized.set(normalized, { id: row.id, name: row.name });
      maxSortOrder = Math.max(maxSortOrder, Number(row.sort_order ?? 0));
    }

    const recipesRes = await db.query(
      'SELECT id, category, category_id, category_ids_json FROM recipes;',
    );
    const customPaletteOffset = 3;

    for (const row of (recipesRes.values ?? []) as {
      id: string;
      category?: string | null;
      category_id?: string | null;
      category_ids_json?: string | null;
    }[]) {
      const existingIds = parseCategoryIdsJson(row.category_ids_json);
      if (existingIds.length > 0 || (row.category_id && row.category_id.trim())) {
        continue;
      }

      const rawCategory = (row.category ?? '').trim();
      if (!rawCategory || getRecipeCategoryGroupKey(rawCategory) === 'none') {
        continue;
      }

      const standardId = getStandardCategoryIdForText(rawCategory);
      let resolvedIds: string[] = [];
      let primaryName = rawCategory;

      if (standardId) {
        resolvedIds = [standardId];
        const stdDef = DEFAULT_SEEDED_RECIPE_CATEGORIES.find(item => item.id === standardId);
        if (stdDef) primaryName = stdDef.name;
      } else {
        const parts = rawCategory
          .split(',')
          .map(part => part.trim())
          .filter(Boolean);
        const tokens = parts.length > 1 ? parts : [rawCategory];

        for (const token of tokens) {
          const tokenGroup = getRecipeCategoryGroupKey(token);
          if (tokenGroup === 'none') continue;
          const tokenStdId = getStandardCategoryIdForText(token);
          if (tokenStdId) {
            if (!resolvedIds.includes(tokenStdId)) {
              resolvedIds.push(tokenStdId);
            }
            continue;
          }

          const normalized = normalizeCategoryNameForMatch(token);
          if (!normalized) continue;
          let existing = categoriesByNormalized.get(normalized);
          if (!existing) {
            maxSortOrder += 10;
            const customId = deriveLegacyCategoryUuid(normalized);
            const paletteTone =
              RECIPE_CATEGORY_COLORS[
                (customPaletteOffset + categoriesByNormalized.size) %
                  RECIPE_CATEGORY_COLORS.length
              ].key;
            await db.run(
              `INSERT OR IGNORE INTO recipe_categories (
                id, name, normalized_name, color, icon, sort_order, is_system, system_key, archived_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, '', ?, 0, NULL, NULL, ?, ?)`,
              [customId, token, normalized, paletteTone, maxSortOrder, seedNow, seedNow],
            );
            existing = { id: customId, name: token };
            categoriesByNormalized.set(normalized, existing);
          }
          if (!resolvedIds.includes(existing.id)) {
            resolvedIds.push(existing.id);
          }
        }
      }

      if (resolvedIds.length > 0) {
        const primaryId = resolvedIds[0];
        await db.run(
          `UPDATE recipes
           SET category_id = ?, category_ids_json = ?, category = CASE WHEN trim(category) = '' THEN ? ELSE category END
           WHERE id = ?;`,
          [primaryId, JSON.stringify(resolvedIds), primaryName, row.id],
        );
      }
    }
  }

  public async runSchemaMigration(db: ISQLiteDBConnection): Promise<void> {
    await this.prepareSchema(db);
  }

  public async getDatabase(): Promise<ISQLiteDBConnection> {
    await this.initDatabase();

    if (!this.db) {
      throw new Error('Die Rezeptdatenbank ist nicht geöffnet.');
    }

    return this.db;
  }

  public async closeDatabase(): Promise<void> {
    // Eine bereits laufende Initialisierung zuerst abwarten.
    const pendingInitialization = this.initPromise;

    if (pendingInitialization) {
      try {
        await pendingInitialization;
      } catch (error) {
        // Auch nach fehlgeschlagener Initialisierung eine eventuell
        // teilweise geöffnete Verbindung zu schließen versuchen.
        console.warn(
          'Datenbankinitialisierung fehlgeschlagen; Verbindung wird trotzdem geschlossen:',
          error,
        );
      }
    }

    if (this.isWebRuntime()) {
      if (this.db) {
        await this.db.close();
        this.db = null;
      }
      return;
    }

    const exists = await this.sqlite.isConnection(
      DATABASE_NAME,
      false
    );

    if (exists.result === true) {
      await this.sqlite.closeConnection(DATABASE_NAME, false);
    }

    this.db = null;
  }
}
