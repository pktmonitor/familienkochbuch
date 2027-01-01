import { EUROPE_AMERICAS_RECIPES } from './europe-americas-recipes';
import { MEDITERRANEAN_RECIPES } from './mediterranean-recipes';
import {
  COOKBOOK_CUISINES,
  COOKBOOK_TAGS,
  type CookbookCuisine,
  type CookbookIngredient,
  type CookbookRecipeDefinition,
  type CookbookTag,
} from './types';

export { COOKBOOK_CUISINES, COOKBOOK_TAGS };
export type {
  CookbookCuisine,
  CookbookIngredient,
  CookbookRecipeDefinition,
  CookbookTag,
};

/**
 * Die 6 festen Featured-IDs (eine pro Küche) für das Onboarding / „6 Beispielrezepte“.
 * Identisch mit der bisherigen Demo-Auswahl für volle Synchronisierungs-Kompatibilität.
 */
export const FEATURED_DEMO_IDS: ReadonlyArray<string> = [
  '25000000-0000-4000-8000-000000000001', // Türkisch: Mercimek Çorbası
  '25000000-0000-4000-8000-000000000002', // Italienisch: Spaghetti alla Napoletana
  '25000000-0000-4000-8000-000000000003', // Deutsch: Einfacher Kartoffelauflauf
  '25000000-0000-4000-8000-000000000004', // Griechisch: Griechischer Bauernsalat
  '25000000-0000-4000-8000-000000000005', // Mexikanisch: Gemüse-Bohnen-Fajita-Pfanne
  '25000000-0000-4000-8000-000000000006', // Spanisch: Spanische Tortilla
];

export const INTERNAL_COOKBOOK_RECIPES: ReadonlyArray<CookbookRecipeDefinition> = [
  ...MEDITERRANEAN_RECIPES,
  ...EUROPE_AMERICAS_RECIPES,
];

const BY_ID = new Map<string, CookbookRecipeDefinition>(
  INTERNAL_COOKBOOK_RECIPES.map(recipe => [recipe.id, recipe]),
);

export const FEATURED_DEMO_RECIPES: ReadonlyArray<CookbookRecipeDefinition> =
  FEATURED_DEMO_IDS.map(id => BY_ID.get(id)).filter(
    (item): item is CookbookRecipeDefinition => Boolean(item),
  );

export function getCookbookRecipeById(id: string): CookbookRecipeDefinition | null {
  return BY_ID.get(id) ?? null;
}

export interface CookbookFilterOptions {
  query?: string;
  cuisine?: CookbookCuisine | '';
  tag?: CookbookTag | '';
}

export function filterCookbookRecipes(
  recipes: ReadonlyArray<CookbookRecipeDefinition>,
  options: CookbookFilterOptions,
): CookbookRecipeDefinition[] {
  const normalizedQuery = (options.query ?? '').trim().toLowerCase();
  const cuisine = options.cuisine ?? '';
  const tag = options.tag ?? '';

  return recipes.filter(recipe => {
    if (cuisine && recipe.cuisine !== cuisine) return false;
    if (tag && !recipe.tags.includes(tag)) return false;
    if (!normalizedQuery) return true;

    const haystack = [
      recipe.name,
      recipe.cuisine,
      recipe.category,
      recipe.description,
      ...recipe.tags,
      ...recipe.ingredients.map(i => i.name),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });
}
