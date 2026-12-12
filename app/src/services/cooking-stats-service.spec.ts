import { describe, expect, it } from 'vitest';
import { computeCookingStatistics } from './cooking-stats-service';
import type { CookingHistoryEntry } from './cooking-history-repository';
import type { Recipe } from './recipe-repository';

function makeRecipe(overrides: Partial<Recipe> & { id: string; name: string }): Recipe {
  return {
    main_photo_id: null,
    description: '',
    category: 'Hauptgericht',
    suitable_meal_type_ids: [],
    default_servings: 4,
    preparation_minutes: 10,
    cooking_minutes: 20,
    is_favorite: false,
    ingredients: [],
    steps: [],
    created_at: '2026-01-01T10:00:00.000Z',
    updated_at: '2026-01-01T10:00:00.000Z',
    archived_at: null,
    ...overrides,
  };
}

function makeEntry(
  overrides: Partial<CookingHistoryEntry> & {
    id: string;
    recipe_id: string;
    recipe_name: string;
    cooked_at: string;
  },
): CookingHistoryEntry {
  return {
    planned_item_id: null,
    servings: 4,
    cooked_by_member_id: null,
    cooked_by_member_name: null,
    photo_id: null,
    completion_type: 'cooked',
    created_at: overrides.cooked_at,
    updated_at: overrides.cooked_at,
    ...overrides,
  };
}

describe('computeCookingStatistics', () => {
  it('wertet ausschließlich tatsächlich gekochte Einträge und berechnet Top-10, nie/lange nicht gekochte Rezepte sowie Monats- und Jahreswerte', () => {
    const recipes: Recipe[] = [
      makeRecipe({ id: 'r1', name: 'Nudeln', category: 'Hauptgericht' }),
      makeRecipe({ id: 'r2', name: 'Tomatensuppe', category: 'Suppe / Vorspeise' }),
      makeRecipe({ id: 'r3', name: 'Salat', category: 'Beilage' }),
      makeRecipe({ id: 'r4', name: 'Auflauf', category: 'Auflauf' }),
      makeRecipe({ id: 'r5', name: 'Altes Archiv', archived_at: '2026-02-01T00:00:00.000Z' }),
    ];

    const entries: CookingHistoryEntry[] = [
      makeEntry({ id: 'e1', recipe_id: 'r1', recipe_name: 'Nudeln', cooked_at: '2026-05-10T12:00:00.000Z' }),
      makeEntry({ id: 'e2', recipe_id: 'r1', recipe_name: 'Nudeln', cooked_at: '2026-05-15T12:00:00.000Z' }),
      makeEntry({ id: 'e3', recipe_id: 'r2', recipe_name: 'Tomatensuppe', cooked_at: '2026-03-01T12:00:00.000Z' }),
      // Automatisch archiviert darf NICHT zählen:
      makeEntry({
        id: 'e4',
        recipe_id: 'r3',
        recipe_name: 'Salat',
        cooked_at: '2026-05-12T23:59:59.000Z',
        completion_type: 'auto_archived',
      }),
      // Archiviertes Rezept in Historie zählt als Kochvorgang, erscheint aber nicht bei nie/lange nicht gekocht
      makeEntry({ id: 'e5', recipe_id: 'r5', recipe_name: 'Altes Archiv', cooked_at: '2025-11-01T12:00:00.000Z' }),
    ];

    const stats = computeCookingStatistics(entries, recipes, {
      referenceDate: new Date(2026, 4, 20, 12, 0, 0), // 20. Mai 2026
      selectedYear: 2026,
      selectedMonth: 5,
      longUncookedMinDays: 30,
    });

    expect(stats.totalActualCooks).toBe(4);
    expect(stats.autoArchivedExcludedCount).toBe(1);
    expect(stats.distinctCookedRecipesCount).toBe(3);

    expect(stats.topRecipes.map(item => [item.recipeId, item.cookCount])).toEqual([
      ['r1', 2],
      ['r2', 1],
      ['r5', 1],
    ]);

    // r3 (nur auto_archived) und r4 (kein Eintrag) gelten als noch nie gekocht; r5 ist archiviert
    expect(stats.neverCookedRecipes.map(item => item.recipeId)).toEqual(['r4', 'r3']);

    // r2 zuletzt am 01.03.2026 (> 30 Tage); r5 ist archiviert und wird ausgeschlossen
    expect(stats.longUncookedRecipes.map(item => item.recipeId)).toEqual(['r2']);

    expect(stats.monthlyOverview.monthLabel).toBe('Mai 2026');
    expect(stats.monthlyOverview.totalCooks).toBe(2);
    expect(stats.monthlyOverview.distinctRecipeCount).toBe(1);
    expect(stats.monthlyOverview.activeDaysCount).toBe(2);

    expect(stats.yearlyOverview.months).toHaveLength(12);
    expect(stats.yearlyOverview.totalCooks).toBe(3); // 2 in Mai + 1 in März (r5 war 2025)
    expect(stats.yearlyOverview.months[2].cookCount).toBe(1); // März
    expect(stats.yearlyOverview.months[4].cookCount).toBe(2); // Mai
  });
});
