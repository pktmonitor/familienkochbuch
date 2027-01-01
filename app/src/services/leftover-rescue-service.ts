import type { MemberRecipePreference } from './family-repository';
import { formatPantryCheckQuantity } from './pantry-check-service';
import {
  buildLocationPath,
  getDaysUntilExpiry,
  getLocalTodayIso,
  normalizeExpiryType,
  normalizePantryName,
  type PantryExpiryType,
  type PantryItem,
  type StorageLocation,
} from './pantry-repository';
import type { Recipe, RecipeIngredient } from './recipe-repository';
import { scaleIngredientQuantity } from './recipe-scaling';
import { areUnitsCompatible, resolveUnitSpec } from './shopping-planner-service';

export const LEFTOVER_RESCUE_SETTINGS_KEY = 'familienkochbuch.reste-retter.settings.v1';
export const LEFTOVER_WARNING_PRESETS = [1, 3, 7, 14] as const;
export const DEFAULT_LEFTOVER_WARNING_DAYS = 7;

export interface LeftoverRescueSettings {
  warningDays: number;
}

export type ExpiringEntryStatus = 'soon' | 'mhd_reached_check' | 'use_by_expired';

export interface ExpiringPantryEntry {
  item: PantryItem;
  locationPath: string;
  expiryType: PantryExpiryType;
  bestBeforeDate: string;
  daysRemaining: number;
  status: ExpiringEntryStatus;
  statusLabel: string;
  quantityDisplay: string;
  daysLabel: string;
}

export interface MatchedExpiringBatch {
  pantryItemId: string;
  name: string;
  bestBeforeDate: string;
  expiryType: PantryExpiryType;
  daysRemaining: number;
  status: Exclude<ExpiringEntryStatus, 'use_by_expired'>;
  locationPath: string;
  availableQuantity: number | null;
  availableUnit: string;
  availableDisplay: string;
  plannedUseQuantity: number | null;
  plannedUseUnit: string;
  plannedUseDisplay: string;
  usedShare: number | null;
}

export interface RecipeRescueExpiringMatch {
  ingredientName: string;
  requiredQuantity: number | null;
  requiredUnit: string;
  requiredDisplay: string;
  matchConfidence: 'exact' | 'compatible' | 'needs_check';
  note: string;
  usedShare: number | null;
  matchedBatches: MatchedExpiringBatch[];
  remainingShortfallQuantity: number | null;
  remainingShortfallUnit: string;
  remainingShortfallDisplay: string;
}

export interface RecipeRescueIngredientStatus {
  ingredientName: string;
  requiredQuantity: number | null;
  requiredUnit: string;
  requiredDisplay: string;
  status: 'available' | 'partial' | 'missing' | 'needs_check' | 'opted_out';
  availableDisplay: string;
  missingQuantity: number | null;
  missingUnit: string;
  missingDisplay: string;
  note: string;
}

export interface RecipeRescueSuggestion {
  recipe: Recipe;
  servings: number;
  score: number;
  scoreReasons: string[];
  usedExpiringItems: RecipeRescueExpiringMatch[];
  usedExpiringItemCount: number;
  usedExpiringBatchCount: number;
  otherRequiredItems: RecipeRescueIngredientStatus[];
  missingItems: RecipeRescueIngredientStatus[];
  needsCheckItems: RecipeRescueIngredientStatus[];
  missingCount: number;
  familyLikesCount: number;
  familyDislikesCount: number;
  recentlyCookedDaysAgo: number | null;
  hasMhdReachedItem: boolean;
  averageUsedShare: number | null;
}

export interface LeftoverRescueResult {
  todayIso: string;
  warningDays: number;
  expiringItems: ExpiringPantryEntry[];
  unsafeExpiredUseByItems: ExpiringPantryEntry[];
  suggestions: RecipeRescueSuggestion[];
}

export interface ComputeLeftoverRescueInput {
  pantryItems: ReadonlyArray<PantryItem>;
  locations: ReadonlyArray<StorageLocation>;
  recipes: ReadonlyArray<Recipe>;
  preferences?: ReadonlyArray<MemberRecipePreference>;
  memberIds?: ReadonlyArray<string>;
  latestCookedAtByRecipe?: ReadonlyMap<string, string>;
  warningDays?: number;
  todayIso?: string;
  maxSuggestions?: number;
}

function roundCalc(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function clampLeftoverWarningDays(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_LEFTOVER_WARNING_DAYS;
  return Math.max(1, Math.min(90, Math.round(num)));
}

export function loadLeftoverRescueSettings(): LeftoverRescueSettings {
  try {
    if (typeof localStorage === 'undefined') {
      return { warningDays: DEFAULT_LEFTOVER_WARNING_DAYS };
    }
    const raw = localStorage.getItem(LEFTOVER_RESCUE_SETTINGS_KEY);
    if (!raw) {
      return { warningDays: DEFAULT_LEFTOVER_WARNING_DAYS };
    }
    const parsed = JSON.parse(raw) as Partial<LeftoverRescueSettings>;
    return {
      warningDays: clampLeftoverWarningDays(parsed.warningDays),
    };
  } catch {
    return { warningDays: DEFAULT_LEFTOVER_WARNING_DAYS };
  }
}

export function saveLeftoverRescueSettings(
  settings: LeftoverRescueSettings,
): LeftoverRescueSettings {
  const normalized: LeftoverRescueSettings = {
    warningDays: clampLeftoverWarningDays(settings.warningDays),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LEFTOVER_RESCUE_SETTINGS_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Speicher nicht verfügbar: Einstellung bleibt für die aktuelle Sitzung aktiv.
  }
  return normalized;
}

function formatDaysLabel(daysRemaining: number, expiryType: PantryExpiryType): string {
  if (daysRemaining === 0) {
    return expiryType === 'use_by' ? 'Heute verbrauchen' : 'MHD heute';
  }
  if (daysRemaining === 1) {
    return 'Noch 1 Tag';
  }
  if (daysRemaining > 1) {
    return `Noch ${daysRemaining} Tage`;
  }
  const pastDays = Math.abs(daysRemaining);
  if (expiryType === 'use_by') {
    return pastDays === 1 ? 'Seit 1 Tag überschritten' : `Seit ${pastDays} Tagen überschritten`;
  }
  return pastDays === 1 ? 'MHD seit 1 Tag erreicht' : `MHD seit ${pastDays} Tagen erreicht`;
}

function buildEntryStatusLabel(
  daysRemaining: number,
  expiryType: PantryExpiryType,
): { status: ExpiringEntryStatus; label: string } {
  if (expiryType === 'use_by' && daysRemaining < 0) {
    return {
      status: 'use_by_expired',
      label: 'Verbrauchsdatum überschritten · nicht verzehren',
    };
  }
  if (expiryType === 'mhd' && daysRemaining <= 0) {
    return {
      status: 'mhd_reached_check',
      label:
        daysRemaining === 0
          ? 'MHD erreicht · bitte Produkt prüfen'
          : 'MHD erreicht · bitte Produkt prüfen',
    };
  }
  if (expiryType === 'use_by') {
    return {
      status: 'soon',
      label: 'Bald verbrauchen',
    };
  }
  return {
    status: 'soon',
    label: 'MHD bald erreicht',
  };
}

function isSafeIngredientNameMatch(normIngredient: string, normPantry: string): boolean {
  if (!normIngredient || !normPantry) return false;
  if (normIngredient === normPantry) return true;

  // Konservative Plural-/Singular-Erkennung ohne unsichere Teilwort-Treffer (z. B. Eis vs. Reis).
  if (normIngredient.length >= 4 && normPantry.length >= 4) {
    const suffixes = ['e', 'en', 'n', 'er', 's'];
    for (const suffix of suffixes) {
      if (`${normIngredient}${suffix}` === normPantry || `${normPantry}${suffix}` === normIngredient) {
        return true;
      }
    }
  }
  return false;
}

function convertQuantityBetweenUnits(
  quantity: number,
  fromUnit: string,
  toUnit: string,
): number | null {
  const cleanFrom = (fromUnit ?? '').trim();
  const cleanTo = (toUnit ?? '').trim();
  if (!cleanFrom && !cleanTo) return roundCalc(quantity);
  if (!cleanFrom || !cleanTo) return null;
  if (!areUnitsCompatible(cleanFrom, cleanTo)) return null;

  const specFrom = resolveUnitSpec(cleanFrom);
  const specTo = resolveUnitSpec(cleanTo);
  if (!specFrom || !specTo || specTo.factorToBase <= 0) return null;

  const baseValue = quantity * specFrom.factorToBase;
  return roundCalc(baseValue / specTo.factorToBase);
}

function daysSinceIsoDate(isoDateOrTimestamp: string, todayIso: string): number | null {
  const datePart = isoDateOrTimestamp.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
  const daysUntil = getDaysUntilExpiry(datePart, todayIso);
  if (daysUntil === null) return null;
  return Math.max(0, -daysUntil);
}

function hasPositiveStock(item: PantryItem): boolean {
  if (item.quantity === null || item.quantity === undefined) return true;
  return Number.isFinite(item.quantity) && item.quantity > 0;
}

function sortBatchesFefo(a: PantryItem, b: PantryItem): number {
  const aDate = a.best_before_date ?? '9999-12-31';
  const bDate = b.best_before_date ?? '9999-12-31';
  if (aDate !== bDate) return aDate.localeCompare(bDate);
  const aUseBy = normalizeExpiryType(a.expiry_type) === 'use_by' ? 0 : 1;
  const bUseBy = normalizeExpiryType(b.expiry_type) === 'use_by' ? 0 : 1;
  if (aUseBy !== bUseBy) return aUseBy - bUseBy;
  return a.id.localeCompare(b.id);
}

function findCandidateBatchesForIngredient(
  ingredient: Partial<RecipeIngredient> & { name: string },
  pantryItems: ReadonlyArray<PantryItem>,
): PantryItem[] {
  if (ingredient.pantry_link_mode === 'none') {
    return [];
  }
  if (ingredient.pantry_link_mode === 'linked' && ingredient.pantry_item_id) {
    const linked = pantryItems.find(item => item.id === ingredient.pantry_item_id);
    if (!linked) return [];
    // Auch andere Chargen desselben Produkts einbeziehen, falls gleicher normalisierter Name
    // (linked Charge bleibt immer an erster Stelle bzw. FEFO sortiert).
    return [linked].sort(sortBatchesFefo);
  }

  const normIng = normalizePantryName(ingredient.name);
  if (!normIng) return [];

  const exactMatches = pantryItems.filter(
    item => (item.normalized_name || normalizePantryName(item.name)) === normIng,
  );
  if (exactMatches.length > 0) {
    return [...exactMatches].sort(sortBatchesFefo);
  }

  return pantryItems
    .filter(item =>
      isSafeIngredientNameMatch(
        normIng,
        item.normalized_name || normalizePantryName(item.name),
      ),
    )
    .sort(sortBatchesFefo);
}

export function isUseByExpired(
  item: Pick<PantryItem, 'best_before_date' | 'expiry_type'>,
  todayIso = getLocalTodayIso(),
): boolean {
  if (normalizeExpiryType(item.expiry_type) !== 'use_by') return false;
  const days = getDaysUntilExpiry(item.best_before_date, todayIso);
  return days !== null && days < 0;
}

export function formatGermanDateShort(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function computeLeftoverRescue(
  input: ComputeLeftoverRescueInput,
): LeftoverRescueResult {
  const todayIso = input.todayIso ?? getLocalTodayIso();
  const warningDays = clampLeftoverWarningDays(input.warningDays);
  const locationsList = [...input.locations];
  const maxSuggestions = input.maxSuggestions ?? 12;

  const expiringItems: ExpiringPantryEntry[] = [];
  const unsafeExpiredUseByItems: ExpiringPantryEntry[] = [];
  const expiringEntryById = new Map<string, ExpiringPantryEntry>();
  const safePantryItems: PantryItem[] = [];

  for (const item of input.pantryItems) {
    if (!hasPositiveStock(item)) continue;

    const expiryType = normalizeExpiryType(item.expiry_type);
    const daysRemaining = getDaysUntilExpiry(item.best_before_date, todayIso);

    if (expiryType === 'use_by' && daysRemaining !== null && daysRemaining < 0) {
      unsafeExpiredUseByItems.push({
        item,
        locationPath: buildLocationPath(item.storage_location_id, locationsList),
        expiryType,
        bestBeforeDate: item.best_before_date!,
        daysRemaining,
        status: 'use_by_expired',
        statusLabel: 'Verbrauchsdatum überschritten · nicht verzehren',
        quantityDisplay: formatPantryCheckQuantity(item.quantity, item.unit),
        daysLabel: formatDaysLabel(daysRemaining, expiryType),
      });
      // Sicherheitsregel: Überschrittenes Verbrauchsdatum darf NIE in Rezeptvorschläge einfließen.
      continue;
    }

    safePantryItems.push(item);

    if (daysRemaining !== null && item.best_before_date && daysRemaining <= warningDays) {
      const { status, label } = buildEntryStatusLabel(daysRemaining, expiryType);
      if (status !== 'use_by_expired') {
        const entry: ExpiringPantryEntry = {
          item,
          locationPath: buildLocationPath(item.storage_location_id, locationsList),
          expiryType,
          bestBeforeDate: item.best_before_date,
          daysRemaining,
          status,
          statusLabel: label,
          quantityDisplay: formatPantryCheckQuantity(item.quantity, item.unit),
          daysLabel: formatDaysLabel(daysRemaining, expiryType),
        };
        expiringItems.push(entry);
        expiringEntryById.set(item.id, entry);
      }
    }
  }

  expiringItems.sort((a, b) => {
    if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
    if (a.expiryType !== b.expiryType) return a.expiryType === 'use_by' ? -1 : 1;
    return a.item.name.localeCompare(b.item.name, 'de');
  });
  unsafeExpiredUseByItems.sort((a, b) => a.daysRemaining - b.daysRemaining);

  if (expiringItems.length === 0) {
    return {
      todayIso,
      warningDays,
      expiringItems,
      unsafeExpiredUseByItems,
      suggestions: [],
    };
  }

  const activeMemberIds =
    input.memberIds && input.memberIds.length > 0 ? new Set(input.memberIds) : null;
  const prefsByRecipe = new Map<string, { likes: number; dislikes: number }>();
  for (const pref of input.preferences ?? []) {
    if (activeMemberIds && !activeMemberIds.has(pref.member_id)) continue;
    const current = prefsByRecipe.get(pref.recipe_id) ?? { likes: 0, dislikes: 0 };
    if (pref.preference === 'likes') current.likes += 1;
    if (pref.preference === 'dislikes') current.dislikes += 1;
    prefsByRecipe.set(pref.recipe_id, current);
  }

  const suggestions: RecipeRescueSuggestion[] = [];

  for (const recipe of input.recipes) {
    if (recipe.archived_at) continue;
    if (!recipe.ingredients || recipe.ingredients.length === 0) continue;

    const servings = recipe.default_servings > 0 ? recipe.default_servings : 4;
    const usedExpiringItems: RecipeRescueExpiringMatch[] = [];
    const otherRequiredItems: RecipeRescueIngredientStatus[] = [];
    const missingItems: RecipeRescueIngredientStatus[] = [];
    const needsCheckItems: RecipeRescueIngredientStatus[] = [];
    const matchedExpiringBatchIds = new Set<string>();

    for (const ingredient of recipe.ingredients) {
      const reqQtyRaw = ingredient.quantity;
      const reqQty =
        reqQtyRaw !== null && reqQtyRaw !== undefined && Number.isFinite(reqQtyRaw)
          ? scaleIngredientQuantity(reqQtyRaw, servings, servings)
          : null;
      const reqUnit = (ingredient.unit ?? '').trim();
      const reqDisplay = formatPantryCheckQuantity(reqQty, reqUnit);

      if (ingredient.pantry_link_mode === 'none') {
        otherRequiredItems.push({
          ingredientName: ingredient.name,
          requiredQuantity: reqQty,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: 'opted_out',
          availableDisplay: '–',
          missingQuantity: null,
          missingUnit: '',
          missingDisplay: '–',
          note: 'Kein Vorratsabgleich für diese Zutat',
        });
        continue;
      }

      const candidates = findCandidateBatchesForIngredient(ingredient, safePantryItems);
      const expiringCandidates = candidates.filter(c => expiringEntryById.has(c.id));

      if (expiringCandidates.length > 0) {
        let remainingNeedInReqUnit: number | null = reqQty;
        let hasUnknownOrIncompatible = false;
        let exactMatchUsed = false;
        const matchedBatches: MatchedExpiringBatch[] = [];
        const notes: string[] = [];

        if (reqQty === null) {
          hasUnknownOrIncompatible = true;
          notes.push('Keine genaue Rezeptmenge angegeben – bitte Menge prüfen');
        }

        for (const batch of candidates) {
          const isExpiring = expiringEntryById.has(batch.id);
          const batchEntry = expiringEntryById.get(batch.id);

          if (reqQty === null) {
            if (isExpiring && batchEntry) {
              matchedExpiringBatchIds.add(batch.id);
              matchedBatches.push({
                pantryItemId: batch.id,
                name: batch.name,
                bestBeforeDate: batchEntry.bestBeforeDate,
                expiryType: batchEntry.expiryType,
                daysRemaining: batchEntry.daysRemaining,
                status: batchEntry.status === 'mhd_reached_check' ? 'mhd_reached_check' : 'soon',
                locationPath: batchEntry.locationPath,
                availableQuantity: batch.quantity,
                availableUnit: batch.unit,
                availableDisplay: batchEntry.quantityDisplay,
                plannedUseQuantity: null,
                plannedUseUnit: batch.unit,
                plannedUseDisplay: 'Menge prüfen',
                usedShare: null,
              });
            }
            continue;
          }

          if (batch.quantity === null || batch.quantity === undefined) {
            hasUnknownOrIncompatible = true;
            if (isExpiring && batchEntry) {
              matchedExpiringBatchIds.add(batch.id);
              notes.push(`Vorhandene Menge für „${batch.name}“ ist nicht eingetragen`);
              matchedBatches.push({
                pantryItemId: batch.id,
                name: batch.name,
                bestBeforeDate: batchEntry.bestBeforeDate,
                expiryType: batchEntry.expiryType,
                daysRemaining: batchEntry.daysRemaining,
                status: batchEntry.status === 'mhd_reached_check' ? 'mhd_reached_check' : 'soon',
                locationPath: batchEntry.locationPath,
                availableQuantity: null,
                availableUnit: batch.unit,
                availableDisplay: batchEntry.quantityDisplay,
                plannedUseQuantity: null,
                plannedUseUnit: reqUnit,
                plannedUseDisplay: 'Menge prüfen',
                usedShare: null,
              });
            }
            continue;
          }

          const batchQtyInReqUnit = convertQuantityBetweenUnits(batch.quantity, batch.unit, reqUnit);
          if (batchQtyInReqUnit === null) {
            hasUnknownOrIncompatible = true;
            if (isExpiring && batchEntry) {
              matchedExpiringBatchIds.add(batch.id);
              notes.push(
                `Einheit ${batch.unit || 'ohne Einheit'} lässt sich nicht sicher in ${reqUnit || 'ohne Einheit'} umrechnen`,
              );
              matchedBatches.push({
                pantryItemId: batch.id,
                name: batch.name,
                bestBeforeDate: batchEntry.bestBeforeDate,
                expiryType: batchEntry.expiryType,
                daysRemaining: batchEntry.daysRemaining,
                status: batchEntry.status === 'mhd_reached_check' ? 'mhd_reached_check' : 'soon',
                locationPath: batchEntry.locationPath,
                availableQuantity: batch.quantity,
                availableUnit: batch.unit,
                availableDisplay: batchEntry.quantityDisplay,
                plannedUseQuantity: null,
                plannedUseUnit: batch.unit,
                plannedUseDisplay: 'Einheit prüfen',
                usedShare: null,
              });
            }
            continue;
          }

          if (remainingNeedInReqUnit === null || remainingNeedInReqUnit <= 0) {
            break;
          }

          const takeInReqUnit = roundCalc(Math.min(remainingNeedInReqUnit, batchQtyInReqUnit));
          const usedShare =
            batchQtyInReqUnit > 0 ? Math.min(1, roundCalc(takeInReqUnit / batchQtyInReqUnit)) : null;
          remainingNeedInReqUnit = roundCalc(Math.max(0, remainingNeedInReqUnit - takeInReqUnit));

          const sameRawUnit =
            batch.unit.trim().toLowerCase() === reqUnit.trim().toLowerCase();
          if (sameRawUnit) exactMatchUsed = true;

          if (isExpiring && batchEntry && takeInReqUnit > 0) {
            matchedExpiringBatchIds.add(batch.id);
            matchedBatches.push({
              pantryItemId: batch.id,
              name: batch.name,
              bestBeforeDate: batchEntry.bestBeforeDate,
              expiryType: batchEntry.expiryType,
              daysRemaining: batchEntry.daysRemaining,
              status: batchEntry.status === 'mhd_reached_check' ? 'mhd_reached_check' : 'soon',
              locationPath: batchEntry.locationPath,
              availableQuantity: batch.quantity,
              availableUnit: batch.unit,
              availableDisplay: batchEntry.quantityDisplay,
              plannedUseQuantity: takeInReqUnit,
              plannedUseUnit: reqUnit,
              plannedUseDisplay: formatPantryCheckQuantity(takeInReqUnit, reqUnit),
              usedShare,
            });
          }
        }

        if (matchedBatches.length > 0) {
          const shareValues = matchedBatches
            .map(b => b.usedShare)
            .filter((v): v is number => v !== null);
          const avgShare =
            shareValues.length > 0
              ? roundCalc(shareValues.reduce((sum, v) => sum + v, 0) / shareValues.length)
              : null;

          const shortfall =
            !hasUnknownOrIncompatible &&
            remainingNeedInReqUnit !== null &&
            remainingNeedInReqUnit > 0
              ? remainingNeedInReqUnit
              : null;

          if (shortfall !== null) {
            notes.push(
              `Es fehlen noch ${formatPantryCheckQuantity(shortfall, reqUnit)}`,
            );
          }

          usedExpiringItems.push({
            ingredientName: ingredient.name,
            requiredQuantity: reqQty,
            requiredUnit: reqUnit,
            requiredDisplay: reqDisplay,
            matchConfidence: hasUnknownOrIncompatible
              ? 'needs_check'
              : exactMatchUsed
                ? 'exact'
                : 'compatible',
            note: notes.join(' · '),
            usedShare: avgShare,
            matchedBatches,
            remainingShortfallQuantity: shortfall,
            remainingShortfallUnit: shortfall !== null ? reqUnit : '',
            remainingShortfallDisplay:
              shortfall !== null ? formatPantryCheckQuantity(shortfall, reqUnit) : '–',
          });
          continue;
        }
      }

      // Nicht bald ablaufende Zutat bewerten (vollständig, teilweise, fehlend, oder prüfen)
      if (candidates.length === 0) {
        const entry: RecipeRescueIngredientStatus = {
          ingredientName: ingredient.name,
          requiredQuantity: reqQty,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: 'missing',
          availableDisplay: 'Nicht im Vorrat',
          missingQuantity: reqQty,
          missingUnit: reqUnit,
          missingDisplay: reqDisplay,
          note: '',
        };
        otherRequiredItems.push(entry);
        missingItems.push(entry);
        continue;
      }

      if (reqQty === null) {
        const entry: RecipeRescueIngredientStatus = {
          ingredientName: ingredient.name,
          requiredQuantity: null,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: 'needs_check',
          availableDisplay: formatPantryCheckQuantity(candidates[0].quantity, candidates[0].unit),
          missingQuantity: null,
          missingUnit: '',
          missingDisplay: 'Menge prüfen',
          note: 'Keine genaue Rezeptmenge angegeben',
        };
        otherRequiredItems.push(entry);
        needsCheckItems.push(entry);
        continue;
      }

      let totalAvailableInReqUnit = 0;
      let hasUnconvertible = false;
      let hasUnknownQty = false;

      for (const batch of candidates) {
        if (batch.quantity === null || batch.quantity === undefined) {
          hasUnknownQty = true;
          continue;
        }
        const converted = convertQuantityBetweenUnits(batch.quantity, batch.unit, reqUnit);
        if (converted === null) {
          hasUnconvertible = true;
          continue;
        }
        totalAvailableInReqUnit = roundCalc(totalAvailableInReqUnit + converted);
      }

      if (totalAvailableInReqUnit >= reqQty) {
        otherRequiredItems.push({
          ingredientName: ingredient.name,
          requiredQuantity: reqQty,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: 'available',
          availableDisplay: formatPantryCheckQuantity(totalAvailableInReqUnit, reqUnit),
          missingQuantity: 0,
          missingUnit: reqUnit,
          missingDisplay: '–',
          note: '',
        });
      } else if (hasUnknownQty || (hasUnconvertible && totalAvailableInReqUnit === 0)) {
        const entry: RecipeRescueIngredientStatus = {
          ingredientName: ingredient.name,
          requiredQuantity: reqQty,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: 'needs_check',
          availableDisplay: formatPantryCheckQuantity(candidates[0].quantity, candidates[0].unit),
          missingQuantity: null,
          missingUnit: '',
          missingDisplay: 'Bitte prüfen',
          note: hasUnknownQty
            ? 'Menge im Vorrat fehlt'
            : `Einheit ${candidates[0].unit || 'ohne Einheit'} nicht sicher in ${reqUnit || 'ohne Einheit'} umrechenbar`,
        };
        otherRequiredItems.push(entry);
        needsCheckItems.push(entry);
      } else {
        const shortfall = roundCalc(Math.max(0, reqQty - totalAvailableInReqUnit));
        const entry: RecipeRescueIngredientStatus = {
          ingredientName: ingredient.name,
          requiredQuantity: reqQty,
          requiredUnit: reqUnit,
          requiredDisplay: reqDisplay,
          status: totalAvailableInReqUnit > 0 ? 'partial' : 'missing',
          availableDisplay: formatPantryCheckQuantity(totalAvailableInReqUnit, reqUnit),
          missingQuantity: shortfall,
          missingUnit: reqUnit,
          missingDisplay: formatPantryCheckQuantity(shortfall, reqUnit),
          note: totalAvailableInReqUnit > 0 ? 'Teilweise vorhanden' : '',
        };
        otherRequiredItems.push(entry);
        missingItems.push(entry);
      }
    }

    if (usedExpiringItems.length === 0) {
      continue;
    }

    let score = 0;
    const scoreReasons: string[] = [];
    let hasMhdReachedItem = false;

    const reliableUsedCount = usedExpiringItems.filter(
      item => item.matchConfidence !== 'needs_check',
    ).length;
    const checkUsedCount = usedExpiringItems.length - reliableUsedCount;

    score += reliableUsedCount * 120;
    score += checkUsedCount * 55;

    if (usedExpiringItems.length === 1) {
      scoreReasons.push('Nutzt 1 bald fälliges Produkt');
    } else {
      scoreReasons.push(`Nutzt ${usedExpiringItems.length} bald fällige Produkte`);
    }

    const shareValues: number[] = [];
    let urgencyTotal = 0;
    for (const match of usedExpiringItems) {
      if (match.usedShare !== null) {
        shareValues.push(match.usedShare);
        score += Math.round(match.usedShare * 60);
      }
      for (const batch of match.matchedBatches) {
        if (batch.status === 'mhd_reached_check') {
          hasMhdReachedItem = true;
          urgencyTotal += 45;
        } else {
          const ratio = Math.max(0, Math.min(1, 1 - batch.daysRemaining / Math.max(1, warningDays + 1)));
          urgencyTotal += Math.round(10 + ratio * 32) + (batch.expiryType === 'use_by' ? 10 : 0);
        }
      }
    }
    score += urgencyTotal;

    const averageUsedShare =
      shareValues.length > 0
        ? roundCalc(shareValues.reduce((sum, v) => sum + v, 0) / shareValues.length)
        : null;
    if (averageUsedShare !== null && averageUsedShare >= 0.75) {
      scoreReasons.push('Verbraucht einen Großteil der vorhandenen Menge');
    }
    if (hasMhdReachedItem) {
      scoreReasons.push('Enthält Produkt mit erreichtem MHD (bitte prüfen)');
    }

    // Fehlende zusätzliche Zutaten einbeziehen
    const additionalMissingCount =
      missingItems.length +
      usedExpiringItems.filter(item => item.remainingShortfallQuantity !== null).length;

    score -= missingItems.length * 10;
    score -= needsCheckItems.length * 4;

    if (missingItems.length === 0 && needsCheckItems.length === 0) {
      score += 20;
      scoreReasons.push('Alle weiteren Zutaten sind vorhanden');
    } else if (missingItems.length === 1) {
      scoreReasons.push('Nur 1 weitere Zutat fehlt');
    }

    // Familienvorlieben
    const prefStats = prefsByRecipe.get(recipe.id) ?? { likes: 0, dislikes: 0 };
    if (prefStats.likes > 0) {
      score += Math.min(prefStats.likes * 18, 54);
      scoreReasons.push('Passt zu den Familienvorlieben');
    }
    if (prefStats.dislikes > 0) {
      score -= Math.min(prefStats.dislikes * 35, 105);
      scoreReasons.push('Ein Familienmitglied mag dieses Gericht weniger');
    }

    // Zuletzt gekocht
    const lastCookedIso = input.latestCookedAtByRecipe?.get(recipe.id) ?? null;
    const recentlyCookedDaysAgo = lastCookedIso
      ? daysSinceIsoDate(lastCookedIso, todayIso)
      : null;

    if (recentlyCookedDaysAgo !== null) {
      if (recentlyCookedDaysAgo <= 2) {
        score -= 45;
        scoreReasons.push(
          recentlyCookedDaysAgo === 0
            ? 'Erst heute gekocht'
            : `Vor ${recentlyCookedDaysAgo} Tag(en) erst gekocht`,
        );
      } else if (recentlyCookedDaysAgo <= 5) {
        score -= 28;
        scoreReasons.push(`Kürzlich gekocht (vor ${recentlyCookedDaysAgo} Tagen)`);
      } else if (recentlyCookedDaysAgo <= 10) {
        score -= 12;
      }
    }

    suggestions.push({
      recipe,
      servings,
      score,
      scoreReasons,
      usedExpiringItems,
      usedExpiringItemCount: usedExpiringItems.length,
      usedExpiringBatchCount: matchedExpiringBatchIds.size,
      otherRequiredItems,
      missingItems,
      needsCheckItems,
      missingCount: additionalMissingCount,
      familyLikesCount: prefStats.likes,
      familyDislikesCount: prefStats.dislikes,
      recentlyCookedDaysAgo,
      hasMhdReachedItem,
      averageUsedShare,
    });
  }

  suggestions.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.usedExpiringItemCount !== a.usedExpiringItemCount) {
      return b.usedExpiringItemCount - a.usedExpiringItemCount;
    }
    if (a.missingCount !== b.missingCount) return a.missingCount - b.missingCount;
    return a.recipe.name.localeCompare(b.recipe.name, 'de');
  });

  return {
    todayIso,
    warningDays,
    expiringItems,
    unsafeExpiredUseByItems,
    suggestions: suggestions.slice(0, maxSuggestions),
  };
}
