<template>
  <div
    v-if="visible && result"
    class="modal-overlay pantry-check-overlay"
    @click.self="emit('close')"
  >
    <section
      class="modal-content pantry-check-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-check-modal-title"
      @click.stop
    >
      <header class="pantry-check-modal-header">
        <div>
          <p class="pantry-check-kicker">
            {{ result.scope === 'today' ? 'Vorratsprüfung · Heute' : 'Vorratsprüfung · Woche' }}
          </p>
          <h2 id="pantry-check-modal-title">
            {{ scopeTitle }}
          </h2>
          <p class="pantry-check-subtitle">
            {{ subtitle }}
            <span v-if="lastSyncedLabel" class="pantry-check-sync-hint">
              · Zuletzt synchronisiert: {{ lastSyncedLabel }}
            </span>
          </p>
        </div>

        <button
          type="button"
          class="btn-icon btn-ghost"
          aria-label="Detailansicht schließen"
          @click="emit('close')"
        >
          ×
        </button>
      </header>

      <div
        class="pantry-check-summary-banner"
        :class="bannerToneClass"
        role="status"
      >
        <strong class="pantry-check-summary-headline">{{ result.headline }}</strong>
        <p v-if="result.summaryText" class="pantry-check-summary-text">
          {{ result.summaryText }}
        </p>
      </div>

      <p v-if="feedbackMessage" class="pantry-check-feedback" role="status">
        {{ feedbackMessage }}
      </p>
      <p v-if="feedbackError" class="pantry-check-feedback is-error" role="alert">
        {{ feedbackError }}
      </p>

      <div
        class="pantry-check-tabs"
        role="tablist"
        aria-label="Zutaten nach Status filtern"
      >
        <button
          type="button"
          role="tab"
          class="pantry-check-tab"
          :class="{ 'is-active': activeFilter === 'all' }"
          :aria-selected="activeFilter === 'all'"
          @click="activeFilter = 'all'"
        >
          Alle ({{ result.items.length }})
        </button>
        <button
          type="button"
          role="tab"
          class="pantry-check-tab is-missing"
          :class="{ 'is-active': activeFilter === 'missing' }"
          :aria-selected="activeFilter === 'missing'"
          @click="activeFilter = 'missing'"
        >
          Fehlt ({{ result.missingCount }})
        </button>
        <button
          type="button"
          role="tab"
          class="pantry-check-tab is-warning"
          :class="{ 'is-active': activeFilter === 'needs-check' }"
          :aria-selected="activeFilter === 'needs-check'"
          @click="activeFilter = 'needs-check'"
        >
          Noch zuordnen ({{ result.needsCheckCount }})
        </button>
        <button
          type="button"
          role="tab"
          class="pantry-check-tab is-ok"
          :class="{ 'is-active': activeFilter === 'available' }"
          :aria-selected="activeFilter === 'available'"
          @click="activeFilter = 'available'"
        >
          Vorhanden ({{ result.availableCount }})
        </button>
        <button
          v-if="result.optedOutCount > 0"
          type="button"
          role="tab"
          class="pantry-check-tab"
          :class="{ 'is-active': activeFilter === 'opted-out' }"
          :aria-selected="activeFilter === 'opted-out'"
          @click="activeFilter = 'opted-out'"
        >
          Ausgenommen ({{ result.optedOutCount }})
        </button>
      </div>

      <div v-if="filteredItems.length === 0" class="pantry-check-empty">
        In dieser Kategorie befinden sich aktuell keine Zutaten.
      </div>

      <ul v-else class="pantry-check-list">
        <li
          v-for="item in filteredItems"
          :key="item.key"
          class="pantry-check-row"
          :class="`is-${item.status}`"
        >
          <div class="pantry-check-row-top">
            <div class="pantry-check-row-title">
              <strong>{{ item.name }}</strong>
              <span
                v-if="item.matchedPantryItemName && item.matchedPantryItemName !== item.name"
                class="pantry-check-matched-name"
              >
                → {{ item.matchedPantryItemName }}
              </span>
            </div>

            <span class="pantry-check-status-tag" :class="`is-${item.status}`">
              {{ statusLabel(item.status) }}
            </span>
          </div>

          <div class="pantry-check-metrics tabular-nums">
            <div class="pantry-check-metric">
              <span class="pantry-check-metric-label">Gesamtbedarf</span>
              <strong>{{ item.requiredDisplay }}</strong>
            </div>
            <div class="pantry-check-metric">
              <span class="pantry-check-metric-label">Vorhanden</span>
              <strong>{{ item.availableDisplay }}</strong>
            </div>
            <div class="pantry-check-metric">
              <span class="pantry-check-metric-label">Es fehlen</span>
              <strong :class="{ 'is-shortfall-text': item.status === 'missing' }">
                {{ item.shortfallDisplay }}
              </strong>
            </div>
          </div>

          <p
            v-if="item.status !== 'available' && item.reason"
            class="pantry-check-reason"
            :class="`is-${item.status}`"
          >
            {{ item.reason }}
          </p>

          <div v-if="item.matchedLocationLabel || item.onShoppingList" class="pantry-check-meta-row">
            <span v-if="item.matchedLocationLabel" class="pantry-check-meta-chip">
              Lagerort: {{ item.matchedLocationLabel }}
            </span>
            <span v-if="item.onShoppingList" class="pantry-check-meta-chip is-shopping">
              Bereits auf Einkaufsliste: {{ item.onShoppingList.display || 'offen' }}
            </span>
          </div>

          <details v-if="item.sourceMeals.length > 0" class="pantry-check-sources" :open="result.scope === 'week' && item.sourceMeals.length > 1">
            <summary>
              {{
                item.sourceMeals.length === 1
                  ? `Benötigt für: ${sourceHeadline(item.sourceMeals[0])}`
                  : `Benötigt für ${item.sourceMeals.length} Mahlzeiten`
              }}
            </summary>
            <ul>
              <li
                v-for="(src, idx) in item.sourceMeals"
                :key="`${item.key}-src-${idx}`"
              >
                <span class="pantry-check-src-label">{{ src.weekdayLabel || src.planDate }}</span>
                <span>
                  {{ src.recipeName }}
                  <span class="tabular-nums">({{ src.servings }} P.)</span>
                </span>
                <strong v-if="src.requiredQuantity !== null" class="tabular-nums">
                  {{ formatPantryCheckQuantity(src.requiredQuantity, src.unit) }}
                </strong>
              </li>
            </ul>
          </details>

          <!-- Aktionen A, B, C, D & Zuordnen -->
          <div class="pantry-check-actions">
            <button
              v-if="item.status !== 'opted-out'"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busy"
              @click="openEditor(item, 'replace')"
            >
              Bestand korrigieren
            </button>

            <button
              v-if="item.status !== 'opted-out'"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busy"
              @click="openEditor(item, 'add')"
            >
              Zugang eintragen
            </button>

            <button
              v-if="item.status === 'missing'"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="emit('add-single-to-shopping', item)"
            >
              {{
                item.onShoppingList
                  ? 'Auf Liste aktualisieren'
                  : 'Zur Einkaufsliste'
              }}
            </button>

            <button
              v-if="item.status === 'needs-check' && pantryItems.length > 0"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busy"
              @click="openLinkEditor(item)"
            >
              Zuordnen
            </button>

            <button
              v-if="item.status !== 'opted-out'"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="emit('set-ingredient-link-mode', item, 'none', null)"
            >
              Nicht verwalten
            </button>

            <button
              v-else
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busy"
              @click="emit('set-ingredient-link-mode', item, 'auto', null)"
            >
              Wieder prüfen
            </button>
          </div>

          <!-- Inline-Formular: Aktion A (ersetzt) oder Aktion B (addiert) -->
          <form
            v-if="editingKey === item.key && (editorMode === 'replace' || editorMode === 'add')"
            class="pantry-check-inline-form"
            @submit.prevent="submitStockEditor(item)"
          >
            <div class="pantry-check-inline-header">
              <strong>
                {{
                  editorMode === 'replace'
                    ? 'Aktion A: Bestand korrigieren (ersetzt Gesamtbestand)'
                    : 'Aktion B: Zugang eintragen (addiert zum Bestand)'
                }}
              </strong>
              <span>
                {{
                  editorMode === 'replace'
                    ? `Ersetzt den gespeicherten Bestand (${item.availableDisplay}) vollständig.`
                    : `Addiert die neue Menge auf ${item.availableDisplay}.`
                }}
              </span>
            </div>

            <div class="pantry-check-inline-fields">
              <label>
                <span>
                  {{ editorMode === 'replace' ? 'Tatsächlich vorhanden' : 'Weitere Menge hinzufügen' }}
                </span>
                <input
                  v-model="editorQuantity"
                  type="number"
                  step="any"
                  min="0"
                  required
                  class="form-control tabular-nums"
                  placeholder="z. B. 1200"
                />
              </label>

              <label>
                <span>Einheit</span>
                <input
                  v-model="editorUnit"
                  type="text"
                  class="form-control"
                  placeholder="g, kg, ml, l, Stück"
                />
              </label>
            </div>

            <div class="pantry-check-inline-buttons">
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                :disabled="busy"
              >
                {{ editorMode === 'replace' ? 'Bestand ersetzen' : 'Zugang addieren' }}
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busy"
                @click="closeEditor"
              >
                Abbrechen
              </button>
            </div>
          </form>

          <!-- Inline-Formular: Manuelle Vorratszuordnung für „Noch zuordnen“ -->
          <form
            v-if="editingKey === item.key && editorMode === 'link'"
            class="pantry-check-inline-form"
            @submit.prevent="submitLinkEditor(item)"
          >
            <div class="pantry-check-inline-header">
              <strong>Vorratsartikel zuordnen</strong>
              <span>Wird an den beteiligten Rezeptzutaten gespeichert und synchronisiert.</span>
            </div>

            <label>
              <span>Vorhandener Artikel</span>
              <select v-model="selectedLinkPantryId" class="form-control" required>
                <option value="" disabled>Bitte Artikel wählen …</option>
                <option
                  v-for="p in sortedPantryItems"
                  :key="p.id"
                  :value="p.id"
                >
                  {{ p.name }} ({{ formatPantryCheckQuantity(p.quantity, p.unit) }})
                </option>
              </select>
            </label>

            <div class="pantry-check-inline-buttons">
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                :disabled="busy || !selectedLinkPantryId"
              >
                Zuordnung speichern
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busy"
                @click="closeEditor"
              >
                Abbrechen
              </button>
            </div>
          </form>
        </li>
      </ul>

      <!-- Optionale Alternative Gerichte (lokal, regelbasiert, ohne KI/Cloud) -->
      <section
        v-if="result.missingCount > 0 && alternativeSuggestions.length > 0"
        class="pantry-check-alternatives"
      >
        <button
          type="button"
          class="pantry-check-alternatives-toggle"
          :aria-expanded="showAlternatives"
          @click="showAlternatives = !showAlternatives"
        >
          <span>Alternative Gerichte finden ({{ alternativeSuggestions.length }})</span>
          <span aria-hidden="true">{{ showAlternatives ? '▲' : '▼' }}</span>
        </button>

        <div v-if="showAlternatives" class="pantry-check-alternatives-body">
          <p class="pantry-check-alternatives-hint">
            Diese Gerichte passen zur Planung und sind mit deinem aktuellen Vorrat ohne Fehlmenge zubereitbar. Eine geplante Mahlzeit wird erst nach deiner Bestätigung ersetzt.
          </p>

          <ul class="pantry-check-alternatives-list">
            <li
              v-for="alt in alternativeSuggestions"
              :key="alt.recipe.id"
              class="pantry-check-alt-row"
            >
              <div>
                <strong>{{ alt.recipe.name }}</strong>
                <span class="pantry-check-alt-reason">{{ alt.reason }}</span>
              </div>

              <div v-if="confirmReplaceRecipeId === alt.recipe.id" class="pantry-check-alt-confirm">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busy"
                  @click="confirmReplace(alt.recipe.id)"
                >
                  Jetzt ersetzen
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :disabled="busy"
                  @click="confirmReplaceRecipeId = null"
                >
                  Abbrechen
                </button>
              </div>
              <button
                v-else-if="canReplaceMeal"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="confirmReplaceRecipeId = alt.recipe.id"
              >
                Vorschlag übernehmen
              </button>
            </li>
          </ul>
        </div>
      </section>

      <footer class="pantry-check-footer">
        <button
          type="button"
          class="btn btn-secondary"
          @click="emit('close')"
        >
          Schließen
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          @click="emit('open-shopping-list')"
        >
          Einkaufsliste öffnen
        </button>
        <button
          v-if="result.missingCount > 0 || result.needsCheckCount > 0"
          type="button"
          class="btn btn-primary"
          @click="emit('add-missing-to-shopping')"
        >
          Fehlende Zutaten zur Einkaufsliste
        </button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { IngredientPantryLinkMode } from '../services/cooking-consumption-types';
import {
  formatPantryCheckQuantity,
  type AlternativeRecipeSuggestion,
  type PantryCheckItem,
  type PantryCheckItemStatus,
  type PantryCheckResult,
  type PantryCheckSourceMeal,
  type PantryStockMutationMode,
} from '../services/pantry-check-service';
import type { PantryItem } from '../services/pantry-repository';

type FilterTab = 'all' | 'missing' | 'needs-check' | 'available' | 'opted-out';
type EditorMode = 'replace' | 'add' | 'link';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    result: PantryCheckResult | null;
    contextLabel?: string;
    pantryItems?: PantryItem[];
    lastSyncAt?: string | null;
    alternativeSuggestions?: AlternativeRecipeSuggestion[];
    canReplaceMeal?: boolean;
    busy?: boolean;
    feedbackMessage?: string | null;
    feedbackError?: string | null;
  }>(),
  {
    contextLabel: '',
    pantryItems: () => [],
    lastSyncAt: null,
    alternativeSuggestions: () => [],
    canReplaceMeal: false,
    busy: false,
    feedbackMessage: null,
    feedbackError: null,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-shopping-list'): void;
  (e: 'add-missing-to-shopping'): void;
  (e: 'add-single-to-shopping', item: PantryCheckItem): void;
  (e: 'mutate-stock', item: PantryCheckItem, mode: PantryStockMutationMode, quantity: number, unit: string): void;
  (e: 'set-ingredient-link-mode', item: PantryCheckItem, mode: IngredientPantryLinkMode, pantryItemId: string | null): void;
  (e: 'replace-planned-meal', recipeId: string): void;
}>();

const activeFilter = ref<FilterTab>('all');
const editingKey = ref<string | null>(null);
const editorMode = ref<EditorMode>('replace');
const editorQuantity = ref('');
const editorUnit = ref('');
const selectedLinkPantryId = ref('');
const showAlternatives = ref(false);
const confirmReplaceRecipeId = ref<string | null>(null);

watch(
  () => [props.visible, props.result?.overallStatus] as const,
  ([visible]) => {
    if (!visible) {
      closeEditor();
      showAlternatives.value = false;
      confirmReplaceRecipeId.value = null;
      return;
    }
    if (props.result?.missingCount && props.result.missingCount > 0) {
      activeFilter.value = 'all';
    } else if (props.result?.needsCheckCount && props.result.needsCheckCount > 0) {
      activeFilter.value = 'needs-check';
    } else {
      activeFilter.value = 'all';
    }
  },
);

const scopeTitle = computed(() =>
  props.result?.scope === 'today'
    ? 'Zutatenbedarf für heute'
    : 'Zutatenbedarf für diese Woche',
);

const subtitle = computed(() => {
  const count = props.result?.plannedMealCount ?? 0;
  const mealText = count === 1 ? '1 offene Mahlzeit' : `${count} offene Mahlzeiten`;
  return props.contextLabel ? `${props.contextLabel} · ${mealText}` : mealText;
});

const lastSyncedLabel = computed(() => {
  if (!props.lastSyncAt) return '';
  try {
    const dt = new Date(props.lastSyncAt);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
});

const bannerToneClass = computed(() => {
  switch (props.result?.overallStatus) {
    case 'missing':
      return 'is-missing';
    case 'needs-check':
      return 'is-warning';
    case 'all-available':
      return 'is-ok';
    default:
      return 'is-neutral';
  }
});

const filteredItems = computed<PantryCheckItem[]>(() => {
  const r = props.result;
  if (!r) return [];
  if (activeFilter.value === 'missing') return r.missingItems;
  if (activeFilter.value === 'needs-check') return r.needsCheckItems;
  if (activeFilter.value === 'available') return r.availableItems;
  if (activeFilter.value === 'opted-out') return r.optedOutItems;
  return r.items;
});

const sortedPantryItems = computed(() =>
  [...props.pantryItems].sort((a, b) => a.name.localeCompare(b.name, 'de-DE')),
);

function sourceHeadline(src: PantryCheckSourceMeal): string {
  return src.weekdayLabel ? `${src.weekdayLabel} – ${src.recipeName}` : src.recipeName;
}

function statusLabel(status: PantryCheckItemStatus): string {
  switch (status) {
    case 'missing':
      return 'Fehlt';
    case 'needs-check':
      return 'Prüfen';
    case 'available':
      return 'Vorhanden';
    case 'opted-out':
      return 'Ausgenommen';
  }
}

function openEditor(item: PantryCheckItem, mode: 'replace' | 'add'): void {
  editingKey.value = item.key;
  editorMode.value = mode;
  if (mode === 'replace') {
    editorQuantity.value =
      item.availableQuantity !== null ? String(item.availableQuantity) : '';
  } else {
    editorQuantity.value =
      item.shortfallQuantity !== null && item.shortfallQuantity > 0
        ? String(item.shortfallQuantity)
        : '';
  }
  editorUnit.value = item.availableUnit || item.shortfallUnit || item.requiredUnit || 'g';
}

function openLinkEditor(item: PantryCheckItem): void {
  editingKey.value = item.key;
  editorMode.value = 'link';
  selectedLinkPantryId.value = item.matchedPantryItemId || '';
}

function closeEditor(): void {
  editingKey.value = null;
  editorQuantity.value = '';
  editorUnit.value = '';
  selectedLinkPantryId.value = '';
}

function submitStockEditor(item: PantryCheckItem): void {
  const num = Number(String(editorQuantity.value).replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return;
  if (editorMode.value === 'add' && num <= 0) return;
  emit('mutate-stock', item, editorMode.value === 'add' ? 'add' : 'replace', num, editorUnit.value.trim());
  closeEditor();
}

function submitLinkEditor(item: PantryCheckItem): void {
  if (!selectedLinkPantryId.value) return;
  emit('set-ingredient-link-mode', item, 'linked', selectedLinkPantryId.value);
  closeEditor();
}

function confirmReplace(recipeId: string): void {
  emit('replace-planned-meal', recipeId);
  confirmReplaceRecipeId.value = null;
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.visible) {
    emit('close');
  }
}

window.addEventListener('keydown', handleKeydown);
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<style scoped>
.pantry-check-overlay {
  z-index: 1200;
}

.pantry-check-modal {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: min(860px, calc(100vw - 24px));
  max-height: min(90vh, 880px);
  overflow: hidden;
  padding: var(--space-4);
}

.pantry-check-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.pantry-check-kicker {
  margin: 0 0 2px;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.pantry-check-modal-header h2 {
  margin: 0;
  font-size: var(--text-xl);
}

.pantry-check-subtitle {
  margin: 4px 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.pantry-check-sync-hint {
  color: var(--color-text-muted);
}

.pantry-check-summary-banner {
  display: grid;
  gap: 4px;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}

.pantry-check-summary-banner.is-missing {
  background: var(--color-danger-bg);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.pantry-check-summary-banner.is-warning {
  background: var(--color-warning-bg);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.pantry-check-summary-banner.is-ok {
  background: var(--color-success-bg);
  border-color: var(--color-success-border);
  color: var(--color-success-text);
}

.pantry-check-summary-headline {
  font-size: var(--text-base);
}

.pantry-check-summary-text {
  margin: 0;
  font-size: var(--text-sm);
  opacity: 0.92;
}

.pantry-check-feedback {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-success-bg);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.pantry-check-feedback.is-error {
  background: var(--color-danger-bg);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.pantry-check-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pantry-check-tab {
  padding: 8px 12px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}

.pantry-check-tab.is-active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-inverse);
}

.pantry-check-list {
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-3);
  overflow-y: auto;
  flex: 1 1 auto;
}

@media (min-width: 760px) {
  .pantry-check-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

.pantry-check-row {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-left-width: 4px;
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.pantry-check-row.is-missing {
  border-left-color: var(--color-danger);
}

.pantry-check-row.is-needs-check {
  border-left-color: var(--color-warning);
}

.pantry-check-row.is-available {
  border-left-color: var(--color-success);
}

.pantry-check-row.is-opted-out {
  border-left-color: var(--color-text-muted);
  opacity: 0.86;
}

.pantry-check-row-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.pantry-check-row-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.pantry-check-matched-name {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.pantry-check-status-tag {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-size: var(--text-xs);
  font-weight: 700;
}

.pantry-check-status-tag.is-missing {
  background: var(--color-danger-bg);
  color: var(--color-danger-text);
}

.pantry-check-status-tag.is-needs-check {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
}

.pantry-check-status-tag.is-available {
  background: var(--color-success-bg);
  color: var(--color-success-text);
}

.pantry-check-status-tag.is-opted-out {
  background: var(--color-bg-secondary);
  color: var(--color-text-muted);
}

.pantry-check-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
}

.pantry-check-metric {
  display: grid;
  gap: 2px;
}

.pantry-check-metric-label {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.is-shortfall-text {
  color: var(--color-danger-text);
}

.pantry-check-reason {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.pantry-check-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pantry-check-meta-chip {
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
}

.pantry-check-meta-chip.is-shopping {
  background: var(--color-success-bg);
  color: var(--color-success-text);
}

.pantry-check-sources summary {
  cursor: pointer;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.pantry-check-sources ul {
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 4px;
}

.pantry-check-sources li {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.pantry-check-src-label {
  font-weight: 600;
  color: var(--color-text-primary);
}

.pantry-check-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 4px;
}

.pantry-check-inline-form {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
}

.pantry-check-inline-header {
  display: grid;
  gap: 2px;
  font-size: var(--text-xs);
}

.pantry-check-inline-header span {
  color: var(--color-text-muted);
}

.pantry-check-inline-fields {
  display: grid;
  grid-template-columns: 1.5fr 1fr;
  gap: var(--space-2);
}

.pantry-check-inline-fields label,
.pantry-check-inline-form > label {
  display: grid;
  gap: 4px;
  font-size: var(--text-xs);
  font-weight: 600;
}

.pantry-check-inline-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pantry-check-alternatives {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
  overflow: hidden;
}

.pantry-check-alternatives-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3);
  background: transparent;
  border: none;
  font-weight: 700;
  color: var(--color-text-primary);
  cursor: pointer;
}

.pantry-check-alternatives-body {
  padding: 0 var(--space-3) var(--space-3);
  display: grid;
  gap: var(--space-2);
}

.pantry-check-alternatives-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.pantry-check-alternatives-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}

.pantry-check-alt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}

.pantry-check-alt-reason {
  display: block;
  font-size: var(--text-xs);
  color: var(--color-success-text);
}

.pantry-check-alt-confirm {
  display: flex;
  gap: 6px;
}

.pantry-check-empty {
  padding: var(--space-5);
  text-align: center;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.pantry-check-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}
</style>
