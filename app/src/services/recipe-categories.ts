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
