import { describe, expect, it } from 'vitest';
import {
  getIngredientMatchCounts,
  sortRecipesByIngredientMatches,
  getFamilyPreferenceMatchCounts,
  sortRecipesByFamilyPreferences,
  sortRecipesByLastCooked,
} from './recipe-filtering';

describe('Zutaten-Treffer und Rezeptsortierung', () => {
  const recipes = [
    { id: 'recipe-1', name: 'Kartoffelsuppe' },
    { id: 'recipe-2', name: 'Gemüsepfanne' },
    { id: 'recipe-3', name: 'Pfannkuchen' },
    { id: 'recipe-4', name: 'Brot' }
  ];

  const ingredientRows = [
    { recipeId: 'recipe-1', name: 'Kartoffeln' },
    { recipeId: 'recipe-1', name: 'Milch' },
    { recipeId: 'recipe-1', name: 'Karotten' },
    { recipeId: 'recipe-1', name: 'Kartoffeln' },
    { recipeId: 'recipe-2', name: 'Karotten' },
    { recipeId: 'recipe-2', name: 'Zwiebeln' },
    { recipeId: 'recipe-3', name: 'Milch' },
    { recipeId: 'recipe-4', name: 'Mehl' }
  ];

  it('zählt nur ausgewählte Zutaten und zählt Duplikate nicht doppelt', () => {
    const counts = getIngredientMatchCounts(
      recipes,
      ['Kartoffeln', 'Milch', 'Karotten'],
      ingredientRows
    );

    expect(counts.get('recipe-1')).toBe(3);
    expect(counts.get('recipe-2')).toBe(1);
    expect(counts.get('recipe-3')).toBe(1);
    expect(counts.get('recipe-4')).toBe(0);
  });

  it('behält Rezepte ohne Treffer mit null Treffern bei', () => {
    const counts = getIngredientMatchCounts(
      recipes,
      ['Kartoffeln', 'Milch'],
      ingredientRows
    );

    expect(counts.size).toBe(4);
    expect(counts.get('recipe-4')).toBe(0);
  });

  it('sortiert die meisten Zutaten-Treffer nach oben', () => {
    const counts = getIngredientMatchCounts(
      recipes,
      ['Kartoffeln', 'Milch', 'Karotten'],
      ingredientRows
    );

    const sorted = sortRecipesByIngredientMatches(recipes, counts);

    expect(sorted.map(recipe => recipe.id)).toEqual([
      'recipe-1',
      'recipe-2',
      'recipe-3',
      'recipe-4'
    ]);
  });

  it('behält bei gleicher Trefferzahl die ursprüngliche Reihenfolge', () => {
    const counts = getIngredientMatchCounts(
      recipes,
      ['Milch'],
      ingredientRows
    );

    const sorted = sortRecipesByIngredientMatches(recipes, counts);

    expect(sorted.map(recipe => recipe.id)).toEqual([
      'recipe-1',
      'recipe-3',
      'recipe-2',
      'recipe-4'
    ]);
  });

  it('sortiert ohne ausgewählte Zutaten gar nichts um', () => {
    const counts = getIngredientMatchCounts(
      recipes,
      [],
      ingredientRows
    );

    const sorted = sortRecipesByIngredientMatches(recipes, counts);

    expect(sorted.map(recipe => recipe.id)).toEqual(
      recipes.map(recipe => recipe.id)
    );
  });
});

describe('Familienvorlieben und Familienfilter', () => {
  const recipes = [
    { id: 'soup', name: 'Suppe' },
    { id: 'pasta', name: 'Nudeln' },
    { id: 'salad', name: 'Salat' },
    { id: 'bread', name: 'Brot' }
  ];

  const selectedMembers = ['m1', 'm2', 'm3', 'm4', 'm5'];

  const preferences = [
    { member_id: 'm1', recipe_id: 'soup', preference: 'likes' as const },
    { member_id: 'm2', recipe_id: 'soup', preference: 'likes' as const },
    { member_id: 'm3', recipe_id: 'soup', preference: 'likes' as const },
    { member_id: 'm1', recipe_id: 'pasta', preference: 'dislikes' as const },
    { member_id: 'm2', recipe_id: 'pasta', preference: 'likes' as const },
    { member_id: 'm1', recipe_id: 'salad', preference: 'likes' as const },
    { member_id: 'm2', recipe_id: 'salad', preference: 'likes' as const },
    { member_id: 'm3', recipe_id: 'salad', preference: 'dislikes' as const },
    { member_id: 'm1', recipe_id: 'bread', preference: 'dislikes' as const }
  ];

  it('schließt Rezepte mit mindestens einer Ablehnung aus', () => {
    const result = sortRecipesByFamilyPreferences(
      recipes, selectedMembers, preferences
    );
    expect(result.map(recipe => recipe.id)).toEqual(['soup']);
  });

  it('zählt positive Vorlieben und ausgewählte Personen korrekt', () => {
    const counts = getFamilyPreferenceMatchCounts(
      recipes, selectedMembers, preferences
    );

    expect(counts.get('soup')).toEqual({
      likes: 3, dislikes: 0, selectedMembers: 5
    });
    expect(counts.get('bread')).toEqual({
      likes: 0, dislikes: 1, selectedMembers: 5
    });
  });

  it('behandelt fehlende Vorlieben als neutral', () => {
    const counts = getFamilyPreferenceMatchCounts(
      recipes, selectedMembers, preferences
    );

    expect(counts.get('bread')?.likes).toBe(0);
    expect(counts.get('bread')?.dislikes).toBe(1);
  });

  it('ignoriert Ablehnungen nicht ausgewählter Personen', () => {
    const result = sortRecipesByFamilyPreferences(
      recipes, ['m2', 'm3'], preferences
    );

    expect(result.map(recipe => recipe.id)).toEqual([
      'soup', 'pasta', 'bread'
    ]);
  });

  it('sortiert zulässige Rezepte nach positiven Vorlieben', () => {
    const input = [
      { id: 'neutral', name: 'Neutral' },
      { id: 'popular', name: 'Beliebt' },
      { id: 'less', name: 'Weniger beliebt' }
    ];

    const rows = [
      { member_id: 'm1', recipe_id: 'popular', preference: 'likes' as const },
      { member_id: 'm2', recipe_id: 'popular', preference: 'likes' as const },
      { member_id: 'm1', recipe_id: 'less', preference: 'likes' as const }
    ];

    const result = sortRecipesByFamilyPreferences(
      input, ['m1', 'm2', 'm3'], rows
    );

    expect(result.map(recipe => recipe.id)).toEqual([
      'popular', 'less', 'neutral'
    ]);
  });

  it('behält bei gleicher Anzahl positiver Vorlieben die Reihenfolge', () => {
    const input = [
      { id: 'first', name: 'Erstes Rezept' },
      { id: 'second', name: 'Zweites Rezept' }
    ];

    const rows = [
      { member_id: 'm1', recipe_id: 'first', preference: 'likes' as const },
      { member_id: 'm2', recipe_id: 'second', preference: 'likes' as const }
    ];

    const result = sortRecipesByFamilyPreferences(input, ['m1', 'm2'], rows);
    expect(result.map(recipe => recipe.id)).toEqual(['first', 'second']);
  });

  it('ändert ohne ausgewählte Personen weder Reihenfolge noch Bestand', () => {
    const result = sortRecipesByFamilyPreferences(recipes, [], preferences);
    expect(result.map(recipe => recipe.id)).toEqual(
      recipes.map(recipe => recipe.id)
    );
  });

  it('liefert für vollständig neutrale Vorlieben null positive Treffer', () => {
    const counts = getFamilyPreferenceMatchCounts(
      [{ id: 'neutral' }], ['m1', 'm2', 'm3'], []
    );

    expect(counts.get('neutral')).toEqual({
      likes: 0, dislikes: 0, selectedMembers: 3
    });
  });
});

describe('Sortierung nach letztem Kochdatum', () => {
  it('sortiert zuletzt gekochte Rezepte zuerst und belässt nie gekochte Rezepte am Ende in Ursprungsreihenfolge', () => {
    const input = [
      { id: 'never-1', name: 'Nie A' },
      { id: 'old', name: 'Alt' },
      { id: 'never-2', name: 'Nie B' },
      { id: 'recent', name: 'Aktuell' },
    ];
    const latestMap = new Map<string, string>([
      ['old', '2026-04-01T12:00:00.000Z'],
      ['recent', '2026-05-10T18:00:00.000Z'],
    ]);

    const sorted = sortRecipesByLastCooked(input, latestMap);
    expect(sorted.map(r => r.id)).toEqual(['recent', 'old', 'never-1', 'never-2']);
  });
});

