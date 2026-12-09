import { Capacitor } from '@capacitor/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
  type ISQLiteDBConnection,
} from '@capacitor-community/sqlite';
import { WebSQLiteConnection } from './web-sqlite-connection';

const DATABASE_NAME = 'familienkochbuch';
const DATABASE_VERSION = 11;

const MEDIA_ASSETS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY NOT NULL,
    relative_path TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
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

const PLANNED_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS planned_items (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL,
    plan_date TEXT NOT NULL,
    slot TEXT NOT NULL CHECK (slot IN ('soup', 'main', 'side')),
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

const PLANNED_ITEMS_ACTIVE_SLOT_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_planned_items_active_slot
  ON planned_items(plan_date, slot)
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
    cooked_at TEXT NOT NULL,
    servings REAL CHECK (servings IS NULL OR servings > 0),
    cooked_by_member_id TEXT,
    photo_id TEXT,
    completion_type TEXT NOT NULL DEFAULT 'cooked'
      CHECK (completion_type IN ('cooked', 'auto_archived')),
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

const PANTRY_ITEMS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pantry_items (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL,
    quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
    unit TEXT NOT NULL DEFAULT '',
    storage_location_id TEXT,
    product_photo_id TEXT,
    best_before_date TEXT,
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
    slot TEXT NOT NULL CHECK (slot IN ('soup', 'main', 'side')),
    recipe_id TEXT NOT NULL,
    servings REAL NOT NULL CHECK (servings > 0),
    FOREIGN KEY (template_id)
      REFERENCES week_templates(id) ON DELETE CASCADE,
    FOREIGN KEY (recipe_id)
      REFERENCES recipes(id) ON DELETE CASCADE,
    UNIQUE (template_id, day_offset, slot)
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

    const secret = await this.sqlite.isSecretStored();
    if (secret.result !== true) {
      throw new Error('Der vorhandene Datenbankschlüssel fehlt.');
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
        main_photo_id TEXT,
        default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0,
        cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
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
    await db.execute(WEEKLY_PLANS_SCHEMA);
    await db.execute(WEEKLY_PLAN_DAYS_SCHEMA);
    await db.execute(WEEKLY_PLAN_ATTENDEES_SCHEMA);
    await db.execute(PLANNED_ITEMS_SCHEMA);
    await db.execute(PLANNED_ITEMS_DATE_INDEX);
    await db.execute(PLANNED_ITEMS_ACTIVE_SLOT_INDEX);
    await db.execute(PLANNED_ITEM_ATTENDEES_SCHEMA);
    await db.execute(PLANNED_ITEM_ATTENDEES_INDEX);
    await db.execute(COOKING_EVENTS_SCHEMA);
    await db.execute(COOKING_EVENTS_RECIPE_DATE_INDEX);
    await db.execute(COOKING_EVENTS_DATE_INDEX);
    await db.execute(COOKING_EVENTS_PLANNED_ITEM_INDEX);
    await db.execute(WEEKLY_SHUFFLE_CONFIRMATIONS_SCHEMA);
    await db.execute(STORAGE_LOCATIONS_SCHEMA);
    await db.execute(STORAGE_LOCATIONS_PARENT_INDEX);
    await db.execute(PANTRY_ITEMS_SCHEMA);
    await db.execute(PANTRY_ITEMS_NAME_INDEX);
    await db.execute(PANTRY_ITEMS_LOCATION_INDEX);
    await db.execute(APP_SETTINGS_SCHEMA);
    await db.execute(WEEK_TEMPLATES_SCHEMA);
    await db.execute(WEEK_TEMPLATE_ITEMS_SCHEMA);
    await db.execute(WEEK_TEMPLATE_ITEMS_INDEX);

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

    // Der normale createConnection-Pfad setzt die Version über den
    // SQLite-Upgrade-Mechanismus. Bei einer wiederverwendeten Verbindung
    // muss die erfolgreiche Schema-Vorbereitung sie selbst nachziehen.
    // Der Teilnehmer-Backfill gehört ausschließlich zum Upgrade
    // auf Version 6. Spätere Migrationen dürfen manuell angepasste
    // Teilnehmerlisten nicht erneut verändern.
    if (currentVersion < 6) {
      await db.execute(PLANNED_ITEM_ATTENDEES_BACKFILL);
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
