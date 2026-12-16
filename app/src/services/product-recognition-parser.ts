import type {
  BarcodeValidationResult,
  OcrFieldConfidence,
  OpenFoodFactsProductResult,
  ParsedNetQuantity,
  ParsedPackagingOcrResult,
  ProductNutriments,
  SupportedBarcodeFormat,
} from './product-recognition-types';

export const OPEN_FOOD_FACTS_ATTRIBUTION = 'Open Food Facts (ODbL / DbCL)';
export const OPEN_FOOD_FACTS_LICENSE_NOTE =
  'Produktdaten: Open Food Facts (Open Database License ODbL / DbCL 1.0) · Produktfotos: CC BY-SA';

const UNIT_CANONICAL_MAP: Record<string, string> = {
  g: 'g',
  gr: 'g',
  gramm: 'g',
  gram: 'g',
  kg: 'kg',
  kilogramm: 'kg',
  kilo: 'kg',
  ml: 'ml',
  milliliter: 'ml',
  cl: 'cl',
  l: 'l',
  lt: 'l',
  ltr: 'l',
  liter: 'l',
  st: 'Stück',
  stk: 'Stück',
  'stk.': 'Stück',
  stück: 'Stück',
  stueck: 'Stück',
  pcs: 'Stück',
  ei: 'Stück',
  eier: 'Stück',
  pkg: 'Packung',
  pck: 'Packung',
  pack: 'Packung',
  packung: 'Packung',
  packungen: 'Packung',
  beutel: 'Beutel',
  dose: 'Dose',
  dosen: 'Dose',
  glas: 'Glas',
  gläser: 'Glas',
  fl: 'Flasche',
  flasche: 'Flasche',
  flaschen: 'Flasche',
  becher: 'Becher',
  tafel: 'Tafel',
  tafeln: 'Tafel',
  bund: 'Bund',
};

const ALLERGEN_DE_MAP: Record<string, string> = {
  gluten: 'Glutenhaltiges Getreide',
  milk: 'Milch / Laktose',
  eggs: 'Eier',
  nuts: 'Schalenfrüchte / Nüsse',
  peanuts: 'Erdnüsse',
  soybeans: 'Soja',
  fish: 'Fisch',
  crustaceans: 'Krebstiere',
  molluscs: 'Weichtiere',
  celery: 'Sellerie',
  mustard: 'Senf',
  'sesame-seeds': 'Sesam',
  lupin: 'Lupinen',
  'sulphur-dioxide-and-sulphites': 'Schwefeldioxid / Sulfite',
};

export function normalizeBarcodeDigits(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, '');
}

export function computeEanUpcCheckDigit(digitsWithoutCheck: string): number | null {
  if (!/^\d+$/.test(digitsWithoutCheck)) return null;
  let sum = 0;
  for (let i = 0; i < digitsWithoutCheck.length; i += 1) {
    const posFromRight = digitsWithoutCheck.length - 1 - i;
    const digit = Number(digitsWithoutCheck[posFromRight]);
    const weight = i % 2 === 0 ? 3 : 1;
    sum += digit * weight;
  }
  return (10 - (sum % 10)) % 10;
}

export function verifyEanUpcChecksum(digits: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
    return false;
  }
  const body = digits.slice(0, -1);
  const check = Number(digits[digits.length - 1]);
  return computeEanUpcCheckDigit(body) === check;
}

/**
 * Expandiert einen 8-stelligen UPC-E (mit Systemziffer 0/1 und Prüfziffer) in 12-stelligen UPC-A.
 */
export function expandUpcEToUpcA(upcE8: string): string | null {
  if (!/^[01]\d{7}$/.test(upcE8)) return null;
  const numberSystem = upcE8[0];
  const d1 = upcE8[1];
  const d2 = upcE8[2];
  const d3 = upcE8[3];
  const d4 = upcE8[4];
  const d5 = upcE8[5];
  const d6 = upcE8[6];
  const checkDigit = upcE8[7];

  let manufacturer = '';
  let item = '';

  if (d6 === '0' || d6 === '1' || d6 === '2') {
    manufacturer = `${d1}${d2}${d6}00`;
    item = `00${d3}${d4}${d5}`;
  } else if (d6 === '3') {
    manufacturer = `${d1}${d2}${d3}00`;
    item = `000${d4}${d5}`;
  } else if (d6 === '4') {
    manufacturer = `${d1}${d2}${d3}${d4}0`;
    item = `0000${d5}`;
  } else {
    manufacturer = `${d1}${d2}${d3}${d4}${d5}`;
    item = `0000${d6}`;
  }

  return `${numberSystem}${manufacturer}${item}${checkDigit}`;
}

export function extractGtinFromTextOrQr(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const compactDigits = normalizeBarcodeDigits(trimmed);
  if (/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(compactDigits)) {
    if (compactDigits.length === 14 && compactDigits.startsWith('0')) {
      return compactDigits.slice(1);
    }
    return compactDigits;
  }

  // GS1 Digital Link z. B. https://id.gs1.org/01/04008400402222
  const gs1LinkMatch = trimmed.match(/\/01\/(\d{13,14})(?:[/?#]|$)/);
  if (gs1LinkMatch) {
    const gtin = gs1LinkMatch[1];
    return gtin.length === 14 && gtin.startsWith('0') ? gtin.slice(1) : gtin;
  }

  // GS1 AI (01) in QR- oder GS1-Strings
  const gs1AiMatch = trimmed.match(/(?:\(01\)|\b01)(\d{14})/);
  if (gs1AiMatch) {
    const gtin = gs1AiMatch[1];
    return gtin.startsWith('0') ? gtin.slice(1) : gtin;
  }

  // Query-Parameter ean=... / gtin=... / code=...
  const queryMatch = trimmed.match(/(?:ean|gtin|barcode|code)=(\d{8}|\d{12}|\d{13}|\d{14})/i);
  if (queryMatch) {
    const gtin = queryMatch[1];
    return gtin.length === 14 && gtin.startsWith('0') ? gtin.slice(1) : gtin;
  }

  // Fallback: eindeutige 13-, 12- oder 8-stellige Produktnummer am Ende einer URL
  const urlTailMatch = trimmed.match(/\/(\d{13}|\d{12}|\d{8})(?:[/?#]|$)/);
  if (urlTailMatch) {
    return urlTailMatch[1];
  }

  return '';
}

export function areEquivalentBarcodes(a: string, b: string): boolean {
  const normA = normalizeBarcodeDigits(a);
  const normB = normalizeBarcodeDigits(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // UPC-A (12 Ziffern) entspricht EAN-13 mit führender 0
  if (normA.length === 12 && normB.length === 13 && `0${normA}` === normB) {
    return true;
  }
  if (normB.length === 12 && normA.length === 13 && `0${normB}` === normA) {
    return true;
  }

  // UPC-E (8 Ziffern) ↔ UPC-A / EAN-13
  if (normA.length === 8 && (normA.startsWith('0') || normA.startsWith('1'))) {
    const expanded = expandUpcEToUpcA(normA);
    if (expanded && (expanded === normB || `0${expanded}` === normB)) {
      return true;
    }
  }
  if (normB.length === 8 && (normB.startsWith('0') || normB.startsWith('1'))) {
    const expanded = expandUpcEToUpcA(normB);
    if (expanded && (expanded === normA || `0${expanded}` === normA)) {
      return true;
    }
  }

  return false;
}

export function parseAndValidateBarcode(
  rawValue: string,
  formatHint: SupportedBarcodeFormat = 'UNKNOWN',
): BarcodeValidationResult {
  const trimmed = rawValue.trim();
  const isPairingQrCode = /^fkpair:\/\//i.test(trimmed);

  if (isPairingQrCode) {
    return {
      rawValue: trimmed,
      normalizedBarcode: '',
      extractedGtin: '',
      format: 'QR_CODE',
      isGtin: false,
      checksumValid: null,
      isPairingQrCode: true,
      displayLabel: 'Gerätekopplungs-QR',
      warning:
        'Dies ist ein QR-Code zum Koppeln eines Familiengeräts (WLAN-Sync). Bitte nutze dafür „Familien-Sync“ und hier einen Produkt-Barcode oder Produkt-QR.',
    };
  }

  const compactDigits = normalizeBarcodeDigits(trimmed);
  const isNumericOnly = /^\d+$/.test(compactDigits);

  let format: SupportedBarcodeFormat = formatHint;
  if (format === 'UNKNOWN' && isNumericOnly) {
    if (compactDigits.length === 13) format = 'EAN_13';
    else if (compactDigits.length === 12) format = 'UPC_A';
    else if (compactDigits.length === 8) format = 'EAN_8';
  }

  if (format === 'QR_CODE' || (!isNumericOnly && trimmed.length > 0)) {
    const extractedGtin = extractGtinFromTextOrQr(trimmed);
    const checksumValid = extractedGtin ? verifyEanUpcChecksum(extractedGtin) : null;
    return {
      rawValue: trimmed,
      normalizedBarcode: extractedGtin || trimmed,
      extractedGtin,
      format: format === 'UNKNOWN' ? 'QR_CODE' : format,
      isGtin: Boolean(extractedGtin),
      checksumValid,
      isPairingQrCode: false,
      displayLabel: extractedGtin ? `QR-Code (GTIN ${extractedGtin})` : 'QR-Code',
      warning: extractedGtin
        ? checksumValid === false
          ? 'Die aus dem QR-Code gelesene Produktnummer hat eine ungewöhnliche Prüfziffer. Bitte prüfen.'
          : null
        : 'QR-Code erkannt (ohne GTIN-Produktnummer). Name kann direkt manuell vervollständigt werden.',
    };
  }

  if (!isNumericOnly) {
    return {
      rawValue: trimmed,
      normalizedBarcode: trimmed,
      extractedGtin: '',
      format,
      isGtin: false,
      checksumValid: null,
      isPairingQrCode: false,
      displayLabel: 'Unbekannt',
      warning: trimmed ? 'Bitte eine gültige Barcode-Nummer (8, 12 oder 13 Ziffern) eingeben.' : null,
    };
  }

  let checksumValid: boolean | null = null;
  let displayLabel: string = format;
  if (format === 'UPC_E') {
    displayLabel = 'UPC-E';
    if (compactDigits.length === 8) {
      const expanded = expandUpcEToUpcA(compactDigits);
      checksumValid = expanded ? verifyEanUpcChecksum(expanded) : false;
    } else {
      checksumValid = null;
    }
  } else if (format === 'EAN_8' || compactDigits.length === 8) {
    format = formatHint === 'UPC_E' ? 'UPC_E' : 'EAN_8';
    displayLabel = format === 'UPC_E' ? 'UPC-E' : 'EAN-8';
    checksumValid = verifyEanUpcChecksum(compactDigits);
  } else if (format === 'UPC_A' || compactDigits.length === 12) {
    format = 'UPC_A';
    displayLabel = 'UPC-A';
    checksumValid = verifyEanUpcChecksum(compactDigits);
  } else if (format === 'EAN_13' || compactDigits.length === 13) {
    format = 'EAN_13';
    displayLabel = 'EAN-13';
    checksumValid = verifyEanUpcChecksum(compactDigits);
  } else if (compactDigits.length === 14) {
    displayLabel = 'GTIN-14';
    checksumValid = verifyEanUpcChecksum(compactDigits);
  } else {
    displayLabel = `Code (${compactDigits.length} Ziffern)`;
    checksumValid = false;
  }

  const normalizedBarcode =
    compactDigits.length === 14 && compactDigits.startsWith('0')
      ? compactDigits.slice(1)
      : compactDigits;

  return {
    rawValue: trimmed,
    normalizedBarcode,
    extractedGtin: checksumValid ? normalizedBarcode : compactDigits,
    format,
    isGtin: [8, 12, 13, 14].includes(compactDigits.length),
    checksumValid,
    isPairingQrCode: false,
    displayLabel,
    warning:
      checksumValid === false
        ? 'Prüfziffer des Barcodes wirkt ungültig – bitte Ziffern kurz kontrollieren.'
        : null,
  };
}

export function normalizeProductUnit(rawUnit: string): string {
  const key = rawUnit.trim().toLowerCase();
  if (!key) return '';
  return UNIT_CANONICAL_MAP[key] ?? rawUnit.trim();
}

function parseLocaleNumber(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  const val = Number.parseFloat(normalized);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 1000) / 1000 : null;
}

export function parseNetQuantityText(rawText: string): ParsedNetQuantity {
  const text = rawText.trim();
  if (!text) {
    return {
      quantity: null,
      unit: '',
      packCount: null,
      unitQuantity: null,
      netQuantityText: '',
    };
  }

  // Multipack z. B. "6 x 250 ml", "4x100g", "6 × 0,5 l"
  const multiMatch = text.match(
    /\b(\d{1,3})\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(kg|kilogramm|g|gr|gramm|l|lt|ltr|liter|ml|milliliter|cl|st(?:ück|k\.?)?|pcs|packung|dose|flasche|becher)\b/i,
  );
  if (multiMatch) {
    const packCount = Number.parseInt(multiMatch[1], 10);
    const unitQty = parseLocaleNumber(multiMatch[2]);
    let unit = normalizeProductUnit(multiMatch[3]);
    let normalizedUnitQty = unitQty;
    if (unit === 'cl' && normalizedUnitQty !== null) {
      normalizedUnitQty = Math.round(normalizedUnitQty * 10 * 1000) / 1000;
      unit = 'ml';
    }
    if (packCount > 0 && normalizedUnitQty !== null) {
      const total = Math.round(packCount * normalizedUnitQty * 1000) / 1000;
      return {
        quantity: total,
        unit,
        packCount,
        unitQuantity: normalizedUnitQty,
        netQuantityText: `${packCount} × ${normalizedUnitQty} ${unit}`,
      };
    }
  }

  // Einfache Angabe z. B. "500 g", "1,5 kg", "750ml e", "12 Stück"
  const singleMatch = text.match(
    /\b(\d+(?:[.,]\d+)?)\s*(kg|kilogramm|g|gr|gramm|l|lt|ltr|liter|ml|milliliter|cl|st(?:ück|k\.?)?|pcs|eier|packung(?:en)?|beutel|dose(?:n)?|glas|gläser|flasche(?:n)?|becher|tafel(?:n)?|bund)\b(?:\s*e\b)?/i,
  );
  if (singleMatch) {
    let quantity = parseLocaleNumber(singleMatch[1]);
    let unit = normalizeProductUnit(singleMatch[2]);
    if (unit === 'cl' && quantity !== null) {
      quantity = Math.round(quantity * 10 * 1000) / 1000;
      unit = 'ml';
    }
    if (quantity !== null && unit) {
      return {
        quantity,
        unit,
        packCount: 1,
        unitQuantity: quantity,
        netQuantityText: `${quantity} ${unit}`,
      };
    }
  }

  return {
    quantity: null,
    unit: '',
    packCount: null,
    unitQuantity: null,
    netQuantityText: '',
  };
}

function buildValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseBestBeforeFromText(lines: string[]): {
  bestBeforeDate: string | null;
  bestBeforeRaw: string;
  confidence: OcrFieldConfidence;
} {
  const sortedCandidates = [...lines].sort((a, b) => {
    const score = (line: string) =>
      /(mhd|mindestens haltbar|haltbar bis|verbrauchen bis|best before|exp|bb)/i.test(line) ? 1 : 0;
    return score(b) - score(a);
  });

  for (const line of sortedCandidates) {
    const hasKeyword = /(mhd|mindestens haltbar|haltbar bis|verbrauchen bis|best before|exp|bb)/i.test(
      line,
    );

    // YYYY-MM-DD
    const isoMatch = line.match(/\b(20\d{2})[-./](\d{1,2})[-./](\d{1,2})\b/);
    if (isoMatch) {
      const iso = buildValidIsoDate(
        Number.parseInt(isoMatch[1], 10),
        Number.parseInt(isoMatch[2], 10),
        Number.parseInt(isoMatch[3], 10),
      );
      if (iso) {
        return {
          bestBeforeDate: iso,
          bestBeforeRaw: isoMatch[0],
          confidence: hasKeyword ? 'high' : 'medium',
        };
      }
    }

    // DD.MM.YYYY oder DD.MM.YY
    const dmyMatch = line.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
    if (dmyMatch) {
      const day = Number.parseInt(dmyMatch[1], 10);
      const month = Number.parseInt(dmyMatch[2], 10);
      let year = Number.parseInt(dmyMatch[3], 10);
      if (dmyMatch[3].length === 2) {
        year += 2000;
      }
      const iso = buildValidIsoDate(year, month, day);
      if (iso) {
        return {
          bestBeforeDate: iso,
          bestBeforeRaw: dmyMatch[0],
          confidence: hasKeyword ? 'high' : 'medium',
        };
      }
    }

    // MM/YYYY oder MM.YYYY (Ende des Monats, nur wenn plausibel >= 2020)
    const myMatch = line.match(/\b(0?[1-9]|1[0-2])[./-](20[2-9]\d)\b/);
    if (myMatch) {
      const month = Number.parseInt(myMatch[1], 10);
      const year = Number.parseInt(myMatch[2], 10);
      const iso = buildValidIsoDate(year, month, lastDayOfMonth(year, month));
      if (iso) {
        return {
          bestBeforeDate: iso,
          bestBeforeRaw: myMatch[0],
          confidence: hasKeyword ? 'medium' : 'low',
        };
      }
    }
  }

  return {
    bestBeforeDate: null,
    bestBeforeRaw: '',
    confidence: 'low',
  };
}

const OCR_NOISE_PATTERNS: RegExp[] = [
  /^(zutaten|ingredients|nährwert|naehrwert|nutrition|allergen|hinweis|aufbewahrung|lagerung|kühl|mindestens haltbar|mhd|verbrauchen|best before|hergestellt|vertrieb|abgefüllt)/i,
  /\b(kcal|kj|pro\s*100\s*g|pro\s*100\s*ml|davon\s+gesättigte|kohlenhydrate|ballaststoffe|eiweiß|protein)\b/i,
  /\b(www\.|https?:\/\/|@)\b/i,
  /^\d{8,14}$/,
  /^[\d\s.,:%/+-]+$/,
  /^\s*[0-9]+°C\b/i,
];

const GENERIC_CATEGORY_ONLY_NAMES = new Set([
  'milch',
  'vollmilch',
  'h-milch',
  'hafermilch',
  'joghurt',
  'käse',
  'butter',
  'mehl',
  'zucker',
  'salz',
  'pasta',
  'nudeln',
  'reis',
  'öl',
  'olivenöl',
  'wasser',
  'saft',
  'tomaten',
  'schokolade',
  'kaffee',
  'tee',
]);

function isLikelyOcrNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 2) return true;
  if (trimmed.length > 90) return true;
  return OCR_NOISE_PATTERNS.some(re => re.test(trimmed));
}

function cleanProductTitleCandidate(line: string): string {
  return line
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|gramm|l|liter|ml|cl|st(?:ück|k\.?)?)\b(?:\s*e\b)?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-–•·\s]+|[-–•·\s]+$/g, '')
    .trim();
}

export function parsePackagingOcrText(
  rawText: string,
  providedLines?: string[],
): ParsedPackagingOcrResult {
  const normalizedRaw = rawText.replace(/\r\n/g, '\n').trim();
  const lines = (
    providedLines && providedLines.length > 0
      ? providedLines
      : normalizedRaw.split('\n')
  )
    .map(l => l.trim())
    .filter(Boolean);

  const warnings: string[] = [];

  // 1. Zutatenblock extrahieren
  let ingredientsText = '';
  const ingMatch = normalizedRaw.match(
    /(?:^|\n)\s*(?:zutaten|ingredients)\s*:?\s*([\s\S]+?)(?=\n\s*(?:allergen|kann spuren|nährwert|naehrwert|nutrition|durchschnittliche|mindestens|mhd|kühl|aufbewahrung|hergestellt|vertrieb)|$)/i,
  );
  if (ingMatch) {
    ingredientsText = ingMatch[1]
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // 2. Nettofüllmenge & Einheit
  let netQuantity: ParsedNetQuantity = {
    quantity: null,
    unit: '',
    packCount: null,
    unitQuantity: null,
    netQuantityText: '',
  };
  for (const line of lines) {
    if (/pro\s*100\s*(?:g|ml)/i.test(line)) continue;
    const candidate = parseNetQuantityText(line);
    if (candidate.quantity !== null && candidate.unit) {
      netQuantity = candidate;
      break;
    }
  }

  // 3. Mindesthaltbarkeitsdatum
  const mhd = parseBestBeforeFromText(lines);

  // 4. Hersteller / Marke
  let brand = '';
  let brandConfidence: OcrFieldConfidence = 'low';
  const brandPrefixMatch = normalizedRaw.match(
    /(?:hersteller|hergestellt\s+für|hergestellt\s+von|vertrieb|marke|brand)\s*:?\s*([^\n]{2,60})/i,
  );
  if (brandPrefixMatch) {
    brand = brandPrefixMatch[1].trim().replace(/[.,;]+$/, '');
    brandConfidence = 'high';
  } else {
    const companyLine = lines.find(
      line =>
        /\b(gmbh|ag|kg|ohg|se|ug|co\.?\s*kg)\b/i.test(line) &&
        !/allergen|zutaten/i.test(line),
    );
    if (companyLine) {
      brand = companyLine.replace(/\s{2,}/g, ' ').trim();
      brandConfidence = 'medium';
    }
  }

  // 5. Produktname bestimmen (niemals sichereres Ergebnis vortäuschen als tatsächlich lesbar)
  const titleCandidates = lines
    .filter(line => !isLikelyOcrNoiseLine(line))
    .filter(line => !brand || line.toLowerCase() !== brand.toLowerCase())
    .map(cleanProductTitleCandidate)
    .filter(cleaned => cleaned.length >= 2);

  let name = '';
  let nameConfidence: OcrFieldConfidence = 'low';

  if (titleCandidates.length > 0) {
    // Bevorzuge Zeilen mit typischer Produktbezeichnung (nicht rein all-caps Kurzlabel, aber auch erste Zeile gewichten)
    const scored = titleCandidates.map((cand, idx) => {
      let score = Math.max(0, 10 - idx * 2);
      const wordCount = cand.split(/\s+/).length;
      if (wordCount >= 1 && wordCount <= 5) score += 4;
      if (/[a-zäöüß]/.test(cand)) score += 2;
      if (/\d/.test(cand) && wordCount === 1) score -= 4;
      if (/^(bio|original|klassik|classic|fresh|neu)$/i.test(cand)) score -= 5;
      return { cand, score };
    });
    scored.sort((a, b) => b.score - a.score);
    name = scored[0].cand;

    const lowerName = name.toLowerCase();
    const isGenericOnly = GENERIC_CATEGORY_ONLY_NAMES.has(lowerName);
    if (isGenericOnly && !brand) {
      nameConfidence = 'low';
      warnings.push(
        `Im Text wurde nur ein allgemeiner Begriff („${name}“) ohne Hersteller erkannt – kein konkretes Markenprodukt verifiziert.`,
      );
    } else if (name.length >= 4 && scored[0].score >= 12) {
      nameConfidence = brand ? 'high' : 'medium';
    } else {
      nameConfidence = 'medium';
    }
  } else {
    warnings.push(
      'Aus dem Verpackungsfoto konnte kein eindeutiger Produktname gelesen werden. Bitte Produktname manuell eingeben.',
    );
  }

  warnings.push(
    'Erkannter Verpackungstext ist ein automatisch erzeugter Vorschlag – bitte Produktname, Menge und MHD vor dem Speichern prüfen.',
  );

  return {
    rawText: normalizedRaw,
    name,
    nameConfidence,
    brand,
    brandConfidence,
    quantity: netQuantity.quantity,
    unit: netQuantity.unit,
    netQuantityText: netQuantity.netQuantityText,
    packCount: netQuantity.packCount,
    unitQuantity: netQuantity.unitQuantity,
    bestBeforeDate: mhd.bestBeforeDate,
    bestBeforeRaw: mhd.bestBeforeRaw,
    bestBeforeConfidence: mhd.confidence,
    ingredientsText,
    warnings,
  };
}

function toFiniteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      return Math.round(parsed * 100) / 100;
    }
  }
  return null;
}

function formatAllergenTag(rawTag: string): string {
  const clean = rawTag.replace(/^[a-z]{2}:/i, '').trim().toLowerCase();
  if (!clean) return '';
  if (ALLERGEN_DE_MAP[clean]) return ALLERGEN_DE_MAP[clean];
  return clean.replace(/-/g, ' ');
}

function formatCategoryString(rawCategories: unknown, rawTags: unknown): string {
  if (typeof rawCategories === 'string' && rawCategories.trim()) {
    const parts = rawCategories
      .split(',')
      .map(p => p.replace(/^[a-z]{2}:/i, '').trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts.slice(0, 2).join(', ');
    }
  }
  if (Array.isArray(rawTags)) {
    const tags = rawTags
      .map(t => String(t).replace(/^[a-z]{2}:/i, '').replace(/-/g, ' ').trim())
      .filter(Boolean);
    if (tags.length > 0) {
      return tags.slice(0, 2).join(', ');
    }
  }
  return '';
}

export function mapOpenFoodFactsV3Response(
  rawJsonOrObj: string | Record<string, unknown>,
  requestedBarcode: string,
): OpenFoodFactsProductResult {
  const cleanBarcode = normalizeBarcodeDigits(requestedBarcode);
  let parsed: Record<string, unknown>;
  if (typeof rawJsonOrObj === 'string') {
    try {
      parsed = JSON.parse(rawJsonOrObj) as Record<string, unknown>;
    } catch {
      return {
        barcode: cleanBarcode,
        found: false,
        name: '',
        brand: '',
        category: '',
        quantity: null,
        unit: '',
        netQuantityText: '',
        ingredientsText: '',
        allergens: [],
        nutriments: {},
        imageUrl: '',
        sourceAttribution: OPEN_FOOD_FACTS_ATTRIBUTION,
        sourceLicense: OPEN_FOOD_FACTS_LICENSE_NOTE,
        externalProductUrl: `https://world.openfoodfacts.org/product/${cleanBarcode}`,
      };
    }
  } else {
    parsed = rawJsonOrObj;
  }

  const product =
    parsed.product && typeof parsed.product === 'object'
      ? (parsed.product as Record<string, unknown>)
      : null;

  const statusRaw = parsed.status;
  const resultObj =
    parsed.result && typeof parsed.result === 'object'
      ? (parsed.result as Record<string, unknown>)
      : null;
  const isFailure = statusRaw === 0 || statusRaw === 'failure' || resultObj?.id === 'product_not_found';

  if (!product || isFailure) {
    return {
      barcode: cleanBarcode,
      found: false,
      name: '',
      brand: '',
      category: '',
      quantity: null,
      unit: '',
      netQuantityText: '',
      ingredientsText: '',
      allergens: [],
      nutriments: {},
      imageUrl: '',
      sourceAttribution: OPEN_FOOD_FACTS_ATTRIBUTION,
      sourceLicense: OPEN_FOOD_FACTS_LICENSE_NOTE,
      externalProductUrl: `https://world.openfoodfacts.org/product/${cleanBarcode}`,
    };
  }

  const name = String(
    product.product_name_de ||
      product.product_name ||
      product.generic_name_de ||
      product.generic_name ||
      '',
  ).trim();
  const brand = String(product.brands || '')
    .split(',')[0]
    .trim();
  const category = formatCategoryString(product.categories, product.categories_tags);
  const netQtyRaw = String(product.quantity || '').trim();
  const parsedQty = parseNetQuantityText(netQtyRaw);

  const ingredientsText = String(
    product.ingredients_text_de || product.ingredients_text || '',
  ).trim();

  const allergenTags = Array.isArray(product.allergens_tags)
    ? product.allergens_tags.map(t => formatAllergenTag(String(t))).filter(Boolean)
    : [];
  const allergens = [...new Set(allergenTags)];

  const rawNutriments =
    product.nutriments && typeof product.nutriments === 'object'
      ? (product.nutriments as Record<string, unknown>)
      : {};

  const nutriments: ProductNutriments = {
    energy_kcal_100g: toFiniteNumberOrNull(rawNutriments['energy-kcal_100g']),
    energy_kj_100g: toFiniteNumberOrNull(rawNutriments['energy-kj_100g']),
    fat_100g: toFiniteNumberOrNull(rawNutriments.fat_100g),
    saturated_fat_100g: toFiniteNumberOrNull(rawNutriments['saturated-fat_100g']),
    carbohydrates_100g: toFiniteNumberOrNull(rawNutriments.carbohydrates_100g),
    sugars_100g: toFiniteNumberOrNull(rawNutriments.sugars_100g),
    fiber_100g: toFiniteNumberOrNull(rawNutriments.fiber_100g),
    proteins_100g: toFiniteNumberOrNull(rawNutriments.proteins_100g),
    salt_100g: toFiniteNumberOrNull(rawNutriments.salt_100g),
    nutrition_grade:
      typeof product.nutrition_grades === 'string' && product.nutrition_grades.trim()
        ? product.nutrition_grades.trim().toUpperCase()
        : undefined,
  };

  const rawImg = String(
    product.image_front_small_url || product.image_front_url || '',
  ).trim();
  let imageUrl = '';
  if (rawImg) {
    try {
      const u = new URL(rawImg);
      if (
        u.protocol === 'https:' &&
        (u.hostname === 'images.openfoodfacts.org' || u.hostname === 'world.openfoodfacts.org')
      ) {
        imageUrl = u.toString();
      }
    } catch {
      imageUrl = '';
    }
  }

  const productCode = normalizeBarcodeDigits(String(product.code || cleanBarcode)) || cleanBarcode;

  return {
    barcode: productCode,
    found: Boolean(name || brand || ingredientsText || category || parsedQty.quantity !== null),
    name,
    brand,
    category,
    quantity: parsedQty.quantity,
    unit: parsedQty.unit,
    netQuantityText: parsedQty.netQuantityText || netQtyRaw,
    ingredientsText,
    allergens,
    nutriments,
    imageUrl,
    sourceAttribution: OPEN_FOOD_FACTS_ATTRIBUTION,
    sourceLicense: OPEN_FOOD_FACTS_LICENSE_NOTE,
    externalProductUrl: `https://world.openfoodfacts.org/product/${productCode}`,
  };
}
