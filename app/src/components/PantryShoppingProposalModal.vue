<template>
  <div
    v-if="visible"
    class="modal-overlay proposal-overlay"
    @click.self="emit('close')"
  >
    <section
      class="modal-content proposal-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-shopping-proposal-title"
      @click.stop
    >
      <header class="proposal-header">
        <div>
          <p class="proposal-kicker">
            {{ scope === 'today' ? 'Einkaufsvorschlag · Heute' : 'Einkaufsvorschlag · Woche' }}
          </p>
          <h2 id="pantry-shopping-proposal-title">
            Fehlende Zutaten übernehmen?
          </h2>
          <p class="proposal-subtitle">
            Es wird nichts automatisch hinzugefügt oder vom Vorrat abgebucht. Du prüfst und bestätigst zuerst jede Menge.
          </p>
        </div>

        <button
          type="button"
          class="btn-icon btn-ghost"
          aria-label="Vorschau schließen"
          @click="emit('close')"
        >
          ×
        </button>
      </header>

      <!-- Zeitraum-Umschalter: Nur heute vs. Gesamte Woche -->
      <div class="proposal-scope-switch" role="tablist" aria-label="Zeitraum des Einkaufsvorschlags">
        <button
          type="button"
          role="tab"
          class="proposal-scope-btn"
          :class="{ 'is-active': scope === 'today' }"
          :aria-selected="scope === 'today'"
          :disabled="busy"
          @click="emit('update:scope', 'today')"
        >
          Nur heute
        </button>
        <button
          type="button"
          role="tab"
          class="proposal-scope-btn"
          :class="{ 'is-active': scope === 'week' }"
          :aria-selected="scope === 'week'"
          :disabled="busy"
          @click="emit('update:scope', 'week')"
        >
          Gesamte Woche
        </button>
      </div>

      <!-- Erfolgsbestätigung nach ausdrücklicher Übernahme -->
      <div
        v-if="confirmedMessage"
        class="proposal-confirmed-box"
        role="status"
      >
        <strong>{{ confirmedMessage }}</strong>
        <p class="proposal-confirmed-note">
          Noch nicht gekaufte Lebensmittel zählen weiterhin nicht als tatsächlicher Vorrat. Die Übernahme in den Vorrat erfolgt erst nach dem Kauf.
        </p>
        <div class="proposal-confirmed-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="emit('open-shopping-list')"
          >
            Zur Einkaufsliste wechseln
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('close')"
          >
            Schließen
          </button>
        </div>
      </div>

      <template v-else>
        <p v-if="updatedNotice" class="proposal-notice" role="status">
          {{ updatedNotice }}
        </p>

        <p v-if="errorMessage" class="proposal-error" role="alert">
          {{ errorMessage }}
        </p>

        <div class="proposal-toolbar">
          <label class="proposal-select-all">
            <input
              type="checkbox"
              :checked="allSelectableChecked"
              :disabled="selectableRows.length === 0 || busy"
              @change="toggleSelectAll"
            />
            <span>
              {{ allSelectableChecked ? 'Auswahl aufheben' : 'Alle auswählen' }}
              ({{ selectedCount }}/{{ rows.length }})
            </span>
          </label>

          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="showManualForm = !showManualForm"
          >
            {{ showManualForm ? 'Eingabe schließen' : '+ Weitere Zutat ergänzen' }}
          </button>
        </div>

        <!-- Manuell ergänzen -->
        <form
          v-if="showManualForm"
          class="proposal-manual-form"
          @submit.prevent="addManualRow"
        >
          <input
            v-model="manualName"
            type="text"
            class="form-control"
            placeholder="Produktname (z. B. Zwiebeln)"
            required
          />
          <input
            v-model="manualQuantity"
            type="number"
            step="any"
            min="0.01"
            class="form-control tabular-nums"
            placeholder="Menge"
          />
          <input
            v-model="manualUnit"
            type="text"
            class="form-control"
            placeholder="Einheit (g, ml, Stück)"
          />
          <button
            type="submit"
            class="btn btn-primary btn-sm"
            :disabled="!manualName.trim()"
          >
            Ergänzen
          </button>
        </form>

        <div v-if="rows.length === 0" class="proposal-empty">
          Für {{ scope === 'today' ? 'heute' : 'diese Woche' }} fehlen aktuell keine Zutaten. Du kannst bei Bedarf oben manuell Artikel ergänzen.
        </div>

        <ul v-else class="proposal-list">
          <li
            v-for="row in rows"
            :key="row.key"
            class="proposal-row"
            :class="{
              'is-covered': row.coveredByShoppingList && !row.isManual,
              'is-selected': row.selected,
            }"
          >
            <div class="proposal-row-header">
              <label class="proposal-row-title">
                <input
                  v-model="row.selected"
                  type="checkbox"
                  :disabled="busy"
                />
                <span>
                  <strong>{{ row.name }}</strong>
                  <small v-if="row.isManual" class="proposal-chip">manuell</small>
                  <small v-else-if="row.coveredByShoppingList" class="proposal-chip is-ok">
                    bereits auf Einkaufsliste abgedeckt
                  </small>
                  <small v-else-if="row.incompatibleListUnit" class="proposal-chip is-warn">
                    Einheit prüfen
                  </small>
                </span>
              </label>

              <button
                type="button"
                class="btn-icon btn-ghost proposal-remove-btn"
                :aria-label="`${row.name} aus Vorschlag entfernen`"
                :disabled="busy"
                @click="removeRow(row.key)"
              >
                ×
              </button>
            </div>

            <div class="proposal-metrics tabular-nums">
              <div class="proposal-metric">
                <span>Gesamtbedarf</span>
                <strong>{{ row.requiredDisplay }}</strong>
              </div>
              <div class="proposal-metric">
                <span>Vorhanden</span>
                <strong>{{ row.availableDisplay }}</strong>
              </div>
              <div class="proposal-metric">
                <span>Auf Einkaufsliste</span>
                <strong>{{ row.onShoppingListDisplay }}</strong>
              </div>
              <div class="proposal-metric is-additional">
                <span>Zusätzlich</span>
                <div class="proposal-qty-edit">
                  <input
                    :value="row.additionalQuantity ?? ''"
                    type="number"
                    step="any"
                    min="0"
                    class="form-control form-control-sm tabular-nums"
                    :disabled="busy"
                    :aria-label="`Zusätzliche Menge für ${row.name}`"
                    @input="updateRowQuantity(row, ($event.target as HTMLInputElement).value)"
                  />
                  <input
                    v-model="row.additionalUnit"
                    type="text"
                    class="form-control form-control-sm proposal-unit-input"
                    :disabled="busy"
                    :aria-label="`Einheit für ${row.name}`"
                    placeholder="Einh."
                  />
                </div>
              </div>
            </div>

            <p v-if="row.existingShoppingItemId && !row.coveredByShoppingList" class="proposal-row-hint">
              Wird mit dem offenen Eintrag „{{ row.name }}“ ({{ row.onShoppingListDisplay }}) zusammengeführt – kein Duplikat.
            </p>
            <p v-else-if="row.recipeName" class="proposal-row-hint">
              Kategorie: {{ row.category }} · Für: {{ row.recipeName }}
            </p>
          </li>
        </ul>

        <footer class="proposal-footer">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busy"
            @click="emit('close')"
          >
            Abbrechen
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busy || selectedActionableCount === 0"
            @click="submitSelected"
          >
            Auswahl hinzufügen ({{ selectedActionableCount }})
          </button>

          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy || allActionableCount === 0"
            @click="submitAll"
          >
            Alle hinzufügen ({{ allActionableCount }})
          </button>
        </footer>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  buildPantryShoppingProposal,
  type PantryCheckResult,
  type PantryCheckScope,
  type PantryShoppingProposalItem,
} from '../services/pantry-check-service';
import { normalizeShoppingItemName } from '../services/shopping-repository';
import { resolveUnitSpec, suggestShoppingCategory } from '../services/shopping-planner-service';
import type { ShoppingItem } from '../services/shopping-types';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    scope: PantryCheckScope;
    result: PantryCheckResult | null;
    openShoppingItems: ShoppingItem[];
    busy?: boolean;
    confirmedMessage?: string | null;
    errorMessage?: string | null;
  }>(),
  {
    busy: false,
    confirmedMessage: null,
    errorMessage: null,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'update:scope', next: PantryCheckScope): void;
  (e: 'apply', items: PantryShoppingProposalItem[]): void;
  (e: 'open-shopping-list'): void;
}>();

const rows = ref<PantryShoppingProposalItem[]>([]);
const removedKeys = ref<Set<string>>(new Set());
const updatedNotice = ref<string | null>(null);
const showManualForm = ref(false);
const manualName = ref('');
const manualQuantity = ref('');
const manualUnit = ref('');
let hasInitializedForSession = false;

function rebuildRows(preserveManualAndRemoved: boolean): void {
  if (!props.result) {
    rows.value = preserveManualAndRemoved ? rows.value.filter(r => r.isManual) : [];
    return;
  }

  const fresh = buildPantryShoppingProposal({
    result: props.result,
    openShoppingItems: props.openShoppingItems,
  });

  if (!preserveManualAndRemoved) {
    removedKeys.value = new Set();
    rows.value = fresh.items;
    updatedNotice.value = null;
    return;
  }

  const manualRows = rows.value.filter(r => r.isManual);
  const existingByKey = new Map(rows.value.filter(r => !r.isManual).map(r => [r.key, r]));
  const mergedAuto: PantryShoppingProposalItem[] = [];
  let changed = false;

  for (const item of fresh.items) {
    if (removedKeys.value.has(item.key)) continue;
    const prev = existingByKey.get(item.key);
    if (!prev) {
      mergedAuto.push(item);
      changed = true;
      continue;
    }
    if (
      prev.requiredDisplay !== item.requiredDisplay ||
      prev.availableDisplay !== item.availableDisplay ||
      prev.onShoppingListDisplay !== item.onShoppingListDisplay ||
      prev.additionalQuantity !== item.additionalQuantity
    ) {
      changed = true;
    }
    mergedAuto.push({
      ...item,
      selected: prev.coveredByShoppingList === item.coveredByShoppingList ? prev.selected : item.selected,
    });
  }

  rows.value = [...mergedAuto, ...manualRows];
  if (changed && hasInitializedForSession) {
    updatedNotice.value = 'Planung, Vorrat oder Einkaufsliste wurden geändert – der Vorschlag wurde aktualisiert.';
  }
}

watch(
  () => [props.visible, props.scope] as const,
  ([visible]) => {
    if (!visible) {
      hasInitializedForSession = false;
      showManualForm.value = false;
      manualName.value = '';
      manualQuantity.value = '';
      manualUnit.value = '';
      updatedNotice.value = null;
      return;
    }
    hasInitializedForSession = false;
    rebuildRows(false);
    hasInitializedForSession = true;
  },
  { immediate: true },
);

watch(
  () => [props.result, props.openShoppingItems] as const,
  () => {
    if (!props.visible || props.confirmedMessage) return;
    rebuildRows(hasInitializedForSession);
  },
  { deep: false },
);

const selectableRows = computed(() =>
  rows.value.filter(r => r.isManual || !r.coveredByShoppingList || (r.additionalQuantity ?? 0) > 0),
);

const selectedCount = computed(() => rows.value.filter(r => r.selected).length);

const allSelectableChecked = computed(
  () => selectableRows.value.length > 0 && selectableRows.value.every(r => r.selected),
);

const selectedActionableCount = computed(
  () =>
    rows.value.filter(
      r =>
        r.selected &&
        r.name.trim().length > 0 &&
        (r.additionalQuantity === null || r.additionalQuantity > 0),
    ).length,
);

const allActionableCount = computed(
  () =>
    rows.value.filter(
      r =>
        r.name.trim().length > 0 &&
        (r.additionalQuantity === null || r.additionalQuantity > 0),
    ).length,
);

function toggleSelectAll(): void {
  const next = !allSelectableChecked.value;
  for (const row of selectableRows.value) {
    row.selected = next;
  }
}

function removeRow(key: string): void {
  removedKeys.value.add(key);
  rows.value = rows.value.filter(r => r.key !== key);
}

function updateRowQuantity(row: PantryShoppingProposalItem, raw: string): void {
  const trimmed = raw.trim();
  if (!trimmed) {
    row.additionalQuantity = null;
    return;
  }
  const num = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return;
  row.additionalQuantity = num;
  if (num > 0) {
    row.selected = true;
  }
}

function addManualRow(): void {
  const cleanName = manualName.value.trim();
  if (!cleanName) return;
  const parsedQty = manualQuantity.value.trim()
    ? Number(manualQuantity.value.trim().replace(',', '.'))
    : null;
  const qty = parsedQty !== null && Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : null;
  const rawManualUnit = manualUnit.value.trim();
  const unit = rawManualUnit ? (resolveUnitSpec(rawManualUnit)?.display ?? rawManualUnit) : '';
  const norm = normalizeShoppingItemName(cleanName);
  const existingOpen = props.openShoppingItems.find(
    si => si.status === 'open' && normalizeShoppingItemName(si.name) === norm,
  );

  rows.value.push({
    key: `manual::${Date.now()}::${norm}`,
    name: cleanName,
    normalizedName: norm,
    category: existingOpen?.category || suggestShoppingCategory(cleanName),
    isManual: true,
    selected: true,
    requiredDisplay: 'manuell',
    availableDisplay: '–',
    onShoppingListDisplay: existingOpen
      ? existingOpen.quantity !== null
        ? `${existingOpen.quantity} ${existingOpen.unit}`.trim()
        : 'offen'
      : '0',
    shortfallQuantity: qty,
    shortfallUnit: unit,
    shortfallDisplay: qty !== null ? `${qty} ${unit}`.trim() : '–',
    existingShoppingItemId: existingOpen?.id ?? null,
    existingShoppingQuantity: existingOpen?.quantity ?? null,
    existingShoppingUnit: existingOpen?.unit ?? '',
    additionalQuantity: qty,
    additionalUnit: unit,
    coveredByShoppingList: false,
    incompatibleListUnit: false,
    recipeId: null,
    recipeName: '',
    sourceMealsCount: 0,
  });

  manualName.value = '';
  manualQuantity.value = '';
  manualUnit.value = '';
  showManualForm.value = false;
}

function submitSelected(): void {
  emit(
    'apply',
    rows.value.filter(r => r.selected),
  );
}

function submitAll(): void {
  const all = rows.value.map(r => ({
    ...r,
    selected: r.name.trim().length > 0 && (r.additionalQuantity === null || r.additionalQuantity > 0),
  }));
  emit('apply', all);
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
.proposal-overlay {
  z-index: 1250;
}

.proposal-modal {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: min(820px, calc(100vw - 24px));
  max-height: min(90vh, 880px);
  overflow: hidden;
  padding: var(--space-4);
}

.proposal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.proposal-kicker {
  margin: 0 0 2px;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.proposal-header h2 {
  margin: 0;
  font-size: var(--text-xl);
}

.proposal-subtitle {
  margin: 4px 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.proposal-scope-switch {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
}

.proposal-scope-btn {
  border: none;
  border-radius: var(--radius-sm);
  padding: 8px 12px;
  background: transparent;
  color: var(--color-text-secondary);
  font-weight: 600;
  font-size: var(--text-sm);
  cursor: pointer;
}

.proposal-scope-btn.is-active {
  background: var(--color-primary);
  color: var(--color-text-inverse);
}

.proposal-notice {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-warning-bg);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: var(--text-xs);
  font-weight: 600;
}

.proposal-error {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-danger-bg);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.proposal-confirmed-box {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-success-bg);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}

.proposal-confirmed-note {
  margin: 0;
  font-size: var(--text-sm);
}

.proposal-confirmed-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.proposal-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.proposal-select-all {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}

.proposal-manual-form {
  display: grid;
  grid-template-columns: 1.5fr 0.7fr 0.8fr auto;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
}

@media (max-width: 640px) {
  .proposal-manual-form {
    grid-template-columns: 1fr 1fr;
  }
}

.proposal-list {
  list-style: none;
  margin: 0;
  padding: 0 2px 0 0;
  display: grid;
  gap: var(--space-2);
  overflow-y: auto;
  flex: 1 1 auto;
}

.proposal-row {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}

.proposal-row.is-selected {
  border-color: var(--color-primary);
}

.proposal-row.is-covered {
  opacity: 0.78;
  background: var(--color-bg-secondary);
}

.proposal-row-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.proposal-row-title {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.proposal-row-title input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.proposal-chip {
  margin-left: 6px;
  padding: 2px 6px;
  border-radius: var(--radius-full);
  font-size: var(--text-xs);
  font-weight: 600;
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
}

.proposal-chip.is-ok {
  background: var(--color-success-bg);
  color: var(--color-success-text);
}

.proposal-chip.is-warn {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
}

.proposal-remove-btn {
  flex-shrink: 0;
}

.proposal-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
}

@media (max-width: 640px) {
  .proposal-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.proposal-metric {
  display: grid;
  gap: 2px;
  font-size: var(--text-xs);
}

.proposal-metric span {
  color: var(--color-text-muted);
}

.proposal-metric strong {
  font-size: var(--text-sm);
}

.proposal-qty-edit {
  display: flex;
  gap: 4px;
}

.proposal-unit-input {
  max-width: 72px;
}

.proposal-row-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.proposal-empty {
  padding: var(--space-5);
  text-align: center;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.proposal-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}
</style>
