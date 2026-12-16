import type { CookingHistoryEntry } from './cooking-history-repository';
import type { MealTypeWithSlots } from './meal-config-types';
import type { RecipeCategoryRecord } from './recipe-category-types';
import type { Recipe } from './recipe-repository';
import {
  buildCategoryLookupMap,
  getRecipeCategoryDisplayLabel,
  getRecipeCategoryDisplaySummary,
  getRecipeCategoryRecords,
} from './recipe-categories';
import { isRecipeSuitableForMealType } from './shuffle-service';

export interface ActiveMealSlotStat {
  mealSlotId: string;
  slotName: string;
  cookCount: number;
}

export interface ActiveMealStat {
  mealTypeId: string;
  mealTypeName: string;
  activeSlotsCount: number;
  cookCount: number;
  distinctRecipeCount: number;
  suitableRecipeCount: number;
  sharePercent: number;
  slotBreakdown: ActiveMealSlotStat[];
}

export interface ActiveStructureStatistics {
  activeMealsCount: number;
  activeSlotsCount: number;
  totalCooksInActiveMeals: number;
  inactiveOrUnassignedCooksCount: number;
  meals: ActiveMealStat[];
}

export interface RecipeCookSummary {
  recipeId: string;
  recipeName: string;
  categoryLabel: string;
  cookCount: number;
  lastCookedAt: string;
  daysSinceLastCook: number;
  isArchived: boolean;
}

export interface NeverCookedRecipeSummary {
  recipeId: string;
  recipeName: string;
  categoryLabel: string;
  createdAt: string;
}

export interface MonthlyCookingOverview {
  year: number;
  month: number; // 1..12
  monthLabel: string;
  totalCooks: number;
  distinctRecipeCount: number;
  activeDaysCount: number;
  topRecipes: Array<{
    recipeId: string;
    recipeName: string;
    cookCount: number;
  }>;
}

export interface YearMonthStat {
  month: number; // 1..12
  monthLabel: string;
  shortLabel: string;
  cookCount: number;
  distinctRecipeCount: number;
}

export interface YearlyCookingOverview {
  year: number;
  totalCooks: number;
  distinctRecipeCount: number;
  months: YearMonthStat[];
}

export interface CategoryCookStat {
  categoryLabel: string;
  cookCount: number;
  sharePercent: number;
}

export interface CookingStatistics {
  totalActualCooks: number;
  autoArchivedExcludedCount: number;
  distinctCookedRecipesCount: number;
  topRecipes: RecipeCookSummary[];
  allCookedRecipeStats: RecipeCookSummary[];
  neverCookedRecipes: NeverCookedRecipeSummary[];
  longUncookedRecipes: RecipeCookSummary[];
  monthlyOverview: MonthlyCookingOverview;
  yearlyOverview: YearlyCookingOverview;
  topCategories: CategoryCookStat[];
  availableYears: number[];
  activeStructureStats?: ActiveStructureStatistics;
}

const GERMAN_MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

const GERMAN_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
] as const;

function toLocalDate(isoTimestamp: string): Date | null {
  const date = new Date(isoTimestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getLocalDayDiff(fromIso: string, referenceDate: Date): number {
  const fromDate = toLocalDate(fromIso);
  if (!fromDate) return 0;

  const startOfFrom = new Date(
    fromDate.getFullYear(),
    fromDate.getMonth(),
    fromDate.getDate(),
  ).getTime();
  const startOfRef = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  ).getTime();

  return Math.max(0, Math.round((startOfRef - startOfFrom) / 86_400_000));
}

function getLocalDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function computeCookingStatistics(
  entries: readonly CookingHistoryEntry[],
  allRecipes: readonly Recipe[],
  options: {
    referenceDate?: Date;
    selectedYear?: number;
    selectedMonth?: number; // 1..12
    longUncookedMinDays?: number;
    activeMealStructure?: readonly MealTypeWithSlots[];
    categories?: readonly RecipeCategoryRecord[];
  } = {},
): CookingStatistics {
  const referenceDate = options.referenceDate ?? new Date();
  const selectedYear = options.selectedYear ?? referenceDate.getFullYear();
  const selectedMonth =
    options.selectedMonth ?? referenceDate.getMonth() + 1;
  const longUncookedMinDays = options.longUncookedMinDays ?? 30;
  const categoriesById = options.categories
    ? buildCategoryLookupMap(options.categories)
    : undefined;

  // Ausschließlich tatsächlich gekochte Mahlzeiten zählen.
  // Automatisch abgeschlossene Einträge (completion_type === 'auto_archived')
  // werden ausdrücklich nicht als Kochvorgang gewertet.
  const actualEntries = entries.filter(
    entry => entry.completion_type === 'cooked',
  );
  const autoArchivedExcludedCount = entries.length - actualEntries.length;

  const recipeById = new Map<string, Recipe>();
  for (const recipe of allRecipes) {
    recipeById.set(recipe.id, recipe);
  }

  const perRecipeAcc = new Map<
    string,
    {
      recipeId: string;
      recipeName: string;
      cookCount: number;
      lastCookedAt: string;
    }
  >();

  const yearsSet = new Set<number>([referenceDate.getFullYear(), selectedYear]);
  const categoryCounts = new Map<string, number>();

  for (const entry of actualEntries) {
    const parsedDate = toLocalDate(entry.cooked_at);
    if (parsedDate) {
      yearsSet.add(parsedDate.getFullYear());
    }

    const recipe = recipeById.get(entry.recipe_id);
    const recipeName = recipe?.name ?? entry.recipe_name;

    const existing = perRecipeAcc.get(entry.recipe_id);
    if (!existing) {
      perRecipeAcc.set(entry.recipe_id, {
        recipeId: entry.recipe_id,
        recipeName,
        cookCount: 1,
        lastCookedAt: entry.cooked_at,
      });
    } else {
      existing.cookCount += 1;
      if (entry.cooked_at > existing.lastCookedAt) {
        existing.lastCookedAt = entry.cooked_at;
      }
    }

    if (recipe && categoriesById && categoriesById.size > 0) {
      const catRecords = getRecipeCategoryRecords(recipe, categoriesById);
      if (catRecords.length > 0) {
        for (const cat of catRecords) {
          categoryCounts.set(cat.name, (categoryCounts.get(cat.name) ?? 0) + 1);
        }
      } else {
        const fallbackLabel = recipe.category?.trim()
          ? getRecipeCategoryDisplayLabel(recipe.category)
          : 'Ohne Kategorie';
        categoryCounts.set(fallbackLabel, (categoryCounts.get(fallbackLabel) ?? 0) + 1);
      }
    } else {
      const catLabel = recipe?.category?.trim()
        ? getRecipeCategoryDisplayLabel(recipe.category)
        : 'Ohne Kategorie';
      categoryCounts.set(catLabel, (categoryCounts.get(catLabel) ?? 0) + 1);
    }
  }

  const resolveSummaryLabel = (recipe: Recipe | undefined): string => {
    if (!recipe) return 'Ohne Kategorie';
    return getRecipeCategoryDisplaySummary(recipe, categoriesById);
  };

  const allCookedRecipeStats: RecipeCookSummary[] = [...perRecipeAcc.values()]
    .map(item => {
      const recipe = recipeById.get(item.recipeId);
      const categoryLabel = resolveSummaryLabel(recipe);
      return {
        recipeId: item.recipeId,
        recipeName: item.recipeName,
        categoryLabel,
        cookCount: item.cookCount,
        lastCookedAt: item.lastCookedAt,
        daysSinceLastCook: getLocalDayDiff(item.lastCookedAt, referenceDate),
        isArchived: Boolean(recipe?.archived_at),
      };
    })
    .sort(
      (a, b) =>
        b.cookCount - a.cookCount ||
        b.lastCookedAt.localeCompare(a.lastCookedAt) ||
        a.recipeName.localeCompare(b.recipeName, 'de-DE'),
    );

  const topRecipes = allCookedRecipeStats.slice(0, 10);

  const activeRecipes = allRecipes.filter(recipe => !recipe.archived_at);
  const neverCookedRecipes: NeverCookedRecipeSummary[] = activeRecipes
    .filter(recipe => !perRecipeAcc.has(recipe.id))
    .map(recipe => ({
      recipeId: recipe.id,
      recipeName: recipe.name,
      categoryLabel: resolveSummaryLabel(recipe),
      createdAt: recipe.created_at,
    }))
    .sort((a, b) => a.recipeName.localeCompare(b.recipeName, 'de-DE'));

  const longUncookedRecipes = allCookedRecipeStats
    .filter(
      stat => !stat.isArchived && stat.daysSinceLastCook >= longUncookedMinDays,
    )
    .sort(
      (a, b) =>
        b.daysSinceLastCook - a.daysSinceLastCook ||
        a.lastCookedAt.localeCompare(b.lastCookedAt) ||
        a.recipeName.localeCompare(b.recipeName, 'de-DE'),
    );

  // Monatsübersicht für selectedYear + selectedMonth
  const monthIndex = Math.max(0, Math.min(11, selectedMonth - 1));
  const monthEntries = actualEntries.filter(entry => {
    const date = toLocalDate(entry.cooked_at);
    return (
      date !== null &&
      date.getFullYear() === selectedYear &&
      date.getMonth() === monthIndex
    );
  });

  const monthDistinctRecipes = new Set<string>();
  const monthActiveDays = new Set<string>();
  const monthRecipeCounts = new Map<
    string,
    { recipeId: string; recipeName: string; cookCount: number }
  >();

  for (const entry of monthEntries) {
    monthDistinctRecipes.add(entry.recipe_id);
    const date = toLocalDate(entry.cooked_at);
    if (date) monthActiveDays.add(getLocalDateKey(date));

    const recipe = recipeById.get(entry.recipe_id);
    const recipeName = recipe?.name ?? entry.recipe_name;
    const prev = monthRecipeCounts.get(entry.recipe_id);
    if (prev) {
      prev.cookCount += 1;
    } else {
      monthRecipeCounts.set(entry.recipe_id, {
        recipeId: entry.recipe_id,
        recipeName,
        cookCount: 1,
      });
    }
  }

  const monthlyOverview: MonthlyCookingOverview = {
    year: selectedYear,
    month: monthIndex + 1,
    monthLabel: `${GERMAN_MONTH_NAMES[monthIndex]} ${selectedYear}`,
    totalCooks: monthEntries.length,
    distinctRecipeCount: monthDistinctRecipes.size,
    activeDaysCount: monthActiveDays.size,
    topRecipes: [...monthRecipeCounts.values()]
      .sort(
        (a, b) =>
          b.cookCount - a.cookCount ||
          a.recipeName.localeCompare(b.recipeName, 'de-DE'),
      )
      .slice(0, 5),
  };

  // Jahresübersicht (12 Monate für selectedYear)
  const yearDistinctRecipes = new Set<string>();
  const monthBuckets = Array.from({ length: 12 }, () => ({
    cookCount: 0,
    recipeIds: new Set<string>(),
  }));

  for (const entry of actualEntries) {
    const date = toLocalDate(entry.cooked_at);
    if (!date || date.getFullYear() !== selectedYear) continue;
    const m = date.getMonth();
    monthBuckets[m].cookCount += 1;
    monthBuckets[m].recipeIds.add(entry.recipe_id);
    yearDistinctRecipes.add(entry.recipe_id);
  }

  const months: YearMonthStat[] = monthBuckets.map((bucket, idx) => ({
    month: idx + 1,
    monthLabel: GERMAN_MONTH_NAMES[idx],
    shortLabel: GERMAN_MONTH_SHORT[idx],
    cookCount: bucket.cookCount,
    distinctRecipeCount: bucket.recipeIds.size,
  }));

  const yearlyOverview: YearlyCookingOverview = {
    year: selectedYear,
    totalCooks: months.reduce((sum, item) => sum + item.cookCount, 0),
    distinctRecipeCount: yearDistinctRecipes.size,
    months,
  };

  const totalActualCooks = actualEntries.length;
  const topCategories: CategoryCookStat[] = [...categoryCounts.entries()]
    .map(([categoryLabel, cookCount]) => ({
      categoryLabel,
      cookCount,
      sharePercent:
        totalActualCooks > 0
          ? Math.round((cookCount / totalActualCooks) * 100)
          : 0,
    }))
    .sort(
      (a, b) =>
        b.cookCount - a.cookCount ||
        a.categoryLabel.localeCompare(b.categoryLabel, 'de-DE'),
    );

  const availableYears = [...yearsSet].sort((a, b) => b - a);

  let activeStructureStats: ActiveStructureStatistics | undefined;
  if (options.activeMealStructure !== undefined) {
    const activeMeals = options.activeMealStructure.filter(
      meal => meal.is_active && meal.archived_at === null,
    );
    const activeMealIds = new Set(activeMeals.map(m => m.id));
    let totalCooksInActiveMeals = 0;

    for (const entry of actualEntries) {
      if (entry.meal_type_id && activeMealIds.has(entry.meal_type_id)) {
        totalCooksInActiveMeals += 1;
      }
    }

    const mealStats: ActiveMealStat[] = activeMeals.map(meal => {
      const activeSlots = meal.slots.filter(
        slot => slot.is_active && slot.archived_at === null,
      );
      const mealEntries = actualEntries.filter(
        entry => entry.meal_type_id === meal.id,
      );
      const distinctRecipes = new Set(mealEntries.map(e => e.recipe_id));
      const suitableRecipeCount = activeRecipes.filter(recipe =>
        isRecipeSuitableForMealType(recipe, meal.id),
      ).length;

      const slotBreakdown: ActiveMealSlotStat[] = activeSlots.map(slot => ({
        mealSlotId: slot.id,
        slotName: slot.name,
        cookCount: mealEntries.filter(e => e.meal_slot_id === slot.id).length,
      }));

      return {
        mealTypeId: meal.id,
        mealTypeName: meal.name,
        activeSlotsCount: activeSlots.length,
        cookCount: mealEntries.length,
        distinctRecipeCount: distinctRecipes.size,
        suitableRecipeCount,
        sharePercent:
          totalCooksInActiveMeals > 0
            ? Math.round((mealEntries.length / totalCooksInActiveMeals) * 100)
            : 0,
        slotBreakdown,
      };
    });

    activeStructureStats = {
      activeMealsCount: activeMeals.length,
      activeSlotsCount: mealStats.reduce((sum, item) => sum + item.activeSlotsCount, 0),
      totalCooksInActiveMeals,
      inactiveOrUnassignedCooksCount: Math.max(
        0,
        totalActualCooks - totalCooksInActiveMeals,
      ),
      meals: mealStats,
    };
  }

  return {
    totalActualCooks,
    autoArchivedExcludedCount,
    distinctCookedRecipesCount: allCookedRecipeStats.length,
    topRecipes,
    allCookedRecipeStats,
    neverCookedRecipes,
    longUncookedRecipes,
    monthlyOverview,
    yearlyOverview,
    topCategories,
    availableYears,
    ...(activeStructureStats ? { activeStructureStats } : {}),
  };
}
