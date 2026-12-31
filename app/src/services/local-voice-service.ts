import { DatabaseService } from './database-service';
import type { FamilyMember, MemberRecipePreference } from './family-repository';
import { LiteRtLocalLlmBackend } from './litert-local-llm-backend';
import type { LocalLlmRuntimeStatus } from './local-llm-plugin';
import {
  DEFAULT_LOCAL_VOICE_SETTINGS,
  LOCAL_VOICE_SETTINGS_KEY,
  type LocalLlmBackend,
  type LocalModelSpec,
  type LocalVoiceSettings,
  type MissingShoppingPreviewItem,
  type PantryQueryMode,
  type PantryQueryResultItem,
  type ParsedVoiceIntent,
  type TimerControlAction,
  type TimerSummaryProposalItem,
  type VoiceActionProposal,
  type VoiceProcessingStage,
  type VoiceQuantityItem,
  type VoiceRecipeDraftProposal,
  type VoiceShoppingAdapter,
  type WeeklyPlanSuggestionItem,
} from './local-voice-types';
import {
  analyzePlannedMealsPantry,
  buildPantryShoppingProposal,
  getGermanWeekdayLabel,
} from './pantry-check-service';
import { normalizePantryName, PantryRepository, type PantryItem } from './pantry-repository';
import { RecipeRepository, type Recipe } from './recipe-repository';
import { formatTimerDuration, SharedTimerService } from './shared-timer-service';
import type { SelectablePlannedMeal } from './shopping-planner-service';
import { ShoppingRepository } from './shopping-repository';
import type { ShoppingItem } from './shopping-types';
import type { SharedTimerRecord } from './sync-types';
import { makeUuid } from './uuid';
import { matchLocalRecipes, parseVoiceCommand } from './voice-command-parser';

/**
 * Standard-Fallback ohne gebündeltes oder heruntergeladenes lokales Sprachmodell.
 * Gibt ehrlich null zurück, damit die App auf deterministische Befehle zurückfällt.
 */
export class DisabledLocalLlmBackend implements LocalLlmBackend {
  public readonly id = 'none';
  public readonly displayName = 'Kein lokales Sprachmodell installiert';
  public readonly isLocalOnly = true as const;

  public isAvailable(): boolean {
    return false;
  }

  public async generateRecipeDraft(): Promise<VoiceRecipeDraftProposal | null> {
    return null;
  }

  public async explainRecipe(): Promise<string | null> {
    return null;
  }
}

/**
 * Verbindet Sprachbefehle direkt mit der BEREITS VORHANDENEN Einkaufsliste
 * (ShoppingRepository / Tabelle shopping_items) — keine parallele Datenbank!
 */
export function createRepositoryVoiceShoppingAdapter(
  shoppingRepository: ShoppingRepository = new ShoppingRepository(),
): VoiceShoppingAdapter {
  return {
    isAvailable: () => true,
    async addApprovedItems(items) {
      const existingAll = await shoppingRepository.listItems({ includeArchived: false });
      const existingOpen = existingAll.filter(item => item.status === 'open');
      const byNormName = new Map(existingOpen.map(item => [item.normalized_name, item]));

      const ops = items
        .map(item => {
          const cleanName = item.name.trim();
          if (!cleanName) return null;
          const norm = normalizePantryName(cleanName);
          const existing = byNormName.get(norm);
          const sameUnit =
            existing &&
            existing.unit.trim().toLowerCase() === (item.unit ?? '').trim().toLowerCase();

          if (existing && sameUnit && item.quantity !== null && existing.quantity !== null) {
            return {
              mode: 'merge' as const,
              existingItemId: existing.id,
              name: existing.name,
              quantity: Math.round((existing.quantity + item.quantity) * 1000) / 1000,
              unit: existing.unit,
              category: existing.category,
              note: item.note ?? 'Per Spracheingabe ergänzt',
            };
          }

          return {
            mode: 'create' as const,
            name: cleanName,
            quantity: item.quantity,
            unit: (item.unit ?? '').trim(),
            category: item.category?.trim() || 'Sonstiges',
            note: item.note ?? 'Per Spracheingabe hinzugefügt',
          };
        })
        .filter((op): op is NonNullable<typeof op> => op !== null);

      return shoppingRepository.applyApprovedAdditions(ops);
    },
  };
}

/**
 * Bewertete Referenzübersicht für lokale Sprach- und KI-Komponenten.
 * Keine Modelle sind in das APK eingebettet oder werden automatisch heruntergeladen.
 */
export const LOCAL_AI_ENGINE_EVALUATION: ReadonlyArray<LocalModelSpec> = [
  {
    id: 'android-on-device-speech',
    name: 'Android On-Device Speech Recognition (API 31+)',
    runtime: 'android-on-device-speech',
    diskSizeLabel: 'System-Sprachpaket (~50–150 MB)',
    ramRequirementLabel: 'Niedrig (Systemdienst)',
    accelerationLabel: 'Geräteabhängig (Systemdienst)',
    licenseLabel: 'Android-Systemkomponente (lokales Sprachpaket erforderlich)',
    statusLabel: 'Integriert (ohne Cloud-Fallback)',
    notes:
      'Nutzt ausschließlich SpeechRecognizer.createOnDeviceSpeechRecognizer(). Bei fehlendem Offline-Sprachpaket oder älterem Android wird bewusst abgebrochen statt auf Cloud auszuweichen.',
  },
  {
    id: 'whisper-cpp-tiny-base',
    name: 'whisper.cpp (optional, noch nicht integriert)',
    runtime: 'whisper-cpp',
    diskSizeLabel: 'tiny: ~31–75 MiB · base: ~57–142 MiB · small: ~181–466 MiB',
    ramRequirementLabel: 'tiny: ~270–350 MB · base: ~400–500 MB · small: ~1,0–1,2 GB',
    accelerationLabel: 'CPU (ARM NEON, ca. 0,3×–1,5× Echtzeit je nach Gerät & Modell)',
    licenseLabel: 'MIT-Lizenz (whisper.cpp & ggml)',
    statusLabel: 'Bewertet, bewusst nicht gebündelt',
    notes:
      'Mögliche spätere STT-Alternative für Android 7–11 oder Geräte ohne deutsches System-Offline-Paket. Erfordert NDK/CMake-JNI-Build, zusätzliches Modell (bis ~466 MiB) und läuft nicht parallel zum LLM im RAM, um Engpässe zu vermeiden.',
  },
  {
    id: 'litert-lm-android',
    name: 'LiteRT-LM (Google AI Edge, .litertlm)',
    runtime: 'litert-lm',
    diskSizeLabel: 'Qwen3-1.7B Dynamic INT4: ~932 MB (einmaliger Download, nicht im APK)',
    ramRequirementLabel: 'Empfohlen mindestens 4 GB Geräte-RAM (arm64-v8a)',
    accelerationLabel: 'CPU (YNNPACK) oder GPU (OpenCL-Fallback)',
    licenseLabel: 'Runtime: Apache 2.0 · Qwen3-1.7B: Apache 2.0 (nicht gated)',
    statusLabel: 'Runtime integriert (Modell extern in App-Speicher)',
    notes:
      'Vollständig offline nach einmaligem Download in den privaten App-Speicher. Einfache Befehle bleiben beim deterministischen Regel-Parser; komplexe Sprache und kreative Aufgaben nutzen das lokale LLM.',
  },
];

export class LocalVoiceAiService {
  private static instance: LocalVoiceAiService;
  private readonly database = DatabaseService.getInstance();
  private readonly fallbackBackend: LocalLlmBackend = new DisabledLocalLlmBackend();
  private readonly liteRtBackend: LiteRtLocalLlmBackend = new LiteRtLocalLlmBackend();
  private llmBackend: LocalLlmBackend;

  private constructor() {
    this.llmBackend = this.liteRtBackend;
  }

  public static getInstance(): LocalVoiceAiService {
    if (!LocalVoiceAiService.instance) {
      LocalVoiceAiService.instance = new LocalVoiceAiService();
    }
    return LocalVoiceAiService.instance;
  }

  public setLocalLlmBackend(backend: LocalLlmBackend): void {
    this.llmBackend = backend;
  }

  public getLocalLlmBackend(): LocalLlmBackend {
    return this.llmBackend.isAvailable() ? this.llmBackend : this.fallbackBackend;
  }

  public getConfiguredLlmBackend(): LocalLlmBackend {
    return this.llmBackend;
  }

  public getLiteRtBackend(): LiteRtLocalLlmBackend {
    return this.liteRtBackend;
  }

  /**
   * Prüft beim App-Start den realen Runtime- und Modellstatus im privaten App-Speicher.
   * Ist ein gültiges Modell installiert, bleibt das echte LiteRT-LM-Backend aktiv;
   * andernfalls greift automatisch DisabledLocalLlmBackend als Fallback.
   */
  public async bootstrapLocalLlm(): Promise<LocalLlmRuntimeStatus> {
    const status = await this.liteRtBackend.refreshStatus();
    if (this.llmBackend === this.fallbackBackend && this.liteRtBackend.isAvailable()) {
      this.setLocalLlmBackend(this.liteRtBackend);
    }
    return status;
  }

  public async loadSettings(): Promise<LocalVoiceSettings> {
    try {
      const db = await this.database.getDatabase();
      const res = await db.query(
        'SELECT value_json FROM app_settings WHERE key = ? LIMIT 1',
        [LOCAL_VOICE_SETTINGS_KEY],
      );
      const raw = res.values?.[0]?.value_json;
      if (!raw || typeof raw !== 'string') {
        return { ...DEFAULT_LOCAL_VOICE_SETTINGS };
      }
      const parsed = JSON.parse(raw) as Partial<LocalVoiceSettings>;
      const engine =
        parsed.preferredSpeechEngine === 'whisper-cpp' ||
        parsed.preferredSpeechEngine === 'text-only'
          ? parsed.preferredSpeechEngine
          : 'android-on-device';
      return {
        enabled: Boolean(parsed.enabled),
        showMicShortcut: parsed.showMicShortcut !== false,
        ttsEnabled: Boolean(parsed.ttsEnabled),
        preferredSpeechEngine: engine,
        locale:
          typeof parsed.locale === 'string' && parsed.locale.trim()
            ? parsed.locale.trim()
            : 'de-DE',
      };
    } catch {
      return { ...DEFAULT_LOCAL_VOICE_SETTINGS };
    }
  }

  public async saveSettings(next: LocalVoiceSettings): Promise<LocalVoiceSettings> {
    const sanitized: LocalVoiceSettings = {
      enabled: Boolean(next.enabled),
      showMicShortcut: next.showMicShortcut !== false,
      ttsEnabled: Boolean(next.ttsEnabled),
      preferredSpeechEngine:
        next.preferredSpeechEngine === 'whisper-cpp' ||
        next.preferredSpeechEngine === 'text-only'
          ? next.preferredSpeechEngine
          : 'android-on-device',
      locale: (next.locale || 'de-DE').trim() || 'de-DE',
    };
    const db = await this.database.getDatabase();
    await db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [LOCAL_VOICE_SETTINGS_KEY, JSON.stringify(sanitized), new Date().toISOString()],
      false,
    );
    return sanitized;
  }

  private enrichPantryItemsWithMatches(
    items: ReadonlyArray<VoiceQuantityItem>,
    pantryItems: ReadonlyArray<PantryItem>,
  ): VoiceQuantityItem[] {
    const byNorm = new Map<string, PantryItem[]>();
    for (const entry of pantryItems) {
      const list = byNorm.get(entry.normalized_name) ?? [];
      list.push(entry);
      byNorm.set(entry.normalized_name, list);
    }

    return items.map(item => {
      const norm = normalizePantryName(item.name);
      const matches = byNorm.get(norm) ?? [];
      if (matches.length === 1) {
        const existing = matches[0];
        const sameUnit =
          existing.unit.trim().toLowerCase() === item.unit.trim().toLowerCase();
        const existingLabel =
          existing.quantity !== null
            ? `${existing.name} (${existing.quantity} ${existing.unit})`.trim()
            : existing.name;
        return {
          ...item,
          existingPantryItemId: existing.id,
          existingPantryLabel: existingLabel,
          existingQuantity: existing.quantity,
          existingUnit: existing.unit,
          addToExisting: sameUnit && item.quantity !== null && existing.quantity !== null,
          storageLocationId: existing.storage_location_id,
        };
      }
      return {
        ...item,
        existingPantryItemId: null,
        existingPantryLabel: undefined,
        existingQuantity: null,
        existingUnit: '',
        addToExisting: false,
        storageLocationId: null,
      };
    });
  }

  private enrichShoppingItemsWithMatches(
    items: ReadonlyArray<VoiceQuantityItem>,
    pantryItems: ReadonlyArray<PantryItem>,
    openShoppingItems: ReadonlyArray<ShoppingItem>,
  ): VoiceQuantityItem[] {
    const pantryByNorm = new Map<string, PantryItem>();
    for (const p of pantryItems) {
      if (!pantryByNorm.has(p.normalized_name)) {
        pantryByNorm.set(p.normalized_name, p);
      }
    }
    const openByNorm = new Map<string, ShoppingItem>();
    for (const s of openShoppingItems) {
      if (s.status !== 'open') continue;
      if (!openByNorm.has(s.normalized_name)) {
        openByNorm.set(s.normalized_name, s);
      }
    }

    return items.map(item => {
      const norm = normalizePantryName(item.name);
      const pantryMatch = pantryByNorm.get(norm);
      const openMatch = openByNorm.get(norm);
      const pantryLabel = pantryMatch
        ? pantryMatch.quantity !== null
          ? `${pantryMatch.quantity} ${pantryMatch.unit}`.trim()
          : 'Im Vorrat'
        : undefined;
      const openLabel = openMatch
        ? openMatch.quantity !== null
          ? `${openMatch.quantity} ${openMatch.unit}`.trim()
          : 'Offen'
        : undefined;

      return {
        ...item,
        existingPantryItemId: pantryMatch?.id ?? null,
        existingPantryLabel: pantryLabel,
        existingQuantity: pantryMatch?.quantity ?? null,
        existingUnit: pantryMatch?.unit ?? '',
        existingShoppingQuantity: openMatch?.quantity ?? null,
        existingShoppingUnit: openMatch?.unit ?? '',
        existingShoppingLabel: openLabel,
      };
    });
  }

  /**
   * Analysiert Spracheingabe / Text lokal und erstellt eine Vorschau (OHNE Daten zu ändern).
   * Einfache eindeutige Befehle bleiben beim deterministischen Regel-Parser.
   * Komplexe natürliche Sprache (unknown) sowie kreative/erklärende Aufgaben nutzen das lokale LLM.
   */
  public async analyzeCommand(
    rawText: string,
    context: {
      recipes: ReadonlyArray<Recipe>;
      pantryItems: ReadonlyArray<PantryItem>;
      activeRecipe?: Recipe | null;
      openShoppingItems?: ReadonlyArray<ShoppingItem>;
      plannedMealsToday?: ReadonlyArray<SelectablePlannedMeal>;
      plannedMealsTomorrow?: ReadonlyArray<SelectablePlannedMeal>;
      familyMembers?: ReadonlyArray<FamilyMember>;
      familyPreferences?: ReadonlyArray<MemberRecipePreference>;
      latestCookedAtByRecipe?: ReadonlyMap<string, string>;
      activeTimers?: ReadonlyArray<SharedTimerRecord>;
      onStreamToken?: (partialText: string, token: string) => void;
      onStageChange?: (stage: VoiceProcessingStage) => void;
      forceRegenerate?: boolean;
    },
  ): Promise<VoiceActionProposal> {
    const emitStage = context.onStageChange;
    emitStage?.('analyzing');

    try {
      let intent: ParsedVoiceIntent = parseVoiceCommand(rawText);

      const activeBackend = this.getLocalLlmBackend();

      // Komplexe natürliche Sprache, die der Regel-Parser nicht eindeutig zuordnen konnte → lokales LLM
      if (
        intent.kind === 'unknown' &&
        rawText.trim().length > 0 &&
        activeBackend.isAvailable() &&
        typeof activeBackend.interpretCommand === 'function'
      ) {
        emitStage?.('generating');
        try {
          const llmIntent = await activeBackend.interpretCommand(
            rawText,
            context.recipes,
            context.onStreamToken,
          );
          if (llmIntent) {
            intent = llmIntent;
          }
        } catch {
          // Bei LLM-Fehler bleibt die ehrliche "unknown"-Antwort bestehen.
        }
      }

      // Optionales lokales Sprachmodell für kreative Rezeptentwürfe, nur wenn tatsächlich verfügbar.
      if (
        intent.kind === 'recipe_create_draft' &&
        (intent.source !== 'local-llm' || context.forceRegenerate) &&
        activeBackend.isAvailable()
      ) {
        emitStage?.('generating');
        try {
          const enhanced = await activeBackend.generateRecipeDraft(
            rawText,
            context.onStreamToken,
          );
          if (enhanced) {
            intent = {
              kind: 'recipe_create_draft',
              rawText: intent.rawText,
              draft: enhanced,
              source: 'local-llm',
            };
          }
        } catch {
          // Deterministischer Entwurf bleibt sicher bestehen.
        }
      }

      emitStage?.('validating');

      const id = makeUuid();
      const warnings: string[] = [];

    switch (intent.kind) {
      case 'pantry_add': {
        const enriched = this.enrichPantryItemsWithMatches(intent.items, context.pantryItems);
        const dupCount = enriched.filter(i => Boolean(i.existingPantryItemId)).length;
        if (dupCount > 0) {
          warnings.push(
            `${dupCount} Artikel sind bereits im Vorrat vorhanden. Bitte wähle in der Vorschau aus, ob aufgestockt oder neu angelegt werden soll.`,
          );
        }
        return {
          id,
          intent: { ...intent, items: enriched },
          title: 'Vorratsänderungen prüfen',
          summary: `${enriched.length} Artikel für den Vorrat erkannt. Änderungen erfolgen erst nach deiner Bestätigung.`,
          requiresConfirmation: true,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };
      }

      case 'pantry_query': {
        const results = this.queryPantryItems(intent.mode, intent.query, context.pantryItems);
        const title =
          intent.mode === 'expiring_soon'
            ? 'Bald ablaufende Lebensmittel'
            : `Vorrat: ${intent.query}`;
        const summary =
          results.length === 0
            ? intent.mode === 'expiring_soon'
              ? 'Aktuell sind keine Lebensmittel mit baldigem Mindesthaltbarkeitsdatum (7 Tage) im Vorrat.'
              : `Kein Eintrag für „${intent.query}“ im Vorrat gefunden.`
            : `${results.length} passende Einträge aus deinem lokalen Vorrat.`;
        return {
          id,
          intent,
          title,
          summary,
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
          pantryResults: results,
        };
      }

      case 'shopping_add': {
        const enrichedShopping = this.enrichShoppingItemsWithMatches(
          intent.items,
          context.pantryItems,
          context.openShoppingItems ?? [],
        );
        return {
          id,
          intent: { ...intent, items: enrichedShopping },
          title: 'Einkaufsliste ergänzen',
          summary: `${enrichedShopping.length} Artikel erkannt. Sie werden nach Bestätigung in die bestehende Einkaufsliste übernommen.`,
          requiresConfirmation: true,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };
      }

      case 'shopping_missing': {
        const openShop = context.openShoppingItems ?? [];
        const { items, matchedRecipe, warningText, title } = this.buildMissingShoppingPreview({
          scope: intent.scope,
          recipeQuery: intent.recipeQuery,
          recipes: context.recipes,
          pantryItems: context.pantryItems,
          openShoppingItems: openShop,
          plannedMealsToday: context.plannedMealsToday ?? [],
          plannedMealsTomorrow: context.plannedMealsTomorrow ?? [],
        });
        if (warningText) warnings.push(warningText);
        return {
          id,
          intent,
          title,
          summary:
            items.length === 0
              ? 'Es fehlen keine zusätzlichen Zutaten (bereits im Vorrat oder auf der Einkaufsliste).'
              : `${items.length} fehlende Zutaten berechnet. Übernahme erfolgt erst nach deiner Bestätigung.`,
          requiresConfirmation: items.length > 0,
          warnings,
          matchedRecipes: [],
          selectedRecipe: matchedRecipe,
          missingShoppingItems: items,
        };
      }

      case 'weekly_plan_suggest': {
        const suggestions = this.buildWeeklyPlanSuggestions({
          count: intent.count,
          vegetarianOnly: intent.vegetarianOnly,
          preferPantry: intent.preferPantry,
          nextWeek: intent.nextWeek,
          recipes: context.recipes,
          pantryItems: context.pantryItems,
          familyMembers: context.familyMembers ?? [],
          familyPreferences: context.familyPreferences ?? [],
          latestCookedAtByRecipe: context.latestCookedAtByRecipe ?? new Map(),
        });
        if (suggestions.length === 0) {
          warnings.push(
            'Keine passenden Rezepte gefunden (strikte Ausschlüsse der Familie oder Filter beachten).',
          );
        } else {
          warnings.push(
            'Vorschläge überschreiben den bestehenden Wochenplan niemals automatisch — wähle zuerst die gewünschten Tage aus.',
          );
        }
        return {
          id,
          intent,
          title: intent.nextWeek
            ? 'Vorschläge für nächste Woche'
            : 'Rezept- & Wochenplanvorschläge',
          summary: `${suggestions.length} Vorschläge unter Berücksichtigung von Familie, Ausschlüssen, Vorrat und Kochhistorie.`,
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
          weeklySuggestions: suggestions,
        };
      }

      case 'timer_start':
        return {
          id,
          intent,
          title: 'Essens-Timer starten',
          summary: `${intent.title} · ${Math.round(intent.durationMs / 1000)} Sekunden`,
          requiresConfirmation: true,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'timer_status': {
        const timers = this.summarizeTimers(intent.query, context.activeTimers ?? []);
        return {
          id,
          intent,
          title: 'Aktive Timer',
          summary:
            timers.length === 0
              ? 'Aktuell laufen keine passenden Timer.'
              : `${timers.length} aktive Timer gefunden.`,
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
          timerItems: timers,
        };
      }

      case 'timer_control': {
        const timers = this.summarizeTimers(intent.query, context.activeTimers ?? []);
        const actionLabel =
          intent.action === 'pause'
            ? 'pausieren'
            : intent.action === 'resume'
              ? 'fortsetzen'
              : 'abbrechen';
        if (timers.length === 0) {
          warnings.push('Kein passender aktiver Timer gefunden.');
        } else if (timers.length > 1) {
          warnings.push('Mehrere Timer gefunden — bitte wähle eindeutig den gewünschten Timer aus.');
        }
        return {
          id,
          intent,
          title: `Timer ${actionLabel}`,
          summary:
            timers.length === 1
              ? `Soll „${timers[0].title}“ (${timers[0].remainingDisplay}) ${actionLabel}?`
              : `Wähle den Timer aus, den du ${actionLabel} möchtest.`,
          requiresConfirmation: timers.length > 0,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
          timerItems: timers,
        };
      }

      case 'recipe_create_draft':
        warnings.push(intent.draft.aiGeneratedNotice);
        return {
          id,
          intent,
          title: `Rezeptentwurf: ${intent.draft.name}`,
          summary: 'Der Entwurf wird im Rezeptformular geöffnet und kann dort vollständig bearbeitet werden.',
          requiresConfirmation: true,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'recipe_explain': {
        const matched = matchLocalRecipes(intent.query, context.recipes);
        const exact =
          context.activeRecipe &&
          (matched.length === 0 ||
            /(?:schritt\s+\d+|teig|weniger\s+scharf|ersetzen|ersatz|rezept)/i.test(intent.query))
            ? context.activeRecipe
            : matched[0]
              ? context.recipes.find(r => r.id === matched[0].id) ?? null
              : null;
        let llmExplanation: string | null = null;
        if (activeBackend.isAvailable()) {
          emitStage?.('generating');
          try {
            llmExplanation = await activeBackend.explainRecipe(
              intent.query,
              exact,
              context.onStreamToken,
            );
          } catch {
            llmExplanation = null;
          }
          emitStage?.('validating');
        }
        if (!exact && !llmExplanation) {
          warnings.push(
            `Für „${intent.query}“ liegt lokal kein Rezept vor. Ohne lokales Sprachmodell erfindet die App keine Zubereitung als gesicherte Tatsache.`,
          );
        } else if (!exact && llmExplanation) {
          warnings.push(
            'Unverbindliche Erklärung der lokalen KI (kein gespeichertes Familienrezept).',
          );
        }
        return {
          id,
          intent,
          title: exact
            ? `Rezept: ${exact.name}`
            : llmExplanation
              ? `Erklärung: ${intent.query}`
              : 'Kein lokales Rezept gefunden',
          summary: exact
            ? `${exact.ingredients.length} Zutaten · ${exact.steps.length} Schritte (aus deiner lokalen Datenbank)`
            : llmExplanation
              ? 'Lokal generierte Kurzanleitung — auf Wunsch als editierbaren Entwurf übernehmen.'
              : `Kein lokaler Treffer für „${intent.query}“. Du kannst stattdessen einen editierbaren Entwurf anlegen.`,
          requiresConfirmation: false,
          warnings,
          matchedRecipes: matched,
          selectedRecipe: exact,
          llmExplanation,
        };
      }

      case 'cooking_start': {
        const matched = matchLocalRecipes(intent.query, context.recipes);
        const best = matched.length === 1
          ? context.recipes.find(r => r.id === matched[0].id) ?? null
          : matched.length > 1 && matched[0].score - matched[1].score >= 25
            ? context.recipes.find(r => r.id === matched[0].id) ?? null
            : null;
        if (matched.length === 0) {
          warnings.push(`Kein lokales Rezept passend zu „${intent.query}“ gefunden.`);
        } else if (!best && matched.length > 1) {
          warnings.push('Mehrere Rezepte passen zur Anfrage. Bitte wähle das gewünschte Gericht aus.');
        }
        return {
          id,
          intent,
          title: 'Kochmodus starten',
          summary: best
            ? `Soll der Kochmodus für „${best.name}“ gestartet werden?`
            : 'Bitte wähle das passende Rezept für den Kochmodus aus.',
          requiresConfirmation: true,
          warnings,
          matchedRecipes: matched,
          selectedRecipe: best,
        };
      }

      case 'cooking_next_step':
        return {
          id,
          intent,
          title: 'Nächster Kochschritt',
          summary: 'Springt im aktiven Kochmodus zum nächsten Schritt.',
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'cooking_prev_step':
        return {
          id,
          intent,
          title: 'Vorheriger Kochschritt',
          summary: 'Springt im aktiven Kochmodus einen Schritt zurück.',
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'cooking_complete_step':
        return {
          id,
          intent,
          title: 'Kochschritt erledigt',
          summary: 'Markiert den aktuellen Kochschritt als erledigt.',
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'cooking_pause':
        return {
          id,
          intent,
          title: 'Kochmodus pausieren',
          summary: 'Pausiert den aktiven Kochmodus und speichert den Fortschritt lokal.',
          requiresConfirmation: false,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

      case 'unknown':
        return {
          id,
          intent,
          title: 'Befehl nicht erkannt',
          summary: intent.reason,
          requiresConfirmation: false,
          warnings: [],
          matchedRecipes: [],
          selectedRecipe: null,
        };

      default:
        return {
          id,
          intent: {
            kind: 'unknown',
            rawText,
            reason: 'Der Befehl konnte nicht eindeutig verarbeitet werden.',
          },
          title: 'Befehl nicht erkannt',
          summary: 'Der Befehl konnte nicht eindeutig verarbeitet werden.',
          requiresConfirmation: false,
          warnings: [],
          matchedRecipes: [],
          selectedRecipe: null,
        };
    }
    } finally {
      emitStage?.('idle');
    }
  }

  /**
   * Speichert einen ausdrücklich vom Benutzer bestätigten Rezeptentwurf über RecipeRepository.
   */
  public async saveApprovedRecipeDraft(
    draft: VoiceRecipeDraftProposal,
    recipeRepository: RecipeRepository = new RecipeRepository(),
  ): Promise<string> {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      throw new Error('Der Rezeptname darf nicht leer sein.');
    }
    const ingredients = draft.ingredients
      .map(item => ({
        name: item.name.trim(),
        quantity:
          item.quantity !== null && Number.isFinite(item.quantity) && item.quantity >= 0
            ? item.quantity
            : null,
        unit: item.unit.trim(),
      }))
      .filter(item => item.name.length > 0);
    const steps = draft.steps.map(step => step.trim()).filter(step => step.length > 0);

    return recipeRepository.create({
      name: cleanName,
      description: draft.description.trim(),
      category: draft.category.trim() || 'Hauptgericht',
      default_servings:
        Number.isFinite(draft.default_servings) && draft.default_servings > 0
          ? Math.round(draft.default_servings)
          : 4,
      preparation_minutes: Math.max(0, Math.round(draft.preparation_minutes || 0)),
      cooking_minutes: Math.max(0, Math.round(draft.cooking_minutes || 0)),
      ingredients,
      steps,
    });
  }

  /**
   * Schreibt bestätigte Vorratsänderungen ausschließlich über PantryRepository (niemals rohes SQL).
   */
  public async applyApprovedPantryAdditions(
    items: ReadonlyArray<VoiceQuantityItem>,
    pantryRepository: PantryRepository = new PantryRepository(),
  ): Promise<{ createdCount: number; updatedCount: number }> {
    let createdCount = 0;
    let updatedCount = 0;

    const existingList = await pantryRepository.getAllItems();
    const existingById = new Map(existingList.map(item => [item.id, item]));

    for (const rawItem of items) {
      const name = rawItem.name.trim();
      if (!name) continue;
      if (rawItem.quantity !== null && (!Number.isFinite(rawItem.quantity) || rawItem.quantity < 0)) {
        throw new Error(`Ungültige Menge für „${name}“.`);
      }

      if (rawItem.addToExisting && rawItem.existingPantryItemId) {
        const existing = existingById.get(rawItem.existingPantryItemId);
        if (existing && existing.quantity !== null && rawItem.quantity !== null) {
          const nextQty = Math.round((existing.quantity + rawItem.quantity) * 1000) / 1000;
          await pantryRepository.updateItem(existing.id, {
            name: existing.name,
            quantity: nextQty,
            unit: existing.unit,
            storage_location_id: existing.storage_location_id,
            best_before_date: existing.best_before_date,
            brand: existing.brand,
            barcode: existing.barcode,
            purchase_price: existing.purchase_price,
            last_purchased_at: existing.last_purchased_at,
            product_id: existing.product_id,
            category: existing.category,
            ingredients_text: existing.ingredients_text,
            allergens: existing.allergens,
            nutriments: existing.nutriments,
            source_attribution: existing.source_attribution,
          });
          updatedCount += 1;
          continue;
        }
      }

      await pantryRepository.createItem({
        name,
        quantity: rawItem.quantity,
        unit: rawItem.unit.trim(),
        storage_location_id: rawItem.storageLocationId ?? null,
        best_before_date: null,
      });
      createdCount += 1;
    }

    return { createdCount, updatedCount };
  }

  public async applyApprovedTimer(
    title: string,
    durationMs: number,
    timerService: SharedTimerService = SharedTimerService.getInstance(),
  ): Promise<void> {
    if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 24 * 60 * 60 * 1000) {
      throw new Error('Die Timer-Dauer muss zwischen 1 Sekunde und 24 Stunden liegen.');
    }
    const totalSeconds = Math.round(durationMs / 1000);
    await timerService.createTimer({
      title: title.trim() || 'Sprach-Timer',
      durationMinutes: Math.floor(totalSeconds / 60),
      durationSeconds: totalSeconds % 60,
    });
  }

  public async applyApprovedTimerControl(
    timerId: string,
    action: TimerControlAction,
    timerService: SharedTimerService = SharedTimerService.getInstance(),
  ): Promise<void> {
    if (!timerId.trim()) {
      throw new Error('Bitte wähle eindeutig einen Timer aus.');
    }
    if (action === 'pause') {
      await timerService.pauseTimer(timerId);
    } else if (action === 'resume') {
      await timerService.resumeTimer(timerId);
    } else {
      await timerService.cancelTimer(timerId);
    }
  }

  public queryPantryItems(
    mode: PantryQueryMode,
    query: string,
    pantryItems: ReadonlyArray<PantryItem>,
    now: Date = new Date(),
  ): PantryQueryResultItem[] {
    const startOfTodayMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const msPerDay = 24 * 60 * 60 * 1000;

    const mapped = pantryItems.map(item => {
      let daysUntilExpiry: number | null = null;
      let statusLabel = 'Im Vorrat';
      if (item.best_before_date) {
        const parsedMs = Date.parse(item.best_before_date);
        if (Number.isFinite(parsedMs)) {
          daysUntilExpiry = Math.floor((parsedMs - startOfTodayMs) / msPerDay);
          if (daysUntilExpiry < 0) statusLabel = `Abgelaufen (${Math.abs(daysUntilExpiry)} T.)`;
          else if (daysUntilExpiry === 0) statusLabel = 'Läuft heute ab';
          else if (daysUntilExpiry <= 7) statusLabel = `Läuft in ${daysUntilExpiry} T. ab`;
          else statusLabel = `MHD ${item.best_before_date}`;
        }
      }
      const quantityDisplay =
        item.quantity !== null ? `${item.quantity} ${item.unit}`.trim() : 'Vorhanden';
      return {
        id: item.id,
        name: item.name,
        normalized: item.normalized_name || normalizePantryName(item.name),
        quantityDisplay,
        bestBeforeDate: item.best_before_date,
        daysUntilExpiry,
        statusLabel,
      };
    });

    if (mode === 'expiring_soon') {
      return mapped
        .filter(entry => entry.daysUntilExpiry !== null && entry.daysUntilExpiry <= 7)
        .sort((a, b) => (a.daysUntilExpiry ?? 999) - (b.daysUntilExpiry ?? 999))
        .map(({ normalized: _norm, ...rest }) => rest);
    }

    const qNorm = normalizePantryName(query);
    if (!qNorm) return [];
    const tokens = qNorm.split(/\s+/).filter(Boolean);
    return mapped
      .filter(entry => tokens.some(t => entry.normalized.includes(t) || t.includes(entry.normalized)))
      .slice(0, 15)
      .map(({ normalized: _norm, ...rest }) => rest);
  }

  public buildMissingShoppingPreview(options: {
    scope: 'recipe' | 'today' | 'tomorrow';
    recipeQuery: string;
    recipes: ReadonlyArray<Recipe>;
    pantryItems: ReadonlyArray<PantryItem>;
    openShoppingItems: ReadonlyArray<ShoppingItem>;
    plannedMealsToday: ReadonlyArray<SelectablePlannedMeal>;
    plannedMealsTomorrow: ReadonlyArray<SelectablePlannedMeal>;
  }): {
    items: MissingShoppingPreviewItem[];
    matchedRecipe: Recipe | null;
    title: string;
    warningText: string | null;
  } {
    let meals: SelectablePlannedMeal[] = [];
    let matchedRecipe: Recipe | null = null;
    let title = 'Fehlende Zutaten';
    let warningText: string | null = null;

    if (options.scope === 'today') {
      meals = [...options.plannedMealsToday];
      title = 'Fehlende Zutaten für heute';
      if (meals.length === 0) warningText = 'Für heute sind keine offenen Mahlzeiten geplant.';
    } else if (options.scope === 'tomorrow') {
      meals = [...options.plannedMealsTomorrow];
      title = 'Fehlende Zutaten für morgen';
      if (meals.length === 0) warningText = 'Für morgen sind keine offenen Mahlzeiten geplant.';
    } else {
      const matches = matchLocalRecipes(options.recipeQuery, options.recipes);
      matchedRecipe = matches[0]
        ? options.recipes.find(r => r.id === matches[0].id) ?? null
        : null;
      if (!matchedRecipe) {
        return {
          items: [],
          matchedRecipe: null,
          title: `Fehlende Zutaten für „${options.recipeQuery}“`,
          warningText: `Kein lokales Rezept passend zu „${options.recipeQuery}“ gefunden.`,
        };
      }
      title = `Fehlende Zutaten: ${matchedRecipe.name}`;
      meals = [
        {
          plannedItemId: `preview-${matchedRecipe.id}`,
          planDate: new Date().toISOString().slice(0, 10),
          slot: 'Hauptmahlzeit',
          recipe: matchedRecipe,
          servings: matchedRecipe.default_servings || 4,
          status: 'planned',
        },
      ];
    }

    if (meals.length === 0) {
      return { items: [], matchedRecipe, title, warningText };
    }

    const analysis = analyzePlannedMealsPantry({
      scope: options.scope === 'today' ? 'today' : 'week',
      meals,
      pantryItems: options.pantryItems,
      openShoppingItems: options.openShoppingItems,
    });
    const proposal = buildPantryShoppingProposal({
      result: analysis,
      openShoppingItems: options.openShoppingItems,
    });

    const items: MissingShoppingPreviewItem[] = proposal.items
      .filter(i => !i.coveredByShoppingList)
      .map(i => ({
        name: i.name,
        requiredDisplay: i.requiredDisplay,
        availableDisplay: i.availableDisplay,
        alreadyOnListDisplay: i.onShoppingListDisplay,
        additionalQuantity: i.additionalQuantity,
        additionalUnit: i.additionalUnit,
        category: i.category,
        selected: true,
      }));

    return { items, matchedRecipe, title, warningText };
  }

  public buildWeeklyPlanSuggestions(options: {
    count: number;
    vegetarianOnly: boolean;
    preferPantry: boolean;
    nextWeek: boolean;
    recipes: ReadonlyArray<Recipe>;
    pantryItems: ReadonlyArray<PantryItem>;
    familyMembers: ReadonlyArray<FamilyMember>;
    familyPreferences: ReadonlyArray<MemberRecipePreference>;
    latestCookedAtByRecipe: ReadonlyMap<string, string>;
    now?: Date;
  }): WeeklyPlanSuggestionItem[] {
    const now = options.now ?? new Date();
    const meatKeywords = [
      'haehnchen', 'hähnchen', 'huhn', 'rind', 'schwein', 'hack', 'wurst',
      'schinken', 'speck', 'lachs', 'fisch', 'thunfisch', 'salami', 'pute', 'kalb', 'lamm',
    ];

    const likesByRecipe = new Map<string, number>();
    const dislikesByRecipe = new Set<string>();
    for (const pref of options.familyPreferences) {
      if (pref.preference === 'dislikes') {
        dislikesByRecipe.add(pref.recipe_id);
      } else if (pref.preference === 'likes') {
        likesByRecipe.set(pref.recipe_id, (likesByRecipe.get(pref.recipe_id) ?? 0) + 1);
      }
    }

    const candidates = options.recipes
      .filter(recipe => !recipe.archived_at)
      // Strikte Ausschlüsse der Familie niemals vorschlagen!
      .filter(recipe => !dislikesByRecipe.has(recipe.id))
      .filter(recipe => {
        if (!options.vegetarianOnly) return true;
        const combined = normalizePantryName(
          `${recipe.name} ${recipe.ingredients.map(i => i.name).join(' ')}`,
        );
        return !meatKeywords.some(k => combined.includes(normalizePantryName(k)));
      });

    const scored = candidates.map(recipe => {
      const reasons: string[] = [];
      let score = 50;

      const likes = likesByRecipe.get(recipe.id) ?? 0;
      if (likes > 0) {
        score += likes * 15;
        reasons.push(likes === 1 ? 'Familienfavorit (1)' : `Familienfavorit (${likes})`);
      }

      // Vorratsabdeckung über die bestehende analyzePlannedMealsPantry-Logik berechnen
      const meal: SelectablePlannedMeal = {
        plannedItemId: `sug-${recipe.id}`,
        planDate: now.toISOString().slice(0, 10),
        slot: 'Abendessen',
        recipe,
        servings: recipe.default_servings || 4,
        status: 'planned',
      };
      const check = analyzePlannedMealsPantry({
        scope: 'today',
        meals: [meal],
        pantryItems: options.pantryItems,
      });
      const total = Math.max(1, check.availableCount + check.missingCount + check.needsCheckCount);
      const ratio = check.availableCount / total;
      const availableRatioLabel = `${check.availableCount}/${total} Zutaten da`;
      if (ratio >= 0.75) {
        score += options.preferPantry ? 45 : 20;
        reasons.push('Viel im Vorrat');
      } else if (ratio >= 0.4) {
        score += options.preferPantry ? 20 : 8;
        reasons.push('Teilweise im Vorrat');
      }

      // Kochhistorie: kürzlich gekochte Gerichte abwerten (Wiederholungen vermeiden)
      const lastCooked = options.latestCookedAtByRecipe.get(recipe.id);
      if (lastCooked) {
        const daysSince = Math.floor((now.getTime() - Date.parse(lastCooked)) / (24 * 60 * 60 * 1000));
        if (Number.isFinite(daysSince) && daysSince >= 0 && daysSince < 7) {
          score -= 35;
          reasons.push(`Kürzlich gekocht (vor ${daysSince} T.)`);
        } else if (Number.isFinite(daysSince) && daysSince >= 14) {
          score += 10;
          reasons.push('Lange nicht gekocht');
        }
      }

      if (options.vegetarianOnly) {
        reasons.push('Vegetarisch');
      }

      return { recipe, score, availableRatioLabel, reasons };
    });

    scored.sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name, 'de'));

    // Startdatum: nächster Montag bei "nächste Woche", sonst ab morgen
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (options.nextWeek) {
      const day = start.getDay(); // 0=So .. 6=Sa
      const daysUntilNextMonday = day === 0 ? 1 : 8 - day;
      start.setDate(start.getDate() + daysUntilNextMonday);
    } else {
      start.setDate(start.getDate() + 1);
    }

    return scored.slice(0, Math.min(7, Math.max(1, options.count))).map((entry, idx) => {
      const target = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx);
      const y = target.getFullYear();
      const m = String(target.getMonth() + 1).padStart(2, '0');
      const d = String(target.getDate()).padStart(2, '0');
      const dateIso = `${y}-${m}-${d}`;
      return {
        dayOffset: idx,
        dateIso,
        weekdayLabel: getGermanWeekdayLabel(dateIso),
        recipeId: entry.recipe.id,
        recipeName: entry.recipe.name,
        category: entry.recipe.category || 'Hauptgericht',
        score: entry.score,
        availableRatioLabel: entry.availableRatioLabel,
        reasons: entry.reasons,
        selected: true,
      };
    });
  }

  public summarizeTimers(
    query: string,
    timers: ReadonlyArray<SharedTimerRecord>,
    nowMs = Date.now(),
  ): TimerSummaryProposalItem[] {
    const timerService = SharedTimerService.getInstance();
    const active = timers.filter(t => t.state === 'running' || t.state === 'paused');
    const qNorm = normalizePantryName(query);
    const filtered = qNorm
      ? active.filter(t => normalizePantryName(t.title).includes(qNorm))
      : active;
    return filtered.map(t => {
      const remainingMs = timerService.computeRemainingMs(t, nowMs);
      return {
        id: t.id,
        title: t.title,
        state: t.state,
        remainingMs,
        remainingDisplay: formatTimerDuration(remainingMs),
      };
    });
  }
}
