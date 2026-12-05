import { describe, expect, it } from 'vitest';
import {
  createScaledRecipeDraft,
  formatIngredientQuantity,
  scaleIngredientQuantity
} from './recipe-scaling';

describe('Rezept-Portionsskalierung', () => {
  it('skaliert 500 g für vier auf sechs Portionen zu 750 g', () => {
    expect(scaleIngredientQuantity(500, 4, 6)).toBe(750);
  });

  it('skaliert zwei Eier für vier auf sechs Portionen zu drei Eiern', () => {
    expect(scaleIngredientQuantity(2, 4, 6)).toBe(3);
  });

  it('halbiert Zutatenmengen bei vier auf zwei Portionen', () => {
    expect(scaleIngredientQuantity(300, 4, 2)).toBe(150);
  });

  it('behält Zutaten ohne numerische Menge unverändert', () => {
    expect(scaleIngredientQuantity(null, 4, 8)).toBeNull();
  });

  it('berechnet wiederholte Änderungen immer aus dem Original', () => {
    const original = 500;

    expect(scaleIngredientQuantity(original, 4, 6)).toBe(750);
    expect(scaleIngredientQuantity(original, 4, 8)).toBe(1000);
    expect(scaleIngredientQuantity(original, 4, 2)).toBe(250);
    expect(original).toBe(500);
  });

  it('verändert Mengen bei gleicher Portionszahl nicht', () => {
    expect(scaleIngredientQuantity(125, 4, 4)).toBe(125);
  });

  it('weist eine ursprüngliche Portionszahl von null zurück', () => {
    expect(() => scaleIngredientQuantity(100, 0, 4)).toThrow(RangeError);
  });

  it('weist eine gewünschte Portionszahl von null zurück', () => {
    expect(() => scaleIngredientQuantity(100, 4, 0)).toThrow(RangeError);
  });

  it('formatiert Mengen mit deutschem Dezimalkomma', () => {
    expect(formatIngredientQuantity(1.5)).toBe('1,5');
    expect(formatIngredientQuantity(1.6666)).toBe('1,67');
  });

  it('behält fehlende Mengen auch bei der Formatierung leer', () => {
    expect(formatIngredientQuantity(null)).toBeNull();
  });

  it('erstellt eine neue Rezeptbasis mit skalierten Zutaten', async () => {
    const { createScaledRecipeDraft } = await import('./recipe-scaling');

    const original = {
      name: 'Kartoffelsuppe',
      description: 'Familienrezept',
      category: 'Çorba',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 25,
      ingredients: [
        { name: 'Kartoffeln', quantity: 500, unit: 'g' },
        { name: 'Milch', quantity: 400, unit: 'ml' },
        { name: 'Eier', quantity: 2, unit: 'Stück' },
        { name: 'Salz', quantity: null, unit: '' }
      ],
      steps: ['Schneiden', 'Kochen']
    };

    const updated = createScaledRecipeDraft(original, 6);

    expect(updated.default_servings).toBe(6);
    expect(updated.ingredients.map(item => item.quantity)).toEqual([
      750, 600, 3, null
    ]);
    expect(updated.name).toBe(original.name);
    expect(updated.steps).toEqual(original.steps);
  });

  it('verändert das ursprüngliche Rezept beim Erstellen einer neuen Basis nicht', async () => {
    const { createScaledRecipeDraft } = await import('./recipe-scaling');

    const original = {
      name: 'Pfannkuchen',
      description: '',
      category: '',
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 10,
      ingredients: [{ name: 'Mehl', quantity: 200, unit: 'g' }],
      steps: ['Teig anrühren']
    };

    createScaledRecipeDraft(original, 4);

    expect(original.default_servings).toBe(2);
    expect(original.ingredients[0].quantity).toBe(200);
  });

  it('weist eine ungültige neue Standard-Portionszahl zurück', async () => {
    const { createScaledRecipeDraft } = await import('./recipe-scaling');

    const original = {
      name: 'Test',
      description: '',
      category: '',
      default_servings: 4,
      preparation_minutes: 0,
      cooking_minutes: 0,
      ingredients: [{ name: 'Mehl', quantity: 200, unit: 'g' }],
      steps: []
    };

    expect(() => createScaledRecipeDraft(original, 0)).toThrow(RangeError);
    expect(() => createScaledRecipeDraft(original, 2.5)).toThrow(RangeError);
  });

  it('skaliert bei der Neuanlage Mengen für eine Person auf vier Standardportionen', () => {
    const enteredForOnePerson = {
      name: 'Kartoffelsuppe',
      description: '',
      category: 'Çorba',
      default_servings: 1,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [
        { name: 'Kartoffeln', quantity: 125, unit: 'g' },
        { name: 'Milch', quantity: 100, unit: 'ml' },
        { name: 'Eier', quantity: 0.5, unit: 'Stück' },
        { name: 'Salz', quantity: null, unit: '' }
      ],
      steps: ['Kochen']
    };

    const savedRecipe = createScaledRecipeDraft(
      enteredForOnePerson,
      4
    );

    expect(savedRecipe.default_servings).toBe(4);
    expect(savedRecipe.ingredients.map(item => item.quantity)).toEqual([
      500, 400, 2, null
    ]);

    // Die Eingabebasis bleibt unverändert.
    expect(enteredForOnePerson.default_servings).toBe(1);
    expect(enteredForOnePerson.ingredients[0].quantity).toBe(125);
  });

});
