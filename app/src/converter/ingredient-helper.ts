import type { UniversalIngredient } from './types';
import { createStableId } from './utils';

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

interface UnitDef {
  canonical: string;
  aliases: string[];
}

const KNOWN_UNITS: UnitDef[] = [
  // Deutsch
  { canonical: 'g', aliases: ['g', 'gr', 'gramm', 'gram', 'grams'] },
  { canonical: 'kg', aliases: ['kg', 'kilogramm', 'kilogram', 'kilograms'] },
  { canonical: 'mg', aliases: ['mg', 'milligramm', 'milligram', 'milligrams'] },
  { canonical: 'ml', aliases: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'] },
  { canonical: 'cl', aliases: ['cl', 'zentiliter', 'centiliter'] },
  { canonical: 'dl', aliases: ['dl', 'deziliter', 'deciliter'] },
  { canonical: 'l', aliases: ['l', 'ltr', 'liter', 'liters', 'litre', 'litres'] },
  { canonical: 'EL', aliases: ['el', 'esslöffel', 'essloeffel', 'tbsp', 'tbs', 'tablespoon', 'tablespoons'] },
  { canonical: 'TL', aliases: ['tl', 'teelöffel', 'teeloeffel', 'tsp', 'teaspoon', 'teaspoons'] },
  { canonical: 'Msp.', aliases: ['msp', 'messerspitze', 'messerspitzen'] },
  { canonical: 'Prise', aliases: ['prise', 'prisen', 'pinch', 'pinches'] },
  { canonical: 'Päckchen', aliases: ['päckchen', 'paeckchen', 'pck', 'pkg', 'pckg', 'packet', 'packets'] },
  { canonical: 'Packung', aliases: ['packung', 'packungen', 'package', 'packages'] },
  { canonical: 'Tüte', aliases: ['tüte', 'tüten', 'tuete', 'tueten', 'bag', 'bags'] },
  { canonical: 'Becher', aliases: ['becher'] },
  { canonical: 'Dose', aliases: ['dose', 'dosen', 'can', 'cans'] },
  { canonical: 'Glas', aliases: ['glas', 'gläser', 'glaeser', 'jar', 'jars'] },
  { canonical: 'Flasche', aliases: ['flasche', 'flaschen', 'bottle', 'bottles'] },
  { canonical: 'Bund', aliases: ['bund', 'bunch', 'bunches'] },
  { canonical: 'Zweig', aliases: ['zweig', 'zweige', 'sprig', 'sprigs'] },
  { canonical: 'Blatt', aliases: ['blatt', 'blätter', 'blaetter', 'leaf', 'leaves'] },
  { canonical: 'Scheibe', aliases: ['scheibe', 'scheiben', 'slice', 'slices'] },
  { canonical: 'Stück', aliases: ['stück', 'stueck', 'stk', 'piece', 'pieces', 'pc', 'pcs'] },
  { canonical: 'Zehe', aliases: ['zehe', 'zehen', 'clove', 'cloves'] },
  { canonical: 'Knolle', aliases: ['knolle', 'knollen', 'bulb', 'bulbs'] },
  { canonical: 'Tasse', aliases: ['tasse', 'tassen'] },
  { canonical: 'Handvoll', aliases: ['handvoll', 'handful'] },
  { canonical: 'Würfel', aliases: ['würfel', 'wuerfel', 'cube', 'cubes'] },
  { canonical: 'Stange', aliases: ['stange', 'stangen', 'stalk', 'stalks'] },
  { canonical: 'Kopf', aliases: ['kopf', 'köpfe', 'koepfe', 'head', 'heads'] },
  { canonical: 'Kugel', aliases: ['kugel', 'kugeln'] },
  // Englisch / US
  { canonical: 'cup', aliases: ['cup', 'cups'] },
  { canonical: 'oz', aliases: ['oz', 'ounce', 'ounces'] },
  { canonical: 'lb', aliases: ['lb', 'lbs', 'pound', 'pounds'] },
  { canonical: 'fl oz', aliases: ['fl oz'] },
  { canonical: 'pt', aliases: ['pt', 'pint', 'pints'] },
  { canonical: 'qt', aliases: ['qt', 'quart', 'quarts'] },
  { canonical: 'dash', aliases: ['dash', 'dashes'] },
  { canonical: 'drop', aliases: ['drop', 'drops'] },
];

const UNIT_MAP = new Map<string, string>();
for (const def of KNOWN_UNITS) {
  UNIT_MAP.set(def.canonical.toLowerCase(), def.canonical);
  for (const alias of def.aliases) {
    UNIT_MAP.set(alias.toLowerCase(), def.canonical);
  }
}

export function isKnownUnit(unit: string): boolean {
  const cleaned = unit.trim().replace(/\.$/, '').toLowerCase();
  if (!cleaned) return true;
  return UNIT_MAP.has(cleaned);
}

export function normalizeUnit(unit: string): string {
  const trimmed = unit.trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/\.$/, '').toLowerCase();
  return UNIT_MAP.get(cleaned) ?? trimmed;
}

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function parseLeadingNumber(input: string): {
  quantity: number | null;
  quantityMax?: number | null;
  rest: string;
} {
  // Bereich "2-3" oder "2–3"
  const rangeMatch = input.match(/^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (rangeMatch) {
    const min = Number(rangeMatch[1].replace(',', '.'));
    const max = Number(rangeMatch[2].replace(',', '.'));
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return {
        quantity: roundQty(min),
        quantityMax: roundQty(max),
        rest: input.slice(rangeMatch[0].length),
      };
    }
  }

  // Gemischter Bruch: "1 1/2"
  const mixedAscii = input.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (mixedAscii) {
    const den = Number(mixedAscii[3]);
    if (den > 0) {
      return {
        quantity: roundQty(Number(mixedAscii[1]) + Number(mixedAscii[2]) / den),
        rest: input.slice(mixedAscii[0].length),
      };
    }
  }

  // Gemischter Unicode-Bruch: "1½" oder "1 ½"
  const mixedUnicode = input.match(/^(\d+)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/);
  if (mixedUnicode && UNICODE_FRACTIONS[mixedUnicode[2]] !== undefined) {
    return {
      quantity: roundQty(Number(mixedUnicode[1]) + UNICODE_FRACTIONS[mixedUnicode[2]]),
      rest: input.slice(mixedUnicode[0].length),
    };
  }

  // ASCII-Bruch: "1/2"
  const asciiFrac = input.match(/^(\d+)\s*\/\s*(\d+)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (asciiFrac) {
    const den = Number(asciiFrac[2]);
    if (den > 0) {
      return {
        quantity: roundQty(Number(asciiFrac[1]) / den),
        rest: input.slice(asciiFrac[0].length),
      };
    }
  }

  // Unicode-Bruch: "½"
  const unicodeFrac = input.match(/^([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/);
  if (unicodeFrac && UNICODE_FRACTIONS[unicodeFrac[1]] !== undefined) {
    return {
      quantity: roundQty(UNICODE_FRACTIONS[unicodeFrac[1]]),
      rest: input.slice(unicodeFrac[0].length),
    };
  }

  // Dezimalzahl / Ganzzahl (inkl. negativer Zahlen als Qualitätsprüfung!)
  const numMatch = input.match(/^(-?\d+(?:[.,]\d+)?)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (numMatch) {
    const parsed = Number(numMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed)) {
      return {
        quantity: roundQty(parsed),
        rest: input.slice(numMatch[0].length),
      };
    }
  }

  return { quantity: null, rest: input };
}

export function parseUniversalIngredientLine(
  rawLine: string,
  position: number,
  group?: string,
): UniversalIngredient | null {
  const cleaned = rawLine.replace(/^\s*[-•*·]+\s+/, '').trim();
  if (!cleaned) return null;

  // Abschnittsüberschrift erkennen (z. B. "# Für die Sauce" oder "Für den Teig:")
  if (/^#{1,4}\s+/.test(cleaned)) {
    const header = cleaned.replace(/^#{1,4}\s+/, '').trim();
    return {
      id: createStableId('ing'),
      position,
      rawText: cleaned,
      name: header,
      quantity: null,
      unit: '',
      group: header,
      isHeaderOnly: true,
    };
  }

  const optional = /\((?:optional|nach belieben|nach geschmack)\)|\boptional\b/i.test(cleaned);
  const qtyRes = parseLeadingNumber(cleaned);

  if (qtyRes.quantity === null) {
    return {
      id: createStableId('ing'),
      position,
      rawText: cleaned,
      name: cleaned,
      quantity: null,
      unit: '',
      group,
      optional: optional || undefined,
    };
  }

  const afterQty = qtyRes.rest.trimStart();
  if (!afterQty) {
    return {
      id: createStableId('ing'),
      position,
      rawText: cleaned,
      name: cleaned,
      quantity: qtyRes.quantity,
      quantityMax: qtyRes.quantityMax,
      unit: '',
      group,
      optional: optional || undefined,
    };
  }

  // Zwei-Wort-Einheit prüfen ("fl oz")
  const flOzMatch = afterQty.match(/^(fl\s+oz)\.?\s+(.+)$/i);
  if (flOzMatch) {
    return splitNameAndNote({
      id: createStableId('ing'),
      position,
      rawText: cleaned,
      quantity: qtyRes.quantity,
      quantityMax: qtyRes.quantityMax,
      unit: 'fl oz',
      nameAndNote: flOzMatch[2].trim(),
      group,
      optional,
    });
  }

  const unitMatch = afterQty.match(/^([A-Za-zäöüÄÖÜß]+)\.?(?:\s+(.+))?$/);
  if (unitMatch && unitMatch[2]) {
    const rawUnit = unitMatch[1].toLowerCase();
    const mapped = UNIT_MAP.get(rawUnit);
    if (mapped) {
      return splitNameAndNote({
        id: createStableId('ing'),
        position,
        rawText: cleaned,
        quantity: qtyRes.quantity,
        quantityMax: qtyRes.quantityMax,
        unit: mapped,
        nameAndNote: unitMatch[2].trim(),
        group,
        optional,
      });
    }
  }

  return splitNameAndNote({
    id: createStableId('ing'),
    position,
    rawText: cleaned,
    quantity: qtyRes.quantity,
    quantityMax: qtyRes.quantityMax,
    unit: '',
    nameAndNote: afterQty.trim(),
    group,
    optional,
  });
}

function findTopLevelComma(text: string): number {
  let roundDepth = 0;
  let squareDepth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') roundDepth += 1;
    else if (ch === ')') roundDepth = Math.max(0, roundDepth - 1);
    else if (ch === '[') squareDepth += 1;
    else if (ch === ']') squareDepth = Math.max(0, squareDepth - 1);
    else if (ch === ',' && roundDepth === 0 && squareDepth === 0) {
      return i;
    }
  }
  return -1;
}

function splitNameAndNote(args: {
  id: string;
  position: number;
  rawText: string;
  quantity: number | null;
  quantityMax?: number | null;
  unit: string;
  nameAndNote: string;
  group?: string;
  optional: boolean;
}): UniversalIngredient {
  let name = args.nameAndNote;
  let note: string | undefined;

  const commaIdx = findTopLevelComma(args.nameAndNote);
  if (commaIdx > 1) {
    name = args.nameAndNote.slice(0, commaIdx).trim();
    const notePart = args.nameAndNote.slice(commaIdx + 1).trim();
    if (notePart) note = notePart;
  }

  return {
    id: args.id,
    position: args.position,
    rawText: args.rawText,
    name: name || args.nameAndNote,
    quantity: args.quantity,
    quantityMax: args.quantityMax,
    unit: args.unit,
    note,
    group: args.group,
    optional: args.optional || undefined,
  };
}

export function parseIngredientBlock(rawBlock: string): UniversalIngredient[] {
  const lines = rawBlock.split(/\r?\n/);
  const result: UniversalIngredient[] = [];
  let currentGroup: string | undefined;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^#{1,4}\s+/.test(trimmed)) {
      currentGroup = trimmed.replace(/^#{1,4}\s+/, '').trim();
      continue;
    }

    // Zeile endet mit Doppelpunkt und enthält keine Zahl -> Gruppe (z. B. "Für die Sauce:")
    if (/^[^0-9:]{2,50}:$/.test(trimmed)) {
      currentGroup = trimmed.slice(0, -1).trim();
      continue;
    }

    const parsed = parseUniversalIngredientLine(trimmed, result.length, currentGroup);
    if (parsed && !parsed.isHeaderOnly) {
      result.push(parsed);
    }
  }

  return result;
}

export function formatIngredientLine(ing: UniversalIngredient): string {
  const parts: string[] = [];
  if (ing.quantity !== null && ing.quantity !== undefined && Number.isFinite(ing.quantity)) {
    if (ing.quantityMax !== null && ing.quantityMax !== undefined && Number.isFinite(ing.quantityMax)) {
      parts.push(`${ing.quantity}-${ing.quantityMax}`);
    } else {
      parts.push(String(ing.quantity));
    }
  }
  if (ing.unit.trim()) parts.push(ing.unit.trim());
  parts.push(ing.name.trim());
  let line = parts.join(' ').trim();
  if (ing.note?.trim()) {
    line = `${line}, ${ing.note.trim()}`;
  }
  return line || ing.rawText;
}
