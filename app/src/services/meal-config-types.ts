export const MEAL_TYPE_IDS = {
  breakfast: '10000000-0000-4000-8000-000000000101',
  lunch: '10000000-0000-4000-8000-000000000102',
  dinner: '10000000-0000-4000-8000-000000000103',
  snack: '10000000-0000-4000-8000-000000000104',
} as const;

export const MEAL_SLOT_IDS = {
  dinner_soup: '20000000-0000-4000-8000-000000000101',
  dinner_main: '20000000-0000-4000-8000-000000000102',
  dinner_side: '20000000-0000-4000-8000-000000000103',
  dinner_salad: '20000000-0000-4000-8000-000000000104',
  dinner_dessert: '20000000-0000-4000-8000-000000000105',
  breakfast_main: '20000000-0000-4000-8000-000000000201',
  breakfast_side: '20000000-0000-4000-8000-000000000202',
  lunch_soup: '20000000-0000-4000-8000-000000000301',
  lunch_main: '20000000-0000-4000-8000-000000000302',
  lunch_side: '20000000-0000-4000-8000-000000000303',
  lunch_dessert: '20000000-0000-4000-8000-000000000304',
  snack_main: '20000000-0000-4000-8000-000000000401',
} as const;

export type MealSlotCategoryKey = 'soup' | 'main' | 'side' | 'any';

export interface MealTypeRecord {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MealSlotRecord {
  id: string;
  meal_type_id: string;
  name: string;
  slot_key: string;
  preferred_category_key: MealSlotCategoryKey;
  preferred_category_id?: string | null;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MealTypeWithSlots extends MealTypeRecord {
  slots: MealSlotRecord[];
}

export interface MealDaySkipRecord {
  id: string;
  plan_date: string;
  meal_type_id: string;
  is_skipped: boolean;
  updated_by_device_id: string;
  created_at: string;
  updated_at: string;
}

export interface SeededMealTypeDefinition {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

export interface SeededMealSlotDefinition {
  id: string;
  meal_type_id: string;
  name: string;
  slot_key: string;
  preferred_category_key: MealSlotCategoryKey;
  preferred_category_id?: string | null;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

/**
 * Bestehende Standard-Mahlzeiten:
 * Nur "Abendessen" startet aktiv, damit bestehende Haushalte exakt
 * ihren gewohnten Ablauf behalten. Frühstück, Mittagessen und Snack
 * können jederzeit in "Mahlzeiten konfigurieren" aktiviert werden.
 */
export const DEFAULT_SEEDED_MEAL_TYPES: readonly SeededMealTypeDefinition[] = [
  {
    id: MEAL_TYPE_IDS.breakfast,
    name: 'Frühstück',
    sort_order: 0,
    is_active: false,
    is_system: true,
  },
  {
    id: MEAL_TYPE_IDS.lunch,
    name: 'Mittagessen',
    sort_order: 1,
    is_active: false,
    is_system: true,
  },
  {
    id: MEAL_TYPE_IDS.dinner,
    name: 'Abendessen',
    sort_order: 2,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_TYPE_IDS.snack,
    name: 'Snack',
    sort_order: 3,
    is_active: false,
    is_system: false,
  },
];

export const DEFAULT_SEEDED_MEAL_SLOTS: readonly SeededMealSlotDefinition[] = [
  // Frühstück
  {
    id: MEAL_SLOT_IDS.breakfast_main,
    meal_type_id: MEAL_TYPE_IDS.breakfast,
    name: 'Hauptgericht',
    slot_key: 'main',
    preferred_category_key: 'any',
    sort_order: 0,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_SLOT_IDS.breakfast_side,
    meal_type_id: MEAL_TYPE_IDS.breakfast,
    name: 'Beilage',
    slot_key: 'side',
    preferred_category_key: 'side',
    sort_order: 1,
    is_active: false,
    is_system: false,
  },
  // Mittagessen
  {
    id: MEAL_SLOT_IDS.lunch_soup,
    meal_type_id: MEAL_TYPE_IDS.lunch,
    name: 'Suppe',
    slot_key: 'soup',
    preferred_category_key: 'soup',
    sort_order: 0,
    is_active: false,
    is_system: false,
  },
  {
    id: MEAL_SLOT_IDS.lunch_main,
    meal_type_id: MEAL_TYPE_IDS.lunch,
    name: 'Hauptgericht',
    slot_key: 'main',
    preferred_category_key: 'main',
    sort_order: 1,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_SLOT_IDS.lunch_side,
    meal_type_id: MEAL_TYPE_IDS.lunch,
    name: 'Beilage',
    slot_key: 'side',
    preferred_category_key: 'side',
    sort_order: 2,
    is_active: true,
    is_system: false,
  },
  {
    id: MEAL_SLOT_IDS.lunch_dessert,
    meal_type_id: MEAL_TYPE_IDS.lunch,
    name: 'Dessert',
    slot_key: 'dessert',
    preferred_category_key: 'any',
    sort_order: 3,
    is_active: false,
    is_system: false,
  },
  // Abendessen (Standard-Struktur Suppe, Hauptgericht, Beilage aktiv; Salat & Dessert optional zuschaltbar)
  {
    id: MEAL_SLOT_IDS.dinner_soup,
    meal_type_id: MEAL_TYPE_IDS.dinner,
    name: 'Suppe',
    slot_key: 'soup',
    preferred_category_key: 'soup',
    sort_order: 0,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_SLOT_IDS.dinner_main,
    meal_type_id: MEAL_TYPE_IDS.dinner,
    name: 'Hauptgericht',
    slot_key: 'main',
    preferred_category_key: 'main',
    sort_order: 1,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_SLOT_IDS.dinner_side,
    meal_type_id: MEAL_TYPE_IDS.dinner,
    name: 'Beilage',
    slot_key: 'side',
    preferred_category_key: 'side',
    sort_order: 2,
    is_active: true,
    is_system: true,
  },
  {
    id: MEAL_SLOT_IDS.dinner_salad,
    meal_type_id: MEAL_TYPE_IDS.dinner,
    name: 'Salat',
    slot_key: 'salad',
    preferred_category_key: 'side',
    sort_order: 3,
    is_active: false,
    is_system: false,
  },
  {
    id: MEAL_SLOT_IDS.dinner_dessert,
    meal_type_id: MEAL_TYPE_IDS.dinner,
    name: 'Dessert',
    slot_key: 'dessert',
    preferred_category_key: 'any',
    sort_order: 4,
    is_active: false,
    is_system: false,
  },
  // Snack
  {
    id: MEAL_SLOT_IDS.snack_main,
    meal_type_id: MEAL_TYPE_IDS.snack,
    name: 'Snack',
    slot_key: 'snack',
    preferred_category_key: 'any',
    sort_order: 0,
    is_active: true,
    is_system: false,
  },
];

export function resolveLegacyDinnerSlotId(legacySlot: string): string {
  switch (legacySlot) {
    case 'soup':
      return MEAL_SLOT_IDS.dinner_soup;
    case 'side':
      return MEAL_SLOT_IDS.dinner_side;
    case 'main':
    default:
      return MEAL_SLOT_IDS.dinner_main;
  }
}

export function resolveLegacySlotLabel(legacySlot: string): string {
  switch (legacySlot) {
    case 'soup':
      return 'Suppe';
    case 'main':
      return 'Hauptgericht';
    case 'side':
      return 'Beilage';
    case 'salad':
      return 'Salat';
    case 'dessert':
      return 'Dessert';
    case 'snack':
      return 'Snack';
    default:
      return legacySlot || 'Gericht';
  }
}

export function normalizeMealSlotKey(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!normalized) return 'custom';
  if (normalized.includes('suppe') || normalized.includes('vorspeise') || normalized === 'soup') {
    return 'soup';
  }
  if (normalized.includes('haupt') || normalized === 'main') {
    return 'main';
  }
  if (normalized.includes('beilage') || normalized === 'side') {
    return 'side';
  }
  return normalized.slice(0, 32);
}

export function inferPreferredCategoryKey(name: string): MealSlotCategoryKey {
  const key = normalizeMealSlotKey(name);
  if (key === 'soup') return 'soup';
  if (key === 'main') return 'main';
  if (key === 'side' || key === 'salad' || key.includes('salat')) return 'side';
  return 'any';
}
