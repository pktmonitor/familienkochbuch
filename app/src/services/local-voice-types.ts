import type { Recipe, RecipeDraft } from './recipe-repository';

export const LOCAL_VOICE_SETTINGS_KEY = 'local_voice_ai_settings';

export type SpeechEnginePreference = 'android-on-device' | 'whisper-cpp' | 'text-only';
export type ListeningState = 'idle' | 'starting' | 'listening' | 'speaking' | 'processing';
export type VoiceProcessingStage = 'idle' | 'analyzing' | 'generating' | 'validating';
export type TtsSpeakingState = 'idle' | 'speaking';
export type MicrophonePermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable';
export type GermanOfflinePackStatus = 'installed' | 'missing' | 'unknown';

export interface LocalVoiceSettings {
  /** Optionales Modul: Standardmäßig deaktiviert, damit die App schlank bleibt. */
  enabled: boolean;
  /** Zeigt den Mikrofon-Shortcut im Header und Kochmodus, solange enabled === true. */
  showMicShortcut: boolean;
  /** Separat aktivierbare lokale Sprachausgabe (nur nachweislich offline verfügbare Stimmen). */
  ttsEnabled: boolean;
  /** Bevorzugte lokale Spracherkennung (Cloud ist immer ausgeschlossen). */
  preferredSpeechEngine: SpeechEnginePreference;
  /** Bevorzugte Eingabesprache für die lokale Spracherkennung. */
  locale: string;
}

export const DEFAULT_LOCAL_VOICE_SETTINGS: LocalVoiceSettings = {
  enabled: false,
  showMicShortcut: true,
  ttsEnabled: false,
  preferredSpeechEngine: 'android-on-device',
  locale: 'de-DE',
};

export interface LocalVoiceCapabilities {
  platform: 'android' | 'web';
  sdkInt: number;
  supportsOnDeviceSpeechApi: boolean;
  onDeviceSpeechAvailable: boolean;
  germanOfflinePackStatus: GermanOfflinePackStatus;
  cloudFallbackForbidden: true;
  microphonePermission: MicrophonePermissionState;
  whisperCppBundled: boolean;
  whisperCppModelInstalled: boolean;
  liteRtLmBundled: boolean;
  liteRtLmModelInstalled: boolean;
  offlineTtsAvailable: boolean;
  offlineTtsVoiceName: string;
  offlineTtsVoiceLocale: string;
  totalRamMb: number;
  freeStorageMb: number;
  cpuCores: number;
  supportedAbis: string[];
  estimatedLiteRtLmSuitable: boolean;
}

export interface OfflineTtsStatus {
  available: boolean;
  offlineVoicesCount: number;
  voiceName: string;
  voiceLocale: string;
  cloudVoicesBlocked: true;
  reason: string;
}

export interface OfflineTtsSpeakResult {
  ok: boolean;
  voiceName?: string;
  voiceLocale?: string;
  processedLocally?: true;
  errorCode?: string;
  errorMessage?: string;
}

export interface LocalTtsStateEvent {
  state: TtsSpeakingState;
}

export interface OnDeviceListenResult {
  cancelled: boolean;
  transcript: string;
  alternatives: string[];
  engine: 'android-on-device' | 'none';
  processedLocally: true;
  errorCode?: string;
  errorMessage?: string;
}

export interface LocalListeningStateEvent {
  state: ListeningState;
  partialText: string;
}

export interface VoiceQuantityItem {
  name: string;
  quantity: number | null;
  unit: string;
  categorySuggestion?: string;
  /** Optional für Vorschau-Bearbeitung und Dublettenerkennung */
  existingPantryItemId?: string | null;
  existingPantryLabel?: string;
  existingQuantity?: number | null;
  existingUnit?: string;
  existingShoppingQuantity?: number | null;
  existingShoppingUnit?: string;
  existingShoppingLabel?: string;
  addToExisting?: boolean;
  storageLocationId?: string | null;
}

export interface VoiceRecipeDraftProposal extends RecipeDraft {
  isDraft: true;
  /** Unverbindliche Mengen/Zeiten müssen immer deutlich gekennzeichnet werden. */
  aiGeneratedNotice: string;
  /** Begriffe, die explizit vom Benutzer genannt wurden. */
  mentionedKeywords: string[];
}

export interface VoiceRecipeMatchCandidate {
  id: string;
  name: string;
  category: string;
  score: number;
}

export const ALLOWED_LOCAL_AI_TOOLS = [
  'pantry_add',
  'pantry_query',
  'shopping_add',
  'shopping_missing',
  'weekly_plan_suggest',
  'timer_start',
  'timer_status',
  'timer_control',
  'recipe_create_draft',
  'recipe_explain',
  'cooking_start',
  'cooking_next_step',
  'cooking_prev_step',
  'cooking_complete_step',
  'cooking_pause',
  'unknown',
] as const;

export type AllowedLocalAiTool = (typeof ALLOWED_LOCAL_AI_TOOLS)[number];

export function isAllowedLocalAiTool(value: string): value is AllowedLocalAiTool {
  return (ALLOWED_LOCAL_AI_TOOLS as ReadonlyArray<string>).includes(value);
}

export type PantryQueryMode = 'item_lookup' | 'expiring_soon';
export type TimerControlAction = 'pause' | 'resume' | 'cancel';
export type ShoppingMissingScope = 'recipe' | 'tomorrow' | 'today';

export interface PantryQueryResultItem {
  id: string;
  name: string;
  quantityDisplay: string;
  bestBeforeDate: string | null;
  daysUntilExpiry: number | null;
  statusLabel: string;
}

export interface TimerSummaryProposalItem {
  id: string;
  title: string;
  state: 'running' | 'paused' | 'completed' | 'cancelled';
  remainingMs: number;
  remainingDisplay: string;
}

export interface WeeklyPlanSuggestionItem {
  dayOffset: number;
  dateIso: string;
  weekdayLabel: string;
  recipeId: string;
  recipeName: string;
  category: string;
  score: number;
  availableRatioLabel: string;
  reasons: string[];
  selected: boolean;
}

export interface MissingShoppingPreviewItem {
  name: string;
  requiredDisplay: string;
  availableDisplay: string;
  alreadyOnListDisplay: string;
  additionalQuantity: number | null;
  additionalUnit: string;
  category: string;
  selected: boolean;
}

export type ParsedVoiceIntent =
  | {
      kind: 'pantry_add';
      rawText: string;
      items: VoiceQuantityItem[];
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'pantry_query';
      rawText: string;
      mode: PantryQueryMode;
      query: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'shopping_add';
      rawText: string;
      items: VoiceQuantityItem[];
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'shopping_missing';
      rawText: string;
      scope: ShoppingMissingScope;
      recipeQuery: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'weekly_plan_suggest';
      rawText: string;
      count: number;
      vegetarianOnly: boolean;
      preferPantry: boolean;
      nextWeek: boolean;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'timer_start';
      rawText: string;
      title: string;
      durationMs: number;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'timer_status';
      rawText: string;
      query: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'timer_control';
      rawText: string;
      action: TimerControlAction;
      query: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'recipe_create_draft';
      rawText: string;
      draft: VoiceRecipeDraftProposal;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'recipe_explain';
      rawText: string;
      query: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'cooking_start';
      rawText: string;
      query: string;
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'cooking_next_step';
      rawText: string;
      source: 'deterministic-parser';
    }
  | {
      kind: 'cooking_prev_step';
      rawText: string;
      source: 'deterministic-parser';
    }
  | {
      kind: 'cooking_complete_step';
      rawText: string;
      source: 'deterministic-parser';
    }
  | {
      kind: 'cooking_pause';
      rawText: string;
      source: 'deterministic-parser';
    }
  | {
      kind: 'unknown';
      rawText: string;
      reason: string;
    };

export interface VoiceActionProposal {
  id: string;
  intent: ParsedVoiceIntent;
  title: string;
  summary: string;
  requiresConfirmation: boolean;
  warnings: string[];
  matchedRecipes: VoiceRecipeMatchCandidate[];
  selectedRecipe: Recipe | null;
  llmExplanation?: string | null;
  pantryResults?: PantryQueryResultItem[];
  missingShoppingItems?: MissingShoppingPreviewItem[];
  weeklySuggestions?: WeeklyPlanSuggestionItem[];
  timerItems?: TimerSummaryProposalItem[];
}

export interface LocalModelSpec {
  id: string;
  name: string;
  runtime: 'android-on-device-speech' | 'whisper-cpp' | 'litert-lm';
  diskSizeLabel: string;
  ramRequirementLabel: string;
  accelerationLabel: string;
  licenseLabel: string;
  statusLabel: string;
  notes: string;
}

/**
 * Saubere Schnittstelle für die bestehende Einkaufsliste.
 * Verwendet bewusst KEINE separate oder parallele Einkaufslisten-Datenbank.
 */
export interface VoiceShoppingAdapter {
  isAvailable(): boolean;
  addApprovedItems(
    items: ReadonlyArray<{
      name: string;
      quantity: number | null;
      unit: string;
      category?: string;
      note?: string;
    }>,
  ): Promise<{ addedCount: number; updatedCount: number }>;
}

/**
 * Optionale Schnittstelle für ein späteres lokales Sprachmodell (z. B. LiteRT-LM).
 * Darf ausschließlich lokal auf dem Gerät arbeiten — niemals über Cloud-APIs.
 */
export interface LocalLlmBackend {
  readonly id: string;
  readonly displayName: string;
  readonly isLocalOnly: true;
  isAvailable(): boolean;
  generateRecipeDraft(
    promptText: string,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<VoiceRecipeDraftProposal | null>;
  explainRecipe(
    query: string,
    matchingRecipe: Recipe | null,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<string | null>;
  interpretCommand?(
    rawText: string,
    recipes: ReadonlyArray<Recipe>,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<ParsedVoiceIntent | null>;
}

export interface VoiceExecutionResult {
  ok: boolean;
  message: string;
  openedRecipeForm?: boolean;
  openedCookingMode?: boolean;
  openedRecipeDetail?: boolean;
}
