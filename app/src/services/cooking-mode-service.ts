import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import type { Recipe } from './recipe-repository';

export const ACTIVE_COOKING_MODE_SESSION_KEY = 'active_cooking_mode_session';

const MAX_TIMER_DURATION_MS = 24 * 60 * 60 * 1000;
const MIN_TIMER_DURATION_MS = 1000;

export type CookingModeStage = 'steps' | 'completion';
export type CookingModeStatus = 'active' | 'paused';

export interface CookingModeSession {
  version: 1;
  recipeId: string;
  recipeName: string;
  plannedItemId: string | null;
  mealLabel: string;
  servings: number;
  currentStepIndex: number;
  completedStepIndices: number[];
  status: CookingModeStatus;
  stage: CookingModeStage;
  note: string;
  cookedByMemberId: string | null;
  photoMediaId: string | null;
  startedAt: string;
  updatedAt: string;
}

export interface CookingStepDurationHint {
  key: string;
  durationMs: number;
  label: string;
  sourceText: string;
}

export interface ScaledIngredientDisplay {
  id?: string;
  name: string;
  baseQuantity: number | null;
  scaledQuantity: number | null;
  unit: string;
  formattedQuantity: string;
}

export interface WakeLockResult {
  active: boolean;
  mechanism: 'android' | 'web' | 'none';
}

interface ScreenWakeNativePlugin {
  setKeepScreenOn(options: { enabled: boolean }): Promise<{ active: boolean }>;
  isKeepScreenOn(): Promise<{ active: boolean }>;
}

const NativeScreenWake = registerPlugin<ScreenWakeNativePlugin>('ScreenWake');

function parseGermanDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function unitToMs(unitRaw: string): number {
  const lower = unitRaw.trim().toLowerCase();
  if (lower.startsWith('std') || lower.startsWith('h')) {
    return 60 * 60 * 1000;
  }
  if (lower.startsWith('min')) {
    return 60 * 1000;
  }
  return 1000;
}

export function formatTimerHintLabel(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} Std.`);
  if (mins > 0) parts.push(`${mins} Min.`);
  if (secs > 0 && hours === 0) parts.push(`${secs} Sek.`);
  return parts.join(' ') || '1 Min.';
}

/**
 * Erkennt Zeitangaben in deutschen Zubereitungsschritten,
 * z. B. "20 Minuten", "15–20 Min.", "1,5 Std.", "1 Std. 30 Min.", "45 Sek.".
 */
export function extractStepDurations(instruction: string): CookingStepDurationHint[] {
  const text = instruction.trim();
  if (!text) return [];

  const hints: CookingStepDurationHint[] = [];
  const occupiedRanges: Array<{ start: number; end: number }> = [];
  const seenDurations = new Set<number>();

  const overlaps = (start: number, end: number): boolean =>
    occupiedRanges.some(range => start < range.end && end > range.start);

  const pushHint = (start: number, end: number, rawDurationMs: number, sourceText: string) => {
    const durationMs = Math.round(rawDurationMs);
    if (durationMs < MIN_TIMER_DURATION_MS || durationMs > MAX_TIMER_DURATION_MS) {
      return;
    }
    occupiedRanges.push({ start, end });
    if (seenDurations.has(durationMs)) {
      return;
    }
    seenDurations.add(durationMs);
    hints.push({
      key: `${durationMs}-${hints.length}`,
      durationMs,
      label: formatTimerHintLabel(durationMs),
      sourceText: sourceText.trim(),
    });
  };

  // 1. Kombinierte Stunden + Minuten ("1 Std. 30 Min.", "1 Stunde und 15 Minuten", "2 h 10 min")
  const combinedRegex =
    /(\d+(?:[.,]\d+)?)\s*(?:Stunden?|Std\.?|h)(?!\p{L})(?:\s*(?:und|,|\+)?\s*)(\d+(?:[.,]\d+)?)\s*(?:Minuten?|Min\.?)(?!\p{L})/giu;
  for (const match of text.matchAll(combinedRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlaps(start, end)) continue;
    const hours = parseGermanDecimal(match[1]);
    const mins = parseGermanDecimal(match[2]);
    if (hours !== null && mins !== null) {
      pushHint(start, end, hours * 3600000 + mins * 60000, match[0]);
    }
  }

  // 2. Zeitspannen ("15-20 Minuten", "15–20 Min.", "2 bis 3 Stunden")
  // Nutzt die untere Grenze, damit der Familienkoch rechtzeitig erinnert wird.
  const rangeRegex =
    /(\d+(?:[.,]\d+)?)\s*(?:[-–—]|bis(?:\s+zu)?)\s*(\d+(?:[.,]\d+)?)\s*(Stunden?|Std\.?|Minuten?|Min\.?|Sekunden?|Sek\.?)(?!\p{L})/giu;
  for (const match of text.matchAll(rangeRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlaps(start, end)) continue;
    const minVal = parseGermanDecimal(match[1]);
    if (minVal !== null) {
      pushHint(start, end, minVal * unitToMs(match[3]), match[0]);
    }
  }

  // 3. Einzelne Zeitangaben ("20 Minuten", "1,5 Std.", "45 Sek.", "2 h", "15 min")
  const singleRegex =
    /(\d+(?:[.,]\d+)?)\s*(Stunden?|Std\.?|Minuten?|Min\.?|Sekunden?|Sek\.?|h)(?!\p{L})/giu;
  for (const match of text.matchAll(singleRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlaps(start, end)) continue;
    const val = parseGermanDecimal(match[1]);
    if (val !== null) {
      pushHint(start, end, val * unitToMs(match[2]), match[0]);
    }
  }

  return hints;
}

export function formatScaledQuantityValue(quantity: number | null): string {
  if (quantity === null || !Number.isFinite(quantity)) {
    return '';
  }
  const rounded =
    quantity >= 10
      ? Math.round(quantity * 10) / 10
      : Math.round(quantity * 100) / 100;
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

export function scaleRecipeIngredients(
  recipe: Pick<Recipe, 'default_servings' | 'ingredients'>,
  targetServings: number,
): ScaledIngredientDisplay[] {
  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 4;
  const safeTarget =
    Number.isFinite(targetServings) && targetServings > 0
      ? targetServings
      : baseServings;
  const factor = safeTarget / baseServings;

  return (recipe.ingredients ?? []).map(ing => {
    const scaledQuantity =
      typeof ing.quantity === 'number' && Number.isFinite(ing.quantity)
        ? ing.quantity * factor
        : null;
    const formattedNum = formatScaledQuantityValue(scaledQuantity);
    const unit = (ing.unit ?? '').trim();
    const formattedQuantity = formattedNum
      ? unit
        ? `${formattedNum} ${unit}`
        : formattedNum
      : unit;

    return {
      id: ing.id,
      name: ing.name,
      baseQuantity: ing.quantity ?? null,
      scaledQuantity,
      unit,
      formattedQuantity,
    };
  });
}

const GERMAN_INGREDIENT_STOPWORDS = new Set([
  'und',
  'oder',
  'mit',
  'für',
  'fuer',
  'von',
  'vom',
  'aus',
  'zum',
  'zur',
  'im',
  'in',
  'an',
  'am',
  'auf',
  'bei',
  'nach',
  'der',
  'die',
  'das',
  'den',
  'dem',
  'des',
  'ein',
  'eine',
  'einen',
  'einem',
  'einer',
  'eines',
  'etwas',
  'viel',
  'wenig',
  'ca',
  'frisch',
  'frische',
  'frischer',
  'frisches',
  'frischen',
  'klein',
  'kleine',
  'kleiner',
  'kleines',
  'groß',
  'grosse',
  'große',
  'großer',
  'großes',
  'mittelgroß',
  'mittelgroße',
  'fein',
  'feine',
  'grob',
  'gehackt',
  'gehackte',
  'gerieben',
  'geriebene',
  'geriebener',
  'geschält',
  'geschälte',
  'geschnitten',
  'geschnittene',
  'gemahlen',
  'gemahlene',
  'getrocknet',
  'getrocknete',
  'prise',
  'prisen',
  'esslöffel',
  'teelöffel',
  'stück',
  'stücke',
  'gramm',
  'kilogramm',
  'liter',
  'milliliter',
  'bund',
  'dose',
  'dosen',
  'packung',
  'päckchen',
  'tasse',
  'tassen',
  'glas',
  'gläser',
]);

function normalizeGermanTextForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokenizeNormalizedWords(normalizedText: string): string[] {
  if (!normalizedText) return [];
  return normalizedText.split(/\s+/).filter(Boolean);
}

function buildWordVariants(word: string): string[] {
  const variants = new Set<string>([word]);
  if (word === 'ei' || word === 'eier' || word === 'eiern') {
    variants.add('ei');
    variants.add('eier');
    variants.add('eiern');
  }
  if (word === 'apfel' || word === 'apfeln') {
    variants.add('apfel');
    variants.add('apfeln');
  }
  for (const suffix of ['ern', 'en', 'er', 'es', 'em', 'n', 'e', 's']) {
    if (word.length - suffix.length >= 3 && word.endsWith(suffix)) {
      variants.add(word.slice(0, -suffix.length));
    }
  }
  return Array.from(variants);
}

function doesTokenMatchInstruction(
  ingredientToken: string,
  instructionTokens: string[],
  instructionVariantSets: Set<string>[],
): boolean {
  if (GERMAN_INGREDIENT_STOPWORDS.has(ingredientToken)) {
    return false;
  }

  // Kurze Wörter (2 Zeichen wie "Ei", "Öl") nur exakt / über exakte Wortvariante prüfen,
  // um Fehlmatches wie "ei" in "schneiden" zu vermeiden.
  if (ingredientToken.length < 3) {
    if (ingredientToken.length < 2) return false;
    const tokenVariants = buildWordVariants(ingredientToken);
    return instructionVariantSets.some(set =>
      tokenVariants.some(variant => set.has(variant)),
    );
  }

  const ingredientVariants = buildWordVariants(ingredientToken);

  for (let i = 0; i < instructionTokens.length; i += 1) {
    const stepToken = instructionTokens[i];
    if (GERMAN_INGREDIENT_STOPWORDS.has(stepToken)) continue;
    const stepVariants = instructionVariantSets[i];

    for (const ingVar of ingredientVariants) {
      if (stepVariants.has(ingVar)) {
        return true;
      }
      // Zusammengesetzte deutsche Wörter (z. B. "Zwiebelwürfel" <-> "Zwiebeln", "Kartoffelscheiben" <-> "Kartoffeln")
      if (
        ingVar.length >= 4 &&
        stepToken.length >= 5 &&
        (stepToken.includes(ingVar) || ingVar.includes(stepToken))
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Ordnet einem Zubereitungsschritt alle im Text erwähnten Rezeptzutaten zu.
 */
export function matchIngredientsForStep<T extends { name: string }>(
  instruction: string,
  ingredients: ReadonlyArray<T>,
): T[] {
  const normalizedInstruction = normalizeGermanTextForMatch(instruction);
  if (!normalizedInstruction || ingredients.length === 0) {
    return [];
  }

  const instructionTokens = tokenizeNormalizedWords(normalizedInstruction);
  const instructionVariantSets = instructionTokens.map(
    token => new Set(buildWordVariants(token)),
  );
  const paddedInstruction = ` ${normalizedInstruction} `;

  return ingredients.filter(ing => {
    const coreRaw = ing.name.split('(')[0].split(',')[0].trim() || ing.name;
    const normalizedCore = normalizeGermanTextForMatch(coreRaw);
    if (!normalizedCore) return false;

    if (
      normalizedCore.length >= 2 &&
      paddedInstruction.includes(` ${normalizedCore} `)
    ) {
      return true;
    }

    const ingredientTokens = tokenizeNormalizedWords(normalizedCore).filter(
      token => !GERMAN_INGREDIENT_STOPWORDS.has(token),
    );
    if (ingredientTokens.length === 0) {
      return false;
    }

    return ingredientTokens.some(token =>
      doesTokenMatchInstruction(token, instructionTokens, instructionVariantSets),
    );
  });
}

function parseSessionPayload(rawJson: string): CookingModeSession | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<CookingModeSession> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.recipeId !== 'string' || !parsed.recipeId.trim()) {
      return null;
    }
    const servings =
      typeof parsed.servings === 'number' &&
      Number.isFinite(parsed.servings) &&
      parsed.servings > 0
        ? parsed.servings
        : 4;
    const currentStepIndex =
      typeof parsed.currentStepIndex === 'number' &&
      Number.isInteger(parsed.currentStepIndex) &&
      parsed.currentStepIndex >= 0
        ? parsed.currentStepIndex
        : 0;
    const completedStepIndices = Array.isArray(parsed.completedStepIndices)
      ? Array.from(
          new Set(
            parsed.completedStepIndices.filter(
              (idx): idx is number => Number.isInteger(idx) && idx >= 0,
            ),
          ),
        ).sort((a, b) => a - b)
      : [];

    return {
      version: 1,
      recipeId: parsed.recipeId.trim(),
      recipeName: typeof parsed.recipeName === 'string' ? parsed.recipeName : '',
      plannedItemId:
        typeof parsed.plannedItemId === 'string' && parsed.plannedItemId.trim()
          ? parsed.plannedItemId.trim()
          : null,
      mealLabel: typeof parsed.mealLabel === 'string' ? parsed.mealLabel : '',
      servings,
      currentStepIndex,
      completedStepIndices,
      status: parsed.status === 'paused' ? 'paused' : 'active',
      stage: parsed.stage === 'completion' ? 'completion' : 'steps',
      note: typeof parsed.note === 'string' ? parsed.note : '',
      cookedByMemberId:
        typeof parsed.cookedByMemberId === 'string' && parsed.cookedByMemberId.trim()
          ? parsed.cookedByMemberId.trim()
          : null,
      photoMediaId:
        typeof parsed.photoMediaId === 'string' && parsed.photoMediaId.trim()
          ? parsed.photoMediaId.trim()
          : null,
      startedAt:
        typeof parsed.startedAt === 'string' && parsed.startedAt
          ? parsed.startedAt
          : new Date().toISOString(),
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export class CookingModeService {
  private static instance: CookingModeService;
  private readonly database = DatabaseService.getInstance();

  private constructor() {}

  public static getInstance(): CookingModeService {
    if (!CookingModeService.instance) {
      CookingModeService.instance = new CookingModeService();
    }
    return CookingModeService.instance;
  }

  private async resolveDb(dbOverride?: ISQLiteDBConnection): Promise<ISQLiteDBConnection> {
    if (dbOverride) return dbOverride;
    return this.database.getDatabase();
  }

  public async loadSession(
    dbOverride?: ISQLiteDBConnection,
  ): Promise<CookingModeSession | null> {
    const db = await this.resolveDb(dbOverride);
    const result = await db.query(
      'SELECT value_json FROM app_settings WHERE key = ? LIMIT 1',
      [ACTIVE_COOKING_MODE_SESSION_KEY],
    );
    const row = (result.values ?? [])[0] as { value_json?: string } | undefined;
    if (!row?.value_json) {
      return null;
    }
    return parseSessionPayload(row.value_json);
  }

  public async saveSession(
    session: CookingModeSession,
    dbOverride?: ISQLiteDBConnection,
  ): Promise<CookingModeSession> {
    const db = await this.resolveDb(dbOverride);
    const now = new Date().toISOString();
    const normalized: CookingModeSession = {
      ...session,
      version: 1,
      recipeId: session.recipeId.trim(),
      plannedItemId: session.plannedItemId?.trim() || null,
      servings:
        Number.isFinite(session.servings) && session.servings > 0
          ? session.servings
          : 4,
      currentStepIndex: Math.max(0, Math.trunc(session.currentStepIndex)),
      completedStepIndices: Array.from(
        new Set(
          session.completedStepIndices.filter(
            idx => Number.isInteger(idx) && idx >= 0,
          ),
        ),
      ).sort((a, b) => a - b),
      note: session.note ?? '',
      cookedByMemberId: session.cookedByMemberId?.trim() || null,
      photoMediaId: session.photoMediaId?.trim() || null,
      startedAt: session.startedAt || now,
      updatedAt: now,
    };

    await db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
      [ACTIVE_COOKING_MODE_SESSION_KEY, JSON.stringify(normalized), now],
      false,
    );

    return normalized;
  }

  public async clearSession(dbOverride?: ISQLiteDBConnection): Promise<void> {
    const db = await this.resolveDb(dbOverride);
    await db.run(
      'DELETE FROM app_settings WHERE key = ?',
      [ACTIVE_COOKING_MODE_SESSION_KEY],
      false,
    );
  }
}

type WebWakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
};

export class CookingWakeLockBridge {
  private static webSentinel: WebWakeLockSentinelLike | null = null;
  private static active = false;

  public static isActive(): boolean {
    return this.active;
  }

  public static async setKeepScreenOn(enabled: boolean): Promise<WakeLockResult> {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      try {
        const res = await NativeScreenWake.setKeepScreenOn({ enabled });
        this.active = Boolean(res?.active ?? enabled);
        return { active: this.active, mechanism: 'android' };
      } catch {
        this.active = false;
        return { active: false, mechanism: 'none' };
      }
    }

    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
      const wakeLockApi = (
        navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WebWakeLockSentinelLike> };
        }
      ).wakeLock;

      if (!enabled) {
        if (this.webSentinel) {
          try {
            await this.webSentinel.release();
          } catch {
            // Ignorieren, falls Sentinel bereits freigegeben wurde.
          }
          this.webSentinel = null;
        }
        this.active = false;
        return { active: false, mechanism: 'web' };
      }

      if (wakeLockApi && typeof wakeLockApi.request === 'function') {
        try {
          if (this.webSentinel && !this.webSentinel.released) {
            this.active = true;
            return { active: true, mechanism: 'web' };
          }
          const sentinel = await wakeLockApi.request('screen');
          sentinel.addEventListener?.('release', () => {
            if (this.webSentinel === sentinel) {
              this.webSentinel = null;
              this.active = false;
            }
          });
          this.webSentinel = sentinel;
          this.active = true;
          return { active: true, mechanism: 'web' };
        } catch {
          this.webSentinel = null;
          this.active = false;
          return { active: false, mechanism: 'none' };
        }
      }
    }

    this.active = false;
    return { active: false, mechanism: 'none' };
  }
}
