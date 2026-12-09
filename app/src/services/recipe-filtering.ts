export interface RecipeIngredientIndexRow {
  recipeId: string;
  name: string;
}

export interface RecipeWithId {
  id: string;
}

function normalizeIngredient(value: string): string {
  return value.trim().toLocaleLowerCase('de-DE');
}

/**
 * Zählt pro Rezept, wie viele der ausgewählten Zutaten darin vorkommen.
 * Doppelte Zutatenzeilen zählen nur einmal.
 */
export function getIngredientMatchCounts<T extends RecipeWithId>(
  recipes: readonly T[],
  selectedIngredients: readonly string[],
  ingredientRows: readonly RecipeIngredientIndexRow[]
): Map<string, number> {
  const selected = new Set(
    selectedIngredients
      .map(normalizeIngredient)
      .filter(Boolean)
  );

  const matches = new Map<string, Set<string>>();

  for (const recipe of recipes) {
    matches.set(recipe.id, new Set<string>());
  }

  if (selected.size === 0) {
    return new Map(recipes.map(recipe => [recipe.id, 0]));
  }

  for (const row of ingredientRows) {
    const ingredient = normalizeIngredient(row.name);
    const recipeMatches = matches.get(row.recipeId);

    if (recipeMatches && selected.has(ingredient)) {
      recipeMatches.add(ingredient);
    }
  }

  return new Map(
    [...matches.entries()].map(([recipeId, found]) => [
      recipeId,
      found.size
    ])
  );
}

/**
 * Sortiert Rezepte nach der Anzahl passender ausgewählter Zutaten.
 * Rezepte ohne Treffer bleiben erhalten. Bei Gleichstand bleibt
 * die ursprüngliche Reihenfolge erhalten.
 */
export function sortRecipesByIngredientMatches<T extends RecipeWithId>(
  recipes: readonly T[],
  counts: ReadonlyMap<string, number>
): T[] {
  return recipes
    .map((recipe, index) => ({
      recipe,
      index,
      count: counts.get(recipe.id) ?? 0
    }))
    .sort((left, right) =>
      right.count - left.count || left.index - right.index
    )
    .map(entry => entry.recipe);
}

export type FamilyRecipePreference = 'likes' | 'dislikes';

export interface FamilyRecipePreferenceRow {
  member_id: string;
  recipe_id: string;
  preference: FamilyRecipePreference;
}

export interface FamilyPreferenceMatchCount {
  likes: number;
  dislikes: number;
  selectedMembers: number;
}

/** Fehlende Vorlieben werden als neutral behandelt. */
export function getFamilyPreferenceMatchCounts<T extends RecipeWithId>(
  recipes: readonly T[],
  selectedMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[]
): Map<string, FamilyPreferenceMatchCount> {
  const selected = new Set(selectedMemberIds);
  const counts = new Map<string, FamilyPreferenceMatchCount>();

  for (const recipe of recipes) {
    counts.set(recipe.id, {
      likes: 0,
      dislikes: 0,
      selectedMembers: selected.size
    });
  }

  if (selected.size === 0) return counts;

  for (const preference of preferences) {
    if (!selected.has(preference.member_id)) continue;

    const count = counts.get(preference.recipe_id);
    if (!count) continue;

    if (preference.preference === 'likes') {
      count.likes += 1;
    } else if (preference.preference === 'dislikes') {
      count.dislikes += 1;
    }
  }

  return counts;
}

/**
 * Schließt Rezepte mit mindestens einer Ablehnung aus.
 * Die übrigen Rezepte werden nach positiven Vorlieben sortiert.
 * Bei Gleichstand bleibt die übergebene Reihenfolge erhalten.
 */
export function sortRecipesByFamilyPreferences<T extends RecipeWithId>(
  recipes: readonly T[],
  selectedMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[]
): T[] {
  if (selectedMemberIds.length === 0) return [...recipes];

  const counts = getFamilyPreferenceMatchCounts(
    recipes,
    selectedMemberIds,
    preferences
  );

  return recipes
    .map((recipe, index) => ({
      recipe,
      index,
      count: counts.get(recipe.id)
    }))
    .filter(entry => (entry.count?.dislikes ?? 0) === 0)
    .sort((left, right) =>
      (right.count?.likes ?? 0) - (left.count?.likes ?? 0) ||
      left.index - right.index
    )
    .map(entry => entry.recipe);
}

/**
 * Sortiert Rezepte nach letztem tatsächlichem Kochdatum (neueste zuerst).
 * Noch nie gekochte Rezepte folgen am Ende unter Beibehaltung der Reihenfolge.
 */
export function sortRecipesByLastCooked<T extends RecipeWithId>(
  recipes: readonly T[],
  latestCookedAtByRecipe: ReadonlyMap<string, string>,
): T[] {
  return recipes
    .map((recipe, index) => ({
      recipe,
      index,
      lastCookedAt: latestCookedAtByRecipe.get(recipe.id) ?? '',
    }))
    .sort((left, right) => {
      if (left.lastCookedAt && right.lastCookedAt) {
        return (
          right.lastCookedAt.localeCompare(left.lastCookedAt) ||
          left.index - right.index
        );
      }
      if (left.lastCookedAt) return -1;
      if (right.lastCookedAt) return 1;
      return left.index - right.index;
    })
    .map(entry => entry.recipe);
}

