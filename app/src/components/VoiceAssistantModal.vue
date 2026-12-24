<template>
  <div
    v-if="visible"
    class="voice-modal-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="voice-modal-title"
    @click.self="closeModal"
  >
    <div class="voice-modal-sheet">
      <header class="voice-modal-header">
        <div>
          <h2 id="voice-modal-title">Lokale Sprachsteuerung</h2>
          <p class="voice-modal-subtitle">
            Verarbeitung ausschließlich auf diesem Gerät — keine Cloud-KI, keine Speicherung von Tonaufnahmen.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-icon"
          aria-label="Schließen"
          @click="closeModal"
        >
          ✕
        </button>
      </header>

      <!-- Transparenter Engine- & Datenschutzstatus -->
      <div class="voice-status-bar" role="status">
        <span class="status-badge" :class="speechBadgeClass">
          {{ speechStatusLabel }}
        </span>
        <span class="status-badge status-badge-muted">
          {{ llmStatusLabel }}
        </span>
      </div>

      <!-- Mikrofon-Steuerung (nur aktiv auf Tastendruck) -->
      <div class="voice-mic-section">
        <button
          v-if="!isListening"
          type="button"
          class="voice-mic-button"
          :class="{ 'is-disabled': !canUseLocalSpeech }"
          :disabled="!canUseLocalSpeech || busy"
          @click="startListening"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
          <span>{{ canUseLocalSpeech ? 'Jetzt sprechen' : 'Lokale Spracheingabe nicht verfügbar' }}</span>
        </button>

        <button
          v-else
          type="button"
          class="voice-mic-button is-active"
          @click="stopListeningNow"
        >
          <span class="voice-pulse-dot" aria-hidden="true"></span>
          <span>{{ listeningLabel }} — Tippen zum Beenden</span>
        </button>

        <p v-if="!canUseLocalSpeech" class="voice-fallback-hint">
          {{ unavailableSpeechHint }}
        </p>
        <p v-else-if="partialTranscript" class="voice-partial-text">
          „{{ partialTranscript }}“
        </p>
      </div>

      <!-- Normale Texteingabe als gleichwertiger Fallback -->
      <form class="voice-text-form" @submit.prevent="analyzeText">
        <label for="voice-command-input" class="voice-label">
          Befehl als Text eingeben oder Spracheingabe prüfen:
        </label>
        <div class="voice-input-row">
          <input
            id="voice-command-input"
            v-model="commandText"
            type="text"
            class="voice-text-input"
            placeholder="z. B. Füge zwei Liter Milch zum Vorrat hinzu."
            maxlength="1000"
            autocomplete="off"
          />
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="busy || !commandText.trim()"
          >
            Prüfen
          </button>
        </div>
      </form>

      <!-- Klickbare Beispiele -->
      <div class="voice-examples" aria-label="Beispielbefehle">
        <button
          v-for="example in visibleExamples"
          :key="example"
          type="button"
          class="voice-example-btn"
          @click="useExample(example)"
        >
          {{ example }}
        </button>
      </div>

      <!-- Fehlermeldung / Erfolgsmeldung -->
      <div v-if="errorMessage" class="voice-alert is-error" role="alert">
        {{ errorMessage }}
      </div>
      <div v-if="successMessage" class="voice-alert is-success" role="status">
        {{ successMessage }}
      </div>

      <!-- Strukturierte Vorschau vor jeder Datenänderung -->
      <section v-if="proposal" class="voice-proposal-card" aria-live="polite">
        <div class="voice-proposal-header">
          <h3>{{ proposal.title }}</h3>
          <p>{{ proposal.summary }}</p>
        </div>

        <ul v-if="proposal.warnings.length > 0" class="voice-warning-list">
          <li v-for="(warning, idx) in proposal.warnings" :key="'w-' + idx">
            {{ warning }}
          </li>
        </ul>

        <!-- Vorschau: Vorrat -->
        <div v-if="proposal.intent.kind === 'pantry_add'" class="voice-editable-list">
          <div
            v-for="(item, idx) in editablePantryItems"
            :key="'pantry-item-' + idx"
            class="voice-editable-row"
          >
            <input
              v-model="item.name"
              type="text"
              class="voice-field-input voice-field-name"
              aria-label="Artikelname"
            />
            <input
              v-model.number="item.quantity"
              type="number"
              min="0"
              step="any"
              class="voice-field-input voice-field-qty"
              aria-label="Menge"
              placeholder="Menge"
            />
            <input
              v-model="item.unit"
              type="text"
              class="voice-field-input voice-field-unit"
              aria-label="Einheit"
              placeholder="Einheit"
            />
            <label v-if="item.existingPantryItemId" class="voice-dup-toggle">
              <input v-model="item.addToExisting" type="checkbox" />
              <span>Zu bestehendem Vorrat aufstocken: {{ item.existingPantryLabel }}</span>
            </label>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editablePantryItems.every(i => !i.name.trim())"
              @click="confirmPantryAdditions"
            >
              Bestätigen &amp; speichern
            </button>
          </div>
        </div>

        <!-- Vorschau: Einkaufsliste (delegiert an bestehendes ShoppingRepository) -->
        <div v-else-if="proposal.intent.kind === 'shopping_add'" class="voice-editable-list">
          <div
            v-for="(item, idx) in editableShoppingItems"
            :key="'shop-item-' + idx"
            class="voice-editable-row"
          >
            <input
              v-model="item.name"
              type="text"
              class="voice-field-input voice-field-name"
              aria-label="Einkaufsartikel"
            />
            <input
              v-model.number="item.quantity"
              type="number"
              min="0"
              step="any"
              class="voice-field-input voice-field-qty"
              aria-label="Menge"
              placeholder="Menge"
            />
            <input
              v-model="item.unit"
              type="text"
              class="voice-field-input voice-field-unit"
              aria-label="Einheit"
              placeholder="Einheit"
            />
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editableShoppingItems.every(i => !i.name.trim())"
              @click="confirmShoppingAdditions"
            >
              Auf Einkaufsliste setzen
            </button>
          </div>
        </div>

        <!-- Vorschau: Timer -->
        <div v-else-if="proposal.intent.kind === 'timer_start'" class="voice-editable-list">
          <div class="voice-editable-row">
            <input
              v-model="editableTimerTitle"
              type="text"
              class="voice-field-input voice-field-name"
              aria-label="Timer-Name"
            />
            <input
              v-model.number="editableTimerMinutes"
              type="number"
              min="0"
              max="1440"
              class="voice-field-input voice-field-qty"
              aria-label="Minuten"
            />
            <span class="voice-inline-unit">Min.</span>
            <input
              v-model.number="editableTimerSeconds"
              type="number"
              min="0"
              max="59"
              class="voice-field-input voice-field-qty"
              aria-label="Sekunden"
            />
            <span class="voice-inline-unit">Sek.</span>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editableTimerTotalMs < 1000"
              @click="confirmTimerStart"
            >
              Timer starten
            </button>
          </div>
        </div>

        <!-- Vorschau: Rezeptentwurf (wird ins Formular übernommen, nie ungefragt gespeichert) -->
        <div v-else-if="proposal.intent.kind === 'recipe_create_draft'" class="voice-draft-box">
          <dl class="voice-draft-meta">
            <div>
              <dt>Name</dt>
              <dd>{{ proposal.intent.draft.name }}</dd>
            </div>
            <div>
              <dt>Kategorie-Vorschlag</dt>
              <dd>{{ proposal.intent.draft.category || 'Hauptgericht' }}</dd>
            </div>
            <div>
              <dt>Portionen</dt>
              <dd>{{ proposal.intent.draft.default_servings }}</dd>
            </div>
            <div>
              <dt>Erkannte Zutaten</dt>
              <dd>
                {{
                  proposal.intent.draft.ingredients
                    .map(i => i.name)
                    .filter(Boolean)
                    .join(', ') || 'Noch keine — im Formular ergänzbar'
                }}
              </dd>
            </div>
          </dl>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              @click="confirmOpenRecipeDraft"
            >
              Im Rezeptformular bearbeiten
            </button>
          </div>
        </div>

        <!-- Vorschau: Rezept erklären (nur echte lokale Rezepte) -->
        <div v-else-if="proposal.intent.kind === 'recipe_explain'" class="voice-explain-box">
          <template v-if="proposal.selectedRecipe">
            <p class="voice-explain-desc">
              <strong>{{ proposal.selectedRecipe.name }}</strong>
              <span v-if="proposal.selectedRecipe.default_servings"> · {{ proposal.selectedRecipe.default_servings }} Portionen</span>
            </p>
            <ul class="voice-explain-steps">
              <li v-for="(step, idx) in proposal.selectedRecipe.steps.slice(0, 6)" :key="'exp-' + idx">
                {{ step }}
              </li>
            </ul>
            <div class="voice-proposal-actions">
              <button
                type="button"
                class="btn btn-secondary"
                @click="openRecipeDetail(proposal.selectedRecipe.id)"
              >
                Rezept öffnen
              </button>
              <button
                type="button"
                class="btn btn-primary"
                @click="confirmStartCooking(proposal.selectedRecipe)"
              >
                Jetzt kochen
              </button>
            </div>
          </template>
          <template v-else>
            <div class="voice-proposal-actions">
              <button type="button" class="btn btn-secondary" @click="clearProposal">
                Schließen
              </button>
              <button
                type="button"
                class="btn btn-primary"
                @click="turnExplainIntoDraft"
              >
                Als Rezeptentwurf anlegen
              </button>
            </div>
          </template>
        </div>

        <!-- Vorschau: Kochmodus starten -->
        <div v-else-if="proposal.intent.kind === 'cooking_start'" class="voice-editable-list">
          <div v-if="proposal.matchedRecipes.length > 0" class="voice-recipe-choices">
            <button
              v-for="candidate in proposal.matchedRecipes"
              :key="candidate.id"
              type="button"
              class="voice-choice-btn"
              :class="{ 'is-selected': selectedCookingRecipeId === candidate.id }"
              @click="selectedCookingRecipeId = candidate.id"
            >
              <strong>{{ candidate.name }}</strong>
              <span v-if="candidate.category">{{ candidate.category }}</span>
            </button>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!selectedCookingRecipeId"
              @click="confirmStartCookingById"
            >
              Kochmodus starten
            </button>
          </div>
        </div>

        <!-- Kochmodus-Schrittbefehle -->
        <div
          v-else-if="
            proposal.intent.kind === 'cooking_next_step' ||
            proposal.intent.kind === 'cooking_prev_step' ||
            proposal.intent.kind === 'cooking_complete_step' ||
            proposal.intent.kind === 'cooking_pause'
          "
          class="voice-proposal-actions"
        >
          <button type="button" class="btn btn-secondary" @click="clearProposal">
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!cookingModeActive"
            @click="confirmCookingStepAction"
          >
            {{ cookingModeActive ? 'Jetzt ausführen' : 'Kochmodus ist nicht aktiv' }}
          </button>
        </div>

        <!-- Unbekannter Befehl -->
        <div v-else class="voice-proposal-actions">
          <button type="button" class="btn btn-secondary" @click="clearProposal">
            Neu eingeben
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PluginListenerHandle } from '@capacitor/core';
import { computed, onUnmounted, ref, watch } from 'vue';
import {
  addLocalListeningStateListener,
  cancelLocalListening,
  getLocalVoiceCapabilities,
  startLocalOnDeviceListening,
  stopLocalListening,
} from '../services/local-voice-plugin';
import {
  createRepositoryVoiceShoppingAdapter,
  LocalVoiceAiService,
} from '../services/local-voice-service';
import type {
  ListeningState,
  LocalVoiceCapabilities,
  LocalVoiceSettings,
  VoiceActionProposal,
  VoiceQuantityItem,
  VoiceRecipeDraftProposal,
} from '../services/local-voice-types';
import type { PantryItem } from '../services/pantry-repository';
import type { Recipe } from '../services/recipe-repository';
import { buildDeterministicRecipeDraft } from '../services/voice-command-parser';

export type CookingVoiceStepCommand = 'next' | 'prev' | 'complete' | 'pause';

const props = defineProps<{
  visible: boolean;
  settings: LocalVoiceSettings;
  recipes: ReadonlyArray<Recipe>;
  pantryItems: ReadonlyArray<PantryItem>;
  cookingModeActive: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'pantry-updated'): void;
  (e: 'shopping-updated'): void;
  (e: 'timer-started'): void;
  (e: 'open-recipe-draft', draft: VoiceRecipeDraftProposal): void;
  (e: 'open-recipe-detail', recipeId: string): void;
  (e: 'start-cooking', recipe: Recipe): void;
  (e: 'cooking-step-command', command: CookingVoiceStepCommand): void;
}>();

const voiceService = LocalVoiceAiService.getInstance();
const shoppingAdapter = createRepositoryVoiceShoppingAdapter();

const capabilities = ref<LocalVoiceCapabilities | null>(null);
const commandText = ref('');
const partialTranscript = ref('');
const listeningState = ref<ListeningState>('idle');
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const successMessage = ref<string | null>(null);
const proposal = ref<VoiceActionProposal | null>(null);

const editablePantryItems = ref<VoiceQuantityItem[]>([]);
const editableShoppingItems = ref<VoiceQuantityItem[]>([]);
const editableTimerTitle = ref('Sprach-Timer');
const editableTimerMinutes = ref(10);
const editableTimerSeconds = ref(0);
const selectedCookingRecipeId = ref<string | null>(null);

let listenerHandle: PluginListenerHandle | null = null;

const isListening = computed(() => listeningState.value !== 'idle');

const canUseLocalSpeech = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') return false;
  return Boolean(
    capabilities.value?.platform === 'android' &&
    capabilities.value?.supportsOnDeviceSpeechApi &&
    capabilities.value?.onDeviceSpeechAvailable,
  );
});

const speechStatusLabel = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') {
    return 'Nur Texteingabe gewählt';
  }
  if (!capabilities.value) return 'Gerät wird geprüft …';
  if (capabilities.value.platform === 'web') return 'Web-Vorschau: Nur Texteingabe';
  if (!capabilities.value.supportsOnDeviceSpeechApi) return 'Android < 12: Nur Texteingabe';
  if (!capabilities.value.onDeviceSpeechAvailable) return 'Kein Offline-Sprachpaket';
  return 'Lokal auf dem Gerät (On-Device)';
});

const speechBadgeClass = computed(() =>
  canUseLocalSpeech.value ? 'status-badge-success' : 'status-badge-muted',
);

const llmStatusLabel = computed(() =>
  voiceService.getLocalLlmBackend().isAvailable()
    ? `Lokales Modell: ${voiceService.getLocalLlmBackend().displayName}`
    : 'Lokales Sprachmodell: nicht installiert (Regel-Parser)',
);

const unavailableSpeechHint = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') {
    return 'In den Einstellungen ist „Nur Texteingabe“ gewählt. Du kannst alle Befehle direkt eintippen.';
  }
  if (capabilities.value?.platform === 'web') {
    return 'Browser-Spracherkennung wird bewusst nicht genutzt, da sie Tonaufnahmen meist in die Cloud überträgt. Nutze hier die Texteingabe.';
  }
  if (capabilities.value && !capabilities.value.supportsOnDeviceSpeechApi) {
    return 'Android 12 (API 31) oder neuer ist für die geräteinterne Spracherkennung nötig. Es erfolgt kein Cloud-Fallback.';
  }
  return 'Installiere ein lokales Offline-Sprachpaket für Deutsch in den Android-Systemeinstellungen oder nutze die Texteingabe.';
});

const listeningLabel = computed(() => {
  switch (listeningState.value) {
    case 'starting':
      return 'Starte lokal …';
    case 'speaking':
      return 'Erkenne lokal …';
    case 'processing':
      return 'Verarbeite lokal …';
    default:
      return 'Höre lokal zu …';
  }
});

const visibleExamples = computed(() =>
  props.cookingModeActive
    ? [
        'Gehe zum nächsten Kochschritt.',
        'Stelle einen Timer auf 15 Minuten.',
        'Vorheriger Schritt.',
        'Kochmodus pausieren.',
      ]
    : [
        'Füge zwei Liter Milch und sechs Eier zum Vorrat hinzu.',
        'Setze Milch, Butter und Eier auf meine Einkaufsliste.',
        'Stelle einen Timer auf 15 Minuten.',
        'Erstelle ein Rezept für Kartoffelauflauf.',
      ],
);

const editableTimerTotalMs = computed(() => {
  const mins = Math.max(0, Number(editableTimerMinutes.value) || 0);
  const secs = Math.max(0, Number(editableTimerSeconds.value) || 0);
  return Math.round((mins * 60 + secs) * 1000);
});

async function initModal(): Promise<void> {
  errorMessage.value = null;
  successMessage.value = null;
  capabilities.value = await getLocalVoiceCapabilities();
  if (!listenerHandle) {
    listenerHandle = await addLocalListeningStateListener(event => {
      listeningState.value = event.state;
      partialTranscript.value = event.partialText || '';
    });
  }
}

watch(
  () => props.visible,
  async visible => {
    if (visible) {
      await initModal();
    } else {
      await cancelLocalListening();
      listeningState.value = 'idle';
      partialTranscript.value = '';
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  void cancelLocalListening();
  if (listenerHandle) {
    void listenerHandle.remove();
    listenerHandle = null;
  }
});

async function startListening(): Promise<void> {
  if (!canUseLocalSpeech.value || isListening.value) return;
  errorMessage.value = null;
  successMessage.value = null;
  partialTranscript.value = '';
  listeningState.value = 'starting';
  try {
    const result = await startLocalOnDeviceListening(props.settings.locale || 'de-DE');
    listeningState.value = 'idle';
    if (result.cancelled) return;
    if (result.errorCode && result.errorMessage) {
      errorMessage.value = result.errorMessage;
      return;
    }
    if (result.transcript.trim()) {
      commandText.value = result.transcript.trim();
      await analyzeText();
    }
  } catch (err) {
    listeningState.value = 'idle';
    errorMessage.value =
      err instanceof Error ? err.message : 'Lokale Spracheingabe konnte nicht gestartet werden.';
  }
}

async function stopListeningNow(): Promise<void> {
  await stopLocalListening();
}

function hydrateEditableProposal(next: VoiceActionProposal): void {
  proposal.value = next;
  if (next.intent.kind === 'pantry_add') {
    editablePantryItems.value = next.intent.items.map(item => ({ ...item }));
  } else if (next.intent.kind === 'shopping_add') {
    editableShoppingItems.value = next.intent.items.map(item => ({ ...item }));
  } else if (next.intent.kind === 'timer_start') {
    editableTimerTitle.value = next.intent.title;
    const totalSec = Math.round(next.intent.durationMs / 1000);
    editableTimerMinutes.value = Math.floor(totalSec / 60);
    editableTimerSeconds.value = totalSec % 60;
  } else if (next.intent.kind === 'cooking_start') {
    selectedCookingRecipeId.value =
      next.selectedRecipe?.id ?? next.matchedRecipes[0]?.id ?? null;
  }
}

async function analyzeText(): Promise<void> {
  const clean = commandText.value.trim();
  if (!clean) return;
  busy.value = true;
  errorMessage.value = null;
  successMessage.value = null;
  try {
    const next = await voiceService.analyzeCommand(clean, {
      recipes: props.recipes,
      pantryItems: props.pantryItems,
    });
    hydrateEditableProposal(next);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Befehl konnte nicht analysiert werden.';
  } finally {
    busy.value = false;
  }
}

function useExample(text: string): void {
  commandText.value = text;
  void analyzeText();
}

function clearProposal(): void {
  proposal.value = null;
  errorMessage.value = null;
}

async function confirmPantryAdditions(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    const res = await voiceService.applyApprovedPantryAdditions(editablePantryItems.value);
    emit('pantry-updated');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Vorrat aktualisiert: ${res.createdCount} neu, ${res.updatedCount} aufgestockt.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Vorrat konnte nicht aktualisiert werden.';
  } finally {
    busy.value = false;
  }
}

async function confirmShoppingAdditions(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    const res = await shoppingAdapter.addApprovedItems(
      editableShoppingItems.value.map(item => ({
        name: item.name,
        quantity: item.quantity === null || Number.isNaN(Number(item.quantity)) ? null : Number(item.quantity),
        unit: item.unit,
        category: item.categorySuggestion,
      })),
    );
    emit('shopping-updated');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Einkaufsliste aktualisiert: ${res.addedCount} neu, ${res.updatedCount} ergänzt.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Einkaufsliste konnte nicht aktualisiert werden.';
  } finally {
    busy.value = false;
  }
}

async function confirmTimerStart(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await voiceService.applyApprovedTimer(editableTimerTitle.value, editableTimerTotalMs.value);
    emit('timer-started');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Timer „${editableTimerTitle.value || 'Sprach-Timer'}“ gestartet.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    busy.value = false;
  }
}

function confirmOpenRecipeDraft(): void {
  if (!proposal.value || proposal.value.intent.kind !== 'recipe_create_draft') return;
  const draft = proposal.value.intent.draft;
  proposal.value = null;
  emit('open-recipe-draft', draft);
}

function turnExplainIntoDraft(): void {
  if (!proposal.value || proposal.value.intent.kind !== 'recipe_explain') return;
  const draft = buildDeterministicRecipeDraft(
    `Erstelle ein Rezept für ${proposal.value.intent.query}`,
  );
  proposal.value = null;
  emit('open-recipe-draft', draft);
}

function openRecipeDetail(recipeId: string): void {
  proposal.value = null;
  emit('open-recipe-detail', recipeId);
}

function confirmStartCooking(recipe: Recipe): void {
  proposal.value = null;
  emit('start-cooking', recipe);
}

function confirmStartCookingById(): void {
  if (!selectedCookingRecipeId.value) return;
  const match = props.recipes.find(r => r.id === selectedCookingRecipeId.value);
  if (!match) return;
  confirmStartCooking(match);
}

function confirmCookingStepAction(): void {
  if (!proposal.value || !props.cookingModeActive) return;
  const kind = proposal.value.intent.kind;
  proposal.value = null;
  commandText.value = '';
  if (kind === 'cooking_next_step') emit('cooking-step-command', 'next');
  else if (kind === 'cooking_prev_step') emit('cooking-step-command', 'prev');
  else if (kind === 'cooking_complete_step') emit('cooking-step-command', 'complete');
  else if (kind === 'cooking_pause') emit('cooking-step-command', 'pause');
  emit('close');
}

function closeModal(): void {
  void cancelLocalListening();
  listeningState.value = 'idle';
  emit('close');
}
</script>

<style scoped>
.voice-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: var(--space-3);
  background: rgba(15, 23, 42, 0.56);
}

@media (min-width: 640px) {
  .voice-modal-overlay {
    align-items: center;
  }
}

.voice-modal-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 92vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-elevated);
}

.voice-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.voice-modal-header h2 {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
}

.voice-modal-subtitle {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-status-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.voice-mic-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-mic-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 54px;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-base);
  font-weight: 700;
}

.voice-mic-button svg {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}

.voice-mic-button.is-active {
  border-color: var(--color-danger-border, #c94a3a);
  background: var(--color-danger-soft, #fdecea);
  color: var(--color-danger-text, #8c2318);
}

.voice-mic-button.is-disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.voice-pulse-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: currentColor;
}

.voice-fallback-hint,
.voice-partial-text {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-partial-text {
  font-style: italic;
}

.voice-text-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.voice-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.voice-input-row {
  display: flex;
  gap: var(--space-2);
}

.voice-text-input,
.voice-field-input {
  min-height: 44px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.voice-text-input {
  flex: 1;
  min-width: 0;
}

.voice-examples {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.voice-example-btn {
  padding: 6px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  text-align: left;
}

.voice-alert {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
}

.voice-alert.is-error {
  border: 1px solid var(--color-danger-border, #c94a3a);
  background: var(--color-danger-soft, #fdecea);
  color: var(--color-danger-text, #8c2318);
}

.voice-alert.is-success {
  border: 1px solid var(--color-success-border, #2e7d32);
  background: var(--color-success-soft, #edf7ee);
  color: var(--color-success-text, #1b5e20);
}

.voice-proposal-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-elevated);
}

.voice-proposal-header h3 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.voice-proposal-header p {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-warning-list {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-sm);
  color: var(--color-accent-text);
}

.voice-editable-list,
.voice-draft-box,
.voice-explain-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-editable-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.voice-field-name {
  flex: 1 1 160px;
  min-width: 0;
}

.voice-field-qty {
  width: 82px;
}

.voice-field-unit {
  width: 96px;
}

.voice-inline-unit {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-dup-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-draft-meta {
  display: grid;
  gap: var(--space-2);
  margin: 0;
}

.voice-draft-meta dt {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-muted);
}

.voice-draft-meta dd {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-explain-desc {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-explain-steps {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-recipe-choices {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-choice-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  text-align: left;
}

.voice-choice-btn.is-selected {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
}

.voice-choice-btn span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-proposal-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
