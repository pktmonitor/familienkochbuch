<template>
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="reste-detail-title"
    @click.self="emit('close')"
  >
    <div class="modal-card reste-detail-modal">
      <div class="reste-detail-header">
        <div>
          <span class="reste-detail-kicker">Reste-Retter · {{ suggestion.servings }} {{ suggestion.servings === 1 ? 'Portion' : 'Portionen' }}</span>
          <h2 id="reste-detail-title" class="reste-detail-title">
            {{ suggestion.recipe.name }}
          </h2>
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="emit('close')"
        >
          Schließen
        </button>
      </div>

      <p class="reste-detail-lead">
        Dieses Rezept hilft dir, folgende Vorräte zu verwenden:
      </p>

      <ul class="reste-detail-list">
        <li
          v-for="match in suggestion.usedExpiringItems"
          :key="match.ingredientName"
          class="reste-detail-item is-rescue"
        >
          <div class="reste-detail-item-head">
            <strong>{{ match.ingredientName }}</strong>
            <span class="tabular-nums">Benötigt: {{ match.requiredDisplay }}</span>
          </div>
          <ul class="reste-batch-list">
            <li
              v-for="batch in match.matchedBatches"
              :key="batch.pantryItemId"
              class="reste-batch-row"
            >
              <span>
                {{ batch.name }}
                <template v-if="batch.locationPath"> · {{ batch.locationPath }}</template>
                · {{ batch.expiryType === 'use_by' ? 'Verbr. bis' : 'MHD' }}
                {{ formatGermanDateShort(batch.bestBeforeDate) }}
              </span>
              <span class="tabular-nums">
                Verwendung: <strong>{{ batch.plannedUseDisplay }}</strong>
                (vorhanden: {{ batch.availableDisplay }})
              </span>
              <span v-if="batch.status === 'mhd_reached_check'" class="reste-check-hint">
                MHD erreicht · bitte Produkt vor der Verwendung prüfen
              </span>
            </li>
          </ul>
          <p v-if="match.note" class="reste-item-note">{{ match.note }}</p>
        </li>
      </ul>

      <template v-if="suggestion.otherRequiredItems.length > 0">
        <h3 class="reste-detail-subtitle">Weitere Zutaten</h3>
        <ul class="reste-detail-list">
          <li
            v-for="other in suggestion.otherRequiredItems"
            :key="`${other.ingredientName}-${other.requiredDisplay}`"
            class="reste-detail-item"
            :class="`is-${other.status}`"
          >
            <div class="reste-detail-item-head">
              <span>{{ other.ingredientName }}</span>
              <span class="tabular-nums">{{ other.requiredDisplay }}</span>
            </div>
            <div class="reste-detail-item-meta">
              <span v-if="other.status === 'available'">Vorhanden ({{ other.availableDisplay }})</span>
              <span v-else-if="other.status === 'partial'">
                Teilweise vorhanden ({{ other.availableDisplay }}) · es fehlen {{ other.missingDisplay }}
              </span>
              <span v-else-if="other.status === 'missing'">
                Fehlt im Vorrat ({{ other.missingDisplay }})
              </span>
              <span v-else-if="other.status === 'needs_check'">
                Bitte prüfen · {{ other.note || other.availableDisplay }}
              </span>
              <span v-else>
                Kein Vorratsabgleich
              </span>
            </div>
          </li>
        </ul>
      </template>

      <div v-if="suggestion.scoreReasons.length > 0" class="reste-reasons-box">
        <span class="reste-reasons-label">Warum dieses Rezept passt:</span>
        <ul class="reste-reasons-list">
          <li v-for="reason in suggestion.scoreReasons" :key="reason">{{ reason }}</li>
        </ul>
      </div>

      <!-- Planung für heute (mit expliziter Bestätigung bei Überschreiben) -->
      <div v-if="showPlanPicker" class="reste-plan-confirm-box">
        <h4 class="reste-plan-confirm-title">In heutige Planung übernehmen</h4>
        <label class="reste-slot-field">
          <span>Mahlzeit / Platz für heute</span>
          <select v-model="selectedSlotId">
            <option
              v-for="option in slotOptions"
              :key="option.slotId"
              :value="option.slotId"
            >
              {{ option.label }}{{ option.existingRecipeName ? ` (belegt: ${option.existingRecipeName})` : ' (frei)' }}
            </option>
          </select>
        </label>

        <p v-if="selectedSlot?.existingRecipeName" class="reste-overwrite-warning" role="alert">
          Auf diesem Platz ist heute bereits <strong>„{{ selectedSlot.existingRecipeName }}“</strong> geplant.
          Möchtest du diesen Eintrag durch <strong>„{{ suggestion.recipe.name }}“</strong> ersetzen?
        </p>

        <div class="reste-plan-confirm-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="showPlanPicker = false"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="!selectedSlot || planningBusy"
            @click="confirmAssignToToday"
          >
            {{
              selectedSlot?.existingRecipeName
                ? 'Ja, Eintrag ersetzen'
                : 'Für heute einplanen'
            }}
          </button>
        </div>
      </div>

      <div class="reste-detail-actions">
        <button
          v-if="suggestion.missingCount > 0 || suggestion.needsCheckItems.length > 0"
          type="button"
          class="btn btn-secondary"
          @click="emit('add-missing-to-shopping', suggestion.recipe)"
        >
          Fehlende Zutaten zur Einkaufsliste
        </button>

        <button
          v-if="slotOptions.length > 0 && !showPlanPicker"
          type="button"
          class="btn btn-secondary"
          @click="openPlanPicker"
        >
          In heutige Planung übernehmen
        </button>

        <button
          type="button"
          class="btn btn-primary"
          @click="emit('start-cooking', suggestion.recipe)"
        >
          Kochmodus starten
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  formatGermanDateShort,
  type RecipeRescueSuggestion,
} from '../services/leftover-rescue-service';
import type { Recipe } from '../services/recipe-repository';

export interface TodayPlanSlotOption {
  mealTypeId: string;
  slotId: string;
  slotKey: string;
  label: string;
  existingRecipeName: string | null;
}

const props = defineProps<{
  suggestion: RecipeRescueSuggestion;
  slotOptions: ReadonlyArray<TodayPlanSlotOption>;
  planningBusy?: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'add-missing-to-shopping', recipe: Recipe): void;
  (e: 'assign-today', payload: { recipe: Recipe; slot: TodayPlanSlotOption; overwriteConfirmed: boolean }): void;
  (e: 'start-cooking', recipe: Recipe): void;
}>();

const showPlanPicker = ref(false);
const selectedSlotId = ref<string>('');

const selectedSlot = computed<TodayPlanSlotOption | null>(
  () => props.slotOptions.find(opt => opt.slotId === selectedSlotId.value) ?? null,
);

function openPlanPicker(): void {
  const firstFree = props.slotOptions.find(opt => !opt.existingRecipeName);
  selectedSlotId.value = firstFree?.slotId ?? props.slotOptions[0]?.slotId ?? '';
  showPlanPicker.value = true;
}

function confirmAssignToToday(): void {
  const slot = selectedSlot.value;
  if (!slot) return;
  emit('assign-today', {
    recipe: props.suggestion.recipe,
    slot,
    overwriteConfirmed: Boolean(slot.existingRecipeName),
  });
}
</script>

<style scoped>
.reste-detail-modal {
  width: min(100%, 640px);
  max-height: 90vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.reste-detail-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.reste-detail-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--color-accent-primary);
}

.reste-detail-title {
  margin: 2px 0 0;
  font-family: var(--font-display, Georgia, serif);
  font-size: 1.35rem;
  line-height: 1.25;
  color: var(--color-text-primary);
}

.reste-detail-lead {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.reste-detail-subtitle {
  margin: 4px 0 0;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.reste-detail-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reste-detail-item {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.reste-detail-item.is-rescue {
  border-color: var(--color-accent-primary);
  background: var(--color-bg-surface);
}

.reste-detail-item.is-missing,
.reste-detail-item.is-partial {
  border-color: var(--color-warning, #b54708);
}

.reste-detail-item-head {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.reste-detail-item-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-batch-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-batch-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.reste-check-hint {
  font-weight: 600;
  color: var(--color-warning, #b54708);
}

.reste-item-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-reasons-box {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-reasons-label {
  font-weight: 700;
  color: var(--color-text-primary);
}

.reste-reasons-list {
  margin: 4px 0 0;
  padding-left: 18px;
}

.reste-plan-confirm-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-primary);
  background: var(--color-bg-elevated);
}

.reste-plan-confirm-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 700;
}

.reste-slot-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-slot-field select {
  min-height: var(--touch-min);
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.reste-overwrite-warning {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-warning, #b54708);
}

.reste-plan-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.reste-detail-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}
</style>
