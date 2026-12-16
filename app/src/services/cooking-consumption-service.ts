import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import {
  buildLocationPath,
  normalizePantryName,
  type PantryItem,
  type StorageLocation,
} from './pantry-repository';
import type { IngredientDraft, Recipe, RecipeIngredient } from './recipe-repository';
import { formatIngredientQuantity, scaleIngredientQuantity } from './recipe-scaling';
import {
  areUnitsCompatible,
  resolveUnitSpec,
} from './shopping-planner-service';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';
import {
  DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
  PANTRY_COOKING_DEDUCTION_SETTINGS_KEY,
  type CookingConsumptionPlanPreview,
  type CookingDeductionSummary,
  type CookingDeductionSummaryItem,
  type CookingIngredientCandidate,
  type CookingIngredientDeductionPreview,
  type CookingIngredientMappingOverride,
  type CookingIngredientResolutionStatus,
  type CookingPantryConsumptionRecord,
  type CookingPantryConsumptionStatus,
  type IngredientPantryLinkMode,
  type PantryCookingDeductionSettings,
} from './cooking-consumption-types';

function roundCalc(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function parseAppliedMovementIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map(v => String(v)).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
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

/**
 * Prüft Einheitenkompatibilität für Kochabzüge:
 * - Masse (mg/g/kg) untereinander
 * - Volumen (ml/cl/dl/l) untereinander
 * - Niemals Masse (g) <-> Volumen (ml) pauschal gleichsetzen!
 * - Diskrete Stückzahl: leere Rezepteinheit (z. B. "2 Eier") ist kompatibel mit "Stück".
 */
export function areCookingUnitsCompatible(
  pantryUnit: string,
  ingredientUnit: string,
): boolean {
  if (areUnitsCompatible(pantryUnit, ingredientUnit)) {
    return true;
  }
  const cleanPantry = pantryUnit.trim();
  const cleanIng = ingredientUnit.trim();
  if (!cleanPantry && !cleanIng) return true;

  const specP = cleanPantry ? resolveUnitSpec(cleanPantry) : null;
  const specI = cleanIng ? resolveUnitSpec(cleanIng) : null;
  if (!specP && specI?.key === 'stück') return true;
  if (!specI && specP?.key === 'stück') return true;
  return false;
}

function formatSignedMeasurement(
  baseValue: number,
  dimension: 'mass' | 'volume',
  preferredDisplayUnit?: string,
): { quantity: number; unit: string } {
  const cleanVal = roundCalc(baseValue);
  const absVal = Math.abs(cleanVal);
  if (dimension === 'mass') {
    if (absVal >= 1000) {
      return { quantity: roundCalc(cleanVal / 1000), unit: 'kg' };
    }
    if (absVal > 0 && absVal < 1 && preferredDisplayUnit === 'mg') {
      return { quantity: roundCalc(cleanVal * 1000), unit: 'mg' };
    }
    return { quantity: cleanVal, unit: 'g' };
  }
  if (absVal >= 1000) {
    return { quantity: roundCalc(cleanVal / 1000), unit: 'l' };
  }
  return { quantity: cleanVal, unit: 'ml' };
}

export interface SignedStockDeltaComputation {
  compatible: boolean;
  nextQuantity: number | null;
  nextUnit: string;
  appliedDeltaInDeltaUnit: number;
  effectiveMovementUnit: string;
  shortfallInRequestedUnit: number;
  clampedToZero: boolean;
}

/**
 * Wendet eine Entnahme (negatives Delta) oder Gutschrift (positives Delta) auf einen Vorratsartikel an.
 */
export function applySignedPantryStockDelta(
  currentQty: number | null,
  currentUnit: string,
  signedDelta: number,
  deltaUnit: string,
  allowNegative: boolean,
): SignedStockDeltaComputation {
  if (!areCookingUnitsCompatible(currentUnit, deltaUnit)) {
    return {
      compatible: false,
      nextQuantity: currentQty,
      nextUnit: currentUnit.trim(),
      appliedDeltaInDeltaUnit: 0,
      effectiveMovementUnit: deltaUnit.trim(),
      shortfallInRequestedUnit: 0,
      clampedToZero: false,
    };
  }

  const cleanCurrUnit = currentUnit.trim();
  const cleanDeltaUnit = deltaUnit.trim();
  const effectiveMoveUnit = cleanDeltaUnit || cleanCurrUnit;

  if (currentQty === null || currentQty === undefined || !Number.isFinite(currentQty)) {
    return {
      compatible: true,
      nextQuantity: null,
      nextUnit: cleanCurrUnit || cleanDeltaUnit,
      appliedDeltaInDeltaUnit: 0,
      effectiveMovementUnit: effectiveMoveUnit,
      shortfallInRequestedUnit: signedDelta < 0 ? Math.abs(roundCalc(signedDelta)) : 0,
      clampedToZero: false,
    };
  }

  const specCurr = resolveUnitSpec(cleanCurrUnit || effectiveMoveUnit);
  const specDelta = resolveUnitSpec(effectiveMoveUnit || cleanCurrUnit);

  if (
    specCurr &&
    specDelta &&
    (specCurr.dimension === 'mass' || specCurr.dimension === 'volume') &&
    specCurr.dimension === specDelta.dimension
  ) {
    const currBase = roundCalc(currentQty * specCurr.factorToBase);
    const deltaBase = roundCalc(signedDelta * specDelta.factorToBase);

    if (deltaBase < 0 && !allowNegative) {
      const reqAbsBase = Math.abs(deltaBase);
      const availableBase = Math.max(0, currBase);
      const appliedAbsBase = Math.min(availableBase, reqAbsBase);
      const remainingBase = currBase > 0 ? roundCalc(currBase - appliedAbsBase) : currBase;
      const shortfallBase = roundCalc(reqAbsBase - appliedAbsBase);
      const clampedToZero = shortfallBase > 0;
      const formatted = formatSignedMeasurement(
        remainingBase,
        specCurr.dimension,
        specCurr.display,
      );
      const nextUnit =
        remainingBase === 0
          ? specCurr.display || cleanCurrUnit
          : formatted.unit;
      return {
        compatible: true,
        nextQuantity: formatted.quantity,
        nextUnit,
        appliedDeltaInDeltaUnit: -roundCalc(appliedAbsBase / specDelta.factorToBase),
        effectiveMovementUnit: specDelta.display || effectiveMoveUnit,
        shortfallInRequestedUnit: roundCalc(shortfallBase / specDelta.factorToBase),
        clampedToZero,
      };
    }

    const nextBase = roundCalc(currBase + deltaBase);
    const formatted = formatSignedMeasurement(
      nextBase,
      specCurr.dimension,
      specCurr.display,
    );
    const nextUnit =
      nextBase === 0 ? specCurr.display || cleanCurrUnit : formatted.unit;
    return {
      compatible: true,
      nextQuantity: formatted.quantity,
      nextUnit,
      appliedDeltaInDeltaUnit: roundCalc(signedDelta),
      effectiveMovementUnit: specDelta.display || effectiveMoveUnit,
      shortfallInRequestedUnit: 0,
      clampedToZero: false,
    };
  }

  // Diskrete oder identische Einheiten (z. B. Stück, Packung, Dose)
  const cleanCurr = roundCalc(currentQty);
  const cleanDelta = roundCalc(signedDelta);
  const displayUnit =
    specCurr?.display ?? specDelta?.display ?? (cleanCurrUnit || effectiveMoveUnit);

  if (cleanDelta < 0 && !allowNegative) {
    const reqAbs = Math.abs(cleanDelta);
    const available = Math.max(0, cleanCurr);
    const appliedAbs = Math.min(available, reqAbs);
    const remaining = cleanCurr > 0 ? roundCalc(cleanCurr - appliedAbs) : cleanCurr;
    const shortfall = roundCalc(reqAbs - appliedAbs);
    return {
      compatible: true,
      nextQuantity: remaining,
      nextUnit: displayUnit,
      appliedDeltaInDeltaUnit: -appliedAbs,
      effectiveMovementUnit: displayUnit,
      shortfallInRequestedUnit: shortfall,
      clampedToZero: shortfall > 0,
    };
  }

  return {
    compatible: true,
    nextQuantity: roundCalc(cleanCurr + cleanDelta),
    nextUnit: displayUnit,
    appliedDeltaInDeltaUnit: cleanDelta,
    effectiveMovementUnit: displayUnit,
    shortfallInRequestedUnit: 0,
    clampedToZero: false,
  };
}

function normalizeDeductionSettings(raw: unknown): PantryCookingDeductionSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const confirmedAt =
    typeof obj.confirmedAt === 'string' && obj.confirmedAt.trim()
      ? obj.confirmedAt.trim()
      : null;
  return {
    enabled: Boolean(obj.enabled) && Boolean(confirmedAt),
    confirmedAt,
    allowNegativeStock: Boolean(obj.allowNegativeStock),
    showCompactSummary:
      obj.showCompactSummary === undefined ? true : Boolean(obj.showCompactSummary),
  };
}

export function analyzeRecipeCookingConsumption(options: {
  recipe: Recipe;
  cookedServings: number;
  pantryItems: ReadonlyArray<PantryItem>;
  locations: ReadonlyArray<StorageLocation>;
  settings: PantryCookingDeductionSettings;
  overrides?: ReadonlyMap<string, CookingIngredientMappingOverride>;
}): CookingConsumptionPlanPreview {
  const {
    recipe,
    cookedServings,
    pantryItems,
    locations,
    settings,
    overrides,
  } = options;

  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 4;
  const safeCookedServings =
    Number.isFinite(cookedServings) && cookedServings > 0
      ? cookedServings
      : baseServings;

  const pantryById = new Map(pantryItems.map(item => [item.id, item]));
  const items: CookingIngredientDeductionPreview[] = [];

  for (const [idx, ingredient] of recipe.ingredients.entries()) {
    const ingName = ingredient.name.trim();
    if (!ingName) continue;
    const ingKey = ingredient.id || `pos:${idx}`;
    const ingUnit = (ingredient.unit ?? '').trim();
    const scaledRaw =
      ingredient.quantity !== null && Number.isFinite(ingredient.quantity)
        ? scaleIngredientQuantity(ingredient.quantity, baseServings, safeCookedServings)
        : null;
    const scaledQuantity = scaledRaw !== null ? roundCalc(scaledRaw) : null;

    const override =
      overrides?.get(ingKey) ??
      (ingredient.id ? overrides?.get(ingredient.id) : undefined);

    const savedMode: IngredientPantryLinkMode =
      ingredient.pantry_link_mode === 'linked' || ingredient.pantry_link_mode === 'none'
        ? ingredient.pantry_link_mode
        : 'auto';
    const effectiveMode: IngredientPantryLinkMode = override?.linkMode ?? savedMode;
    const explicitPantryId =
      override !== undefined ? override.pantryItemId : ingredient.pantry_item_id ?? null;

    const normIng = normalizePantryName(ingName);
    const exactMatches: PantryItem[] = [];
    const similarMatches: PantryItem[] = [];

    for (const pantry of pantryItems) {
      if (pantry.normalized_name === normIng) {
        exactMatches.push(pantry);
      } else if (areSimilarPantryNames(normIng, pantry.normalized_name)) {
        similarMatches.push(pantry);
      }
    }

    const buildCandidate = (
      pantry: PantryItem,
      matchType: CookingIngredientCandidate['matchType'],
    ): CookingIngredientCandidate => {
      const compatible = areCookingUnitsCompatible(pantry.unit, ingUnit);
      const locLabel = buildLocationPath(pantry.storage_location_id, [...locations]);
      let reason = '';
      if (matchType === 'explicit') {
        reason = compatible
          ? 'Fest mit diesem Vorratsartikel verknüpft'
          : `Verknüpft, aber Einheiten (${pantry.unit || 'ohne'} vs. ${ingUnit || 'ohne'}) weichen ab`;
      } else if (matchType === 'exact-name') {
        reason = compatible
          ? 'Exakter Produktname und kompatible Einheit'
          : `Gleicher Name, aber Einheiten (${pantry.unit || 'ohne'} vs. ${ingUnit || 'ohne'}) nicht kompatibel`;
      } else if (matchType === 'similar-name') {
        reason = 'Ähnlicher Name – bitte manuell prüfen';
      } else {
        reason = 'Anderer Vorratsartikel';
      }
      return {
        pantryItemId: pantry.id,
        name: pantry.name,
        quantity: pantry.quantity,
        unit: pantry.unit,
        locationLabel: locLabel,
        unitCompatible: compatible,
        matchType,
        reason,
      };
    };

    const candidateMap = new Map<string, CookingIngredientCandidate>();
    if (explicitPantryId && pantryById.has(explicitPantryId)) {
      candidateMap.set(
        explicitPantryId,
        buildCandidate(pantryById.get(explicitPantryId)!, 'explicit'),
      );
    }
    for (const p of exactMatches) {
      if (!candidateMap.has(p.id)) {
        candidateMap.set(p.id, buildCandidate(p, 'exact-name'));
      }
    }
    for (const p of similarMatches) {
      if (!candidateMap.has(p.id)) {
        candidateMap.set(p.id, buildCandidate(p, 'similar-name'));
      }
    }
    const candidates = Array.from(candidateMap.values());

    if (effectiveMode === 'none') {
      items.push({
        ingredientKey: ingKey,
        recipeIngredientId: ingredient.id ?? null,
        ingredientName: ingName,
        originalQuantity: ingredient.quantity,
        scaledQuantity,
        unit: ingUnit,
        linkMode: 'none',
        selectedPantryItemId: null,
        matchedPantryItemName: null,
        pantryCurrentQuantity: null,
        pantryCurrentUnit: '',
        projectedRemainingQuantity: null,
        projectedRemainingUnit: '',
        projectedDeductedQuantity: 0,
        projectedShortfallQuantity: 0,
        status: 'opted-out',
        warningMessage: null,
        candidates,
      });
      continue;
    }

    if (scaledQuantity === null || scaledQuantity <= 0) {
      items.push({
        ingredientKey: ingKey,
        recipeIngredientId: ingredient.id ?? null,
        ingredientName: ingName,
        originalQuantity: ingredient.quantity,
        scaledQuantity,
        unit: ingUnit,
        linkMode: effectiveMode,
        selectedPantryItemId: explicitPantryId,
        matchedPantryItemName: explicitPantryId
          ? pantryById.get(explicitPantryId)?.name ?? null
          : null,
        pantryCurrentQuantity: null,
        pantryCurrentUnit: '',
        projectedRemainingQuantity: null,
        projectedRemainingUnit: '',
        projectedDeductedQuantity: 0,
        projectedShortfallQuantity: 0,
        status: 'no-quantity',
        warningMessage: 'Keine Menge im Rezept hinterlegt – keine automatische Abbuchung.',
        candidates,
      });
      continue;
    }

    let resolvedPantry: PantryItem | null = null;
    let status: CookingIngredientDeductionPreview['status'] = 'needs-manual-mapping';
    let warningMessage: string | null = null;

    if (effectiveMode === 'linked') {
      if (!explicitPantryId || !pantryById.has(explicitPantryId)) {
        status = 'missing-pantry-item';
        warningMessage =
          'Der verknüpfte Vorratsartikel ist nicht mehr vorhanden. Bitte neu zuordnen oder überspringen.';
      } else {
        resolvedPantry = pantryById.get(explicitPantryId)!;
      }
    } else if (exactMatches.length === 1) {
      resolvedPantry = exactMatches[0];
    } else if (exactMatches.length > 1) {
      status = 'ambiguous';
      warningMessage =
        `Mehrere passende Vorratsartikel für „${ingName}“ gefunden. Bitte eindeutig zuordnen.`;
    } else if (similarMatches.length > 0) {
      status = 'needs-manual-mapping';
      warningMessage =
        `Kein exakter Treffer für „${ingName}“, aber ähnliche Vorräte gefunden. Bitte manuell bestätigen.`;
    } else {
      status = 'needs-manual-mapping';
      warningMessage =
        `„${ingName}“ ist nicht eindeutig im Vorrat zugeordnet. Bitte Vorratsartikel wählen oder überspringen.`;
    }

    if (!resolvedPantry) {
      items.push({
        ingredientKey: ingKey,
        recipeIngredientId: ingredient.id ?? null,
        ingredientName: ingName,
        originalQuantity: ingredient.quantity,
        scaledQuantity,
        unit: ingUnit,
        linkMode: effectiveMode,
        selectedPantryItemId: null,
        matchedPantryItemName: null,
        pantryCurrentQuantity: null,
        pantryCurrentUnit: '',
        projectedRemainingQuantity: null,
        projectedRemainingUnit: '',
        projectedDeductedQuantity: 0,
        projectedShortfallQuantity: 0,
        status,
        warningMessage,
        candidates,
      });
      continue;
    }

    if (!areCookingUnitsCompatible(resolvedPantry.unit, ingUnit)) {
      items.push({
        ingredientKey: ingKey,
        recipeIngredientId: ingredient.id ?? null,
        ingredientName: ingName,
        originalQuantity: ingredient.quantity,
        scaledQuantity,
        unit: ingUnit,
        linkMode: effectiveMode,
        selectedPantryItemId: resolvedPantry.id,
        matchedPantryItemName: resolvedPantry.name,
        pantryCurrentQuantity: resolvedPantry.quantity,
        pantryCurrentUnit: resolvedPantry.unit,
        projectedRemainingQuantity: resolvedPantry.quantity,
        projectedRemainingUnit: resolvedPantry.unit,
        projectedDeductedQuantity: 0,
        projectedShortfallQuantity: 0,
        status: 'incompatible-unit',
        warningMessage: `Einheiten „${ingUnit || 'ohne'}“ (Rezept) und „${resolvedPantry.unit || 'ohne'}“ (Vorrat) können nicht sicher umgerechnet werden.`,
        candidates,
      });
      continue;
    }

    if (resolvedPantry.quantity === null || resolvedPantry.quantity === undefined) {
      items.push({
        ingredientKey: ingKey,
        recipeIngredientId: ingredient.id ?? null,
        ingredientName: ingName,
        originalQuantity: ingredient.quantity,
        scaledQuantity,
        unit: ingUnit,
        linkMode: effectiveMode,
        selectedPantryItemId: resolvedPantry.id,
        matchedPantryItemName: resolvedPantry.name,
        pantryCurrentQuantity: null,
        pantryCurrentUnit: resolvedPantry.unit,
        projectedRemainingQuantity: null,
        projectedRemainingUnit: resolvedPantry.unit,
        projectedDeductedQuantity: 0,
        projectedShortfallQuantity: 0,
        status: 'pantry-no-quantity',
        warningMessage: `Für „${resolvedPantry.name}“ ist im Vorrat keine Menge gespeichert.`,
        candidates,
      });
      continue;
    }

    const deduction = applySignedPantryStockDelta(
      resolvedPantry.quantity,
      resolvedPantry.unit,
      -scaledQuantity,
      ingUnit || resolvedPantry.unit,
      settings.allowNegativeStock,
    );
    const projectedDeducted = Math.abs(deduction.appliedDeltaInDeltaUnit);
    const shortfall = deduction.shortfallInRequestedUnit;
    const effectiveUnit = deduction.effectiveMovementUnit || ingUnit || resolvedPantry.unit;

    const itemStatus: CookingIngredientResolutionStatus =
      shortfall > 0 ? 'insufficient-stock' : 'ready';
    const stockWarning =
      shortfall > 0
        ? `Im Vorrat sind nur ${formatIngredientQuantity(resolvedPantry.quantity)} ${resolvedPantry.unit} vorhanden (${formatIngredientQuantity(shortfall)} ${effectiveUnit} fehlen; Bestand fällt auf 0).`
        : null;

    items.push({
      ingredientKey: ingKey,
      recipeIngredientId: ingredient.id ?? null,
      ingredientName: ingName,
      originalQuantity: ingredient.quantity,
      scaledQuantity,
      unit: ingUnit,
      linkMode: effectiveMode,
      selectedPantryItemId: resolvedPantry.id,
      matchedPantryItemName: resolvedPantry.name,
      pantryCurrentQuantity: resolvedPantry.quantity,
      pantryCurrentUnit: resolvedPantry.unit,
      projectedRemainingQuantity: deduction.nextQuantity,
      projectedRemainingUnit: deduction.nextUnit,
      projectedDeductedQuantity: projectedDeducted,
      projectedShortfallQuantity: shortfall,
      status: itemStatus,
      warningMessage: stockWarning,
      candidates,
    });
  }

  const readyCount = items.filter(
    item => item.status === 'ready' || item.status === 'insufficient-stock',
  ).length;
  const attentionCount = items.filter(
    item =>
      item.status === 'needs-manual-mapping' ||
      item.status === 'ambiguous' ||
      item.status === 'missing-pantry-item' ||
      item.status === 'incompatible-unit',
  ).length;
  const shortfallCount = items.filter(item => item.status === 'insufficient-stock').length;

  return {
    recipeId: recipe.id,
    recipeName: recipe.name,
    recipeDefaultServings: baseServings,
    cookedServings: safeCookedServings,
    settings,
    items,
    readyCount,
    attentionCount,
    shortfallCount,
  };
}

export class CookingConsumptionService {
  private static instance: CookingConsumptionService;
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  public static getInstance(): CookingConsumptionService {
    if (!CookingConsumptionService.instance) {
      CookingConsumptionService.instance = new CookingConsumptionService();
    }
    return CookingConsumptionService.instance;
  }

  private async getDeviceId(db: ISQLiteDBConnection): Promise<string> {
    try {
      const res = await db.query(
        `SELECT device_id FROM sync_device_identity WHERE id = 'local'`,
      );
      const row = (res.values ?? [])[0] as { device_id?: string } | undefined;
      return row?.device_id?.trim() || 'local';
    } catch {
      return 'local';
    }
  }

  public async getSettings(
    dbArg?: ISQLiteDBConnection,
  ): Promise<PantryCookingDeductionSettings> {
    const db = dbArg ?? (await this.connection());
    const res = await db.query(
      `SELECT value_json FROM app_settings WHERE key = ? LIMIT 1`,
      [PANTRY_COOKING_DEDUCTION_SETTINGS_KEY],
    );
    const rawJson = (
      (res.values ?? [])[0] as { value_json?: string } | undefined
    )?.value_json;
    if (!rawJson) {
      return { ...DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS };
    }
    try {
      return normalizeDeductionSettings(JSON.parse(rawJson));
    } catch {
      return { ...DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS };
    }
  }

  public async saveSettings(
    next: PantryCookingDeductionSettings,
    dbArg?: ISQLiteDBConnection,
  ): Promise<PantryCookingDeductionSettings> {
    const db = dbArg ?? (await this.connection());
    const normalized = normalizeDeductionSettings(next);
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
      [PANTRY_COOKING_DEDUCTION_SETTINGS_KEY, JSON.stringify(normalized), now],
    );
    return normalized;
  }

  public async confirmAndEnable(
    overrides?: Partial<Omit<PantryCookingDeductionSettings, 'enabled' | 'confirmedAt'>>,
    dbArg?: ISQLiteDBConnection,
  ): Promise<PantryCookingDeductionSettings> {
    const db = dbArg ?? (await this.connection());
    const current = await this.getSettings(db);
    return this.saveSettings(
      {
        enabled: true,
        confirmedAt: current.confirmedAt ?? new Date().toISOString(),
        allowNegativeStock:
          overrides?.allowNegativeStock ?? current.allowNegativeStock,
        showCompactSummary:
          overrides?.showCompactSummary ?? current.showCompactSummary,
      },
      db,
    );
  }

  public async persistRecipeIngredientLinks(
    db: ISQLiteDBConnection,
    recipeId: string,
    mappings: ReadonlyArray<CookingIngredientMappingOverride>,
  ): Promise<boolean> {
    let updatedAny = false;
    for (const mapping of mappings) {
      if (!mapping.persistToRecipe) continue;
      if (mapping.linkMode === 'linked' && !mapping.pantryItemId) continue;

      const targetId = mapping.linkMode === 'linked' ? mapping.pantryItemId : null;
      if (mapping.recipeIngredientId) {
        const res = await db.run(
          `UPDATE recipe_ingredients
           SET pantry_item_id = ?, pantry_link_mode = ?
           WHERE id = ? AND recipe_id = ?`,
          [targetId, mapping.linkMode, mapping.recipeIngredientId, recipeId],
          false,
        );
        if ((res.changes?.changes ?? 0) > 0) {
          updatedAny = true;
          continue;
        }
      }

      const cleanName = mapping.ingredientName.trim();
      if (cleanName) {
        const res = await db.run(
          `UPDATE recipe_ingredients
           SET pantry_item_id = ?, pantry_link_mode = ?
           WHERE recipe_id = ? AND lower(trim(name)) = lower(trim(?))`,
          [targetId, mapping.linkMode, recipeId, cleanName],
          false,
        );
        if ((res.changes?.changes ?? 0) > 0) {
          updatedAny = true;
        }
      }
    }

    if (updatedAny) {
      await db.run(
        `UPDATE recipes SET updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), recipeId],
        false,
      );
      await this.syncTracking.recordRecipeSnapshot(db, recipeId);
    }
    return updatedAny;
  }

  public async saveRecipeIngredientLinks(
    recipeId: string,
    mappings: ReadonlyArray<CookingIngredientMappingOverride>,
  ): Promise<boolean> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const changed = await this.persistRecipeIngredientLinks(db, recipeId, mappings);
      await db.commitTransaction();
      return changed;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async applyConsumptionForCookingEventInTx(
    db: ISQLiteDBConnection,
    options: {
      cookingEventId: string;
      recipe: Recipe;
      plannedServings: number | null;
      cookedServings: number;
      occurredAt: string;
      mappings?: ReadonlyArray<CookingIngredientMappingOverride>;
      forceEnableConfirmed?: boolean;
    },
  ): Promise<CookingDeductionSummary> {
    const {
      cookingEventId,
      recipe,
      plannedServings,
      cookedServings,
      occurredAt,
      mappings = [],
    } = options;

    // Nur bei tatsächlich gekochtem Ereignis abbuchen, niemals bei auto_archived
    const eventCheck = await db.query(
      `SELECT id, completion_type FROM cooking_events WHERE id = ? LIMIT 1`,
      [cookingEventId],
    );
    const eventRow = (eventCheck.values ?? [])[0] as
      | { id: string; completion_type?: string }
      | undefined;
    if (!eventRow || eventRow.completion_type !== 'cooked') {
      return {
        cookingEventId,
        appliedCount: 0,
        shortfallCount: 0,
        skippedCount: 0,
        items: [],
        compactMessage: '',
      };
    }

    // Idempotenz: Für dasselbe Kochereignis niemals doppelt abbuchen
    const existingConsumptionsRes = await db.query(
      `SELECT id FROM cooking_pantry_consumptions WHERE cooking_event_id = ? LIMIT 1`,
      [cookingEventId],
    );
    if ((existingConsumptionsRes.values ?? []).length > 0) {
      return this.buildSummaryFromExistingEvent(db, cookingEventId);
    }

    if (mappings.some(m => m.persistToRecipe)) {
      await this.persistRecipeIngredientLinks(db, recipe.id, mappings);
    }

    const settings = await this.getSettings(db);
    const deviceId = await this.getDeviceId(db);
    const now = new Date().toISOString();

    const pantryRes = await db.query(
      `SELECT id, name, normalized_name, quantity, unit,
              storage_location_id, product_photo_id, best_before_date,
              brand, barcode, purchase_price, last_purchased_at,
              applied_movement_ids_json, created_at, updated_at
       FROM pantry_items`,
    );
    const pantryItems: PantryItem[] = ((pantryRes.values ?? []) as Record<string, unknown>[]).map(
      row => ({
        id: String(row.id),
        name: String(row.name ?? ''),
        normalized_name: String(row.normalized_name ?? ''),
        quantity:
          row.quantity === null || row.quantity === undefined
            ? null
            : Number(row.quantity),
        unit: String(row.unit ?? ''),
        storage_location_id: row.storage_location_id ? String(row.storage_location_id) : null,
        product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
        best_before_date: row.best_before_date ? String(row.best_before_date) : null,
        brand: String(row.brand ?? ''),
        barcode: String(row.barcode ?? ''),
        purchase_price:
          row.purchase_price === null || row.purchase_price === undefined
            ? null
            : Number(row.purchase_price),
        last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
        applied_movement_ids: parseAppliedMovementIds(row.applied_movement_ids_json),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }),
    );

    const locRes = await db.query(
      `SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at FROM storage_locations`,
    );
    const locations = (locRes.values ?? []) as StorageLocation[];

    const overrideMap = new Map<string, CookingIngredientMappingOverride>();
    for (const m of mappings) {
      if (m.recipeIngredientId) {
        overrideMap.set(m.recipeIngredientId, m);
      }
      overrideMap.set(normalizePantryName(m.ingredientName), m);
    }

    // Rezept-Zutaten ggf. frisch aus DB laden, falls recipe.ingredients unvollständig ist
    let ingredientsToAnalyze: IngredientDraft[] = recipe.ingredients;
    if (!Array.isArray(ingredientsToAnalyze) || ingredientsToAnalyze.length === 0) {
      const ingRes = await db.query(
        `SELECT id, name, quantity, unit, position, pantry_item_id, pantry_link_mode
         FROM recipe_ingredients WHERE recipe_id = ? ORDER BY position ASC`,
        [recipe.id],
      );
      ingredientsToAnalyze = (ingRes.values ?? []) as RecipeIngredient[];
    }

    // Override-Lookup auch über normalisierten Namen unterstützen
    const resolvedOverrides = new Map<string, CookingIngredientMappingOverride>();
    for (const [idx, ing] of ingredientsToAnalyze.entries()) {
      const key = ing.id || `pos:${idx}`;
      const match =
        (ing.id ? overrideMap.get(ing.id) : undefined) ??
        overrideMap.get(normalizePantryName(ing.name));
      if (match) {
        resolvedOverrides.set(key, match);
      }
    }

    const preview = analyzeRecipeCookingConsumption({
      recipe: { ...recipe, ingredients: ingredientsToAnalyze },
      cookedServings,
      pantryItems,
      locations,
      settings,
      overrides: resolvedOverrides,
    });

    const summaryItems: CookingDeductionSummaryItem[] = [];
    const pantryStateById = new Map(pantryItems.map(p => [p.id, { ...p }]));
    const touchedPantryIds = new Set<string>();
    const createdMovementIds: string[] = [];
    const createdConsumptionIds: string[] = [];

    for (const item of preview.items) {
      if (item.linkMode === 'none') {
        continue;
      }

      if (
        !item.selectedPantryItemId ||
        (item.status !== 'ready' && item.status !== 'insufficient-stock')
      ) {
        if (item.scaledQuantity !== null && item.scaledQuantity > 0) {
          const skipId = makeUuid();
          const reason = item.warningMessage ?? 'Nicht eindeutig zugeordnet';
          await db.run(
            `INSERT INTO cooking_pantry_consumptions (
              id, cooking_event_id, recipe_id, recipe_name, recipe_ingredient_id,
              ingredient_name, pantry_item_id, pantry_item_name,
              planned_servings, cooked_servings, requested_quantity, requested_unit,
              deducted_quantity, deducted_unit, shortfall_quantity,
              stock_movement_id, undo_movement_id, status, reason,
              device_id, reverted_at, reverted_by_device_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, NULL, NULL, 'skipped', ?, ?, NULL, '', ?, ?)`,
            [
              skipId,
              cookingEventId,
              recipe.id,
              recipe.name,
              item.recipeIngredientId,
              item.ingredientName,
              item.selectedPantryItemId,
              item.matchedPantryItemName ?? '',
              plannedServings,
              preview.cookedServings,
              item.scaledQuantity,
              item.unit,
              0,
              reason,
              deviceId,
              now,
              now,
            ],
            false,
          );
          createdConsumptionIds.push(skipId);
          summaryItems.push({
            ingredientName: item.ingredientName,
            pantryItemName: item.matchedPantryItemName ?? item.ingredientName,
            deductedQuantity: 0,
            deductedUnit: item.unit,
            shortfallQuantity: 0,
            remainingQuantity: item.pantryCurrentQuantity,
            remainingUnit: item.pantryCurrentUnit,
            status: 'skipped',
            reason,
          });
        }
        continue;
      }

      const livePantry = pantryStateById.get(item.selectedPantryItemId);
      if (!livePantry || item.scaledQuantity === null) {
        continue;
      }

      const computed = applySignedPantryStockDelta(
        livePantry.quantity,
        livePantry.unit,
        -item.scaledQuantity,
        item.unit || livePantry.unit,
        settings.allowNegativeStock,
      );

      if (!computed.compatible) {
        continue;
      }

      const deductedQty = Math.abs(computed.appliedDeltaInDeltaUnit);
      const movementUnit = computed.effectiveMovementUnit || item.unit || livePantry.unit;
      const consumptionId = makeUuid();

      if (deductedQty === 0) {
        const shortfall = computed.shortfallInRequestedUnit || item.scaledQuantity;
        const reason = `Vorrat „${livePantry.name}“ war bereits leer (Fehlmenge ${formatIngredientQuantity(shortfall)} ${movementUnit}).`;
        await db.run(
          `INSERT INTO cooking_pantry_consumptions (
            id, cooking_event_id, recipe_id, recipe_name, recipe_ingredient_id,
            ingredient_name, pantry_item_id, pantry_item_name,
            planned_servings, cooked_servings, requested_quantity, requested_unit,
            deducted_quantity, deducted_unit, shortfall_quantity,
            stock_movement_id, undo_movement_id, status, reason,
            device_id, reverted_at, reverted_by_device_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, NULL, 'skipped', ?, ?, NULL, '', ?, ?)`,
          [
            consumptionId,
            cookingEventId,
            recipe.id,
            recipe.name,
            item.recipeIngredientId,
            item.ingredientName,
            livePantry.id,
            livePantry.name,
            plannedServings,
            preview.cookedServings,
            item.scaledQuantity,
            item.unit,
            movementUnit,
            shortfall,
            reason,
            deviceId,
            now,
            now,
          ],
          false,
        );
        createdConsumptionIds.push(consumptionId);
        summaryItems.push({
          ingredientName: item.ingredientName,
          pantryItemName: livePantry.name,
          deductedQuantity: 0,
          deductedUnit: movementUnit,
          shortfallQuantity: shortfall,
          remainingQuantity: livePantry.quantity,
          remainingUnit: livePantry.unit,
          status: 'skipped',
          reason,
        });
        continue;
      }

      const movementId = makeUuid();
      const nextAppliedIds = Array.from(
        new Set([...livePantry.applied_movement_ids, movementId]),
      );

      await db.run(
        `UPDATE pantry_items
         SET quantity = ?,
             unit = ?,
             applied_movement_ids_json = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          computed.nextQuantity,
          computed.nextUnit,
          JSON.stringify(nextAppliedIds),
          now,
          livePantry.id,
        ],
        false,
      );

      livePantry.quantity = computed.nextQuantity;
      livePantry.unit = computed.nextUnit;
      livePantry.applied_movement_ids = nextAppliedIds;
      touchedPantryIds.add(livePantry.id);

      const note = `Gekocht: ${recipe.name} (${preview.cookedServings} Port.)`;
      await db.run(
        `INSERT INTO pantry_stock_movements (
          id, pantry_item_id, purchase_id, cooking_consumption_id, movement_type,
          delta_quantity, applied_delta, unit, occurred_at, device_id, note,
          created_at, updated_at
        ) VALUES (?, ?, NULL, ?, 'cooking', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          movementId,
          livePantry.id,
          consumptionId,
          -roundCalc(item.scaledQuantity),
          -deductedQty,
          movementUnit,
          occurredAt,
          deviceId,
          note,
          now,
          now,
        ],
        false,
      );
      createdMovementIds.push(movementId);

      const shortfall = computed.shortfallInRequestedUnit;
      const reason =
        shortfall > 0
          ? `Bestand reichte nur für ${formatIngredientQuantity(deductedQty)} ${movementUnit} (${formatIngredientQuantity(shortfall)} ${movementUnit} fehlten).`
          : '';

      await db.run(
        `INSERT INTO cooking_pantry_consumptions (
          id, cooking_event_id, recipe_id, recipe_name, recipe_ingredient_id,
          ingredient_name, pantry_item_id, pantry_item_name,
          planned_servings, cooked_servings, requested_quantity, requested_unit,
          deducted_quantity, deducted_unit, shortfall_quantity,
          stock_movement_id, undo_movement_id, status, reason,
          device_id, reverted_at, reverted_by_device_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'applied', ?, ?, NULL, '', ?, ?)`,
        [
          consumptionId,
          cookingEventId,
          recipe.id,
          recipe.name,
          item.recipeIngredientId,
          item.ingredientName,
          livePantry.id,
          livePantry.name,
          plannedServings,
          preview.cookedServings,
          item.scaledQuantity,
          item.unit,
          deductedQty,
          movementUnit,
          shortfall,
          movementId,
          reason,
          deviceId,
          now,
          now,
        ],
        false,
      );
      createdConsumptionIds.push(consumptionId);

      summaryItems.push({
        ingredientName: item.ingredientName,
        pantryItemName: livePantry.name,
        deductedQuantity: deductedQty,
        deductedUnit: movementUnit,
        shortfallQuantity: shortfall,
        remainingQuantity: computed.nextQuantity,
        remainingUnit: computed.nextUnit,
        status: 'applied',
        reason,
      });
    }

    for (const pantryId of touchedPantryIds) {
      await this.syncTracking.recordPantryItemSnapshot(db, pantryId);
    }
    for (const moveId of createdMovementIds) {
      await this.syncTracking.recordPantryStockMovementSnapshot(db, moveId);
    }
    for (const consId of createdConsumptionIds) {
      await this.syncTracking.recordCookingPantryConsumptionSnapshot(db, consId);
    }

    return this.formatSummary(cookingEventId, summaryItems);
  }

  public async applyConsumptionForCookingEvent(options: {
    cookingEventId: string;
    recipe: Recipe;
    plannedServings: number | null;
    cookedServings: number;
    occurredAt: string;
    mappings?: ReadonlyArray<CookingIngredientMappingOverride>;
  }): Promise<CookingDeductionSummary> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const result = await this.applyConsumptionForCookingEventInTx(db, options);
      await db.commitTransaction();
      return result;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  private async buildSummaryFromExistingEvent(
    db: ISQLiteDBConnection,
    cookingEventId: string,
  ): Promise<CookingDeductionSummary> {
    const res = await db.query(
      `SELECT c.ingredient_name, c.pantry_item_name, c.deducted_quantity,
              c.deducted_unit, c.shortfall_quantity, c.status, c.reason,
              p.quantity AS remaining_quantity, p.unit AS remaining_unit
       FROM cooking_pantry_consumptions c
       LEFT JOIN pantry_items p ON p.id = c.pantry_item_id
       WHERE c.cooking_event_id = ?
       ORDER BY c.created_at ASC`,
      [cookingEventId],
    );
    const items: CookingDeductionSummaryItem[] = (
      (res.values ?? []) as Array<Record<string, unknown>>
    ).map(row => ({
      ingredientName: String(row.ingredient_name ?? ''),
      pantryItemName: String(row.pantry_item_name ?? row.ingredient_name ?? ''),
      deductedQuantity: Number(row.deducted_quantity ?? 0),
      deductedUnit: String(row.deducted_unit ?? ''),
      shortfallQuantity: Number(row.shortfall_quantity ?? 0),
      remainingQuantity:
        row.remaining_quantity === null || row.remaining_quantity === undefined
          ? null
          : Number(row.remaining_quantity),
      remainingUnit: String(row.remaining_unit ?? ''),
      status: (row.status as CookingPantryConsumptionStatus) || 'applied',
      reason: String(row.reason ?? ''),
    }));
    return this.formatSummary(cookingEventId, items);
  }

  private formatSummary(
    cookingEventId: string,
    items: CookingDeductionSummaryItem[],
  ): CookingDeductionSummary {
    const applied = items.filter(i => i.status === 'applied');
    const shortfalls = items.filter(i => i.shortfallQuantity > 0);
    const skipped = items.filter(i => i.status === 'skipped');

    const parts: string[] = [];
    if (applied.length > 0) {
      const previewList = applied
        .slice(0, 3)
        .map(
          i =>
            `${formatIngredientQuantity(i.deductedQuantity)} ${i.deductedUnit} ${i.pantryItemName}`.trim(),
        )
        .join(', ');
      const suffix = applied.length > 3 ? ` (+${applied.length - 3} weitere)` : '';
      parts.push(`Vom Vorrat abgezogen: ${previewList}${suffix}`);
    }
    if (shortfalls.length > 0) {
      parts.push(`${shortfalls.length} Zutat(en) hatten weniger Bestand als benötigt`);
    }
    if (skipped.length > 0 && applied.length === 0 && shortfalls.length === 0) {
      parts.push(`${skipped.length} Zutat(en) ohne Vorratsabbuchung übersprungen`);
    }

    return {
      cookingEventId,
      appliedCount: applied.length,
      shortfallCount: shortfalls.length,
      skippedCount: skipped.length,
      items,
      compactMessage: parts.join(' · '),
    };
  }

  /**
   * Macht alle Vorratsabbuchungen eines Kochereignisses innerhalb einer laufenden Transaktion rückgängig.
   */
  public async revertConsumptionsForCookingEventInTx(
    db: ISQLiteDBConnection,
    cookingEventId: string,
  ): Promise<{ revertedCount: number; restoredItemNames: string[] }> {
    const res = await db.query(
      `SELECT id, recipe_name, pantry_item_id, pantry_item_name,
              deducted_quantity, deducted_unit, stock_movement_id, status
       FROM cooking_pantry_consumptions
       WHERE cooking_event_id = ? AND status = 'applied'`,
      [cookingEventId],
    );
    const rows = (res.values ?? []) as Array<{
      id: string;
      recipe_name: string;
      pantry_item_id: string | null;
      pantry_item_name: string;
      deducted_quantity: number;
      deducted_unit: string;
      stock_movement_id: string | null;
      status: string;
    }>;

    if (rows.length === 0) {
      return { revertedCount: 0, restoredItemNames: [] };
    }

    const now = new Date().toISOString();
    const deviceId = await this.getDeviceId(db);
    let revertedCount = 0;
    const restoredItemNames: string[] = [];
    const touchedPantryIds = new Set<string>();
    const createdMoveIds: string[] = [];
    const updatedConsIds: string[] = [];

    for (const row of rows) {
      const deductedQty = Number(row.deducted_quantity ?? 0);
      const deductedUnit = String(row.deducted_unit ?? '');
      let undoMovementId: string | null = null;

      if (row.pantry_item_id && deductedQty > 0) {
        const existingUndoRes = await db.query(
          `SELECT id FROM pantry_stock_movements
           WHERE cooking_consumption_id = ? AND movement_type = 'cooking_undo'
           LIMIT 1`,
          [row.id],
        );
        const existingUndoId = (
          (existingUndoRes.values ?? [])[0] as { id?: string } | undefined
        )?.id;

        if (!existingUndoId) {
          const pantryRes = await db.query(
            `SELECT id, name, quantity, unit, applied_movement_ids_json
             FROM pantry_items WHERE id = ? LIMIT 1`,
            [row.pantry_item_id],
          );
          const pantryRow = (pantryRes.values ?? [])[0] as
            | {
                id: string;
                name: string;
                quantity: number | null;
                unit: string;
                applied_movement_ids_json: string;
              }
            | undefined;

          if (pantryRow) {
            const restoreDelta = applySignedPantryStockDelta(
              pantryRow.quantity === null || pantryRow.quantity === undefined
                ? null
                : Number(pantryRow.quantity),
              String(pantryRow.unit ?? ''),
              deductedQty,
              deductedUnit,
              true,
            );
            undoMovementId = makeUuid();
            const appliedIds = parseAppliedMovementIds(
              pantryRow.applied_movement_ids_json,
            );
            const nextAppliedIds = Array.from(new Set([...appliedIds, undoMovementId]));

            if (restoreDelta.compatible && pantryRow.quantity !== null) {
              await db.run(
                `UPDATE pantry_items
                 SET quantity = ?, unit = ?, applied_movement_ids_json = ?, updated_at = ?
                 WHERE id = ?`,
                [
                  restoreDelta.nextQuantity,
                  restoreDelta.nextUnit,
                  JSON.stringify(nextAppliedIds),
                  now,
                  pantryRow.id,
                ],
                false,
              );
              touchedPantryIds.add(pantryRow.id);
              restoredItemNames.push(pantryRow.name || row.pantry_item_name);
            }

            await db.run(
              `INSERT INTO pantry_stock_movements (
                id, pantry_item_id, purchase_id, cooking_consumption_id, movement_type,
                delta_quantity, applied_delta, unit, occurred_at, device_id, note,
                created_at, updated_at
              ) VALUES (?, ?, NULL, ?, 'cooking_undo', ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                undoMovementId,
                pantryRow.id,
                row.id,
                deductedQty,
                deductedQty,
                deductedUnit,
                now,
                deviceId,
                `Kochereignis rückgängig: ${row.recipe_name}`,
                now,
                now,
              ],
              false,
            );
            createdMoveIds.push(undoMovementId);
          }
        } else {
          undoMovementId = existingUndoId;
        }
      }

      await db.run(
        `UPDATE cooking_pantry_consumptions
         SET status = 'reverted',
             undo_movement_id = COALESCE(undo_movement_id, ?),
             reverted_at = ?,
             reverted_by_device_id = ?,
             updated_at = ?
         WHERE id = ?`,
        [undoMovementId, now, deviceId, now, row.id],
        false,
      );
      updatedConsIds.push(row.id);
      revertedCount += 1;
    }

    for (const pantryId of touchedPantryIds) {
      await this.syncTracking.recordPantryItemSnapshot(db, pantryId);
    }
    for (const moveId of createdMoveIds) {
      await this.syncTracking.recordPantryStockMovementSnapshot(db, moveId);
    }
    for (const consId of updatedConsIds) {
      await this.syncTracking.recordCookingPantryConsumptionSnapshot(db, consId);
    }

    return {
      revertedCount,
      restoredItemNames: Array.from(new Set(restoredItemNames)),
    };
  }

  public async getConsumptionsByEventIds(
    eventIds: ReadonlyArray<string>,
  ): Promise<Record<string, CookingPantryConsumptionRecord[]>> {
    const cleanIds = Array.from(new Set(eventIds.map(id => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return {};

    const db = await this.connection();
    const placeholders = cleanIds.map(() => '?').join(', ');
    const res = await db.query(
      `SELECT * FROM cooking_pantry_consumptions
       WHERE cooking_event_id IN (${placeholders})
       ORDER BY created_at ASC`,
      cleanIds,
    );

    const grouped: Record<string, CookingPantryConsumptionRecord[]> = {};
    for (const row of (res.values ?? []) as Array<Record<string, unknown>>) {
      const record: CookingPantryConsumptionRecord = {
        id: String(row.id),
        cooking_event_id: String(row.cooking_event_id),
        recipe_id: String(row.recipe_id),
        recipe_name: String(row.recipe_name ?? ''),
        recipe_ingredient_id: row.recipe_ingredient_id ? String(row.recipe_ingredient_id) : null,
        ingredient_name: String(row.ingredient_name ?? ''),
        pantry_item_id: row.pantry_item_id ? String(row.pantry_item_id) : null,
        pantry_item_name: String(row.pantry_item_name ?? ''),
        planned_servings:
          row.planned_servings === null || row.planned_servings === undefined
            ? null
            : Number(row.planned_servings),
        cooked_servings: Number(row.cooked_servings ?? 1),
        requested_quantity:
          row.requested_quantity === null || row.requested_quantity === undefined
            ? null
            : Number(row.requested_quantity),
        requested_unit: String(row.requested_unit ?? ''),
        deducted_quantity: Number(row.deducted_quantity ?? 0),
        deducted_unit: String(row.deducted_unit ?? ''),
        shortfall_quantity: Number(row.shortfall_quantity ?? 0),
        stock_movement_id: row.stock_movement_id ? String(row.stock_movement_id) : null,
        undo_movement_id: row.undo_movement_id ? String(row.undo_movement_id) : null,
        status: (row.status as CookingPantryConsumptionStatus) || 'applied',
        reason: String(row.reason ?? ''),
        device_id: String(row.device_id ?? ''),
        reverted_at: row.reverted_at ? String(row.reverted_at) : null,
        reverted_by_device_id: String(row.reverted_by_device_id ?? ''),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      };
      if (!grouped[record.cooking_event_id]) {
        grouped[record.cooking_event_id] = [];
      }
      grouped[record.cooking_event_id].push(record);
    }

    return grouped;
  }

  public async getSummaryForEvent(
    cookingEventId: string,
  ): Promise<CookingDeductionSummary> {
    const db = await this.connection();
    return this.buildSummaryFromExistingEvent(db, cookingEventId);
  }
}
