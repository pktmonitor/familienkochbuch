import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import {
  CookingConsumptionService,
  analyzeRecipeCookingConsumption,
  areCookingUnitsCompatible,
} from './cooking-consumption-service';
import { CookingHistoryRepository } from './cooking-history-repository';
import { DatabaseService } from './database-service';
import { MEAL_SLOT_IDS, MEAL_TYPE_IDS } from './meal-config-types';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { scaleIngredientQuantity } from './recipe-scaling';
import { SyncConflictResolver, type IncomingSyncEvent } from './sync-conflict-resolver';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { makeUuid } from './uuid';
import { WeeklyPlanRepository } from './weekly-plan-repository';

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
        sha256: 'b'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
  };
}

describe('Automatischer Vorratsverbrauch beim Kochen (PROMPT 16 / DB v18)', () => {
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

  it('1. unterscheidet Neuinstallation (standardmäßig aktiv) von v17-Upgrade (Bestätigung erforderlich) und erhält Daten', async () => {
    // Neuinstallation
    const freshDb = await initFreshDb();
    const consumptionService = CookingConsumptionService.getInstance();
    const freshSettings = await consumptionService.getSettings(freshDb);
    expect(freshSettings.enabled).toBe(true);
    expect(freshSettings.confirmedAt).not.toBeNull();
    expect(freshSettings.allowNegativeStock).toBe(false);

    // Upgrade von v17
    const upgradedDb = await createRawSqlJsConnection();
    openDbs.push(upgradedDb);
    await upgradedDb.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT
      );
      CREATE TABLE recipe_ingredients (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, name TEXT NOT NULL,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE pantry_items (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL,
        quantity REAL CHECK (quantity IS NULL OR quantity >= 0), unit TEXT NOT NULL DEFAULT '',
        storage_location_id TEXT, product_photo_id TEXT, best_before_date TEXT,
        brand TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '',
        purchase_price REAL, last_purchased_at TEXT, applied_movement_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 17;
    `);
    const now = '2026-12-01T10:00:00.000Z';
    const recId = makeUuid();
    const ingId = makeUuid();
    const panId = makeUuid();
    await upgradedDb.run(
      `INSERT INTO schema_migrations (version, name, applied_at) VALUES (17, 'v17', ?)`,
      [now],
    );
    await upgradedDb.run(
      `INSERT INTO recipes (id, name, category, default_servings, preparation_minutes, cooking_minutes, is_favorite, created_at, updated_at)
       VALUES (?, 'Kartoffelbrei', 'Beilage', 4, 10, 20, 0, ?, ?)`,
      [recId, now, now],
    );
    await upgradedDb.run(
      `INSERT INTO recipe_ingredients (id, recipe_id, name, quantity, unit, position)
       VALUES (?, ?, 'Kartoffeln', 500, 'g', 0)`,
      [ingId, recId],
    );
    await upgradedDb.run(
      `INSERT INTO pantry_items (id, name, normalized_name, quantity, unit, created_at, updated_at)
       VALUES (?, 'Kartoffeln', 'kartoffeln', 2, 'kg', ?, ?)`,
      [panId, now, now],
    );

    await DatabaseService.getInstance().runSchemaMigration(upgradedDb);
    expect((await upgradedDb.getVersion()).version).toBe(20);

    const upgradeSettings = await consumptionService.getSettings(upgradedDb);
    expect(upgradeSettings.enabled).toBe(false);
    expect(upgradeSettings.confirmedAt).toBeNull();

    const confirmed = await consumptionService.confirmAndEnable({}, upgradedDb);
    expect(confirmed.enabled).toBe(true);
    expect(confirmed.confirmedAt).not.toBeNull();

    const ingRes = await upgradedDb.query(
      'SELECT pantry_link_mode, pantry_item_id FROM recipe_ingredients WHERE id = ?',
      [ingId],
    );
    expect(ingRes.values?.[0]).toEqual({
      pantry_link_mode: 'auto',
      pantry_item_id: null,
    });
  });

  it('2. bucht NIEMALS beim Planen, Skalieren oder automatischen Archivieren (auto_archived) ab', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const planRepo = new WeeklyPlanRepository();
    const historyRepo = new CookingHistoryRepository();

    const recipeId = await recipeRepo.create({
      name: 'Kartoffelsuppe',
      description: '',
      category: 'Suppe',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 25,
      ingredients: [{ name: 'Kartoffeln', quantity: 500, unit: 'g' }],
      steps: ['Kochen'],
    });
    const potatoesId = await pantryRepo.createItem({
      name: 'Kartoffeln',
      quantity: 2,
      unit: 'kg',
      storage_location_id: null,
      best_before_date: null,
    });

    // Skalierung beim Ansehen darf keinen Vorrat verändern
    expect(scaleIngredientQuantity(500, 4, 8)).toBe(1000);

    // Einplanen im Wochenplan darf keinen Vorrat abziehen
    const weekId = await planRepo.getOrCreateWeek('2026-12-07');
    await planRepo.savePlannedItem(weekId, '2026-12-07', 'soup', recipeId, 8);

    let potatoes = (await pantryRepo.getAllItems()).find(p => p.id === potatoesId)!;
    expect(potatoes.quantity).toBe(2);
    expect(potatoes.unit).toBe('kg');

    // Vergangener Tag wird automatisch archiviert -> completion_type = 'auto_archived' -> KEIN Abzug!
    const archivedCount = await historyRepo.archivePastPlannedItems('2026-12-14');
    expect(archivedCount).toBe(1);

    potatoes = (await pantryRepo.getAllItems()).find(p => p.id === potatoesId)!;
    expect(potatoes.quantity).toBe(2);
    expect(potatoes.unit).toBe('kg');

    const consumptionsRes = await db.query('SELECT * FROM cooking_pantry_consumptions');
    expect(consumptionsRes.values ?? []).toHaveLength(0);
  });

  it('3. rechnet Einheiten sauber um (kg/g, l/ml, Stück), skaliert Portionen (4 -> 8) und lehnt g <-> ml strikt ab', async () => {
    expect(areCookingUnitsCompatible('kg', 'g')).toBe(true);
    expect(areCookingUnitsCompatible('l', 'ml')).toBe(true);
    expect(areCookingUnitsCompatible('Stück', '')).toBe(true);
    expect(areCookingUnitsCompatible('g', 'ml')).toBe(false);
    expect(areCookingUnitsCompatible('ml', 'g')).toBe(false);

    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const planRepo = new WeeklyPlanRepository();
    const historyRepo = new CookingHistoryRepository();

    const recipeId = await recipeRepo.create({
      name: 'Kartoffelpfanne mit Milch & Eiern',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 25,
      ingredients: [
        { name: 'Kartoffeln', quantity: 500, unit: 'g' },
        { name: 'Milch', quantity: 200, unit: 'ml' },
        { name: 'Eier', quantity: 2, unit: '' },
        { name: 'Olivenöl', quantity: 30, unit: 'g' }, // Inkompatibel zu Vorrat in ml!
      ],
      steps: ['Braten'],
    });
    const recipe = (await recipeRepo.getById(recipeId))!;

    const potatoesId = await pantryRepo.createItem({
      name: 'Kartoffeln',
      quantity: 2,
      unit: 'kg',
      storage_location_id: null,
      best_before_date: null,
    });
    const milkId = await pantryRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });
    const eggsId = await pantryRepo.createItem({
      name: 'Eier',
      quantity: 10,
      unit: 'Stück',
      storage_location_id: null,
      best_before_date: null,
    });
    const oilId = await pantryRepo.createItem({
      name: 'Olivenöl',
      quantity: 500,
      unit: 'ml',
      storage_location_id: null,
      best_before_date: null,
    });

    const weekId = await planRepo.getOrCreateWeek('2026-12-07');
    const plannedId = await planRepo.savePlannedItem(weekId, '2026-12-13', 'main', recipeId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.dinner,
      mealSlotId: MEAL_SLOT_IDS.dinner_main,
    });

    // Tatsächlich für 8 Portionen gekocht -> Faktor 2!
    const eventId = await historyRepo.markPlannedItemCooked(plannedId, {
      servings: 8,
      cookedAt: '2026-12-13T18:00:00.000Z',
      pantryDeduction: {
        enabled: true,
        recipe,
      },
    });

    const items = await pantryRepo.getAllItems();
    const potatoes = items.find(i => i.id === potatoesId)!;
    const milk = items.find(i => i.id === milkId)!;
    const eggs = items.find(i => i.id === eggsId)!;
    const oil = items.find(i => i.id === oilId)!;

    // 2 kg - 1000 g = 1 kg
    expect(potatoes.quantity).toBe(1);
    expect(potatoes.unit).toBe('kg');
    // 1 l - 400 ml = 600 ml
    expect(milk.quantity).toBe(600);
    expect(milk.unit).toBe('ml');
    // 10 Stück - 4 Stück = 6 Stück
    expect(eggs.quantity).toBe(6);
    expect(eggs.unit).toBe('Stück');
    // Olivenöl (g vs ml) darf NICHT abgezogen werden!
    expect(oil.quantity).toBe(500);
    expect(oil.unit).toBe('ml');

    const summary = await CookingConsumptionService.getInstance().getSummaryForEvent(eventId);
    expect(summary.appliedCount).toBe(3);
    expect(summary.skippedCount).toBe(1);
    expect(summary.items.find(i => i.ingredientName === 'Olivenöl')?.status).toBe('skipped');
  });

  it('4. bucht bei ähnlichen oder mehrdeutigen Namen nicht blind ab, unterstützt explizite Zuordnung & Speicherung und legt fehlende Vorräte nie automatisch an', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const historyRepo = new CookingHistoryRepository();
    const consumptionService = CookingConsumptionService.getInstance();

    const bioMilchId = await pantryRepo.createItem({
      name: 'Bio-Vollmilch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });
    await pantryRepo.createItem({
      name: 'Butter',
      quantity: 250,
      unit: 'g',
      storage_location_id: null,
      best_before_date: null,
    });
    await pantryRepo.createItem({
      name: 'Butter',
      quantity: 500,
      unit: 'g',
      storage_location_id: null,
      best_before_date: null,
    });

    const recipeId = await recipeRepo.create({
      name: 'Pfannkuchen',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [
        { name: 'Milch', quantity: 250, unit: 'ml' }, // Ähnlich zu "Bio-Vollmilch", kein exakter Treffer
        { name: 'Butter', quantity: 50, unit: 'g' }, // Mehrdeutig (2x Butter im Vorrat)
        { name: 'Vanillezucker', quantity: 10, unit: 'g' }, // Gar nicht im Vorrat
      ],
      steps: ['Ausbacken'],
    });
    let recipe = (await recipeRepo.getById(recipeId))!;
    const milkIngredientId = recipe.ingredients[0].id ?? null;

    const pantryItems = await pantryRepo.getAllItems();
    const settings = await consumptionService.getSettings(db);
    const preview = analyzeRecipeCookingConsumption({
      recipe,
      cookedServings: 4,
      pantryItems,
      locations: [],
      settings,
    });

    expect(preview.items[0].status).toBe('needs-manual-mapping');
    expect(preview.items[0].candidates.some(c => c.pantryItemId === bioMilchId && c.matchType === 'similar-name')).toBe(true);
    expect(preview.items[1].status).toBe('ambiguous');
    expect(preview.items[2].status).toBe('needs-manual-mapping');
    expect(preview.attentionCount).toBe(3);

    // Ohne manuelle Zuordnung: keine blinde Abbuchung und Vanillezucker wird NICHT im Vorrat angelegt
    const eventWithoutMap = await historyRepo.createManualEvent(recipeId, {
      servings: 4,
      pantryDeduction: { enabled: true, recipe },
    });
    expect(eventWithoutMap).toBeTruthy();
    const allPantryAfterUnmapped = await pantryRepo.getAllItems();
    expect(allPantryAfterUnmapped).toHaveLength(3);
    expect(allPantryAfterUnmapped.find(p => p.id === bioMilchId)?.quantity).toBe(1);

    // Jetzt manuell zuordnen und dauerhaft im Rezept speichern
    await historyRepo.createManualEvent(recipeId, {
      servings: 4,
      pantryDeduction: {
        enabled: true,
        recipe,
        mappings: [
          {
            recipeIngredientId: milkIngredientId,
            ingredientName: 'Milch',
            pantryItemId: bioMilchId,
            linkMode: 'linked',
            persistToRecipe: true,
          },
          {
            recipeIngredientId: recipe.ingredients[2].id ?? null,
            ingredientName: 'Vanillezucker',
            pantryItemId: null,
            linkMode: 'none',
            persistToRecipe: true,
          },
        ],
      },
    });

    expect((await pantryRepo.getAllItems()).find(p => p.id === bioMilchId)?.quantity).toBe(750);
    recipe = (await recipeRepo.getById(recipeId))!;
    expect(recipe.ingredients[0].pantry_link_mode).toBe('linked');
    expect(recipe.ingredients[0].pantry_item_id).toBe(bioMilchId);
    expect(recipe.ingredients[2].pantry_link_mode).toBe('none');
  });

  it('5. begrenzt Bestand standardmäßig auf 0 mit Fehlmenge und erlaubt optional negativen Bestand', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const historyRepo = new CookingHistoryRepository();
    const consumptionService = CookingConsumptionService.getInstance();

    const riceId = await pantryRepo.createItem({
      name: 'Reis',
      quantity: 300,
      unit: 'g',
      storage_location_id: null,
      best_before_date: null,
    });

    const recipeId = await recipeRepo.create({
      name: 'Risotto',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 25,
      ingredients: [{ name: 'Reis', quantity: 500, unit: 'g' }],
      steps: ['Rühren'],
    });
    const recipe = (await recipeRepo.getById(recipeId))!;

    // Standard: nicht negativ -> 300 g verbraucht, 200 g Fehlmenge, Bestand = 0 g
    const ev1 = await historyRepo.createManualEvent(recipeId, {
      servings: 4,
      pantryDeduction: { enabled: true, recipe },
    });
    let rice = (await pantryRepo.getAllItems()).find(p => p.id === riceId)!;
    expect(rice.quantity).toBe(0);
    const sum1 = await consumptionService.getSummaryForEvent(ev1);
    expect(sum1.shortfallCount).toBe(1);
    expect(sum1.items[0].deductedQuantity).toBe(300);
    expect(sum1.items[0].shortfallQuantity).toBe(200);

    // Einstellung: negativer Bestand erlaubt -> Bestand wird auf -500 g gebucht
    const currentSettings = await consumptionService.getSettings(db);
    await consumptionService.saveSettings(
      { ...currentSettings, allowNegativeStock: true },
      db,
    );
    await historyRepo.createManualEvent(recipeId, {
      servings: 4,
      pantryDeduction: { enabled: true, recipe },
    });
    rice = (await pantryRepo.getAllItems()).find(p => p.id === riceId)!;
    expect(rice.quantity).toBe(-500);
  });

  it('6. macht Vorratsabbuchungen bei Undo im Wochenplan und Löschen manueller Ereignisse nachvollziehbar rückgängig', async () => {
    const db = await initFreshDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const planRepo = new WeeklyPlanRepository();
    const historyRepo = new CookingHistoryRepository();

    const noodleId = await pantryRepo.createItem({
      name: 'Nudeln',
      quantity: 1,
      unit: 'kg',
      storage_location_id: null,
      best_before_date: null,
    });
    const recipeId = await recipeRepo.create({
      name: 'Pasta',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 5,
      cooking_minutes: 10,
      ingredients: [{ name: 'Nudeln', quantity: 500, unit: 'g' }],
      steps: ['Kochen'],
    });
    const recipe = (await recipeRepo.getById(recipeId))!;

    // Geplantes Kochen + Undo
    const weekId = await planRepo.getOrCreateWeek('2026-12-07');
    const plannedId = await planRepo.savePlannedItem(weekId, '2026-12-13', 'main', recipeId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.dinner,
      mealSlotId: MEAL_SLOT_IDS.dinner_main,
    });
    await historyRepo.markPlannedItemCooked(plannedId, {
      servings: 4,
      pantryDeduction: { enabled: true, recipe },
    });
    expect((await pantryRepo.getAllItems()).find(p => p.id === noodleId)?.quantity).toBe(500);

    const undoRes = await historyRepo.undoPlannedItemCookedDetailed(plannedId);
    expect(undoRes.status).toBe('restored');
    expect(undoRes.revertedCount).toBe(1);
    expect(undoRes.restoredItemNames).toEqual(['Nudeln']);

    let noodles = (await pantryRepo.getAllItems()).find(p => p.id === noodleId)!;
    expect(noodles.quantity).toBe(1);
    expect(noodles.unit).toBe('kg');

    // Manuelles Kochen + Löschen aus Historie
    const manualId = await historyRepo.createManualEvent(recipeId, {
      servings: 2,
      pantryDeduction: { enabled: true, recipe },
    });
    expect((await pantryRepo.getAllItems()).find(p => p.id === noodleId)?.quantity).toBe(750);

    const delRes = await historyRepo.deleteUnlinkedEventDetailed(manualId);
    expect(delRes.deleted).toBe(true);
    expect(delRes.revertedCount).toBe(1);

    noodles = (await pantryRepo.getAllItems()).find(p => p.id === noodleId)!;
    expect(noodles.quantity).toBe(1);
    expect(noodles.unit).toBe('kg');

    const moveRes = await db.query(
      `SELECT movement_type, delta_quantity FROM pantry_stock_movements WHERE pantry_item_id = ? ORDER BY created_at ASC`,
      [noodleId],
    );
    const moveTypes = ((moveRes.values ?? []) as Array<{ movement_type: string }>).map(
      r => r.movement_type,
    );
    expect(moveTypes).toEqual(['cooking', 'cooking_undo', 'cooking', 'cooking_undo']);
  });

  it('7. synchronisiert Verbrauch, Bewegungen und Rezept-Vorratsverknüpfungen idempotent im LAN-Sync sowie über verschlüsseltes Backup', async () => {
    const dbA = await initFreshDb();
    const dbB = await initFreshDb();
    const dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const historyRepo = new CookingHistoryRepository();
    const resolver = SyncConflictResolver.getInstance();

    const riceId = await pantryRepo.createItem({
      name: 'Basmatireis',
      quantity: 1,
      unit: 'kg',
      storage_location_id: null,
      best_before_date: null,
    });
    const recipeId = await recipeRepo.create({
      name: 'Reispfanne',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [
        {
          name: 'Reis',
          quantity: 400,
          unit: 'g',
          pantry_item_id: riceId,
          pantry_link_mode: 'linked',
        },
      ],
      steps: ['Braten'],
    });
    const recipe = (await recipeRepo.getById(recipeId))!;

    const eventId = await historyRepo.createManualEvent(recipeId, {
      servings: 4,
      pantryDeduction: { enabled: true, recipe },
    });

    // Gerät A -> Gerät B synchronisieren (und doppelt einspielen zur Idempotenzprüfung)
    const eventsFromA = await readOutboxEvents(dbA);
    expect(eventsFromA.some(e => e.entity_type === 'cooking_pantry_consumption')).toBe(true);
    expect(eventsFromA.some(e => e.entity_type === 'pantry_stock_movement')).toBe(true);

    await resolver.applyIncomingBatch(eventsFromA, 'peer-a', dbB);
    await resolver.applyIncomingBatch(eventsFromA, 'peer-a', dbB);

    dbSpy.mockResolvedValue(dbB);
    const riceOnB = (await pantryRepo.getAllItems()).find(p => p.id === riceId)!;
    expect(riceOnB.quantity).toBe(600);
    expect(riceOnB.unit).toBe('g');

    const recipeOnB = (await recipeRepo.getById(recipeId))!;
    expect(recipeOnB.ingredients[0].pantry_item_id).toBe(riceId);
    expect(recipeOnB.ingredients[0].pantry_link_mode).toBe('linked');

    const consumptionsOnB = await CookingConsumptionService.getInstance().getConsumptionsByEventIds([
      eventId,
    ]);
    expect(consumptionsOnB[eventId]).toHaveLength(1);
    expect(consumptionsOnB[eventId][0].deducted_quantity).toBe(400);

    // Verschlüsseltes Backup exportieren und in frische DB C einspielen
    dbSpy.mockResolvedValue(dbA);
    const backupService = new BackupService(createInMemoryMediaBridge());
    const { bytes, payload } = await backupService.exportFullBackup('Familie2026!', {
      iterations: 100_000,
    });
    expect(payload.manifest.counts.cookingPantryConsumptions).toBe(1);
    expect(payload.data.pantryCookingDeductionSettings?.enabled).toBe(true);

    const dbC = await initFreshDb();
    dbSpy.mockResolvedValue(dbC);
    const analyzed = await backupService.analyzeBackup(bytes, 'Familie2026!');
    await backupService.applyBackupImport(analyzed, { mode: 'full-restore' });

    const riceOnC = (await pantryRepo.getAllItems()).find(p => p.id === riceId)!;
    expect(riceOnC.quantity).toBe(600);
    expect(riceOnC.unit).toBe('g');
    const recipeOnC = (await recipeRepo.getById(recipeId))!;
    expect(recipeOnC.ingredients[0].pantry_item_id).toBe(riceId);
    expect(recipeOnC.ingredients[0].pantry_link_mode).toBe('linked');
  });
});
