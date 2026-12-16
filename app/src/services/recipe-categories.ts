/**
 * Zentrale Kategorie-Zuordnung für Rezeptanlage, Bearbeitung,
 * Sammlung, Filter, Wochenplan und Shuffle.
 */

export type RecipeCategoryGroupKey =
  | 'main'
  | 'soups'
  | 'sides'
  | 'none'
  | 'other';

export type ShuffleCategoryKey = 'soup' | 'main' | 'side';

export const RECIPE_CATEGORY_OPTIONS = [
  'Hauptgericht',
  'Suppe / Vorspeise',
  'Beilage',
] as const;

/**
 * Vereinheitlicht Umlaute, türkische Sonderzeichen, Schreibweise
 * und Leerzeichen. Dadurch werden beispielsweise Yan Yemek,
 * YAN YEMEK und yan yemek gleich behandelt.
 */
export function normalizeRecipeCategory(
  category: string | null | undefined,
): string {
  return (category ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const MAIN_CATEGORIES = new Set([
  'ana yemek',
  'ana yemekler',
  'hauptgericht',
  'hauptgerichte',
  'hauptspeise',
  'hauptspeisen',
  'main',
  'mains',
  'main course',
  'main courses',
]);

const SOUP_CATEGORIES = new Set([
  'corba',
  'corbalar',
  'corba / baslangic',
  'corba/baslangic',
  'baslangic',
  'baslangiclar',
  'suppe',
  'suppen',
  'vorspeise',
  'vorspeisen',
  'suppe / vorspeise',
  'suppe/vorspeise',
  'soup',
  'soups',
]);

const SIDE_CATEGORIES = new Set([
  'yan yemek',
  'yan yemekler',
  'garnitur',
  'garniturler',
  'beilage',
  'beilagen',
  'side',
  'sides',
  'side dish',
  'side dishes',
  'side_dish',
  'side-dish',
]);

export function getRecipeCategoryGroupKey(
  category: string | null | undefined,
): RecipeCategoryGroupKey {
  const value = normalizeRecipeCategory(category);

  if (MAIN_CATEGORIES.has(value)) return 'main';
  if (SOUP_CATEGORIES.has(value)) return 'soups';
  if (SIDE_CATEGORIES.has(value)) return 'sides';

  if (
    !value ||
    value === 'sonstiges' ||
    value === 'kategorisiz' ||
    value === 'ohne kategorie'
  ) {
    return 'none';
  }

  return 'other';
}

export function getRecipeCategoryDisplayLabel(
  category: string | null | undefined,
): string {
  switch (getRecipeCategoryGroupKey(category)) {
    case 'main':
      return 'Hauptgericht';
    case 'soups':
      return 'Suppe / Vorspeise';
    case 'sides':
      return 'Beilage';
    case 'none':
      return 'Ohne Kategorie';
    case 'other':
      return (category ?? '').trim();
  }
}

export function getShuffleCategory(
  category: string | null | undefined,
): ShuffleCategoryKey | null {
  switch (getRecipeCategoryGroupKey(category)) {
    case 'main':
      return 'main';
    case 'soups':
      return 'soup';
    case 'sides':
      return 'side';
    default:
      return null;
  }
}

import {
  DEFAULT_SEEDED_RECIPE_CATEGORIES,
  RECIPE_CATEGORY_IDS,
  type RecipeCategoryRecord,
} from './recipe-category-types';

export interface RecipeCategoryAware {
  category?: string | null;
  category_id?: string | null;
  category_ids?: ReadonlyArray<string> | null;
}

export interface ShuffleSlotCategoryCriteria {
  preferred_category_key?: 'soup' | 'main' | 'side' | 'any' | null;
  preferred_category_id?: string | null;
}

export function normalizeCategoryNameForMatch(
  name: string | null | undefined,
): string {
  return normalizeRecipeCategory(name);
}

export function getStandardCategoryIdForText(
  category: string | null | undefined,
): string | null {
  switch (getRecipeCategoryGroupKey(category)) {
    case 'main':
      return RECIPE_CATEGORY_IDS.main;
    case 'soups':
      return RECIPE_CATEGORY_IDS.soup;
    case 'sides':
      return RECIPE_CATEGORY_IDS.side;
    default:
      return null;
  }
}

export function parseCategoryIdsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map(item => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean),
      ),
    );
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map(item => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean),
      ),
    );
  } catch {
    return [];
  }
}

export function buildCategoryLookupMap(
  categories: ReadonlyArray<RecipeCategoryRecord>,
): Map<string, RecipeCategoryRecord> {
  const map = new Map<string, RecipeCategoryRecord>();
  for (const cat of categories) {
    map.set(cat.id, cat);
  }
  return map;
}

export function getRecipeAssignedCategoryIds(
  recipe: RecipeCategoryAware,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushId = (id: string | null | undefined) => {
    const trimmed = (id ?? '').trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };

  if (Array.isArray(recipe.category_ids)) {
    for (const id of recipe.category_ids) {
      pushId(id);
    }
  }
  if (recipe.category_id) {
    pushId(recipe.category_id);
  }

  if (result.length > 0) {
    if (recipe.category_id && seen.has(recipe.category_id.trim())) {
      const primary = recipe.category_id.trim();
      return [primary, ...result.filter(id => id !== primary)];
    }
    return result;
  }

  const rawText = (recipe.category ?? '').trim();
  if (!rawText) {
    return [];
  }

  const standardId = getStandardCategoryIdForText(rawText);
  if (standardId) {
    return [standardId];
  }

  if (categoriesById && categoriesById.size > 0) {
    const byNormalized = new Map<string, string>();
    for (const cat of categoriesById.values()) {
      byNormalized.set(cat.normalized_name || normalizeCategoryNameForMatch(cat.name), cat.id);
    }
    const directMatch = byNormalized.get(normalizeCategoryNameForMatch(rawText));
    if (directMatch) {
      return [directMatch];
    }
    const parts = rawText
      .split(',')
      .map(part => part.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      const matchedParts: string[] = [];
      for (const part of parts) {
        const partStd = getStandardCategoryIdForText(part);
        const partId = partStd ?? byNormalized.get(normalizeCategoryNameForMatch(part));
        if (partId && !matchedParts.includes(partId)) {
          matchedParts.push(partId);
        }
      }
      if (matchedParts.length > 0) {
        return matchedParts;
      }
    }
  }

  return [];
}

export function getRecipeCategoryRecords(
  recipe: RecipeCategoryAware,
  categoriesById: ReadonlyMap<string, RecipeCategoryRecord>,
): RecipeCategoryRecord[] {
  const ids = getRecipeAssignedCategoryIds(recipe, categoriesById);
  const resolved: RecipeCategoryRecord[] = [];
  for (const id of ids) {
    const found = categoriesById.get(id);
    if (found) {
      resolved.push(found);
      continue;
    }
    const seeded = DEFAULT_SEEDED_RECIPE_CATEGORIES.find(item => item.id === id);
    if (seeded) {
      resolved.push({
        ...seeded,
        created_at: '',
        updated_at: '',
      });
    }
  }
  return resolved;
}

export function getRecipeCategoryDisplaySummary(
  recipe: RecipeCategoryAware,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): string {
  if (categoriesById && categoriesById.size > 0) {
    const records = getRecipeCategoryRecords(recipe, categoriesById);
    if (records.length > 0) {
      return records.map(item => item.name).join(', ');
    }
  }
  const raw = (recipe.category ?? '').trim();
  if (!raw) {
    return 'Ohne Kategorie';
  }
  return getRecipeCategoryDisplayLabel(raw);
}

export function getRecipePrimaryCategorySortLabel(
  recipe: RecipeCategoryAware,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): string {
  if (categoriesById && categoriesById.size > 0) {
    const records = getRecipeCategoryRecords(recipe, categoriesById);
    if (records.length > 0) {
      return records[0].name;
    }
  }
  return getRecipeCategoryDisplayLabel(recipe.category);
}

export function recipeMatchesCategoryFilter(
  recipe: RecipeCategoryAware,
  filterCategoryIdOrKey: string,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): boolean {
  const filter = filterCategoryIdOrKey.trim();
  if (!filter || filter === 'all') {
    return true;
  }

  const assignedIds = getRecipeAssignedCategoryIds(recipe, categoriesById);
  if (filter === 'none') {
    if (assignedIds.length > 0) return false;
    const group = getRecipeCategoryGroupKey(recipe.category);
    return group === 'none';
  }

  if (assignedIds.includes(filter)) {
    return true;
  }

  // Fallback für Standardkategorie-IDs bei Alt-Rezepten ohne category_ids
  if (filter === RECIPE_CATEGORY_IDS.main || filter === 'main') {
    return (
      assignedIds.includes(RECIPE_CATEGORY_IDS.main) ||
      getRecipeCategoryGroupKey(recipe.category) === 'main'
    );
  }
  if (filter === RECIPE_CATEGORY_IDS.soup || filter === 'soups' || filter === 'soup') {
    return (
      assignedIds.includes(RECIPE_CATEGORY_IDS.soup) ||
      getRecipeCategoryGroupKey(recipe.category) === 'soups'
    );
  }
  if (filter === RECIPE_CATEGORY_IDS.side || filter === 'sides' || filter === 'side') {
    return (
      assignedIds.includes(RECIPE_CATEGORY_IDS.side) ||
      getRecipeCategoryGroupKey(recipe.category) === 'sides'
    );
  }

  // Fallback über Kategorienamen
  if (categoriesById) {
    const targetCat = categoriesById.get(filter);
    if (targetCat) {
      const normalizedLegacy = normalizeCategoryNameForMatch(recipe.category);
      if (normalizedLegacy && normalizedLegacy === targetCat.normalized_name) {
        return true;
      }
    }
  }

  return false;
}

export function recipeMatchesShuffleSlot(
  recipe: RecipeCategoryAware,
  slot: ShuffleSlotCategoryCriteria,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): boolean {
  const preferredId = (slot.preferred_category_id ?? '').trim();
  if (preferredId) {
    return recipeMatchesCategoryFilter(recipe, preferredId, categoriesById);
  }

  const preferredKey = slot.preferred_category_key ?? 'any';
  if (preferredKey === 'any') {
    return true;
  }

  const assignedIds = getRecipeAssignedCategoryIds(recipe, categoriesById);
  const expectedStandardId =
    preferredKey === 'soup'
      ? RECIPE_CATEGORY_IDS.soup
      : preferredKey === 'main'
        ? RECIPE_CATEGORY_IDS.main
        : RECIPE_CATEGORY_IDS.side;

  if (assignedIds.includes(expectedStandardId)) {
    return true;
  }

  if (categoriesById) {
    for (const id of assignedIds) {
      const cat = categoriesById.get(id);
      if (!cat) continue;
      if (cat.system_key === preferredKey) {
        return true;
      }
      if (getShuffleCategory(cat.name) === preferredKey) {
        return true;
      }
    }
  }

  return getShuffleCategory(recipe.category) === preferredKey;
}

