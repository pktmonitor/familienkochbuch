export const DEFAULT_SHOPPING_CATEGORIES = [
  'Obst und Gemüse',
  'Milchprodukte',
  'Backwaren',
  'Fleisch und Fisch',
  'Getränke',
  'Tiefkühlprodukte',
  'Konserven und Trockenprodukte',
  'Haushaltsartikel',
  'Sonstiges',
] as const;

export type DefaultShoppingCategory = (typeof DEFAULT_SHOPPING_CATEGORIES)[number];

export type ShoppingItemStatus = 'open' | 'bought' | 'done' | 'archived';

export interface ShoppingItem {
  id: string;
  name: string;
  normalized_name: string;
  quantity: number | null;
  unit: string;
  category: string;
  note: string;
  preferred_store: string;
  recipe_id: string | null;
  recipe_name: string;
  status: ShoppingItemStatus;
  checked_at: string | null;
  archived_at: string | null;
  bought_quantity: number | null;
  bought_at: string | null;
  bought_by_device_id: string;
  purchase_id: string | null;
  pantry_item_id: string | null;
  brand: string;
  barcode: string;
  purchase_price: number | null;
  best_before_date: string | null;
  storage_location_id: string | null;
  product_photo_id: string | null;
  created_by_device_id: string;
  updated_by_device_id: string;
  created_at: string;
  updated_at: string;
}

export interface ShoppingItemDraft {
  name: string;
  quantity?: number | null;
  unit?: string;
  category?: string;
  note?: string;
  preferred_store?: string;
  recipe_id?: string | null;
  recipe_name?: string;
  brand?: string;
  barcode?: string;
  purchase_price?: number | null;
  best_before_date?: string | null;
  storage_location_id?: string | null;
  product_photo_id?: string | null;
}

export interface ShoppingItemUpdate {
  name?: string;
  quantity?: number | null;
  unit?: string;
  category?: string;
  note?: string;
  preferred_store?: string;
  recipe_id?: string | null;
  recipe_name?: string;
  brand?: string;
  barcode?: string;
  purchase_price?: number | null;
  best_before_date?: string | null;
  storage_location_id?: string | null;
  product_photo_id?: string | null;
}

export type ShoppingPurchaseStatus = 'active' | 'reverted';

export interface ShoppingPurchaseRecord {
  id: string;
  shopping_item_id: string | null;
  pantry_item_id: string | null;
  item_name: string;
  bought_quantity: number;
  unit: string;
  purchased_at: string;
  device_id: string;
  stock_movement_id: string;
  status: ShoppingPurchaseStatus;
  reverted_at: string | null;
  reverted_by_device_id: string;
  correction_note: string;
  best_before_date: string | null;
  purchase_price: number | null;
  brand: string;
  barcode: string;
  storage_location_id: string | null;
  product_photo_id: string | null;
  created_at: string;
  updated_at: string;
}

export type PantryStockMovementType =
  | 'purchase'
  | 'purchase_undo'
  | 'cooking'
  | 'cooking_undo'
  | 'manual_adjustment'
  | 'correction';

export interface PantryStockMovementRecord {
  id: string;
  pantry_item_id: string;
  purchase_id: string | null;
  cooking_consumption_id?: string | null;
  movement_type: PantryStockMovementType;
  delta_quantity: number;
  applied_delta: number;
  unit: string;
  occurred_at: string;
  device_id: string;
  note: string;
  created_at: string;
  updated_at: string;
}

export type PantryMatchConfidence =
  | 'exact-barcode'
  | 'exact-name-unit'
  | 'compatible-unit'
  | 'missing-quantity'
  | 'similar-name'
  | 'incompatible-unit';

export interface PantryMatchCandidateSummary {
  id: string;
  name: string;
  quantity: number | null;
  unit: string;
  storage_location_id: string | null;
  best_before_date: string | null;
  brand: string;
  barcode: string;
  purchase_price: number | null;
  last_purchased_at: string | null;
  product_photo_id: string | null;
}

export interface PantryMatchCandidate {
  pantryItem: PantryMatchCandidateSummary;
  matchConfidence: PantryMatchConfidence;
  reason: string;
  unitCompatible: boolean;
  locationLabel: string;
  previewAfterQuantity: number | null;
  previewAfterUnit: string;
}

export interface PurchaseCandidateAnalysis {
  status: 'unique-match' | 'new-product' | 'ambiguous';
  recommendedPantryItemId: string | null;
  candidates: PantryMatchCandidate[];
  incompatibilityWarning: string | null;
  explanation: string;
}

export interface ShoppingCategoryOrderRecord {
  id: 'default';
  order: string[];
  updated_by_device_id: string;
  created_at: string;
  updated_at: string;
}

export const SHOPPING_EXPORT_FORMAT = 'familienkochbuch-shopping-list';
export const SHOPPING_EXPORT_VERSION = 1;

export interface ShoppingListExportItem {
  id: string;
  version: number;
  name: string;
  quantity: number | null;
  unit: string;
  category: string;
  note: string;
  preferred_store: string;
  recipe_id: string | null;
  recipe_name: string;
  status: ShoppingItemStatus;
  checked_at: string | null;
  archived_at: string | null;
  bought_quantity?: number | null;
  bought_at?: string | null;
  purchase_id?: string | null;
  pantry_item_id?: string | null;
  brand?: string;
  barcode?: string;
  purchase_price?: number | null;
  best_before_date?: string | null;
  storage_location_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShoppingListExportPayload {
  format: typeof SHOPPING_EXPORT_FORMAT;
  formatVersion: number;
  exportedAt: string;
  categoryOrder: string[];
  items: ShoppingListExportItem[];
}
