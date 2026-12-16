import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import { CookingHistoryRepository } from './cooking-history-repository';
import {
  CookingModeService,
  extractStepDurations,
  matchIngredientsForStep,
  scaleRecipeIngredients,
  type CookingModeSession,
} from './cooking-mode-service';
import { DatabaseService } from './database-service';
import { FamilyRepository } from './family-repository';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SharedTimerService } from './shared-timer-service';
import { SyncConflictResolver, type IncomingSyncEvent } from './sync-conflict-resolver';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { makeUuid } from './uuid';

function createInMemoryMediaBridge(): BackupMediaBridge {
  const store = new Map<string, { mimeType: string; base64Data: string; byteSize: number }>();
  return {
    async readMedia(mediaId) {
      return store.get(mediaId) ?? null;
    },
    async storeNewMedia(mimeType, base64Data) {
      const id = makeUuid();
      const raw = Buffer.from(base64Data, 'base64');
      store.set(id, { mimeType, base64Data, byteSize: raw.byteLength });
      return {
        mediaId: id,
        relativePath: `media/${id}.fkm`,
        mimeType,
        byteSize: raw.byteLength,
        sha256: 'c'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
  };
}

describe('Interaktiver Schritt-für-Schritt-Kochmodus (PROMPT 17 / DB v19)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  async function initFreshDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return db;
  }

  async function readOutboxEvents(db: TestSqlJsConnection): Promise<IncomingSyncEvent[]> {
    const res = await db.query(
      `SELECT event_id, origin_device_id, origin_seq, hlc_ts,
              entity_type, entity_id, operation, version, payload_json
       FROM sync_outbox
       ORDER BY seq ASC`,
    );
    return ((res.values ?? []) as Array<Record<string, unknown>>).map(row => ({
      event_id: String(row.event_id),
      origin_device_id: String(row.origin_device_id),
      origin_seq: Number(row.origin_seq),
      hlc_ts: String(row.hlc_ts),
      entity_type: row.entity_type as IncomingSyncEvent['entity_type'],
      entity_id: String(row.entity_id),
      operation: row.operation as IncomingSyncEvent['operation'],
      version: Number(row.version),
      payload_json: String(row.payload_json),
    }));
  }

  it('1. erkennt deutsche Zeitangaben zuverlässig in Zubereitungsschritten', () => {
    const hints1 = extractStepDurations('Kartoffeln 20 Minuten kochen.');
    expect(hints1).toHaveLength(1);
    expect(hints1[0].durationMs).toBe(20 * 60 * 1000);
    expect(hints1[0].label).toBe('20 Min.');

    const hints2 = extractStepDurations('Im Ofen 15–20 Min. goldbraun überbacken, danach 45 Sek. ruhen lassen.');
    expect(hints2.map(h => h.durationMs)).toEqual([15 * 60 * 1000, 45 * 1000]);

    const hints3 = extractStepDurations('Braten 1 Std. 30 Min. schmoren, alternativ 1,5 Std. bei 160 Grad.');
    expect(hints3).toHaveLength(1);
    expect(hints3[0].durationMs).toBe(90 * 60 * 1000);
    expect(hints3[0].label).toBe('1 Std. 30 Min.');

    expect(extractStepDurations('Alles gut vermengen und abschmecken.')).toEqual([]);
  });

  it('2. skaliert und ordnet Rezeptzutaten treffsicher einzelnen Schritten zu (ohne Fehlmatches bei Kurzwörtern)', () => {
    const scaled = scaleRecipeIngredients(
      {
        default_servings: 4,
        ingredients: [
          { name: 'Kartoffeln', quantity: 500, unit: 'g' },
          { name: 'Milch', quantity: 200, unit: 'ml' },
          { name: 'Ei', quantity: 2, unit: 'Stück' },
          { name: 'Zwiebeln (gewürfelt)', quantity: 1, unit: 'Stück' },
          { name: 'Salz', quantity: 1, unit: 'Prise' },
        ],
      },
      6,
    );

    expect(scaled[0].scaledQuantity).toBe(750);
    expect(scaled[0].formattedQuantity).toBe('750 g');
    expect(scaled[1].scaledQuantity).toBe(300);
    expect(scaled[2].scaledQuantity).toBe(3);

    // "schneiden" enthält "ei", darf aber NICHT fälschlich "Ei" zuordnen!
    const step1 = matchIngredientsForStep(
      'Kartoffeln schälen und in gleichmäßige Scheiben schneiden.',
      scaled,
    );
    expect(step1.map(i => i.name)).toEqual(['Kartoffeln']);

    // Plural "Eier", zusammengesetztes Wort "Zwiebelwürfel" und Verb "salzen" werden erkannt
    const step2 = matchIngredientsForStep(
      'Eier mit Milch verquirlen, Zwiebelwürfel unterheben und salzen.',
      scaled,
    );
    expect(step2.map(i => i.name)).toEqual([
      'Milch',
      'Ei',
      'Zwiebeln (gewürfelt)',
      'Salz',
    ]);
  });

  it('3. speichert Kochmodus-Fortschritt dauerhaft in app_settings und überlebt Neustart', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const cookingMode = CookingModeService.getInstance();
    expect(await cookingMode.loadSession(db)).toBeNull();

    const session: CookingModeSession = {
      version: 1,
      recipeId: 'rec-1',
      recipeName: 'Kartoffelauflauf',
      plannedItemId: null,
      mealLabel: 'Abendessen · Hauptgericht',
      servings: 6,
      currentStepIndex: 2,
      completedStepIndices: [0, 1],
      status: 'active',
      stage: 'steps',
      note: 'Etwas Muskat ergänzt',
      cookedByMemberId: null,
      photoMediaId: null,
      startedAt: '2026-12-13T17:00:00.000Z',
      updatedAt: '2026-12-13T17:05:00.000Z',
    };

    const saved = await cookingMode.saveSession(session, db);
    expect(saved.currentStepIndex).toBe(2);
    expect(saved.completedStepIndices).toEqual([0, 1]);

    // Pausierter Zustand bleibt nach App-Neustart erhalten
    await cookingMode.saveSession({ ...saved, status: 'paused', stage: 'completion' }, db);
    const reloaded = await cookingMode.loadSession(db);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.status).toBe('paused');
    expect(reloaded?.stage).toBe('completion');
    expect(reloaded?.servings).toBe(6);
    expect(reloaded?.note).toBe('Etwas Muskat ergänzt');

    await cookingMode.clearSession(db);
    expect(await cookingMode.loadSession(db)).toBeNull();
  });

  it('4. unterstützt mehrere gleichzeitige Schritt-Timer über SharedTimerService', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const recipeId = await recipeRepo.create({
      name: 'Kartoffelauflauf',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 40,
      ingredients: [{ name: 'Kartoffeln', quantity: 800, unit: 'g' }],
      steps: ['Kartoffeln 20 Minuten vorkochen.', 'Im Ofen 25 Minuten überbacken.'],
    });

    const timerService = SharedTimerService.getInstance();
    const t1 = await timerService.createTimer({
      title: 'Kartoffelauflauf: Schritt 1',
      durationMinutes: 20,
      recipeId,
    });
    const t2 = await timerService.createTimer({
      title: 'Kartoffelauflauf: Schritt 2',
      durationMinutes: 25,
      recipeId,
    });

    const active = await timerService.listTimers({ includeFinished: false });
    expect(active.map(t => t.id)).toEqual(expect.arrayContaining([t1.id, t2.id]));
    expect(active.every(t => t.recipe_id === recipeId && t.state === 'running')).toBe(true);
  });

  it('5. migriert v18-Datenbanken zerstörungsfrei auf v19 mit cooking_events.note', async () => {
    const legacyDb = await createRawSqlJsConnection();
    openDbs.push(legacyDb);

    await legacyDb.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT
      );
      CREATE TABLE cooking_events (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, planned_item_id TEXT,
        cooked_at TEXT NOT NULL, servings INTEGER, cooked_by_member_id TEXT, photo_id TEXT,
        completion_type TEXT NOT NULL DEFAULT 'cooked', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 18;
    `);

    const eventId = makeUuid();
    const recId = makeUuid();
    const now = '2026-12-10T18:00:00.000Z';
    await legacyDb.run(
      `INSERT INTO recipes (id, name, category, default_servings, preparation_minutes, cooking_minutes, is_favorite, created_at, updated_at)
       VALUES (?, 'Altes Rezept', 'Hauptgericht', 4, 10, 20, 0, ?, ?)`,
      [recId, now, now],
    );
    await legacyDb.run(
      `INSERT INTO cooking_events (id, recipe_id, cooked_at, servings, completion_type, created_at, updated_at)
       VALUES (?, ?, ?, 4, 'cooked', ?, ?)`,
      [eventId, recId, now, now, now],
    );

    await DatabaseService.getInstance().runSchemaMigration(legacyDb);
    expect((await legacyDb.getVersion()).version).toBe(20);

    const rowRes = await legacyDb.query('SELECT id, note FROM cooking_events WHERE id = ?', [eventId]);
    expect(rowRes.values?.[0]).toEqual({ id: eventId, note: '' });
  });

  it('6. speichert Abschlussbemerkung, Vorratsabbuchung, Backup & LAN-Sync ohne doppelte Abbuchung', async () => {
    const dbA = await initFreshDb();
    const dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const familyRepo = new FamilyRepository();
    const historyRepo = new CookingHistoryRepository();

    const memberId = await familyRepo.create('Lena');
    const potatoId = await pantryRepo.createItem({
      name: 'Kartoffeln',
      quantity: 2,
      unit: 'kg',
      storage_location_id: null,
      best_before_date: null,
    });
    const recipeId = await recipeRepo.create({
      name: 'Kartoffelauflauf',
      description: 'Cremig',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 35,
      ingredients: [{ name: 'Kartoffeln', quantity: 500, unit: 'g' }],
      steps: ['Kartoffeln 20 Minuten kochen.'],
    });
    const fullRecipe = await recipeRepo.getById(recipeId);
    expect(fullRecipe).not.toBeNull();

    // Abschluss für 8 Portionen (= 1000 g Kartoffeln -> Rest 1000 g bzw. 1 kg) mit Bemerkung speichern
    const eventId = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-12-13T18:30:00.000Z',
      servings: 8,
      cookedByMemberId: memberId,
      note: 'Mit extra Käse überbacken',
      pantryDeduction: {
        enabled: true,
        recipe: fullRecipe!,
        mappings: [],
      },
    });

    const history = await historyRepo.getRecentHistory(10);
    expect(history[0].id).toBe(eventId);
    expect(history[0].note).toBe('Mit extra Käse überbacken');
    expect(history[0].servings).toBe(8);
    expect(history[0].cooked_by_member_name).toBe('Lena');

    const pantryItems = await pantryRepo.getAllItems();
    const updatedPantry = pantryItems.find(item => item.id === potatoId);
    const remainingGrams =
      updatedPantry?.unit === 'kg'
        ? (updatedPantry.quantity ?? 0) * 1000
        : (updatedPantry?.quantity ?? 0);
    expect(remainingGrams).toBeCloseTo(1000, 3);

    // Synchronisierung auf Gerät B (idempotent auch bei doppeltem Batch) übernimmt cooking_events.note
    const dbB = await initFreshDb();
    const eventsA = await readOutboxEvents(dbA);
    const resolver = SyncConflictResolver.getInstance();
    await resolver.applyIncomingBatch(eventsA, 'peer-a', dbB);
    await resolver.applyIncomingBatch(eventsA, 'peer-a', dbB);

    const syncedEvent = await dbB.query('SELECT note, servings FROM cooking_events WHERE id = ?', [eventId]);
    expect(syncedEvent.values?.[0]).toEqual({
      note: 'Mit extra Käse überbacken',
      servings: 8,
    });

    // Backup-Export & Wiederherstellung erhält Bemerkung vollständig
    const backupService = new BackupService(createInMemoryMediaBridge());
    const { bytes } = await backupService.exportFullBackup('Familie2026!', {
      iterations: 100_000,
    });
    const dbC = await initFreshDb();
    dbSpy.mockResolvedValue(dbC);
    const analyzed = await backupService.analyzeBackup(bytes, 'Familie2026!');
    await backupService.applyBackupImport(analyzed, { mode: 'full-restore' });
    const restoredEvent = await dbC.query('SELECT note FROM cooking_events WHERE id = ?', [eventId]);
    expect(restoredEvent.values?.[0]?.note).toBe('Mit extra Käse überbacken');
  });
});
