import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import {
  DEMO_RECIPES,
  DemoOnboardingService,
} from './demo-onboarding-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import {
  SyncConflictResolver,
  type IncomingSyncEvent,
} from './sync-conflict-resolver';
import {
  createRawSqlJsConnection,
  createSqlJsConnectionFromSnapshot,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

async function readRecipeOutboxEvents(
  db: TestSqlJsConnection,
): Promise<IncomingSyncEvent[]> {
  const res = await db.query(
    `SELECT event_id, origin_device_id, origin_seq, hlc_ts,
            entity_type, entity_id, operation, version, payload_json
     FROM sync_outbox
     WHERE entity_type = 'recipe'
     ORDER BY origin_seq ASC`,
  );
  return ((res.values ?? []) as Array<Record<string, unknown>>).map(row => ({
    event_id: String(row.event_id),
    origin_device_id: String(row.origin_device_id),
    origin_seq: Number(row.origin_seq),
    hlc_ts: String(row.hlc_ts),
    entity_type: 'recipe',
    entity_id: String(row.entity_id),
    operation: String(row.operation) as IncomingSyncEvent['operation'],
    version: Number(row.version),
    payload_json: String(row.payload_json),
  }));
}

describe('Onboarding & optionale Beispielrezepte (PROMPT 25A)', () => {
  const openDbs: TestSqlJsConnection[] = [];
  let dbSpy: ReturnType<typeof vi.spyOn> | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    dbSpy = null;
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  function bindActiveDb(db: TestSqlJsConnection): void {
    if (dbSpy) {
      dbSpy.mockResolvedValue(db);
    } else {
      dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);
    }
  }

  async function initFreshDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    bindActiveDb(db);
    return db;
  }

  it('Erstinstallation: zeigt Assistent nur ohne vorhandene Rezepte', async () => {
    await initFreshDb();
    const service = new DemoOnboardingService();

    expect(await service.shouldShowOnboardingOnStart(0)).toBe(true);
    expect(await service.shouldShowOnboardingOnStart(2)).toBe(false);
  });

  it('Onboarding überspringen: bleibt auch nach App-Neustart ausgeblendet', async () => {
    const db = await initFreshDb();
    const service = new DemoOnboardingService();

    await service.saveOnboardingState({
      completed: false,
      skipped: true,
      mode: 'later',
    });

    const snapshot = db.exportBytes();
    const restartedDb = await createSqlJsConnectionFromSnapshot(snapshot);
    openDbs.push(restartedDb);
    bindActiveDb(restartedDb);

    const state = await service.getOnboardingState();
    expect(state.skipped).toBe(true);
    expect(state.completed).toBe(false);
    expect(state.mode).toBe('later');
    expect(await service.shouldShowOnboardingOnStart(0)).toBe(false);
  });

  it('Beispielrezepte laden: 6 Küchen mit vollständigen Zutaten, Schritten und Demo-Kennzeichnung (idempotent)', async () => {
    await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();

    const first = await service.loadDemoRecipes();
    expect(first.insertedCount).toBe(6);
    expect(first.skippedExistingCount).toBe(0);

    const second = await service.loadDemoRecipes();
    expect(second.insertedCount).toBe(0);
    expect(second.skippedExistingCount).toBe(6);

    const recipes = await recipeRepo.getAll();
    expect(recipes).toHaveLength(6);
    expect(await service.countDemoRecipes()).toBe(6);

    const expectedCuisines = [
      'Türkisch',
      'Italienisch',
      'Deutsch',
      'Griechisch',
      'Mexikanisch',
      'Spanisch',
    ];
    expect(DEMO_RECIPES.map(r => r.cuisine)).toEqual(expectedCuisines);

    for (const recipe of recipes) {
      const detail = await recipeRepo.getById(recipe.id);
      expect(detail).not.toBeNull();
      expect(detail?.is_demo).toBe(true);
      expect(detail?.ingredients.length).toBeGreaterThanOrEqual(4);
      expect(detail?.steps.length).toBeGreaterThanOrEqual(4);
      expect(detail?.default_servings).toBeGreaterThan(0);
      expect(detail?.category_id).toBeTruthy();
    }
  });

  it('App-Neustart: Haushaltsname, Demo-Rezepte und Demo-Kennzeichnung bleiben persistent', async () => {
    const db = await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();

    await service.updateHouseholdName('Familie Beispiel');
    await service.loadDemoRecipes();
    await service.saveOnboardingState({
      completed: true,
      skipped: false,
      mode: 'demo',
    });

    const restartedDb = await createSqlJsConnectionFromSnapshot(db.exportBytes());
    openDbs.push(restartedDb);
    bindActiveDb(restartedDb);

    const state = await service.getOnboardingState();
    expect(state.completed).toBe(true);
    expect(state.householdName).toBe('Familie Beispiel');
    expect(state.demoLoaded).toBe(true);
    expect(await service.shouldShowOnboardingOnStart(0)).toBe(false);

    const loaded = await recipeRepo.getAll();
    expect(loaded).toHaveLength(6);
    expect(loaded.every(r => r.is_demo === true)).toBe(true);
  });

  it('Beispieldaten entfernen: löscht nur Demo-Rezepte und schützt eigene Rezepte, Vorräte und Kochhistorie', async () => {
    const db = await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();

    await service.loadDemoRecipes();

    const userRecipeId = await recipeRepo.create({
      name: 'Omas Apfelkuchen',
      description: 'Echtes Familienrezept',
      category: 'Dessert / Backen',
      default_servings: 8,
      preparation_minutes: 25,
      cooking_minutes: 45,
      ingredients: [{ name: 'Äpfel', quantity: 6, unit: 'Stück' }],
      steps: ['Äpfel schneiden und auf dem Teig verteilen.'],
    });
    const createdUserRecipe = await recipeRepo.getById(userRecipeId);
    expect(createdUserRecipe?.is_demo).toBe(false);

    const pantryItemId = await pantryRepo.createItem({
      name: 'Hafermilch',
      quantity: 2,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });

    const cookedDemoId = DEMO_RECIPES[0].id;
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO cooking_events (
        id, recipe_id, meal_type_name, meal_slot_name, cooked_at,
        servings, completion_type, note, created_at, updated_at
      ) VALUES (?, ?, 'Abendessen', 'Abendessen', ?, 4, 'cooked', 'Hat allen geschmeckt!', ?, ?)`,
      ['ev-demo-history-1', cookedDemoId, now, now, now],
    );

    const result = await service.removeDemoRecipes();
    expect(result.deletedCount).toBe(5);
    expect(result.archivedWithHistoryCount).toBe(1);
    expect(result.protectedUserRecipeCount).toBe(1);

    const activeRecipes = await recipeRepo.getAll();
    expect(activeRecipes).toHaveLength(1);
    expect(activeRecipes[0].id).toBe(userRecipeId);
    expect(activeRecipes[0].is_demo).toBe(false);

    const archivedRecipes = await recipeRepo.getArchived();
    expect(archivedRecipes.map(r => r.id)).toContain(cookedDemoId);

    const pantryAfter = await pantryRepo.getAllItems();
    expect(pantryAfter.map(i => i.id)).toContain(pantryItemId);

    const eventRes = await db.query(
      'SELECT note FROM cooking_events WHERE id = ?',
      ['ev-demo-history-1'],
    );
    expect(eventRes.values?.[0]?.note).toBe('Hat allen geschmeckt!');
    expect(await service.countDemoRecipes()).toBe(0);
  });

  it('Zweites Familiengerät & Sync: identische IDs ohne Duplikate und Sync der is_demo-Kennzeichnung', async () => {
    const dbA = await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();
    const resolver = SyncConflictResolver.getInstance();

    // Gerät A: Demo-Rezepte + eigenes Rezept anlegen
    await service.loadDemoRecipes();
    const userRecipeIdA = await recipeRepo.create({
      name: 'Paprikapfanne Familie',
      description: 'Eigenes Lieblingsgericht',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 20,
      ingredients: [{ name: 'Paprika', quantity: 3, unit: 'Stück' }],
      steps: ['Alles anbraten und würzen.'],
    });
    const eventsFromA = await readRecipeOutboxEvents(dbA);
    expect(eventsFromA.length).toBeGreaterThanOrEqual(7);

    // Gerät B: frische Datenbank, lädt ebenfalls selbst die 6 Demo-Rezepte
    const dbB = await initFreshDb();
    await service.loadDemoRecipes();

    const applyInitial = await resolver.applyIncomingBatch(eventsFromA, 'device-a', dbB);
    expect(applyInitial.rejectedCount).toBe(0);

    // Keine Duplikate: weiterhin genau 6 Demo-Rezepte + 1 eigenes Rezept von A
    const recipesOnB = await recipeRepo.getAll();
    expect(recipesOnB).toHaveLength(7);

    const demoOnB = recipesOnB.filter(r => r.is_demo === true);
    const userOnB = recipesOnB.filter(r => r.is_demo === false);
    expect(demoOnB).toHaveLength(6);
    expect(userOnB).toHaveLength(1);
    expect(userOnB[0].id).toBe(userRecipeIdA);

    // Gerät A entfernt Beispielrezepte -> Lösch-/Archiv-Events zu Gerät B synchronisieren
    bindActiveDb(dbA);
    const removeResult = await service.removeDemoRecipes();
    expect(removeResult.deletedCount).toBe(6);
    const allEventsFromA = await readRecipeOutboxEvents(dbA);
    const deleteEvents = allEventsFromA.filter(ev => ev.operation === 'delete');
    expect(deleteEvents).toHaveLength(6);

    bindActiveDb(dbB);
    await resolver.applyIncomingBatch(deleteEvents, 'device-a', dbB);

    const activeOnBAfterRemove = await recipeRepo.getAll();
    expect(activeOnBAfterRemove).toHaveLength(1);
    expect(activeOnBAfterRemove[0].id).toBe(userRecipeIdA);
    expect(activeOnBAfterRemove[0].is_demo).toBe(false);
  });

  it('Sync auf komplett leeres Zweitgerät erhält is_demo = 1 korrekt', async () => {
    const dbA = await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();
    const resolver = SyncConflictResolver.getInstance();

    await service.loadDemoRecipes();
    const eventsFromA = await readRecipeOutboxEvents(dbA);

    const dbB = await initFreshDb();
    await resolver.applyIncomingBatch(eventsFromA, 'device-a', dbB);

    const syncedRecipes = await recipeRepo.getAll();
    expect(syncedRecipes).toHaveLength(6);
    expect(syncedRecipes.every(r => r.is_demo === true)).toBe(true);
  });
});
