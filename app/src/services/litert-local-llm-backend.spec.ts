import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LiteRtLocalLlmBackend,
  parseAndValidateInterpretedIntentJson,
  parseAndValidateRecipeDraftJson,
  stripModelReasoningAndFences,
  type LocalLlmBridgeAdapter,
} from './litert-local-llm-backend';
import {
  createWebFallbackLlmStatus,
  type LocalLlmRuntimeStatus,
  type LocalLlmTokenEvent,
} from './local-llm-plugin';
import { DisabledLocalLlmBackend, LocalVoiceAiService } from './local-voice-service';
import type { Recipe } from './recipe-repository';

function makeAndroidStatus(
  overrides: Partial<LocalLlmRuntimeStatus> = {},
): LocalLlmRuntimeStatus {
  return {
    ...createWebFallbackLlmStatus(),
    platform: 'android',
    state: 'unloaded',
    modelInstalled: true,
    modelFileCorrupt: false,
    modelFileSizeBytes: 977_184_032,
    modelStorageScope: 'app-private',
    modelPath: '/data/user/0/de.familienkochbuch.app/files/local_ai/models/qwen3-1.7b-wi4b32.litertlm',
    activeBackend: 'none',
    totalRamMb: 6144,
    availableRamMb: 3200,
    lowMemory: false,
    freeStorageMb: 8192,
    supportedAbis: ['arm64-v8a'],
    isArm64: true,
    isCompatible: true,
    thermalStatus: 'none',
    offlineReady: true,
    lastErrorCode: null,
    lastErrorMessage: null,
    ...overrides,
  };
}

function makeFakeAdapter(
  initialStatus: LocalLlmRuntimeStatus,
  overrides: Partial<LocalLlmBridgeAdapter> = {},
): {
  adapter: LocalLlmBridgeAdapter;
  emitStatus: (s: LocalLlmRuntimeStatus) => void;
  emitToken: (e: LocalLlmTokenEvent) => void;
} {
  let statusCb: ((s: LocalLlmRuntimeStatus) => void) | null = null;
  let tokenCb: ((e: LocalLlmTokenEvent) => void) | null = null;
  let current = initialStatus;

  const adapter: LocalLlmBridgeAdapter = {
    getStatus: vi.fn(async () => current),
    downloadModel: vi.fn(async () => current),
    cancelDownload: vi.fn(async () => current),
    installModel: vi.fn(async () => current),
    deleteModel: vi.fn(async () => {
      current = {
        ...current,
        modelInstalled: false,
        modelFileCorrupt: false,
        modelFileSizeBytes: 0,
        totalModelStorageBytes: 0,
        downloadState: 'idle',
        downloadedBytes: 0,
        partialFileExists: false,
        downloadPercent: 0,
        offlineReady: false,
        state: 'unloaded',
        activeBackend: 'none',
        loadedAt: null,
      };
      statusCb?.(current);
      return current;
    }),
    testModel: vi.fn(async () => ({
      ok: true,
      durationMs: 120,
      responseText: 'Kartoffeln und Butter.',
      backend: 'cpu' as const,
    })),
    initializeModel: vi.fn(async () => {
      current = { ...current, state: 'ready', activeBackend: 'cpu' };
      statusCb?.(current);
      return current;
    }),
    generate: vi.fn(async () => ({
      ok: true,
      cancelled: false,
      text: '',
      backend: 'cpu' as const,
      durationMs: 120,
    })),
    cancelGeneration: vi.fn(async () => {}),
    closeModel: vi.fn(async () => {
      current = { ...current, state: 'unloaded', activeBackend: 'none' };
      statusCb?.(current);
      return current;
    }),
    addStatusListener: vi.fn(async cb => {
      statusCb = cb;
      return { remove: vi.fn(async () => {}) };
    }),
    addTokenListener: vi.fn(async cb => {
      tokenCb = cb;
      return { remove: vi.fn(async () => {}) };
    }),
    addDownloadProgressListener: vi.fn(async () => ({
      remove: vi.fn(async () => {}),
    })),
    ...overrides,
  };

  return {
    adapter,
    emitStatus: s => {
      current = s;
      statusCb?.(s);
    },
    emitToken: e => {
      tokenCb?.(e);
    },
  };
}

const SAMPLE_RECIPE: Recipe = {
  id: 'rec-1',
  name: 'Kartoffelsuppe',
  description: 'Klassische Familiensuppe',
  category: 'Suppe / Vorspeise',
  suitable_meal_type_ids: [],
  default_servings: 4,
  preparation_minutes: 15,
  cooking_minutes: 30,
  ingredients: [
    { name: 'Kartoffeln', quantity: 800, unit: 'g' },
    { name: 'Gemüsebrühe', quantity: 1, unit: 'l' },
  ],
  steps: ['Kartoffeln schälen und würfeln.', 'In Brühe 25 Minuten weich kochen.'],
  main_photo_id: null,
  is_favorite: false,
  created_at: '2026-12-27T08:00:00.000Z',
  updated_at: '2026-12-27T08:00:00.000Z',
  archived_at: null,
};

describe('LiteRtLocalLlmBackend (Phase 24B)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    const service = LocalVoiceAiService.getInstance();
    service.setLocalLlmBackend(new DisabledLocalLlmBackend());
  });

  it('reflects real native runtime status instead of hardcoded unavailability', async () => {
    const installed = makeAndroidStatus();
    const { adapter } = makeFakeAdapter(installed);
    const backend = new LiteRtLocalLlmBackend(adapter);

    // Vor refreshStatus(): Web-Default → nicht verfügbar
    expect(backend.isAvailable()).toBe(false);

    await backend.refreshStatus();
    expect(backend.isAvailable()).toBe(true);
    expect(backend.isLoadedInMemory()).toBe(false);
    expect(backend.displayName).toBe('Qwen3-1.7B (LiteRT-LM)');

    // Nach initialize(): geladen
    await backend.initialize();
    expect(backend.isLoadedInMemory()).toBe(true);

    // Nach close(): sicher entladen, aber installiert bleibt verfügbar für Lazy-Load
    await backend.close();
    expect(backend.isLoadedInMemory()).toBe(false);
    expect(backend.isAvailable()).toBe(true);
  });

  it('marks backend unavailable for corrupt model, low RAM, or incompatible ABI', async () => {
    const corrupt = new LiteRtLocalLlmBackend(
      makeFakeAdapter(makeAndroidStatus({ modelInstalled: false, modelFileCorrupt: true })).adapter,
    );
    await corrupt.refreshStatus();
    expect(corrupt.isAvailable()).toBe(false);

    const lowRam = new LiteRtLocalLlmBackend(
      makeFakeAdapter(makeAndroidStatus({ isCompatible: false, totalRamMb: 2048 })).adapter,
    );
    await lowRam.refreshStatus();
    expect(lowRam.isAvailable()).toBe(false);

    const fatalError = new LiteRtLocalLlmBackend(
      makeFakeAdapter(
        makeAndroidStatus({ state: 'error', lastErrorCode: 'INIT_FAILED' }),
      ).adapter,
    );
    await fatalError.refreshStatus();
    expect(fatalError.isAvailable()).toBe(false);
  });

  it('strips <think> reasoning tags and validates recipe JSON strictly', () => {
    const raw = [
      '<think>Ich plane kurz die Mengen.</think>',
      '```json',
      JSON.stringify({
        name: 'Kartoffelauflauf',
        description: 'Cremig aus dem Ofen',
        category: 'Hauptgericht',
        default_servings: 4,
        preparation_minutes: 20,
        cooking_minutes: 40,
        ingredients: [
          { name: 'Kartoffeln', quantity: 1000, unit: 'g' },
          { name: 'Sahne', quantity: 200, unit: 'ml' },
        ],
        steps: ['Kartoffeln in Scheiben schneiden.', 'Bei 180 °C 40 Minuten backen.'],
      }),
      '```',
    ].join('\n');

    expect(stripModelReasoningAndFences(raw)).toContain('"Kartoffelauflauf"');

    const draft = parseAndValidateRecipeDraftJson(raw, 'Kartoffelauflauf');
    expect(draft).not.toBeNull();
    expect(draft?.isDraft).toBe(true);
    expect(draft?.name).toBe('Kartoffelauflauf');
    expect(draft?.ingredients).toHaveLength(2);
    expect(draft?.steps).toHaveLength(2);
    expect(draft?.aiGeneratedNotice).toContain('Qwen3-1.7B');

    // Ungültige Antworten müssen sicher null liefern
    expect(parseAndValidateRecipeDraftJson('kein JSON', 'x')).toBeNull();
    expect(parseAndValidateRecipeDraftJson('{"name":"Ohne Zutaten","ingredients":[],"steps":[]}', 'x')).toBeNull();
    expect(parseAndValidateRecipeDraftJson('{"ingredients":[{"name":"Salz"}],"steps":["Kochen"]}', 'x')).toBeNull();
  });

  it('streams tokens on generateRecipeDraft and falls back cleanly on cancel/error', async () => {
    const validJson = JSON.stringify({
      name: 'Gemüsepfanne',
      description: 'Schnell und bunt',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Paprika', quantity: 2, unit: 'Stück' }],
      steps: ['Gemüse schneiden und anbraten.'],
    });

    const tokensSeen: string[] = [];
    let emitRef: ((e: LocalLlmTokenEvent) => void) | null = null;
    const { adapter, emitToken } = makeFakeAdapter(makeAndroidStatus(), {
      generate: vi.fn(async opts => {
        expect(opts.prompt).toContain('/no_think');
        emitRef?.({
          requestId: opts.requestId ?? '',
          token: '{"name":"Gemüsepfanne"',
          done: false,
          cancelled: false,
        });
        emitRef?.({
          requestId: opts.requestId ?? '',
          token: '',
          done: true,
          cancelled: false,
        });
        return {
          ok: true,
          requestId: opts.requestId,
          cancelled: false,
          text: validJson,
          backend: 'cpu' as const,
          durationMs: 250,
        };
      }),
    });
    emitRef = emitToken;

    const backend = new LiteRtLocalLlmBackend(adapter);
    const draft = await backend.generateRecipeDraft('Erstelle eine Gemüsepfanne', partial => {
      tokensSeen.push(partial);
    });
    expect(tokensSeen.length).toBeGreaterThanOrEqual(1);
    expect(draft?.name).toBe('Gemüsepfanne');

    // Abbruch oder Fehler darf keine Exception werfen
    const errorAdapter = makeFakeAdapter(makeAndroidStatus(), {
      generate: vi.fn(async () => ({
        ok: false,
        cancelled: true,
        text: '',
        errorCode: 'CANCELLED',
        errorMessage: 'Generierung wurde abgebrochen.',
      })),
    }).adapter;
    const cancelledBackend = new LiteRtLocalLlmBackend(errorAdapter);
    expect(await cancelledBackend.generateRecipeDraft('Test')).toBeNull();
  });

  it('wires explainRecipe into LocalVoiceAiService and keeps DisabledLocalLlmBackend as fallback', async () => {
    const service = LocalVoiceAiService.getInstance();

    // Wenn Backend nicht verfügbar ist, liefert getLocalLlmBackend() den Disabled-Fallback
    const unavailable = new LiteRtLocalLlmBackend(
      makeFakeAdapter(makeAndroidStatus({ modelInstalled: false })).adapter,
    );
    await unavailable.refreshStatus();
    service.setLocalLlmBackend(unavailable);
    expect(service.getLocalLlmBackend().id).toBe('none');

    // Sobald echtes Modell installiert ist, wird das echte Backend genutzt (inkl. explainRecipe)
    const liveAdapter = makeFakeAdapter(makeAndroidStatus(), {
      generate: vi.fn(async opts => ({
        ok: true,
        requestId: opts.requestId,
        cancelled: false,
        text: 'Schäle die Kartoffeln, würfle sie und koche sie 25 Minuten in Brühe.',
        backend: 'cpu' as const,
        durationMs: 180,
      })),
    }).adapter;
    const realBackend = new LiteRtLocalLlmBackend(liveAdapter);
    await realBackend.refreshStatus();
    service.setLocalLlmBackend(realBackend);
    expect(service.getLocalLlmBackend().id).toBe('litert-lm-qwen3-1.7b');

    const proposalWithLocal = await service.analyzeCommand(
      'Erkläre mir, wie ich Kartoffelsuppe zubereite.',
      { recipes: [SAMPLE_RECIPE], pantryItems: [] },
    );
    expect(proposalWithLocal.selectedRecipe?.id).toBe('rec-1');
    expect(proposalWithLocal.llmExplanation).toContain('25 Minuten');

    const proposalWithoutLocal = await service.analyzeCommand(
      'Erkläre mir, wie ich Lasagne zubereite.',
      { recipes: [SAMPLE_RECIPE], pantryItems: [] },
    );
    expect(proposalWithoutLocal.selectedRecipe).toBeNull();
    expect(proposalWithoutLocal.llmExplanation).toBeTruthy();
    expect(proposalWithoutLocal.warnings[0]).toContain('kein gespeichertes Familienrezept');
  });

  it('validates structured LLM intents strictly and rejects invalid kinds, SQL, or bad durations', async () => {
    const validShop = parseAndValidateInterpretedIntentJson(
      '<think>ok</think>```json\n{"kind":"shopping_add","items":[{"name":"Tomaten","quantity":500,"unit":"g"}]}\n```',
      'Bitte besorge ein halbes Kilo Tomaten',
    );
    expect(validShop).toEqual({
      kind: 'shopping_add',
      rawText: 'Bitte besorge ein halbes Kilo Tomaten',
      items: [{ name: 'Tomaten', quantity: 500, unit: 'g' }],
      source: 'local-llm',
    });

    // Unzulässige/unbekannte Befehle oder SQL dürfen niemals akzeptiert werden
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"sql_exec","sql":"DELETE FROM recipes"}', 'x'),
    ).toBeNull();
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"timer_start","durationSeconds":999999}', 'x'),
    ).toBeNull();
    expect(parseAndValidateInterpretedIntentJson('{"kind":"pantry_add","items":[]}', 'x')).toBeNull();

    const { adapter } = makeFakeAdapter(makeAndroidStatus(), {
      generate: vi.fn(async opts => {
        expect(opts.prompt).toContain('/no_think');
        expect(opts.prompt).toContain('Kartoffelsuppe');
        return {
          ok: true,
          requestId: opts.requestId,
          cancelled: false,
          text: '{"kind":"cooking_start","query":"Kartoffelsuppe"}',
          backend: 'cpu' as const,
          durationMs: 140,
        };
      }),
    });

    const backend = new LiteRtLocalLlmBackend(adapter);
    const interpreted = await backend.interpretCommand(
      'Lass uns mal die warme Suppe kochen',
      [SAMPLE_RECIPE],
    );
    expect(interpreted).toEqual({
      kind: 'cooking_start',
      rawText: 'Lass uns mal die warme Suppe kochen',
      query: 'Kartoffelsuppe',
      source: 'local-llm',
    });
  });

  it('enforces ALLOWED_LOCAL_AI_TOOLS allowlist for all Phase 24E LLM intents and rejects arbitrary commands', async () => {
    expect(
      parseAndValidateInterpretedIntentJson(
        '{"kind":"pantry_query","mode":"expiring_soon","query":""}',
        'Was läuft bald ab?',
      ),
    ).toEqual({
      kind: 'pantry_query',
      rawText: 'Was läuft bald ab?',
      mode: 'expiring_soon',
      query: '',
      source: 'local-llm',
    });

    expect(
      parseAndValidateInterpretedIntentJson(
        '{"kind":"shopping_missing","scope":"tomorrow","recipeQuery":""}',
        'Was fehlt für morgen?',
      ),
    ).toEqual({
      kind: 'shopping_missing',
      rawText: 'Was fehlt für morgen?',
      scope: 'tomorrow',
      recipeQuery: '',
      source: 'local-llm',
    });

    expect(
      parseAndValidateInterpretedIntentJson(
        '{"kind":"weekly_plan_suggest","count":5,"vegetarianOnly":true,"preferPantry":true,"nextWeek":true}',
        'Fünf vegetarische Essen für nächste Woche',
      ),
    ).toEqual({
      kind: 'weekly_plan_suggest',
      rawText: 'Fünf vegetarische Essen für nächste Woche',
      count: 5,
      vegetarianOnly: true,
      preferPantry: true,
      nextWeek: true,
      source: 'local-llm',
    });

    expect(
      parseAndValidateInterpretedIntentJson(
        '{"kind":"timer_status","query":"Lasagne"}',
        'Wie lange noch?',
      ),
    ).toEqual({
      kind: 'timer_status',
      rawText: 'Wie lange noch?',
      query: 'Lasagne',
      source: 'local-llm',
    });

    expect(
      parseAndValidateInterpretedIntentJson(
        '{"kind":"timer_control","action":"pause","query":"Lasagne"}',
        'Pausiere Lasagne',
      ),
    ).toEqual({
      kind: 'timer_control',
      rawText: 'Pausiere Lasagne',
      action: 'pause',
      query: 'Lasagne',
      source: 'local-llm',
    });

    // Unzulässige Aktionen oder unzulässige Timer-Steuerbefehle müssen abgelehnt werden
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"delete_database"}', 'Lösche alles'),
    ).toBeNull();
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"read_file","path":"/etc/passwd"}', 'Datei'),
    ).toBeNull();
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"timer_control","action":"delete_all"}', 'x'),
    ).toBeNull();
    expect(
      parseAndValidateInterpretedIntentJson('{"kind":"pantry_query","mode":"item_lookup","query":""}', 'x'),
    ).toBeNull();

    // explainRecipe übergibt nummerierte Schritte des aktiven Rezepts
    const { adapter } = makeFakeAdapter(makeAndroidStatus(), {
      generate: vi.fn(async opts => {
        expect(opts.prompt).toContain('Schritt 1:');
        expect(opts.prompt).toContain('Schritt 2:');
        expect(opts.prompt).toContain('Kartoffelsuppe');
        return {
          ok: true,
          requestId: opts.requestId,
          cancelled: false,
          text: 'In Schritt 2 werden die Kartoffeln weich gekocht.',
          backend: 'cpu' as const,
          durationMs: 110,
        };
      }),
    });
    const backend = new LiteRtLocalLlmBackend(adapter);
    const answer = await backend.explainRecipe('Erkläre mir Schritt 2.', SAMPLE_RECIPE);
    expect(answer).toContain('Schritt 2');
  });
});
