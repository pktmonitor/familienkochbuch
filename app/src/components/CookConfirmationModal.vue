<template>
  <div
    v-if="visible && recipe"
    class="modal-overlay delete-confirm-overlay"
    @click.self="handleClose"
  >
    <div
      class="modal-content delete-modal cook-confirm-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cook-confirm-dialog-title"
      @click.stop
    >
      <h2 id="cook-confirm-dialog-title">Als gekocht markieren</h2>
      <p class="cook-confirm-subtitle">
        <strong>{{ recipe.name }}</strong>
        <span v-if="mealLabel"> · {{ mealLabel }}</span>
      </p>

      <div class="recipe-share-form cook-confirm-body">
        <div class="cook-servings-section">
          <div class="cook-servings-header">
            <label for="cook-confirm-servings">Tatsächlich gekochte Portionen</label>
            <span class="cook-servings-hint tabular-nums">
              Rezeptstandard: {{ recipeDefaultServings }} Portionen
            </span>
          </div>

          <div class="servings-adjuster-controls">
            <button
              type="button"
              aria-label="Eine Portion weniger"
              :disabled="cookedServings <= 1 || busy || photoBusy"
              @click="stepServings(-1)"
            >
              −
            </button>
            <input
              id="cook-confirm-servings"
              v-model.number="cookedServings"
              type="number"
              min="1"
              max="100"
              step="1"
              :disabled="busy || photoBusy"
            />
            <button
              type="button"
              aria-label="Eine Portion mehr"
              :disabled="cookedServings >= 100 || busy || photoBusy"
              @click="stepServings(1)"
            >
              +
            </button>
            <span class="servings-unit-label">Portionen</span>
          </div>

          <p
            v-if="cookedServings !== recipeDefaultServings"
            class="cook-scaling-note tabular-nums"
          >
            Zutatenmengen werden automatisch angepasst ({{ recipeDefaultServings }} → {{ safeCookedServings }} Portionen).
          </p>
        </div>

        <!-- Vorratsabbuchung -->
        <section class="cook-pantry-section" aria-label="Vorratsabbuchung beim Kochen">
          <div class="cook-pantry-header">
            <label class="cook-pantry-toggle">
              <input
                v-model="deductPantry"
                type="checkbox"
                :disabled="busy || photoBusy"
                @change="onDeductToggleChange"
              />
              <span>Verwendete Zutaten vom Vorrat abbuchen</span>
            </label>
          </div>

          <div
            v-if="needsFirstTimeConfirmation"
            class="cook-first-confirm-box"
            role="region"
            aria-label="Automatischen Vorratsabzug erstmals bestätigen"
          >
            <p>
              <strong>Automatischer Vorratsverbrauch ist noch nicht bestätigt:</strong>
              Möchtest du die automatische Abbuchung für dieses und künftige Kochereignisse freischalten?
            </p>
            <label class="cook-first-confirm-checkbox">
              <input
                v-model="confirmEnableSettings"
                type="checkbox"
                :disabled="busy || photoBusy"
                @change="onFirstConfirmChecked"
              />
              <span>Automatische Vorratsabbuchung bestätigen &amp; aktivieren</span>
            </label>
          </div>

          <template v-if="deductPantry">
            <div v-if="planPreview.items.length === 0" class="cook-pantry-empty">
              Für dieses Rezept sind keine Zutaten hinterlegt.
            </div>

            <template v-else>
              <div class="cook-pantry-summary-pills tabular-nums">
                <span class="cook-stat-chip is-ready">
                  {{ planPreview.readyCount }} bereit
                </span>
                <span v-if="planPreview.attentionCount > 0" class="cook-stat-chip is-warn">
                  {{ planPreview.attentionCount }} prüfen
                </span>
                <span v-if="planPreview.shortfallCount > 0" class="cook-stat-chip is-short">
                  {{ planPreview.shortfallCount }} wenig Bestand
                </span>
              </div>

              <ul class="cook-ingredient-list">
                <li
                  v-for="item in planPreview.items"
                  :key="item.ingredientKey"
                  class="cook-ingredient-row"
                  :class="'status-' + item.status"
                >
                  <div class="cook-ingredient-top">
                    <div class="cook-ingredient-title">
                      <strong v-if="item.scaledQuantity !== null" class="tabular-nums">
                        {{ formatIngredientQuantity(item.scaledQuantity) }}
                        <template v-if="item.unit">{{ item.unit }}</template>
                      </strong>
                      <span>{{ item.ingredientName }}</span>
                    </div>

                    <span class="cook-status-tag" :class="'tag-' + item.status">
                      {{ statusLabel(item) }}
                    </span>
                  </div>

                  <p v-if="item.status === 'ready' && item.matchedPantryItemName" class="cook-ingredient-meta tabular-nums">
                    Vorrat „{{ item.matchedPantryItemName }}“:
                    {{ formatIngredientQuantity(item.pantryCurrentQuantity ?? 0) }} {{ item.pantryCurrentUnit }}
                    →
                    {{ formatIngredientQuantity(item.projectedRemainingQuantity ?? 0) }} {{ item.projectedRemainingUnit }}
                  </p>

                  <p v-else-if="item.warningMessage" class="cook-ingredient-warning">
                    {{ item.warningMessage }}
                  </p>

                  <div
                    v-if="showMappingControls(item)"
                    class="cook-ingredient-mapping"
                  >
                    <select
                      :aria-label="'Vorratsartikel für ' + item.ingredientName"
                      class="cook-mapping-select"
                      :value="getMappingSelectValue(item)"
                      :disabled="busy || photoBusy"
                      @change="setIngredientOverride(item, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="auto">Automatisch (exakter Name)</option>
                      <option value="none">Nicht im Vorrat / überspringen</option>

                      <optgroup
                        v-if="item.candidates.length > 0"
                        label="Passende Vorschläge"
                      >
                        <option
                          v-for="cand in item.candidates"
                          :key="cand.pantryItemId"
                          :value="'item:' + cand.pantryItemId"
                        >
                          {{ cand.name }}{{ cand.quantity !== null ? ` (${formatIngredientQuantity(cand.quantity)} ${cand.unit})` : '' }}{{ cand.unitCompatible ? '' : ' ⚠ Einheit prüfen' }}
                        </option>
                      </optgroup>

                      <optgroup
                        v-if="otherPantryItems(item).length > 0"
                        label="Alle Vorratsartikel"
                      >
                        <option
                          v-for="pantry in otherPantryItems(item)"
                          :key="pantry.id"
                          :value="'item:' + pantry.id"
                        >
                          {{ pantry.name }}{{ pantry.quantity !== null ? ` (${formatIngredientQuantity(pantry.quantity)} ${pantry.unit})` : '' }}{{ areCookingUnitsCompatible(pantry.unit, item.unit) ? '' : ' ⚠ Einheit' }}
                        </option>
                      </optgroup>
                    </select>

                    <label
                      v-if="hasCustomOverride(item.ingredientKey)"
                      class="cook-persist-checkbox"
                    >
                      <input
                        type="checkbox"
                        :checked="isOverridePersisted(item.ingredientKey)"
                        :disabled="busy || photoBusy"
                        @change="togglePersistOverride(item.ingredientKey, ($event.target as HTMLInputElement).checked)"
                      />
                      <span>Auswahl dauerhaft im Rezept speichern</span>
                    </label>
                  </div>

                  <button
                    v-else-if="pantryItems.length > 0"
                    type="button"
                    class="cook-edit-mapping-btn"
                    :disabled="busy || photoBusy"
                    @click="expandedMappingKeys[item.ingredientKey] = true"
                  >
                    Zuordnung anpassen
                  </button>
                </li>
              </ul>
            </template>
          </template>
        </section>

        <label for="mark-cooked-member">Wer hat gekocht? (optional)</label>
        <select
          id="mark-cooked-member"
          v-model="memberId"
          :disabled="busy || photoBusy"
        >
          <option value="">Keine Person zuordnen</option>
          <option
            v-for="member in familyMembers"
            :key="member.id"
            :value="member.id"
          >
            {{ member.name }}
          </option>
        </select>

        <label>Kochfoto (optional)</label>
        <div class="history-photo-editor">
          <img
            v-if="photoPreview"
            class="history-form-photo-preview"
            :src="photoPreview"
            alt="Vorschau des Kochfotos"
          />
          <div class="history-photo-actions">
            <button
              type="button"
              class="history-back-button"
              :disabled="busy || photoBusy"
              @click="emit('pick-photo', 'camera')"
            >
              Foto aufnehmen
            </button>
            <button
              type="button"
              class="history-back-button"
              :disabled="busy || photoBusy"
              @click="emit('pick-photo', 'gallery')"
            >
              Aus Galerie wählen
            </button>
            <button
              v-if="photoPreview"
              type="button"
              class="history-back-button"
              :disabled="busy || photoBusy"
              @click="emit('clear-photo')"
            >
              Foto entfernen
            </button>
          </div>
        </div>

        <p v-if="error" class="delete-error-message" role="alert">
          {{ error }}
        </p>

        <div class="confirm-buttons">
          <button
            type="button"
            class="btn btn-secondary cancel-btn"
            :disabled="busy || photoBusy"
            @click="handleClose"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary confirm-btn"
            :disabled="busy || photoBusy || (deductPantry && needsFirstTimeConfirmation && !confirmEnableSettings)"
            @click="handleConfirm"
          >
            {{ busy ? 'Wird gespeichert ...' : 'Als gekocht speichern' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  analyzeRecipeCookingConsumption,
  areCookingUnitsCompatible,
} from '../services/cooking-consumption-service';
import type {
  CookingIngredientDeductionPreview,
  CookingIngredientMappingOverride,
  PantryCookingDeductionSettings,
} from '../services/cooking-consumption-types';
import type { FamilyMember } from '../services/family-repository';
import type { PantryItem, StorageLocation } from '../services/pantry-repository';
import type { Recipe } from '../services/recipe-repository';
import { formatIngredientQuantity } from '../services/recipe-scaling';

export interface CookConfirmPayload {
  servings: number;
  memberId: string | null;
  deductPantry: boolean;
  confirmEnableSettings: boolean;
  mappings: CookingIngredientMappingOverride[];
}

const props = defineProps<{
  visible: boolean;
  recipe: Recipe | null;
  initialServings: number;
  mealLabel?: string;
  familyMembers: ReadonlyArray<FamilyMember>;
  pantryItems: ReadonlyArray<PantryItem>;
  storageLocations: ReadonlyArray<StorageLocation>;
  pantryCookingSettings: PantryCookingDeductionSettings;
  busy: boolean;
  photoBusy: boolean;
  photoPreview: string | null;
  error: string | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'pick-photo', source: 'camera' | 'gallery'): void;
  (e: 'clear-photo'): void;
  (e: 'confirm', payload: CookConfirmPayload): void;
}>();

const cookedServings = ref(4);
const memberId = ref('');
const deductPantry = ref(true);
const confirmEnableSettings = ref(false);
const overridesByKey = ref<Record<string, CookingIngredientMappingOverride>>({});
const expandedMappingKeys = ref<Record<string, boolean>>({});

const recipeDefaultServings = computed(() => {
  const s = Number(props.recipe?.default_servings ?? 4);
  return Number.isFinite(s) && s > 0 ? Math.round(s) : 4;
});

const safeCookedServings = computed(() => {
  const num = Number(cookedServings.value);
  if (!Number.isFinite(num) || num < 1) return 1;
  if (num > 100) return 100;
  return Math.round(num);
});

const needsFirstTimeConfirmation = computed(
  () => !props.pantryCookingSettings.enabled && props.pantryCookingSettings.confirmedAt === null,
);

watch(
  () => [props.visible, props.recipe?.id, props.initialServings] as const,
  ([isVisible]) => {
    if (!isVisible) return;
    const init = Number(props.initialServings);
    cookedServings.value =
      Number.isFinite(init) && init >= 1 && init <= 100
        ? Math.round(init)
        : recipeDefaultServings.value;
    memberId.value = '';
    deductPantry.value = props.pantryCookingSettings.enabled;
    confirmEnableSettings.value = false;
    overridesByKey.value = {};
    expandedMappingKeys.value = {};
  },
  { immediate: true },
);

const overridesMap = computed(() => {
  const map = new Map<string, CookingIngredientMappingOverride>();
  for (const [key, value] of Object.entries(overridesByKey.value)) {
    map.set(key, value);
  }
  return map;
});

const planPreview = computed(() => {
  if (!props.recipe) {
    return {
      recipeId: '',
      recipeName: '',
      recipeDefaultServings: 4,
      cookedServings: safeCookedServings.value,
      settings: props.pantryCookingSettings,
      items: [],
      readyCount: 0,
      attentionCount: 0,
      shortfallCount: 0,
    };
  }
  return analyzeRecipeCookingConsumption({
    recipe: props.recipe,
    cookedServings: safeCookedServings.value,
    pantryItems: props.pantryItems,
    locations: props.storageLocations,
    settings: props.pantryCookingSettings,
    overrides: overridesMap.value,
  });
});

function stepServings(delta: number): void {
  const next = safeCookedServings.value + delta;
  cookedServings.value = Math.min(100, Math.max(1, next));
}

function onDeductToggleChange(): void {
  if (deductPantry.value && needsFirstTimeConfirmation.value) {
    confirmEnableSettings.value = true;
  }
}

function onFirstConfirmChecked(): void {
  if (confirmEnableSettings.value) {
    deductPantry.value = true;
  }
}

function showMappingControls(item: CookingIngredientDeductionPreview): boolean {
  if (expandedMappingKeys.value[item.ingredientKey]) return true;
  return (
    item.status === 'needs-manual-mapping' ||
    item.status === 'ambiguous' ||
    item.status === 'missing-pantry-item' ||
    item.status === 'incompatible-unit' ||
    hasCustomOverride(item.ingredientKey)
  );
}

function hasCustomOverride(key: string): boolean {
  return Boolean(overridesByKey.value[key]);
}

function isOverridePersisted(key: string): boolean {
  return Boolean(overridesByKey.value[key]?.persistToRecipe);
}

function togglePersistOverride(key: string, checked: boolean): void {
  const current = overridesByKey.value[key];
  if (!current) return;
  overridesByKey.value = {
    ...overridesByKey.value,
    [key]: { ...current, persistToRecipe: checked },
  };
}

function getMappingSelectValue(item: CookingIngredientDeductionPreview): string {
  const override = overridesByKey.value[item.ingredientKey];
  const mode = override?.linkMode ?? item.linkMode;
  const pantryId = override ? override.pantryItemId : item.selectedPantryItemId;
  if (mode === 'none') return 'none';
  if (mode === 'linked' && pantryId) return `item:${pantryId}`;
  if (override?.linkMode === 'auto') return 'auto';
  if (item.linkMode === 'linked' && item.selectedPantryItemId) {
    return `item:${item.selectedPantryItemId}`;
  }
  return 'auto';
}

function setIngredientOverride(
  item: CookingIngredientDeductionPreview,
  rawValue: string,
): void {
  if (rawValue === 'auto') {
    const next = { ...overridesByKey.value };
    delete next[item.ingredientKey];
    overridesByKey.value = next;
    return;
  }
  if (rawValue === 'none') {
    overridesByKey.value = {
      ...overridesByKey.value,
      [item.ingredientKey]: {
        recipeIngredientId: item.recipeIngredientId,
        ingredientName: item.ingredientName,
        pantryItemId: null,
        linkMode: 'none',
        persistToRecipe: overridesByKey.value[item.ingredientKey]?.persistToRecipe ?? false,
      },
    };
    return;
  }
  if (rawValue.startsWith('item:')) {
    const pantryItemId = rawValue.slice(5);
    overridesByKey.value = {
      ...overridesByKey.value,
      [item.ingredientKey]: {
        recipeIngredientId: item.recipeIngredientId,
        ingredientName: item.ingredientName,
        pantryItemId,
        linkMode: 'linked',
        persistToRecipe: overridesByKey.value[item.ingredientKey]?.persistToRecipe ?? true,
      },
    };
  }
}

function otherPantryItems(item: CookingIngredientDeductionPreview): PantryItem[] {
  const candidateIds = new Set(item.candidates.map(c => c.pantryItemId));
  return [...props.pantryItems]
    .filter(p => !candidateIds.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'de-DE'));
}

function statusLabel(item: CookingIngredientDeductionPreview): string {
  switch (item.status) {
    case 'ready':
      return `−${formatIngredientQuantity(item.projectedDeductedQuantity)} ${item.unit || item.pantryCurrentUnit}`.trim();
    case 'insufficient-stock':
      return `−${formatIngredientQuantity(item.projectedDeductedQuantity)} (knapp)`;
    case 'opted-out':
      return 'Übersprungen';
    case 'no-quantity':
      return 'Ohne Menge';
    case 'pantry-no-quantity':
      return 'Vorrat ohne Menge';
    case 'incompatible-unit':
      return 'Einheit prüfen';
    case 'ambiguous':
      return 'Mehrdeutig';
    case 'missing-pantry-item':
      return 'Vorrat fehlt';
    default:
      return 'Zuordnen';
  }
}

function handleClose(): void {
  if (props.busy || props.photoBusy) return;
  emit('close');
}

function handleConfirm(): void {
  if (props.busy || props.photoBusy) return;
  emit('confirm', {
    servings: safeCookedServings.value,
    memberId: memberId.value || null,
    deductPantry: deductPantry.value,
    confirmEnableSettings: confirmEnableSettings.value,
    mappings: Object.values(overridesByKey.value),
  });
}
</script>

<style scoped>
.cook-confirm-modal {
  max-width: 580px;
  max-height: 90vh;
  overflow-y: auto;
}

.cook-confirm-subtitle {
  margin-bottom: var(--space-3);
  color: var(--color-text-secondary);
}

.cook-confirm-body {
  display: grid;
  gap: var(--space-3);
}

.cook-servings-section,
.cook-pantry-section {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.cook-servings-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}

.cook-servings-hint,
.cook-scaling-note,
.cook-pantry-empty {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cook-pantry-toggle,
.cook-first-confirm-checkbox,
.cook-persist-checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
  font-size: var(--text-sm);
  cursor: pointer;
}

.cook-pantry-toggle input,
.cook-first-confirm-checkbox input,
.cook-persist-checkbox input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.cook-persist-checkbox {
  font-weight: 500;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cook-first-confirm-box {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  font-size: var(--text-sm);
}

.cook-pantry-summary-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cook-stat-chip {
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 700;
  border: 1px solid var(--color-border);
}

.cook-stat-chip.is-ready {
  background: var(--color-success-soft);
  border-color: var(--color-success-border);
  color: var(--color-primary-text);
}

.cook-stat-chip.is-warn,
.cook-stat-chip.is-short {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.cook-ingredient-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
  max-height: 280px;
  overflow-y: auto;
}

.cook-ingredient-row {
  display: grid;
  gap: 6px;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.cook-ingredient-row.status-incompatible-unit,
.cook-ingredient-row.status-needs-manual-mapping,
.cook-ingredient-row.status-ambiguous,
.cook-ingredient-row.status-insufficient-stock,
.cook-ingredient-row.status-missing-pantry-item {
  border-color: var(--color-warning-border);
}

.cook-ingredient-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}

.cook-ingredient-title {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--text-sm);
}

.cook-status-tag {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 700;
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
}

.cook-status-tag.tag-ready {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.cook-status-tag.tag-insufficient-stock,
.cook-status-tag.tag-incompatible-unit,
.cook-status-tag.tag-needs-manual-mapping,
.cook-status-tag.tag-ambiguous,
.cook-status-tag.tag-missing-pantry-item {
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.cook-ingredient-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cook-ingredient-warning {
  font-size: var(--text-xs);
  color: var(--color-warning-text);
}

.cook-ingredient-mapping {
  display: grid;
  gap: 6px;
}

.cook-mapping-select {
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.cook-edit-mapping-btn {
  justify-self: start;
  padding: 2px 0;
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  text-decoration: underline;
}
</style>
