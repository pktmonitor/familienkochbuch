import type {
  ParsedVoiceIntent,
  VoiceQuantityItem,
  VoiceRecipeDraftProposal,
  VoiceRecipeMatchCandidate,
} from './local-voice-types';
import { normalizePantryName } from './pantry-repository';
import type { Recipe } from './recipe-repository';
import { DEFAULT_SHOPPING_CATEGORIES } from './shopping-types';

const MAX_COMMAND_LENGTH = 1000;
const MIN_TIMER_MS = 1000;
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

const GERMAN_NUMBERS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  einem: 1,
  einer: 1,
  eins: 1,
  einhalb: 0.5,
  halber: 0.5,
  halbe: 0.5,
  halbes: 0.5,
  anderthalb: 1.5,
  eineinhalb: 1.5,
  zwei: 2,
  zwo: 2,
  drei: 3,
  vier: 4,
  fuenf: 5,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwoelf: 12,
  zwölf: 12,
  dreizehn: 13,
  vierzehn: 14,
  fuenfzehn: 15,
  fünfzehn: 15,
  sechzehn: 16,
  siebzehn: 17,
  achtzehn: 18,
  neunzehn: 19,
  zwanzig: 20,
  dreissig: 30,
  dreißig: 30,
  vierzig: 40,
  fuenfzig: 50,
  fünfzig: 50,
  sechzig: 60,
  hundert: 100,
};

const KNOWN_UNIT_MAP: Record<string, string> = {
  liter: 'l',
  ltr: 'l',
  l: 'l',
  milliliter: 'ml',
  ml: 'ml',
  kilogramm: 'kg',
  kilo: 'kg',
  kg: 'kg',
  gramm: 'g',
  gr: 'g',
  g: 'g',
  stueck: 'Stück',
  stück: 'Stück',
  stk: 'Stück',
  packung: 'Packung',
  packungen: 'Packung',
  paeckchen: 'Päckchen',
  päckchen: 'Päckchen',
  becher: 'Becher',
  dose: 'Dose',
  dosen: 'Dose',
  flasche: 'Flasche',
  flaschen: 'Flasche',
  glas: 'Glas',
  glaeser: 'Glas',
  gläser: 'Glas',
  bund: 'Bund',
  tuete: 'Tüte',
  tüte: 'Tüte',
  el: 'EL',
  essloeffel: 'EL',
  esslöffel: 'EL',
  tl: 'TL',
  teeloeffel: 'TL',
  teelöffel: 'TL',
  prise: 'Prise',
  prisen: 'Prise',
  zehe: 'Zehe',
  zehen: 'Zehe',
  scheibe: 'Scheibe',
  scheiben: 'Scheibe',
  kugel: 'Kugel',
  kugeln: 'Kugel',
};

const CATEGORY_HINTS: Array<{ category: (typeof DEFAULT_SHOPPING_CATEGORIES)[number]; words: string[] }> = [
  { category: 'Milchprodukte', words: ['milch', 'butter', 'kaese', 'käse', 'sahne', 'joghurt', 'quark', 'schmand', 'mozzarella', 'ei', 'eier'] },
  { category: 'Obst und Gemüse', words: ['kartoffel', 'tomate', 'zwiebel', 'knoblauch', 'apfel', 'banane', 'salat', 'gurke', 'karotte', 'moehre', 'möhre', 'paprika', 'zitrone', 'brokkoli'] },
  { category: 'Backwaren', words: ['brot', 'broetchen', 'brötchen', 'mehl', 'toast', 'baguette', 'hefe', 'semmel'] },
  { category: 'Fleisch und Fisch', words: ['haehnchen', 'hähnchen', 'huhn', 'rind', 'schwein', 'hack', 'lachs', 'fisch', 'wurst', 'schinken', 'speck'] },
  { category: 'Getränke', words: ['wasser', 'saft', 'kaffee', 'tee', 'cola', 'limo', 'wein', 'bier'] },
  { category: 'Tiefkühlprodukte', words: ['tiefkuehl', 'tiefkühl', 'tk', 'eiscreme', 'spinat'] },
  { category: 'Konserven und Trockenprodukte', words: ['nudel', 'pasta', 'reis', 'linse', 'bohne', 'dose', 'tomatenmark', 'zucker', 'salz', 'oel', 'öl', 'essig'] },
  { category: 'Haushaltsartikel', words: ['kuechenrolle', 'küchenrolle', 'toilettenpapier', 'spuelmittel', 'spülmittel', 'waschmittel', 'muellbeutel', 'müllbeutel', 'seife'] },
];

export function sanitizeVoiceInputText(raw: string): string {
  const withoutControls = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutControls.slice(0, MAX_COMMAND_LENGTH);
}

export function suggestShoppingCategory(itemName: string): string {
  const norm = normalizePantryName(itemName);
  for (const hint of CATEGORY_HINTS) {
    if (hint.words.some(word => norm.includes(normalizePantryName(word)))) {
      return hint.category;
    }
  }
  return 'Sonstiges';
}

function capitalizeWord(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function parseGermanNumberToken(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/,/, '.');
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  if (clean in GERMAN_NUMBERS) {
    return GERMAN_NUMBERS[clean];
  }
  return null;
}

function parseItemPhrase(rawPhrase: string): VoiceQuantityItem | null {
  let phrase = rawPhrase
    .trim()
    .replace(/^[„"']+|[„"']+$/g, '')
    .replace(/^(?:noch|bitte|auch|mal)\s+/i, '')
    .trim();

  if (!phrase) return null;

  // Muster: "ein halbes Kilo Kartoffeln" / "ein halber Liter Milch"
  const halfMatch = phrase.match(/^ein\s+halb(?:e|es|er)?\s+([A-Za-zÄÖÜäöüß]+)\s+(.+)$/i);
  if (halfMatch) {
    const unitRaw = halfMatch[1].toLowerCase();
    const mappedUnit = KNOWN_UNIT_MAP[unitRaw];
    if (mappedUnit) {
      const name = capitalizeWord(halfMatch[2].replace(/^(?:an|von)\s+/i, ''));
      if (name) {
        return {
          name,
          quantity: 0.5,
          unit: mappedUnit,
          categorySuggestion: suggestShoppingCategory(name),
        };
      }
    }
  }

  const parts = phrase.split(/\s+/);
  let quantity: number | null = null;
  let unit = '';
  let nameStart = 0;

  const firstNum = parseGermanNumberToken(parts[0] ?? '');
  if (firstNum !== null && parts.length >= 2) {
    quantity = firstNum;
    nameStart = 1;

    const secondLower = (parts[1] ?? '').toLowerCase().replace(/[.,;:!?]+$/, '');
    const mappedUnit = KNOWN_UNIT_MAP[secondLower];
    if (mappedUnit && parts.length >= 3) {
      unit = mappedUnit;
      nameStart = 2;
    } else if (mappedUnit && parts.length === 2) {
      // z.B. "eine Packung" ohne Produktnamen ignorieren
      unit = '';
      nameStart = 1;
    } else {
      unit = 'Stück';
    }
  }

  let name = parts.slice(nameStart).join(' ').replace(/^(?:an|von)\s+/i, '').trim();
  name = name.replace(/[.!?,;:]+$/, '').trim();
  if (!name) return null;

  // Artikel am Anfang ohne Menge entfernen (z. B. "die Milch")
  if (quantity === null) {
    name = name.replace(/^(?:der|die|das|den|dem)\s+/i, '').trim();
  }
  if (!name) return null;

  return {
    name: capitalizeWord(name),
    quantity,
    unit,
    categorySuggestion: suggestShoppingCategory(name),
  };
}

function splitItemList(rawList: string): VoiceQuantityItem[] {
  const cleaned = rawList
    .replace(/[.!?]+$/g, '')
    .trim();
  if (!cleaned) return [];

  const tokens = cleaned
    .split(/\s*,\s*|\s+und\s+|\s+sowie\s+/i)
    .map(part => part.trim())
    .filter(Boolean);

  const items: VoiceQuantityItem[] = [];
  for (const token of tokens) {
    const parsed = parseItemPhrase(token);
    if (parsed) {
      items.push(parsed);
    }
  }
  return items;
}

function extractTimerDurationMs(text: string): { durationMs: number | null; remainder: string } {
  let totalMs = 0;
  let remainder = text;

  const consumeUnit = (
    regex: RegExp,
    factorMs: number,
  ) => {
    remainder = remainder.replace(regex, (_match, rawNum: string) => {
      const val = parseGermanNumberToken(rawNum);
      if (val !== null) {
        totalMs += Math.round(val * factorMs);
      }
      return ' ';
    });
  };

  consumeUnit(
    /(\d+(?:[.,]\d+)?|ein(?:e|en|halb)?|anderthalb|eineinhalb|zwei|drei|vier|f[uü]nf|sechs|sieben|acht|neun|zehn|elf|zw[oö]lf)\s*(?:stunden?|std\.?|h)\b/gi,
    60 * 60 * 1000,
  );
  consumeUnit(
    /(\d+(?:[.,]\d+)?|ein(?:e|en|halb)?|anderthalb|eineinhalb|zwei|drei|vier|f[uü]nf|sechs|sieben|acht|neun|zehn|elf|zw[oö]lf|f[uü]nfzehn|zwanzig|drei[ßs]ig|vierzig|f[uü]nfzig|sechzig)\s*(?:minuten?|min\.?)\b/gi,
    60 * 1000,
  );
  consumeUnit(
    /(\d+(?:[.,]\d+)?|ein(?:e|en)?|zwei|drei|vier|f[uü]nf|zehn|f[uü]nfzehn|zwanzig|drei[ßs]ig|vierzig|f[uü]nfzig)\s*(?:sekunden?|sek\.?|sec\.?)\b/gi,
    1000,
  );

  if (totalMs === 0) {
    return { durationMs: null, remainder: text };
  }
  return { durationMs: totalMs, remainder: remainder.replace(/\s+/g, ' ').trim() };
}

function extractServingsFromRecipeText(text: string): number {
  const match = text.match(
    /f[uü]r\s+(\d+|ein(?:e|en)?|zwei|drei|vier|f[uü]nf|sechs|sieben|acht|neun|zehn|zw[oö]lf)\s*(?:personen?|portionen?|leute)/i,
  );
  if (!match) return 4;
  const parsed = parseGermanNumberToken(match[1]);
  if (!parsed) return 4;
  return Math.min(24, Math.max(1, Math.round(parsed)));
}

function extractMentionedIngredientsFromText(text: string): string[] {
  const withMatch = text.match(/\bmit\s+(.+?)(?:\s+f[uü]r\s+\S+\s*(?:personen?|portionen?|leute)|[.!?]|$)/i);
  if (!withMatch) return [];
  return withMatch[1]
    .split(/\s*,\s*|\s+und\s+/i)
    .map(part =>
      part
        .trim()
        .replace(/^(?:viel|etwas|frische[nrs]?|leckere[nrs]?|einfache[nrs]?)\s+/i, '')
        .trim(),
    )
    .filter(part => part.length >= 2)
    .map(capitalizeWord);
}

function extractRecipeTitleFromDictation(text: string): string {
  const explicitMatch = text.match(
    /(?:erstelle|mach(?:e)?|lege?)\s+(?:mir\s+)?(?:ein\s+)?rezept\s+(?:f[uü]r|über|ueber)\s+(?:einen?\s+|eine\s+|das\s+|die\s+|den\s+)?(.+?)(?:\s+mit\s+|\s+f[uü]r\s+\S+\s*(?:personen?|portionen?|leute)|[.!?]|$)/i,
  );
  if (explicitMatch?.[1]) {
    return capitalizeWord(
      explicitMatch[1]
        .replace(/^(?:einfach(?:e|en|es|er)|schnell(?:e|en|es|er)|lecker(?:e|en|es|er))\s+/i, '')
        .trim(),
    );
  }

  const wishMatch = text.match(
    /ich\s+(?:m[oö]chte|will|h[aä]tte\s+gern(?:e)?)\s+(?:einen?\s+|eine\s+)?(?:einfach(?:e|en|es|er)\s+|schnell(?:e|en|es|er)\s+|lecker(?:e|en|es|er)\s+)?(.+?)(?:\s+mit\s+|\s+f[uü]r\s+\S+\s*(?:personen?|portionen?|leute)|[.!?]|$)/i,
  );
  if (wishMatch?.[1]) {
    return capitalizeWord(wishMatch[1].replace(/\s+(?:kochen|machen|zubereiten|backen)$/i, '').trim());
  }

  return capitalizeWord(
    text
      .replace(/^(?:bitte\s+)?(?:rezept|ideen?)\s*(?:f[uü]r|:)?\s*/i, '')
      .replace(/[.!?]+$/g, '')
      .trim(),
  );
}

function inferRecipeCategory(title: string): string {
  const norm = normalizePantryName(title);
  if (norm.includes('suppe') || norm.includes('eintopf') || norm.includes('vorspeise') || norm.includes('bruehe')) {
    return 'Suppe / Vorspeise';
  }
  if (norm.includes('salat') || norm.includes('beilage') || norm.includes('pommes') || norm.includes('reis')) {
    return 'Beilage';
  }
  return 'Hauptgericht';
}

export function buildDeterministicRecipeDraft(rawText: string): VoiceRecipeDraftProposal {
  const clean = sanitizeVoiceInputText(rawText);
  const title = extractRecipeTitleFromDictation(clean) || 'Neuer Rezeptentwurf';
  const servings = extractServingsFromRecipeText(clean);
  const mentioned = extractMentionedIngredientsFromText(clean);
  const category = inferRecipeCategory(title);

  // Wenn das Gericht selbst eine Zutat wie "Kartoffelauflauf" nennt, als Hinweis ergänzen.
  const ingredientNames = [...mentioned];
  if (normalizePantryName(title).includes('kartoffel') && !ingredientNames.some(i => normalizePantryName(i).includes('kartoffel'))) {
    ingredientNames.unshift('Kartoffeln');
  }

  const ingredients = ingredientNames.length > 0
    ? ingredientNames.map(name => ({
        name,
        quantity: null,
        unit: '',
      }))
    : [{ name: '', quantity: null, unit: '' }];

  return {
    isDraft: true,
    aiGeneratedNotice:
      'Strukturierter Entwurf ohne installiertes lokales Sprachmodell (LiteRT-LM). Mengenangaben und Zeiten wurden bewusst nicht erfunden — bitte vor dem Speichern prüfen und ergänzen.',
    mentionedKeywords: mentioned,
    name: title,
    description: clean,
    category,
    default_servings: servings,
    preparation_minutes: 0,
    cooking_minutes: 0,
    ingredients,
    steps: [
      `Zutaten für ${title} vorbereiten und nach Bedarf abmessen.`,
      'Zubereitungsschritte vor dem Speichern ergänzen oder anpassen.',
    ],
  };
}

/**
 * Findet passende lokale Rezepte deterministisch anhand normalisierter Token.
 * Funktioniert 100 % offline ohne externes Sprachmodell.
 */
export function matchLocalRecipes(
  query: string,
  recipes: ReadonlyArray<Recipe>,
  limit = 5,
): VoiceRecipeMatchCandidate[] {
  const cleaned = normalizePantryName(
    query
      .replace(/^(?:das|die|den|der|ein|eine|einen|mein|meine|unser|unsere)\s+/i, '')
      .replace(/[.!?]+$/g, ''),
  );
  if (!cleaned) return [];

  const stopWords = new Set(['das', 'die', 'der', 'den', 'ein', 'eine', 'fuer', 'fur', 'mit', 'und', 'wie', 'ich', 'gericht', 'rezept', 'koche', 'zubereite']);
  const queryTokens = cleaned
    .split(/\s+/)
    .filter(token => token.length >= 2 && !stopWords.has(token));

  const ranked: VoiceRecipeMatchCandidate[] = [];
  for (const recipe of recipes) {
    const nameNorm = normalizePantryName(recipe.name);
    const descNorm = normalizePantryName(recipe.description ?? '');
    const catNorm = normalizePantryName(recipe.category ?? '');
    let score = 0;

    if (nameNorm === cleaned) {
      score += 100;
    } else if (nameNorm.includes(cleaned)) {
      score += 75;
    } else if (cleaned.includes(nameNorm) && nameNorm.length >= 3) {
      score += 65;
    }

    for (const token of queryTokens) {
      const stem = token.replace(/gericht$/i, '');
      if (nameNorm.includes(token)) {
        score += 35;
      } else if (stem.length >= 3 && nameNorm.includes(stem)) {
        score += 25;
      } else if (descNorm.includes(token) || (stem.length >= 3 && descNorm.includes(stem))) {
        score += 10;
      } else if (catNorm.includes(token)) {
        score += 8;
      }
    }

    if (score > 0) {
      ranked.push({
        id: recipe.id,
        name: recipe.name,
        category: recipe.category ?? '',
        score,
      });
    }
  }

  return ranked
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'))
    .slice(0, limit);
}

/**
 * Deterministischer Offline-Befehlsparser für Deutsch.
 * Erzeugt niemals SQL und schreibt niemals direkt in die Datenbank.
 */
export function parseVoiceCommand(rawInput: string): ParsedVoiceIntent {
  const rawText = sanitizeVoiceInputText(rawInput);
  if (!rawText) {
    return {
      kind: 'unknown',
      rawText: '',
      reason: 'Bitte sprich einen Befehl oder gib einen Text ein.',
    };
  }

  const lower = rawText.toLowerCase();

  // 1. Kochmodus-Steuerung (sehr kurze, eindeutige Befehle)
  if (
    /(?:n[aä]chste[rn]?\s+(?:koch)?schritt|weiter(?:er)?\s+schritt|zum\s+n[aä]chsten\s+(?:koch)?schritt)/i.test(lower)
  ) {
    return { kind: 'cooking_next_step', rawText, source: 'deterministic-parser' };
  }

  if (
    /(?:vorherige[rn]?\s+(?:koch)?schritt|schritt\s+zur[uü]ck|zur[uü]ck\s+zum\s+vorherigen\s+schritt|letzte[rn]?\s+(?:koch)?schritt)/i.test(lower)
  ) {
    return { kind: 'cooking_prev_step', rawText, source: 'deterministic-parser' };
  }

  if (/(?:schritt\s+(?:als\s+)?erledigt|diesen?\s+schritt\s+abhaken|schritt\s+fertig)/i.test(lower)) {
    return { kind: 'cooking_complete_step', rawText, source: 'deterministic-parser' };
  }

  if (/(?:kochmodus\s+pausieren|kochen\s+pausieren|pause\s+im\s+kochmodus)/i.test(lower)) {
    return { kind: 'cooking_pause', rawText, source: 'deterministic-parser' };
  }

  // 2. Timer abfragen / steuern / stellen
  if (/\b(?:timer|wecker|eieruhr|kurzzeitwecker|countdown)\b/i.test(lower)) {
    // 2a. Timer-Restlaufzeit abfragen: "Wie lange läuft der Timer noch?"
    if (/(?:wie\s+lange|restzeit|status|wann\s+(?:ist|läuft|laeuft)|l[aä]uft\s+.+noch)/i.test(lower)) {
      const cleanedQuery = rawText
        .replace(/\b(?:wie|lange|l[aä]uft|laeuft|noch|der|die|das|mein|unser|für|fuer|von|timer|wecker|eieruhr|kurzzeitwecker|countdown|status|ist|hat)\b/gi, ' ')
        .replace(/[?.!,;:]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        kind: 'timer_status',
        rawText,
        query: cleanedQuery,
        source: 'deterministic-parser',
      };
    }

    // 2b. Bestehenden Timer pausieren / fortsetzen / abbrechen
    const isPause = /\b(?:pausiere|pausier|pause|unterbrich|halte\s+.+\s*an|anhalten)\b/i.test(lower);
    const isResume = /\b(?:setze\s+.+\s*fort|fortsetzen|weiterlaufen|weiter\s+laufen|reaktiviere)\b/i.test(lower);
    const isCancel = /\b(?:brich\s+.+\s*ab|abbrechen|stoppe|stopp|beende|l[oö]sche)\b/i.test(lower);
    if (isPause || isResume || isCancel) {
      const action = isPause ? 'pause' : isResume ? 'resume' : 'cancel';
      const cleanedQuery = rawText
        .replace(/\b(?:bitte|pausiere|pausier|pause|unterbrich|halte|an|anhalten|setze|fort|fortsetzen|weiterlaufen|weiter|laufen|reaktiviere|brich|ab|abbrechen|stoppe|stopp|beende|l[oö]sche|den|der|die|das|meinen?|unseren?|für|fuer|von|zum|timer|wecker|eieruhr|kurzzeitwecker|countdown)\b/gi, ' ')
        .replace(/[?.!,;:]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        kind: 'timer_control',
        rawText,
        action,
        query: cleanedQuery,
        source: 'deterministic-parser',
      };
    }

    // 2c. Neuen Timer starten: "Stelle einen Timer auf 15 Minuten."
    const { durationMs, remainder } = extractTimerDurationMs(rawText);
    if (durationMs === null) {
      return {
        kind: 'unknown',
        rawText,
        reason: 'Bitte nenne eine Zeitdauer für den Timer, z. B. „Stelle einen Timer auf 15 Minuten.“',
      };
    }
    if (durationMs < MIN_TIMER_MS || durationMs > MAX_TIMER_MS) {
      return {
        kind: 'unknown',
        rawText,
        reason: 'Die Timer-Dauer muss zwischen 1 Sekunde und 24 Stunden liegen.',
      };
    }
    const cleanedTitle = remainder
      .replace(/\b(?:stelle|stell|starte|setze|mach|bitte|einen?|den|auf|f[uü]r|timer|wecker|eieruhr|kurzzeitwecker|countdown)\b/gi, ' ')
      .replace(/[.!?,;:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      kind: 'timer_start',
      rawText,
      title: cleanedTitle ? capitalizeWord(cleanedTitle) : 'Sprach-Timer',
      durationMs,
      source: 'deterministic-parser',
    };
  }

  // 3. Einkaufsliste: Fehlende Zutaten für Rezept / heute / morgen
  if (
    /(?:was\s+fehlt|fehlende[n]?\s+zutaten)/i.test(lower) &&
    !/(?:wochenplan|n[aä]chste\s+woche)/i.test(lower)
  ) {
    if (/\bmorgen\b/i.test(lower)) {
      return {
        kind: 'shopping_missing',
        rawText,
        scope: 'tomorrow',
        recipeQuery: '',
        source: 'deterministic-parser',
      };
    }
    if (/\bheute\b/i.test(lower)) {
      return {
        kind: 'shopping_missing',
        rawText,
        scope: 'today',
        recipeQuery: '',
        source: 'deterministic-parser',
      };
    }
    const recipeMatch = rawText.match(/(?:f[uü]r|zu|zum|beim)\s+(?:den|die|das|einen?|eine)?\s*(.+?)[.!?]*$/i);
    const recipeQuery = (recipeMatch?.[1] ?? '')
      .replace(/\b(?:noch|einkaufsliste|hinzu|hinzuf[uü]gen|setzen)\b/gi, '')
      .replace(/[.!?]+$/g, '')
      .trim();
    if (recipeQuery) {
      return {
        kind: 'shopping_missing',
        rawText,
        scope: 'recipe',
        recipeQuery,
        source: 'deterministic-parser',
      };
    }
  }

  // 3b. Einkaufsliste: "Setze Milch, Butter und Eier auf meine Einkaufsliste."
  const shoppingMatch = rawText.match(
    /^(?:bitte\s+)?(?:setze|schreibe|packe|tue|tu|f[uü]ge|nimm)\s+(.+?)\s+(?:auf|zur|zu|in)\s+(?:meine|die|unsere|der)?\s*einkaufsliste(?:\s+hinzu)?[.!?]*$/i,
  );
  if (shoppingMatch?.[1]) {
    const items = splitItemList(shoppingMatch[1]);
    if (items.length === 0) {
      return {
        kind: 'unknown',
        rawText,
        reason: 'Ich konnte keine Artikel für die Einkaufsliste erkennen.',
      };
    }
    return {
      kind: 'shopping_add',
      rawText,
      items,
      source: 'deterministic-parser',
    };
  }

  // 4. Vorrat hinzufügen: "Füge zwei Liter Milch und sechs Eier zum Vorrat hinzu."
  const pantryMatch = rawText.match(
    /^(?:bitte\s+)?(?:f[uü]ge|trage|lege|packe|buche|speichere|nehme?)\s+(.+?)\s+(?:zum|in\s+den|ins|auf\s+den|im)\s+(?:vorrat|lager|vorratskammer|k[uü]hlschrank)(?:\s+(?:hinzu|ein|dazu|auf))?[.!?]*$/i,
  );
  if (pantryMatch?.[1]) {
    const items = splitItemList(pantryMatch[1]);
    if (items.length === 0) {
      return {
        kind: 'unknown',
        rawText,
        reason: 'Ich konnte keine Artikel für den Vorrat erkennen.',
      };
    }
    return {
      kind: 'pantry_add',
      rawText,
      items,
      source: 'deterministic-parser',
    };
  }

  // 4b. Vorratsabfragen: Bestand & bald ablaufende Lebensmittel
  if (/(?:bald\s+ablaufen|l[aä]uft\s+bald\s+ab|laufen\s+bald\s+ab|bald\s+verbrauchen|muss\s+bald\s+verbraucht|ablauf(?:datum|ende)|mhd)/i.test(lower)) {
    return {
      kind: 'pantry_query',
      rawText,
      mode: 'expiring_soon',
      query: '',
      source: 'deterministic-parser',
    };
  }
  const stockLookupMatch = rawText.match(
    /(?:wie\s+viel(?:e)?|haben\s+wir\s+noch|ist\s+noch|sind\s+noch)\s+(.+?)(?:\s+(?:haben\s+wir(?:\s+noch)?|im\s+vorrat|da|vorhanden|[uü]brig))?[?.!]*$/i,
  );
  if (stockLookupMatch?.[1]) {
    const cleanedItem = stockLookupMatch[1]
      .replace(/\b(?:haben\s+wir(?:\s+noch)?|noch|im\s+vorrat|im\s+k[uü]hlschrank|da|daheim|vorhanden|[uü]brig|an|von)\b/gi, ' ')
      .replace(/[?.!,;:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanedItem.length >= 2) {
      return {
        kind: 'pantry_query',
        rawText,
        mode: 'item_lookup',
        query: cleanedItem,
        source: 'deterministic-parser',
      };
    }
  }

  // 5. Wochenplanung & Vorrats-Ideen
  if (
    /(?:schlage\s+.+(?:gerichte|abendessen|mittagessen|mahlzeiten|woche)|plane\s+.+(?:gerichte|vegetarisch|woche|abendessen|mittagessen)|n[aä]chste\s+woche|was\s+kann\s+ich\s+mit\s+(?:meinem|unserem|dem)\s+(?:aktuellen?\s+)?vorrat\s+kochen)/i.test(lower)
  ) {
    const countMatch = rawText.match(/(\d+|ein(?:e|en)?|zwei|drei|vier|f[uü]nf|sechs|sieben)\s+(?:abendessen|mittagessen|gerichte|mahlzeiten|tage|rezepte)/i);
    const parsedCount = countMatch ? parseGermanNumberToken(countMatch[1]) : null;
    const count = parsedCount ? Math.min(7, Math.max(1, Math.round(parsedCount))) : 5;
    return {
      kind: 'weekly_plan_suggest',
      rawText,
      count,
      vegetarianOnly: /vegetarisch|fleischlos|veggie/i.test(lower),
      preferPantry: /vorrat|vorhanden|daheim|aufbrauchen|verbrauchen/i.test(lower),
      nextWeek: /n[aä]chste\s+woche/i.test(lower),
      source: 'deterministic-parser',
    };
  }

  // 6. Kochmodus für ein Rezept starten: "Starte den Kochmodus für das Hähnchengericht."
  const startCookingMatch = rawText.match(
    /(?:starte|öffne|oeffne|beginne)\s+(?:bitte\s+)?(?:den\s+)?kochmodus\s+(?:f[uü]r|mit|zu|beim)\s+(.+?)[.!?]*$/i,
  );
  if (startCookingMatch?.[1]) {
    return {
      kind: 'cooking_start',
      rawText,
      query: startCookingMatch[1].trim(),
      source: 'deterministic-parser',
    };
  }

  // 7. Rezept erklären & kontextuelle Fragen:
  //    "Erkläre mir, wie ich Lasagne zubereite." / "Erkläre mir Schritt 3." / "Warum muss der Teig ruhen?"
  //    "Wie kann ich das Rezept weniger scharf machen?" / "Welche Zutaten kann ich ersetzen?"
  const explainMatch = rawText.match(
    /(?:erkl[aä]re?(?:\s+mir)?[,\s]+wie\s+(?:ich|man)\s+|wie\s+(?:koche|mache|bereite)\s+(?:ich|man)\s+)(.+?)(?:\s+(?:zubereite[nt]?|koche[nt]?|mache[nt]?|backe[nt]?))?[.!?]*$/i,
  );
  if (explainMatch?.[1]) {
    return {
      kind: 'recipe_explain',
      rawText,
      query: explainMatch[1].replace(/\s+(?:zubereite[nt]?|koche[nt]?|mache[nt]?|backe[nt]?)$/i, '').trim(),
      source: 'deterministic-parser',
    };
  }
  if (
    /(?:erkl[aä]re?\s+(?:mir\s+)?schritt\s+\d+|warum\s+muss\s+.+(?:ruhen|ziehen|kochen|backen|anbraten)|weniger\s+scharf|zutaten?\s+(?:kann\s+ich\s+)?ersetzen|ersatz\s+f[uü]r|alternative\s+f[uü]r)/i.test(lower)
  ) {
    return {
      kind: 'recipe_explain',
      rawText,
      query: rawText,
      source: 'deterministic-parser',
    };
  }

  // 8. Rezeptentwurf erstellen: "Erstelle ein Rezept für Kartoffelauflauf." / "Ich möchte einen einfachen Kartoffelauflauf mit Käse und Sahne für vier Personen."
  if (
    /(?:erstelle|mach(?:e)?|lege?)\s+(?:mir\s+)?(?:ein(?:en|e)?\s+)?rezept/i.test(lower) ||
    /(?:erstelle|mach(?:e)?|backe?|koche?)\s+mir\s+(?:einen?|eine)\s+.+(?:auflauf|suppe|pasta|salat|pfanne|gericht|kuchen|curry|eintopf)/i.test(lower) ||
    /ich\s+(?:m[oö]chte|will|h[aä]tte\s+gern(?:e)?)\s+.+(?:mit|f[uü]r|kochen|backen|zubereiten|auflauf|suppe|pasta|salat|pfanne|gericht|kuchen)/i.test(lower)
  ) {
    return {
      kind: 'recipe_create_draft',
      rawText,
      draft: buildDeterministicRecipeDraft(rawText),
      source: 'deterministic-parser',
    };
  }

  return {
    kind: 'unknown',
    rawText,
    reason:
      'Dieser Befehl wurde lokal nicht eindeutig erkannt. Versuche z. B. „Füge zwei Liter Milch zum Vorrat hinzu“, „Welche Lebensmittel laufen bald ab?“, „Was fehlt für den Kartoffelauflauf?“, „Schlage mir fünf Abendessen für nächste Woche vor“ oder „Stelle einen Timer auf 15 Minuten“.',
  };
}
