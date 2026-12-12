import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const db = {
    query: vi.fn(),
    run: vi.fn(),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  };
  return {
    db,
    getDatabase: vi.fn(),
  };
});

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({ getDatabase: mocks.getDatabase }),
  },
}));

vi.mock('./sync-tracking-service', () => ({
  SyncTrackingService: {
    getInstance: () => ({
      recordWeekTemplateSnapshot: vi.fn().mockResolvedValue(undefined),
      recordWeekTemplateDelete: vi.fn().mockResolvedValue(undefined),
      recordPlannedItemSnapshot: vi.fn().mockResolvedValue(undefined),
      recordWeeklyPlanSnapshot: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { MEAL_SLOT_IDS, MEAL_TYPE_IDS } from './meal-config-types';
import { WeeklyTemplateRepository } from './weekly-template-repository';

describe('WeeklyTemplateRepository', () => {
  let repository: WeeklyTemplateRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });
    mocks.db.beginTransaction.mockResolvedValue(undefined);
    mocks.db.commitTransaction.mockResolvedValue(undefined);
    mocks.db.rollbackTransaction.mockResolvedValue(undefined);
    repository = new WeeklyTemplateRepository();
  });

  it('speichert ausschließlich geplante Mahlzeiten einer gültigen Montagswoche als Vorlage', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [
        {
          plan_date: '2026-05-11',
          slot: 'main',
          recipe_id: 'r1',
          servings: 4,
          recipe_name: 'Nudeln',
        },
        {
          plan_date: '2026-05-13',
          slot: 'soup',
          recipe_id: 'r2',
          servings: 2,
          recipe_name: 'Tomatensuppe',
        },
      ],
    });

    const saved = await repository.saveTemplateFromWeek('2026-05-11', '  Schnelle Woche  ');

    expect(saved.name).toBe('Schnelle Woche');
    expect(saved.items.map(i => [i.day_offset, i.slot, i.recipe_id])).toEqual([
      [0, 'main', 'r1'],
      [2, 'soup', 'r2'],
    ]);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining("i.status = 'planned'"),
      ['2026-05-11'],
    );
  });

  it('lehnt Speichern ab, wenn keine geplanten Mahlzeiten vorhanden sind', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.saveTemplateFromWeek('2026-05-11', 'Leere Woche'),
    ).rejects.toThrow('keine geplanten Mahlzeiten');
  });

  it('erkennt geplante und bereits gekochte Konflikte beim Übertragen und schützt gekochte Einträge', async () => {
    const preview = {
      sourceKind: 'template' as const,
      sourceLabel: 'Vorlage „Lieblingswoche“',
      targetWeekStartDate: '2026-05-18',
      entries: [
        {
          dayOffset: 0,
          targetDate: '2026-05-18',
          mealTypeId: MEAL_TYPE_IDS.dinner,
          mealSlotId: MEAL_SLOT_IDS.dinner_main,
          slot: 'main' as const,
          recipeId: 'r-new-1',
          recipeName: 'Curry',
          servings: 4,
        },
        {
          dayOffset: 1,
          targetDate: '2026-05-19',
          mealTypeId: MEAL_TYPE_IDS.dinner,
          mealSlotId: MEAL_SLOT_IDS.dinner_main,
          slot: 'main' as const,
          recipeId: 'r-new-2',
          recipeName: 'Pizza',
          servings: 4,
        },
        {
          dayOffset: 2,
          targetDate: '2026-05-20',
          mealTypeId: MEAL_TYPE_IDS.dinner,
          mealSlotId: MEAL_SLOT_IDS.dinner_main,
          slot: 'main' as const,
          recipeId: 'r-new-3',
          recipeName: 'Risotto',
          servings: 3,
        },
      ],
      conflicts: [],
      plannedConflictCount: 1,
      cookedConflictCount: 1,
      skippedMissingRecipeCount: 0,
      skippedInactiveMealCount: 0,
    };

    // getOrCreateWeek query -> returns existing week plan id
    mocks.db.query
      .mockResolvedValueOnce({ values: [{ id: 'plan-target' }] })
      // day 0: planned conflict
      .mockResolvedValueOnce({ values: [{ id: 'existing-planned-1' }] })
      .mockResolvedValueOnce({ values: [] })
      // day 1: cooked conflict (must NEVER be overwritten)
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [{ id: 'existing-cooked-2' }] })
      // day 2: free slot
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] });

    const result = await repository.applyPreviewToTargetWeek(preview, 'overwrite-planned');

    expect(result).toEqual({
      appliedCount: 2,
      skippedConflictCount: 0,
      skippedCookedCount: 1,
    });
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(2);
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE planned_items'),
      expect.arrayContaining(['plan-target', 'r-new-1', 4, 'existing-planned-1']),
      false,
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO planned_items'),
      expect.arrayContaining([
        'plan-target',
        '2026-05-20',
        MEAL_TYPE_IDS.dinner,
        MEAL_SLOT_IDS.dinner_main,
        'main',
        'r-new-3',
        3,
      ]),
      false,
    );
  });
});
