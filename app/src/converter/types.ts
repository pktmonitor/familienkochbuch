export const UNIVERSAL_RECIPE_FORMAT = 'universal-recipe-bundle';
export const UNIVERSAL_RECIPE_SCHEMA_VERSION = '1.0.0';

export type ConverterFormatId =
  | 'familienkochbuch'
  | 'schema-org'
  | 'cooklang'
  | 'mealie'
  | 'tandoor'
  | 'paprika'
  | 'nextcloud'
  | 'recipesage';

export type FieldConversionStatus =
  | 'exact'
  | 'partial'
  | 'unsupported'
  | 'unknown';

export type QualityIssueSeverity = 'info' | 'warning' | 'error';

export type QualityIssueCode =
  | 'missing-field'
  | 'invalid-quantity'
  | 'unknown-unit'
  | 'unsupported-field'
  | 'unknown-metadata'
  | 'duplicate-recipe'
  | 'missing-image'
  | 'invalid-image'
  | 'external-image'
  | 'parse-warning'
  | 'archive-limit';

export interface DurationValue {
  minutes?: number;
  raw?: string;
}

export interface UniversalSource {
  name?: string;
  author?: string;
  url?: string;
}

export interface UniversalYield {
  servings?: number;
  text?: string;
}

export interface UniversalIngredient {
  id: string;
  position: number;
  rawText: string;
  name: string;
  quantity: number | null;
  quantityMax?: number | null;
  unit: string;
  note?: string;
  group?: string;
  isHeaderOnly?: boolean;
  optional?: boolean;
}

export interface UniversalStep {
  id: string;
  position: number;
  sectionTitle?: string;
  text: string;
  rawMarkup?: string;
  durationSeconds?: number;
  mediaIds?: string[];
  ingredientPositions?: number[];
}

export interface UniversalNutrition {
  raw?: string;
  calories?: string;
  protein?: string;
  fat?: string;
  saturatedFat?: string;
  carbohydrates?: string;
  fiber?: string;
  sugar?: string;
  sodium?: string;
  cholesterol?: string;
  extras?: Record<string, unknown>;
}

export type UniversalMediaStorage =
  | { kind: 'binary'; bytes: Uint8Array; filenameHint?: string }
  | { kind: 'external-url'; url: string }
  | { kind: 'missing'; originalRef: string };

export interface UniversalMediaAsset {
  id: string;
  sha256?: string;
  mimeType: string;
  byteSize?: number;
  filenameHint?: string;
  storage: UniversalMediaStorage;
}

export interface UniversalMediaRef {
  mediaId: string;
  role: 'main' | 'step' | 'gallery';
  stepPosition?: number;
}

export interface UniversalRecipe {
  id: string;
  externalIds?: Record<string, string>;
  title: string;
  description: string;
  notes?: string;
  author?: string;
  source?: UniversalSource;
  yield?: UniversalYield;
  times?: {
    prep?: DurationValue;
    cook?: DurationValue;
    rest?: DurationValue;
    total?: DurationValue;
  };
  categories: string[];
  tags: string[];
  cuisine: string[];
  diets?: string[];
  isFavorite?: boolean;
  difficulty?: string;
  ingredients: UniversalIngredient[];
  steps: UniversalStep[];
  tools?: string[];
  nutrition?: UniversalNutrition;
  mediaRefs: UniversalMediaRef[];
  timestamps?: {
    createdAt?: string;
    updatedAt?: string;
    publishedAt?: string;
    archivedAt?: string;
  };
  /** Erhalt unbekannter / herstellerspezifischer Zusatzdaten für verlustärmere Rückkonvertierung */
  extensions?: Record<string, Record<string, unknown>>;
  locale?: string;
}

export interface UniversalRecipeBundle {
  format: typeof UNIVERSAL_RECIPE_FORMAT;
  schemaVersion: typeof UNIVERSAL_RECIPE_SCHEMA_VERSION;
  createdAt: string;
  sourceFormat: ConverterFormatId;
  sourceAppVersion?: string;
  recipes: UniversalRecipe[];
  media: UniversalMediaAsset[];
  collectionExtensions?: Record<string, unknown>;
}

/** Dateieingabe für Einzeldateien, Mehrfachauswahl, Ordner und ZIP-Archive */
export interface ConverterInputFile {
  path: string;
  name: string;
  bytes: Uint8Array;
  mimeType?: string;
}

export interface ConverterExportOutput {
  format: ConverterFormatId;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  isArchive: boolean;
}

export interface QualityIssue {
  code: QualityIssueCode;
  severity: QualityIssueSeverity;
  status: FieldConversionStatus;
  recipeId?: string;
  recipeTitle?: string;
  fieldPath: string;
  message: string;
}

export interface DuplicatePair {
  recipeId: string;
  recipeTitle: string;
  duplicateOfId: string;
  duplicateOfTitle: string;
  scope: 'within-bundle' | 'existing-library';
  kind: 'exact' | 'similar';
  score: number;
}

export interface ConversionPreviewReport {
  sourceFormat: ConverterFormatId;
  targetFormat?: ConverterFormatId;
  detectedRecipeCount: number;
  imageCount: number;
  embeddedImageCount: number;
  externalImageCount: number;
  missingImageCount: number;
  categories: string[];
  tags: string[];
  transferableFields: string[];
  missingFields: string[];
  unsupportedFields: string[];
  unknownMetadataFields: string[];
  duplicates: DuplicatePair[];
  issues: QualityIssue[];
}

export interface ParseResult {
  bundle: UniversalRecipeBundle;
  issues: QualityIssue[];
}

export interface ExportResult {
  output: ConverterExportOutput;
  issues: QualityIssue[];
}

export interface FormatCapabilities {
  id: ConverterFormatId;
  label: string;
  description: string;
  canImport: boolean;
  canExport: boolean;
  fileExtensions: string[];
  supportedFields: string[];
  unsupportedFields: string[];
  supportsEmbeddedImages: boolean;
  supportsMultipleRecipes: boolean;
}

export interface RecipeFormatAdapter {
  readonly capabilities: FormatCapabilities;
  canHandle(files: ConverterInputFile[]): boolean;
  importFiles(files: ConverterInputFile[]): Promise<ParseResult>;
  exportBundle?(bundle: UniversalRecipeBundle): Promise<ExportResult>;
}

export interface ConvertResult {
  sourceFormat: ConverterFormatId;
  targetFormat: ConverterFormatId;
  bundle: UniversalRecipeBundle;
  output: ConverterExportOutput;
  preview: ConversionPreviewReport;
}
