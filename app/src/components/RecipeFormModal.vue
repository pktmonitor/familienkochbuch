<template>
  <div
    v-if="visible && form"
    class="modal-overlay full-screen-page-overlay"
    @click="emit('cancel')"
  >
    <div
      class="modal-content full-screen-page"
      :class="mode === 'create' ? 'create-modal' : 'edit-modal'"
      @click.stop
    >
      <div class="fullscreen-topbar">
        <button
          type="button"
          class="btn btn-secondary btn-sm fullscreen-back-btn"
          :disabled="busy || photoBusy"
          @click="emit('cancel')"
        >
          ← Zurück
        </button>
      </div>

      <div class="detail-inner">
        <h2>
          {{ mode === 'create' ? 'Neues Rezept erstellen' : `${form.name} bearbeiten` }}
        </h2>

        <form
          :class="mode === 'create' ? 'create-form' : 'edit-form'"
          @submit.prevent="emit('submit')"
        >
          <div class="form-group">
            <label :for="mode === 'create' ? 'name' : 'edit-name'">Name *</label>
            <input
              :id="mode === 'create' ? 'name' : 'edit-name'"
              v-model="form.name"
              required
              :placeholder="mode === 'create' ? 'Rezeptname' : undefined"
            />
            <div
              v-if="mode === 'create' && duplicateMatches.length > 0"
              class="duplicate-warning-box"
              role="status"
            >
              <strong>Hinweis: Ähnliches Rezept bereits vorhanden</strong>
              <ul>
                <li v-for="match in duplicateMatches.slice(0, 3)" :key="match.id">
                  <span>
                    {{ match.name }}
                    <small v-if="match.archived">(Archiv)</small>
                    · {{ match.kind === 'exact' ? 'Exakter Treffer' : 'Ähnlicher Name' }}
                  </span>
                  <button
                    type="button"
                    class="duplicate-open-link"
                    @click="emit('open-similar', match.id)"
                  >
                    Ansehen
                  </button>
                </li>
              </ul>
              <small>Du kannst dieses Rezept auf Wunsch trotzdem neu anlegen.</small>
            </div>
          </div>

          <template v-if="mode === 'create'">
            <!-- Rezeptfoto im Erstell-Modus -->
            <section class="form-section photo-form-section">
              <h3>Rezeptfoto (optional)</h3>
              <div class="photo-actions">
                <button type="button" :disabled="photoBusy" @click="emit('capture-photo')">
                  Foto aufnehmen
                </button>
                <button type="button" :disabled="photoBusy" @click="emit('select-photo')">
                  Aus Galerie wählen
                </button>
              </div>
              <img
                v-if="photoPreview"
                class="form-photo-preview"
                :src="photoPreview"
                alt="Vorschau des neuen Rezeptfotos"
              />
              <button
                v-if="photoPreview"
                type="button"
                class="remove-btn"
                :disabled="photoBusy"
                @click="emit('remove-photo')"
              >
                Foto entfernen
              </button>
              <p v-if="photoBusy" class="photo-status">Foto wird verarbeitet ...</p>
              <p v-if="photoError" class="photo-error" role="alert">{{ photoError }}</p>
            </section>

            <div class="form-group">
              <label for="new-cat-search">Kategorien &amp; Gerichtstypen (optional)</label>
              <CategorySelector
                v-if="categoryRecords && categoryRecords.length > 0"
                v-model="selectedCategoryIds"
                :categories="categoryRecords"
                :disabled="busy"
                id-prefix="new-cat"
                @manage="emit('open-category-manage')"
              />
              <select v-else id="category" v-model="form.category">
                <option value="">Ohne Kategorie</option>
                <option
                  v-for="category in recipeCategories"
                  :key="category"
                  :value="category"
                >
                  {{ category }}
                </option>
              </select>
            </div>

            <div class="form-group servings-picker-group">
              <label for="new-servings">Rezeptstandard (Personen)</label>
              <div class="servings-adjuster-controls">
                <button
                  type="button"
                  aria-label="Eine Portion weniger"
                  :disabled="form.default_servings <= 1 || busy"
                  @click="emit('step-servings', -1)"
                >
                  −
                </button>
                <input
                  id="new-servings"
                  v-model.number="form.default_servings"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  :disabled="busy"
                />
                <button
                  type="button"
                  aria-label="Eine Portion mehr"
                  :disabled="form.default_servings >= 100 || busy"
                  @click="emit('step-servings', 1)"
                >
                  +
                </button>
                <span class="servings-unit-label">Personen</span>
              </div>
            </div>

            <div class="form-group">
              <label for="description">Beschreibung</label>
              <textarea
                id="description"
                v-model="form.description"
                rows="3"
                placeholder="Kurze Beschreibung (optional)"
              ></textarea>
            </div>

            <div class="form-row">
              <div class="form-group">
                <label for="prepTime">Vorbereitungszeit (min)</label>
                <input
                  id="prepTime"
                  v-model.number="form.preparation_minutes"
                  type="number"
                  min="0"
                  placeholder="15"
                />
              </div>

              <div class="form-group">
                <label for="cookTime">Kochzeit (min)</label>
                <input
                  id="cookTime"
                  v-model.number="form.cooking_minutes"
                  type="number"
                  min="0"
                  placeholder="30"
                />
              </div>
            </div>
          </template>

          <template v-else>
            <div class="form-group">
              <label for="edit-description">Beschreibung</label>
              <textarea id="edit-description" v-model="form.description" rows="3"></textarea>
            </div>

            <div class="form-group">
              <label for="edit-cat-search">Kategorien &amp; Gerichtstypen (optional)</label>
              <CategorySelector
                v-if="categoryRecords && categoryRecords.length > 0"
                v-model="selectedCategoryIds"
                :categories="categoryRecords"
                :disabled="busy"
                id-prefix="edit-cat"
                @manage="emit('open-category-manage')"
              />
              <select v-else id="edit-category" v-model="form.category">
                <option value="">Ohne Kategorie</option>
                <option
                  v-if="form.category && !isRecipeCategory(form.category)"
                  :value="form.category"
                >
                  {{ getRecipeCategoryDisplayLabel(form.category) }} (bisherige Kategorie)
                </option>
                <option
                  v-for="category in recipeCategories"
                  :key="category"
                  :value="category"
                >
                  {{ category }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label for="edit-servings">Portionen</label>
              <div class="servings-adjuster-controls">
                <button
                  type="button"
                  aria-label="Eine Portion weniger"
                  :disabled="form.default_servings <= 1 || busy"
                  @click="emit('step-servings', -1)"
                >
                  −
                </button>
                <input
                  id="edit-servings"
                  v-model.number="form.default_servings"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  :disabled="busy"
                />
                <button
                  type="button"
                  aria-label="Eine Portion mehr"
                  :disabled="form.default_servings >= 100 || busy"
                  @click="emit('step-servings', 1)"
                >
                  +
                </button>
                <span class="servings-unit-label">Personen</span>
              </div>
            </div>

            <div class="form-row">
              <div class="form-group">
                <label for="edit-prepTime">Vorbereitungszeit (min)</label>
                <input id="edit-prepTime" v-model.number="form.preparation_minutes" type="number" min="0" />
              </div>

              <div class="form-group">
                <label for="edit-cookTime">Kochzeit (min)</label>
                <input id="edit-cookTime" v-model.number="form.cooking_minutes" type="number" min="0" />
              </div>
            </div>

            <!-- Rezeptfoto im Bearbeiten-Modus -->
            <section class="form-section photo-form-section">
              <h3>Rezeptfoto (optional)</h3>
              <div class="photo-actions">
                <button type="button" :disabled="photoBusy" @click="emit('capture-photo')">
                  Foto aufnehmen
                </button>
                <button type="button" :disabled="photoBusy" @click="emit('select-photo')">
                  Aus Galerie wählen
                </button>
              </div>
              <img
                v-if="photoPreview"
                class="form-photo-preview"
                :src="photoPreview"
                alt="Vorschau des bearbeiteten Rezeptfotos"
              />
              <p
                v-else-if="hasExistingPhotoId && !photoChanged"
                class="photo-placeholder"
              >
                Das gespeicherte Foto ist gerade nicht als Vorschau verfügbar.
              </p>
              <button
                v-if="photoPreview || hasExistingPhotoId"
                type="button"
                class="remove-btn"
                :disabled="photoBusy"
                @click="emit('remove-photo')"
              >
                Foto entfernen
              </button>
              <p v-if="photoBusy" class="photo-status">Foto wird verarbeitet ...</p>
              <p v-if="photoError" class="photo-error" role="alert">{{ photoError }}</p>
            </section>
          </template>

          <!-- Geeignete Mahlzeiten (optional) -->
          <section
            v-if="visibleMealTypeOptions.length > 0"
            class="recipe-meal-types-editor"
          >
            <h3>Geeignete Mahlzeiten (optional)</h3>
            <p class="recipe-meal-types-hint">
              Keine Auswahl = für alle Mahlzeiten geeignet.
            </p>
            <div class="recipe-meal-types-grid">
              <label
                v-for="meal in visibleMealTypeOptions"
                :key="meal.id"
                class="recipe-meal-type-option"
                :class="{ 'is-selected': (form.suitable_meal_type_ids ?? []).includes(meal.id) }"
              >
                <input
                  type="checkbox"
                  :checked="(form.suitable_meal_type_ids ?? []).includes(meal.id)"
                  :disabled="busy"
                  @change="emit('toggle-suitable-meal-type', meal.id)"
                />
                <span>
                  {{ meal.name }}
                  <small v-if="!meal.is_active || meal.archived_at">(inaktiv)</small>
                </span>
              </label>
            </div>
          </section>

          <!-- Familienvorlieben -->
          <section class="recipe-preferences-editor">
            <h3>Familienvorlieben</h3>
            <p>
              {{
                mode === 'create'
                  ? 'Wie steht jedes Familienmitglied zu diesem Rezept?'
                  : 'Tippe auf eine Auswahl, um sie jederzeit zu ändern.'
              }}
            </p>

            <div v-if="familyMembers.length">
              <div
                v-for="member in familyMembers"
                :key="member.id"
                class="recipe-preference-person"
              >
                <strong>{{ member.name }}</strong>

                <div class="recipe-preference-choices">
                  <button
                    type="button"
                    :class="{
                      'preference-active preference-likes':
                        preferenceValues[member.id] === 'likes'
                    }"
                    :aria-pressed="preferenceValues[member.id] === 'likes'"
                    @click="emit('set-preference', member.id, 'likes')"
                  >
                    ♥ Mag ich
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-neutral':
                        !preferenceValues[member.id]
                    }"
                    :aria-pressed="!preferenceValues[member.id]"
                    @click="emit('set-preference', member.id, null)"
                  >
                    Neutral
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-dislikes':
                        preferenceValues[member.id] === 'dislikes'
                    }"
                    :aria-pressed="preferenceValues[member.id] === 'dislikes'"
                    @click="emit('set-preference', member.id, 'dislikes')"
                  >
                    ✕ Mag ich nicht
                  </button>
                </div>
              </div>
            </div>

            <p v-else class="recipe-preference-empty">
              Noch keine Familienmitglieder angelegt.
            </p>
          </section>

          <!-- Zutaten + Schnelleingabe (Multi-Line Parser) -->
          <section class="form-section">
            <div class="ingredients-section-header">
              <h3>Zutaten (optional)</h3>
              <button
                type="button"
                class="quick-entry-toggle-btn"
                :aria-expanded="quickEntryOpen"
                :disabled="busy"
                @click="toggleQuickEntry"
              >
                {{ quickEntryOpen ? 'Schnelleingabe schließen' : '+ Zutaten als Text einfügen' }}
              </button>
            </div>

            <div v-if="quickEntryOpen" class="quick-entry-panel">
              <label for="ingredient-quick-entry-input" class="quick-entry-label">
                Mehrzeilige Zutatenliste einfügen
              </label>
              <textarea
                id="ingredient-quick-entry-input"
                v-model="quickEntryText"
                rows="4"
                class="quick-entry-textarea"
                placeholder="Eine Zutat pro Zeile, z. B.:&#10;400 g Mehl&#10;250 ml Milch&#10;2 Eier&#10;1 Prise Salz"
              ></textarea>

              <div v-if="parsedPreview.length > 0" class="quick-entry-preview">
                <div class="quick-entry-preview-header">
                  <strong>Vorschau ({{ parsedPreview.length }})</strong>
                  <span>Werte vor Übernahme bei Bedarf direkt anpassen</span>
                </div>

                <div
                  v-for="(item, idx) in parsedPreview"
                  :key="item.id"
                  class="quick-preview-row"
                  :class="{ 'needs-review': !item.recognized }"
                >
                  <input
                    v-model.number="item.quantity"
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Menge"
                    class="ingredient-quantity"
                    :aria-label="'Menge Zeile ' + (idx + 1)"
                  />
                  <input
                    v-model="item.name"
                    type="text"
                    placeholder="Zutat"
                    class="ingredient-name"
                    :aria-label="'Zutat Zeile ' + (idx + 1)"
                  />
                  <input
                    v-model="item.unit"
                    type="text"
                    placeholder="Einheit"
                    class="ingredient-unit"
                    :aria-label="'Einheit Zeile ' + (idx + 1)"
                  />
                  <span v-if="!item.recognized" class="quick-review-badge">Prüfen</span>
                  <span v-else class="quick-ok-badge">OK</span>
                </div>

                <div class="quick-entry-apply-actions">
                  <template v-if="hasExistingNonEmptyIngredients">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      @click="applyQuickIngredients('append')"
                    >
                      An vorhandene anhängen
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="applyQuickIngredients('replace')"
                    >
                      Vorhandene Zutaten ersetzen
                    </button>
                  </template>
                  <button
                    v-else
                    type="button"
                    class="btn btn-primary btn-sm"
                    @click="applyQuickIngredients('replace')"
                  >
                    Zutaten übernehmen
                  </button>
                </div>
              </div>
            </div>

            <div
              v-for="(ingredient, index) in form.ingredients"
              :key="ingredient.id || index"
              class="ingredient-block"
            >
              <div class="ingredient-row">
                <input
                  v-model.number="ingredient.quantity"
                  type="number"
                  step="any"
                  placeholder="Menge (optional)"
                  class="ingredient-quantity"
                />
                <input
                  v-model="ingredient.name"
                  type="text"
                  placeholder="Zutat"
                  class="ingredient-name"
                />
                <input
                  v-model="ingredient.unit"
                  type="text"
                  placeholder="Einheit (z.B. g, ml)"
                  class="ingredient-unit"
                />
                <button
                  type="button"
                  class="remove-btn"
                  @click="emit('remove-ingredient', index)"
                >
                  ×
                </button>
              </div>

              <div
                v-if="sortedPantryItems.length > 0 && ingredient.name.trim()"
                class="ingredient-pantry-link-row"
              >
                <label :for="'ing-pantry-link-' + index" class="ingredient-pantry-label">
                  Vorrat:
                </label>
                <select
                  :id="'ing-pantry-link-' + index"
                  class="ingredient-pantry-select"
                  :value="getIngredientLinkSelectValue(ingredient)"
                  :disabled="busy"
                  @change="onIngredientLinkChange(ingredient, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="auto">Automatisch zuordnen (exakter Name)</option>
                  <option value="none">Nicht im Vorrat / beim Kochen überspringen</option>
                  <option
                    v-if="ingredient.pantry_link_mode === 'linked' && ingredient.pantry_item_id && !hasPantryItemId(ingredient.pantry_item_id)"
                    :value="'item:' + ingredient.pantry_item_id"
                  >
                    Verknüpfter Vorratsartikel nicht mehr vorhanden
                  </option>
                  <optgroup label="Vorratsartikel direkt verknüpfen">
                    <option
                      v-for="pantry in sortedPantryItems"
                      :key="pantry.id"
                      :value="'item:' + pantry.id"
                    >
                      {{ formatPantryOptionLabel(pantry, ingredient.unit) }}
                    </option>
                  </optgroup>
                </select>
              </div>
            </div>
            <button
              type="button"
              class="add-ingredient-btn"
              @click="emit('add-ingredient')"
            >
              + Zutat hinzufügen
            </button>
          </section>

          <!-- Arbeitsschritte -->
          <section class="form-section">
            <h3>Ablauf (optional)</h3>
            <div v-for="(step, index) in form.steps" :key="index" class="step-row">
              <textarea
                v-model="step.instruction"
                rows="2"
                placeholder="Schrittbeschreibung"
                class="step-instruction"
              ></textarea>
              <button
                type="button"
                class="remove-btn"
                @click="emit('remove-step', index)"
              >
                ×
              </button>
            </div>
            <button
              type="button"
              class="add-step-btn"
              @click="emit('add-step')"
            >
              + Schritt hinzufügen
            </button>
          </section>

          <div class="form-actions">
            <button
              type="button"
              class="cancel-btn"
              :disabled="busy || photoBusy"
              @click="emit('cancel')"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              class="submit-btn"
              :disabled="busy || photoBusy"
            >
              {{
                busy
                  ? 'Wird gespeichert ...'
                  : mode === 'create'
                    ? 'Rezept speichern'
                    : 'Änderungen speichern'
              }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CategorySelector from './CategorySelector.vue';
import type { FamilyMember } from '../services/family-repository';
import {
  parseIngredientLines,
  type ParsedIngredientLine,
} from '../services/ingredient-parser';

import { areCookingUnitsCompatible } from '../services/cooking-consumption-service';
import type { IngredientPantryLinkMode } from '../services/cooking-consumption-types';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import type { PantryItem } from '../services/pantry-repository';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import {
  buildCategoryLookupMap,
  getRecipeAssignedCategoryIds,
} from '../services/recipe-categories';
import { formatIngredientQuantity } from '../services/recipe-scaling';

type RecipePreferenceChoice = 'likes' | 'dislikes' | null;

export interface FormIngredientDraft {
  id?: string;
  name: string;
  quantity: number | null;
  unit: string;
  pantry_item_id?: string | null;
  pantry_link_mode?: IngredientPantryLinkMode;
}

export interface FormStepDraft {
  instruction: string;
}

export interface RecipeFormDraft {
  name: string;
  description: string;
  category: string;
  category_ids?: string[];
  suitable_meal_type_ids: string[];
  default_servings: number;
  preparation_minutes: number;
  cooking_minutes: number;
  ingredients: FormIngredientDraft[];
  steps: FormStepDraft[];
}

export interface DuplicateRecipeMatchItem {
  id: string;
  name: string;
  archived: boolean;
  kind: 'exact' | 'similar';
}

const props = defineProps<{
  visible: boolean;
  mode: 'create' | 'edit';
  form: RecipeFormDraft | null;
  busy: boolean;
  photoBusy: boolean;
  photoPreview: string | null;
  hasExistingPhotoId?: boolean;
  photoChanged?: boolean;
  photoError: string | null;
  recipeCategories: readonly string[];
  categoryRecords?: readonly RecipeCategoryRecord[];
  mealTypes: ReadonlyArray<MealTypeWithSlots>;
  pantryItems?: ReadonlyArray<PantryItem>;
  isRecipeCategory: (category: string | null | undefined) => boolean;
  getRecipeCategoryDisplayLabel: (category: string | null | undefined) => string;
  duplicateMatches: ReadonlyArray<DuplicateRecipeMatchItem>;
  familyMembers: ReadonlyArray<FamilyMember>;
  preferenceValues: Record<string, RecipePreferenceChoice>;
}>();

const categoryLookup = computed(() =>
  buildCategoryLookupMap(props.categoryRecords ?? []),
);

const selectedCategoryIds = computed<string[]>({
  get() {
    if (!props.form) return [];
    if (Array.isArray(props.form.category_ids) && props.form.category_ids.length > 0) {
      return props.form.category_ids;
    }
    return getRecipeAssignedCategoryIds(props.form, categoryLookup.value);
  },
  set(ids: string[]) {
    if (!props.form) return;
    const cleanIds = Array.from(new Set(ids.map(id => id.trim()).filter(Boolean)));
    props.form.category_ids = cleanIds;
    const primary = cleanIds.length > 0 ? categoryLookup.value.get(cleanIds[0]) : undefined;
    props.form.category = primary?.name ?? '';
  },
});

const visibleMealTypeOptions = computed(() => {
  const selectedIds = new Set(props.form?.suitable_meal_type_ids ?? []);
  return props.mealTypes.filter(
    meal => (meal.is_active && meal.archived_at === null) || selectedIds.has(meal.id),
  );
});

const emit = defineEmits<{
  (e: 'cancel'): void;
  (e: 'submit'): void;
  (e: 'capture-photo'): void;
  (e: 'select-photo'): void;
  (e: 'remove-photo'): void;
  (e: 'step-servings', delta: number): void;
  (e: 'open-similar', recipeId: string): void;
  (e: 'open-category-manage'): void;
  (e: 'toggle-suitable-meal-type', mealTypeId: string): void;
  (e: 'set-preference', memberId: string, preference: RecipePreferenceChoice): void;
  (e: 'add-ingredient'): void;
  (e: 'remove-ingredient', index: number): void;
  (e: 'apply-quick-ingredients', mode: 'append' | 'replace', ingredients: FormIngredientDraft[]): void;
  (e: 'add-step'): void;
  (e: 'remove-step', index: number): void;
}>();

const quickEntryOpen = ref(false);
const quickEntryText = ref('');
const parsedPreview = ref<ParsedIngredientLine[]>([]);

watch(
  () => [props.visible, props.mode],
  () => {
    quickEntryOpen.value = false;
    quickEntryText.value = '';
    parsedPreview.value = [];
  },
);

watch(quickEntryText, text => {
  parsedPreview.value = parseIngredientLines(text);
});

const hasExistingNonEmptyIngredients = computed(() =>
  (props.form?.ingredients ?? []).some(
    ing => ing.name.trim().length > 0 || ing.unit.trim().length > 0 || ing.quantity !== null,
  ),
);

function toggleQuickEntry(): void {
  quickEntryOpen.value = !quickEntryOpen.value;
}

function applyQuickIngredients(applyMode: 'append' | 'replace'): void {
  const cleaned: FormIngredientDraft[] = parsedPreview.value
    .map(item => ({
      name: item.name.trim(),
      quantity:
        item.quantity !== null && Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0
          ? Number(item.quantity)
          : null,
      unit: item.unit.trim(),
      pantry_item_id: null,
      pantry_link_mode: 'auto' as const,
    }))
    .filter(item => item.name.length > 0);

  if (cleaned.length === 0) return;

  emit('apply-quick-ingredients', applyMode, cleaned);
  quickEntryText.value = '';
  parsedPreview.value = [];
  quickEntryOpen.value = false;
}

const sortedPantryItems = computed(() =>
  [...(props.pantryItems ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'de-DE')),
);

function hasPantryItemId(id: string): boolean {
  return sortedPantryItems.value.some(item => item.id === id);
}

function getIngredientLinkSelectValue(ingredient: FormIngredientDraft): string {
  if (ingredient.pantry_link_mode === 'none') return 'none';
  if (ingredient.pantry_link_mode === 'linked' && ingredient.pantry_item_id) {
    return `item:${ingredient.pantry_item_id}`;
  }
  return 'auto';
}

function onIngredientLinkChange(
  ingredient: FormIngredientDraft,
  rawValue: string,
): void {
  if (rawValue === 'none') {
    ingredient.pantry_link_mode = 'none';
    ingredient.pantry_item_id = null;
    return;
  }
  if (rawValue.startsWith('item:')) {
    ingredient.pantry_link_mode = 'linked';
    ingredient.pantry_item_id = rawValue.slice(5) || null;
    return;
  }
  ingredient.pantry_link_mode = 'auto';
  ingredient.pantry_item_id = null;
}

function formatPantryOptionLabel(pantry: PantryItem, ingredientUnit: string): string {
  const qtyText =
    pantry.quantity !== null
      ? ` (${formatIngredientQuantity(pantry.quantity)} ${pantry.unit})`.trimEnd()
      : pantry.unit
        ? ` (${pantry.unit})`
        : '';
  const compatible = areCookingUnitsCompatible(pantry.unit, ingredientUnit);
  const compatNote =
    ingredientUnit.trim() && pantry.unit.trim() && !compatible
      ? ' · ⚠ Einheit abweichend'
      : '';
  return `${pantry.name}${qtyText}${compatNote}`;
}
</script>

<style scoped>
.create-form,
.edit-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-group label {
  font-weight: 600;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.form-group input,
.form-group textarea,
.form-group select {
  width: 100%;
  min-height: var(--touch-min);
  padding: 10px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
}

.form-section {
  margin-top: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border-subtle);
}

.form-section h3 {
  color: var(--color-text-primary);
  font-size: 1.08rem;
  margin-bottom: var(--space-3);
}

.ingredients-section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.ingredients-section-header h3 {
  margin-bottom: 0;
}

.quick-entry-toggle-btn {
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-sm);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
}

.quick-entry-panel {
  display: grid;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.quick-entry-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.quick-entry-textarea {
  width: 100%;
  min-height: 98px;
  padding: 10px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  resize: vertical;
}

.quick-entry-preview {
  display: grid;
  gap: var(--space-2);
}

.quick-entry-preview-header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.quick-preview-row {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) 88px auto;
  gap: var(--space-2);
  align-items: center;
}

.quick-preview-row.needs-review input {
  border-color: var(--color-warning-border);
}

.quick-review-badge,
.quick-ok-badge {
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 700;
  text-align: center;
}

.quick-review-badge {
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.quick-ok-badge {
  border: 1px solid var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.quick-entry-apply-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-1);
}

.photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.photo-actions button {
  min-height: var(--touch-min);
  padding: 9px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-weight: 600;
}

.photo-actions button:hover:not(:disabled) {
  background: var(--color-bg-secondary);
}

.photo-actions button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.form-photo-preview {
  display: block;
  width: 100%;
  max-height: 260px;
  object-fit: contain;
  margin: var(--space-3) 0;
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.photo-placeholder,
.photo-status {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.photo-error {
  color: var(--color-danger);
  font-size: var(--text-sm);
  margin-top: var(--space-2);
}

.ingredient-block {
  display: grid;
  gap: 6px;
  margin-bottom: var(--space-2);
}

.ingredient-block .ingredient-row {
  margin-bottom: 0;
}

.ingredient-pantry-link-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-left: 4px;
}

.ingredient-pantry-label {
  flex-shrink: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.ingredient-pantry-select {
  flex: 1;
  min-width: 0;
  min-height: 36px;
  padding: 5px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-xs);
}

.ingredient-row,
.step-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 110px 44px;
  gap: var(--space-2);
  align-items: center;
  margin-bottom: var(--space-2);
}

.step-row {
  grid-template-columns: minmax(0, 1fr) 44px;
}

.ingredient-quantity,
.ingredient-name,
.ingredient-unit,
.step-instruction {
  min-width: 0;
  min-height: var(--touch-min);
  padding: 9px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.95rem;
}

.remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--touch-min);
  min-height: var(--touch-min);
  padding: 0 12px;
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-sm);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 1.25rem;
  font-weight: 600;
}

.photo-form-section .remove-btn {
  width: auto;
  font-size: var(--text-sm);
  padding: 8px 14px;
}

.add-ingredient-btn,
.add-step-btn {
  min-height: var(--touch-min);
  margin-top: var(--space-1);
  padding: 9px 14px;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-sm);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);
}

.submit-btn {
  flex: 1 1 200px;
  min-height: var(--touch-min);
  padding: 11px 18px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-weight: 600;
}

.submit-btn:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.cancel-btn {
  min-height: var(--touch-min);
  padding: 11px 18px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-weight: 600;
}

.cancel-btn:hover:not(:disabled) {
  background: var(--color-bg-secondary);
}

.duplicate-warning-box {
  display: grid;
  gap: var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: var(--text-sm);
}

.duplicate-warning-box ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
}

.duplicate-warning-box li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.duplicate-open-link {
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 600;
}

@media (max-width: 600px) {
  .create-form,
  .edit-form {
    padding: var(--space-4);
  }

  .form-row {
    grid-template-columns: 1fr;
  }

  .ingredient-row {
    grid-template-columns: 80px minmax(0, 1fr) 88px 44px;
  }

  .quick-preview-row {
    grid-template-columns: 64px minmax(0, 1fr) 72px auto;
    gap: 6px;
  }
}

.recipe-meal-types-editor {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.recipe-meal-types-editor h3 {
  margin: 0;
  font-size: 1.05rem;
}

.recipe-meal-types-hint {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.recipe-meal-types-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.recipe-meal-type-option {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--touch-min);
  padding: 6px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}

.recipe-meal-type-option.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.recipe-meal-type-option input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}
</style>
