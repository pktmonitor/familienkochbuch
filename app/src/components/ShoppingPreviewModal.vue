<template>
  <div
    v-if="visible"
    class="modal-overlay shopping-preview-overlay"
    @click.self="closeModal"
  >
    <section
      class="modal-content shopping-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shopping-preview-title"
      @click.stop
    >
      <header class="shopping-preview-header">
        <div>
          <h2 id="shopping-preview-title">
            {{ mode === 'recipe' ? 'Zutaten für Einkaufsliste prüfen' : 'Wocheneinkauf prüfen' }}
          </h2>
          <p class="shopping-preview-subtitle">
            <template v-if="mode === 'recipe' && recipe">
              {{ recipe.name }}
            </template>
            <template v-else>
              Wochenplan {{ weeklyRangeLabel }}
            </template>
          </p>
        </div>

        <button
          type="button"
          class="btn-icon btn-ghost"
          aria-label="Vorschau schließen"
          :disabled="saving"
          @click="closeModal"
        >
          ×
        </button>
      </header>

      <!-- Rezept-Portionen & Vorratsabzug -->
      <div v-if="mode === 'recipe' && recipe" class="shopping-preview-controls">
        <div class="shopping-servings-control">
          <span class="shopping-control-label">Portionen:</span>
          <div class="shopping-servings-stepper">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              aria-label="Weniger Portionen"
              :disabled="saving || targetServings <= 1"
              @click="changeTargetServings(-1)"
            >
              −
            </button>
            <input
              v-model.number="targetServings"
              type="number"
              min="1"
              max="99"
              class="shopping-servings-input tabular-nums"
              aria-label="Anzahl Portionen"
              @change="rebuildPreviewRows"
            />
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              aria-label="Mehr Portionen"
              :disabled="saving"
              @click="changeTargetServings(1)"
            >
              +
            </button>
          </div>
        </div>

        <label class="shopping-pantry-toggle">
          <input
            v-model="deductPantry"
            type="checkbox"
            @change="rebuildPreviewRows"
          />
          <span>Vorhandenen Vorrat abziehen</span>
        </label>
      </div>

      <!-- Wochenplan: Mahlzeiten auswählen & Vorratsabzug -->
      <div v-else-if="mode === 'weekly'" class="shopping-preview-controls is-weekly">
        <div class="shopping-weekly-meals-header">
          <strong>Mahlzeiten einbeziehen ({{ selectedMealIds.length }}/{{ weeklyMeals.length }})</strong>
          <div class="shopping-weekly-meal-actions">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              @click="selectAllMeals(true)"
            >
              Alle
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              @click="selectAllMeals(false)"
            >
              Keine
            </button>
          </div>
        </div>

        <div v-if="weeklyMeals.length === 0" class="shopping-preview-empty">
          Für diese Woche sind aktuell keine Mahlzeiten geplant.
        </div>

        <ul v-else class="shopping-weekly-meals-list">
          <li
            v-for="meal in weeklyMeals"
            :key="meal.plannedItemId"
            class="shopping-weekly-meal-option"
          >
            <label>
              <input
                type="checkbox"
                :checked="selectedMealIds.includes(meal.plannedItemId)"
                @change="toggleMealSelection(meal.plannedItemId)"
              />
              <span>
                <strong>{{ formatWeeklyDayShort(meal.planDate) }}</strong>
                · {{ formatMealSlotLabel(meal) }}: {{ meal.recipe.name }}
                <span class="tabular-nums">({{ meal.servings }} P.)</span>
              </span>
            </label>
          </li>
        </ul>

        <label class="shopping-pantry-toggle">
          <input
            v-model="deductPantry"
            type="checkbox"
            @change="rebuildPreviewRows"
          />
          <span>Vorhandenen Vorrat abziehen</span>
        </label>
      </div>

      <p v-if="hasAmbiguousPantry" class="shopping-preview-warning" role="status">
        Hinweis: Bei markierten Zutaten weichen die Einheiten im Vorrat ab (z. B. Stück vs. Gramm). Zur Sicherheit wurde die benötigte Menge vollständig beibehalten — prüfe die Zahl bei Bedarf vor dem Hinzufügen.
      </p>

      <p v-if="errorMessage" class="shopping-preview-error" role="alert">
        {{ errorMessage }}
      </p>

      <!-- Zutatenliste zur Prüfung -->
      <div v-if="loading" class="shopping-preview-empty">
        Zutaten und Vorräte werden abgeglichen ...
      </div>

      <div v-else-if="previewRows.length === 0" class="shopping-preview-empty">
        Keine Zutaten zur Übernahme vorhanden.
      </div>

      <ul v-else class="shopping-preview-rows">
        <li
          v-for="row in previewRows"
          :key="row.key"
          class="shopping-preview-row"
          :class="{
            'is-covered': row.coveredByPantry && !row.selected,
            'is-ambiguous': row.ambiguousPantry
          }"
        >
          <div class="shopping-preview-row-top">
            <label class="shopping-preview-select-label">
              <input
                v-model="row.selected"
                type="checkbox"
                :disabled="saving"
              />
              <strong>{{ row.name }}</strong>
            </label>

            <span v-if="row.requiredQuantity !== null || row.unit" class="shopping-preview-required tabular-nums">
              Bedarf: {{ formatShoppingItemQuantity(row.requiredQuantity, row.unit) }}
            </span>
          </div>

          <p v-if="row.pantryNote" class="shopping-preview-pantry-note" :class="{ 'is-warning': row.ambiguousPantry }">
            {{ row.pantryNote }}
          </p>

          <div v-if="row.selected" class="shopping-preview-edit-grid">
            <label class="shopping-mini-field">
              <span>Einkaufsmenge</span>
              <input
                :value="row.toBuyQuantity ?? ''"
                type="number"
                min="0"
                step="any"
                inputmode="decimal"
                placeholder="Leer"
                :disabled="saving"
                @input="updateRowQuantity(row, ($event.target as HTMLInputElement).value)"
              />
            </label>

            <label class="shopping-mini-field">
              <span>Einheit</span>
              <input
                v-model="row.unit"
                type="text"
                maxlength="40"
                :disabled="saving"
              />
            </label>

            <label class="shopping-mini-field">
              <span>Kategorie</span>
              <select v-model="row.category" :disabled="saving">
                <option
                  v-for="cat in orderedCategories"
                  :key="cat"
                  :value="cat"
                >
                  {{ cat }}
                </option>
              </select>
            </label>
          </div>

          <div v-if="row.selected && row.existingOpenItem" class="shopping-preview-existing">
            <template v-if="row.existingCompatible">
              <label class="shopping-merge-toggle">
                <input
                  v-model="row.mergeWithExisting"
                  type="checkbox"
                  :disabled="saving"
                />
                <span>
                  Bereits offen ({{ formatShoppingItemQuantity(row.existingOpenItem.quantity, row.existingOpenItem.unit) || row.existingOpenItem.name }})
                  · Zusammenführen
                  <template v-if="row.mergeWithExisting">
                    → neu: <strong>{{ formatMergedLabel(row) }}</strong>
                  </template>
                </span>
              </label>
            </template>
            <p v-else class="shopping-preview-pantry-note is-warning">
              Bereits auf Liste ({{ formatShoppingItemQuantity(row.existingOpenItem.quantity, row.existingOpenItem.unit) || row.existingOpenItem.name }}), andere Einheit — wird als eigener Eintrag ergänzt.
            </p>
          </div>
        </li>
      </ul>

      <footer class="shopping-preview-footer">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="saving"
          @click="closeModal"
        >
          Abbrechen
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="saving || loading || selectedCount === 0"
          @click="confirmAddToShoppingList"
        >
          {{
            saving
              ? 'Wird übernommen ...'
              : `Zur Einkaufsliste hinzufügen (${selectedCount})`
          }}
        </button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { PantryRepository, type PantryItem } from '../services/pantry-repository';
import { MealConfigRepository } from '../services/meal-config-repository';
import { resolveLegacySlotLabel } from '../services/meal-config-types';
import { RecipeRepository, type Recipe } from '../services/recipe-repository';
import type { WeeklyPlan } from '../services/weekly-plan-repository';
import {
  buildRecipeShoppingPreview,
  buildWeeklyShoppingPreview,
  computePreviewMergedResult,
  extractWeeklyPlanMeals,
  formatShoppingItemQuantity,
  previewRowsToApprovedAdditions,
  type SelectablePlannedMeal,
  type ShoppingPreviewRow,
} from '../services/shopping-planner-service';
import {
  sanitizeShoppingCategoryOrder,
  ShoppingRepository,
} from '../services/shopping-repository';
import { DEFAULT_SHOPPING_CATEGORIES, type ShoppingItem } from '../services/shopping-types';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    mode: 'recipe' | 'weekly';
    recipe?: Recipe | null;
    initialServings?: number;
    weeklyPlan?: WeeklyPlan | null;
    recipes?: ReadonlyArray<Recipe>;
    weeklyRangeLabel?: string;
    formatWeeklyDayShort?: (isoDate: string) => string;
    initialScopeDate?: string | null;
  }>(),
  {
    recipe: null,
    initialServings: 4,
    weeklyPlan: null,
    recipes: () => [],
    weeklyRangeLabel: '',
    formatWeeklyDayShort: (iso: string) => iso,
    initialScopeDate: null,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'applied', summary: { addedCount: number; updatedCount: number }): void;
}>();

const mealConfigRepository = new MealConfigRepository();
const pantryRepository = new PantryRepository();
const recipeRepository = new RecipeRepository();
const shoppingRepository = new ShoppingRepository();

const loading = ref(false);
const saving = ref(false);
const errorMessage = ref<string | null>(null);
const deductPantry = ref(true);
const targetServings = ref(4);

const loadedRecipe = ref<Recipe | null>(null);
const pantryItems = ref<PantryItem[]>([]);
const openShoppingItems = ref<ShoppingItem[]>([]);
const orderedCategories = ref<string[]>([...DEFAULT_SHOPPING_CATEGORIES]);

const weeklyMeals = ref<SelectablePlannedMeal[]>([]);
const selectedMealIds = ref<string[]>([]);
const previewRows = ref<ShoppingPreviewRow[]>([]);

const hasAmbiguousPantry = computed(() =>
  previewRows.value.some(r => r.ambiguousPantry),
);

const selectedCount = computed(() =>
  previewRows.value.filter(r => r.selected).length,
);

function formatMealSlotLabel(meal: SelectablePlannedMeal): string {
  const mealName = (meal.mealTypeName ?? '').trim();
  const slotName = (meal.slotName ?? '').trim() || resolveLegacySlotLabel(meal.slot);
  return mealName ? `${mealName} · ${slotName}` : slotName;
}

function rebuildPreviewRows(): void {
  if (props.mode === 'recipe') {
    const activeRecipe = loadedRecipe.value ?? props.recipe;
    if (!activeRecipe) {
      previewRows.value = [];
      return;
    }
    const safeServings =
      Number.isFinite(targetServings.value) && targetServings.value > 0
        ? targetServings.value
        : activeRecipe.default_servings || 4;
    previewRows.value = buildRecipeShoppingPreview({
      recipe: activeRecipe,
      targetServings: safeServings,
      pantryItems: pantryItems.value,
      openShoppingItems: openShoppingItems.value,
      deductPantry: deductPantry.value,
    });
    return;
  }

  previewRows.value = buildWeeklyShoppingPreview({
    meals: weeklyMeals.value,
    selectedPlannedItemIds: selectedMealIds.value,
    pantryItems: pantryItems.value,
    openShoppingItems: openShoppingItems.value,
    deductPantry: deductPantry.value,
  });
}

async function initializeModalData(): Promise<void> {
  if (!props.visible) return;
  loading.value = true;
  errorMessage.value = null;

  try {
    const [loadedPantry, loadedShopping, loadedOrder] = await Promise.all([
      pantryRepository.getAllItems(),
      shoppingRepository.listItems({ includeArchived: false }),
      shoppingRepository.getCategoryOrder(),
    ]);
    pantryItems.value = loadedPantry;
    openShoppingItems.value = loadedShopping.filter(i => i.status === 'open');
    orderedCategories.value = sanitizeShoppingCategoryOrder(loadedOrder);

    if (props.mode === 'recipe' && props.recipe) {
      const hydrated =
        props.recipe.ingredients.length > 0
          ? props.recipe
          : (await recipeRepository.getById(props.recipe.id)) ?? props.recipe;
      loadedRecipe.value = hydrated;
      const initial = Number(props.initialServings || hydrated.default_servings || 4);
      targetServings.value = Number.isFinite(initial) && initial > 0 ? initial : 4;
    } else if (props.mode === 'weekly' && props.weeklyPlan) {
      loadedRecipe.value = null;
      const uniqueRecipeIds = Array.from(
        new Set(
          props.weeklyPlan.days.flatMap(d =>
            d.planned_items.map(item => item.recipe_id),
          ),
        ),
      );
      const planDates = props.weeklyPlan.days.map(d => d.plan_date);
      const [hydratedRecipesRaw, activeMealStructure, daySkips] = await Promise.all([
        Promise.all(uniqueRecipeIds.map(id => recipeRepository.getById(id))),
        mealConfigRepository.listActiveMealStructure(),
        mealConfigRepository.listDaySkipsForDates(planDates),
      ]);
      const hydratedRecipes = hydratedRecipesRaw.filter((r): r is Recipe => Boolean(r));
      const meals = extractWeeklyPlanMeals(
        props.weeklyPlan,
        hydratedRecipes.length > 0 ? hydratedRecipes : [...props.recipes],
        {
          activeMealStructure,
          daySkips,
        },
      );
      weeklyMeals.value = meals;
      const scopedPlanned = props.initialScopeDate
        ? meals
            .filter(
              m =>
                m.status === 'planned' && m.planDate === props.initialScopeDate,
            )
            .map(m => m.plannedItemId)
        : meals.filter(m => m.status === 'planned').map(m => m.plannedItemId);
      selectedMealIds.value =
        scopedPlanned.length > 0
          ? scopedPlanned
          : props.initialScopeDate
            ? []
            : meals.map(m => m.plannedItemId);
    }

    rebuildPreviewRows();
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.visible,
  visible => {
    if (visible) {
      void initializeModalData();
    }
  },
  { immediate: true },
);

function changeTargetServings(delta: number): void {
  const current = Number(targetServings.value) || 1;
  targetServings.value = Math.max(1, Math.min(99, current + delta));
  rebuildPreviewRows();
}

function toggleMealSelection(plannedItemId: string): void {
  if (selectedMealIds.value.includes(plannedItemId)) {
    selectedMealIds.value = selectedMealIds.value.filter(id => id !== plannedItemId);
  } else {
    selectedMealIds.value = [...selectedMealIds.value, plannedItemId];
  }
  rebuildPreviewRows();
}

function selectAllMeals(selectAll: boolean): void {
  selectedMealIds.value = selectAll
    ? weeklyMeals.value.map(m => m.plannedItemId)
    : [];
  rebuildPreviewRows();
}

function updateRowQuantity(row: ShoppingPreviewRow, raw: string): void {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) {
    row.toBuyQuantity = null;
    return;
  }
  const num = Number(trimmed);
  if (Number.isFinite(num) && num >= 0) {
    row.toBuyQuantity = Math.round(num * 1000) / 1000;
  }
}

function formatMergedLabel(row: ShoppingPreviewRow): string {
  const merged = computePreviewMergedResult(row);
  return formatShoppingItemQuantity(merged.quantity, merged.unit) || row.name;
}

function closeModal(): void {
  if (saving.value) return;
  emit('close');
}

async function confirmAddToShoppingList(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  errorMessage.value = null;
  try {
    const ops = previewRowsToApprovedAdditions(previewRows.value);
    const summary = await shoppingRepository.applyApprovedAdditions(ops);
    emit('applied', summary);
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Artikel konnten nicht zur Einkaufsliste hinzugefügt werden.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.shopping-preview-overlay {
  z-index: var(--z-dialog);
}

.shopping-preview-modal {
  max-width: 680px;
  width: 100%;
  max-height: 90dvh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-preview-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.shopping-preview-header h2 {
  font-size: var(--text-lg);
}

.shopping-preview-subtitle {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  margin-top: 2px;
}

.shopping-preview-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
}

.shopping-preview-controls.is-weekly {
  flex-direction: column;
  align-items: stretch;
}

.shopping-servings-control {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.shopping-control-label {
  font-size: var(--text-sm);
  font-weight: 600;
}

.shopping-servings-stepper {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.shopping-servings-input {
  width: 60px;
  min-height: 38px;
  text-align: center;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.shopping-pantry-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.shopping-pantry-toggle input[type='checkbox'],
.shopping-preview-select-label input[type='checkbox'],
.shopping-merge-toggle input[type='checkbox'],
.shopping-weekly-meal-option input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.shopping-weekly-meals-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.shopping-weekly-meal-actions {
  display: flex;
  gap: var(--space-1);
}

.shopping-weekly-meals-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 160px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.shopping-weekly-meal-option label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.shopping-preview-warning {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: var(--text-xs);
}

.shopping-preview-error {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.shopping-preview-empty {
  padding: var(--space-4);
  text-align: center;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.shopping-preview-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-preview-row {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.shopping-preview-row.is-covered {
  opacity: 0.72;
  background: var(--color-bg-secondary);
}

.shopping-preview-row.is-ambiguous {
  border-color: var(--color-warning-border);
}

.shopping-preview-row-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.shopping-preview-select-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
}

.shopping-preview-required {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.shopping-preview-pantry-note {
  font-size: var(--text-xs);
  color: var(--color-primary-text);
}

.shopping-preview-pantry-note.is-warning {
  color: var(--color-warning-text);
}

.shopping-preview-edit-grid {
  display: grid;
  grid-template-columns: minmax(80px, 110px) minmax(90px, 120px) minmax(130px, 1fr);
  gap: var(--space-2);
}

.shopping-mini-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shopping-mini-field span {
  font-size: 0.74rem;
  color: var(--color-text-secondary);
}

.shopping-mini-field input,
.shopping-mini-field select {
  min-height: 38px;
  padding: 6px 8px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-xs);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
}

.shopping-preview-existing {
  padding-top: 4px;
  border-top: 1px dashed var(--color-border-subtle);
}

.shopping-merge-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.shopping-preview-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}

@media (max-width: 560px) {
  .shopping-preview-edit-grid {
    grid-template-columns: 1fr 1fr;
  }

  .shopping-mini-field:last-child {
    grid-column: 1 / -1;
  }
}
</style>
