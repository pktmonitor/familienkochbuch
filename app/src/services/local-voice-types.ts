import type { Recipe, RecipeDraft } from './recipe-repository';

export const LOCAL_VOICE_SETTINGS_KEY = 'local_voice_ai_settings';

export type SpeechEnginePreference = 'android-on-device' | 'whisper-cpp' | 'text-only';
export type ListeningState = 'idle' | 'starting' | 'listening' | 'speaking' | 'processing';
export type MicrophonePermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface LocalVoiceSettings {
  /** Optionales Modul: Standardmäßig deaktiviert, damit die App schlank bleibt. */
  enabled: boolean;
  /** Zeigt den Mikrofon-Shortcut im Header und Kochmodus, solange enabled === true. */
  showMicShortcut: boolean;
  /** Bevorzugte lokale Spracherkennung (Cloud ist immer ausgeschlossen). */
  preferredSpeechEngine: SpeechEnginePreference;
  /** Bevorzugte Eingabesprache für die lokale Spracherkennung. */
  locale: string;
}

export const DEFAULT_LOCAL_VOICE_SETTINGS: LocalVoiceSettings = {
  enabled: false,
  showMicShortcut: true,
  preferredSpeechEngine: 'android-on-device',
  locale: 'de-DE',
};

export interface LocalVoiceCapabilities {
  platform: 'android' | 'web';
  sdkInt: number;
  supportsOnDeviceSpeechApi: boolean;
  onDeviceSpeechAvailable: boolean;
  cloudFallbackForbidden: true;
  microphonePermission: MicrophonePermissionState;
  whisperCppBundled: boolean;
  whisperCppModelInstalled: boolean;
  liteRtLmBundled: boolean;
  liteRtLmModelInstalled: boolean;
  totalRamMb: number;
  freeStorageMb: number;
  cpuCores: number;
  supportedAbis: string[];
  estimatedLiteRtLmSuitable: boolean;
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

export type ParsedVoiceIntent =
  | {
      kind: 'pantry_add';
      rawText: string;
      items: VoiceQuantityItem[];
      source: 'deterministic-parser' | 'local-llm';
    }
  | {
      kind: 'shopping_add';
      rawText: string;
      items: VoiceQuantityItem[];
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
  generateRecipeDraft(promptText: string): Promise<VoiceRecipeDraftProposal | null>;
  explainRecipe(query: string, matchingRecipe: Recipe | null): Promise<string | null>;
}

export interface VoiceExecutionResult {
  ok: boolean;
  message: string;
  openedRecipeForm?: boolean;
  openedCookingMode?: boolean;
  openedRecipeDetail?: boolean;
}
