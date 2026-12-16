/**
 * Typen, deterministische Standard-IDs, Farbpalette und Icon-Optionen
 * für individuelle Rezeptkategorien und Gerichtstypen.
 */

export type StandardRecipeCategorySystemKey = 'main' | 'soup' | 'side';

export type RecipeCategoryColorKey =
  | 'sage'
  | 'terracotta'
  | 'amber'
  | 'olive'
  | 'plum'
  | 'ocean'
  | 'berry'
  | 'slate'
  | 'cocoa'
  | 'rose';

export type RecipeCategoryIconKey =
  | ''
  | 'pot'
  | 'bowl'
  | 'leaf'
  | 'plate'
  | 'flame'
  | 'clock'
  | 'star'
  | 'heart'
  | 'globe'
  | 'utensils';

export interface RecipeCategoryColorOption {
  key: RecipeCategoryColorKey;
  label: string;
}

export interface RecipeCategoryIconOption {
  key: RecipeCategoryIconKey;
  label: string;
}

export const RECIPE_CATEGORY_IDS = {
  main: 'c1000000-0000-4000-8000-000000000001',
  soup: 'c1000000-0000-4000-8000-000000000002',
  side: 'c1000000-0000-4000-8000-000000000003',
} as const;

export const RECIPE_CATEGORY_COLORS: ReadonlyArray<RecipeCategoryColorOption> = [
  { key: 'sage', label: 'Salbei' },
  { key: 'terracotta', label: 'Terrakotta' },
  { key: 'amber', label: 'Honig' },
  { key: 'olive', label: 'Olive' },
  { key: 'ocean', label: 'Fjord' },
  { key: 'plum', label: 'Pflaume' },
  { key: 'berry', label: 'Beere' },
  { key: 'cocoa', label: 'Kakao' },
  { key: 'rose', label: 'Hagebutte' },
  { key: 'slate', label: 'Schiefer' },
];

export const RECIPE_CATEGORY_ICONS: ReadonlyArray<RecipeCategoryIconOption> = [
  { key: '', label: 'Kein Symbol' },
  { key: 'plate', label: 'Teller' },
  { key: 'bowl', label: 'Schale' },
  { key: 'pot', label: 'Topf' },
  { key: 'leaf', label: 'Blatt' },
  { key: 'flame', label: 'Grill / Feuer' },
  { key: 'clock', label: 'Schnell' },
  { key: 'star', label: 'Favorit' },
  { key: 'heart', label: 'Familie' },
  { key: 'globe', label: 'Weltküche' },
  { key: 'utensils', label: 'Besteck' },
];

export interface RecipeCategoryRecord {
  id: string;
  name: string;
  normalized_name: string;
  color: RecipeCategoryColorKey;
  icon: RecipeCategoryIconKey;
  sort_order: number;
  is_system: boolean;
  system_key: StandardRecipeCategorySystemKey | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecipeCategoryDraft {
  name: string;
  color?: RecipeCategoryColorKey;
  icon?: RecipeCategoryIconKey;
  sort_order?: number;
}

export interface RecipeCategoryMergeRecord {
  source_category_id: string;
  target_category_id: string;
  source_name: string;
  merged_at: string;
}

export interface RecipeCategoryUsageStats {
  categoryId: string;
  recipeCount: number;
  mealSlotCount: number;
}

export const DEFAULT_SEEDED_RECIPE_CATEGORIES: ReadonlyArray<
  Omit<RecipeCategoryRecord, 'created_at' | 'updated_at'>
> = [
  {
    id: RECIPE_CATEGORY_IDS.main,
    name: 'Hauptgericht',
    normalized_name: 'hauptgericht',
    color: 'sage',
    icon: 'plate',
    sort_order: 10,
    is_system: true,
    system_key: 'main',
    archived_at: null,
  },
  {
    id: RECIPE_CATEGORY_IDS.soup,
    name: 'Suppe / Vorspeise',
    normalized_name: 'suppe / vorspeise',
    color: 'terracotta',
    icon: 'bowl',
    sort_order: 20,
    is_system: true,
    system_key: 'soup',
    archived_at: null,
  },
  {
    id: RECIPE_CATEGORY_IDS.side,
    name: 'Beilage',
    normalized_name: 'beilage',
    color: 'amber',
    icon: 'utensils',
    sort_order: 30,
    is_system: true,
    system_key: 'side',
    archived_at: null,
  },
];

const VALID_COLORS = new Set<string>(RECIPE_CATEGORY_COLORS.map(item => item.key));
const VALID_ICONS = new Set<string>(RECIPE_CATEGORY_ICONS.map(item => item.key));

export function sanitizeRecipeCategoryColor(
  value: string | null | undefined,
  fallback: RecipeCategoryColorKey = 'sage',
): RecipeCategoryColorKey {
  if (value && VALID_COLORS.has(value)) {
    return value as RecipeCategoryColorKey;
  }
  return fallback;
}

export function sanitizeRecipeCategoryIcon(
  value: string | null | undefined,
): RecipeCategoryIconKey {
  if (value && VALID_ICONS.has(value)) {
    return value as RecipeCategoryIconKey;
  }
  return '';
}

/**
 * Erzeugt eine deterministische UUIDv4-ähnliche Kennung für migrierte
 * Alt-Kategorienamen, sodass zwei Geräte vor einem Sync identische
 * Altnamen möglichst auf dieselbe ID abbilden.
 */
export function deriveLegacyCategoryUuid(normalizedName: string): string {
  const input = normalizedName.trim().toLowerCase() || 'custom';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;

  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + index * 7), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (code * 31 + 17), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (code + 0x9e37), 0x27d4eb2f) >>> 0;
  }

  const hex =
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    h3.toString(16).padStart(8, '0') +
    h4.toString(16).padStart(8, '0');

  const timeHiAndVersion = (parseInt(hex.slice(12, 16), 16) & 0x0fff) | 0x4000;
  const clockSeq = (parseInt(hex.slice(16, 20), 16) & 0x3fff) | 0x8000;

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    timeHiAndVersion.toString(16).padStart(4, '0'),
    clockSeq.toString(16).padStart(4, '0'),
    hex.slice(20, 32),
  ].join('-');
}

export function getCategoryColorCssVars(
  color: RecipeCategoryColorKey | string | null | undefined,
): Record<string, string> {
  const tone = sanitizeRecipeCategoryColor(color, 'slate');
  return {
    '--cat-badge-bg': `var(--cat-${tone}-bg)`,
    '--cat-badge-border': `var(--cat-${tone}-border)`,
    '--cat-badge-text': `var(--cat-${tone}-text)`,
    '--cat-badge-dot': `var(--cat-${tone}-dot)`,
  };
}
