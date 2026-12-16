import { describe, expect, it } from 'vitest';

import {
  buildCategoryLookupMap,
  getRecipeAssignedCategoryIds,
  getRecipeCategoryDisplayLabel,
  getRecipeCategoryDisplaySummary,
  getRecipeCategoryGroupKey,
  getRecipeCategoryRecords,
  getRecipePrimaryCategorySortLabel,
  getShuffleCategory,
  getStandardCategoryIdForText,
  normalizeCategoryNameForMatch,
  normalizeRecipeCategory,
  parseCategoryIdsJson,
  RECIPE_CATEGORY_OPTIONS,
  recipeMatchesCategoryFilter,
  recipeMatchesShuffleSlot,
} from './recipe-categories';
import {
  RECIPE_CATEGORY_IDS,
  type RecipeCategoryRecord,
} from './recipe-category-types';

function makeCategory(
  overrides: Partial<RecipeCategoryRecord> & { id: string; name: string },
): RecipeCategoryRecord {
  const { id, name, ...rest } = overrides;
  return {
    id,
    name,
    normalized_name: normalizeCategoryNameForMatch(name),
    color: 'sage',
    icon: 'utensils',
    sort_order: 40,
    is_system: false,
    system_key: null,
    archived_at: null,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    ...rest,
  };
}

describe('Zentrale Rezeptkategorien', () => {
  it('stellt die drei offiziellen deutschen Rezeptkategorien bereit', () => {
    expect(RECIPE_CATEGORY_OPTIONS).toEqual([
      'Hauptgericht',
      'Suppe / Vorspeise',
      'Beilage',
    ]);
  });

  it('ordnet offizielle und bestehende türkische Kategorien einheitlich zu', () => {
    expect(getRecipeCategoryGroupKey('Hauptgericht')).toBe('main');
    expect(getShuffleCategory('Hauptgericht')).toBe('main');
    expect(getRecipeCategoryGroupKey('Ana Yemek')).toBe('main');
    expect(getShuffleCategory('Ana Yemek')).toBe('main');

    expect(getRecipeCategoryGroupKey('Suppe / Vorspeise')).toBe('soups');
    expect(getShuffleCategory('Suppe / Vorspeise')).toBe('soup');
    expect(getRecipeCategoryGroupKey('Çorba / Başlangıç')).toBe('soups');
    expect(getShuffleCategory('Çorba / Başlangıç')).toBe('soup');

    expect(getRecipeCategoryGroupKey('Beilage')).toBe('sides');
    expect(getShuffleCategory('Beilage')).toBe('side');
    expect(getRecipeCategoryGroupKey('Yan Yemek')).toBe('sides');
    expect(getShuffleCategory('Yan Yemek')).toBe('side');
  });

  it('erkennt ältere deutsche Kategoriebezeichnungen', () => {
    expect(getShuffleCategory('Hauptgericht')).toBe('main');
    expect(getShuffleCategory('Suppe')).toBe('soup');
    expect(getShuffleCategory('Beilage')).toBe('side');
    expect(getShuffleCategory('Beilagen')).toBe('side');
  });

  it('erkennt technische Kategorie-Schlüssel', () => {
    expect(getShuffleCategory('main')).toBe('main');
    expect(getShuffleCategory('soup')).toBe('soup');
    expect(getShuffleCategory('side')).toBe('side');
    expect(getShuffleCategory('side_dish')).toBe('side');

    expect(getRecipeCategoryGroupKey('soup')).toBe('soups');
    expect(getRecipeCategoryGroupKey('side')).toBe('sides');
  });

  it('normalisiert Großschreibung, Akzente und Leerzeichen', () => {
    expect(getShuffleCategory('  YAN   YEMEK  ')).toBe('side');
    expect(getShuffleCategory('  HAUPTGERICHT  ')).toBe('main');
    expect(getShuffleCategory('ÇORBA')).toBe('soup');
    expect(getShuffleCategory('GARNİTÜR')).toBe('side');
    expect(normalizeRecipeCategory('  Beilage  ')).toBe('beilage');
    expect(normalizeCategoryNameForMatch('  Italienisch  &  Schnell ')).toBe(
      'italienisch & schnell',
    );
  });

  it('lässt unbekannte und leere Kategorien erkennbar', () => {
    expect(getRecipeCategoryGroupKey('Dessert')).toBe('other');
    expect(getShuffleCategory('Dessert')).toBeNull();
    expect(getRecipeCategoryGroupKey('Kategorisiz')).toBe('none');
    expect(getRecipeCategoryGroupKey('Ohne Kategorie')).toBe('none');
    expect(getShuffleCategory(null)).toBeNull();
    expect(getShuffleCategory('')).toBeNull();
  });

  it('liefert einheitliche deutsche Anzeigenamen ohne Datenänderung', () => {
    expect(getRecipeCategoryDisplayLabel('Ana Yemek')).toBe('Hauptgericht');
    expect(getRecipeCategoryDisplayLabel('Çorba / Başlangıç')).toBe(
      'Suppe / Vorspeise',
    );
    expect(getRecipeCategoryDisplayLabel('Yan Yemek')).toBe('Beilage');
    expect(getRecipeCategoryDisplayLabel('Dessert')).toBe('Dessert');
    expect(getRecipeCategoryDisplayLabel('Kategorisiz')).toBe(
      'Ohne Kategorie',
    );
    expect(getRecipeCategoryDisplayLabel('')).toBe('Ohne Kategorie');
  });

  it('löst Standard-IDs und JSON-Listen robust auf', () => {
    expect(getStandardCategoryIdForText('Hauptgericht')).toBe(RECIPE_CATEGORY_IDS.main);
    expect(getStandardCategoryIdForText('Suppe')).toBe(RECIPE_CATEGORY_IDS.soup);
    expect(getStandardCategoryIdForText('Beilage')).toBe(RECIPE_CATEGORY_IDS.side);
    expect(getStandardCategoryIdForText('Italienisch')).toBeNull();

    expect(parseCategoryIdsJson('["a", "b", "a", " "]')).toEqual(['a', 'b']);
    expect(parseCategoryIdsJson(['x', ' x ', 'y'])).toEqual(['x', 'y']);
    expect(parseCategoryIdsJson('ungültig')).toEqual([]);
    expect(parseCategoryIdsJson(null)).toEqual([]);
  });

  it('unterstützt Mehrfach-Kategorien, Anzeigenamen, Filterung und Shuffle-Zuordnung', () => {
    const italian = makeCategory({ id: 'cat-italian', name: 'Italienisch', sort_order: 40 });
    const quick = makeCategory({ id: 'cat-quick', name: 'Schnelle Gerichte', sort_order: 50 });
    const main = makeCategory({
      id: RECIPE_CATEGORY_IDS.main,
      name: 'Hauptgericht',
      is_system: true,
      system_key: 'main',
      sort_order: 10,
    });
    const lookup = buildCategoryLookupMap([main, italian, quick]);

    const multiRecipe = {
      category: 'Hauptgericht, Italienisch',
      category_id: RECIPE_CATEGORY_IDS.main,
      category_ids: [RECIPE_CATEGORY_IDS.main, 'cat-italian', 'cat-quick'],
    };

    expect(getRecipeAssignedCategoryIds(multiRecipe, lookup)).toEqual([
      RECIPE_CATEGORY_IDS.main,
      'cat-italian',
      'cat-quick',
    ]);
    expect(getRecipeCategoryRecords(multiRecipe, lookup).map(c => c.name)).toEqual([
      'Hauptgericht',
      'Italienisch',
      'Schnelle Gerichte',
    ]);
    expect(getRecipeCategoryDisplaySummary(multiRecipe, lookup)).toBe(
      'Hauptgericht, Italienisch, Schnelle Gerichte',
    );
    expect(getRecipePrimaryCategorySortLabel(multiRecipe, lookup)).toBe('Hauptgericht');

    // Legacy-Fallback über Text ohne category_ids
    expect(
      getRecipeAssignedCategoryIds(
        { category: 'Italienisch, Schnelle Gerichte' },
        lookup,
      ),
    ).toEqual(['cat-italian', 'cat-quick']);

    // Filter
    expect(recipeMatchesCategoryFilter(multiRecipe, 'all', lookup)).toBe(true);
    expect(recipeMatchesCategoryFilter(multiRecipe, 'cat-italian', lookup)).toBe(true);
    expect(recipeMatchesCategoryFilter(multiRecipe, 'main', lookup)).toBe(true);
    expect(recipeMatchesCategoryFilter(multiRecipe, 'none', lookup)).toBe(false);
    expect(recipeMatchesCategoryFilter({ category: '' }, 'none', lookup)).toBe(true);

    // Shuffle-Kriterien: benutzerdefinierte Kategorie über preferred_category_id
    expect(
      recipeMatchesShuffleSlot(
        multiRecipe,
        { preferred_category_key: 'any', preferred_category_id: 'cat-italian' },
        lookup,
      ),
    ).toBe(true);
    expect(
      recipeMatchesShuffleSlot(
        { category: 'Hauptgericht', category_ids: [RECIPE_CATEGORY_IDS.main] },
        { preferred_category_key: 'any', preferred_category_id: 'cat-italian' },
        lookup,
      ),
    ).toBe(false);
    expect(
      recipeMatchesShuffleSlot(
        multiRecipe,
        { preferred_category_key: 'main', preferred_category_id: null },
        lookup,
      ),
    ).toBe(true);
  });
});
