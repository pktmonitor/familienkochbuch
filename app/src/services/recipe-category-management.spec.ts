import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import { computeCookingStatistics } from './cooking-stats-service';
import { DatabaseService } from './database-service';
import { MealConfigRepository } from './meal-config-repository';
import { MEAL_SLOT_IDS, MEAL_TYPE_IDS } from './meal-config-types';
import { generateRecipePdf } from './pdf-export-service';
import { buildCategoryLookupMap } from './recipe-categories';
import { RecipeCategoryRepository } from './recipe-category-repository';
import { RECIPE_CATEGORY_IDS } from './recipe-category-types';
import { RecipeRepository } from './recipe-repository';
import {
  buildActiveShuffleSlotsForDate,
  createFlexibleShuffleProposals,
  reshuffleFlexibleProposalSlot,
} from './shuffle-service';
import { SyncConflictResolver, type IncomingSyncEvent } from './sync-conflict-resolver';
import { SyncTrackingService } from './sync-tracking-service';
import type { SyncOutboxEvent } from './sync-types';
import {
  createRawSqlJsConnection,
  type TestSqlJsConnection,
} from './test-sqljs-helper';
import { makeUuid } from './uuid';

function createNoopMediaBridge(): BackupMediaBridge {
  return {
    async readMedia() {
      return null;
    },
    async storeNewMedia(mimeType) {
      const id = makeUuid();
      return {
        mediaId: id,
        relativePath: `recipe_media/${id}.fkm`,
        mimeType,
        byteSize: 0,
        sha256: 'noop',
        encryptionVersion: 1,
      };
    },
    async deleteMedia() {
      return;
    },
  };
}

function toIncomingEvents(events: SyncOutboxEvent[]): IncomingSyncEvent[] {
  return events.map(e => ({
    event_id: e.event_id,
    origin_device_id: e.origin_device_id,
    origin_seq: e.origin_seq,
    hlc_ts: e.hlc_ts,
    entity_type: e.entity_type,
    entity_id: e.entity_id,
    operation: e.operation,
    version: e.version,
    payload_json: e.payload_json,
  }));
}

describe('PROMPT 15: Individuelle Rezeptkategorien & Gerichtstypen (DB v17)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0, openDbs.length)) {
      await db.close();
    }
  });

  async function initMigratedDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return db;
  }

  it('1. migriert bestehende v16-Datenbank verlustfrei auf v17 und überführt Standard- sowie benutzerdefinierte Kategorietexte', async () => {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);

    await db.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT, suitable_meal_type_ids_json TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE ingredient_catalog (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE);
      CREATE TABLE recipe_ingredients (id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, name TEXT NOT NULL, quantity REAL, unit TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE recipe_steps (id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, instruction TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE media_assets (id TEXT PRIMARY KEY NOT NULL, relative_path TEXT NOT NULL, mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, sha256 TEXT NOT NULL, plain_sha256 TEXT, encryption_version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      CREATE TABLE family_members (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE member_recipe_preferences (id TEXT PRIMARY KEY NOT NULL, member_id TEXT NOT NULL, recipe_id TEXT NOT NULL, preference TEXT NOT NULL);
      CREATE TABLE meal_types (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, is_system INTEGER NOT NULL DEFAULT 0, archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE meal_slots (id TEXT PRIMARY KEY NOT NULL, meal_type_id TEXT NOT NULL, name TEXT NOT NULL, slot_key TEXT NOT NULL DEFAULT 'custom', preferred_category_key TEXT NOT NULL DEFAULT 'any', sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, is_system INTEGER NOT NULL DEFAULT 0, archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE meal_day_skips (id TEXT PRIMARY KEY NOT NULL, plan_date TEXT NOT NULL, meal_type_id TEXT NOT NULL, is_skipped INTEGER NOT NULL DEFAULT 1, updated_by_device_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE weekly_plans (id TEXT PRIMARY KEY NOT NULL, week_start_date TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE weekly_plan_days (id TEXT PRIMARY KEY NOT NULL, plan_id TEXT NOT NULL, plan_date TEXT NOT NULL UNIQUE);
      CREATE TABLE weekly_plan_attendees (id TEXT PRIMARY KEY NOT NULL, plan_day_id TEXT NOT NULL, member_id TEXT NOT NULL);
      CREATE TABLE planned_items (id TEXT PRIMARY KEY NOT NULL, plan_id TEXT NOT NULL, plan_date TEXT NOT NULL, meal_type_id TEXT NOT NULL, meal_slot_id TEXT NOT NULL, slot TEXT NOT NULL DEFAULT 'main', recipe_id TEXT NOT NULL, servings REAL NOT NULL, status TEXT NOT NULL DEFAULT 'planned', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE planned_item_attendees (id TEXT PRIMARY KEY NOT NULL, planned_item_id TEXT NOT NULL, member_id TEXT NOT NULL);
      CREATE TABLE cooking_events (id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, planned_item_id TEXT, meal_type_id TEXT, meal_slot_id TEXT, meal_type_name TEXT NOT NULL DEFAULT '', meal_slot_name TEXT NOT NULL DEFAULT '', cooked_at TEXT NOT NULL, servings REAL NOT NULL, cooked_by_member_id TEXT, photo_id TEXT, completion_type TEXT NOT NULL DEFAULT 'cooked', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE weekly_shuffle_confirmations (plan_day_id TEXT PRIMARY KEY NOT NULL, proposal_key TEXT NOT NULL, confirmed_at TEXT NOT NULL);
      CREATE TABLE storage_locations (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT, sort_order INTEGER NOT NULL DEFAULT 0, photo_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE pantry_items (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT '', storage_location_id TEXT, product_photo_id TEXT, best_before_date TEXT, brand TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '', purchase_price REAL, last_purchased_at TEXT, applied_movement_ids_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE app_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE week_templates (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE week_template_items (id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL, day_offset INTEGER NOT NULL, meal_type_id TEXT NOT NULL, meal_slot_id TEXT NOT NULL, slot TEXT NOT NULL DEFAULT 'main', recipe_id TEXT NOT NULL, servings REAL NOT NULL);
      CREATE TABLE shopping_items (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, quantity REAL, unit TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Sonstiges', note TEXT NOT NULL DEFAULT '', preferred_store TEXT NOT NULL DEFAULT '', recipe_id TEXT, recipe_name TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', checked_at TEXT, archived_at TEXT, bought_quantity REAL, bought_at TEXT, bought_by_device_id TEXT NOT NULL DEFAULT '', purchase_id TEXT, pantry_item_id TEXT, brand TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '', purchase_price REAL, best_before_date TEXT, storage_location_id TEXT, product_photo_id TEXT, created_by_device_id TEXT NOT NULL DEFAULT '', updated_by_device_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE shopping_category_orders (id TEXT PRIMARY KEY NOT NULL, order_json TEXT NOT NULL, updated_by_device_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE shopping_purchases (id TEXT PRIMARY KEY NOT NULL, shopping_item_id TEXT, pantry_item_id TEXT, item_name TEXT NOT NULL, bought_quantity REAL NOT NULL, unit TEXT NOT NULL DEFAULT '', purchased_at TEXT NOT NULL, device_id TEXT NOT NULL DEFAULT '', stock_movement_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', reverted_at TEXT, reverted_by_device_id TEXT NOT NULL DEFAULT '', correction_note TEXT NOT NULL DEFAULT '', best_before_date TEXT, purchase_price REAL, brand TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '', storage_location_id TEXT, product_photo_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE pantry_stock_movements (id TEXT PRIMARY KEY NOT NULL, pantry_item_id TEXT NOT NULL, purchase_id TEXT, movement_type TEXT NOT NULL, delta_quantity REAL NOT NULL, applied_delta REAL NOT NULL, unit TEXT NOT NULL DEFAULT '', occurred_at TEXT NOT NULL, device_id TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      PRAGMA user_version = 16;
    `);

    const now = '2026-12-01T10:00:00.000Z';
    await db.run(
      `INSERT INTO schema_migrations (version, name, applied_at) VALUES (15, 'v15', ?), (16, 'v16', ?)`,
      [now, now],
    );
    await db.run(
      `INSERT INTO meal_types (id, name, sort_order, is_active, is_system, created_at, updated_at)
       VALUES (?, 'Abendessen', 2, 1, 1, ?, ?)`,
      [MEAL_TYPE_IDS.dinner, now, now],
    );
    await db.run(
      `INSERT INTO meal_slots (id, meal_type_id, name, slot_key, preferred_category_key, sort_order, is_active, is_system, created_at, updated_at)
       VALUES (?, ?, 'Hauptgericht', 'main', 'main', 1, 1, 1, ?, ?)`,
      [MEAL_SLOT_IDS.dinner_main, MEAL_TYPE_IDS.dinner, now, now],
    );

    const mainId = makeUuid();
    const italianId = makeUuid();
    await db.run(
      `INSERT INTO recipes (id, name, description, category, default_servings, preparation_minutes, cooking_minutes, is_favorite, created_at, updated_at)
       VALUES
       (?, 'Kartoffelpuffer', 'Knusprig', 'Hauptgericht', 4, 15, 20, 1, ?, ?),
       (?, 'Tiramisu', 'Klassiker', 'Dessert, Italienisch', 6, 25, 0, 0, ?, ?)`,
      [mainId, now, now, italianId, now, now],
    );

    await DatabaseService.getInstance().runSchemaMigration(db);
    const ver = await db.getVersion();
    expect(ver.version).toBe(20);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);
    const catRepo = new RecipeCategoryRepository();
    const cats = await catRepo.listCategories({ includeArchived: true });
    expect(cats.map(c => c.name)).toContain('Hauptgericht');
    expect(cats.map(c => c.name)).toContain('Suppe / Vorspeise');
    expect(cats.map(c => c.name)).toContain('Beilage');
    expect(cats.map(c => c.name)).toContain('Dessert');
    expect(cats.map(c => c.name)).toContain('Italienisch');

    const recipeRepo = new RecipeRepository();
    const migratedMain = await recipeRepo.getById(mainId);
    expect(migratedMain?.category_id).toBe(RECIPE_CATEGORY_IDS.main);
    expect(migratedMain?.category_ids).toEqual([RECIPE_CATEGORY_IDS.main]);

    const migratedCustom = await recipeRepo.getById(italianId);
    expect(migratedCustom?.category_ids?.length).toBe(2);
    expect(migratedCustom?.category_id).toBe(migratedCustom?.category_ids?.[0]);
  });

  it('2. unterstützt CRUD, Farbe, Icon, Umbenennen, Archivieren, Reaktivieren, Sortieren und geschützte Systemkategorien', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const catRepo = new RecipeCategoryRepository();
    const recipeRepo = new RecipeRepository();

    const italian = await catRepo.createCategory({
      name: 'Italienisch',
      color: 'terracotta',
      icon: 'utensils',
    });
    const quick = await catRepo.createCategory({
      name: 'Schnelle Gerichte',
      color: 'amber',
      icon: 'clock',
    });

    // Doppelte Namen verhindern
    await expect(catRepo.createCategory({ name: '  italienisch ' })).rejects.toThrow(/existiert bereits/);

    const pastaId = await recipeRepo.create({
      name: 'Penne Arrabbiata',
      description: 'Scharf',
      category: '',
      category_id: italian.id,
      category_ids: [italian.id, quick.id],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Penne', quantity: 400, unit: 'g' }],
      steps: ['Kochen'],
    });

    // Umbenennen propagiert auf Rezept-Textcache
    const renamed = await catRepo.updateCategory(italian.id, {
      name: 'Cucina Italiana',
      color: 'plum',
      icon: 'heart',
    });
    expect(renamed.name).toBe('Cucina Italiana');
    expect(renamed.color).toBe('plum');
    expect(renamed.icon).toBe('heart');

    const updatedRecipe = await recipeRepo.getById(pastaId);
    expect(updatedRecipe?.category).toBe('Cucina Italiana, Schnelle Gerichte');

    // Systemkategorien dürfen nicht archiviert oder gelöscht werden
    await expect(catRepo.archiveCategory(RECIPE_CATEGORY_IDS.main)).rejects.toThrow();
    await expect(catRepo.deleteCategory(RECIPE_CATEGORY_IDS.soup)).rejects.toThrow();

    // Archivieren & Reaktivieren
    await catRepo.archiveCategory(quick.id);
    const activeOnly = await catRepo.listCategories({ includeArchived: false });
    expect(activeOnly.some(c => c.id === quick.id)).toBe(false);
    const allIncl = await catRepo.listCategories({ includeArchived: true });
    expect(allIncl.find(c => c.id === quick.id)?.archived_at).toBeTruthy();

    await catRepo.restoreCategory(quick.id);
    const restoredList = await catRepo.listCategories({ includeArchived: false });
    expect(restoredList.some(c => c.id === quick.id)).toBe(true);

    // Reihenfolge ändern
    await catRepo.reorderCategories([
      quick.id,
      renamed.id,
      RECIPE_CATEGORY_IDS.main,
      RECIPE_CATEGORY_IDS.soup,
      RECIPE_CATEGORY_IDS.side,
    ]);
    const reordered = await catRepo.listCategories();
    expect(reordered[0].id).toBe(quick.id);
    expect(reordered[1].id).toBe(renamed.id);

    // Nutzungszählung
    const usage = await catRepo.countAllUsage();
    expect(usage[renamed.id]?.recipeCount).toBe(1);
    expect(usage[quick.id]?.recipeCount).toBe(1);
  });

  it('3. führt Kategorien atomar zusammen (inkl. Deduplizierung & Gerichtsfelder) und schützt beim Löschen vor Verwaistem', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const catRepo = new RecipeCategoryRepository();
    const recipeRepo = new RecipeRepository();
    const mealRepo = new MealConfigRepository();

    const veggie = await catRepo.createCategory({ name: 'Vegetarisch', color: 'olive', icon: 'leaf' });
    const vegan = await catRepo.createCategory({ name: 'Vegan', color: 'sage', icon: 'leaf' });
    const grill = await catRepo.createCategory({ name: 'Grillgerichte', color: 'rose', icon: 'flame' });

    const recipeBothId = await recipeRepo.create({
      name: 'Grillgemüse',
      description: '',
      category: '',
      category_ids: [vegan.id, veggie.id],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Zucchini', quantity: 2, unit: 'Stück' }],
      steps: ['Grillen'],
    });
    const recipeVeganOnlyId = await recipeRepo.create({
      name: 'Linsen-Curry',
      description: '',
      category: '',
      category_ids: [vegan.id],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 25,
      ingredients: [{ name: 'Rote Linsen', quantity: 200, unit: 'g' }],
      steps: ['Köcheln'],
    });

    // Gerichtsfeld auf Vegan setzen
    await mealRepo.renameMealSlot(
      MEAL_SLOT_IDS.dinner_main,
      'Hauptgericht',
      'main',
      vegan.id,
    );

    // Ungeschütztes Löschen ohne Modus muss fehlschlagen
    await expect(catRepo.deleteCategory(vegan.id)).rejects.toThrow(/wird noch in/);

    // Zusammenführen: Vegan -> Vegetarisch
    const mergeResult = await catRepo.mergeCategories(vegan.id, veggie.id);
    expect(mergeResult.updatedRecipeCount).toBe(2);
    expect(mergeResult.updatedSlotCount).toBe(1);

    expect(await catRepo.getById(vegan.id)).toBeNull();
    const afterMergeBoth = await recipeRepo.getById(recipeBothId);
    // Dedupliziert: Vegetarisch darf nur einmal enthalten sein
    expect(afterMergeBoth?.category_ids).toEqual([veggie.id]);
    expect(afterMergeBoth?.category).toBe('Vegetarisch');

    const afterMergeSingle = await recipeRepo.getById(recipeVeganOnlyId);
    expect(afterMergeSingle?.category_ids).toEqual([veggie.id]);

    const dinnerSlots = await mealRepo.listMealTypesWithSlots();
    const dinnerMain = dinnerSlots
      .find(m => m.id === MEAL_TYPE_IDS.dinner)
      ?.slots.find(s => s.id === MEAL_SLOT_IDS.dinner_main);
    expect(dinnerMain?.preferred_category_id).toBe(veggie.id);

    // Rezept mit Grillgerichte + Vegetarisch: Löschen mit removeFromRecipes behält Vegetarisch
    const grilledId = await recipeRepo.create({
      name: 'Gemüsespieße',
      description: '',
      category: '',
      category_ids: [grill.id, veggie.id],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 10,
      ingredients: [{ name: 'Paprika', quantity: 2, unit: 'Stück' }],
      steps: ['Stecken'],
    });
    await catRepo.deleteCategory(grill.id, { removeFromRecipes: true });
    const afterUnlink = await recipeRepo.getById(grilledId);
    expect(afterUnlink?.category_ids).toEqual([veggie.id]);
    expect(afterUnlink?.category).toBe('Vegetarisch');
  });

  it('4. integriert benutzerdefinierte Kategorien in Suche, Shuffle, Mahlzeitenfelder, Statistik und PDF-Export', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const catRepo = new RecipeCategoryRepository();
    const recipeRepo = new RecipeRepository();
    const mealRepo = new MealConfigRepository();

    const familyFav = await catRepo.createCategory({
      name: 'Familienfavoriten',
      color: 'amber',
      icon: 'star',
    });
    const italian = await catRepo.createCategory({
      name: 'Italienisch',
      color: 'terracotta',
      icon: 'utensils',
    });

    const favRecipeId = await recipeRepo.create({
      name: 'Lasagne Classica',
      description: 'Ofengericht',
      category: '',
      category_ids: [familyFav.id, italian.id],
      default_servings: 4,
      preparation_minutes: 30,
      cooking_minutes: 40,
      ingredients: [{ name: 'Lasagneplatten', quantity: 250, unit: 'g' }],
      steps: ['Schichten und backen'],
    });
    await recipeRepo.create({
      name: 'Tomatensuppe',
      description: '',
      category: 'Suppe / Vorspeise',
      category_ids: [RECIPE_CATEGORY_IDS.soup],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [{ name: 'Tomaten', quantity: 500, unit: 'g' }],
      steps: ['Pürieren'],
    });

    // Suche findet Rezept auch über Kategoriename
    const searchHits = await recipeRepo.search('Familienfavoriten');
    expect(searchHits.map(r => r.id)).toContain(favRecipeId);

    // Mahlzeitenfeld mit preferred_category_id konfigurieren und Flexibles Shuffle nutzen
    await mealRepo.renameMealSlot(
      MEAL_SLOT_IDS.dinner_main,
      'Hauptgericht',
      'main',
      familyFav.id,
    );
    const activeMeals = await mealRepo.listMealTypesWithSlots({ activeOnly: true });
    const slotSpecs = buildActiveShuffleSlotsForDate(activeMeals);
    const allRecipes = await recipeRepo.getAll();
    const allCategories = await catRepo.listCategories({ includeArchived: true });
    const categoriesById = buildCategoryLookupMap(allCategories);

    const proposals = createFlexibleShuffleProposals(
      slotSpecs,
      allRecipes,
      [],
      [],
      { seed: 42, categoriesById },
    );
    const dinnerMainSlots = proposals.map(
      p => p.recipesBySlotId[MEAL_SLOT_IDS.dinner_main]?.id,
    );
    expect(dinnerMainSlots.every(id => id === favRecipeId)).toBe(true);

    // Einzelslot-Reshuffle respektiert benutzerdefinierte Kategorie (mit nur 1 passendem Rezept -> no-alternative-recipe)
    const reshuffled = reshuffleFlexibleProposalSlot(
      proposals[0],
      MEAL_SLOT_IDS.dinner_main,
      allRecipes,
      [],
      [],
      { seed: 7, categoriesById },
    );
    expect(reshuffled.recipesBySlotId[MEAL_SLOT_IDS.dinner_main]?.id).toBe(favRecipeId);
    expect(reshuffled.unavailableReasons[MEAL_SLOT_IDS.dinner_main]).toBe('no-alternative-recipe');

    // Statistik wertet Mehrfachkategorien aus
    const favRecipe = allRecipes.find(r => r.id === favRecipeId)!;
    const stats = computeCookingStatistics(
      [
        {
          id: makeUuid(),
          recipe_id: favRecipeId,
          recipe_name: favRecipe.name,
          recipe_category: favRecipe.category,
          planned_item_id: null,
          meal_type_id: MEAL_TYPE_IDS.dinner,
          meal_slot_id: MEAL_SLOT_IDS.dinner_main,
          meal_type_name: 'Abendessen',
          meal_slot_name: 'Hauptgericht',
          cooked_at: '2026-12-10T18:00:00.000Z',
          servings: 4,
          cooked_by_member_id: null,
          cooked_by_member_name: null,
          photo_id: null,
          completion_type: 'cooked',
          created_at: '2026-12-10T18:00:00.000Z',
          updated_at: '2026-12-10T18:00:00.000Z',
        },
      ],
      allRecipes,
      {
        referenceDate: new Date(2026, 11, 12, 12, 0, 0),
        selectedYear: 2026,
        selectedMonth: 12,
        categories: allCategories,
      },
    );
    expect(stats.topCategories.map(c => c.categoryLabel)).toContain('Familienfavoriten');
    expect(stats.topCategories.map(c => c.categoryLabel)).toContain('Italienisch');

    // PDF-Export gibt zusammengesetzte Kategorien sauber aus
    const pdfBytes = await generateRecipePdf(favRecipe, {
      servings: 4,
      categoryLabel: 'Familienfavoriten, Italienisch',
    });
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfBytes.byteLength).toBeGreaterThan(500);
  });

  it('5. sichert benutzerdefinierte Kategorien, Merges und Slot-Zuordnungen im verschlüsselten Backup und bleibt rückwärtskompatibel zu Alt-Backups', async () => {
    const dbA = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);

    const catRepo = new RecipeCategoryRepository();
    const recipeRepo = new RecipeRepository();
    const mealRepo = new MealConfigRepository();

    const holiday = await catRepo.createCategory({
      name: 'Festtagsgerichte',
      color: 'plum',
      icon: 'star',
    });
    const legacy = await catRepo.createCategory({ name: 'Alt-Kategorie' });
    const roastId = await recipeRepo.create({
      name: 'Sonntagsbraten',
      description: '',
      category: '',
      category_ids: [RECIPE_CATEGORY_IDS.main, legacy.id],
      default_servings: 6,
      preparation_minutes: 20,
      cooking_minutes: 90,
      ingredients: [{ name: 'Rinderbraten', quantity: 1200, unit: 'g' }],
      steps: ['Schmoren'],
    });
    await catRepo.mergeCategories(legacy.id, holiday.id);
    await mealRepo.renameMealSlot(
      MEAL_SLOT_IDS.dinner_main,
      'Hauptgericht',
      'main',
      holiday.id,
    );

    const backupService = new BackupService(createNoopMediaBridge());
    const { bytes, payload } = await backupService.exportFullBackup('TestPass123!', {
      iterations: 100_000,
    });
    expect(payload.data.recipeCategories?.some(c => c.id === holiday.id)).toBe(true);
    expect(payload.data.recipeCategoryMerges?.some(m => m.source_category_id === legacy.id)).toBe(true);

    // Vollwiederherstellung auf frisches Gerät
    const dbB = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const analysis = await backupService.analyzeBackup(bytes, 'TestPass123!');
    await backupService.applyBackupImport(analysis, {
      mode: 'full-restore',
      conflictResolutions: {},
    });

    const restoredCats = await catRepo.listCategories({ includeArchived: true });
    expect(restoredCats.find(c => c.id === holiday.id)?.name).toBe('Festtagsgerichte');
    const restoredRoast = await recipeRepo.getById(roastId);
    expect(restoredRoast?.category_ids).toEqual([RECIPE_CATEGORY_IDS.main, holiday.id]);

    const restoredDinner = (await mealRepo.listMealTypesWithSlots()).find(
      m => m.id === MEAL_TYPE_IDS.dinner,
    );
    expect(
      restoredDinner?.slots.find(s => s.id === MEAL_SLOT_IDS.dinner_main)?.preferred_category_id,
    ).toBe(holiday.id);

    // Alt-Backup ohne recipeCategories (nur Freitext `category`) rückwärtskompatibel importieren
    const dbC = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbC);
    const legacyOnlyId = makeUuid();
    const legacyBundle = {
      recipes: [
        {
          id: legacyOnlyId,
          name: 'Omas Waffeln',
          description: '',
          category: 'Kindergerichte',
          suitable_meal_type_ids: [],
          main_photo_id: null,
          default_servings: 4,
          preparation_minutes: 10,
          cooking_minutes: 15,
          ingredients: [],
          steps: [],
          is_favorite: false,
          created_at: '2026-01-01T10:00:00.000Z',
          updated_at: '2026-01-01T10:00:00.000Z',
          archived_at: null,
        },
      ],
      recipeIngredients: [],
      recipeSteps: [],
      ingredientCatalog: [],
      familyMembers: [],
      memberRecipePreferences: [],
      weeklyPlans: [],
      weeklyPlanDays: [],
      weeklyPlanAttendees: [],
      plannedItems: [],
      plannedItemAttendees: [],
      weeklyShuffleConfirmations: [],
      cookingEvents: [],
      storageLocations: [],
      pantryItems: [],
      mediaAssets: [],
    };
    const legacySummary = await backupService.applyBackupImport(
      {
        manifest: {
          ...payload.manifest,
          counts: { ...payload.manifest.counts, recipes: 1 },
        },
        payload: {
          manifest: payload.manifest,
          data: legacyBundle,
          mediaFiles: [],
        },
        recipeAnalyses: [
          {
            importedRecipe: legacyBundle.recipes[0],
            status: 'new',
            similarMatches: [],
          },
        ],
        hasConflicts: false,
        hasPossibleDuplicates: false,
      },
      { mode: 'full-restore' },
    );
    expect(legacySummary.importedRecipes).toBe(1);
    const catsOnC = await catRepo.listCategories({ includeArchived: true });
    const kidsCat = catsOnC.find(c => c.name === 'Kindergerichte');
    expect(kidsCat).toBeTruthy();
    const importedWaffeln = await recipeRepo.getById(legacyOnlyId);
    expect(importedWaffeln?.category_ids).toEqual([kidsCat!.id]);
  });

  it('6. synchronisiert Kategorien vor Rezepten, führt gleichnamige Offline-Kategorien deterministisch zusammen und schützt vor Löschkonflikten', async () => {
    const dbA = await initMigratedDb();
    const dbB = await initMigratedDb();

    const catRepo = new RecipeCategoryRepository();
    const recipeRepo = new RecipeRepository();
    const tracking = SyncTrackingService.getInstance();
    const resolver = SyncConflictResolver.getInstance();

    // Gerät A legt zuerst eine Kategorie „Low Carb“ + Rezept an
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);
    const lowCarbA = await catRepo.createCategory({
      name: 'Low Carb',
      color: 'ocean',
      icon: 'leaf',
    });
    const lowCarbRecipeId = await recipeRepo.create({
      name: 'Zucchini-Nudeln',
      description: '',
      category: '',
      category_ids: [lowCarbA.id],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 5,
      ingredients: [{ name: 'Zucchini', quantity: 2, unit: 'Stück' }],
      steps: ['Spiralisieren'],
    });

    // Gerät B legt offline ebenfalls „Low Carb“ (andere UUID) + Rezept an
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const lowCarbB = await catRepo.createCategory({
      name: '  low   carb ',
      color: 'sage',
      icon: 'leaf',
    });
    const bRecipeId = await recipeRepo.create({
      name: 'Blumenkohlreis',
      description: '',
      category: '',
      category_ids: [lowCarbB.id],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 10,
      ingredients: [{ name: 'Blumenkohl', quantity: 1, unit: 'Stück' }],
      steps: ['Raspeln'],
    });

    // Sync A -> B: Resolver wendet recipe_category vor recipe an und führt Namensduplikate zusammen
    const outboxA = await tracking.getMissingEventsForVector(dbA, {}, 200);
    const applyAB = await resolver.applyIncomingBatch(toIncomingEvents(outboxA), 'peer-a', dbB);
    expect(applyAB.conflicts.some(c => c.entityType === 'recipe_category' && c.winner === 'merged')).toBe(true);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const catsOnB = await catRepo.listCategories({ includeArchived: true });
    const lowCarbOnB = catsOnB.filter(c => c.normalized_name === 'low carb');
    expect(lowCarbOnB).toHaveLength(1);
    const survivingId = lowCarbOnB[0].id;

    // Beide Rezepte auf B zeigen konsistent auf dieselbe überlebende Kategorie-ID
    const recipeAOnB = await recipeRepo.getById(lowCarbRecipeId);
    const recipeBOnB = await recipeRepo.getById(bRecipeId);
    expect(recipeAOnB?.category_ids).toEqual([survivingId]);
    expect(recipeBOnB?.category_ids).toEqual([survivingId]);

    // Schutz vor Remote-Delete ohne Merge wenn Kategorie lokal noch referenziert wird
    const deleteEventWithoutMerge: IncomingSyncEvent = {
      event_id: makeUuid(),
      origin_device_id: 'peer-a',
      origin_seq: 999,
      hlc_ts: '2099-01-01T00:00:00.000Z|0001|peer-a',
      entity_type: 'recipe_category',
      entity_id: survivingId,
      operation: 'delete',
      version: 9,
      payload_json: JSON.stringify({ id: survivingId, merged_into_category_id: null }),
    };
    const deleteRes = await resolver.applyIncomingBatch([deleteEventWithoutMerge], 'peer-a', dbB);
    expect(deleteRes.conflicts.some(c => c.entityType === 'recipe_category' && c.winner === 'local')).toBe(true);
    expect(await catRepo.getById(survivingId)).not.toBeNull();
  });
});
