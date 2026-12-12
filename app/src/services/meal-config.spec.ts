import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import { CookingHistoryRepository } from './cooking-history-repository';
import { computeCookingStatistics } from './cooking-stats-service';
import { DatabaseService } from './database-service';
import { MealConfigRepository } from './meal-config-repository';
import { MEAL_SLOT_IDS, MEAL_TYPE_IDS } from './meal-config-types';
import { syncMealRemindersFromDatabase } from './meal-reminder-service';
import { RecipeRepository } from './recipe-repository';
import { extractWeeklyPlanMeals } from './shopping-planner-service';
import {
  buildActiveShuffleSlotsForDate,
  createFlexibleShuffleProposals,
  isRecipeSuitableForMealType,
  reshuffleFlexibleProposalSlot,
} from './shuffle-service';
import { SyncConflictResolver } from './sync-conflict-resolver';
import { SyncTrackingService } from './sync-tracking-service';
import type { SyncOutboxEvent } from './sync-types';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { makeUuid } from './uuid';
import { WeeklyPlanRepository } from './weekly-plan-repository';
import { WeeklyTemplateRepository } from './weekly-template-repository';

function createNoopMediaBridge(): BackupMediaBridge {
  return {
    async readMedia() {
      return null;
    },
    async storeNewMedia(mimeType) {
      const id = makeUuid();
      return {
        mediaId: id,
        relativePath: `media/${id}.fkm`,
        mimeType,
        byteSize: 0,
        sha256: '0'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia() {
      // no-op
    },
  };
}

function toIncomingEvents(outbox: SyncOutboxEvent[]) {
  return outbox.map(event => ({
    event_id: event.event_id,
    origin_device_id: event.origin_device_id,
    origin_seq: event.origin_seq,
    hlc_ts: event.hlc_ts,
    entity_type: event.entity_type,
    entity_id: event.entity_id,
    operation: event.operation,
    version: event.version,
    payload_json: event.payload_json,
  }));
}

describe('Flexible Mahlzeitenplanung v15 (Migration, Fälle A–F, Sync & Backup)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  async function initMigratedDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return db;
  }

  it('migriert eine v14-Datenbank verlustfrei auf v15 und überführt alle bestehenden Pläne, Vorlagen und Historie auf Abendessen', async () => {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);

    await db.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT
      );
      CREATE TABLE weekly_plans (
        id TEXT PRIMARY KEY NOT NULL, week_start_date TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE weekly_plan_days (
        id TEXT PRIMARY KEY NOT NULL, plan_id TEXT NOT NULL, plan_date TEXT NOT NULL,
        FOREIGN KEY (plan_id) REFERENCES weekly_plans(id) ON DELETE CASCADE,
        UNIQUE (plan_id, plan_date)
      );
      CREATE TABLE planned_items (
        id TEXT PRIMARY KEY NOT NULL,
        plan_id TEXT NOT NULL,
        plan_date TEXT NOT NULL,
        slot TEXT NOT NULL CHECK (slot IN ('soup', 'main', 'side')),
        recipe_id TEXT NOT NULL,
        servings REAL NOT NULL CHECK (servings > 0),
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'cooked')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (plan_id) REFERENCES weekly_plans(id) ON DELETE CASCADE,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id)
      );
      CREATE UNIQUE INDEX idx_planned_items_active_slot ON planned_items(plan_date, slot) WHERE status = 'planned';
      CREATE TABLE week_templates (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE week_template_items (
        id TEXT PRIMARY KEY NOT NULL,
        template_id TEXT NOT NULL,
        day_offset INTEGER NOT NULL CHECK (day_offset >= 0 AND day_offset <= 6),
        slot TEXT NOT NULL CHECK (slot IN ('soup', 'main', 'side')),
        recipe_id TEXT NOT NULL,
        servings REAL NOT NULL CHECK (servings > 0),
        FOREIGN KEY (template_id) REFERENCES week_templates(id) ON DELETE CASCADE,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
        UNIQUE (template_id, day_offset, slot)
      );
      CREATE TABLE cooking_events (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, planned_item_id TEXT,
        cooked_at TEXT NOT NULL, servings REAL, cooked_by_member_id TEXT, photo_id TEXT,
        completion_type TEXT NOT NULL DEFAULT 'cooked', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 14;
    `);

    const recipeSoupId = makeUuid();
    const recipeMainId = makeUuid();
    const recipeSideId = makeUuid();
    const planId = makeUuid();
    const dayId = makeUuid();
    const plannedSoupId = makeUuid();
    const plannedMainId = makeUuid();
    const cookedSideId = makeUuid();
    const templateId = makeUuid();
    const tplItemId = makeUuid();
    const linkedEventId = makeUuid();
    const manualEventId = makeUuid();
    const now = '2026-05-01T10:00:00.000Z';

    await db.run(
      `INSERT INTO recipes (id, name, category, created_at, updated_at) VALUES
       (?, 'Linsensuppe', 'Suppe', ?, ?),
       (?, 'Käsespätzle', 'Hauptgericht', ?, ?),
       (?, 'Gurkensalat', 'Beilage', ?, ?)`,
      [recipeSoupId, now, now, recipeMainId, now, now, recipeSideId, now, now],
    );
    await db.run(
      `INSERT INTO weekly_plans (id, week_start_date, created_at, updated_at) VALUES (?, '2026-05-04', ?, ?)`,
      [planId, now, now],
    );
    await db.run(
      `INSERT INTO weekly_plan_days (id, plan_id, plan_date) VALUES (?, ?, '2026-05-04')`,
      [dayId, planId],
    );
    await db.run(
      `INSERT INTO planned_items (id, plan_id, plan_date, slot, recipe_id, servings, status, created_at, updated_at) VALUES
       (?, ?, '2026-05-04', 'soup', ?, 4, 'planned', ?, ?),
       (?, ?, '2026-05-04', 'main', ?, 4, 'planned', ?, ?),
       (?, ?, '2026-05-04', 'side', ?, 2, 'cooked', ?, ?)`,
      [
        plannedSoupId, planId, recipeSoupId, now, now,
        plannedMainId, planId, recipeMainId, now, now,
        cookedSideId, planId, recipeSideId, now, now,
      ],
    );
    await db.run(
      `INSERT INTO week_templates (id, name, created_at, updated_at) VALUES (?, 'Standardwoche', ?, ?)`,
      [templateId, now, now],
    );
    await db.run(
      `INSERT INTO week_template_items (id, template_id, day_offset, slot, recipe_id, servings) VALUES (?, ?, 0, 'main', ?, 4)`,
      [tplItemId, templateId, recipeMainId],
    );
    await db.run(
      `INSERT INTO cooking_events (id, recipe_id, planned_item_id, cooked_at, servings, completion_type, created_at, updated_at) VALUES
       (?, ?, ?, ?, 2, 'cooked', ?, ?),
       (?, ?, NULL, ?, 4, 'cooked', ?, ?)`,
      [linkedEventId, recipeSideId, cookedSideId, now, now, now, manualEventId, recipeMainId, now, now, now],
    );

    await DatabaseService.getInstance().runSchemaMigration(db);

    const ver = await db.getVersion();
    expect(ver.version).toBe(16);

    // 1. Standard-Mahlzeiten: Nur Abendessen mit Suppe/Hauptgericht/Beilage aktiv
    const mealTypesRes = await db.query(
      `SELECT id, name, is_active FROM meal_types ORDER BY sort_order ASC`,
    );
    const activeMealIds = (mealTypesRes.values ?? [])
      .filter(r => Number(r.is_active) === 1)
      .map(r => r.id);
    expect(activeMealIds).toEqual([MEAL_TYPE_IDS.dinner]);

    const dinnerSlotsRes = await db.query(
      `SELECT id, name, is_active FROM meal_slots WHERE meal_type_id = ? ORDER BY sort_order ASC`,
      [MEAL_TYPE_IDS.dinner],
    );
    expect(
      (dinnerSlotsRes.values ?? [])
        .filter(s => Number(s.is_active) === 1)
        .map(s => s.id),
    ).toEqual([
      MEAL_SLOT_IDS.dinner_soup,
      MEAL_SLOT_IDS.dinner_main,
      MEAL_SLOT_IDS.dinner_side,
    ]);

    // 2. Bestehende planned_items vollständig erhalten und korrekt verknüpft
    const plannedRes = await db.query(
      `SELECT id, slot, meal_type_id, meal_slot_id, status FROM planned_items ORDER BY slot ASC`,
    );
    expect(plannedRes.values).toEqual(
      expect.arrayContaining([
        {
          id: plannedMainId,
          slot: 'main',
          meal_type_id: MEAL_TYPE_IDS.dinner,
          meal_slot_id: MEAL_SLOT_IDS.dinner_main,
          status: 'planned',
        },
        {
          id: cookedSideId,
          slot: 'side',
          meal_type_id: MEAL_TYPE_IDS.dinner,
          meal_slot_id: MEAL_SLOT_IDS.dinner_side,
          status: 'cooked',
        },
        {
          id: plannedSoupId,
          slot: 'soup',
          meal_type_id: MEAL_TYPE_IDS.dinner,
          meal_slot_id: MEAL_SLOT_IDS.dinner_soup,
          status: 'planned',
        },
      ]),
    );

    // 3. Vorlagen & Rezepte verlustfrei migriert
    const tplRes = await db.query(
      `SELECT id, meal_type_id, meal_slot_id, slot FROM week_template_items WHERE id = ?`,
      [tplItemId],
    );
    expect(tplRes.values?.[0]).toEqual({
      id: tplItemId,
      meal_type_id: MEAL_TYPE_IDS.dinner,
      meal_slot_id: MEAL_SLOT_IDS.dinner_main,
      slot: 'main',
    });

    const recipeRes = await db.query(
      `SELECT id, suitable_meal_type_ids_json FROM recipes WHERE id = ?`,
      [recipeMainId],
    );
    expect(recipeRes.values?.[0]?.suitable_meal_type_ids_json).toBe('[]');

    // 4. Kochereignis-Snapshot nachgetragen
    const linkedEvRes = await db.query(
      `SELECT meal_type_id, meal_slot_id, meal_type_name, meal_slot_name FROM cooking_events WHERE id = ?`,
      [linkedEventId],
    );
    expect(linkedEvRes.values?.[0]).toEqual({
      meal_type_id: MEAL_TYPE_IDS.dinner,
      meal_slot_id: MEAL_SLOT_IDS.dinner_side,
      meal_type_name: 'Abendessen',
      meal_slot_name: 'Beilage',
    });

    const manualEvRes = await db.query(
      `SELECT meal_type_id, meal_slot_id, meal_type_name FROM cooking_events WHERE id = ?`,
      [manualEventId],
    );
    expect(manualEvRes.values?.[0]?.meal_type_id).toBeNull();
    expect(manualEvRes.values?.[0]?.meal_type_name).toBe('');
  });

  it('Fall A: deaktivierte Mahlzeiten verschwinden aus aktiver Struktur, Shuffle, Einkauf & Erinnerungen, behalten aber geplante Daten', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();
    const planRepo = new WeeklyPlanRepository();

    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.breakfast, true);
    const kaffee = await mealRepo.createMealType({
      name: 'Kaffeezeit',
      isActive: true,
      initialSlots: [{ name: 'Kuchen', preferredCategoryKey: 'any', isActive: true }],
    });
    expect(kaffee.slots).toHaveLength(1);

    const structureBefore = await mealRepo.listActiveMealStructure();
    expect(structureBefore.map(m => m.id)).toContain(MEAL_TYPE_IDS.breakfast);
    expect(structureBefore.map(m => m.id)).toContain(kaffee.id);

    const oatmealId = await recipeRepo.create({
      name: 'Porridge',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.breakfast],
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 5,
      ingredients: [{ name: 'Haferflocken', quantity: 100, unit: 'g' }],
      steps: ['Kochen'],
    });
    const pastaId = await recipeRepo.create({
      name: 'Penne',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.dinner],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Nudeln', quantity: 500, unit: 'g' }],
      steps: ['Kochen'],
    });

    const today = new Date(2026, 5, 1, 8, 0, 0); // Montag 2026-06-01 08:00
    const planId = await planRepo.getOrCreateWeek('2026-06-01');
    const breakfastSlotId = structureBefore
      .find(m => m.id === MEAL_TYPE_IDS.breakfast)!
      .slots.find(s => s.is_active)!.id;

    await planRepo.savePlannedItem(planId, '2026-06-01', 'main', oatmealId, 2, [], {
      mealTypeId: MEAL_TYPE_IDS.breakfast,
      mealSlotId: breakfastSlotId,
    });
    await planRepo.savePlannedItem(planId, '2026-06-01', 'main', pastaId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.dinner,
      mealSlotId: MEAL_SLOT_IDS.dinner_main,
    });

    // Frühstück deaktivieren
    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.breakfast, false);

    const activeAfter = await mealRepo.listActiveMealStructure();
    expect(activeAfter.map(m => m.id)).not.toContain(MEAL_TYPE_IDS.breakfast);

    // Shuffle enthält kein Frühstück
    const shuffleSpecs = buildActiveShuffleSlotsForDate(activeAfter);
    expect(shuffleSpecs.some(s => s.mealTypeId === MEAL_TYPE_IDS.breakfast)).toBe(false);
    expect(shuffleSpecs.some(s => s.mealTypeId === MEAL_TYPE_IDS.dinner)).toBe(true);

    // Wochen-Einkauf blendet deaktivierte Mahlzeit aus
    const week = (await planRepo.getWeek('2026-06-01'))!;
    const allRecipes = await recipeRepo.getAll();
    const extracted = extractWeeklyPlanMeals(week, allRecipes, {
      activeMealStructure: activeAfter,
    });
    expect(extracted.map(m => m.recipe.id)).toEqual([pastaId]);

    // Erinnerungen blenden deaktivierte Mahlzeit aus
    const reminderRes = await syncMealRemindersFromDatabase(
      { enabled: true, hour: 10, minute: 0 },
      today,
    );
    expect(reminderRes.reminders).toHaveLength(1);
    expect(reminderRes.reminders[0].body).toContain('Penne');
    expect(reminderRes.reminders[0].body).not.toContain('Porridge');

    // Reaktivieren stellt ursprüngliche Frühstücksplanung unbeschadet wieder her
    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.breakfast, true);
    const activeRestored = await mealRepo.listActiveMealStructure();
    const extractedRestored = extractWeeklyPlanMeals(week, allRecipes, {
      activeMealStructure: activeRestored,
    });
    expect(extractedRestored.map(m => m.recipe.id)).toEqual(
      expect.arrayContaining([oatmealId, pastaId]),
    );
  });

  it('Fall B: Gerichtsfelder anlegen, aktivieren/deaktivieren, umbenennen, umsortieren und verwendete Felder vor Löschung schützen', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();
    const planRepo = new WeeklyPlanRepository();
    const templateRepo = new WeeklyTemplateRepository();

    const dessertSlot = await mealRepo.createMealSlot({
      mealTypeId: MEAL_TYPE_IDS.dinner,
      name: 'Käseplatte',
      preferredCategoryKey: 'any',
      isActive: true,
    });
    expect(dessertSlot.name).toBe('Käseplatte');

    const renamed = await mealRepo.renameMealSlot(dessertSlot.id, 'Nachtisch', 'side');
    expect(renamed.name).toBe('Nachtisch');
    expect(renamed.preferred_category_key).toBe('side');

    await mealRepo.reorderMealSlots(MEAL_TYPE_IDS.dinner, [
      dessertSlot.id,
      MEAL_SLOT_IDS.dinner_main,
      MEAL_SLOT_IDS.dinner_soup,
      MEAL_SLOT_IDS.dinner_side,
    ]);
    let activeStructure = await mealRepo.listActiveMealStructure();
    expect(activeStructure[0].slots[0].id).toBe(dessertSlot.id);

    // Deaktiviertes Gerichtsfeld verschwindet aus aktiver Struktur
    await mealRepo.setMealSlotActive(dessertSlot.id, false);
    activeStructure = await mealRepo.listActiveMealStructure();
    expect(activeStructure[0].slots.some(s => s.id === dessertSlot.id)).toBe(false);

    // Reaktivieren + im Wochenplan & Vorlage verwenden -> deleteMealSlot muss ablehnen
    await mealRepo.setMealSlotActive(dessertSlot.id, true);
    const recipeId = await recipeRepo.create({
      name: 'Apfelstrudel',
      description: '',
      category: 'Dessert',
      default_servings: 4,
      preparation_minutes: 20,
      cooking_minutes: 30,
      ingredients: [{ name: 'Äpfel', quantity: 500, unit: 'g' }],
      steps: ['Backen'],
    });
    const planId = await planRepo.getOrCreateWeek('2026-06-08');
    await planRepo.savePlannedItem(planId, '2026-06-08', 'custom', recipeId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.dinner,
      mealSlotId: dessertSlot.id,
    });
    await templateRepo.saveTemplateFromWeek('2026-06-08', 'Dessert-Woche');

    await expect(mealRepo.deleteMealSlot(dessertSlot.id)).rejects.toThrow(
      'noch im Wochenplan oder in Vorlagen verwendet',
    );

    // Ein ungenutztes eigenes Feld kann sicher gelöscht werden
    const unusedSlot = await mealRepo.createMealSlot({
      mealTypeId: MEAL_TYPE_IDS.dinner,
      name: 'Vorspeise',
    });
    await mealRepo.deleteMealSlot(unusedSlot.id);
    expect(await mealRepo.getMealSlotById(unusedSlot.id)).toBeNull();
  });

  it('Fall C: Tagesweises Auslassen (meal_day_skips) schließt nur diesen Tag aus und erhält bestehende Planeinträge', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();
    const planRepo = new WeeklyPlanRepository();

    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.breakfast, true);
    const activeStructure = await mealRepo.listActiveMealStructure();
    const breakfastSlot = activeStructure
      .find(m => m.id === MEAL_TYPE_IDS.breakfast)!
      .slots.find(s => s.is_active)!;

    const recipeId = await recipeRepo.create({
      name: 'Rührei',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.breakfast],
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 5,
      ingredients: [{ name: 'Eier', quantity: 4, unit: 'Stück' }],
      steps: ['Braten'],
    });

    const planId = await planRepo.getOrCreateWeek('2026-06-15');
    await planRepo.savePlannedItem(planId, '2026-06-15', 'main', recipeId, 2, [], {
      mealTypeId: MEAL_TYPE_IDS.breakfast,
      mealSlotId: breakfastSlot.id,
    });
    await planRepo.savePlannedItem(planId, '2026-06-16', 'main', recipeId, 2, [], {
      mealTypeId: MEAL_TYPE_IDS.breakfast,
      mealSlotId: breakfastSlot.id,
    });

    await mealRepo.setMealDaySkipped('2026-06-15', MEAL_TYPE_IDS.breakfast, true);
    const skips = await mealRepo.listDaySkipsForDates(['2026-06-15', '2026-06-16']);
    expect(skips).toHaveLength(1);
    expect(skips[0].plan_date).toBe('2026-06-15');

    // Shuffle am 15.06. lässt Frühstück weg, am 16.06. bleibt es aktiv
    const specsDay1 = buildActiveShuffleSlotsForDate(
      activeStructure,
      new Set([MEAL_TYPE_IDS.breakfast]),
    );
    expect(specsDay1.some(s => s.mealTypeId === MEAL_TYPE_IDS.breakfast)).toBe(false);
    const specsDay2 = buildActiveShuffleSlotsForDate(activeStructure, new Set());
    expect(specsDay2.some(s => s.mealTypeId === MEAL_TYPE_IDS.breakfast)).toBe(true);

    // Einkauf überspringt nur den 15.06., nicht den 16.06.
    const week = (await planRepo.getWeek('2026-06-15'))!;
    const recipes = await recipeRepo.getAll();
    const extracted = extractWeeklyPlanMeals(week, recipes, {
      activeMealStructure: activeStructure,
      daySkips: skips,
    });
    expect(extracted.map(m => m.planDate)).toEqual(['2026-06-16']);

    // Erinnerungen überspringen den 15.06. und erinnern am 16.06.
    const reminderRes = await syncMealRemindersFromDatabase(
      { enabled: true, hour: 9, minute: 0 },
      new Date(2026, 5, 15, 7, 0, 0),
    );
    expect(reminderRes.reminders.map(r => r.date)).toEqual(['2026-06-16']);

    // Wieder aktivieren -> geplanter Eintrag vom 15.06. ist weiterhin vorhanden
    await mealRepo.setMealDaySkipped('2026-06-15', MEAL_TYPE_IDS.breakfast, false);
    const restoredSkips = await mealRepo.listDaySkipsForDates(['2026-06-15', '2026-06-16']);
    expect(restoredSkips).toHaveLength(0);
    const extractedRestored = extractWeeklyPlanMeals(week, recipes, {
      activeMealStructure: activeStructure,
      daySkips: restoredSkips,
    });
    expect(extractedRestored.map(m => m.planDate)).toEqual(['2026-06-15', '2026-06-16']);
  });

  it('Fall D: Rezept-Mahlzeiten-Eignung (suitable_meal_type_ids) wird persistiert und bei Shuffle strikt beachtet', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();

    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.breakfast, true);
    const activeStructure = await mealRepo.listActiveMealStructure();

    const universalId = await recipeRepo.create({
      name: 'Obstsalat',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 0,
      ingredients: [{ name: 'Apfel', quantity: 2, unit: 'Stück' }],
      steps: ['Schneiden'],
    });
    const dinnerOnlyId = await recipeRepo.create({
      name: 'Schweinebraten',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.dinner],
      default_servings: 4,
      preparation_minutes: 20,
      cooking_minutes: 90,
      ingredients: [{ name: 'Braten', quantity: 1, unit: 'kg' }],
      steps: ['Braten'],
    });
    const breakfastOnlyId = await recipeRepo.create({
      name: 'Pfannkuchen',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.breakfast],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 10,
      ingredients: [{ name: 'Mehl', quantity: 200, unit: 'g' }],
      steps: ['Backen'],
    });

    const loadedDinner = await recipeRepo.getById(dinnerOnlyId);
    expect(loadedDinner?.suitable_meal_type_ids).toEqual([MEAL_TYPE_IDS.dinner]);

    await recipeRepo.update(universalId, {
      name: 'Obstsalat',
      description: '',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [MEAL_TYPE_IDS.breakfast, MEAL_TYPE_IDS.dinner],
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 0,
      ingredients: [{ name: 'Apfel', quantity: 2, unit: 'Stück' }],
      steps: ['Schneiden'],
    });
    const loadedUniversal = await recipeRepo.getById(universalId);
    expect(loadedUniversal?.suitable_meal_type_ids).toEqual([
      MEAL_TYPE_IDS.breakfast,
      MEAL_TYPE_IDS.dinner,
    ]);

    expect(isRecipeSuitableForMealType({ suitable_meal_type_ids: [] }, MEAL_TYPE_IDS.breakfast)).toBe(true);
    expect(isRecipeSuitableForMealType(loadedDinner!, MEAL_TYPE_IDS.breakfast)).toBe(false);
    expect(isRecipeSuitableForMealType(loadedDinner!, MEAL_TYPE_IDS.dinner)).toBe(true);

    const recipes = await recipeRepo.getAll();
    const slotSpecs = buildActiveShuffleSlotsForDate(activeStructure);
    const breakfastSlotSpec = slotSpecs.find(s => s.mealTypeId === MEAL_TYPE_IDS.breakfast)!;
    const dinnerMainSpec = slotSpecs.find(s => s.mealSlotId === MEAL_SLOT_IDS.dinner_main)!;

    const proposals = createFlexibleShuffleProposals(
      [breakfastSlotSpec, dinnerMainSpec],
      recipes,
      [],
      [],
      { seed: 42 },
    );

    for (const proposal of proposals) {
      const bfRecipe = proposal.recipesBySlotId[breakfastSlotSpec.mealSlotId];
      const dnRecipe = proposal.recipesBySlotId[dinnerMainSpec.mealSlotId];
      if (bfRecipe) {
        expect(bfRecipe.id).not.toBe(dinnerOnlyId);
        expect(isRecipeSuitableForMealType(bfRecipe, MEAL_TYPE_IDS.breakfast)).toBe(true);
      }
      if (dnRecipe) {
        expect(dnRecipe.id).not.toBe(breakfastOnlyId);
        expect(isRecipeSuitableForMealType(dnRecipe, MEAL_TYPE_IDS.dinner)).toBe(true);
      }
    }

    const reshuffled = reshuffleFlexibleProposalSlot(
      proposals[0],
      breakfastSlotSpec.mealSlotId,
      recipes,
      [],
      [],
      { seed: 99 },
    );
    const nextBf = reshuffled.recipesBySlotId[breakfastSlotSpec.mealSlotId];
    if (nextBf) {
      expect(nextBf.id).not.toBe(dinnerOnlyId);
      expect(isRecipeSuitableForMealType(nextBf, MEAL_TYPE_IDS.breakfast)).toBe(true);
    }
  });

  it('Fall E: Historie behält Snapshot-Namen nach Umbennung/Deaktivierung und Statistik berechnet aktive Strukturwerte', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();
    const planRepo = new WeeklyPlanRepository();
    const historyRepo = new CookingHistoryRepository();

    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.lunch, true);
    const lunch = (await mealRepo.getMealTypeById(MEAL_TYPE_IDS.lunch))!;
    const lunchSlot = lunch.slots.find(s => s.is_active)!;

    const recipeId = await recipeRepo.create({
      name: 'Gemüsesuppe',
      description: '',
      category: 'Suppe',
      suitable_meal_type_ids: [],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [],
      steps: [],
    });

    const planId = await planRepo.getOrCreateWeek('2026-06-22');
    const lunchItemId = await planRepo.savePlannedItem(planId, '2026-06-22', 'main', recipeId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.lunch,
      mealSlotId: lunchSlot.id,
    });
    const dinnerItemId = await planRepo.savePlannedItem(planId, '2026-06-22', 'main', recipeId, 4, [], {
      mealTypeId: MEAL_TYPE_IDS.dinner,
      mealSlotId: MEAL_SLOT_IDS.dinner_main,
    });

    await historyRepo.markPlannedItemCooked(lunchItemId, {
      cookedAt: '2026-06-22T12:30:00.000Z',
    });
    await historyRepo.markPlannedItemCooked(dinnerItemId, {
      cookedAt: '2026-06-22T19:00:00.000Z',
    });

    // Mittagessen umbenennen & danach deaktivieren -> Historie behält ursprüngliche Snapshot-Namen!
    await mealRepo.renameMealType(MEAL_TYPE_IDS.lunch, 'Spätstück');
    await mealRepo.setMealTypeActive(MEAL_TYPE_IDS.lunch, false);

    const history = await historyRepo.getRecentHistory(10);
    const lunchEvent = history.find(e => e.planned_item_id === lunchItemId);
    expect(lunchEvent?.meal_type_name).toBe('Mittagessen');
    expect(lunchEvent?.meal_slot_name).toBe('Hauptgericht');

    const activeStructure = await mealRepo.listActiveMealStructure();
    const allRecipes = await recipeRepo.getAll();
    const stats = computeCookingStatistics(history, allRecipes, {
      referenceDate: new Date(2026, 5, 23, 12, 0, 0),
      selectedYear: 2026,
      selectedMonth: 6,
      activeMealStructure: activeStructure,
    });

    expect(stats.totalActualCooks).toBe(2);
    expect(stats.activeStructureStats?.activeMealsCount).toBe(1);
    expect(stats.activeStructureStats?.totalCooksInActiveMeals).toBe(1);
    expect(stats.activeStructureStats?.inactiveOrUnassignedCooksCount).toBe(1);
    expect(stats.activeStructureStats?.meals.map(m => m.mealTypeId)).toEqual([MEAL_TYPE_IDS.dinner]);
  });

  it('Fall F: LAN-Sync (Outbox/ConflictResolver) und verschlüsseltes Backup übertragen MealConfig, DaySkips und Rezept-Eignung vollständig', async () => {
    const dbA = await initMigratedDb();
    const dbB = await initMigratedDb();

    const mealRepo = new MealConfigRepository();
    const recipeRepo = new RecipeRepository();
    const tracking = SyncTrackingService.getInstance();
    const resolver = SyncConflictResolver.getInstance();

    // Gerät A erstellt Daten
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);

    const customMeal = await mealRepo.createMealType({
      name: 'Vesper',
      isActive: true,
      initialSlots: [{ name: 'Brotzeit', preferredCategoryKey: 'main', isActive: true }],
    });
    await mealRepo.setMealDaySkipped('2026-07-01', customMeal.id, true);
    const recipeId = await recipeRepo.create({
      name: 'Obazda',
      description: 'Bayerisch',
      category: 'Hauptgericht',
      suitable_meal_type_ids: [customMeal.id],
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 0,
      ingredients: [{ name: 'Camembert', quantity: 250, unit: 'g' }],
      steps: ['Zerdrücken'],
    });

    const outboxA = await tracking.getMissingEventsForVector(dbA, {}, 200);
    const entityTypes = new Set(outboxA.map(e => e.entity_type));
    expect(entityTypes.has('meal_type')).toBe(true);
    expect(entityTypes.has('meal_slot')).toBe(true);
    expect(entityTypes.has('meal_day_skip')).toBe(true);
    expect(entityTypes.has('recipe')).toBe(true);

    // Sync nach Gerät B
    const applyRes = await resolver.applyIncomingBatch(toIncomingEvents(outboxA), 'peer-a', dbB);
    expect(applyRes.appliedCount).toBeGreaterThanOrEqual(4);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const syncedMeal = await mealRepo.getMealTypeById(customMeal.id);
    expect(syncedMeal?.name).toBe('Vesper');
    expect(syncedMeal?.slots.map(s => s.name)).toEqual(['Brotzeit']);

    const syncedSkips = await mealRepo.listDaySkipsForDates(['2026-07-01']);
    expect(syncedSkips).toHaveLength(1);
    expect(syncedSkips[0].meal_type_id).toBe(customMeal.id);

    const syncedRecipe = await recipeRepo.getById(recipeId);
    expect(syncedRecipe?.suitable_meal_type_ids).toEqual([customMeal.id]);

    // Verschlüsseltes Backup exportieren (Gerät B) und auf frischem Gerät C wiederherstellen
    const backupService = new BackupService(createNoopMediaBridge());
    const { bytes, payload } = await backupService.exportFullBackup('Familie2026!', {
      iterations: 100_000,
    });
    expect(payload.data.mealTypes?.some(m => m.id === customMeal.id)).toBe(true);
    expect(payload.data.mealSlots?.some(s => s.meal_type_id === customMeal.id)).toBe(true);
    expect(payload.data.mealDaySkips?.some(s => s.meal_type_id === customMeal.id)).toBe(true);
    expect(payload.data.recipes.find(r => r.id === recipeId)?.suitable_meal_type_ids).toEqual([
      customMeal.id,
    ]);

    const dbC = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbC);
    const analysis = await backupService.analyzeBackup(bytes, 'Familie2026!');
    await backupService.applyBackupImport(analysis, {
      mode: 'full-restore',
      conflictResolutions: {},
    });

    const restoredMeal = await mealRepo.getMealTypeById(customMeal.id);
    expect(restoredMeal?.name).toBe('Vesper');
    const restoredSkips = await mealRepo.listDaySkipsForDates(['2026-07-01']);
    expect(restoredSkips).toHaveLength(1);
    const restoredRecipe = await recipeRepo.getById(recipeId);
    expect(restoredRecipe?.suitable_meal_type_ids).toEqual([customMeal.id]);
  });
});
