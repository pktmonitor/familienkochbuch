import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import { FamilyRepository } from './family-repository';
import {
  LEFTOVER_RESCUE_SETTINGS_KEY,
  clampLeftoverWarningDays,
  computeLeftoverRescue,
  loadLeftoverRescueSettings,
  saveLeftoverRescueSettings,
} from './leftover-rescue-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository, type Recipe } from './recipe-repository';
import {
  SyncConflictResolver,
  type IncomingSyncEvent,
} from './sync-conflict-resolver';
import {
  createRawSqlJsConnection,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

describe('Reste-Retter & MHD-Rezeptvorschläge (PROMPT 25B)', () => {
  const TODAY = '2026-05-10';
  const openDbs: TestSqlJsConnection[] = [];
  let dbSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    try {
      localStorage.removeItem(LEFTOVER_RESCUE_SETTINGS_KEY);
    } catch {
      // ignore if unavailable
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    dbSpy = null;
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  function bindDb(db: TestSqlJsConnection): void {
    if (dbSpy) {
      dbSpy.mockResolvedValue(db);
    } else {
      dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);
    }
  }

  async function initDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    bindDb(db);
    return db;
  }

  async function loadAllHydrated(repo: RecipeRepository): Promise<Recipe[]> {
    const summaries = await repo.getAll();
    const full = await Promise.all(summaries.map(r => repo.getById(r.id)));
    return full.filter((r): r is Recipe => r !== null);
  }

  it('speichert expiry_type (mhd vs. use_by) in SQLite und synchronisiert es', async () => {
    const db = await initDb();
    const pantryRepo = new PantryRepository();

    const mhdId = await pantryRepo.createItem({
      name: 'Champignons',
      quantity: 500,
      unit: 'g',
      storage_location_id: null,
      best_before_date: '2026-05-12',
    });
    const useById = await pantryRepo.createItem({
      name: 'Hähnchenbrust',
      quantity: 400,
      unit: 'g',
      storage_location_id: null,
      best_before_date: '2026-05-09',
      expiry_type: 'use_by',
    });

    const items = await pantryRepo.getAllItems();
    expect(items.find(i => i.id === mhdId)?.expiry_type).toBe('mhd');
    expect(items.find(i => i.id === useById)?.expiry_type).toBe('use_by');

    // Sync-Outbox enthält expiry_type und Konfliktlösung übernimmt es
    const outboxRes = await db.query(
      `SELECT event_id, origin_device_id, origin_seq, hlc_ts,
              entity_type, entity_id, operation, version, payload_json
       FROM sync_outbox
       WHERE entity_type = 'pantry_item' AND entity_id = ?`,
      [useById],
    );
    const ev = (outboxRes.values ?? [])[0] as Record<string, unknown>;
    expect(String(ev.payload_json)).toContain('"expiry_type":"use_by"');

    const peerDb = await initDb();
    const resolver = SyncConflictResolver.getInstance();
    const incoming: IncomingSyncEvent = {
      event_id: String(ev.event_id),
      origin_device_id: String(ev.origin_device_id),
      origin_seq: Number(ev.origin_seq),
      hlc_ts: String(ev.hlc_ts),
      entity_type: 'pantry_item',
      entity_id: String(ev.entity_id),
      operation: String(ev.operation) as IncomingSyncEvent['operation'],
      version: Number(ev.version),
      payload_json: String(ev.payload_json),
    };
    await resolver.applyIncomingBatch(
      [incoming],
      String(ev.origin_device_id),
      peerDb,
    );

    const peerRow = await peerDb.query(
      `SELECT expiry_type FROM pantry_items WHERE id = ?`,
      [useById],
    );
    expect((peerRow.values ?? [])[0]?.expiry_type).toBe('use_by');
  });

  it('konfiguriert und speichert Warnzeiträume korrekt (1, 3, 7, 14 und eigener Zeitraum)', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });

    try {
      expect(loadLeftoverRescueSettings().warningDays).toBe(7);

      saveLeftoverRescueSettings({ warningDays: 3 });
      expect(loadLeftoverRescueSettings().warningDays).toBe(3);

      saveLeftoverRescueSettings({ warningDays: 21 });
      expect(loadLeftoverRescueSettings().warningDays).toBe(21);

      expect(clampLeftoverWarningDays(0)).toBe(1);
      expect(clampLeftoverWarningDays(120)).toBe(90);
      expect(clampLeftoverWarningDays(Number.NaN)).toBe(7);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('trennt MHD und Verbrauchsdatum streng: abgelaufenes use_by wird NIE als Rezept vorgeschlagen', async () => {
    await initDb();
    const pantryRepo = new PantryRepository();
    const recipeRepo = new RecipeRepository();

    const fridgeId = await pantryRepo.createLocation({ name: 'Kühlschrank', parent_id: null });
    await pantryRepo.createItem({
      name: 'Joghurt',
      quantity: 500,
      unit: 'g',
      storage_location_id: fridgeId,
      best_before_date: '2026-05-09',
      expiry_type: 'mhd',
    });
    await pantryRepo.createItem({
      name: 'Hackfleisch',
      quantity: 500,
      unit: 'g',
      storage_location_id: fridgeId,
      best_before_date: '2026-05-09',
      expiry_type: 'use_by',
    });

    await recipeRepo.create({
      name: 'Hackfleischpfanne',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [{ name: 'Hackfleisch', quantity: 500, unit: 'g' }],
      steps: ['Anbraten.'],
    });
    await recipeRepo.create({
      name: 'Joghurt-Dip',
      description: '',
      category: 'Beilage',
      default_servings: 4,
      preparation_minutes: 5,
      cooking_minutes: 0,
      ingredients: [{ name: 'Joghurt', quantity: 250, unit: 'g' }],
      steps: ['Verrühren.'],
    });

    const result = computeLeftoverRescue({
      pantryItems: await pantryRepo.getAllItems(),
      locations: await pantryRepo.getAllLocations(),
      recipes: await loadAllHydrated(recipeRepo),
      warningDays: 7,
      todayIso: TODAY,
    });

    // Hackfleisch (use_by überschritten) darf NUR unter unsafeExpiredUseByItems stehen
    expect(result.unsafeExpiredUseByItems.map(e => e.item.name)).toEqual(['Hackfleisch']);
    expect(result.unsafeExpiredUseByItems[0].statusLabel).toContain('nicht verzehren');

    // Joghurt (MHD erreicht) bleibt mit vorsichtigem Prüfhinsweis erhalten
    expect(result.expiringItems.map(e => e.item.name)).toEqual(['Joghurt']);
    expect(result.expiringItems[0].status).toBe('mhd_reached_check');
    expect(result.expiringItems[0].statusLabel).toContain('bitte Produkt prüfen');
    expect(result.expiringItems[0].statusLabel.toLowerCase()).not.toContain('verdorben');
    expect(result.expiringItems[0].locationPath).toBe('Kühlschrank');

    // Rezeptvorschlag darf ausschließlich Joghurt-Dip enthalten, NIEMALS Hackfleischpfanne
    expect(result.suggestions.map(s => s.recipe.name)).toEqual(['Joghurt-Dip']);
  });

  it('berücksichtigt mehrere Chargen (FEFO) und kompatible Einheiten (g ↔ kg, ml ↔ l)', async () => {
    await initDb();
    const pantryRepo = new PantryRepository();
    const recipeRepo = new RecipeRepository();

    const locId = await pantryRepo.createLocation({ name: 'Vorratsschrank', parent_id: null });
    // Zwei Chargen Champignons: 200 g (früher) + 0,3 kg (später)
    await pantryRepo.createItem({
      name: 'Champignons',
      quantity: 200,
      unit: 'g',
      storage_location_id: locId,
      best_before_date: '2026-05-11',
      expiry_type: 'mhd',
    });
    await pantryRepo.createItem({
      name: 'Champignons',
      quantity: 0.3,
      unit: 'kg',
      storage_location_id: locId,
      best_before_date: '2026-05-13',
      expiry_type: 'mhd',
    });
    await pantryRepo.createItem({
      name: 'Sahne',
      quantity: 0.25,
      unit: 'l',
      storage_location_id: locId,
      best_before_date: '2026-05-12',
      expiry_type: 'mhd',
    });

    await recipeRepo.create({
      name: 'Champignon-Rahm-Pfanne',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [
        { name: 'Champignons', quantity: 450, unit: 'g' },
        { name: 'Sahne', quantity: 200, unit: 'ml' },
      ],
      steps: ['Anbraten.', 'Mit Sahne ablöschen.'],
    });

    const result = computeLeftoverRescue({
      pantryItems: await pantryRepo.getAllItems(),
      locations: await pantryRepo.getAllLocations(),
      recipes: await loadAllHydrated(recipeRepo),
      warningDays: 7,
      todayIso: TODAY,
    });

    expect(result.suggestions).toHaveLength(1);
    const match = result.suggestions[0];
    const champMatch = match.usedExpiringItems.find(i => i.ingredientName === 'Champignons');
    expect(champMatch?.matchedBatches).toHaveLength(2);
    // FEFO: Charge vom 2026-05-11 (200 g) muss zuerst verbraucht werden
    expect(champMatch?.matchedBatches[0].bestBeforeDate).toBe('2026-05-11');
    expect(champMatch?.matchedBatches[0].plannedUseQuantity).toBe(200);
    expect(champMatch?.matchedBatches[1].bestBeforeDate).toBe('2026-05-13');
    expect(champMatch?.matchedBatches[1].plannedUseQuantity).toBe(250);
    expect(champMatch?.remainingShortfallQuantity).toBeNull();

    const sahneMatch = match.usedExpiringItems.find(i => i.ingredientName === 'Sahne');
    expect(sahneMatch?.matchConfidence).toBe('compatible');
    expect(sahneMatch?.matchedBatches[0].plannedUseQuantity).toBe(200);
    expect(sahneMatch?.matchedBatches[0].plannedUseUnit).toBe('ml');
  });

  it('erfindet keine Umrechnung bei inkompatiblen Einheiten (g vs. Stück) oder fehlender Menge', async () => {
    await initDb();
    const pantryRepo = new PantryRepository();
    const recipeRepo = new RecipeRepository();

    await pantryRepo.createItem({
      name: 'Tomaten',
      quantity: 3,
      unit: 'Stück',
      storage_location_id: null,
      best_before_date: '2026-05-12',
      expiry_type: 'mhd',
    });
    await pantryRepo.createItem({
      name: 'Zwiebeln',
      quantity: null,
      unit: 'Stück',
      storage_location_id: null,
      best_before_date: '2026-05-12',
      expiry_type: 'mhd',
    });

    await recipeRepo.create({
      name: 'Tomatensalat',
      description: '',
      category: 'Beilage',
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 0,
      ingredients: [
        { name: 'Tomaten', quantity: 400, unit: 'g' },
        { name: 'Zwiebeln', quantity: 1, unit: 'Stück' },
      ],
      steps: ['Schneiden.'],
    });

    const result = computeLeftoverRescue({
      pantryItems: await pantryRepo.getAllItems(),
      locations: [],
      recipes: await loadAllHydrated(recipeRepo),
      warningDays: 7,
      todayIso: TODAY,
    });

    const tomMatch = result.suggestions[0].usedExpiringItems.find(
      i => i.ingredientName === 'Tomaten',
    );
    expect(tomMatch?.matchConfidence).toBe('needs_check');
    expect(tomMatch?.remainingShortfallQuantity).toBeNull();
    expect(tomMatch?.note).toContain('nicht sicher');

    const zwiebelMatch = result.suggestions[0].usedExpiringItems.find(
      i => i.ingredientName === 'Zwiebeln',
    );
    expect(zwiebelMatch?.matchConfidence).toBe('needs_check');
  });

  it('bewertet nach Anzahl bald fälliger Zutaten, Familienvorlieben und zuletzt gekocht', async () => {
    await initDb();
    const pantryRepo = new PantryRepository();
    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();

    const memberId = await familyRepo.create('Lukas');

    await pantryRepo.createItem({
      name: 'Champignons',
      quantity: 500,
      unit: 'g',
      storage_location_id: null,
      best_before_date: '2026-05-11',
      expiry_type: 'mhd',
    });
    await pantryRepo.createItem({
      name: 'Sahne',
      quantity: 200,
      unit: 'ml',
      storage_location_id: null,
      best_before_date: '2026-05-12',
      expiry_type: 'mhd',
    });

    const panId = await recipeRepo.create({
      name: 'Champignon-Rahm-Pfanne',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [
        { name: 'Champignons', quantity: 500, unit: 'g' },
        { name: 'Sahne', quantity: 200, unit: 'ml' },
      ],
      steps: ['Kochen.'],
    });
    const favId = await recipeRepo.create({
      name: 'Lieblings-Pilzsuppe',
      description: '',
      category: 'Suppe',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [{ name: 'Champignons', quantity: 300, unit: 'g' }],
      steps: ['Kochen.'],
    });
    const recentId = await recipeRepo.create({
      name: 'Kürzlich gekochte Pilze',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Champignons', quantity: 300, unit: 'g' }],
      steps: ['Kochen.'],
    });

    await familyRepo.setPreference(memberId, favId, 'likes');

    const latestCooked = new Map<string, string>([
      [recentId, '2026-05-09T18:00:00.000Z'],
    ]);

    const result = computeLeftoverRescue({
      pantryItems: await pantryRepo.getAllItems(),
      locations: [],
      recipes: await loadAllHydrated(recipeRepo),
      preferences: await familyRepo.getPreferencesForMembers([memberId]),
      latestCookedAtByRecipe: latestCooked,
      warningDays: 7,
      todayIso: TODAY,
    });

    expect(result.suggestions.map(s => s.recipe.id)).toEqual([panId, favId, recentId]);
    expect(result.suggestions[0].usedExpiringItemCount).toBe(2);
    expect(result.suggestions[1].familyLikesCount).toBe(1);
    expect(result.suggestions[2].recentlyCookedDaysAgo).toBe(1);
  });

  it('filtert korrekt nach Warnzeitraum und behandelt 0 passende Rezepte sauber', async () => {
    await initDb();
    const pantryRepo = new PantryRepository();
    const recipeRepo = new RecipeRepository();

    await pantryRepo.createItem({
      name: 'Kürbis',
      quantity: 1,
      unit: 'Stück',
      storage_location_id: null,
      best_before_date: '2026-05-15',
      expiry_type: 'mhd',
    });
    await recipeRepo.create({
      name: 'Nudeln mit Pesto',
      description: '',
      category: 'Hauptgericht',
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 10,
      ingredients: [{ name: 'Nudeln', quantity: 250, unit: 'g' }],
      steps: ['Kochen.'],
    });

    const items = await pantryRepo.getAllItems();
    const recipes = await loadAllHydrated(recipeRepo);

    const threeDayRes = computeLeftoverRescue({
      pantryItems: items,
      locations: [],
      recipes,
      warningDays: 3,
      todayIso: TODAY,
    });
    expect(threeDayRes.expiringItems).toHaveLength(0);
    expect(threeDayRes.suggestions).toHaveLength(0);

    const sevenDayRes = computeLeftoverRescue({
      pantryItems: items,
      locations: [],
      recipes,
      warningDays: 7,
      todayIso: TODAY,
    });
    expect(sevenDayRes.expiringItems).toHaveLength(1);
    expect(sevenDayRes.suggestions).toHaveLength(0);
  });
});
