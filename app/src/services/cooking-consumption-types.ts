export type IngredientPantryLinkMode = 'auto' | 'linked' | 'none';

export const PANTRY_COOKING_DEDUCTION_SETTINGS_KEY =
  'pantry_cooking_deduction_settings' as const;

export interface PantryCookingDeductionSettings {
  enabled: boolean;
  confirmedAt: string | null;
  allowNegativeStock: boolean;
  showCompactSummary: boolean;
}

export const DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS: PantryCookingDeductionSettings = {
  enabled: false,
  confirmedAt: null,
  allowNegativeStock: false,
  showCompactSummary: true,
};

export const DEFAULT_FRESH_PANTRY_COOKING_SETTINGS: PantryCookingDeductionSettings = {
  enabled: true,
  confirmedAt: '1970-01-01T00:00:00.000Z',
  allowNegativeStock: false,
  showCompactSummary: true,
};

export type CookingPantryConsumptionStatus = 'applied' | 'reverted' | 'skipped';

export interface CookingPantryConsumptionRecord {
  id: string;
  cooking_event_id: string;
  recipe_id: string;
  recipe_name: string;
  recipe_ingredient_id: string | null;
  ingredient_name: string;
  pantry_item_id: string | null;
  pantry_item_name: string;
  planned_servings: number | null;
  cooked_servings: number;
  requested_quantity: number | null;
  requested_unit: string;
  deducted_quantity: number;
  deducted_unit: string;
  shortfall_quantity: number;
  stock_movement_id: string | null;
  undo_movement_id: string | null;
  status: CookingPantryConsumptionStatus;
  reason: string;
  device_id: string;
  reverted_at: string | null;
  reverted_by_device_id: string;
  created_at: string;
  updated_at: string;
}

export type CookingIngredientResolutionStatus =
  | 'ready'
  | 'insufficient-stock'
  | 'needs-manual-mapping'
  | 'ambiguous'
  | 'missing-pantry-item'
  | 'incompatible-unit'
  | 'pantry-no-quantity'
  | 'no-quantity'
  | 'opted-out';

export interface CookingIngredientCandidate {
  pantryItemId: string;
  name: string;
  quantity: number | null;
  unit: string;
  locationLabel: string;
  unitCompatible: boolean;
  matchType: 'explicit' | 'exact-name' | 'similar-name' | 'other';
  reason: string;
}

export interface CookingIngredientDeductionPreview {
  ingredientKey: string;
  recipeIngredientId: string | null;
  ingredientName: string;
  originalQuantity: number | null;
  scaledQuantity: number | null;
  unit: string;
  linkMode: IngredientPantryLinkMode;
  selectedPantryItemId: string | null;
  matchedPantryItemName: string | null;
  pantryCurrentQuantity: number | null;
  pantryCurrentUnit: string;
  projectedRemainingQuantity: number | null;
  projectedRemainingUnit: string;
  projectedDeductedQuantity: number;
  projectedShortfallQuantity: number;
  status: CookingIngredientResolutionStatus;
  warningMessage: string | null;
  candidates: CookingIngredientCandidate[];
}

export interface CookingConsumptionPlanPreview {
  recipeId: string;
  recipeName: string;
  recipeDefaultServings: number;
  cookedServings: number;
  settings: PantryCookingDeductionSettings;
  items: CookingIngredientDeductionPreview[];
  readyCount: number;
  attentionCount: number;
  shortfallCount: number;
}

export interface CookingIngredientMappingOverride {
  recipeIngredientId: string | null;
  ingredientName: string;
  pantryItemId: string | null;
  linkMode: IngredientPantryLinkMode;
  persistToRecipe?: boolean;
}

export interface CookingDeductionSummaryItem {
  ingredientName: string;
  pantryItemName: string;
  deductedQuantity: number;
  deductedUnit: string;
  shortfallQuantity: number;
  remainingQuantity: number | null;
  remainingUnit: string;
  status: CookingPantryConsumptionStatus;
  reason: string;
}

export interface CookingDeductionSummary {
  cookingEventId: string;
  appliedCount: number;
  shortfallCount: number;
  skippedCount: number;
  items: CookingDeductionSummaryItem[];
  compactMessage: string;
}
