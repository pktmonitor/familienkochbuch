import type { MealDaySkipRecord, MealTypeWithSlots } from './meal-config-types';
import { resolveLegacySlotLabel } from './meal-config-types';
import {
  buildLocationPath,
  normalizePantryName,
  type PantryItem,
  type StorageLocation,
} from './pantry-repository';
import type { Recipe } from './recipe-repository';
import { formatIngredientQuantity, scaleIngredientQuantity } from './recipe-scaling';
import {
  areUnitsCompatible,
  combineQuantities,
  extractWeeklyPlanMeals,
  getCompatibilityKey,
  resolveUnitSpec,
  suggestShoppingCategory,
  type SelectablePlannedMeal,
} from './shopping-planner-service';
import { areCookingUnitsCompatible } from './cooking-consumption-service';
import type { IngredientPantryLinkMode } from './cooking-consumption-types';
import type { MemberRecipePreference } from './family-repository';
import {
  normalizeShoppingItemName,
  type ApprovedShoppingAddition,
} from './shopping-repository';
import type { ShoppingItem } from './shopping-types';
import type { WeeklyPlan } from './weekly-plan-repository';

export type PantryCheckScope = 'today' | 'week';

export type PantryCheckItemStatus =
  | 'missing'
  | 'needs-check'
  | 'available'
  | 'opted-out';

export type PantryCheckOverallStatus =
  | 'no-meals'
  | 'missing'
  | 'needs-check'
  | 'all-available';

export interface PantryCheckSourceMeal {
  plannedItemId: string;
  planDate: string;
  weekdayLabel?: string;
  mealLabel: string;
  recipeId: string;
  recipeName: string;
  recipeIngredientId?: string;
  servings: number;
  requiredQuantity: number | null;
  unit: string;
}

export interface PantryCheckShoppingHint {
  itemId: string;
  quantity: number | null;
  unit: string;
  display: string;
}

export interface PantryCheckItem {
  key: string;
  name: string;
  normalizedName: string;
  status: PantryCheckItemStatus;
  linkMode: IngredientPantryLinkMode;
  requiredQuantity: number | null;
  requiredUnit: string;
  requiredDisplay: string;
  availableQuantity: number | null;
  availableUnit: string;
  availableDisplay: string;
  shortfallQuantity: number | null;
  shortfallUnit: string;
  shortfallDisplay: string;
  matchedPantryItemId: string | null;
  matchedPantryItemName: string | null;
  matchedLocationLabel: string;
  similarPantryNames: string[];
  reason: string;
  sourceMeals: PantryCheckSourceMeal[];
  onShoppingList: PantryCheckShoppingHint | null;
}

export interface PantryCheckResult {
  scope: PantryCheckScope;
  overallStatus: PantryCheckOverallStatus;
  headline: string;
  summaryText: string;
  plannedMealCount: number;
  items: PantryCheckItem[];
  missingItems: PantryCheckItem[];
  needsCheckItems: PantryCheckItem[];
  availableItems: PantryCheckItem[];
  optedOutItems: PantryCheckItem[];
  missingCount: number;
  needsCheckCount: number;
  availableCount: number;
  optedOutCount: number;
  previewMissingItems: PantryCheckItem[];
  remainingMissingPreviewCount: number;
  previewNeedsCheckItems: PantryCheckItem[];
}

function roundCalc(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function areSimilarPantryNames(normA: string, normB: string): boolean {
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const pluralSuffixes = ['e', 'en', 'n', 'er', 's'];
  for (const suffix of pluralSuffixes) {
    if (`${normA}${suffix}` === normB || `${normB}${suffix}` === normA) {
      return true;
    }
  }

  const tokensA = normA.split(' ').filter(t => t.length >= 3);
  const tokensB = normB.split(' ').filter(t => t.length >= 3);
  if (tokensA.length === 1 && tokensB.length > 1 && tokensB.includes(tokensA[0])) {
    return true;
  }
  if (tokensB.length === 1 && tokensA.length > 1 && tokensA.includes(tokensB[0])) {
    return true;
  }
  if (normA.length >= 5 && normB.length >= 5 && (normA.includes(normB) || normB.includes(normA))) {
    return true;
  }

  return false;
}

function formatBaseMeasurement(
  baseValue: number,
  dimension: 'mass' | 'volume',
  preferredDisplayUnit?: string,
): { quantity: number; unit: string } {
  const cleanVal = Math.max(0, roundCalc(baseValue));
  if (dimension === 'mass') {
    if (cleanVal >= 1000) {
      return { quantity: roundCalc(cleanVal / 1000), unit: 'kg' };
    }
    if (cleanVal > 0 && cleanVal < 1 && preferredDisplayUnit === 'mg') {
      return { quantity: roundCalc(cleanVal * 1000), unit: 'mg' };
    }
    return { quantity: cleanVal, unit: 'g' };
  }
  if (cleanVal >= 1000) {
    return { quantity: roundCalc(cleanVal / 1000), unit: 'l' };
  }
  return { quantity: cleanVal, unit: 'ml' };
}

export function formatPantryCheckQuantity(
  quantity: number | null | undefined,
  unit: string,
): string {
  const cleanUnit = (unit ?? '').trim();
  if (quantity === null || quantity === undefined || !Number.isFinite(quantity)) {
    return cleanUnit || '–';
  }
  const formattedQty = formatIngredientQuantity(quantity) || String(quantity);
  return cleanUnit ? `${formattedQty} ${cleanUnit}` : formattedQty;
}

function formatShortMealDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.`;
}

const GERMAN_WEEKDAYS = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
] as const;

export function getGermanWeekdayLabel(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  return GERMAN_WEEKDAYS[dt.getDay()] ?? isoDate;
}

function formatMealLabel(meal: SelectablePlannedMeal): string {
  const weekday = getGermanWeekdayLabel(meal.planDate);
  const dateShort = formatShortMealDate(meal.planDate);
  const mealName = (meal.mealTypeName ?? '').trim();
  const slotName = (meal.slotName ?? '').trim() || resolveLegacySlotLabel(meal.slot);
  const slotDisplay = mealName ? `${mealName} · ${slotName}` : slotName;
  return `${weekday}, ${dateShort} ${slotDisplay}`;
}

function getEffectiveCompatKey(rawUnit: string): string {
  const clean = rawUnit.trim();
  if (!clean) return 'unit:stück';
  const spec = resolveUnitSpec(clean);
  if (!spec) return 'unit:stück';
  if (spec.dimension === 'mass') return 'dim:mass';
  if (spec.dimension === 'volume') return 'dim:volume';
  return getCompatibilityKey(clean);
}

interface AggregatedDemandEntry {
  key: string;
  name: string;
  normalizedName: string;
  linkMode: IngredientPantryLinkMode;
  explicitPantryItemId: string | null;
  unit: string;
  compatKey: string;
  quantity: number | null;
  sourceMeals: PantryCheckSourceMeal[];
}

function addToDemandGroup(
  map: Map<string, AggregatedDemandEntry>,
  input: {
    name: string;
    normalizedName: string;
    linkMode: IngredientPantryLinkMode;
    explicitPantryItemId: string | null;
    quantity: number | null;
    unit: string;
    sourceMeal: PantryCheckSourceMeal;
  },
): void {
  const cleanUnit = input.unit.trim();
  const spec = cleanUnit ? resolveUnitSpec(cleanUnit) : null;
  const displayUnit = spec?.display ?? cleanUnit;
  const compatKey = getEffectiveCompatKey(cleanUnit);

  const key =
    input.linkMode === 'none'
      ? `none::${input.normalizedName}::${compatKey}`
      : input.linkMode === 'linked' && input.explicitPantryItemId
        ? `linked::${input.explicitPantryItemId}::${compatKey}`
        : `auto::${input.normalizedName}::${compatKey}`;

  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      key,
      name: input.name,
      normalizedName: input.normalizedName,
      linkMode: input.linkMode,
      explicitPantryItemId: input.explicitPantryItemId,
      unit: displayUnit,
      compatKey,
      quantity: input.quantity !== null ? roundCalc(input.quantity) : null,
      sourceMeals: [input.sourceMeal],
    });
    return;
  }

  existing.sourceMeals.push(input.sourceMeal);

  if (existing.quantity === null || input.quantity === null) {
    existing.quantity = null;
    return;
  }

  const existingSpec = existing.unit ? resolveUnitSpec(existing.unit) : null;
  if (
    existingSpec &&
    spec &&
    (existingSpec.dimension === 'mass' || existingSpec.dimension === 'volume') &&
    existingSpec.dimension === spec.dimension
  ) {
    const sumBase = roundCalc(
      existing.quantity * existingSpec.factorToBase +
        input.quantity * spec.factorToBase,
    );
    const formatted = formatBaseMeasurement(
      sumBase,
      existingSpec.dimension,
      existingSpec.display,
    );
    existing.quantity = formatted.quantity;
    existing.unit = formatted.unit;
  } else {
    existing.quantity = roundCalc(existing.quantity + input.quantity);
    if (!existing.unit && displayUnit) {
      existing.unit = displayUnit;
    }
  }
}

interface PantryPoolAllocation {
  itemIds: string[];
  primaryItem: PantryItem;
  locationLabel: string;
  compatible: boolean;
  hasMissingQuantity: boolean;
  dimension: 'mass' | 'volume' | 'discrete' | 'unknown';
  preferredUnit: string;
  remainingBase: number | null;
  totalBase: number | null;
}

function findShoppingHint(
  normalizedName: string,
  unit: string,
  openShoppingByNorm: Map<string, ShoppingItem[]>,
): PantryCheckShoppingHint | null {
  const shopNorm = normalizeShoppingItemName(normalizedName);
  const candidates = openShoppingByNorm.get(shopNorm) ?? [];
  if (candidates.length === 0) return null;
  const compatible = candidates.find(item =>
    areUnitsCompatible(item.unit, unit) || areCookingUnitsCompatible(item.unit, unit),
  );
  const chosen = compatible ?? candidates[0];
  return {
    itemId: chosen.id,
    quantity: chosen.quantity,
    unit: chosen.unit,
    display: formatPantryCheckQuantity(chosen.quantity, chosen.unit),
  };
}

function buildStatusMessages(
  scope: PantryCheckScope,
  overallStatus: PantryCheckOverallStatus,
  missingCount: number,
  needsCheckCount: number,
): { headline: string; summaryText: string } {
  if (overallStatus === 'no-meals') {
    return {
      headline: scope === 'today' ? 'Keine offenen Mahlzeiten für heute.' : 'Keine offenen Mahlzeiten für diese Woche.',
      summaryText: '',
    };
  }

  if (scope === 'today') {
    if (overallStatus === 'missing') {
      const headline =
        missingCount === 1
          ? 'Für heute fehlt noch 1 Zutat!'
          : `Für heute fehlen noch ${missingCount} Zutaten!`;
      const summaryText =
        needsCheckCount > 0
          ? `Zusätzlich ${needsCheckCount === 1 ? 'ist 1 Zutat' : `sind ${needsCheckCount} Zutaten`} noch nicht eindeutig prüfbar.`
          : '';
      return { headline, summaryText };
    }
    if (overallStatus === 'needs-check') {
      return {
        headline: 'Einige Zutaten konnten noch nicht vollständig geprüft werden.',
        summaryText:
          needsCheckCount === 1
            ? '1 Zutat erfordert einen kurzen Blick in den Vorrat.'
            : `${needsCheckCount} Zutaten erfordern einen kurzen Blick in den Vorrat.`,
      };
    }
    return {
      headline: 'Alles vorhanden – du kannst heute alles zubereiten!',
      summaryText: '',
    };
  }

  // Wochenansicht
  if (overallStatus === 'missing') {
    const headline =
      missingCount === 1
        ? 'Für diese Woche fehlt noch 1 Zutat.'
        : `Für diese Woche fehlen noch ${missingCount} Zutaten.`;
    const summaryText =
      needsCheckCount > 0
        ? `${needsCheckCount === 1 ? '1 weitere Zutat muss' : `${needsCheckCount} weitere Zutaten müssen`} noch geprüft werden.`
        : '';
    return { headline, summaryText };
  }
  if (overallStatus === 'needs-check') {
    const headline =
      needsCheckCount === 1
        ? '1 Zutat muss noch geprüft werden.'
        : `${needsCheckCount} Zutaten müssen noch geprüft werden.`;
    return {
      headline,
      summaryText: 'Es fehlen keine eindeutig erkannten Zutaten, aber einige Angaben sind unvollständig oder abweichend.',
    };
  }
  return {
    headline: 'Alle Zutaten für diese Woche sind vorhanden.',
    summaryText: '',
  };
}

function summarizePantryGroup(
  candidates: ReadonlyArray<PantryItem>,
  requiredUnit: string,
  locations: ReadonlyArray<StorageLocation>,
): PantryPoolAllocation {
  const primaryItem = candidates[0];
  const locationLabels = Array.from(
    new Set(
      candidates
        .map(c => buildLocationPath(c.storage_location_id, [...locations]))
        .filter(Boolean),
    ),
  );
  const locationLabel = locationLabels.join(', ');

  const allCompatible = candidates.every(c =>
    areCookingUnitsCompatible(c.unit, requiredUnit),
  );
  if (!allCompatible) {
    return {
      itemIds: candidates.map(c => c.id),
      primaryItem,
      locationLabel,
      compatible: false,
      hasMissingQuantity: false,
      dimension: 'unknown',
      preferredUnit: primaryItem.unit,
      remainingBase: null,
      totalBase: null,
    };
  }

  const hasMissingQuantity = candidates.some(
    c => c.quantity === null || c.quantity === undefined || !Number.isFinite(Number(c.quantity)),
  );
  if (hasMissingQuantity) {
    return {
      itemIds: candidates.map(c => c.id),
      primaryItem,
      locationLabel,
      compatible: true,
      hasMissingQuantity: true,
      dimension: 'unknown',
      preferredUnit: primaryItem.unit,
      remainingBase: null,
      totalBase: null,
    };
  }

  const refSpec =
    resolveUnitSpec(requiredUnit) ?? resolveUnitSpec(primaryItem.unit);
  if (refSpec && (refSpec.dimension === 'mass' || refSpec.dimension === 'volume')) {
    let totalBase = 0;
    for (const c of candidates) {
      const cSpec = resolveUnitSpec(c.unit);
      if (!cSpec || cSpec.dimension !== refSpec.dimension) {
        return {
          itemIds: candidates.map(c => c.id),
          primaryItem,
          locationLabel,
          compatible: false,
          hasMissingQuantity: false,
          dimension: 'unknown',
          preferredUnit: primaryItem.unit,
          remainingBase: null,
          totalBase: null,
        };
      }
      totalBase += Math.max(0, Number(c.quantity)) * cSpec.factorToBase;
    }
    const cleanTotal = roundCalc(totalBase);
    return {
      itemIds: candidates.map(c => c.id),
      primaryItem,
      locationLabel,
      compatible: true,
      hasMissingQuantity: false,
      dimension: refSpec.dimension,
      preferredUnit: refSpec.display,
      remainingBase: cleanTotal,
      totalBase: cleanTotal,
    };
  }

  const totalDiscrete = roundCalc(
    candidates.reduce((sum, c) => sum + Math.max(0, Number(c.quantity)), 0),
  );
  return {
    itemIds: candidates.map(c => c.id),
    primaryItem,
    locationLabel,
    compatible: true,
    hasMissingQuantity: false,
    dimension: 'discrete',
    preferredUnit: refSpec?.display ?? (primaryItem.unit.trim() || requiredUnit.trim()),
    remainingBase: totalDiscrete,
    totalBase: totalDiscrete,
  };
}

/**
 * Pure Hauptfunktion für die intelligente Vorratsprüfung.
 * Prüft alle noch offenen (nicht gekochten) geplanten Mahlzeiten der übergebenen Liste
 * gegen den bestehenden Vorrat (inkl. Portionsskalierung, Einheitenumrechnung,
 * Verknüpfungsmodus, Zusammenführung über mehrere Tage und Abgleich mit der Einkaufsliste).
 */
export function analyzePlannedMealsPantry(options: {
  scope: PantryCheckScope;
  meals: ReadonlyArray<SelectablePlannedMeal>;
  pantryItems: ReadonlyArray<PantryItem>;
  locations?: ReadonlyArray<StorageLocation>;
  openShoppingItems?: ReadonlyArray<ShoppingItem>;
}): PantryCheckResult {
  const {
    scope,
    meals,
    pantryItems,
    locations = [],
    openShoppingItems = [],
  } = options;

  // Bereits vollständig gekochte Gerichte nicht mehr in den offenen Bedarf einrechnen
  const openMeals = meals.filter(meal => meal.status === 'planned');
  if (openMeals.length === 0) {
    const { headline, summaryText } = buildStatusMessages(scope, 'no-meals', 0, 0);
    return {
      scope,
      overallStatus: 'no-meals',
      headline,
      summaryText,
      plannedMealCount: 0,
      items: [],
      missingItems: [],
      needsCheckItems: [],
      availableItems: [],
      optedOutItems: [],
      missingCount: 0,
      needsCheckCount: 0,
      availableCount: 0,
      optedOutCount: 0,
      previewMissingItems: [],
      remainingMissingPreviewCount: 0,
      previewNeedsCheckItems: [],
    };
  }

  const pantryById = new Map(pantryItems.map(item => [item.id, item]));
  const pantryByNorm = new Map<string, PantryItem[]>();
  for (const p of pantryItems) {
    const norm = p.normalized_name || normalizePantryName(p.name);
    if (!norm) continue;
    const list = pantryByNorm.get(norm) ?? [];
    list.push(p);
    pantryByNorm.set(norm, list);
  }

  const openShoppingByNorm = new Map<string, ShoppingItem[]>();
  for (const s of openShoppingItems) {
    if (s.status !== 'open') continue;
    const norm = s.normalized_name || normalizeShoppingItemName(s.name);
    if (!norm) continue;
    const list = openShoppingByNorm.get(norm) ?? [];
    list.push(s);
    openShoppingByNorm.set(norm, list);
  }

  // 1. Bedarf über alle offenen geplanten Mahlzeiten zusammenführen
  const demandMap = new Map<string, AggregatedDemandEntry>();

  for (const meal of openMeals) {
    const baseServings =
      Number.isFinite(meal.recipe.default_servings) && meal.recipe.default_servings > 0
        ? meal.recipe.default_servings
        : 4;
    const targetServings =
      Number.isFinite(meal.servings) && meal.servings > 0
        ? meal.servings
        : baseServings;
    const mealLabel = formatMealLabel(meal);

    for (const ing of meal.recipe.ingredients) {
      const cleanName = ing.name.trim();
      if (!cleanName) continue;
      const normName = normalizePantryName(cleanName);
      const linkMode: IngredientPantryLinkMode =
        ing.pantry_link_mode === 'linked' || ing.pantry_link_mode === 'none'
          ? ing.pantry_link_mode
          : 'auto';
      const explicitPantryItemId =
        linkMode === 'linked' ? (ing.pantry_item_id ?? null) : null;

      const scaledQty =
        ing.quantity !== null && Number.isFinite(ing.quantity)
          ? roundCalc(scaleIngredientQuantity(ing.quantity, baseServings, targetServings) ?? 0)
          : null;

      addToDemandGroup(demandMap, {
        name: cleanName,
        normalizedName: normName,
        linkMode,
        explicitPantryItemId,
        quantity: scaledQty,
        unit: ing.unit ?? '',
        sourceMeal: {
          plannedItemId: meal.plannedItemId,
          planDate: meal.planDate,
          weekdayLabel: getGermanWeekdayLabel(meal.planDate),
          mealLabel,
          recipeId: meal.recipe.id,
          recipeName: meal.recipe.name,
          recipeIngredientId: ing.id,
          servings: targetServings,
          requiredQuantity: scaledQty,
          unit: (ing.unit ?? '').trim(),
        },
      });
    }
  }

  // 2. Gemeinsamer verbrauchbarer Vorratspool (verhindert Doppelzählung zwischen Zeilen)
  const remainingPoolByItemId = new Map<string, { value: number; dimension: 'mass' | 'volume' | 'discrete'; unit: string }>();
  for (const p of pantryItems) {
    if (p.quantity === null || p.quantity === undefined || !Number.isFinite(Number(p.quantity))) {
      continue;
    }
    const spec = resolveUnitSpec(p.unit);
    if (spec && (spec.dimension === 'mass' || spec.dimension === 'volume')) {
      remainingPoolByItemId.set(p.id, {
        value: Math.max(0, roundCalc(Number(p.quantity) * spec.factorToBase)),
        dimension: spec.dimension,
        unit: spec.display,
      });
    } else {
      remainingPoolByItemId.set(p.id, {
        value: Math.max(0, roundCalc(Number(p.quantity))),
        dimension: 'discrete',
        unit: spec?.display ?? p.unit.trim(),
      });
    }
  }

  const demands = Array.from(demandMap.values());
  const resultItems: PantryCheckItem[] = [];

  for (const demand of demands) {
    const requiredDisplay = formatPantryCheckQuantity(demand.quantity, demand.unit);
    const shoppingHint = findShoppingHint(
      demand.normalizedName,
      demand.unit,
      openShoppingByNorm,
    );

    if (demand.linkMode === 'none') {
      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status: 'opted-out',
        linkMode: 'none',
        requiredQuantity: demand.quantity,
        requiredUnit: demand.unit,
        requiredDisplay,
        availableQuantity: null,
        availableUnit: '',
        availableDisplay: '–',
        shortfallQuantity: null,
        shortfallUnit: '',
        shortfallDisplay: '–',
        matchedPantryItemId: null,
        matchedPantryItemName: null,
        matchedLocationLabel: '',
        similarPantryNames: [],
        reason: 'Im Rezept von der Vorratsprüfung ausgenommen.',
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
      continue;
    }

    // Rezeptzutat ohne Mengenangabe -> ehrlich als "prüfen" melden
    if (demand.quantity === null) {
      let matchedName: string | null = null;
      let matchedId: string | null = null;
      let matchedLoc = '';
      if (demand.linkMode === 'linked' && demand.explicitPantryItemId) {
        const linked = pantryById.get(demand.explicitPantryItemId);
        if (linked) {
          matchedId = linked.id;
          matchedName = linked.name;
          matchedLoc = buildLocationPath(linked.storage_location_id, [...locations]);
        }
      } else {
        const exact = pantryByNorm.get(demand.normalizedName) ?? [];
        if (exact.length > 0) {
          matchedId = exact[0].id;
          matchedName = exact[0].name;
          matchedLoc = buildLocationPath(exact[0].storage_location_id, [...locations]);
        }
      }
      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status: 'needs-check',
        linkMode: demand.linkMode,
        requiredQuantity: null,
        requiredUnit: demand.unit,
        requiredDisplay: demand.unit || 'Ohne Menge',
        availableQuantity: null,
        availableUnit: '',
        availableDisplay: matchedName ? 'Vorhanden (ohne Abgleich)' : '–',
        shortfallQuantity: null,
        shortfallUnit: '',
        shortfallDisplay: '–',
        matchedPantryItemId: matchedId,
        matchedPantryItemName: matchedName,
        matchedLocationLabel: matchedLoc,
        similarPantryNames: [],
        reason: matchedName
          ? `Keine Menge im Rezept angegeben (im Vorrat als „${matchedName}“).`
          : 'Keine Menge im Rezept angegeben – bitte kurz prüfen.',
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
      continue;
    }

    // Passende Vorratseinträge ermitteln
    let candidates: PantryItem[] = [];
    let similarPantryNames: string[] = [];

    if (demand.linkMode === 'linked') {
      const linked = demand.explicitPantryItemId
        ? pantryById.get(demand.explicitPantryItemId)
        : undefined;
      if (!linked) {
        resultItems.push({
          key: demand.key,
          name: demand.name,
          normalizedName: demand.normalizedName,
          status: 'needs-check',
          linkMode: 'linked',
          requiredQuantity: demand.quantity,
          requiredUnit: demand.unit,
          requiredDisplay,
          availableQuantity: null,
          availableUnit: '',
          availableDisplay: '–',
          shortfallQuantity: null,
          shortfallUnit: '',
          shortfallDisplay: '–',
          matchedPantryItemId: null,
          matchedPantryItemName: null,
          matchedLocationLabel: '',
          similarPantryNames: [],
          reason: 'Der im Rezept verknüpfte Vorratsartikel ist nicht mehr vorhanden.',
          sourceMeals: demand.sourceMeals,
          onShoppingList: shoppingHint,
        });
        continue;
      }
      candidates = [linked];
    } else {
      const exact = pantryByNorm.get(demand.normalizedName) ?? [];
      if (exact.length > 0) {
        candidates = exact;
      } else {
        const similar: PantryItem[] = [];
        for (const p of pantryItems) {
          const normP = p.normalized_name || normalizePantryName(p.name);
          if (areSimilarPantryNames(demand.normalizedName, normP)) {
            similar.push(p);
          }
        }
        similarPantryNames = Array.from(new Set(similar.map(s => s.name)));
      }
    }

    // Nichts gefunden: entweder ähnlich (prüfen!) oder wirklich fehlend (rot!)
    if (candidates.length === 0) {
      if (similarPantryNames.length > 0) {
        const sample = similarPantryNames.slice(0, 2).join(', ');
        resultItems.push({
          key: demand.key,
          name: demand.name,
          normalizedName: demand.normalizedName,
          status: 'needs-check',
          linkMode: demand.linkMode,
          requiredQuantity: demand.quantity,
          requiredUnit: demand.unit,
          requiredDisplay,
          availableQuantity: null,
          availableUnit: '',
          availableDisplay: 'Unklar',
          shortfallQuantity: null,
          shortfallUnit: '',
          shortfallDisplay: '–',
          matchedPantryItemId: null,
          matchedPantryItemName: null,
          matchedLocationLabel: '',
          similarPantryNames,
          reason: `Kein exakter Treffer, aber ähnlicher Vorrat gefunden: ${sample}. Bitte manuell prüfen.`,
          sourceMeals: demand.sourceMeals,
          onShoppingList: shoppingHint,
        });
      } else {
        resultItems.push({
          key: demand.key,
          name: demand.name,
          normalizedName: demand.normalizedName,
          status: 'missing',
          linkMode: demand.linkMode,
          requiredQuantity: demand.quantity,
          requiredUnit: demand.unit,
          requiredDisplay,
          availableQuantity: 0,
          availableUnit: demand.unit,
          availableDisplay: formatPantryCheckQuantity(0, demand.unit),
          shortfallQuantity: demand.quantity,
          shortfallUnit: demand.unit,
          shortfallDisplay: requiredDisplay,
          matchedPantryItemId: null,
          matchedPantryItemName: null,
          matchedLocationLabel: '',
          similarPantryNames: [],
          reason: 'Nicht im Vorrat vorhanden.',
          sourceMeals: demand.sourceMeals,
          onShoppingList: shoppingHint,
        });
      }
      continue;
    }

    const summary = summarizePantryGroup(candidates, demand.unit, locations);

    if (!summary.compatible) {
      const sampleUnit = summary.primaryItem.unit || 'ohne Einheit';
      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status: 'needs-check',
        linkMode: demand.linkMode,
        requiredQuantity: demand.quantity,
        requiredUnit: demand.unit,
        requiredDisplay,
        availableQuantity: summary.primaryItem.quantity,
        availableUnit: summary.primaryItem.unit,
        availableDisplay: formatPantryCheckQuantity(
          summary.primaryItem.quantity,
          summary.primaryItem.unit,
        ),
        shortfallQuantity: null,
        shortfallUnit: '',
        shortfallDisplay: '–',
        matchedPantryItemId: summary.primaryItem.id,
        matchedPantryItemName: summary.primaryItem.name,
        matchedLocationLabel: summary.locationLabel,
        similarPantryNames: [],
        reason: `Einheiten weichen ab (Rezept: ${demand.unit || 'ohne'} vs. Vorrat: ${sampleUnit}).`,
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
      continue;
    }

    if (summary.hasMissingQuantity) {
      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status: 'needs-check',
        linkMode: demand.linkMode,
        requiredQuantity: demand.quantity,
        requiredUnit: demand.unit,
        requiredDisplay,
        availableQuantity: null,
        availableUnit: summary.primaryItem.unit,
        availableDisplay: 'Ohne Menge',
        shortfallQuantity: null,
        shortfallUnit: '',
        shortfallDisplay: '–',
        matchedPantryItemId: summary.primaryItem.id,
        matchedPantryItemName: summary.primaryItem.name,
        matchedLocationLabel: summary.locationLabel,
        similarPantryNames: [],
        reason: `Für „${summary.primaryItem.name}“ ist im Vorrat keine Menge gespeichert.`,
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
      continue;
    }

    // Aktuellen verbleibenden Bestand aus dem gemeinsamen Pool berechnen
    const reqSpec = resolveUnitSpec(demand.unit);
    if (summary.dimension === 'mass' || summary.dimension === 'volume') {
      const reqFactor = reqSpec?.factorToBase ?? 1;
      const neededBase = roundCalc(demand.quantity * reqFactor);

      let availableBase = 0;
      for (const id of summary.itemIds) {
        const slot = remainingPoolByItemId.get(id);
        if (slot && slot.dimension === summary.dimension) {
          availableBase = roundCalc(availableBase + slot.value);
        }
      }

      const usedBase = Math.min(availableBase, neededBase);
      const shortfallBase = roundCalc(neededBase - usedBase);

      // Aus dem Pool abbuchen, damit keine Doppelzählung passiert
      let toConsume = usedBase;
      for (const id of summary.itemIds) {
        if (toConsume <= 0) break;
        const slot = remainingPoolByItemId.get(id);
        if (!slot || slot.dimension !== summary.dimension || slot.value <= 0) continue;
        const take = Math.min(slot.value, toConsume);
        slot.value = roundCalc(slot.value - take);
        toConsume = roundCalc(toConsume - take);
      }

      const availFmt = formatBaseMeasurement(availableBase, summary.dimension, summary.preferredUnit);
      const shortFmt = formatBaseMeasurement(shortfallBase, summary.dimension, summary.preferredUnit);
      const status: PantryCheckItemStatus = shortfallBase > 0 ? 'missing' : 'available';

      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status,
        linkMode: demand.linkMode,
        requiredQuantity: demand.quantity,
        requiredUnit: demand.unit,
        requiredDisplay,
        availableQuantity: availFmt.quantity,
        availableUnit: availFmt.unit,
        availableDisplay: formatPantryCheckQuantity(availFmt.quantity, availFmt.unit),
        shortfallQuantity: shortfallBase > 0 ? shortFmt.quantity : 0,
        shortfallUnit: shortfallBase > 0 ? shortFmt.unit : '',
        shortfallDisplay:
          shortfallBase > 0 ? formatPantryCheckQuantity(shortFmt.quantity, shortFmt.unit) : '–',
        matchedPantryItemId: summary.primaryItem.id,
        matchedPantryItemName: summary.primaryItem.name,
        matchedLocationLabel: summary.locationLabel,
        similarPantryNames: [],
        reason:
          shortfallBase > 0
            ? `Nur ${formatPantryCheckQuantity(availFmt.quantity, availFmt.unit)} vorhanden.`
            : 'Ausreichend im Vorrat.',
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
    } else {
      let availableDiscrete = 0;
      for (const id of summary.itemIds) {
        const slot = remainingPoolByItemId.get(id);
        if (slot && slot.dimension === 'discrete') {
          availableDiscrete = roundCalc(availableDiscrete + slot.value);
        }
      }

      const used = Math.min(availableDiscrete, demand.quantity);
      const shortfall = roundCalc(demand.quantity - used);

      let toConsume = used;
      for (const id of summary.itemIds) {
        if (toConsume <= 0) break;
        const slot = remainingPoolByItemId.get(id);
        if (!slot || slot.dimension !== 'discrete' || slot.value <= 0) continue;
        const take = Math.min(slot.value, toConsume);
        slot.value = roundCalc(slot.value - take);
        toConsume = roundCalc(toConsume - take);
      }

      const displayUnit = demand.unit || summary.preferredUnit;
      const status: PantryCheckItemStatus = shortfall > 0 ? 'missing' : 'available';

      resultItems.push({
        key: demand.key,
        name: demand.name,
        normalizedName: demand.normalizedName,
        status,
        linkMode: demand.linkMode,
        requiredQuantity: demand.quantity,
        requiredUnit: displayUnit,
        requiredDisplay: formatPantryCheckQuantity(demand.quantity, displayUnit),
        availableQuantity: availableDiscrete,
        availableUnit: displayUnit,
        availableDisplay: formatPantryCheckQuantity(availableDiscrete, displayUnit),
        shortfallQuantity: shortfall > 0 ? shortfall : 0,
        shortfallUnit: shortfall > 0 ? displayUnit : '',
        shortfallDisplay:
          shortfall > 0 ? formatPantryCheckQuantity(shortfall, displayUnit) : '–',
        matchedPantryItemId: summary.primaryItem.id,
        matchedPantryItemName: summary.primaryItem.name,
        matchedLocationLabel: summary.locationLabel,
        similarPantryNames: [],
        reason:
          shortfall > 0
            ? `Nur ${formatPantryCheckQuantity(availableDiscrete, displayUnit)} vorhanden.`
            : 'Ausreichend im Vorrat.',
        sourceMeals: demand.sourceMeals,
        onShoppingList: shoppingHint,
      });
    }
  }

  const statusOrder: Record<PantryCheckItemStatus, number> = {
    missing: 0,
    'needs-check': 1,
    available: 2,
    'opted-out': 3,
  };

  resultItems.sort((a, b) => {
    const orderDiff = statusOrder[a.status] - statusOrder[b.status];
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name, 'de-DE');
  });

  const missingItems = resultItems.filter(i => i.status === 'missing');
  const needsCheckItems = resultItems.filter(i => i.status === 'needs-check');
  const availableItems = resultItems.filter(i => i.status === 'available');
  const optedOutItems = resultItems.filter(i => i.status === 'opted-out');

  const overallStatus: PantryCheckOverallStatus =
    missingItems.length > 0
      ? 'missing'
      : needsCheckItems.length > 0
        ? 'needs-check'
        : 'all-available';

  const { headline, summaryText } = buildStatusMessages(
    scope,
    overallStatus,
    missingItems.length,
    needsCheckItems.length,
  );

  const maxPreview = 4;
  return {
    scope,
    overallStatus,
    headline,
    summaryText,
    plannedMealCount: openMeals.length,
    items: resultItems,
    missingItems,
    needsCheckItems,
    availableItems,
    optedOutItems,
    missingCount: missingItems.length,
    needsCheckCount: needsCheckItems.length,
    availableCount: availableItems.length,
    optedOutCount: optedOutItems.length,
    previewMissingItems: missingItems.slice(0, maxPreview),
    remainingMissingPreviewCount: Math.max(0, missingItems.length - maxPreview),
    previewNeedsCheckItems: needsCheckItems.slice(0, 3),
  };
}

/**
 * Komfortfunktion für Wochenplan & Heute-Ansicht:
 * Nutzt die bestehende `extractWeeklyPlanMeals`-Logik, sodass aktive/deaktivierte
 * Mahlzeiten, Gerichtsfelder und Tages-Auslassungen exakt konsistent behandelt werden.
 */
export function evaluateWeeklyPlanPantry(options: {
  scope: PantryCheckScope;
  weekPlan: WeeklyPlan | null;
  recipes: ReadonlyArray<Recipe>;
  activeMealStructure?: readonly MealTypeWithSlots[];
  daySkips?: readonly MealDaySkipRecord[];
  pantryItems: ReadonlyArray<PantryItem>;
  locations?: ReadonlyArray<StorageLocation>;
  openShoppingItems?: ReadonlyArray<ShoppingItem>;
  targetDateIso?: string;
}): PantryCheckResult {
  const {
    scope,
    weekPlan,
    recipes,
    activeMealStructure,
    daySkips,
    pantryItems,
    locations,
    openShoppingItems,
    targetDateIso,
  } = options;

  if (!weekPlan) {
    return analyzePlannedMealsPantry({
      scope,
      meals: [],
      pantryItems,
      locations,
      openShoppingItems,
    });
  }

  const allMeals = extractWeeklyPlanMeals(weekPlan, [...recipes], {
    activeMealStructure,
    daySkips,
  });

  const scopedMeals =
    scope === 'today' && targetDateIso
      ? allMeals.filter(m => m.planDate === targetDateIso)
      : allMeals;

  return analyzePlannedMealsPantry({
    scope,
    meals: scopedMeals,
    pantryItems,
    locations,
    openShoppingItems,
  });
}

export interface PantryDayStatus {
  planDate: string;
  overallStatus: PantryCheckOverallStatus;
  missingCount: number;
  needsCheckCount: number;
  plannedMealCount: number;
}

/**
 * Berechnet für jeden Tag der ausgewählten Woche einen kompakten Vorratsstatus
 * (für die Statusindikatoren direkt an den Tagen in der Wochenplanung).
 */
export function evaluateWeeklyPlanDayStatuses(options: {
  weekPlan: WeeklyPlan | null;
  recipes: ReadonlyArray<Recipe>;
  activeMealStructure?: readonly MealTypeWithSlots[];
  daySkips?: readonly MealDaySkipRecord[];
  pantryItems: ReadonlyArray<PantryItem>;
  locations?: ReadonlyArray<StorageLocation>;
  openShoppingItems?: ReadonlyArray<ShoppingItem>;
}): Record<string, PantryDayStatus> {
  const result: Record<string, PantryDayStatus> = {};
  const { weekPlan, recipes, activeMealStructure, daySkips, pantryItems, locations, openShoppingItems } = options;
  if (!weekPlan) return result;

  const allMeals = extractWeeklyPlanMeals(weekPlan, [...recipes], {
    activeMealStructure,
    daySkips,
  });

  for (const day of weekPlan.days) {
    const dayMeals = allMeals.filter(m => m.planDate === day.plan_date);
    if (dayMeals.length === 0) {
      result[day.plan_date] = {
        planDate: day.plan_date,
        overallStatus: 'no-meals',
        missingCount: 0,
        needsCheckCount: 0,
        plannedMealCount: 0,
      };
      continue;
    }

    const analysis = analyzePlannedMealsPantry({
      scope: 'today',
      meals: dayMeals,
      pantryItems,
      locations,
      openShoppingItems,
    });
    result[day.plan_date] = {
      planDate: day.plan_date,
      overallStatus: analysis.overallStatus,
      missingCount: analysis.missingCount,
      needsCheckCount: analysis.needsCheckCount,
      plannedMealCount: analysis.plannedMealCount,
    };
  }

  return result;
}

export type PantryStockMutationMode = 'replace' | 'add';

/**
 * Berechnet den neuen Gesamtbestand für Aktion A („Bestand korrigieren“, ersetzt)
 * und Aktion B („Zugang eintragen“, addiert) unter Beachtung kompatibler Einheiten.
 */
export function computePantryStockMutation(options: {
  mode: PantryStockMutationMode;
  existingQuantity: number | null;
  existingUnit: string;
  inputQuantity: number;
  inputUnit: string;
}): { ok: true; quantity: number; unit: string } | { ok: false; error: string } {
  const { mode, existingQuantity, existingUnit, inputQuantity, inputUnit } = options;
  if (!Number.isFinite(inputQuantity) || inputQuantity < 0) {
    return { ok: false, error: 'Bitte eine gültige Menge (≥ 0) eingeben.' };
  }
  if (mode === 'add' && inputQuantity <= 0) {
    return { ok: false, error: 'Der Zugang muss größer als 0 sein.' };
  }

  const cleanInputUnit = inputUnit.trim() || existingUnit.trim();
  const roundedInput = roundCalc(inputQuantity);

  if (mode === 'replace') {
    const spec = resolveUnitSpec(cleanInputUnit);
    if (spec && (spec.dimension === 'mass' || spec.dimension === 'volume')) {
      const formatted = formatBaseMeasurement(
        roundedInput * spec.factorToBase,
        spec.dimension,
        spec.display,
      );
      return { ok: true, quantity: formatted.quantity, unit: formatted.unit };
    }
    return { ok: true, quantity: roundedInput, unit: spec?.display ?? cleanInputUnit };
  }

  // mode === 'add'
  if (existingQuantity === null || !Number.isFinite(existingQuantity)) {
    const spec = resolveUnitSpec(cleanInputUnit);
    return { ok: true, quantity: roundedInput, unit: spec?.display ?? cleanInputUnit };
  }

  const cleanExistingUnit = existingUnit.trim();
  if (!cleanExistingUnit || !cleanInputUnit) {
    return {
      ok: true,
      quantity: roundCalc(existingQuantity + roundedInput),
      unit: cleanExistingUnit || cleanInputUnit,
    };
  }

  if (!areUnitsCompatible(cleanExistingUnit, cleanInputUnit)) {
    return {
      ok: false,
      error: `Die Einheit „${cleanInputUnit}“ lässt sich nicht sicher mit „${cleanExistingUnit}“ addieren. Bitte dieselbe Einheit verwenden oder den Bestand direkt korrigieren.`,
    };
  }

  const combined = combineQuantities(existingQuantity, cleanExistingUnit, roundedInput, cleanInputUnit);
  if (!combined.compatible || combined.quantity === null) {
    return {
      ok: false,
      error: 'Die Einheiten konnten nicht sicher zusammengeführt werden.',
    };
  }
  return { ok: true, quantity: combined.quantity, unit: combined.unit };
}

export interface PantryShoppingProposalItem {
  key: string;
  name: string;
  normalizedName: string;
  category: string;
  isManual: boolean;
  selected: boolean;
  requiredDisplay: string;
  availableDisplay: string;
  onShoppingListDisplay: string;
  shortfallQuantity: number | null;
  shortfallUnit: string;
  shortfallDisplay: string;
  existingShoppingItemId: string | null;
  existingShoppingQuantity: number | null;
  existingShoppingUnit: string;
  additionalQuantity: number | null;
  additionalUnit: string;
  coveredByShoppingList: boolean;
  incompatibleListUnit: boolean;
  recipeId: string | null;
  recipeName: string;
  sourceMealsCount: number;
}

export interface PantryShoppingProposal {
  scope: PantryCheckScope;
  items: PantryShoppingProposalItem[];
  pendingCount: number;
  coveredCount: number;
  generatedAt: string;
}

function computeNetAdditionalAmount(options: {
  shortfallQuantity: number | null;
  shortfallUnit: string;
  existingOpen: ShoppingItem | undefined;
}): {
  additionalQuantity: number | null;
  additionalUnit: string;
  onShoppingListDisplay: string;
  coveredByShoppingList: boolean;
  incompatibleListUnit: boolean;
} {
  const { shortfallQuantity, shortfallUnit, existingOpen } = options;
  const cleanShortUnit = shortfallUnit.trim();

  if (!existingOpen) {
    return {
      additionalQuantity: shortfallQuantity,
      additionalUnit: cleanShortUnit,
      onShoppingListDisplay: '0',
      coveredByShoppingList: false,
      incompatibleListUnit: false,
    };
  }

  const onListDisplay =
    existingOpen.quantity !== null
      ? formatPantryCheckQuantity(existingOpen.quantity, existingOpen.unit)
      : existingOpen.unit || 'offen';

  if (existingOpen.quantity === null || !Number.isFinite(existingOpen.quantity)) {
    return {
      additionalQuantity: shortfallQuantity,
      additionalUnit: cleanShortUnit,
      onShoppingListDisplay: onListDisplay,
      coveredByShoppingList: false,
      incompatibleListUnit: true,
    };
  }

  if (shortfallQuantity === null || !Number.isFinite(shortfallQuantity)) {
    return {
      additionalQuantity: null,
      additionalUnit: cleanShortUnit,
      onShoppingListDisplay: onListDisplay,
      coveredByShoppingList: false,
      incompatibleListUnit: false,
    };
  }

  if (!areUnitsCompatible(cleanShortUnit, existingOpen.unit)) {
    return {
      additionalQuantity: shortfallQuantity,
      additionalUnit: cleanShortUnit,
      onShoppingListDisplay: onListDisplay,
      coveredByShoppingList: false,
      incompatibleListUnit: true,
    };
  }

  const shortSpec = resolveUnitSpec(cleanShortUnit);
  const listSpec = resolveUnitSpec(existingOpen.unit);

  if (
    shortSpec &&
    listSpec &&
    (shortSpec.dimension === 'mass' || shortSpec.dimension === 'volume') &&
    shortSpec.dimension === listSpec.dimension
  ) {
    const shortBase = roundCalc(shortfallQuantity * shortSpec.factorToBase);
    const listBase = roundCalc(existingOpen.quantity * listSpec.factorToBase);
    const diffBase = roundCalc(shortBase - listBase);
    if (diffBase <= 0) {
      return {
        additionalQuantity: 0,
        additionalUnit: shortSpec.display,
        onShoppingListDisplay: onListDisplay,
        coveredByShoppingList: true,
        incompatibleListUnit: false,
      };
    }
    const formatted = formatBaseMeasurement(diffBase, shortSpec.dimension, shortSpec.display);
    return {
      additionalQuantity: formatted.quantity,
      additionalUnit: formatted.unit,
      onShoppingListDisplay: onListDisplay,
      coveredByShoppingList: false,
      incompatibleListUnit: false,
    };
  }

  const diff = roundCalc(shortfallQuantity - existingOpen.quantity);
  if (diff <= 0) {
    return {
      additionalQuantity: 0,
      additionalUnit: cleanShortUnit || existingOpen.unit,
      onShoppingListDisplay: onListDisplay,
      coveredByShoppingList: true,
      incompatibleListUnit: false,
    };
  }
  return {
    additionalQuantity: diff,
    additionalUnit: shortSpec?.display ?? listSpec?.display ?? (cleanShortUnit || existingOpen.unit),
    onShoppingListDisplay: onListDisplay,
    coveredByShoppingList: false,
    incompatibleListUnit: false,
  };
}

/**
 * Erstellt die automatische, rein lesende Einkaufsvorschau aus dem Ergebnis
 * einer Heute- oder Wochen-Vorratsprüfung.
 * Formel: zusätzlich hinzuzufügen = max(0, Gesamtbedarf − Vorrat − offene Einkaufsliste).
 */
export function buildPantryShoppingProposal(options: {
  result: PantryCheckResult;
  openShoppingItems: ReadonlyArray<ShoppingItem>;
}): PantryShoppingProposal {
  const { result, openShoppingItems } = options;
  const openList = openShoppingItems.filter(si => si.status === 'open');
  const items: PantryShoppingProposalItem[] = [];

  for (const checkItem of result.missingItems) {
    const normName = normalizeShoppingItemName(checkItem.name);
    const matchingOpen = openList.filter(
      si => normalizeShoppingItemName(si.name) === normName,
    );

    // Primären offenen Einkaufsartikel wählen (bevorzugt kompatible Einheit)
    const primaryOpen =
      matchingOpen.find(si => areUnitsCompatible(checkItem.shortfallUnit || checkItem.requiredUnit, si.unit)) ??
      matchingOpen[0];

    // Falls mehrere offene Zeilen mit kompatibler Einheit existieren, deren Mengen für die Berechnung summieren
    let aggregatedOpen = primaryOpen;
    if (primaryOpen && matchingOpen.length > 1) {
      let sumQty = primaryOpen.quantity;
      let sumUnit = primaryOpen.unit;
      for (const extra of matchingOpen.slice(1)) {
        if (areUnitsCompatible(sumUnit, extra.unit) && sumQty !== null && extra.quantity !== null) {
          const merged = combineQuantities(sumQty, sumUnit, extra.quantity, extra.unit);
          if (merged.compatible) {
            sumQty = merged.quantity;
            sumUnit = merged.unit;
          }
        }
      }
      aggregatedOpen = { ...primaryOpen, quantity: sumQty, unit: sumUnit };
    }

    const shortfallQty =
      checkItem.shortfallQuantity !== null && checkItem.shortfallQuantity > 0
        ? checkItem.shortfallQuantity
        : checkItem.requiredQuantity;
    const shortfallUnit = checkItem.shortfallUnit || checkItem.requiredUnit;

    const net = computeNetAdditionalAmount({
      shortfallQuantity: shortfallQty,
      shortfallUnit,
      existingOpen: aggregatedOpen,
    });

    const recipeNames = Array.from(new Set(checkItem.sourceMeals.map(s => s.recipeName))).join(', ');
    const firstRecipeId = checkItem.sourceMeals[0]?.recipeId ?? null;

    items.push({
      key: checkItem.key,
      name: checkItem.name,
      normalizedName: normName,
      category: primaryOpen?.category || suggestShoppingCategory(checkItem.name),
      isManual: false,
      selected: !net.coveredByShoppingList,
      requiredDisplay: checkItem.requiredDisplay,
      availableDisplay: checkItem.availableDisplay,
      onShoppingListDisplay: net.onShoppingListDisplay,
      shortfallQuantity: shortfallQty,
      shortfallUnit,
      shortfallDisplay: checkItem.shortfallDisplay,
      existingShoppingItemId: primaryOpen?.id ?? null,
      existingShoppingQuantity: primaryOpen?.quantity ?? null,
      existingShoppingUnit: primaryOpen?.unit ?? '',
      additionalQuantity: net.additionalQuantity,
      additionalUnit: net.additionalUnit,
      coveredByShoppingList: net.coveredByShoppingList,
      incompatibleListUnit: net.incompatibleListUnit,
      recipeId: firstRecipeId,
      recipeName: recipeNames,
      sourceMealsCount: checkItem.sourceMeals.length,
    });
  }

  const pendingCount = items.filter(i => !i.coveredByShoppingList).length;
  const coveredCount = items.filter(i => i.coveredByShoppingList).length;

  return {
    scope: result.scope,
    items,
    pendingCount,
    coveredCount,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Konvertiert bestätigte Vorschlagszeilen in sichere `create`-/`merge`-Operationen
 * für `ShoppingRepository.applyApprovedAdditions`. Bereits bestätigte offene Artikel
 * werden niemals gelöscht oder stillschweigend überschrieben, sondern additiv zusammengeführt.
 */
export function proposalItemsToApprovedAdditions(
  items: ReadonlyArray<PantryShoppingProposalItem>,
  openShoppingItems: ReadonlyArray<ShoppingItem>,
): ApprovedShoppingAddition[] {
  const openById = new Map(
    openShoppingItems.filter(si => si.status === 'open').map(si => [si.id, si]),
  );
  const openList = Array.from(openById.values());
  const ops: ApprovedShoppingAddition[] = [];

  for (const item of items) {
    if (!item.selected) continue;
    const cleanName = item.name.trim();
    if (!cleanName) continue;

    const addQty =
      item.additionalQuantity !== null && Number.isFinite(item.additionalQuantity)
        ? roundCalc(item.additionalQuantity)
        : null;
    if (addQty !== null && addQty <= 0) continue;

    const addUnit = (item.additionalUnit ?? '').trim();
    const normName = normalizeShoppingItemName(cleanName);
    const existingOpen =
      (item.existingShoppingItemId ? openById.get(item.existingShoppingItemId) : undefined) ??
      openList.find(si => normalizeShoppingItemName(si.name) === normName);

    if (existingOpen) {
      const merged = combineQuantities(
        existingOpen.quantity,
        existingOpen.unit,
        addQty,
        addUnit,
      );
      const nextQuantity = merged.compatible ? merged.quantity : existingOpen.quantity;
      const nextUnit = merged.compatible ? merged.unit : existingOpen.unit;
      const note =
        !merged.compatible && addQty !== null
          ? `Zusätzlich benötigt: ${formatPantryCheckQuantity(addQty, addUnit)}`
          : '';

      ops.push({
        mode: 'merge',
        existingItemId: existingOpen.id,
        name: existingOpen.name,
        quantity: nextQuantity,
        unit: nextUnit,
        category: existingOpen.category || item.category || suggestShoppingCategory(cleanName),
        note,
        recipe_id: item.recipeId,
        recipe_name: item.recipeName,
      });
      continue;
    }

    ops.push({
      mode: 'create',
      name: cleanName,
      quantity: addQty,
      unit: addUnit,
      category: item.category || suggestShoppingCategory(cleanName),
      note:
        !item.isManual && item.availableDisplay && item.availableDisplay !== '–' && item.availableDisplay !== '0'
          ? `Fehlmenge (${item.availableDisplay} im Vorrat)`
          : '',
      recipe_id: item.recipeId,
      recipe_name: item.recipeName,
    });
  }

  return ops;
}

/**
 * Erstellt die sichere Einkaufslisten-Operation für eine einzelne fehlende Zutat (Aktion C).
 * Übernimmt ausschließlich die fehlende Netto-Menge (Bedarf − Vorrat − bereits auf Liste)
 * und führt bestehende offene Artikel ohne Duplikate zusammen.
 */
export function buildSingleIngredientShoppingAddition(options: {
  item: PantryCheckItem;
  openShoppingItems: ReadonlyArray<ShoppingItem>;
}): ApprovedShoppingAddition {
  const { item, openShoppingItems } = options;
  const shortfallQty =
    item.status === 'missing' && item.shortfallQuantity !== null && item.shortfallQuantity > 0
      ? item.shortfallQuantity
      : item.requiredQuantity;
  const shortfallUnit =
    item.status === 'missing' && item.shortfallUnit
      ? item.shortfallUnit
      : item.requiredUnit;

  const normName = normalizeShoppingItemName(item.name);
  const existingOpen = openShoppingItems.find(
    si => si.status === 'open' && normalizeShoppingItemName(si.name) === normName,
  );
  const net = computeNetAdditionalAmount({
    shortfallQuantity: shortfallQty,
    shortfallUnit,
    existingOpen,
  });

  const recipeNames = Array.from(new Set(item.sourceMeals.map(s => s.recipeName))).join(', ');
  const firstRecipeId = item.sourceMeals[0]?.recipeId ?? null;

  if (existingOpen) {
    const merged = combineQuantities(
      existingOpen.quantity,
      existingOpen.unit,
      net.additionalQuantity,
      net.additionalUnit,
    );
    const nextQuantity = merged.compatible ? merged.quantity : existingOpen.quantity;
    const nextUnit = merged.compatible ? merged.unit : existingOpen.unit;
    const note =
      !merged.compatible && net.additionalQuantity !== null
        ? `Zusätzlich benötigt: ${formatPantryCheckQuantity(net.additionalQuantity, net.additionalUnit)}`
        : '';

    return {
      mode: 'merge',
      existingItemId: existingOpen.id,
      name: existingOpen.name,
      quantity: nextQuantity,
      unit: nextUnit,
      category: existingOpen.category || suggestShoppingCategory(item.name),
      note,
      recipe_id: firstRecipeId,
      recipe_name: recipeNames,
    };
  }

  return {
    mode: 'create',
    name: item.name,
    quantity: net.additionalQuantity,
    unit: net.additionalUnit,
    category: suggestShoppingCategory(item.name),
    note:
      item.status === 'missing' && item.availableQuantity !== null && item.availableQuantity > 0
        ? `Fehlmenge (${item.availableDisplay} vorhanden)`
        : '',
    recipe_id: firstRecipeId,
    recipe_name: recipeNames,
  };
}

export interface AlternativeRecipeSuggestion {
  recipe: Recipe;
  availableCount: number;
  needsCheckCount: number;
  optedOutCount: number;
  likesCount: number;
  reason: string;
}

/**
 * Lokale, rein regelbasierte Vorschlagssuche für „Alternative Gerichte finden“ (ohne Cloud/KI).
 * Berücksichtigt Mahlzeittyp, Familienvorlieben, Ausschlüsse und tatsächlichen Vorratsbestand.
 */
export function suggestAlternativeRecipes(options: {
  targetMealDate: string;
  targetMealTypeId: string;
  targetMealSlotId: string;
  targetServings: number;
  excludeRecipeIds: ReadonlyArray<string>;
  plannedThisWeekRecipeIds: ReadonlyArray<string>;
  recipes: ReadonlyArray<Recipe>;
  pantryItems: ReadonlyArray<PantryItem>;
  preferences?: ReadonlyArray<MemberRecipePreference>;
  memberIds?: ReadonlyArray<string>;
  maxResults?: number;
}): AlternativeRecipeSuggestion[] {
  const {
    targetMealDate,
    targetMealTypeId,
    targetMealSlotId,
    targetServings,
    excludeRecipeIds,
    plannedThisWeekRecipeIds,
    recipes,
    pantryItems,
    preferences = [],
    memberIds = [],
    maxResults = 5,
  } = options;

  const excludedSet = new Set(excludeRecipeIds);
  const weekSet = new Set(plannedThisWeekRecipeIds);
  const memberSet = memberIds.length > 0 ? new Set(memberIds) : null;

  const candidates: AlternativeRecipeSuggestion[] = [];

  for (const recipe of recipes) {
    if (recipe.archived_at) continue;
    if (excludedSet.has(recipe.id)) continue;
    if (!recipe.ingredients || recipe.ingredients.length === 0) continue;

    // Mahlzeittyp prüfen, falls Rezept eingeschränkt ist
    const suitableIds = recipe.suitable_meal_type_ids ?? [];
    if (suitableIds.length > 0 && targetMealTypeId && !suitableIds.includes(targetMealTypeId)) {
      continue;
    }

    // Familienvorlieben prüfen: bei Ablehnung (dislike) nicht vorschlagen
    const relevantPrefs = preferences.filter(
      p => p.recipe_id === recipe.id && (!memberSet || memberSet.has(p.member_id)),
    );
    if (relevantPrefs.some(p => p.preference === 'dislikes')) {
      continue;
    }
    const likesCount = relevantPrefs.filter(p => p.preference === 'likes').length;

    const evalResult = analyzePlannedMealsPantry({
      scope: 'today',
      meals: [
        {
          plannedItemId: `alt-${recipe.id}`,
          planDate: targetMealDate,
          mealTypeId: targetMealTypeId,
          mealTypeName: '',
          mealSlotId: targetMealSlotId,
          slotName: '',
          slot: 'main',
          servings: targetServings > 0 ? targetServings : recipe.default_servings || 4,
          status: 'planned',
          recipe,
        },
      ],
      pantryItems,
    });

    if (evalResult.missingCount > 0 || evalResult.needsCheckCount > 0) continue;

    const alreadyPlannedInWeek = weekSet.has(recipe.id);
    if (alreadyPlannedInWeek) continue;

    const reasonParts: string[] = ['Alle Zutaten vorhanden'];
    if (likesCount > 0) {
      reasonParts.push(likesCount === 1 ? '1 Favorit' : `${likesCount} Favoriten`);
    }

    candidates.push({
      recipe,
      availableCount: evalResult.availableCount,
      needsCheckCount: evalResult.needsCheckCount,
      optedOutCount: evalResult.optedOutCount,
      likesCount,
      reason: reasonParts.join(' · '),
    });
  }

  candidates.sort((a, b) => {
    if (a.needsCheckCount !== b.needsCheckCount) {
      return a.needsCheckCount - b.needsCheckCount;
    }
    if (b.likesCount !== a.likesCount) {
      return b.likesCount - a.likesCount;
    }
    if (b.availableCount !== a.availableCount) {
      return b.availableCount - a.availableCount;
    }
    return a.recipe.name.localeCompare(b.recipe.name, 'de-DE');
  });

  return candidates.slice(0, maxResults);
}
