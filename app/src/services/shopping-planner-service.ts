import { formatIngredientQuantity, scaleIngredientQuantity } from './recipe-scaling';
import type { MealDaySkipRecord, MealTypeWithSlots } from './meal-config-types';
import type { Recipe } from './recipe-repository';
import type { PantryItem } from './pantry-repository';
import type { WeeklyPlan } from './weekly-plan-repository';
import {
  DEFAULT_SHOPPING_CATEGORIES,
  SHOPPING_EXPORT_FORMAT,
  SHOPPING_EXPORT_VERSION,
  type ShoppingItem,
  type ShoppingListExportItem,
  type ShoppingListExportPayload,
} from './shopping-types';
import {
  normalizeShoppingItemName,
  sanitizeShoppingCategoryOrder,
  type ApprovedShoppingAddition,
} from './shopping-repository';

type UnitDimension = 'mass' | 'volume' | 'discrete';

interface CanonicalUnitSpec {
  key: string;
  display: string;
  dimension: UnitDimension;
  factorToBase: number;
}

const UNIT_SPECS: Array<{
  aliases: string[];
  key: string;
  display: string;
  dimension: UnitDimension;
  factorToBase: number;
}> = [
  { aliases: ['mg', 'milligramm'], key: 'mg', display: 'mg', dimension: 'mass', factorToBase: 0.001 },
  { aliases: ['g', 'gr', 'gramm'], key: 'g', display: 'g', dimension: 'mass', factorToBase: 1 },
  { aliases: ['kg', 'kilogramm'], key: 'kg', display: 'kg', dimension: 'mass', factorToBase: 1000 },
  { aliases: ['ml', 'milliliter'], key: 'ml', display: 'ml', dimension: 'volume', factorToBase: 1 },
  { aliases: ['cl', 'zentiliter'], key: 'cl', display: 'cl', dimension: 'volume', factorToBase: 10 },
  { aliases: ['dl', 'deziliter'], key: 'dl', display: 'dl', dimension: 'volume', factorToBase: 100 },
  { aliases: ['l', 'ltr', 'liter'], key: 'l', display: 'l', dimension: 'volume', factorToBase: 1000 },
  { aliases: ['stück', 'stueck', 'stk', 'stk.'], key: 'stück', display: 'Stück', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['packung', 'packungen', 'pckg', 'pkg'], key: 'packung', display: 'Packung', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['päckchen', 'paeckchen', 'pck'], key: 'päckchen', display: 'Päckchen', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['tüte', 'tüten', 'tuete', 'tueten'], key: 'tüte', display: 'Tüte', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['becher'], key: 'becher', display: 'Becher', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['dose', 'dosen'], key: 'dose', display: 'Dose', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['glas', 'gläser', 'glaeser'], key: 'glas', display: 'Glas', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['flasche', 'flaschen'], key: 'flasche', display: 'Flasche', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['bund', 'bünde', 'buende'], key: 'bund', display: 'Bund', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['zweig', 'zweige'], key: 'zweig', display: 'Zweig', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['blatt', 'blätter', 'blaetter'], key: 'blatt', display: 'Blatt', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['scheibe', 'scheiben'], key: 'scheibe', display: 'Scheibe', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['zehe', 'zehen'], key: 'zehe', display: 'Zehe', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['knolle', 'knollen'], key: 'knolle', display: 'Knolle', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['stange', 'stangen'], key: 'stange', display: 'Stange', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['kopf', 'köpfe', 'koepfe'], key: 'kopf', display: 'Kopf', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['kugel', 'kugeln'], key: 'kugel', display: 'Kugel', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['würfel', 'wuerfel'], key: 'würfel', display: 'Würfel', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['el', 'esslöffel', 'essloeffel'], key: 'el', display: 'EL', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['tl', 'teelöffel', 'teeloeffel'], key: 'tl', display: 'TL', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['tasse', 'tassen'], key: 'tasse', display: 'Tasse', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['handvoll'], key: 'handvoll', display: 'Handvoll', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['prise', 'prisen'], key: 'prise', display: 'Prise', dimension: 'discrete', factorToBase: 1 },
  { aliases: ['msp', 'msp.', 'messerspitze', 'messerspitzen'], key: 'msp', display: 'Msp.', dimension: 'discrete', factorToBase: 1 },
];

const UNIT_ALIAS_MAP = new Map<string, CanonicalUnitSpec>();
for (const spec of UNIT_SPECS) {
  for (const alias of spec.aliases) {
    UNIT_ALIAS_MAP.set(alias, {
      key: spec.key,
      display: spec.display,
      dimension: spec.dimension,
      factorToBase: spec.factorToBase,
    });
  }
}

function roundCalc(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function resolveUnitSpec(rawUnit: string): CanonicalUnitSpec | null {
  const cleaned = rawUnit.trim().toLowerCase();
  if (!cleaned) return null;
  const direct = UNIT_ALIAS_MAP.get(cleaned);
  if (direct) return direct;
  return {
    key: `raw:${cleaned}`,
    display: rawUnit.trim(),
    dimension: 'discrete',
    factorToBase: 1,
  };
}

export function getCompatibilityKey(rawUnit: string): string {
  const spec = resolveUnitSpec(rawUnit);
  if (!spec) return 'empty';
  if (spec.dimension === 'mass') return 'dim:mass';
  if (spec.dimension === 'volume') return 'dim:volume';
  return `unit:${spec.key}`;
}

export function areUnitsCompatible(unitA: string, unitB: string): boolean {
  const specA = resolveUnitSpec(unitA);
  const specB = resolveUnitSpec(unitB);
  if (!specA && !specB) return true;
  if (!specA || !specB) return false;
  if (specA.dimension === 'mass' && specB.dimension === 'mass') return true;
  if (specA.dimension === 'volume' && specB.dimension === 'volume') return true;
  return specA.key === specB.key;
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

export function combineQuantities(
  qtyA: number | null,
  unitA: string,
  qtyB: number | null,
  unitB: string,
): { compatible: boolean; quantity: number | null; unit: string } {
  if (!areUnitsCompatible(unitA, unitB)) {
    return { compatible: false, quantity: qtyA, unit: unitA.trim() };
  }
  const cleanUnitA = unitA.trim();
  const cleanUnitB = unitB.trim();
  if (qtyA === null && qtyB === null) {
    return { compatible: true, quantity: null, unit: cleanUnitA || cleanUnitB };
  }
  if (qtyA === null || qtyB === null) {
    return {
      compatible: true,
      quantity: qtyA ?? qtyB,
      unit: cleanUnitA || cleanUnitB,
    };
  }

  const specA = resolveUnitSpec(cleanUnitA);
  const specB = resolveUnitSpec(cleanUnitB);
  if (
    specA &&
    specB &&
    (specA.dimension === 'mass' || specA.dimension === 'volume') &&
    specA.dimension === specB.dimension
  ) {
    const baseSum = qtyA * specA.factorToBase + qtyB * specB.factorToBase;
    const formatted = formatBaseMeasurement(baseSum, specA.dimension, specA.display);
    return { compatible: true, ...formatted };
  }

  return {
    compatible: true,
    quantity: roundCalc(qtyA + qtyB),
    unit: specA?.display ?? specB?.display ?? (cleanUnitA || cleanUnitB),
  };
}

export function subtractQuantities(
  currentQty: number | null,
  currentUnit: string,
  removeQty: number,
  removeUnit: string,
): {
  compatible: boolean;
  remainingQuantity: number | null;
  remainingUnit: string;
  appliedRemovedQuantity: number;
  clampedToZero: boolean;
} {
  if (!areUnitsCompatible(currentUnit, removeUnit)) {
    return {
      compatible: false,
      remainingQuantity: currentQty,
      remainingUnit: currentUnit.trim(),
      appliedRemovedQuantity: 0,
      clampedToZero: false,
    };
  }
  const cleanCurrentUnit = currentUnit.trim();
  const cleanRemoveUnit = removeUnit.trim();
  const specCurr = resolveUnitSpec(cleanCurrentUnit);
  const specRem = resolveUnitSpec(cleanRemoveUnit);

  if (currentQty === null || currentQty === undefined) {
    return {
      compatible: true,
      remainingQuantity: null,
      remainingUnit: cleanCurrentUnit || cleanRemoveUnit,
      appliedRemovedQuantity: 0,
      clampedToZero: false,
    };
  }

  const safeCurr = Math.max(0, roundCalc(currentQty));
  const safeRem = Math.max(0, roundCalc(removeQty));

  if (
    specCurr &&
    specRem &&
    (specCurr.dimension === 'mass' || specCurr.dimension === 'volume') &&
    specCurr.dimension === specRem.dimension
  ) {
    const currBase = roundCalc(safeCurr * specCurr.factorToBase);
    const remBase = roundCalc(safeRem * specRem.factorToBase);
    const clampedToZero = currBase < remBase;
    const appliedBase = Math.min(currBase, remBase);
    const remainingBase = Math.max(0, roundCalc(currBase - remBase));
    const formatted = formatBaseMeasurement(
      remainingBase,
      specCurr.dimension,
      specCurr.display,
    );
    const appliedInRemUnit = roundCalc(appliedBase / specRem.factorToBase);
    return {
      compatible: true,
      remainingQuantity: formatted.quantity,
      remainingUnit: remainingBase === 0 ? (specCurr.display || cleanCurrentUnit) : formatted.unit,
      appliedRemovedQuantity: appliedInRemUnit,
      clampedToZero,
    };
  }

  const clampedToZero = safeCurr < safeRem;
  const applied = Math.min(safeCurr, safeRem);
  const remaining = Math.max(0, roundCalc(safeCurr - safeRem));
  return {
    compatible: true,
    remainingQuantity: remaining,
    remainingUnit: specCurr?.display ?? specRem?.display ?? (cleanCurrentUnit || cleanRemoveUnit),
    appliedRemovedQuantity: applied,
    clampedToZero,
  };
}

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  {
    category: 'Obst und Gemüse',
    keywords: [
      'tomate', 'gurke', 'paprika', 'zwiebel', 'knoblauch', 'kartoffel',
      'karotte', 'moehre', 'möhre', 'salat', 'spinat', 'brokkoli', 'blumenkohl',
      'zucchini', 'aubergine', 'lauch', 'porree', 'sellerie', 'champignon',
      'pilz', 'apfel', 'birne', 'banane', 'zitrone', 'limette', 'orange',
      'beere', 'erdbeere', 'himbeere', 'blaubeere', 'traube', 'avocado',
      'kuerbis', 'kürbis', 'petersilie', 'basilikum', 'schnittlauch', 'rucola',
      'ingwer', 'chili', 'bohne', 'erbse', 'mais', 'radieschen', 'kohlrabi',
    ],
  },
  {
    category: 'Milchprodukte',
    keywords: [
      'milch', 'butter', 'sahne', 'schmand', 'creme fraiche', 'crème fraîche',
      'joghurt', 'quark', 'kaese', 'käse', 'mozzarella', 'parmesan', 'gouda',
      'feta', 'ricotta', 'mascarpone', 'frischkaese', 'frischkäse', 'buttermilch',
      'kefir', 'eier', 'ei',
    ],
  },
  {
    category: 'Backwaren',
    keywords: [
      'brot', 'broetchen', 'brötchen', 'toast', 'baguette', 'semmel', 'brezel',
      'croissant', 'hefezopf', 'kuchen', 'tortilla', 'wrap', 'pita',
    ],
  },
  {
    category: 'Fleisch und Fisch',
    keywords: [
      'fleisch', 'hackfleisch', 'rind', 'schwein', 'haehnchen', 'hähnchen',
      'pute', 'schnitzel', 'speck', 'schinken', 'wurst', 'salami', 'bratwurst',
      'lachs', 'fisch', 'thunfisch', 'forelle', 'garnele', 'garnelen', 'kabeljau',
    ],
  },
  {
    category: 'Getränke',
    keywords: [
      'wasser', 'mineralwasser', 'saft', 'apfelsaft', 'orangensaft', 'limo',
      'limonade', 'cola', 'tee', 'kaffee', 'espresso', 'kakao', 'bier', 'wein',
      'hafermilch', 'mandelmilch', 'sojadrink',
    ],
  },
  {
    category: 'Tiefkühlprodukte',
    keywords: [
      'tiefkuehl', 'tiefkühl', 'tk', 'eis', 'pommes', 'blattspinat tk',
      'tiefgefroren', 'fischstaebchen', 'fischstäbchen',
    ],
  },
  {
    category: 'Konserven und Trockenprodukte',
    keywords: [
      'mehl', 'zucker', 'salz', 'pfeffer', 'nudel', 'nudeln', 'pasta', 'spaghetti',
      'penne', 'lasagne', 'reis', 'haferflocken', 'muesli', 'müsli', 'linse', 'linsen',
      'kichererbse', 'passierte tomaten', 'tomatenmark', 'pesto', 'oel', 'öl',
      'olivenoel', 'olivenöl', 'essig', 'senf', 'ketchup', 'bruehe', 'brühe',
      'backpulver', 'vanillezucker', 'hefe', 'paniermehl', 'semmelbroesel',
      'kokosmilch', 'konserve', 'dose', 'honig', 'marmelade', 'nuss', 'nüsse',
      'mandel', 'mandeln', 'schokolade', 'gewuerz', 'gewürz', 'paprikapulver',
      'oregano', 'zimt', 'curry',
    ],
  },
  {
    category: 'Haushaltsartikel',
    keywords: [
      'spuelmittel', 'spülmittel', 'waschmittel', 'toilettenpapier', 'klopapier',
      'kuechenrolle', 'küchenrolle', 'serviette', 'muellbeutel', 'müllbeutel',
      'backpapier', 'alufolie', 'frischhaltefolie', 'seife', 'zahnpasta', 'shampoo',
      'schwamm', 'reiniger', 'geschirrspueltaps', 'spuelmaschinentabs',
    ],
  },
];

export function suggestShoppingCategory(name: string): string {
  const norm = normalizeShoppingItemName(name);
  if (!norm) return 'Sonstiges';
  for (const entry of CATEGORY_KEYWORDS) {
    for (const kw of entry.keywords) {
      if (norm.includes(kw)) {
        return entry.category;
      }
    }
  }
  return 'Sonstiges';
}

export interface ShoppingPreviewRow {
  key: string;
  selected: boolean;
  name: string;
  normalizedName: string;
  requiredQuantity: number | null;
  pantryAvailableQuantity: number | null;
  pantryUnit: string;
  pantryNote: string;
  ambiguousPantry: boolean;
  coveredByPantry: boolean;
  toBuyQuantity: number | null;
  unit: string;
  category: string;
  recipeId: string | null;
  recipeName: string;
  sourceMeals: string[];
  existingOpenItem: {
    id: string;
    name: string;
    quantity: number | null;
    unit: string;
    category: string;
  } | null;
  mergeWithExisting: boolean;
  existingCompatible: boolean;
}

interface AggregatedDemand {
  key: string;
  name: string;
  normalizedName: string;
  quantity: number | null;
  unit: string;
  recipeId: string | null;
  recipeName: string;
  sourceMeals: string[];
}

interface PantryPoolSlot {
  normalizedName: string;
  dimension: UnitDimension | 'unknown';
  compatKey: string;
  unitDisplay: string;
  factorToBase: number;
  remainingBase: number | null;
  rawUnit: string;
  rawQty: number | null;
}

function buildPantryPool(pantryItems: PantryItem[]): PantryPoolSlot[] {
  const slots: PantryPoolSlot[] = [];
  for (const item of pantryItems) {
    const norm = item.normalized_name || normalizeShoppingItemName(item.name);
    if (!norm) continue;
    const spec = resolveUnitSpec(item.unit);
    if (item.quantity === null || item.quantity === undefined) {
      slots.push({
        normalizedName: norm,
        dimension: spec?.dimension ?? 'unknown',
        compatKey: getCompatibilityKey(item.unit),
        unitDisplay: spec?.display ?? item.unit.trim(),
        factorToBase: spec?.factorToBase ?? 1,
        remainingBase: null,
        rawUnit: item.unit.trim(),
        rawQty: null,
      });
      continue;
    }

    const qty = Number(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) continue;

    if (spec && (spec.dimension === 'mass' || spec.dimension === 'volume')) {
      const existingSlot = slots.find(
        s =>
          s.normalizedName === norm &&
          s.dimension === spec.dimension &&
          s.remainingBase !== null,
      );
      if (existingSlot && existingSlot.remainingBase !== null) {
        existingSlot.remainingBase = roundCalc(
          existingSlot.remainingBase + qty * spec.factorToBase,
        );
        continue;
      }
      slots.push({
        normalizedName: norm,
        dimension: spec.dimension,
        compatKey: getCompatibilityKey(item.unit),
        unitDisplay: spec.display,
        factorToBase: spec.factorToBase,
        remainingBase: roundCalc(qty * spec.factorToBase),
        rawUnit: item.unit.trim(),
        rawQty: qty,
      });
    } else if (spec) {
      const compatKey = getCompatibilityKey(item.unit);
      const existingSlot = slots.find(
        s =>
          s.normalizedName === norm &&
          s.compatKey === compatKey &&
          s.remainingBase !== null,
      );
      if (existingSlot && existingSlot.remainingBase !== null) {
        existingSlot.remainingBase = roundCalc(existingSlot.remainingBase + qty);
        continue;
      }
      slots.push({
        normalizedName: norm,
        dimension: 'discrete',
        compatKey,
        unitDisplay: spec.display,
        factorToBase: 1,
        remainingBase: roundCalc(qty),
        rawUnit: item.unit.trim(),
        rawQty: qty,
      });
    } else {
      slots.push({
        normalizedName: norm,
        dimension: 'unknown',
        compatKey: 'empty',
        unitDisplay: '',
        factorToBase: 1,
        remainingBase: roundCalc(qty),
        rawUnit: '',
        rawQty: qty,
      });
    }
  }
  return slots;
}

function finalizePreviewRows(
  demands: AggregatedDemand[],
  pantryItems: PantryItem[],
  openShoppingItems: ShoppingItem[],
  deductPantry: boolean,
): ShoppingPreviewRow[] {
  const pantryPool = deductPantry ? buildPantryPool(pantryItems) : [];
  const allPantryNorms = new Map<string, PantryItem[]>();
  for (const p of pantryItems) {
    const norm = p.normalized_name || normalizeShoppingItemName(p.name);
    const list = allPantryNorms.get(norm) ?? [];
    list.push(p);
    allPantryNorms.set(norm, list);
  }

  const openByNorm = new Map<string, ShoppingItem[]>();
  for (const item of openShoppingItems) {
    if (item.status !== 'open') continue;
    const norm = item.normalized_name || normalizeShoppingItemName(item.name);
    const list = openByNorm.get(norm) ?? [];
    list.push(item);
    openByNorm.set(norm, list);
  }

  return demands.map(demand => {
    const reqQty = demand.quantity;
    const reqUnit = demand.unit.trim();
    const reqSpec = resolveUnitSpec(reqUnit);
    const reqCompatKey = getCompatibilityKey(reqUnit);

    let toBuyQty: number | null = reqQty;
    let toBuyUnit = reqSpec?.display ?? reqUnit;
    let pantryAvailableQuantity: number | null = null;
    let pantryUnit = '';
    let pantryNote = '';
    let ambiguousPantry = false;
    let coveredByPantry = false;

    const matchingPantryAll = allPantryNorms.get(demand.normalizedName) ?? [];

    if (deductPantry && matchingPantryAll.length > 0) {
      if (reqQty === null) {
        ambiguousPantry = true;
        pantryNote = 'Im Vorrat vorhanden (Menge manuell prüfen)';
      } else {
        const compatibleSlot = pantryPool.find(
          slot =>
            slot.normalizedName === demand.normalizedName &&
            slot.compatKey === reqCompatKey &&
            slot.remainingBase !== null,
        );

        if (compatibleSlot && compatibleSlot.remainingBase !== null) {
          if (
            reqSpec &&
            (reqSpec.dimension === 'mass' || reqSpec.dimension === 'volume')
          ) {
            const neededBase = roundCalc(reqQty * reqSpec.factorToBase);
            const availableBase = compatibleSlot.remainingBase;
            if (availableBase > 0) {
              const usedBase = Math.min(neededBase, availableBase);
              const remainingToBuyBase = roundCalc(neededBase - usedBase);
              compatibleSlot.remainingBase = roundCalc(availableBase - usedBase);

              const availDisplay = formatBaseMeasurement(
                availableBase,
                reqSpec.dimension,
                reqSpec.display,
              );
              pantryAvailableQuantity = availDisplay.quantity;
              pantryUnit = availDisplay.unit;

              if (remainingToBuyBase <= 0) {
                toBuyQty = 0;
                coveredByPantry = true;
                pantryNote = `Komplett im Vorrat (${formatIngredientQuantity(availDisplay.quantity)} ${availDisplay.unit})`;
              } else {
                const formatted = formatBaseMeasurement(
                  remainingToBuyBase,
                  reqSpec.dimension,
                  reqSpec.display,
                );
                toBuyQty = formatted.quantity;
                toBuyUnit = formatted.unit;
                const usedFormatted = formatBaseMeasurement(
                  usedBase,
                  reqSpec.dimension,
                  reqSpec.display,
                );
                pantryNote = `${formatIngredientQuantity(usedFormatted.quantity)} ${usedFormatted.unit} aus Vorrat abgezogen`;
              }
            }
          } else {
            const available = compatibleSlot.remainingBase;
            if (available > 0) {
              const used = Math.min(reqQty, available);
              const remainingToBuy = roundCalc(reqQty - used);
              compatibleSlot.remainingBase = roundCalc(available - used);
              pantryAvailableQuantity = roundCalc(available);
              pantryUnit = compatibleSlot.unitDisplay || reqUnit;
              if (remainingToBuy <= 0) {
                toBuyQty = 0;
                coveredByPantry = true;
                pantryNote = `Komplett im Vorrat (${formatIngredientQuantity(available)}${pantryUnit ? ` ${pantryUnit}` : ''})`;
              } else {
                toBuyQty = remainingToBuy;
                pantryNote = `${formatIngredientQuantity(used)}${pantryUnit ? ` ${pantryUnit}` : ''} aus Vorrat abgezogen`;
              }
            }
          }
        } else {
          // Es gibt einen Vorratseintrag mit demselben Namen, aber unklarer/inkompatibler Einheit oder ohne Menge!
          ambiguousPantry = true;
          const sample = matchingPantryAll[0];
          const sampleQty =
            sample.quantity !== null
              ? `${formatIngredientQuantity(sample.quantity)}${sample.unit ? ` ${sample.unit}` : ''}`
              : 'ohne Menge';
          pantryNote = `Vorrat abweichend (${sampleQty}) — volle Menge beibehalten`;
        }
      }
    }

    // Offene Einkaufsliste auf vorhandene Artikel prüfen
    const existingCandidates = openByNorm.get(demand.normalizedName) ?? [];
    const compatibleExisting = existingCandidates.find(item =>
      areUnitsCompatible(item.unit, toBuyUnit),
    );
    const existingOpenItem = compatibleExisting ?? existingCandidates[0] ?? null;
    const existingCompatible = existingOpenItem
      ? areUnitsCompatible(existingOpenItem.unit, toBuyUnit)
      : false;

    return {
      key: demand.key,
      selected: toBuyQty === null || toBuyQty > 0,
      name: demand.name,
      normalizedName: demand.normalizedName,
      requiredQuantity: reqQty,
      pantryAvailableQuantity,
      pantryUnit,
      pantryNote,
      ambiguousPantry,
      coveredByPantry,
      toBuyQuantity: toBuyQty,
      unit: toBuyUnit,
      category: existingOpenItem?.category || suggestShoppingCategory(demand.name),
      recipeId: demand.recipeId,
      recipeName: demand.recipeName,
      sourceMeals: demand.sourceMeals,
      existingOpenItem: existingOpenItem
        ? {
            id: existingOpenItem.id,
            name: existingOpenItem.name,
            quantity: existingOpenItem.quantity,
            unit: existingOpenItem.unit,
            category: existingOpenItem.category,
          }
        : null,
      mergeWithExisting: Boolean(existingOpenItem && existingCompatible),
      existingCompatible,
    };
  });
}

function accumulateDemand(
  map: Map<string, AggregatedDemand>,
  input: {
    name: string;
    quantity: number | null;
    unit: string;
    recipeId: string | null;
    recipeName: string;
    mealLabel: string;
  },
): void {
  const cleanName = input.name.trim();
  if (!cleanName) return;
  const norm = normalizeShoppingItemName(cleanName);
  const spec = resolveUnitSpec(input.unit);
  const compatKey = getCompatibilityKey(input.unit);
  const key = `${norm}::${compatKey}`;

  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      key,
      name: cleanName,
      normalizedName: norm,
      quantity: input.quantity === null ? null : roundCalc(input.quantity),
      unit: spec?.display ?? input.unit.trim(),
      recipeId: input.recipeId,
      recipeName: input.recipeName,
      sourceMeals: input.mealLabel ? [input.mealLabel] : [],
    });
    return;
  }

  const combined = combineQuantities(
    existing.quantity,
    existing.unit,
    input.quantity,
    spec?.display ?? input.unit.trim(),
  );
  if (combined.compatible) {
    existing.quantity = combined.quantity;
    existing.unit = combined.unit;
    if (input.mealLabel && !existing.sourceMeals.includes(input.mealLabel)) {
      existing.sourceMeals.push(input.mealLabel);
    }
    if (existing.recipeId !== input.recipeId) {
      existing.recipeId = null;
      if (input.recipeName && !existing.recipeName.includes(input.recipeName)) {
        existing.recipeName = existing.recipeName
          ? `${existing.recipeName}, ${input.recipeName}`
          : input.recipeName;
      }
    }
  } else {
    // Sicherheits-Fallback bei unerwarteter Inkompatibilität: getrennter Schlüssel
    const fallbackKey = `${key}::${map.size}`;
    map.set(fallbackKey, {
      key: fallbackKey,
      name: cleanName,
      normalizedName: norm,
      quantity: input.quantity === null ? null : roundCalc(input.quantity),
      unit: spec?.display ?? input.unit.trim(),
      recipeId: input.recipeId,
      recipeName: input.recipeName,
      sourceMeals: input.mealLabel ? [input.mealLabel] : [],
    });
  }
}

export function buildRecipeShoppingPreview(options: {
  recipe: Recipe;
  targetServings: number;
  pantryItems: PantryItem[];
  openShoppingItems: ShoppingItem[];
  deductPantry?: boolean;
}): ShoppingPreviewRow[] {
  const { recipe, targetServings, pantryItems, openShoppingItems } = options;
  const deductPantry = options.deductPantry ?? true;
  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 4;
  const safeTarget =
    Number.isFinite(targetServings) && targetServings > 0
      ? targetServings
      : baseServings;

  const demands = new Map<string, AggregatedDemand>();
  for (const ing of recipe.ingredients) {
    const scaled = scaleIngredientQuantity(ing.quantity, baseServings, safeTarget);
    accumulateDemand(demands, {
      name: ing.name,
      quantity: scaled,
      unit: ing.unit,
      recipeId: recipe.id,
      recipeName: recipe.name,
      mealLabel: `${recipe.name} (${safeTarget} P.)`,
    });
  }

  return finalizePreviewRows(
    Array.from(demands.values()),
    pantryItems,
    openShoppingItems,
    deductPantry,
  );
}

export interface SelectablePlannedMeal {
  plannedItemId: string;
  planDate: string;
  slot: string;
  mealTypeId?: string;
  mealTypeName?: string;
  mealSlotId?: string;
  slotName?: string;
  recipe: Recipe;
  servings: number;
  status: 'planned' | 'cooked';
}

export function extractWeeklyPlanMeals(
  weekPlan: WeeklyPlan,
  recipes: Recipe[],
  options?: {
    activeMealStructure?: readonly MealTypeWithSlots[];
    daySkips?: readonly MealDaySkipRecord[];
  },
): SelectablePlannedMeal[] {
  const recipeMap = new Map(recipes.map(r => [r.id, r]));
  const legacySlotOrder: Record<string, number> = {
    soup: 0,
    main: 1,
    side: 2,
  };

  const activeStructure = options?.activeMealStructure;
  const slotMetaById = new Map<
    string,
    { mealTypeId: string; mealTypeName: string; slotName: string; order: number }
  >();

  if (activeStructure) {
    let orderIdx = 0;
    for (const meal of activeStructure) {
      if (!meal.is_active || meal.archived_at !== null) continue;
      for (const slot of meal.slots) {
        if (!slot.is_active || slot.archived_at !== null) continue;
        slotMetaById.set(slot.id, {
          mealTypeId: meal.id,
          mealTypeName: meal.name,
          slotName: slot.name,
          order: orderIdx,
        });
        orderIdx += 1;
      }
    }
  }

  const skippedByDate = new Map<string, Set<string>>();
  for (const skip of options?.daySkips ?? []) {
    if (!skip.is_skipped) continue;
    const set = skippedByDate.get(skip.plan_date) ?? new Set<string>();
    set.add(skip.meal_type_id);
    skippedByDate.set(skip.plan_date, set);
  }

  const meals: SelectablePlannedMeal[] = [];

  for (const day of weekPlan.days) {
    const skippedMeals = skippedByDate.get(day.plan_date);
    const filtered = day.planned_items.filter(item => {
      if (activeStructure) {
        if (!slotMetaById.has(item.meal_slot_id)) return false;
      }
      if (skippedMeals?.has(item.meal_type_id)) return false;
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (activeStructure) {
        const orderA = slotMetaById.get(a.meal_slot_id)?.order ?? 999;
        const orderB = slotMetaById.get(b.meal_slot_id)?.order ?? 999;
        if (orderA !== orderB) return orderA - orderB;
      }
      return (legacySlotOrder[a.slot] ?? 9) - (legacySlotOrder[b.slot] ?? 9);
    });

    for (const item of sorted) {
      const recipe = recipeMap.get(item.recipe_id);
      if (!recipe) continue;
      const meta = slotMetaById.get(item.meal_slot_id);
      meals.push({
        plannedItemId: item.id,
        planDate: day.plan_date,
        slot: item.slot,
        mealTypeId: item.meal_type_id,
        mealTypeName: meta?.mealTypeName,
        mealSlotId: item.meal_slot_id,
        slotName: meta?.slotName,
        recipe,
        servings: item.servings,
        status: item.status,
      });
    }
  }
  return meals;
}

export function buildWeeklyShoppingPreview(options: {
  meals: SelectablePlannedMeal[];
  selectedPlannedItemIds: string[];
  pantryItems: PantryItem[];
  openShoppingItems: ShoppingItem[];
  deductPantry?: boolean;
}): ShoppingPreviewRow[] {
  const { meals, selectedPlannedItemIds, pantryItems, openShoppingItems } = options;
  const deductPantry = options.deductPantry ?? true;
  const selectedSet = new Set(selectedPlannedItemIds);

  const demands = new Map<string, AggregatedDemand>();
  for (const meal of meals) {
    if (!selectedSet.has(meal.plannedItemId)) continue;
    const baseServings =
      Number.isFinite(meal.recipe.default_servings) && meal.recipe.default_servings > 0
        ? meal.recipe.default_servings
        : 4;
    const targetServings =
      Number.isFinite(meal.servings) && meal.servings > 0
        ? meal.servings
        : baseServings;

    for (const ing of meal.recipe.ingredients) {
      const scaled = scaleIngredientQuantity(
        ing.quantity,
        baseServings,
        targetServings,
      );
      accumulateDemand(demands, {
        name: ing.name,
        quantity: scaled,
        unit: ing.unit,
        recipeId: meal.recipe.id,
        recipeName: meal.recipe.name,
        mealLabel: `${meal.planDate}: ${meal.recipe.name} (${targetServings} P.)`,
      });
    }
  }

  return finalizePreviewRows(
    Array.from(demands.values()),
    pantryItems,
    openShoppingItems,
    deductPantry,
  );
}

export function computePreviewMergedResult(row: ShoppingPreviewRow): {
  compatible: boolean;
  quantity: number | null;
  unit: string;
} {
  if (!row.existingOpenItem) {
    return {
      compatible: true,
      quantity: row.toBuyQuantity,
      unit: row.unit,
    };
  }
  return combineQuantities(
    row.existingOpenItem.quantity,
    row.existingOpenItem.unit,
    row.toBuyQuantity,
    row.unit,
  );
}

export function previewRowsToApprovedAdditions(
  rows: ShoppingPreviewRow[],
): ApprovedShoppingAddition[] {
  const result: ApprovedShoppingAddition[] = [];

  for (const row of rows) {
    if (!row.selected) continue;
    const cleanName = row.name.trim();
    if (!cleanName) continue;

    if (row.existingOpenItem && row.mergeWithExisting) {
      const merged = computePreviewMergedResult(row);
      if (merged.compatible) {
        result.push({
          mode: 'merge',
          existingItemId: row.existingOpenItem.id,
          name: cleanName,
          quantity: merged.quantity,
          unit: merged.unit,
          category: row.category || row.existingOpenItem.category || 'Sonstiges',
          recipe_id: row.recipeId,
          recipe_name: row.recipeName,
        });
        continue;
      }
    }

    result.push({
      mode: 'create',
      name: cleanName,
      quantity: row.toBuyQuantity,
      unit: row.unit.trim(),
      category: row.category || 'Sonstiges',
      recipe_id: row.recipeId,
      recipe_name: row.recipeName,
    });
  }

  return result;
}

export function formatShoppingItemQuantity(
  quantity: number | null,
  unit: string,
): string {
  const cleanUnit = unit.trim();
  if (quantity === null || quantity === undefined) {
    return cleanUnit;
  }
  const formattedQty = formatIngredientQuantity(quantity) ?? String(quantity);
  return cleanUnit ? `${formattedQty} ${cleanUnit}` : formattedQty;
}

export function formatShoppingListAsText(
  items: ShoppingItem[],
  categoryOrder: readonly string[] = DEFAULT_SHOPPING_CATEGORIES,
  options?: { includeDone?: boolean; title?: string },
): string {
  const includeDone = options?.includeDone ?? false;
  const filtered = items.filter(item =>
    item.status === 'open' ||
    (includeDone && (item.status === 'done' || item.status === 'bought')),
  );
  const title = options?.title ?? 'Einkaufsliste';
  if (filtered.length === 0) {
    return `${title}\n\n(Keine Artikel auf der Einkaufsliste)`;
  }

  const orderedCategories = sanitizeShoppingCategoryOrder(categoryOrder);
  const rankMap = new Map(orderedCategories.map((c, idx) => [c, idx]));

  const groups = new Map<string, ShoppingItem[]>();
  for (const item of filtered) {
    const cat = item.category || 'Sonstiges';
    const list = groups.get(cat) ?? [];
    list.push(item);
    groups.set(cat, list);
  }

  const sortedCategoryNames = Array.from(groups.keys()).sort((a, b) => {
    const rA = rankMap.get(a) ?? 999;
    const rB = rankMap.get(b) ?? 999;
    if (rA !== rB) return rA - rB;
    return a.localeCompare(b, 'de');
  });

  const lines: string[] = [title, ''];
  for (const cat of sortedCategoryNames) {
    const catItems = (groups.get(cat) ?? []).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return a.name.localeCompare(b.name, 'de');
    });
    lines.push(`${cat}:`);
    for (const item of catItems) {
      const box = item.status === 'done' || item.status === 'bought' ? '[x]' : '[ ]';
      const amount = formatShoppingItemQuantity(item.quantity, item.unit);
      const extras = [item.preferred_store, item.note]
        .map(s => s.trim())
        .filter(Boolean)
        .join(' · ');
      const mainLabel = amount ? `${item.name} – ${amount}` : item.name;
      lines.push(extras ? `${box} ${mainLabel} (${extras})` : `${box} ${mainLabel}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function createShoppingListExportPayload(
  items: ShoppingItem[],
  categoryOrder: readonly string[],
  versionsById: Record<string, number> = {},
): ShoppingListExportPayload {
  const ordered = sanitizeShoppingCategoryOrder(categoryOrder);
  const exportItems: ShoppingListExportItem[] = items
    .filter(item => item.status !== 'archived')
    .map(item => ({
      id: item.id,
      version: Math.max(1, Number(versionsById[item.id] ?? 1)),
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      category: item.category || 'Sonstiges',
      note: item.note,
      preferred_store: item.preferred_store,
      recipe_id: item.recipe_id,
      recipe_name: item.recipe_name,
      status: item.status,
      checked_at: item.checked_at,
      archived_at: item.archived_at,
      bought_quantity: item.bought_quantity ?? null,
      bought_at: item.bought_at ?? null,
      purchase_id: item.purchase_id ?? null,
      pantry_item_id: item.pantry_item_id ?? null,
      brand: item.brand || '',
      barcode: item.barcode || '',
      purchase_price: item.purchase_price ?? null,
      best_before_date: item.best_before_date ?? null,
      storage_location_id: item.storage_location_id ?? null,
      created_at: item.created_at,
      updated_at: item.updated_at,
    }));

  return {
    format: SHOPPING_EXPORT_FORMAT,
    formatVersion: SHOPPING_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    categoryOrder: ordered,
    items: exportItems,
  };
}

export function parseShoppingListExportPayload(
  jsonText: string,
): ShoppingListExportPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Die Einkaufslisten-Datei enthält kein gültiges JSON.');
  }
  const obj = parsed as Partial<ShoppingListExportPayload> | null;
  if (
    !obj ||
    obj.format !== SHOPPING_EXPORT_FORMAT ||
    obj.formatVersion !== SHOPPING_EXPORT_VERSION ||
    !Array.isArray(obj.items)
  ) {
    throw new Error('Das Format der Einkaufslisten-Datei wird nicht unterstützt.');
  }

  for (const item of obj.items) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim()) {
      throw new Error('Ein Artikel in der Export-Datei hat keine gültige ID oder Bezeichnung.');
    }
  }

  return {
    format: SHOPPING_EXPORT_FORMAT,
    formatVersion: SHOPPING_EXPORT_VERSION,
    exportedAt: String(obj.exportedAt ?? new Date().toISOString()),
    categoryOrder: sanitizeShoppingCategoryOrder(
      Array.isArray(obj.categoryOrder) ? obj.categoryOrder.map(String) : undefined,
    ),
    items: obj.items,
  };
}

export interface ShoppingImportMergeDiff {
  item: ShoppingListExportItem;
  changeType: 'new' | 'unchanged' | 'updated' | 'status-changed';
  existingItem?: ShoppingItem;
}

export function buildShoppingImportMergePreview(
  payload: ShoppingListExportPayload,
  existingItems: ShoppingItem[],
): ShoppingImportMergeDiff[] {
  const byId = new Map(existingItems.map(i => [i.id, i]));
  return payload.items.map(imported => {
    const existing = byId.get(imported.id);
    if (!existing) {
      return { item: imported, changeType: 'new' };
    }
    const sameContent =
      existing.name === imported.name.trim() &&
      existing.quantity === imported.quantity &&
      existing.unit === (imported.unit ?? '').trim() &&
      existing.category === (imported.category || 'Sonstiges') &&
      existing.note === (imported.note ?? '').trim() &&
      existing.preferred_store === (imported.preferred_store ?? '').trim();

    if (!sameContent) {
      return { item: imported, changeType: 'updated', existingItem: existing };
    }
    if (existing.status !== imported.status) {
      return { item: imported, changeType: 'status-changed', existingItem: existing };
    }
    return { item: imported, changeType: 'unchanged', existingItem: existing };
  });
}
