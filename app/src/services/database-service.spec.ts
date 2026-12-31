import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    isDBOpen: vi.fn(),
    open: vi.fn(),
    execute: vi.fn(),
    run: vi.fn(),
    query: vi.fn(),
  },
  sqlite: {
    isInConfigEncryption: vi.fn(),
    isSecretStored: vi.fn(),
    isDatabase: vi.fn(),
    setEncryptionSecret: vi.fn(),
    isConnection: vi.fn(),
    createConnection: vi.fn(),
    retrieveConnection: vi.fn(),
    addUpgradeStatement: vi.fn(),
    closeConnection: vi.fn(),
  },
  state: {
    userVersion: 8,
    hasArchivedAt: true,
    hasCompletionType: false,
    hasNote: false,
    hasPlainSha256: false,
    hasExtendedTimerColumns: false,
  },
}));

vi.mock('@capacitor-community/sqlite', () => ({
  CapacitorSQLite: {},
  SQLiteConnection: vi.fn(function SQLiteConnectionMock() {
    return mocks.sqlite;
  }),
}));

let service: import('./database-service').DatabaseService;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();

  mocks.state.userVersion = 8;
  mocks.state.hasArchivedAt = true;
  mocks.state.hasCompletionType = false;
  mocks.state.hasNote = false;
  mocks.state.hasPlainSha256 = false;
  mocks.state.hasExtendedTimerColumns = false;

  const { DatabaseService } = await import('./database-service');
  service = DatabaseService.getInstance();

  mocks.sqlite.isInConfigEncryption.mockResolvedValue({ result: true });
  mocks.sqlite.isSecretStored.mockResolvedValue({ result: true });
  mocks.sqlite.isDatabase.mockResolvedValue({ result: false });
  mocks.sqlite.setEncryptionSecret.mockResolvedValue(undefined);
  mocks.sqlite.isConnection.mockResolvedValue({ result: false });
  mocks.sqlite.createConnection.mockResolvedValue(mocks.db);
  mocks.sqlite.addUpgradeStatement.mockResolvedValue(undefined);

  mocks.db.isDBOpen.mockResolvedValue({ result: false });
  mocks.db.open.mockResolvedValue(undefined);
  mocks.db.execute.mockImplementation(async (statement: string) => {
    const versionMatch = statement.match(
      /PRAGMA\s+user_version\s*=\s*(\d+)/i
    );

    if (versionMatch) {
      mocks.state.userVersion = Number(versionMatch[1]);
    }

    if (/ALTER TABLE recipes ADD COLUMN archived_at/i.test(statement)) {
      mocks.state.hasArchivedAt = true;
    }

    if (/ALTER TABLE cooking_events ADD COLUMN completion_type/i.test(statement)) {
      mocks.state.hasCompletionType = true;
    }

    if (/ALTER TABLE cooking_events ADD COLUMN note/i.test(statement)) {
      mocks.state.hasNote = true;
    }

    if (/ALTER TABLE media_assets ADD COLUMN plain_sha256/i.test(statement)) {
      mocks.state.hasPlainSha256 = true;
    }

    if (/ALTER TABLE shared_timers ADD COLUMN started_at/i.test(statement)) {
      mocks.state.hasExtendedTimerColumns = true;
    }

    return { changes: { changes: 0 } };
  });

  mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });

  mocks.db.query.mockImplementation(async (statement: string) => {
    if (/PRAGMA\s+user_version/i.test(statement)) {
      return {
        values: [{ user_version: mocks.state.userVersion }],
      };
    }

    if (/PRAGMA\s+table_info\s*\(\s*recipes\s*\)/i.test(statement)) {
      return {
        values: [
          { name: 'id' },
          { name: 'name' },
          ...(mocks.state.hasArchivedAt
            ? [{ name: 'archived_at' }]
            : []),
        ],
      };
    }

    if (/PRAGMA\s+table_info\s*\(\s*cooking_events\s*\)/i.test(statement)) {
      return {
        values: [
          { name: 'id' },
          { name: 'recipe_id' },
          ...(mocks.state.hasCompletionType
            ? [{ name: 'completion_type' }]
            : []),
          ...(mocks.state.hasNote
            ? [{ name: 'note' }]
            : []),
        ],
      };
    }

    if (/PRAGMA\s+table_info\s*\(\s*media_assets\s*\)/i.test(statement)) {
      return {
        values: [
          { name: 'id' },
          { name: 'sha256' },
          ...(mocks.state.hasPlainSha256
            ? [{ name: 'plain_sha256' }]
            : []),
        ],
      };
    }

    if (/PRAGMA\s+table_info\s*\(\s*shared_timers\s*\)/i.test(statement)) {
      return {
        values: [
          { name: 'id' },
          { name: 'title' },
          ...(mocks.state.hasExtendedTimerColumns
            ? [
                { name: 'started_at' },
                { name: 'target_finished_at' },
                { name: 'paused_at' },
                { name: 'completed_at' },
                { name: 'completion_source' },
                { name: 'created_by_device_id' },
              ]
            : []),
        ],
      };
    }

    return { values: [] };
  });
});

describe('DatabaseService – Migration Version 10', () => {
  it('registriert das Upgrade vor dem Verbindungsaufbau', async () => {
    await service.getDatabase();

    const [name, upgrades] =
      mocks.sqlite.addUpgradeStatement.mock.calls[0] as unknown as [
        string,
        { toVersion: number; statements: string[] }[],
      ];

    expect(name).toBe('familienkochbuch');
    expect(upgrades[0].toVersion).toBe(2);
    expect(upgrades[0].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS media_assets',
    );
    expect(upgrades).toHaveLength(17);
    expect(upgrades[1].toVersion).toBe(3);
    expect(upgrades[1].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS family_members',
    );
    expect(upgrades[1].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS member_recipe_preferences',
    );
    expect(upgrades[2].toVersion).toBe(4);
    expect(upgrades[2].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS weekly_plans',
    );
    expect(upgrades[2].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS weekly_plan_days',
    );
    expect(upgrades[2].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS weekly_plan_attendees',
    );
    expect(upgrades[2].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS planned_items',
    );
    expect(upgrades[3].toVersion).toBe(5);
    expect(upgrades[3].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS planned_item_attendees',
    );
    expect(upgrades[3].statements.join('\n')).toContain(
      'idx_planned_item_attendees_item',
    );
    expect(upgrades[3].statements.join('\n')).toContain(
      'INSERT OR IGNORE INTO planned_item_attendees',
    );
    expect(upgrades[4].toVersion).toBe(6);
    expect(upgrades[4].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS cooking_events',
    );
    expect(upgrades[4].statements.join('\n')).toContain(
      'idx_cooking_events_recipe_cooked_at',
    );
    expect(upgrades[4].statements.join('\n')).toContain(
      'idx_cooking_events_planned_item',
    );
    expect(upgrades[5].toVersion).toBe(7);
    expect(upgrades[5].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS weekly_shuffle_confirmations',
    );
    expect(upgrades[6].toVersion).toBe(10);
    expect(upgrades[6].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS storage_locations',
    );
    expect(upgrades[6].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS pantry_items',
    );
    expect(upgrades[6].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS app_settings',
    );
    expect(upgrades[7].toVersion).toBe(11);
    expect(upgrades[7].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS week_templates',
    );
    expect(upgrades[7].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS week_template_items',
    );
    expect(upgrades[8].toVersion).toBe(12);
    expect(upgrades[8].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS sync_outbox',
    );
    expect(upgrades[8].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS shared_timers',
    );
    expect(upgrades[9].toVersion).toBe(13);
    expect(upgrades[9].statements.join('\n')).not.toContain(
      'ALTER TABLE shared_timers ADD COLUMN started_at',
    );
    expect(upgrades[9].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS shared_timers',
    );
    expect(upgrades[10].toVersion).toBe(14);
    expect(upgrades[10].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS shopping_items',
    );
    expect(upgrades[10].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS shopping_category_orders',
    );
    expect(upgrades[11].toVersion).toBe(15);
    expect(upgrades[11].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS meal_types',
    );
    expect(upgrades[11].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS meal_slots',
    );
    expect(upgrades[11].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS meal_day_skips',
    );
    expect(upgrades[12].toVersion).toBe(16);
    expect(upgrades[12].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS shopping_purchases',
    );
    expect(upgrades[12].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS pantry_stock_movements',
    );
    expect(upgrades[13].toVersion).toBe(17);
    expect(upgrades[13].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS recipe_categories',
    );
    expect(upgrades[13].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS recipe_category_merges',
    );
    expect(upgrades[14].toVersion).toBe(18);
    expect(upgrades[14].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS cooking_pantry_consumptions',
    );
    expect(upgrades[15].toVersion).toBe(19);
    expect(upgrades[15].statements.length).toBeGreaterThan(0);
    expect(upgrades[15].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS cooking_events',
    );
    expect(upgrades[16].toVersion).toBe(20);
    expect(upgrades[16].statements.join('\n')).toContain(
      'CREATE TABLE IF NOT EXISTS product_catalog',
    );

    expect(
      mocks.sqlite.addUpgradeStatement.mock.invocationCallOrder[0],
    ).toBeLessThan(
      mocks.sqlite.createConnection.mock.invocationCallOrder[0],
    );

    expect(mocks.sqlite.createConnection).toHaveBeenCalledWith(
      'familienkochbuch',
      true,
      'secret',
      20,
      false,
    );
  });

  it('stellt die Medientabelle im allgemeinen Schema sicher', async () => {
    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS media_assets'),
    );
  });

  it('stellt die Familientabellen im allgemeinen Schema sicher', async () => {
    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS family_members'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS member_recipe_preferences'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_member_recipe_preferences_recipe_id'),
    );
  });

  it('trägt Version 2 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [2, 'Add media assets', expect.any(String)],
    );
  });

  it('stellt die Wochenplantabellen im allgemeinen Schema sicher', async () => {
    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS weekly_plans'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS weekly_plan_days'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS weekly_plan_attendees'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS planned_items'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_planned_items_active_slot'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS planned_item_attendees'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_planned_item_attendees_item'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS cooking_events'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_cooking_events_recipe_cooked_at'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_cooking_events_planned_item'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining(
        'CREATE TABLE IF NOT EXISTS weekly_shuffle_confirmations',
      ),
    );
  });

  it('trägt Version 3 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [3, 'Add family members and recipe preferences', expect.any(String)],
    );
  });

  it('trägt Version 4 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [4, 'Add weekly plans and daily attendees', expect.any(String)],
    );
  });

  it('trägt Version 5 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [5, 'Add individual planned item attendees', expect.any(String)],
    );
  });

  it('trägt Version 6 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [6, 'Add cooking history events', expect.any(String)],
    );
  });

  it('trägt Version 7 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [7, 'Add weekly shuffle confirmations', expect.any(String)],
    );
  });

  it('trägt Version 8 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [8, 'Add archived recipes', expect.any(String)],
    );
  });

  it('trägt Version 9, Version 10 und Version 11 in schema_migrations ein', async () => {
    await service.getDatabase();

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [9, 'Distinguish cooked and auto-archived events', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [10, 'Add pantry items, storage locations, and app settings', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [11, 'Add weekly plan templates', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [12, 'Add decentralized sync foundation, devices, outbox, tombstones, and timers', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [13, 'Extend shared timers with start, target finish, pause timestamps, and creator device', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [14, 'Add family shopping list items and category ordering', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [15, 'Add flexible meal types, dish slots, day skips, and non-destructive slot migration', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [16, 'Add shopping purchase status, pantry stock transfer, purchase history, and stock movements', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [17, 'Add custom recipe categories, category references, and merge tracking', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [18, 'Add cooking pantry consumption tracking, ingredient pantry links, and deduction settings', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [19, 'Add optional cooking note to cooking events', expect.any(String)],
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO schema_migrations'),
      [20, 'Add product catalog, scan history cache, and pantry product metadata links', expect.any(String)],
    );
  });

  it('stellt Vorrats-, Lagerort- und Einstellungstabellen im allgemeinen Schema sicher', async () => {
    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS storage_locations'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS pantry_items'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS app_settings'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('idx_cooking_events_cooked_at'),
    );
  });

  it('ergänzt completion_type bei einer bestehenden Version-8-Datenbank', async () => {
    mocks.state.userVersion = 8;
    mocks.state.hasArchivedAt = true;
    mocks.state.hasCompletionType = false;

    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      "ALTER TABLE cooking_events ADD COLUMN completion_type TEXT NOT NULL DEFAULT 'cooked' CHECK (completion_type IN ('cooked', 'auto_archived'));",
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      "ALTER TABLE cooking_events ADD COLUMN note TEXT NOT NULL DEFAULT '';",
    );

    expect(mocks.db.execute).toHaveBeenCalledWith(
      'PRAGMA user_version = 20;',
    );

    expect(mocks.db.execute).not.toHaveBeenCalledWith(
      'ALTER TABLE recipes ADD COLUMN archived_at TEXT;',
    );
  });

  it('ergänzt Archiv- und Abschlussfelder bei einer bestehenden Version-7-Datenbank', async () => {
    mocks.state.userVersion = 7;
    mocks.state.hasArchivedAt = false;
    mocks.state.hasCompletionType = false;

    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      'ALTER TABLE recipes ADD COLUMN archived_at TEXT;',
    );

    expect(mocks.db.execute).toHaveBeenCalledWith(
      "ALTER TABLE cooking_events ADD COLUMN completion_type TEXT NOT NULL DEFAULT 'cooked' CHECK (completion_type IN ('cooked', 'auto_archived'));",
    );

    expect(mocks.db.execute).toHaveBeenCalledWith(
      'PRAGMA user_version = 20;',
    );
  });

  it('ergänzt erweiterte Timer-Spalten bei einer bestehenden Version-12-Datenbank', async () => {
    mocks.state.userVersion = 12;
    mocks.state.hasArchivedAt = true;
    mocks.state.hasCompletionType = true;
    mocks.state.hasPlainSha256 = true;
    mocks.state.hasExtendedTimerColumns = false;

    await service.getDatabase();

    expect(mocks.db.execute).toHaveBeenCalledWith(
      "ALTER TABLE shared_timers ADD COLUMN started_at TEXT NOT NULL DEFAULT '';",
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'ALTER TABLE shared_timers ADD COLUMN target_finished_at TEXT;',
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'ALTER TABLE shared_timers ADD COLUMN paused_at TEXT;',
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'ALTER TABLE shared_timers ADD COLUMN completed_at TEXT;',
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'PRAGMA user_version = 20;',
    );
  });

  it('öffnet keine Verbindung bei fehlgeschlagener Registrierung', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.sqlite.addUpgradeStatement.mockRejectedValueOnce(
      new Error('Registrierung fehlgeschlagen'),
    );

    await expect(service.getDatabase()).rejects.toThrow(
      'Registrierung fehlgeschlagen',
    );

    expect(mocks.sqlite.createConnection).not.toHaveBeenCalled();
  });

  it('aktualisiert user_version bei einer wiederverwendeten Version-5-Verbindung', async () => {
    mocks.sqlite.isConnection.mockResolvedValue({ result: true });
    mocks.sqlite.retrieveConnection.mockResolvedValue(mocks.db);
    mocks.db.isDBOpen.mockResolvedValue({ result: true });

    mocks.state.userVersion = 5;
    mocks.state.hasArchivedAt = false;

    await service.getDatabase();

    expect(mocks.sqlite.retrieveConnection).toHaveBeenCalledWith(
      'familienkochbuch',
      false,
    );

    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO planned_item_attendees'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS cooking_events'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining(
        'CREATE TABLE IF NOT EXISTS weekly_shuffle_confirmations',
      ),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'PRAGMA user_version = 20;',
    );

    expect(mocks.db.query).toHaveBeenCalledTimes(18);
  });

  it('wiederholt den Teilnehmer-Backfill beim Upgrade von Version 6 nicht', async () => {
    mocks.sqlite.isConnection.mockResolvedValue({ result: true });
    mocks.sqlite.retrieveConnection.mockResolvedValue(mocks.db);
    mocks.db.isDBOpen.mockResolvedValue({ result: true });

    mocks.state.userVersion = 6;
    mocks.state.hasArchivedAt = false;

    await service.getDatabase();

    expect(mocks.db.execute).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO planned_item_attendees'),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      expect.stringContaining(
        'CREATE TABLE IF NOT EXISTS weekly_shuffle_confirmations',
      ),
    );
    expect(mocks.db.execute).toHaveBeenCalledWith(
      'PRAGMA user_version = 20;',
    );
    expect(mocks.db.query).toHaveBeenCalledTimes(18);
  });

  it('verändert keine Datenbank mit einer unbekannten neueren Version', async () => {
    mocks.sqlite.isConnection.mockResolvedValue({ result: true });
    mocks.sqlite.retrieveConnection.mockResolvedValue(mocks.db);
    mocks.db.isDBOpen.mockResolvedValue({ result: true });

    mocks.state.userVersion = 21;

    await expect(service.getDatabase()).rejects.toThrow(
      'neuer als die unterstützte Version',
    );

    expect(mocks.db.execute).not.toHaveBeenCalled();
    expect(mocks.db.run).not.toHaveBeenCalled();
  });

  it('führt alle nativen addUpgradeStatement-Blöcke (v0 → v20) fehlerfrei in echtem SQLite aus', async () => {
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const sqliteDb = new SQL.Database();

    await service.getDatabase();
    const [, upgrades] =
      mocks.sqlite.addUpgradeStatement.mock.calls[0] as unknown as [
        string,
        { toVersion: number; statements: string[] }[],
      ];

    const sorted = [...upgrades].sort((a, b) => a.toVersion - b.toVersion);
    for (const entry of sorted) {
      // Spiegelt UtilsUpgrade.java: leere statements-Arrays brechen auf Android sofort ab.
      expect(entry.statements.length).toBeGreaterThan(0);
      for (const stmt of entry.statements) {
        sqliteDb.exec(stmt);
      }
      sqliteDb.exec(`PRAGMA user_version = ${entry.toVersion};`);
    }

    const versionRes = sqliteDb.exec('PRAGMA user_version;');
    expect(versionRes[0]?.values[0]?.[0]).toBe(20);

    const timerCols = sqliteDb
      .exec('PRAGMA table_info(shared_timers);')[0]
      ?.values.map(row => row[1]);
    expect(timerCols).toContain('started_at');
    expect(timerCols).toContain('target_finished_at');
    expect(timerCols).toContain('paused_at');
    expect(timerCols).toContain('completed_at');
    expect(timerCols).toContain('completion_source');
    expect(timerCols).toContain('created_by_device_id');

    sqliteDb.close();
  });

});
