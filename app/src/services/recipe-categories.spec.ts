import { describe, expect, it } from 'vitest';

import {
  getRecipeCategoryGroupKey,
  getShuffleCategory,
  normalizeRecipeCategory,
  RECIPE_CATEGORY_OPTIONS,
} from './recipe-categories';

describe('Zentrale Rezeptkategorien', () => {
  it('stellt die drei offiziellen Rezeptkategorien bereit', () => {
    expect(RECIPE_CATEGORY_OPTIONS).toEqual([
      'Ana Yemek',
      'Çorba / Başlangıç',
      'Yan Yemek',
    ]);
  });

  it('ordnet offizielle Kategorien einheitlich zu', () => {
    expect(getRecipeCategoryGroupKey('Ana Yemek')).toBe('main');
    expect(getShuffleCategory('Ana Yemek')).toBe('main');

    expect(getRecipeCategoryGroupKey('Çorba / Başlangıç')).toBe('soups');
    expect(getShuffleCategory('Çorba / Başlangıç')).toBe('soup');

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
  });

  it('lässt unbekannte Kategorien erkennbar', () => {
    expect(getRecipeCategoryGroupKey('Dessert')).toBe('other');
    expect(getShuffleCategory('Dessert')).toBeNull();
    expect(getRecipeCategoryGroupKey('Kategorisiz')).toBe('none');
    expect(getShuffleCategory(null)).toBeNull();
    expect(getShuffleCategory('')).toBeNull();
  });
});
