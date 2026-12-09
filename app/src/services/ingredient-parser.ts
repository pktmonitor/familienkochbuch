export interface ParsedIngredientLine {
  id: string;
  lineNumber: number;
  originalText: string;
  recognized: boolean;
  quantity: number | null;
  unit: string;
  name: string;
}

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

interface UnitAlias {
  aliases: string[];
  canonical: string;
  plural?: string;
}

const GERMAN_UNITS: UnitAlias[] = [
  { aliases: ['g', 'gr', 'gramm'], canonical: 'g' },
  { aliases: ['kg', 'kilogramm'], canonical: 'kg' },
  { aliases: ['mg', 'milligramm'], canonical: 'mg' },
  { aliases: ['ml', 'milliliter'], canonical: 'ml' },
  { aliases: ['cl', 'zentiliter'], canonical: 'cl' },
  { aliases: ['dl', 'deziliter'], canonical: 'dl' },
  { aliases: ['l', 'ltr', 'liter'], canonical: 'l' },
  { aliases: ['el', 'esslöffel', 'essloeffel'], canonical: 'EL' },
  { aliases: ['tl', 'teelöffel', 'teeloeffel'], canonical: 'TL' },
  { aliases: ['msp', 'messerspitze', 'messerspitzen'], canonical: 'Msp.' },
  { aliases: ['prise', 'prisen'], canonical: 'Prise', plural: 'Prisen' },
  { aliases: ['päckchen', 'paeckchen', 'pck', 'pkg', 'pckg'], canonical: 'Päckchen' },
  { aliases: ['packung', 'packungen'], canonical: 'Packung', plural: 'Packungen' },
  { aliases: ['tüte', 'tüten', 'tuete', 'tueten'], canonical: 'Tüte', plural: 'Tüten' },
  { aliases: ['becher'], canonical: 'Becher' },
  { aliases: ['dose', 'dosen'], canonical: 'Dose', plural: 'Dosen' },
  { aliases: ['glas', 'gläser', 'glaeser'], canonical: 'Glas', plural: 'Gläser' },
  { aliases: ['flasche', 'flaschen'], canonical: 'Flasche', plural: 'Flaschen' },
  { aliases: ['bund'], canonical: 'Bund' },
  { aliases: ['zweig', 'zweige'], canonical: 'Zweig', plural: 'Zweige' },
  { aliases: ['blatt', 'blätter', 'blaetter'], canonical: 'Blatt', plural: 'Blätter' },
  { aliases: ['scheibe', 'scheiben'], canonical: 'Scheibe', plural: 'Scheiben' },
  { aliases: ['stück', 'stueck', 'stk'], canonical: 'Stück' },
  { aliases: ['zehe', 'zehen'], canonical: 'Zehe', plural: 'Zehen' },
  { aliases: ['knolle', 'knollen'], canonical: 'Knolle', plural: 'Knollen' },
  { aliases: ['tasse', 'tassen'], canonical: 'Tasse', plural: 'Tassen' },
  { aliases: ['handvoll'], canonical: 'Handvoll' },
  { aliases: ['würfel', 'wuerfel'], canonical: 'Würfel' },
  { aliases: ['stange', 'stangen'], canonical: 'Stange', plural: 'Stangen' },
  { aliases: ['kopf', 'köpfe', 'koepfe'], canonical: 'Kopf', plural: 'Köpfe' },
  { aliases: ['kugel', 'kugeln'], canonical: 'Kugel', plural: 'Kugeln' },
];

const UNIT_LOOKUP = new Map<string, { canonical: string; plural?: string; keepRawPlural: boolean }>();
for (const entry of GERMAN_UNITS) {
  for (const alias of entry.aliases) {
    UNIT_LOOKUP.set(alias, {
      canonical: entry.canonical,
      plural: entry.plural,
      keepRawPlural: Boolean(
        entry.plural && alias === entry.plural.toLowerCase(),
      ),
    });
  }
}

function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function parseLeadingQuantity(input: string): { quantity: number; rest: string } | null {
  // Keine Mengenbereiche wie "2-3" oder "2–3" verfälschen -> als Freitext erhalten
  if (/^\d+(?:[.,]\d+)?\s*[-–—]\s*\d+/.test(input)) {
    return null;
  }

  // 1) Gemischter Bruch mit ASCII-Bruch: "1 1/2 ..."
  const mixedAscii = input.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (mixedAscii) {
    const whole = Number(mixedAscii[1]);
    const num = Number(mixedAscii[2]);
    const den = Number(mixedAscii[3]);
    if (den > 0) {
      return {
        quantity: roundQuantity(whole + num / den),
        rest: input.slice(mixedAscii[0].length),
      };
    }
  }

  // 2) Gemischter Bruch mit Unicode-Bruch: "1½ ..." oder "1 ½ ..."
  const mixedUnicode = input.match(/^(\d+)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/);
  if (mixedUnicode) {
    const whole = Number(mixedUnicode[1]);
    const frac = UNICODE_FRACTIONS[mixedUnicode[2]];
    if (frac !== undefined) {
      return {
        quantity: roundQuantity(whole + frac),
        rest: input.slice(mixedUnicode[0].length),
      };
    }
  }

  // 3) Reiner ASCII-Bruch: "1/2 ..."
  const asciiFraction = input.match(/^(\d+)\s*\/\s*(\d+)(?=\s|$|[a-zA-ZäöüÄÖÜß])/);
  if (asciiFraction) {
    const num = Number(asciiFraction[1]);
    const den = Number(asciiFraction[2]);
    if (den > 0) {
      return {
        quantity: roundQuantity(num / den),
        rest: input.slice(asciiFraction[0].length),
      };
    }
  }

  // 4) Reiner Unicode-Bruch: "½ ..."
  const unicodeFraction = input.match(/^([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/);
  if (unicodeFraction) {
    const frac = UNICODE_FRACTIONS[unicodeFraction[1]];
    if (frac !== undefined) {
      return {
        quantity: roundQuantity(frac),
        rest: input.slice(unicodeFraction[0].length),
      };
    }
  }

  // 5) Dezimal- oder Ganzzahl: "400", "1,5", "1.5"
  const numeric = input.match(/^(\d+(?:[.,]\d+)?)/);
  if (numeric) {
    const parsed = Number(numeric[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      return {
        quantity: roundQuantity(parsed),
        rest: input.slice(numeric[0].length),
      };
    }
  }

  return null;
}

function stripBulletPrefix(line: string): string {
  return line
    .replace(/^\s*[-•*·]+\s+/, '')
    .trim();
}

export function parseSingleIngredientLine(
  rawLine: string,
  lineNumber = 1,
): ParsedIngredientLine | null {
  const cleaned = stripBulletPrefix(rawLine);
  if (!cleaned) return null;

  const id = `parsed-${lineNumber}-${cleaned.slice(0, 16)}`;
  const qtyMatch = parseLeadingQuantity(cleaned);

  if (!qtyMatch) {
    return {
      id,
      lineNumber,
      originalText: cleaned,
      recognized: false,
      quantity: null,
      unit: '',
      name: cleaned,
    };
  }

  const afterQty = qtyMatch.rest.trimStart();
  if (!afterQty) {
    return {
      id,
      lineNumber,
      originalText: cleaned,
      recognized: false,
      quantity: null,
      unit: '',
      name: cleaned,
    };
  }

  // Erstes Wort prüfen (inkl. optionalem Punkt wie "Pck." oder "Msp.")
  const unitMatch = afterQty.match(/^([A-Za-zäöüÄÖÜß]+)\.?(?:\s+(.+))?$/);
  if (unitMatch) {
    const candidateRaw = unitMatch[1].toLocaleLowerCase('de-DE');
    const unitInfo = UNIT_LOOKUP.get(candidateRaw);
    const remainderName = (unitMatch[2] ?? '').trim();

    if (unitInfo && remainderName.length > 0) {
      const unitLabel =
        unitInfo.keepRawPlural && unitInfo.plural
          ? unitInfo.plural
          : unitInfo.canonical;

      return {
        id,
        lineNumber,
        originalText: cleaned,
        recognized: true,
        quantity: qtyMatch.quantity,
        unit: unitLabel,
        name: remainderName,
      };
    }
  }

  // Menge + Zutat ohne Einheit (z. B. "2 Eier", "3 Karotten")
  return {
    id,
    lineNumber,
    originalText: cleaned,
    recognized: true,
    quantity: qtyMatch.quantity,
    unit: '',
    name: afterQty.trim(),
  };
}

export function parseIngredientLines(rawText: string): ParsedIngredientLine[] {
  const lines = rawText.split(/\r?\n/);
  const result: ParsedIngredientLine[] = [];

  lines.forEach((line, idx) => {
    const parsed = parseSingleIngredientLine(line, idx + 1);
    if (parsed) {
      result.push(parsed);
    }
  });

  return result;
}
