import type { PluginListenerHandle } from '@capacitor/core';
import {
  addLocalLlmDownloadProgressListener,
  addLocalLlmStatusListener,
  addLocalLlmTokenListener,
  cancelLocalLlmDownload,
  cancelLocalLlmGeneration,
  closeLocalLlm,
  createWebFallbackLlmStatus,
  deleteLocalLlmModel,
  downloadLocalLlmModel,
  generateLocalLlm,
  getLocalLlmStatus,
  initializeLocalLlm,
  installLocalLlmModel,
  testLocalLlmModel,
  type LocalLlmCancelDownloadOptions,
  type LocalLlmDownloadOptions,
  type LocalLlmDownloadProgressEvent,
  type LocalLlmGenerateOptions,
  type LocalLlmGenerateResult,
  type LocalLlmRuntimeStatus,
  type LocalLlmTestResult,
  type LocalLlmTokenEvent,
} from './local-llm-plugin';
import {
  isAllowedLocalAiTool,
  type LocalLlmBackend,
  type ParsedVoiceIntent,
  type VoiceQuantityItem,
  type VoiceRecipeDraftProposal,
} from './local-voice-types';
import type { Recipe } from './recipe-repository';
import { makeUuid } from './uuid';

export interface LocalLlmBridgeAdapter {
  getStatus(): Promise<LocalLlmRuntimeStatus>;
  downloadModel(options?: LocalLlmDownloadOptions): Promise<LocalLlmRuntimeStatus>;
  cancelDownload(options?: LocalLlmCancelDownloadOptions): Promise<LocalLlmRuntimeStatus>;
  installModel(): Promise<LocalLlmRuntimeStatus>;
  deleteModel(): Promise<LocalLlmRuntimeStatus>;
  testModel(): Promise<LocalLlmTestResult>;
  initializeModel(options?: {
    modelFileName?: string;
    preferGpu?: boolean;
  }): Promise<LocalLlmRuntimeStatus>;
  generate(options: LocalLlmGenerateOptions): Promise<LocalLlmGenerateResult>;
  cancelGeneration(): Promise<void>;
  closeModel(): Promise<LocalLlmRuntimeStatus>;
  addStatusListener(
    callback: (status: LocalLlmRuntimeStatus) => void,
  ): Promise<PluginListenerHandle | null>;
  addTokenListener(
    callback: (event: LocalLlmTokenEvent) => void,
  ): Promise<PluginListenerHandle | null>;
  addDownloadProgressListener(
    callback: (event: LocalLlmDownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle | null>;
}

const DEFAULT_BRIDGE_ADAPTER: LocalLlmBridgeAdapter = {
  getStatus: getLocalLlmStatus,
  downloadModel: downloadLocalLlmModel,
  cancelDownload: cancelLocalLlmDownload,
  installModel: installLocalLlmModel,
  deleteModel: deleteLocalLlmModel,
  testModel: testLocalLlmModel,
  initializeModel: initializeLocalLlm,
  generate: generateLocalLlm,
  cancelGeneration: cancelLocalLlmGeneration,
  closeModel: closeLocalLlm,
  addStatusListener: addLocalLlmStatusListener,
  addTokenListener: addLocalLlmTokenListener,
  addDownloadProgressListener: addLocalLlmDownloadProgressListener,
};

const RECIPE_DRAFT_SYSTEM_PROMPT = [
  'Du bist ein deutscher Kochbuch-Assistent und arbeitest vollständig offline.',
  'Antworte AUSSCHLIESSLICH mit einem gültigen JSON-Objekt ohne Markdown-Blöcke und ohne zusätzlichen Text.',
  'Erfinde keine gefährlichen Zubereitungshinweise und halte Zutatenmengen realistisch.',
  'Verwende exakt dieses JSON-Schema:',
  '{"name":"...","description":"...","category":"Hauptgericht|Suppe / Vorspeise|Beilage","default_servings":4,"preparation_minutes":15,"cooking_minutes":30,"ingredients":[{"name":"...","quantity":500,"unit":"g"}],"steps":["..."]}',
].join('\n');

const EXPLAIN_RECIPE_SYSTEM_PROMPT = [
  'Du bist ein deutscher Kochbuch-Assistent und arbeitest vollständig offline.',
  'Erkläre kurz, klar und alltagstauglich auf Deutsch.',
  'Keine Gedankenblöcke (<think>), kein SQL, kein JSON, keine Erfindungen über nicht genannte Allergene.',
].join('\n');

const INTENT_ROUTER_SYSTEM_PROMPT = [
  'Du bist ein deutscher Sprachbefehl-Parser für ein lokales Familienkochbuch (komplett offline).',
  'Wandle den Satz des Benutzers in GENAU EIN gültiges JSON-Objekt um (kein Markdown, kein Fließtext, kein SQL).',
  'Erlaubte Werte für "kind" (strikte Allowlist): "pantry_add", "pantry_query", "shopping_add", "shopping_missing", "weekly_plan_suggest", "timer_start", "timer_status", "timer_control", "recipe_create_draft", "recipe_explain", "cooking_start", "unknown".',
  'Formate:',
  '- {"kind":"pantry_add","items":[{"name":"...","quantity":2,"unit":"l"}]}',
  '- {"kind":"pantry_query","mode":"item_lookup|expiring_soon","query":"..."}',
  '- {"kind":"shopping_add","items":[{"name":"...","quantity":1,"unit":"Stück"}]}',
  '- {"kind":"shopping_missing","scope":"recipe|today|tomorrow","recipeQuery":"..."}',
  '- {"kind":"weekly_plan_suggest","count":5,"vegetarianOnly":false,"preferPantry":true,"nextWeek":true}',
  '- {"kind":"timer_start","title":"...","durationSeconds":600}',
  '- {"kind":"timer_status","query":"..."}',
  '- {"kind":"timer_control","action":"pause|resume|cancel","query":"..."}',
  '- {"kind":"recipe_create_draft","name":"...","description":"...","category":"Hauptgericht|Suppe / Vorspeise|Beilage","default_servings":4,"preparation_minutes":15,"cooking_minutes":30,"ingredients":[{"name":"...","quantity":500,"unit":"g"}],"steps":["..."]}',
  '- {"kind":"recipe_explain","query":"..."}',
  '- {"kind":"cooking_start","query":"..."}',
  '- {"kind":"unknown","reason":"..."}',
].join('\n');

/**
 * Entfernt optionale Qwen3-<think>-Blöcke und Markdown-Codefences aus einer Modellantwort.
 */
export function stripModelReasoningAndFences(rawText: string): string {
  return String(rawText ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
}

/**
 * Parst und validiert ein KI-generiertes Rezept-JSON streng gegen das Familienkochbuch-Rezeptmodell.
 * Gibt null zurück, sobald Pflichtfelder fehlen oder ungültige Werte vorliegen.
 */
export function parseAndValidateRecipeDraftJson(
  rawText: string,
  fallbackPrompt: string,
  modelLabel = 'Qwen3-1.7B',
): VoiceRecipeDraftProposal | null {
  const cleaned = stripModelReasoningAndFences(rawText);
  if (!cleaned) return null;

  let jsonCandidate = cleaned;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    jsonCandidate = cleaned.slice(firstBrace, lastBrace + 1);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
  if (!name) return null;

  const description =
    typeof obj.description === 'string'
      ? obj.description.trim().slice(0, 500)
      : fallbackPrompt.trim().slice(0, 500);

  const rawCategory = typeof obj.category === 'string' ? obj.category.trim() : '';
  const category =
    rawCategory === 'Suppe / Vorspeise' || rawCategory === 'Beilage' || rawCategory === 'Hauptgericht'
      ? rawCategory
      : 'Hauptgericht';

  const rawServings = Number(obj.default_servings);
  const default_servings =
    Number.isFinite(rawServings) && rawServings >= 1
      ? Math.min(24, Math.round(rawServings))
      : 4;

  const rawPrep = Number(obj.preparation_minutes);
  const preparation_minutes =
    Number.isFinite(rawPrep) && rawPrep >= 0 ? Math.min(480, Math.round(rawPrep)) : 0;

  const rawCook = Number(obj.cooking_minutes);
  const cooking_minutes =
    Number.isFinite(rawCook) && rawCook >= 0 ? Math.min(720, Math.round(rawCook)) : 0;

  const rawIngredients = Array.isArray(obj.ingredients) ? obj.ingredients : [];
  const ingredients = rawIngredients
    .map(entry => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
      const item = entry as Record<string, unknown>;
      const ingName = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
      if (!ingName) return null;

      let quantity: number | null = null;
      if (item.quantity !== null && item.quantity !== undefined && item.quantity !== '') {
        const parsedQty = Number(item.quantity);
        if (Number.isFinite(parsedQty) && parsedQty >= 0 && parsedQty <= 100000) {
          quantity = Math.round(parsedQty * 1000) / 1000;
        }
      }

      const unit = typeof item.unit === 'string' ? item.unit.trim().slice(0, 32) : '';
      return { name: ingName, quantity, unit };
    })
    .filter((i): i is { name: string; quantity: number | null; unit: string } => i !== null)
    .slice(0, 60);

  if (ingredients.length === 0) return null;

  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps = rawSteps
    .map(step => (typeof step === 'string' ? step.trim().slice(0, 600) : ''))
    .filter(step => step.length >= 3)
    .slice(0, 30);

  if (steps.length === 0) return null;

  return {
    isDraft: true,
    aiGeneratedNotice: `Lokal erstellt mit ${modelLabel} (LiteRT-LM, offline). Mengen, Zeiten und Schritte vor dem Speichern prüfen.`,
    mentionedKeywords: ingredients.map(i => i.name).slice(0, 12),
    name,
    description,
    category,
    default_servings,
    preparation_minutes,
    cooking_minutes,
    ingredients,
    steps,
  };
}

function validateLlmQuantityItems(raw: unknown): VoiceQuantityItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(entry => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
      if (!name) return null;
      let quantity: number | null = null;
      if (item.quantity !== null && item.quantity !== undefined && item.quantity !== '') {
        const parsedQty = Number(item.quantity);
        if (Number.isFinite(parsedQty) && parsedQty >= 0 && parsedQty <= 100000) {
          quantity = Math.round(parsedQty * 1000) / 1000;
        }
      }
      const unit = typeof item.unit === 'string' ? item.unit.trim().slice(0, 32) : '';
      return { name, quantity, unit };
    })
    .filter((entry): entry is VoiceQuantityItem => entry !== null)
    .slice(0, 40);
}

/**
 * Validiert eine strukturierte LLM-Intent-Antwort streng gegen die erlaubten App-Aktionen.
 * Führt niemals rohen Text oder SQL aus; ungültige Antworten ergeben null.
 */
export function parseAndValidateInterpretedIntentJson(
  rawText: string,
  originalPrompt: string,
  modelLabel = 'Qwen3-1.7B',
): ParsedVoiceIntent | null {
  const cleaned = stripModelReasoningAndFences(rawText);
  if (!cleaned) return null;

  let jsonCandidate = cleaned;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    jsonCandidate = cleaned.slice(firstBrace, lastBrace + 1);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const kind = typeof obj.kind === 'string' ? obj.kind.trim() : '';

  // Strikte Allowlist-Prüfung: unbekannte Tools / freie Methoden / SQL-Befehle sofort verwerfen.
  if (!isAllowedLocalAiTool(kind)) {
    return null;
  }

  switch (kind) {
    case 'pantry_add': {
      const items = validateLlmQuantityItems(obj.items);
      if (items.length === 0) return null;
      return { kind: 'pantry_add', rawText: originalPrompt, items, source: 'local-llm' };
    }
    case 'pantry_query': {
      const mode = obj.mode === 'expiring_soon' ? 'expiring_soon' : 'item_lookup';
      const query =
        typeof obj.query === 'string' ? obj.query.trim().slice(0, 120) : '';
      if (mode === 'item_lookup' && !query) return null;
      return { kind: 'pantry_query', rawText: originalPrompt, mode, query, source: 'local-llm' };
    }
    case 'shopping_add': {
      const items = validateLlmQuantityItems(obj.items);
      if (items.length === 0) return null;
      return { kind: 'shopping_add', rawText: originalPrompt, items, source: 'local-llm' };
    }
    case 'shopping_missing': {
      const scope =
        obj.scope === 'today' || obj.scope === 'tomorrow' || obj.scope === 'recipe'
          ? obj.scope
          : 'recipe';
      const recipeQuery =
        typeof obj.recipeQuery === 'string' ? obj.recipeQuery.trim().slice(0, 120) : '';
      if (scope === 'recipe' && !recipeQuery) return null;
      return {
        kind: 'shopping_missing',
        rawText: originalPrompt,
        scope,
        recipeQuery,
        source: 'local-llm',
      };
    }
    case 'weekly_plan_suggest': {
      const rawCount = Number(obj.count);
      const count =
        Number.isFinite(rawCount) && rawCount >= 1
          ? Math.min(7, Math.round(rawCount))
          : 5;
      return {
        kind: 'weekly_plan_suggest',
        rawText: originalPrompt,
        count,
        vegetarianOnly: Boolean(obj.vegetarianOnly),
        preferPantry: Boolean(obj.preferPantry),
        nextWeek: obj.nextWeek !== false,
        source: 'local-llm',
      };
    }
    case 'timer_start': {
      const secs = Number(obj.durationSeconds);
      if (!Number.isFinite(secs) || secs < 1 || secs > 24 * 60 * 60) return null;
      const title =
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title.trim().slice(0, 80)
          : 'Sprach-Timer';
      return {
        kind: 'timer_start',
        rawText: originalPrompt,
        title,
        durationMs: Math.round(secs) * 1000,
        source: 'local-llm',
      };
    }
    case 'timer_status': {
      const query =
        typeof obj.query === 'string' ? obj.query.trim().slice(0, 80) : '';
      return { kind: 'timer_status', rawText: originalPrompt, query, source: 'local-llm' };
    }
    case 'timer_control': {
      const action =
        obj.action === 'pause' || obj.action === 'resume' || obj.action === 'cancel'
          ? obj.action
          : null;
      if (!action) return null;
      const query =
        typeof obj.query === 'string' ? obj.query.trim().slice(0, 80) : '';
      return {
        kind: 'timer_control',
        rawText: originalPrompt,
        action,
        query,
        source: 'local-llm',
      };
    }
    case 'recipe_create_draft': {
      const draft = parseAndValidateRecipeDraftJson(jsonCandidate, originalPrompt, modelLabel);
      if (!draft) return null;
      return {
        kind: 'recipe_create_draft',
        rawText: originalPrompt,
        draft,
        source: 'local-llm',
      };
    }
    case 'recipe_explain': {
      const query =
        typeof obj.query === 'string' && obj.query.trim()
          ? obj.query.trim().slice(0, 120)
          : '';
      if (!query) return null;
      return { kind: 'recipe_explain', rawText: originalPrompt, query, source: 'local-llm' };
    }
    case 'cooking_start': {
      const query =
        typeof obj.query === 'string' && obj.query.trim()
          ? obj.query.trim().slice(0, 120)
          : '';
      if (!query) return null;
      return { kind: 'cooking_start', rawText: originalPrompt, query, source: 'local-llm' };
    }
    case 'unknown': {
      const reason =
        typeof obj.reason === 'string' && obj.reason.trim()
          ? obj.reason.trim().slice(0, 240)
          : 'Die Anfrage konnte keiner App-Aktion eindeutig zugeordnet werden.';
      return { kind: 'unknown', rawText: originalPrompt, reason };
    }
    default:
      return null;
  }
}

/**
 * Echte lokale LLM-Backend-Implementierung auf Basis von Google LiteRT-LM (Android).
 *
 * - Prüft vor jedem Einsatz den realen Status der nativen Runtime.
 * - Verwaltet ausdrücklich bestätigte HTTPS-Downloads, SHA-256-Prüfung, Installation, Tests und Löschung.
 * - Initialisiert das Modell asynchron und ausschließlich aus dem privaten App-Speicher.
 * - Validiert sämtliche Modell-Ausgaben streng vor Übergabe an die Vorschau-UI.
 * - Schreibt niemals SQL und verändert niemals ungefragt Datenbanktabellen.
 */
export class LiteRtLocalLlmBackend implements LocalLlmBackend {
  public readonly id = 'litert-lm-qwen3-1.7b';
  public readonly isLocalOnly = true as const;

  private readonly adapter: LocalLlmBridgeAdapter;
  private status: LocalLlmRuntimeStatus = createWebFallbackLlmStatus();
  private statusHandle: PluginListenerHandle | null = null;
  private downloadProgressHandle: PluginListenerHandle | null = null;
  private statusListeners = new Set<(status: LocalLlmRuntimeStatus) => void>();
  private downloadProgressListeners = new Set<(event: LocalLlmDownloadProgressEvent) => void>();

  constructor(adapter: LocalLlmBridgeAdapter = DEFAULT_BRIDGE_ADAPTER) {
    this.adapter = adapter;
  }

  public get displayName(): string {
    return `${this.status.modelName} (${this.status.runtimeName})`;
  }

  public getRuntimeStatus(): LocalLlmRuntimeStatus {
    return this.status;
  }

  /**
   * Echter Verfügbarkeitsstatus statt künstlichem `false`:
   * True, sobald auf Android eine gültige, kompatible .litertlm-Datei im privaten Speicher liegt
   * (das eigentliche Laden in den RAM erfolgt asynchron per initializeModel / Lazy-Load).
   */
  public isAvailable(): boolean {
    if (this.status.platform !== 'android') return false;
    if (!this.status.modelInstalled || !this.status.isCompatible) return false;
    if (this.status.modelFileCorrupt) return false;
    return this.status.state !== 'error' || this.status.lastErrorCode === 'THERMAL_THROTTLING';
  }

  public isLoadedInMemory(): boolean {
    return this.status.state === 'ready' || this.status.state === 'generating';
  }

  public onStatusChange(listener: (status: LocalLlmRuntimeStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public onDownloadProgress(
    listener: (event: LocalLlmDownloadProgressEvent) => void,
  ): () => void {
    this.downloadProgressListeners.add(listener);
    return () => {
      this.downloadProgressListeners.delete(listener);
    };
  }

  private updateStatus(next: LocalLlmRuntimeStatus): LocalLlmRuntimeStatus {
    this.status = next;
    for (const listener of this.statusListeners) {
      try {
        listener(next);
      } catch {
        // Listener-Fehler dürfen die Runtime nicht unterbrechen.
      }
    }
    return next;
  }

  private emitDownloadProgress(event: LocalLlmDownloadProgressEvent): void {
    this.status = {
      ...this.status,
      downloadState: event.state,
      downloadedBytes: event.downloadedBytes,
      downloadPercent: event.percent,
      downloadErrorCode: event.errorCode,
      downloadErrorMessage: event.errorMessage,
    };
    for (const listener of this.downloadProgressListeners) {
      try {
        listener(event);
      } catch {
        // Listener-Fehler dürfen den Download nicht unterbrechen.
      }
    }
  }

  private async ensureListeners(): Promise<void> {
    if (!this.statusHandle) {
      this.statusHandle = await this.adapter.addStatusListener(next => {
        this.updateStatus(next);
      });
    }
    if (!this.downloadProgressHandle) {
      this.downloadProgressHandle = await this.adapter.addDownloadProgressListener(event => {
        this.emitDownloadProgress(event);
      });
    }
  }

  public async refreshStatus(): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const latest = await this.adapter.getStatus();
    return this.updateStatus(latest);
  }

  public async downloadModel(
    options?: LocalLlmDownloadOptions,
  ): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const next = await this.adapter.downloadModel({
      wifiOnly: options?.wifiOnly ?? true,
      forceRedownload: options?.forceRedownload ?? false,
    });
    return this.updateStatus(next);
  }

  public async cancelDownload(
    options?: LocalLlmCancelDownloadOptions,
  ): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const next = await this.adapter.cancelDownload({
      discardPartial: options?.discardPartial ?? false,
    });
    return this.updateStatus(next);
  }

  public async installModel(): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const next = await this.adapter.installModel();
    return this.updateStatus(next);
  }

  public async testModel(): Promise<LocalLlmTestResult> {
    await this.ensureListeners();
    const result = await this.adapter.testModel();
    await this.refreshStatus().catch(() => {});
    return result;
  }

  public async deleteModel(): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const next = await this.adapter.deleteModel();
    return this.updateStatus({
      ...next,
      modelInstalled: false,
      offlineReady: false,
      state: 'unloaded',
      activeBackend: 'none',
      loadedAt: null,
    });
  }

  public async initialize(options?: {
    modelFileName?: string;
    preferGpu?: boolean;
  }): Promise<LocalLlmRuntimeStatus> {
    await this.ensureListeners();
    const next = await this.adapter.initializeModel(options);
    return this.updateStatus(next);
  }

  public async cancel(): Promise<void> {
    await this.adapter.cancelGeneration();
  }

  public async close(): Promise<LocalLlmRuntimeStatus> {
    const next = await this.adapter.closeModel();
    return this.updateStatus(next);
  }

  public async disposeListeners(): Promise<void> {
    if (this.statusHandle) {
      await this.statusHandle.remove().catch(() => {});
      this.statusHandle = null;
    }
    if (this.downloadProgressHandle) {
      await this.downloadProgressHandle.remove().catch(() => {});
      this.downloadProgressHandle = null;
    }
  }

  public async generateRecipeDraft(
    promptText: string,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<VoiceRecipeDraftProposal | null> {
    await this.refreshStatus();
    if (!this.isAvailable()) return null;

    const requestId = makeUuid();
    let accumulated = '';
    const tokenHandle = onToken
      ? await this.adapter.addTokenListener(event => {
          if (event.requestId !== requestId || event.done || !event.token) return;
          accumulated += event.token;
          onToken(accumulated, event.token);
        })
      : null;

    try {
      const result = await this.adapter.generate({
        requestId,
        systemInstruction: RECIPE_DRAFT_SYSTEM_PROMPT,
        prompt: `${promptText.trim()} /no_think`,
        temperature: 0.2,
        topP: 0.9,
        topK: 20,
      });

      if (!result.ok || result.cancelled || !result.text.trim()) {
        return null;
      }

      return parseAndValidateRecipeDraftJson(
        result.text,
        promptText,
        this.status.modelName,
      );
    } finally {
      await tokenHandle?.remove().catch(() => {});
      await this.refreshStatus().catch(() => {});
    }
  }

  public async explainRecipe(
    query: string,
    matchingRecipe: Recipe | null,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<string | null> {
    await this.refreshStatus();
    if (!this.isAvailable()) return null;

    const contextBlock = matchingRecipe
      ? [
          `Vorhandenes lokales Rezept: ${matchingRecipe.name} (${matchingRecipe.default_servings} Portionen)`,
          `Zutaten: ${matchingRecipe.ingredients.map(i => `${i.quantity ?? ''} ${i.unit} ${i.name}`.trim()).join(', ')}`,
          `Schritte:\n${matchingRecipe.steps.map((s, idx) => `Schritt ${idx + 1}: ${s}`).join('\n')}`,
          '',
          `Konkrete Frage des Nutzers: ${query}`,
          'Antworte kurz, praxisnah und ausschließlich auf Basis dieses Rezepts auf Deutsch.',
        ].join('\n')
      : [
          `Kein lokales Rezept gespeichert für: ${query}`,
          'Gib eine kurze, unverbindliche Grundanleitung auf Deutsch und weise darauf hin, dass dies kein gespeichertes Familienrezept ist.',
        ].join('\n');

    const requestId = makeUuid();
    let accumulated = '';
    const tokenHandle = onToken
      ? await this.adapter.addTokenListener(event => {
          if (event.requestId !== requestId || event.done || !event.token) return;
          accumulated += event.token;
          onToken(accumulated, event.token);
        })
      : null;

    try {
      const result = await this.adapter.generate({
        requestId,
        systemInstruction: EXPLAIN_RECIPE_SYSTEM_PROMPT,
        prompt: `${contextBlock} /no_think`,
        temperature: 0.3,
        topP: 0.9,
        topK: 20,
      });

      if (!result.ok || result.cancelled) {
        return null;
      }

      const cleaned = stripModelReasoningAndFences(result.text);
      return cleaned || null;
    } finally {
      await tokenHandle?.remove().catch(() => {});
      await this.refreshStatus().catch(() => {});
    }
  }

  public async interpretCommand(
    rawText: string,
    recipes: ReadonlyArray<Recipe>,
    onToken?: (partialText: string, token: string) => void,
  ): Promise<ParsedVoiceIntent | null> {
    await this.refreshStatus();
    if (!this.isAvailable()) return null;

    const recipeHint =
      recipes.length > 0
        ? `Bekannte lokale Rezepte: ${recipes.slice(0, 25).map(r => r.name).join(', ')}`
        : 'Keine lokalen Rezepte vorhanden.';

    const requestId = makeUuid();
    let accumulated = '';
    const tokenHandle = onToken
      ? await this.adapter.addTokenListener(event => {
          if (event.requestId !== requestId || event.done || !event.token) return;
          accumulated += event.token;
          onToken(accumulated, event.token);
        })
      : null;

    try {
      const result = await this.adapter.generate({
        requestId,
        systemInstruction: INTENT_ROUTER_SYSTEM_PROMPT,
        prompt: `${recipeHint}\nEingabe: ${rawText.trim()} /no_think`,
        temperature: 0.1,
        topP: 0.9,
        topK: 16,
      });

      if (!result.ok || result.cancelled || !result.text.trim()) {
        return null;
      }

      return parseAndValidateInterpretedIntentJson(
        result.text,
        rawText,
        this.status.modelName,
      );
    } finally {
      await tokenHandle?.remove().catch(() => {});
      await this.refreshStatus().catch(() => {});
    }
  }
}
