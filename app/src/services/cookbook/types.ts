export type CookbookCuisine =
  | 'Türkisch'
  | 'Italienisch'
  | 'Deutsch'
  | 'Griechisch'
  | 'Mexikanisch'
  | 'Spanisch';

export type CookbookTag =
  | 'Vegetarisch'
  | 'Schnell'
  | 'Ofen'
  | 'Eintopf/Suppe'
  | 'Salat'
  | 'Familie';

export interface CookbookIngredient {
  name: string;
  quantity: number | null;
  unit: string;
}

export interface CookbookRecipeDefinition {
  /** Feste deterministische ID, damit beim WLAN-Sync zwischen Familiengeräten keine Duplikate entstehen. */
  id: string;
  cuisine: CookbookCuisine;
  name: string;
  description: string;
  category: string;
  category_id: string;
  category_ids: string[];
  suitable_meal_type_ids: string[];
  default_servings: number;
  preparation_minutes: number;
  cooking_minutes: number;
  tags: CookbookTag[];
  ingredients: CookbookIngredient[];
  steps: string[];
}

export const COOKBOOK_CUISINES: ReadonlyArray<CookbookCuisine> = [
  'Türkisch',
  'Italienisch',
  'Deutsch',
  'Griechisch',
  'Mexikanisch',
  'Spanisch',
];

export const COOKBOOK_TAGS: ReadonlyArray<CookbookTag> = [
  'Vegetarisch',
  'Schnell',
  'Ofen',
  'Eintopf/Suppe',
  'Salat',
  'Familie',
];
