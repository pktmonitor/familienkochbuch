import { DatabaseService } from './database-service';
import {
  DEFAULT_LOCAL_VOICE_SETTINGS,
  LOCAL_VOICE_SETTINGS_KEY,
  type LocalLlmBackend,
  type LocalModelSpec,
  type LocalVoiceSettings,
  type ParsedVoiceIntent,
  type VoiceActionProposal,
  type VoiceQuantityItem,
  type VoiceRecipeDraftProposal,
  type VoiceShoppingAdapter,
} from './local-voice-types';
import { normalizePantryName, PantryRepository, type PantryItem } from './pantry-repository';
import type { Recipe } from './recipe-repository';
import { SharedTimerService } from './shared-timer-service';
import { ShoppingRepository } from './shopping-repository';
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
    name: 'whisper.cpp (tiny / base / small, GGML)',
    runtime: 'whisper-cpp',
    diskSizeLabel: 'tiny: ~31–75 MiB · base: ~57–142 MiB · small: ~181–466 MiB',
    ramRequirementLabel: 'tiny: ~270–350 MB · base: ~400–500 MB · small: ~1,0–1,2 GB',
    accelerationLabel: 'CPU (ARM NEON, Release-Build empfohlen)',
    licenseLabel: 'MIT-Lizenz (whisper.cpp & ggml)',
    statusLabel: 'Geprüft, nicht im APK gebündelt',
    notes:
      'Gute Alternative für Android 7–11 oder Geräte ohne System-Offline-Paket. Erfordert native NDK-/CMake-JNI-Einbindung und manuell heruntergeladene GGML-Gewichte.',
  },
  {
    id: 'litert-lm-android',
    name: 'LiteRT-LM (Google AI Edge, .litertlm)',
    runtime: 'litert-lm',
    diskSizeLabel: 'ca. 165–500 MB (klein) bis 1,5–2,6 GB (Gemma 3n / 4 E2B)',
    ramRequirementLabel: 'Empfohlen mindestens 4–8 GB Geräte-RAM',
    accelerationLabel: 'CPU, GPU oder NPU (modell- & geräteabhängig)',
    licenseLabel:
      'Runtime: Apache 2.0 · Gewichte separat (Gemma 3n: Gemma Terms · Gemma 4 / Qwen: meist Apache 2.0 · Llama: Custom)',
    statusLabel: 'Schnittstelle vorbereitet, nicht im APK gebündelt',
    notes:
      'Benötigt Kotlin 2.3+ Compiler-Metadaten (das aktuelle Android-Projekt nutzt reine Java-Plugins). Große .litertlm-Dateien gehören niemals in das APK, sondern in einen optionalen lokalen Speicherordner.',
  },
];

export class LocalVoiceAiService {
  private static instance: LocalVoiceAiService;
  private readonly database = DatabaseService.getInstance();
  private llmBackend: LocalLlmBackend = new DisabledLocalLlmBackend();

  private constructor() {}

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
    return this.llmBackend;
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
          addToExisting: sameUnit && item.quantity !== null && existing.quantity !== null,
          storageLocationId: existing.storage_location_id,
        };
      }
      return {
        ...item,
        existingPantryItemId: null,
        existingPantryLabel: undefined,
        addToExisting: false,
        storageLocationId: null,
      };
    });
  }

  /**
   * Analysiert Spracheingabe / Text lokal und erstellt eine Vorschau (OHNE Daten zu ändern).
   */
  public async analyzeCommand(
    rawText: string,
    context: {
      recipes: ReadonlyArray<Recipe>;
      pantryItems: ReadonlyArray<PantryItem>;
    },
  ): Promise<VoiceActionProposal> {
    let intent: ParsedVoiceIntent = parseVoiceCommand(rawText);

    // Optionales lokales Sprachmodell für Rezeptentwürfe, nur wenn tatsächlich verfügbar.
    if (intent.kind === 'recipe_create_draft' && this.llmBackend.isAvailable()) {
      try {
        const enhanced = await this.llmBackend.generateRecipeDraft(rawText);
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

      case 'shopping_add':
        return {
          id,
          intent,
          title: 'Einkaufsliste ergänzen',
          summary: `${intent.items.length} Artikel erkannt. Sie werden nach Bestätigung in die bestehende Einkaufsliste übernommen.`,
          requiresConfirmation: true,
          warnings,
          matchedRecipes: [],
          selectedRecipe: null,
        };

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
        const exact = matched[0]
          ? context.recipes.find(r => r.id === matched[0].id) ?? null
          : null;
        if (!exact) {
          warnings.push(
            `Für „${intent.query}“ liegt lokal kein Rezept vor. Ohne lokales Sprachmodell erfindet die App keine Zubereitung als gesicherte Tatsache.`,
          );
        }
        return {
          id,
          intent,
          title: exact ? `Rezept: ${exact.name}` : 'Kein lokales Rezept gefunden',
          summary: exact
            ? `${exact.ingredients.length} Zutaten · ${exact.steps.length} Schritte (aus deiner lokalen Datenbank)`
            : `Kein lokaler Treffer für „${intent.query}“. Du kannst stattdessen einen editierbaren Entwurf anlegen.`,
          requiresConfirmation: false,
          warnings,
          matchedRecipes: matched,
          selectedRecipe: exact,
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
    }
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
}
