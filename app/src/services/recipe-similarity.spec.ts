import { describe, expect, it } from 'vitest';
import {
  computeNameSimilarity,
  findSimilarRecipes,
  normalizeRecipeName,
} from './recipe-similarity';

describe('recipe-similarity', () => {
  it('normalisiert Umlaute, Akzente und Sonderzeichen', () => {
    expect(normalizeRecipeName('  Käse-Spätzle! ')).toBe('kaese spaetzle');
    expect(normalizeRecipeName('Crème Brûlée')).toBe('creme brulee');
  });

  it('erkennt exakte und sehr ähnliche Rezeptnamen zuverlässig', () => {
    const existing = [
      { id: 'r1', name: 'Tomatensuppe', archived_at: null },
      { id: 'r2', name: 'Klassische Linsensuppe', archived_at: '2026-10-01T10:00:00.000Z' },
      { id: 'r3', name: 'Apfelkuchen', archived_at: null },
    ];

    const exact = findSimilarRecipes('tomatensuppe', existing);
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({ id: 'r1', kind: 'exact', archived: false });

    const similar = findSimilarRecipes('Linsensuppe', existing);
    expect(similar[0]).toMatchObject({ id: 'r2', kind: 'similar', archived: true });

    expect(findSimilarRecipes('Kartoffelgratin', existing)).toEqual([]);
  });

  it('schließt bei Bearbeitung das aktuelle Rezept anhand excludeRecipeId aus', () => {
    const existing = [
      { id: 'r1', name: 'Pfannkuchen', archived_at: null },
    ];
    expect(findSimilarRecipes('Pfannkuchen', existing, 'r1')).toEqual([]);
  });

  it('berechnet hohe Ähnlichkeitswerte bei Tippfehlern', () => {
    expect(computeNameSimilarity('Spaghetti Bolognese', 'Spagetti Bolognese')).toBeGreaterThan(0.9);
  });
});
