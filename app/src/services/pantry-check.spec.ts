import { describe, expect, it } from 'vitest';
import {
  MEAL_SLOT_IDS,
  MEAL_TYPE_IDS,
  type MealDaySkipRecord,
  type MealSlotRecord,
  type MealTypeWithSlots,
} from './meal-config-types';
import {
  buildPantryShoppingProposal,
  buildSingleIngredientShoppingAddition,
  computePantryStockMutation,
  evaluateWeeklyPlanDayStatuses,
  evaluateWeeklyPlanPantry,
  formatPantryCheckQuantity,
  proposalItemsToApprovedAdditions,
  suggestAlternativeRecipes,
} from './pantry-check-service';
import {
  normalizePantryName,
  type PantryItem,
  type StorageLocation,
} from './pantry-repository';
import type { Recipe } from './recipe-repository';
import { normalizeShoppingItemName } from './shopping-repository';
import type { ShoppingItem } from './shopping-types';
import type { PlannedItem, WeeklyPlan, WeeklyPlanDay } from './weekly-plan-repository';

const TS = '2026-12-27T08:00:00.000Z';

function makeSlot(overrides: Partial<MealSlotRecord> & Pick<MealSlotRecord, 'id' | 'meal_type_id' | 'name' | 'slot_key'>): MealSlotRecord {
  return {
    preferred_category_key: 'any',
    sort_order: 0,
    is_active: true,
    is_system: true,
    archived_at: null,
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

function makeMealType(overrides: Partial<MealTypeWithSlots> & Pick<MealTypeWithSlots, 'id' | 'name' | 'slots'>): MealTypeWithSlots {
  return {
    sort_order: 0,
    is_active: true,
    is_system: true,
    archived_at: null,
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

function makeRecipe(
  id: string,
  name: string,
  ingredients: Recipe['ingredients'],
  defaultServings = 4,
): Recipe {
  return {
    id,
    name,
    description: '',
    category: 'Hauptgericht',
    suitable_meal_type_ids: [],
    default_servings: defaultServings,
    preparation_minutes: 15,
    cooking_minutes: 20,
    ingredients,
    steps: ['Zubereiten'],
    main_photo_id: null,
    is_favorite: false,
    created_at: TS,
    updated_at: TS,
    archived_at: null,
  };
}

function makePantryItem(
  id: string,
  name: string,
  quantity: number | null,
  unit: string,
  storageLocationId: string | null = 'loc-pantry',
): PantryItem {
  return {
    id,
    name,
    normalized_name: normalizePantryName(name),
    quantity,
    unit,
    storage_location_id: storageLocationId,
    product_photo_id: null,
    best_before_date: null,
    brand: '',
    barcode: '',
    purchase_price: null,
    last_purchased_at: null,
    applied_movement_ids: [],
    created_at: TS,
    updated_at: TS,
  };
}

function makeShoppingItem(
  id: string,
  name: string,
  quantity: number | null,
  unit: string,
  status: ShoppingItem['status'] = 'open',
): ShoppingItem {
  return {
    id,
    name,
    normalized_name: normalizeShoppingItemName(name),
    quantity,
    unit,
    category: 'Sonstiges',
    note: '',
    preferred_store: '',
    recipe_id: null,
    recipe_name: '',
    status,
    checked_at: null,
    archived_at: null,
    bought_quantity: null,
    bought_at: null,
    bought_by_device_id: '',
    purchase_id: null,
    pantry_item_id: null,
    brand: '',
    barcode: '',
    purchase_price: null,
    best_before_date: null,
    storage_location_id: null,
    product_photo_id: null,
    created_by_device_id: 'dev-1',
    updated_by_device_id: 'dev-1',
    created_at: TS,
    updated_at: TS,
  };
}

function makePlannedItem(overrides: Partial<PlannedItem> & Pick<PlannedItem, 'id' | 'plan_date' | 'recipe_id'>): PlannedItem {
  return {
    plan_id: 'week-1',
    meal_type_id: MEAL_TYPE_IDS.dinner,
    meal_slot_id: MEAL_SLOT_IDS.dinner_main,
    slot: 'main',
    servings: 4,
    status: 'planned',
    completion_type: null,
    attendees: [],
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

function makeWeekPlan(days: Array<{ date: string; items: PlannedItem[] }>): WeeklyPlan {
  const mappedDays: WeeklyPlanDay[] = days.map((d, idx) => ({
    id: `day-${idx}`,
    plan_date: d.date,
    attendees: [],
    planned_items: d.items,
    shuffleConfirmedProposalKey: null,
  }));
  return {
    id: 'week-1',
    week_start_date: days[0]?.date ?? '2026-12-21',
    created_at: TS,
    updated_at: TS,
    days: mappedDays,
  };
}

const DEFAULT_LOCATIONS: StorageLocation[] = [
  {
    id: 'loc-fridge',
    name: 'Kühlschrank',
    parent_id: null,
    sort_order: 0,
    photo_id: null,
    created_at: TS,
    updated_at: TS,
  },
  {
    id: 'loc-pantry',
    name: 'Vorratskammer',
    parent_id: null,
    sort_order: 1,
    photo_id: null,
    created_at: TS,
    updated_at: TS,
  },
];

const DEFAULT_MEAL_STRUCTURE: MealTypeWithSlots[] = [
  makeMealType({
    id: MEAL_TYPE_IDS.breakfast,
    name: 'Frühstück',
    sort_order: 0,
    slots: [
      makeSlot({
        id: MEAL_SLOT_IDS.breakfast_main,
        meal_type_id: MEAL_TYPE_IDS.breakfast,
        name: 'Hauptgericht',
        slot_key: 'main',
      }),
    ],
  }),
  makeMealType({
    id: MEAL_TYPE_IDS.lunch,
    name: 'Mittagessen',
    sort_order: 1,
    slots: [
      makeSlot({
        id: MEAL_SLOT_IDS.lunch_main,
        meal_type_id: MEAL_TYPE_IDS.lunch,
        name: 'Hauptgericht',
        slot_key: 'main',
      }),
    ],
  }),
  makeMealType({
    id: MEAL_TYPE_IDS.dinner,
    name: 'Abendessen',
    sort_order: 2,
    slots: [
      makeSlot({
        id: MEAL_SLOT_IDS.dinner_main,
        meal_type_id: MEAL_TYPE_IDS.dinner,
        name: 'Hauptgericht',
        slot_key: 'main',
      }),
      makeSlot({
        id: MEAL_SLOT_IDS.dinner_side,
        meal_type_id: MEAL_TYPE_IDS.dinner,
        name: 'Beilage',
        slot_key: 'side',
        sort_order: 1,
      }),
    ],
  }),
];

describe('pantry-check-service', () => {
  it('reports missing ingredients for today with exact headline, shortfall quantities and shopping hint', () => {
    const recipe = makeRecipe('r-gratin', 'Kartoffelgratin', [
      { name: 'Kartoffeln', quantity: 500, unit: 'g' },
      { name: 'Sahne', quantity: 200, unit: 'ml' },
      { name: 'Eier', quantity: 2, unit: 'Stück' },
      { name: 'Butter', quantity: 50, unit: 'g' },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-gratin', servings: 4 })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [
        makePantryItem('pi-butter', 'Butter', 250, 'g', 'loc-fridge'),
      ],
      locations: DEFAULT_LOCATIONS,
      openShoppingItems: [
        makeShoppingItem('si-sahne', 'Sahne', 200, 'ml', 'open'),
      ],
      targetDateIso: '2026-12-27',
    });

    expect(result.overallStatus).toBe('missing');
    expect(result.headline).toBe('Für heute fehlen noch 3 Zutaten!');
    expect(result.missingCount).toBe(3);
    expect(result.availableCount).toBe(1);
    expect(result.needsCheckCount).toBe(0);

    const sahne = result.missingItems.find(i => i.name === 'Sahne');
    expect(sahne).toBeDefined();
    expect(sahne?.shortfallDisplay).toBe('200 ml');
    expect(sahne?.onShoppingList).not.toBeNull();
    expect(sahne?.onShoppingList?.display).toBe('200 ml');

    const butter = result.availableItems.find(i => i.name === 'Butter');
    expect(butter?.matchedLocationLabel).toBe('Kühlschrank');
  });

  it('reports all-available green status for today when every ingredient is covered', () => {
    const recipe = makeRecipe('r-pasta', 'Butter-Pasta', [
      { name: 'Nudeln', quantity: 400, unit: 'g' },
      { name: 'Butter', quantity: 50, unit: 'g' },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-pasta' })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [
        makePantryItem('pi-1', 'Nudeln', 1, 'kg'),
        makePantryItem('pi-2', 'Butter', 250, 'g', 'loc-fridge'),
      ],
      locations: DEFAULT_LOCATIONS,
      targetDateIso: '2026-12-27',
    });

    expect(result.overallStatus).toBe('all-available');
    expect(result.headline).toBe('Alles vorhanden – du kannst heute alles zubereiten!');
    expect(result.missingCount).toBe(0);
    expect(result.needsCheckCount).toBe(0);
    expect(result.availableCount).toBe(2);
  });

  it('never falsely claims all-available when unit mismatches, missing quantities, similar names or broken links occur', () => {
    const recipe = makeRecipe('r-check', 'Prüfrezept', [
      { name: 'Mehl', quantity: 500, unit: 'g' },
      { name: 'Salz', quantity: null, unit: '' },
      { name: 'Zucker', quantity: 100, unit: 'g' },
      { name: 'Kartoffel', quantity: 400, unit: 'g' },
      {
        name: 'Spezialöl',
        quantity: 2,
        unit: 'EL',
        pantry_link_mode: 'linked',
        pantry_item_id: 'does-not-exist',
      },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-check' })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [
        makePantryItem('pi-mehl', 'Mehl', 2, 'EL'),
        makePantryItem('pi-salz', 'Salz', 500, 'g'),
        makePantryItem('pi-zucker', 'Zucker', null, 'g'),
        makePantryItem('pi-kartoffeln', 'Kartoffeln', 1, 'kg'),
      ],
      targetDateIso: '2026-12-27',
    });

    expect(result.overallStatus).toBe('needs-check');
    expect(result.headline).toBe('Einige Zutaten konnten noch nicht vollständig geprüft werden.');
    expect(result.needsCheckCount).toBe(5);
    expect(result.missingCount).toBe(0);
    expect(result.availableCount).toBe(0);
    expect(
      result.needsCheckItems.find(i => i.name === 'Kartoffel')?.similarPantryNames,
    ).toContain('Kartoffeln');
  });

  it('aggregates identical ingredients across Mon/Wed/Fri into a single demand and shortfall', () => {
    const mon = makeRecipe('r-mon', 'Kartoffelsuppe', [
      { name: 'Kartoffeln', quantity: 500, unit: 'g' },
    ]);
    const wed = makeRecipe('r-wed', 'Bratkartoffeln', [
      { name: 'Kartoffeln', quantity: 700, unit: 'g' },
    ]);
    const fri = makeRecipe('r-fri', 'Kartoffelstampf', [
      { name: 'Kartoffeln', quantity: 300, unit: 'g' },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-mon', plan_date: '2026-12-21', recipe_id: 'r-mon' })],
      },
      {
        date: '2026-12-23',
        items: [makePlannedItem({ id: 'p-wed', plan_date: '2026-12-23', recipe_id: 'r-wed' })],
      },
      {
        date: '2026-12-25',
        items: [makePlannedItem({ id: 'p-fri', plan_date: '2026-12-25', recipe_id: 'r-fri' })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [mon, wed, fri],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-k', 'Kartoffeln', 1, 'kg')],
    });

    expect(result.overallStatus).toBe('missing');
    expect(result.headline).toBe('Für diese Woche fehlt noch 1 Zutat.');
    expect(result.missingItems).toHaveLength(1);

    const potato = result.missingItems[0];
    expect(potato.requiredQuantity).toBe(1.5);
    expect(potato.requiredUnit).toBe('kg');
    expect(potato.requiredDisplay).toBe('1,5 kg');
    expect(potato.availableQuantity).toBe(1);
    expect(potato.availableUnit).toBe('kg');
    expect(potato.shortfallQuantity).toBe(500);
    expect(potato.shortfallUnit).toBe('g');
    expect(potato.sourceMeals).toHaveLength(3);
  });

  it('scales ingredient demand by actual planned servings', () => {
    const recipe = makeRecipe(
      'r-suppe',
      'Linsensuppe',
      [{ name: 'Linsen', quantity: 200, unit: 'g' }],
      2,
    );

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-21', recipe_id: 'r-suppe', servings: 6 })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-l', 'Linsen', 500, 'g')],
    });

    expect(result.overallStatus).toBe('missing');
    expect(result.missingItems[0].requiredQuantity).toBe(600);
    expect(result.missingItems[0].availableQuantity).toBe(500);
    expect(result.missingItems[0].shortfallQuantity).toBe(100);
  });

  it('excludes cooked meals, skipped meals, and deactivated meal types/slots from week demand', () => {
    const activeRecipe = makeRecipe('r-active', 'Gemüsepfanne', [
      { name: 'Paprika', quantity: 2, unit: 'Stück' },
    ]);
    const cookedRecipe = makeRecipe('r-cooked', 'Schon gekocht', [
      { name: 'Trüffel', quantity: 100, unit: 'g' },
    ]);
    const skippedRecipe = makeRecipe('r-skip', 'Ausgelassenes Frühstück', [
      { name: 'Haferflocken', quantity: 300, unit: 'g' },
    ]);
    const inactiveRecipe = makeRecipe('r-inactive', 'Deaktiviertes Mittagessen', [
      { name: 'Safran', quantity: 5, unit: 'g' },
    ]);

    const mealStructure = [
      DEFAULT_MEAL_STRUCTURE[0], // breakfast active
      makeMealType({
        ...DEFAULT_MEAL_STRUCTURE[1],
        is_active: false, // lunch deactivated
      }),
      DEFAULT_MEAL_STRUCTURE[2], // dinner active
    ];

    const daySkips: MealDaySkipRecord[] = [
      {
        id: 'skip-1',
        plan_date: '2026-12-21',
        meal_type_id: MEAL_TYPE_IDS.breakfast,
        is_skipped: true,
        updated_by_device_id: 'dev-1',
        created_at: TS,
        updated_at: TS,
      },
    ];

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [
          makePlannedItem({
            id: 'p-active',
            plan_date: '2026-12-21',
            recipe_id: 'r-active',
          }),
          makePlannedItem({
            id: 'p-cooked',
            plan_date: '2026-12-21',
            meal_slot_id: MEAL_SLOT_IDS.dinner_side,
            slot: 'side',
            recipe_id: 'r-cooked',
            status: 'cooked',
            completion_type: 'cooked',
          }),
          makePlannedItem({
            id: 'p-skip',
            plan_date: '2026-12-21',
            meal_type_id: MEAL_TYPE_IDS.breakfast,
            meal_slot_id: MEAL_SLOT_IDS.breakfast_main,
            recipe_id: 'r-skip',
          }),
          makePlannedItem({
            id: 'p-inactive',
            plan_date: '2026-12-21',
            meal_type_id: MEAL_TYPE_IDS.lunch,
            meal_slot_id: MEAL_SLOT_IDS.lunch_main,
            recipe_id: 'r-inactive',
          }),
        ],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [activeRecipe, cookedRecipe, skippedRecipe, inactiveRecipe],
      activeMealStructure: mealStructure,
      daySkips,
      pantryItems: [makePantryItem('pi-paprika', 'Paprika', 3, 'Stück')],
    });

    expect(result.plannedMealCount).toBe(1);
    expect(result.overallStatus).toBe('all-available');
    expect(result.headline).toBe('Alle Zutaten für diese Woche sind vorhanden.');
    expect(result.items.map(i => i.name)).toEqual(['Paprika']);
  });

  it('respects explicit pantry_link_mode none and linked pantry_item_id', () => {
    const recipe = makeRecipe('r-links', 'Gewürztes Brot', [
      {
        name: 'Leitungswasser',
        quantity: 300,
        unit: 'ml',
        pantry_link_mode: 'none',
      },
      {
        name: 'Bio-Vollkornmehl',
        quantity: 500,
        unit: 'g',
        pantry_link_mode: 'linked',
        pantry_item_id: 'pi-mehl-real',
      },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-21', recipe_id: 'r-links' })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-mehl-real', 'Dinkelmehl Type 1050', 1, 'kg')],
    });

    expect(result.overallStatus).toBe('all-available');
    expect(result.optedOutCount).toBe(1);
    expect(result.availableCount).toBe(1);
    expect(result.availableItems[0].matchedPantryItemName).toBe('Dinkelmehl Type 1050');
  });

  it('shares a single pantry stock pool across multiple ingredients referencing the same item', () => {
    const recipe = makeRecipe('r-pool', 'Doppelte Nutzung', [
      {
        name: 'Milch (Teig)',
        quantity: 600,
        unit: 'ml',
        pantry_link_mode: 'linked',
        pantry_item_id: 'pi-milk',
      },
      {
        name: 'Milch (Sauce)',
        quantity: 600,
        unit: 'ml',
        pantry_link_mode: 'linked',
        pantry_item_id: 'pi-milk',
      },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-21', recipe_id: 'r-pool' })],
      },
    ]);

    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-milk', 'Vollmilch', 1, 'l', 'loc-fridge')],
    });

    expect(result.overallStatus).toBe('missing');
    expect(result.availableCount).toBe(0);
    expect(result.missingCount).toBe(1);
    expect(result.missingItems[0].requiredQuantity).toBe(1.2);
    expect(result.missingItems[0].requiredUnit).toBe('l');
    expect(result.missingItems[0].availableQuantity).toBe(1);
    expect(result.missingItems[0].availableUnit).toBe('l');
    expect(result.missingItems[0].shortfallQuantity).toBe(200);
    expect(result.missingItems[0].shortfallUnit).toBe('ml');
    expect(result.missingItems[0].sourceMeals).toHaveLength(2);
  });

  it('returns no-meals when plan is null or all meals are cooked', () => {
    const nullResult = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: null,
      recipes: [],
      pantryItems: [],
    });
    expect(nullResult.overallStatus).toBe('no-meals');

    const cookedPlan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [
          makePlannedItem({
            id: 'p-c',
            plan_date: '2026-12-27',
            recipe_id: 'r-1',
            status: 'cooked',
          }),
        ],
      },
    ]);
    const cookedResult = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: cookedPlan,
      recipes: [makeRecipe('r-1', 'Fertig', [{ name: 'Salz', quantity: 5, unit: 'g' }])],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [],
    });
    expect(cookedResult.overallStatus).toBe('no-meals');
  });

  it('formats quantities and German week needs-check headline cleanly', () => {
    expect(formatPantryCheckQuantity(1500, 'g')).toBe('1.500 g');
    expect(formatPantryCheckQuantity(500, 'g')).toBe('500 g');
    expect(formatPantryCheckQuantity(2, 'Stück')).toBe('2 Stück');

    const recipe = makeRecipe('r-unclear', 'Unklar', [
      { name: 'Gewürz', quantity: null, unit: '' },
      { name: 'Kräuter', quantity: null, unit: '' },
      { name: 'Öl', quantity: 2, unit: 'EL' },
    ]);
    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-21', recipe_id: 'r-unclear' })],
      },
    ]);
    const result = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-ol', 'Öl', 500, 'ml')],
    });
    expect(result.overallStatus).toBe('needs-check');
    expect(result.headline).toBe('3 Zutaten müssen noch geprüft werden.');
  });

  it('computes per-day pantry status indicators and weekday labels for weekly view', () => {
    const mon = makeRecipe('r-mon', 'Kartoffelsuppe', [
      { name: 'Kartoffeln', quantity: 500, unit: 'g' },
    ]);
    const tue = makeRecipe('r-tue', 'Butter-Nudeln', [
      { name: 'Nudeln', quantity: 300, unit: 'g' },
    ]);

    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-mon', plan_date: '2026-12-21', recipe_id: 'r-mon' })],
      },
      {
        date: '2026-12-22',
        items: [makePlannedItem({ id: 'p-tue', plan_date: '2026-12-22', recipe_id: 'r-tue' })],
      },
      {
        date: '2026-12-23',
        items: [],
      },
    ]);

    const dayStatuses = evaluateWeeklyPlanDayStatuses({
      weekPlan: plan,
      recipes: [mon, tue],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-nudeln', 'Nudeln', 500, 'g')],
    });

    expect(dayStatuses['2026-12-21'].overallStatus).toBe('missing');
    expect(dayStatuses['2026-12-21'].missingCount).toBe(1);
    expect(dayStatuses['2026-12-22'].overallStatus).toBe('all-available');
    expect(dayStatuses['2026-12-23'].overallStatus).toBe('no-meals');

    const weekRes = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [mon, tue],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-nudeln', 'Nudeln', 500, 'g')],
    });
    expect(weekRes.missingItems[0].sourceMeals[0].weekdayLabel).toBe('Montag');
  });

  it('distinguishes Action A (replace total) from Action B (add receipt) with safe unit checks', () => {
    const replaced = computePantryStockMutation({
      mode: 'replace',
      existingQuantity: 1,
      existingUnit: 'kg',
      inputQuantity: 1200,
      inputUnit: 'g',
    });
    expect(replaced).toEqual({ ok: true, quantity: 1.2, unit: 'kg' });

    const added = computePantryStockMutation({
      mode: 'add',
      existingQuantity: 1,
      existingUnit: 'kg',
      inputQuantity: 500,
      inputUnit: 'g',
    });
    expect(added).toEqual({ ok: true, quantity: 1.5, unit: 'kg' });

    const incompatible = computePantryStockMutation({
      mode: 'add',
      existingQuantity: 500,
      existingUnit: 'g',
      inputQuantity: 200,
      inputUnit: 'ml',
    });
    expect(incompatible.ok).toBe(false);
  });

  it('builds single-ingredient shopping additions using only net shortfall and merging open duplicates', () => {
    const recipe = makeRecipe('r-pot', 'Kartoffelauflauf', [
      { name: 'Kartoffeln', quantity: 1500, unit: 'g' },
      { name: 'Sahne', quantity: 200, unit: 'ml' },
    ]);
    const plan = makeWeekPlan([
      {
        date: '2026-12-21',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-21', recipe_id: 'r-pot' })],
      },
    ]);
    const weekRes = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-pot', 'Kartoffeln', 1, 'kg')],
      openShoppingItems: [makeShoppingItem('si-pot', 'Kartoffeln', 300, 'g', 'open')],
    });

    const potItem = weekRes.missingItems.find(i => i.name === 'Kartoffeln')!;
    const mergedOp = buildSingleIngredientShoppingAddition({
      item: potItem,
      openShoppingItems: [makeShoppingItem('si-pot', 'Kartoffeln', 300, 'g', 'open')],
    });
    expect(mergedOp.mode).toBe('merge');
    expect(mergedOp.existingItemId).toBe('si-pot');
    // 1.500 g Bedarf - 1.000 g Vorrat = 500 g Fehlmenge; 300 g bereits offen -> 200 g dazu = 500 g gesamt
    expect(mergedOp.quantity).toBe(500);
    expect(mergedOp.unit).toBe('g');

    const sahneItem = weekRes.missingItems.find(i => i.name === 'Sahne')!;
    const createOp = buildSingleIngredientShoppingAddition({
      item: sahneItem,
      openShoppingItems: [],
    });
    expect(createOp.mode).toBe('create');
    expect(createOp.quantity).toBe(200);
    expect(createOp.unit).toBe('ml');
    expect(createOp.category).toBe('Milchprodukte');
  });

  it('calculates net shopping proposal (demand - pantry - open list) and merges without duplicates', () => {
    const recipe = makeRecipe('r-kart', 'Kartoffelpfanne', [
      { name: 'Kartoffeln', quantity: 1000, unit: 'g' },
      { name: 'Sahne', quantity: 200, unit: 'ml' },
    ]);
    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-kart' })],
      },
    ]);
    const openList = [
      makeShoppingItem('si-kart', 'Kartoffeln', 200, 'g', 'open'),
      makeShoppingItem('si-sahne', 'Sahne', 250, 'ml', 'open'),
    ];
    const check = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [makePantryItem('pi-kart', 'Kartoffeln', 400, 'g')],
      openShoppingItems: openList,
      targetDateIso: '2026-12-27',
    });

    const proposal = buildPantryShoppingProposal({
      result: check,
      openShoppingItems: openList,
    });

    expect(proposal.pendingCount).toBe(1);
    expect(proposal.coveredCount).toBe(1);

    const pot = proposal.items.find(i => i.name === 'Kartoffeln')!;
    expect(pot.requiredDisplay).toBe('1.000 g');
    expect(pot.availableDisplay).toBe('400 g');
    expect(pot.onShoppingListDisplay).toBe('200 g');
    expect(pot.additionalQuantity).toBe(400);
    expect(pot.additionalUnit).toBe('g');
    expect(pot.selected).toBe(true);
    expect(pot.coveredByShoppingList).toBe(false);

    const sahne = proposal.items.find(i => i.name === 'Sahne')!;
    expect(sahne.coveredByShoppingList).toBe(true);
    expect(sahne.selected).toBe(false);
    expect(sahne.additionalQuantity).toBe(0);

    const ops = proposalItemsToApprovedAdditions(proposal.items, openList);
    expect(ops).toHaveLength(1);
    expect(ops[0].mode).toBe('merge');
    expect(ops[0].existingItemId).toBe('si-kart');
    expect(ops[0].quantity).toBe(600);
    expect(ops[0].unit).toBe('g');
  });

  it('prevents double-adding when switching from Today proposal to full Week proposal', () => {
    const todayRecipe = makeRecipe('r-today', 'Kartoffelsuppe', [
      { name: 'Kartoffeln', quantity: 800, unit: 'g' },
    ]);
    const wedRecipe = makeRecipe('r-wed', 'Bratkartoffeln', [
      { name: 'Kartoffeln', quantity: 200, unit: 'g' },
    ]);
    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-today' })],
      },
      {
        date: '2026-12-28',
        items: [makePlannedItem({ id: 'p-2', plan_date: '2026-12-28', recipe_id: 'r-wed' })],
      },
    ]);
    const pantry = [makePantryItem('pi-kart', 'Kartoffeln', 400, 'g')];

    // 1. Heute: 800 g - 400 g = 400 g fehlen -> auf Einkaufsliste übernommen
    const todayCheck = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [todayRecipe, wedRecipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: pantry,
      openShoppingItems: [],
      targetDateIso: '2026-12-27',
    });
    const todayProposal = buildPantryShoppingProposal({
      result: todayCheck,
      openShoppingItems: [],
    });
    expect(todayProposal.items[0].additionalQuantity).toBe(400);

    // 2. Woche danach mit den bereits offenen 400 g: 1.000 g - 400 g Vorrat - 400 g offen = nur 200 g zusätzlich!
    const openAfterToday = [makeShoppingItem('si-kart', 'Kartoffeln', 400, 'g', 'open')];
    const weekCheck = evaluateWeeklyPlanPantry({
      scope: 'week',
      weekPlan: plan,
      recipes: [todayRecipe, wedRecipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: pantry,
      openShoppingItems: openAfterToday,
    });
    const weekProposal = buildPantryShoppingProposal({
      result: weekCheck,
      openShoppingItems: openAfterToday,
    });
    expect(weekProposal.items[0].additionalQuantity).toBe(200);
    expect(weekProposal.items[0].additionalUnit).toBe('g');

    const weekOps = proposalItemsToApprovedAdditions(weekProposal.items, openAfterToday);
    expect(weekOps).toHaveLength(1);
    expect(weekOps[0].mode).toBe('merge');
    expect(weekOps[0].quantity).toBe(600);
    expect(weekOps[0].unit).toBe('g');
  });

  it('skips unselected proposal items, includes manual items, and flags incompatible open-list units safely', () => {
    const recipe = makeRecipe('r-units', 'Teig', [
      { name: 'Mehl', quantity: 500, unit: 'g' },
      { name: 'Milch', quantity: 500, unit: 'ml' },
    ]);
    const plan = makeWeekPlan([
      {
        date: '2026-12-27',
        items: [makePlannedItem({ id: 'p-1', plan_date: '2026-12-27', recipe_id: 'r-units' })],
      },
    ]);
    const openList = [
      makeShoppingItem('si-mehl', 'Mehl', 2, 'EL', 'open'),
    ];
    const check = evaluateWeeklyPlanPantry({
      scope: 'today',
      weekPlan: plan,
      recipes: [recipe],
      activeMealStructure: DEFAULT_MEAL_STRUCTURE,
      pantryItems: [],
      openShoppingItems: openList,
      targetDateIso: '2026-12-27',
    });

    const proposal = buildPantryShoppingProposal({
      result: check,
      openShoppingItems: openList,
    });
    const mehl = proposal.items.find(i => i.name === 'Mehl')!;
    expect(mehl.incompatibleListUnit).toBe(true);
    expect(mehl.additionalQuantity).toBe(500);
    expect(mehl.additionalUnit).toBe('g');

    const milk = proposal.items.find(i => i.name === 'Milch')!;
    milk.selected = false;

    const ops = proposalItemsToApprovedAdditions(
      [
        ...proposal.items,
        {
          key: 'manual-1',
          name: 'Zimt',
          normalizedName: 'zimt',
          category: 'Gewürze & Backzutaten',
          isManual: true,
          selected: true,
          requiredDisplay: '–',
          availableDisplay: '–',
          onShoppingListDisplay: '0',
          shortfallQuantity: null,
          shortfallUnit: '',
          shortfallDisplay: '–',
          existingShoppingItemId: null,
          existingShoppingQuantity: null,
          existingShoppingUnit: '',
          additionalQuantity: 1,
          additionalUnit: 'Glas',
          coveredByShoppingList: false,
          incompatibleListUnit: false,
          recipeId: null,
          recipeName: '',
          sourceMealsCount: 0,
        },
      ],
      openList,
    );

    expect(ops).toHaveLength(2);
    const mehlOp = ops.find(o => o.name === 'Mehl')!;
    expect(mehlOp.mode).toBe('merge');
    expect(mehlOp.quantity).toBe(2);
    expect(mehlOp.unit).toBe('EL');
    expect(mehlOp.note).toContain('Zusätzlich benötigt: 500 g');

    const zimtOp = ops.find(o => o.name === 'Zimt')!;
    expect(zimtOp.mode).toBe('create');
    expect(zimtOp.quantity).toBe(1);
    expect(zimtOp.unit).toBe('Glas');
  });

  it('suggests rule-based alternative recipes fully covered by pantry and respecting preferences', () => {
    const pastaOk = makeRecipe('r-pasta', 'Knoblauch-Nudeln', [
      { name: 'Nudeln', quantity: 400, unit: 'g' },
      { name: 'Olivenöl', quantity: 30, unit: 'ml' },
    ]);
    const likedOk = makeRecipe('r-reis', 'Butter-Reis', [
      { name: 'Reis', quantity: 300, unit: 'g' },
    ]);
    const dislikedOk = makeRecipe('r-disliked', 'Abgelehnter Reis', [
      { name: 'Reis', quantity: 300, unit: 'g' },
    ]);
    const missingIngredients = makeRecipe('r-steak', 'Rindersteak', [
      { name: 'Steak', quantity: 500, unit: 'g' },
    ]);
    const alreadyPlanned = makeRecipe('r-planned', 'Schon geplant', [
      { name: 'Reis', quantity: 200, unit: 'g' },
    ]);

    const suggestions = suggestAlternativeRecipes({
      targetMealDate: '2026-12-27',
      targetMealTypeId: MEAL_TYPE_IDS.dinner,
      targetMealSlotId: MEAL_SLOT_IDS.dinner_main,
      targetServings: 4,
      excludeRecipeIds: ['r-current'],
      plannedThisWeekRecipeIds: ['r-planned'],
      recipes: [pastaOk, likedOk, dislikedOk, missingIngredients, alreadyPlanned],
      pantryItems: [
        makePantryItem('pi-1', 'Nudeln', 1, 'kg'),
        makePantryItem('pi-2', 'Olivenöl', 500, 'ml'),
        makePantryItem('pi-3', 'Reis', 1, 'kg'),
      ],
      preferences: [
        { id: 'pref-1', member_id: 'm-1', recipe_id: 'r-reis', preference: 'likes' },
        { id: 'pref-2', member_id: 'm-1', recipe_id: 'r-disliked', preference: 'dislikes' },
      ],
      memberIds: ['m-1'],
    });

    expect(suggestions.map(s => s.recipe.id)).toEqual(['r-reis', 'r-pasta']);
    expect(suggestions[0].reason).toContain('Alle Zutaten vorhanden');
    expect(suggestions[0].reason).toContain('1 Favorit');
  });
});
