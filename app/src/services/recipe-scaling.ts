/**
 * Berechnet Zutatenmengen immer anhand der gespeicherten Originalmenge.
 * Die Eingabewerte werden niemals verändert.
 */
export function scaleIngredientQuantity(
  originalQuantity: number | null,
  originalServings: number,
  targetServings: number
): number | null {
  if (originalQuantity === null) return null;

  if (!Number.isFinite(originalQuantity)) {
    throw new RangeError('Ungültige Zutatenmenge.');
  }
  if (!Number.isFinite(originalServings) || originalServings <= 0) {
    throw new RangeError('Die ursprüngliche Portionszahl muss größer als null sein.');
  }
  if (!Number.isFinite(targetServings) || targetServings <= 0) {
    throw new RangeError('Die gewünschte Portionszahl muss größer als null sein.');
  }

  const result = originalQuantity * targetServings / originalServings;

  if (!Number.isFinite(result)) {
    throw new RangeError('Die berechnete Menge ist nicht darstellbar.');
  }

  return result;
}

/**
 * Rundet nur die Anzeige, niemals die gespeicherten Werte.
 */
export function formatIngredientQuantity(
  quantity: number | null
): string | null {
  if (quantity === null) return null;

  if (!Number.isFinite(quantity)) {
    throw new RangeError('Ungültige Zutatenmenge.');
  }

  return new Intl.NumberFormat('de-DE', {
    maximumFractionDigits: 2
  }).format(quantity);
}

export interface ScalableRecipeDraft {
  name: string;
  description: string;
  category: string;
  category_id?: string | null;
  category_ids?: string[];
  suitable_meal_type_ids?: string[];
  default_servings: number;
  preparation_minutes: number;
  cooking_minutes: number;
  ingredients: {
    name: string;
    quantity: number | null;
    unit: string;
  }[];
  steps: string[];
}

/**
 * Erstellt eine neue Rezeptbasis für eine ausdrücklich gewünschte Portionszahl.
 * Das übergebene Rezept und seine Originalmengen werden nicht verändert.
 */
export function createScaledRecipeDraft(
  recipe: ScalableRecipeDraft,
  targetServings: number
): ScalableRecipeDraft {
  if (
    !Number.isFinite(recipe.default_servings) ||
    recipe.default_servings <= 0
  ) {
    throw new RangeError('Die ursprüngliche Portionszahl muss größer als null sein.');
  }

  if (
    !Number.isInteger(targetServings) ||
    targetServings < 1 ||
    targetServings > 999
  ) {
    throw new RangeError('Die neue Portionszahl muss eine ganze Zahl zwischen 1 und 999 sein.');
  }

  return {
    ...recipe,
    ...(recipe.category_ids
      ? { category_ids: [...recipe.category_ids] }
      : {}),
    ...(recipe.suitable_meal_type_ids
      ? { suitable_meal_type_ids: [...recipe.suitable_meal_type_ids] }
      : {}),
    default_servings: targetServings,
    ingredients: recipe.ingredients.map(ingredient => ({
      ...ingredient,
      quantity: scaleIngredientQuantity(
        ingredient.quantity,
        recipe.default_servings,
        targetServings
      )
    })),
    steps: [...recipe.steps]
  };
}
