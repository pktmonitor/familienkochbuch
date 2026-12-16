export type SupportedBarcodeFormat =
  | 'EAN_13'
  | 'EAN_8'
  | 'UPC_A'
  | 'UPC_E'
  | 'QR_CODE'
  | 'UNKNOWN';

export type ProductSource = 'manual' | 'openfoodfacts' | 'ocr' | 'pantry';

export type OcrFieldConfidence = 'high' | 'medium' | 'low';

export interface ProductNutriments {
  energy_kcal_100g?: number | null;
  energy_kj_100g?: number | null;
  fat_100g?: number | null;
  saturated_fat_100g?: number | null;
  carbohydrates_100g?: number | null;
  sugars_100g?: number | null;
  fiber_100g?: number | null;
  proteins_100g?: number | null;
  salt_100g?: number | null;
  nutrition_grade?: string;
}

export interface ProductCatalogItem {
  id: string;
  barcode: string;
  name: string;
  normalized_name: string;
  brand: string;
  category: string;
  default_quantity: number | null;
  default_unit: string;
  package_label: string;
  ingredients_text: string;
  allergens: string[];
  nutriments: ProductNutriments;
  product_photo_id: string | null;
  source: ProductSource;
  source_attribution: string;
  source_license: string;
  external_product_url: string;
  default_storage_location_id: string | null;
  cached_at: string | null;
  last_used_at: string;
  use_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProductCatalogDraft {
  id?: string;
  barcode?: string;
  name: string;
  brand?: string;
  category?: string;
  default_quantity?: number | null;
  default_unit?: string;
  package_label?: string;
  ingredients_text?: string;
  allergens?: string[];
  nutriments?: ProductNutriments;
  product_photo_id?: string | null;
  source?: ProductSource;
  source_attribution?: string;
  source_license?: string;
  external_product_url?: string;
  default_storage_location_id?: string | null;
  cached_at?: string | null;
}

export interface BarcodeValidationResult {
  rawValue: string;
  normalizedBarcode: string;
  extractedGtin: string;
  format: SupportedBarcodeFormat;
  isGtin: boolean;
  checksumValid: boolean | null;
  isPairingQrCode: boolean;
  displayLabel: string;
  warning: string | null;
}

export interface ParsedNetQuantity {
  quantity: number | null;
  unit: string;
  packCount: number | null;
  unitQuantity: number | null;
  netQuantityText: string;
}

export interface ParsedPackagingOcrResult {
  rawText: string;
  name: string;
  nameConfidence: OcrFieldConfidence;
  brand: string;
  brandConfidence: OcrFieldConfidence;
  quantity: number | null;
  unit: string;
  netQuantityText: string;
  packCount: number | null;
  unitQuantity: number | null;
  bestBeforeDate: string | null;
  bestBeforeRaw: string;
  bestBeforeConfidence: OcrFieldConfidence;
  ingredientsText: string;
  warnings: string[];
}

export interface OpenFoodFactsProductResult {
  barcode: string;
  found: boolean;
  name: string;
  brand: string;
  category: string;
  quantity: number | null;
  unit: string;
  netQuantityText: string;
  ingredientsText: string;
  allergens: string[];
  nutriments: ProductNutriments;
  imageUrl: string;
  sourceAttribution: string;
  sourceLicense: string;
  externalProductUrl: string;
}
