<template>
  <div class="recipe-list">
    <div class="recipes-mode-tabs" role="tablist" aria-label="Rezeptsammlung oder Archiv">
      <button
        type="button"
        role="tab"
        class="recipes-mode-tab"
        :class="{ 'is-active': !showArchivedRecipes }"
        :aria-selected="!showArchivedRecipes"
        @click="emit('toggle-archived', false)"
      >
        Aktive Rezepte ({{ recipesCount }})
      </button>
      <button
        type="button"
        role="tab"
        class="recipes-mode-tab"
        :class="{ 'is-active': showArchivedRecipes }"
        :aria-selected="showArchivedRecipes"
        @click="emit('toggle-archived', true)"
      >
        Archiv ({{ archivedCount }})
      </button>
    </div>

    <div
      v-if="archiveNotice"
      class="archive-notice-banner"
      role="status"
    >
      <span>{{ archiveNotice }}</span>
      <div class="archive-notice-actions">
        <button
          v-if="hasLastArchiveAction"
          type="button"
          class="archive-undo-btn"
          :disabled="archiveRestoreBusyId !== null"
          @click="emit('undo-archive-action')"
        >
          Rückgängig
        </button>
        <button
          type="button"
          class="archive-notice-close"
          aria-label="Hinweis schließen"
          @click="emit('dismiss-archive-notice')"
        >
          ×
        </button>
      </div>
    </div>

    <template v-if="showArchivedRecipes">
      <div class="controls recipe-filter-controls">
        <div class="recipe-search-row">
          <input
            type="text"
            :value="searchQuery"
            placeholder="Archivierte Rezepte suchen..."
            class="search-input"
            @input="onSearchInput"
          />
        </div>
      </div>

      <div v-if="archivedCount === 0" class="empty-state">
        <p>Keine archivierten Rezepte vorhanden.</p>
        <p class="archive-empty-hint">
          Archivierte Rezepte bleiben mit ihrer Kochhistorie und früheren Wochenplänen erhalten und können hier jederzeit wiederhergestellt werden.
        </p>
      </div>

      <div v-else-if="filteredArchivedRecipes.length === 0" class="empty-state">
        <p>Keine archivierten Rezepte passen zur Suche.</p>
      </div>

      <div v-else class="recipes-grid archive-recipes-grid">
        <RecipeCard
          v-for="recipe in filteredArchivedRecipes"
          :key="recipe.id"
          :recipe="recipe"
          :photo-url="recipePhotoPreviews[recipe.id] ?? null"
          :categories="categoriesForRecipe(recipe)"
          :category-label="categoryLabelForCard(recipe)"
          :show-favorite-toggle="false"
          :is-archive="true"
          :archived-date-label="recipe.archived_at ? formatLastCookedDate(recipe.archived_at) : null"
          @open="emit('open-recipe', $event)"
        >
          <template #actions>
            <div
              v-if="archiveRestoreConfirmId === recipe.id"
              class="archive-restore-confirm"
            >
              <span>Rezept wiederherstellen?</span>
              <button
                type="button"
                class="archive-restore-confirm-btn"
                :disabled="archiveRestoreBusyId === recipe.id"
                @click="emit('restore-archived', recipe)"
              >
                {{ archiveRestoreBusyId === recipe.id ? 'Wird wiederhergestellt ...' : 'Ja, wiederherstellen' }}
              </button>
              <button
                type="button"
                class="archive-restore-cancel-btn"
                :disabled="archiveRestoreBusyId === recipe.id"
                @click="emit('cancel-restore-archived')"
              >
                Abbrechen
              </button>
            </div>

            <button
              v-else
              type="button"
              class="archive-restore-btn"
              :disabled="archiveRestoreBusyId !== null"
              @click="emit('request-restore-archived', recipe.id)"
            >
              Wiederherstellen
            </button>
          </template>
        </RecipeCard>
      </div>
    </template>

    <template v-else>
      <!-- Suchfeld, Favoriten-Direktschalter, Sortierung und Filter -->
      <div class="controls recipe-filter-controls">
        <div class="recipe-search-row">
          <input
            type="text"
            :value="searchQuery"
            placeholder="Rezepte suchen..."
            class="search-input"
            @input="onSearchInput"
          />

          <button
            type="button"
            class="quick-fav-chip-btn"
            :class="{ 'is-active': showFavoritesOnly }"
            :aria-pressed="showFavoritesOnly"
            title="Nur Favoriten anzeigen"
            @click="emit('update:showFavoritesOnly', !showFavoritesOnly)"
          >
            {{ showFavoritesOnly ? '★ Favoriten' : '☆ Favoriten' }}
          </button>

          <select
            :value="sortMode"
            class="recipe-sort-select"
            aria-label="Rezepte sortieren"
            @change="onSortChange"
          >
            <option value="default">Sortierung: Standard</option>
            <option value="category">Kategorie (A–Z)</option>
            <option value="lastCooked">Zuletzt gekocht</option>
            <option value="name">Name (A–Z)</option>
            <option value="favorites">Favoriten zuerst</option>
          </select>

          <button
            type="button"
            class="filter-toggle-btn"
            :aria-expanded="showFilterPanel"
            @click="emit('update:showFilterPanel', !showFilterPanel)"
          >
            Filter
            <span v-if="activeFilterCount">({{ activeFilterCount }})</span>
            <span aria-hidden="true">{{ showFilterPanel ? '▴' : '▾' }}</span>
          </button>

          <button
            type="button"
            class="filter-toggle-btn"
            @click="emit('open-category-manage')"
          >
            Kategorien
          </button>

          <button
            type="button"
            class="filter-toggle-btn"
            @click="emit('open-url-import')"
          >
            URL importieren
          </button>

          <button type="button" class="create-btn" @click="emit('open-create')">
            + Rezept erstellen
          </button>
        </div>

        <!-- Aktive Filter können einzeln entfernt werden. -->
        <div v-if="hasActiveRecipeFilters" class="active-filter-chips">
          <button
            v-if="searchQuery.trim()"
            type="button"
            class="filter-chip"
            @click="emit('update:searchQuery', '')"
          >
            Suche: {{ searchQuery }} <span aria-hidden="true">×</span>
          </button>

          <button
            v-if="selectedCategoryFilter"
            type="button"
            class="filter-chip"
            @click="emit('update:selectedCategoryFilter', '')"
          >
            {{ categoryFilterLabel(selectedCategoryFilter) }}
            <span aria-hidden="true">×</span>
          </button>

          <button
            v-if="selectedMealTypeFilter && activeMealFilterLabel"
            type="button"
            class="filter-chip"
            @click="emit('update:selectedMealTypeFilter', '')"
          >
            Mahlzeit: {{ activeMealFilterLabel }}
            <span aria-hidden="true">×</span>
          </button>

          <button
            v-for="member in selectedFamilyMembers"
            :key="member.id"
            type="button"
            class="filter-chip"
            @click="emit('remove-family-member', member.id)"
          >
            Familie: {{ member.name }} <span aria-hidden="true">×</span>
          </button>

          <button
            v-for="ingredient in selectedIngredientFilters"
            :key="ingredient"
            type="button"
            class="filter-chip"
            @click="emit('remove-ingredient', ingredient)"
          >
            {{ ingredient }} <span aria-hidden="true">×</span>
          </button>

          <button
            v-if="showFavoritesOnly"
            type="button"
            class="filter-chip"
            @click="emit('update:showFavoritesOnly', false)"
          >
            Favoriten <span aria-hidden="true">×</span>
          </button>

          <button
            type="button"
            class="filter-clear-all"
            @click="emit('reset-filters')"
          >
            Alle löschen
          </button>
        </div>

        <!-- Der Filterbereich klappt erst nach Klick auf Filter auf. -->
        <div v-if="showFilterPanel" class="filter-panel">
          <fieldset class="filter-family-fieldset">
            <legend>Familienmitglieder</legend>
            <p class="filter-help">
              Rezepte mit mindestens einer Ablehnung werden ausgeblendet.
              Die übrigen werden nach positiven Vorlieben sortiert.
            </p>

            <div v-if="familyMembers.length > 0" class="filter-family-options">
              <label
                v-for="member in familyMembers"
                :key="member.id"
                class="filter-family-option"
              >
                <input
                  type="checkbox"
                  :value="member.id"
                  :checked="selectedFamilyMemberIds.includes(member.id)"
                  @change="onFamilyCheckboxChange(member.id, $event)"
                />
                <span>{{ member.name }}</span>
              </label>
            </div>

            <p v-else-if="familyLoading" class="filter-help">
              Familienmitglieder werden geladen ...
            </p>
            <p v-else class="filter-help">
              Noch keine Familienmitglieder angelegt.
            </p>

            <p v-if="familyFilterLoading" class="filter-help">
              Familienvorlieben werden aktualisiert ...
            </p>
            <p v-if="familyFilterError" class="family-filter-error" role="alert">
              {{ familyFilterError }}
            </p>
          </fieldset>

          <div class="filter-panel-section">
            <div class="filter-category-head">
              <label for="recipe-category-filter">Kategorie</label>
              <button
                type="button"
                class="filter-category-manage-link"
                @click="emit('open-category-manage')"
              >
                Kategorien verwalten
              </button>
            </div>
            <select
              id="recipe-category-filter"
              :value="selectedCategoryFilter"
              class="filter-select"
              @change="onCategoryChange"
            >
              <option value="">Alle Kategorien</option>
              <template v-if="recipeCategoryRecords && recipeCategoryRecords.length > 0">
                <option
                  v-for="cat in activeFilterCategoryOptions"
                  :key="cat.id"
                  :value="cat.id"
                >
                  {{ cat.name }}
                </option>
                <optgroup
                  v-if="archivedFilterCategoryOptions.length > 0"
                  label="Archivierte Kategorien"
                >
                  <option
                    v-for="cat in archivedFilterCategoryOptions"
                    :key="cat.id"
                    :value="cat.id"
                  >
                    {{ cat.name }} (archiviert)
                  </option>
                </optgroup>
                <option value="none">Ohne Kategorie</option>
              </template>
              <template v-else>
                <option value="main">Hauptgericht</option>
                <option value="soups">Suppe / Vorspeise</option>
                <option value="sides">Beilage</option>
                <option value="none">Ohne Kategorie</option>
                <option value="other">Weitere Rezepte</option>
              </template>
            </select>
          </div>

          <div v-if="activeMealTypes.length > 0" class="filter-panel-section">
            <label for="recipe-meal-type-filter">Mahlzeit</label>
            <select
              id="recipe-meal-type-filter"
              :value="selectedMealTypeFilter"
              class="filter-select"
              @change="onMealTypeFilterChange"
            >
              <option value="">Alle Mahlzeiten</option>
              <option
                v-for="meal in activeMealTypes"
                :key="meal.id"
                :value="meal.id"
              >
                {{ meal.name }}
              </option>
            </select>
          </div>

          <div class="filter-panel-section">
            <button
              type="button"
              class="filter-favorites-btn"
              :aria-pressed="showFavoritesOnly"
              @click="emit('update:showFavoritesOnly', !showFavoritesOnly)"
            >
              {{ showFavoritesOnly ? '⭐ Favoriten aktiv' : '☆ Nur Favoriten anzeigen' }}
            </button>
          </div>

          <fieldset class="filter-ingredient-fieldset">
            <legend>Zutaten auswählen</legend>
            <p class="filter-help">
              Mehrere Zutaten möglich. Rezepte mit mehr Treffern stehen weiter oben.
            </p>

            <div
              v-if="ingredientFilterOptions.length > 0"
              class="filter-ingredient-options"
            >
              <label
                v-for="ingredient in ingredientFilterOptions"
                :key="ingredient"
                class="filter-ingredient-option"
              >
                <input
                  type="checkbox"
                  :value="ingredient"
                  :checked="selectedIngredientFilters.includes(ingredient)"
                  @change="onIngredientCheckboxChange(ingredient, $event)"
                />
                <span>{{ ingredient }}</span>
              </label>
            </div>

            <p v-else class="filter-help">
              Noch keine Zutaten in den Rezepten vorhanden.
            </p>
          </fieldset>

          <div class="filter-panel-footer">
            <button
              type="button"
              class="filter-clear-all"
              @click="emit('reset-filters')"
            >
              Alle Filter zurücksetzen
            </button>
            <button
              type="button"
              class="filter-close-btn"
              @click="emit('update:showFilterPanel', false)"
            >
              Schließen
            </button>
          </div>
        </div>
      </div>

      <!-- Leere Ansicht -->
      <div v-if="filteredRecipesCount === 0" class="empty-state">
        <p>
          {{ selectedFamilyMemberIds.length > 0
            ? 'Keine Rezepte passen zu den ausgewählten Familienmitgliedern.'
            : 'Keine Rezepte vorhanden' }}
        </p>
        <button type="button" class="create-btn" @click="emit('open-create')">
          Rezept erstellen
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="emit('open-cookbook')">
          Internes Kochbuch (60 Rezepte)
        </button>
      </div>

      <!-- Rezeptliste -->
      <div v-else class="recipe-category-sections">
        <section
          v-for="group in recipeCategoryGroups"
          :key="group.key"
          class="recipe-category-section"
        >
          <h2 class="recipe-category-heading">{{ group.title }}</h2>

          <div class="recipes-grid">
            <RecipeCard
              v-for="recipe in group.recipes"
              :key="recipe.id"
              :recipe="recipe"
              :photo-url="recipePhotoPreviews[recipe.id] ?? null"
              :categories="categoriesForRecipe(recipe)"
              :category-label="categoryLabelForCard(recipe)"
              :favorite-busy="favoriteBusyId === recipe.id"
              :family-match-label="
                selectedFamilyMemberIds.length > 0
                  ? familyPreferenceCountForRecipe(recipe.id) + '/' + selectedFamilyMemberIds.length
                  : null
              "
              :family-match-aria="
                selectedFamilyMemberIds.length > 0
                  ? familyPreferenceCountForRecipe(recipe.id) + ' von ' + selectedFamilyMemberIds.length + ' ausgewählten Personen mögen dieses Rezept'
                  : undefined
              "
              :ingredient-match-label="
                selectedIngredientFilters.length > 0
                  ? ingredientMatchCountForRecipe(recipe.id) + '/' + selectedIngredientFilters.length
                  : null
              "
              :ingredient-match-aria="
                selectedIngredientFilters.length > 0
                  ? ingredientMatchCountForRecipe(recipe.id) + ' von ' + selectedIngredientFilters.length + ' ausgewählten Zutaten passen'
                  : undefined
              "
              @open="emit('open-recipe', $event)"
              @toggle-favorite="emit('toggle-favorite', $event)"
            />
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import RecipeCard from './RecipeCard.vue';
import type { Recipe } from '../services/recipe-repository';
import type { FamilyMember } from '../services/family-repository';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import {
  buildCategoryLookupMap,
  getRecipeCategoryRecords,
} from '../services/recipe-categories';

export type RecipeSortMode = 'default' | 'category' | 'lastCooked' | 'name' | 'favorites';

const props = defineProps<{
  recipesCount: number;
  archivedCount: number;
  showArchivedRecipes: boolean;
  archiveNotice: string | null;
  hasLastArchiveAction: boolean;
  archiveRestoreConfirmId: string | null;
  archiveRestoreBusyId: string | null;
  searchQuery: string;
  selectedCategoryFilter: string;
  selectedMealTypeFilter: string;
  activeMealTypes: ReadonlyArray<MealTypeWithSlots>;
  selectedIngredientFilters: string[];
  selectedFamilyMemberIds: string[];
  showFavoritesOnly: boolean;
  showFilterPanel: boolean;
  sortMode: RecipeSortMode;
  activeFilterCount: number;
  hasActiveRecipeFilters: boolean;
  filteredRecipesCount: number;
  filteredArchivedRecipes: ReadonlyArray<Recipe>;
  recipeCategoryRecords?: ReadonlyArray<RecipeCategoryRecord>;
  recipeCategoryGroups: ReadonlyArray<{
    key: string;
    title: string;
    recipes: ReadonlyArray<Recipe>;
  }>;
  recipePhotoPreviews: Record<string, string>;
  favoriteBusyId: string | null;
  familyMembers: ReadonlyArray<FamilyMember>;
  selectedFamilyMembers: ReadonlyArray<FamilyMember>;
  familyLoading: boolean;
  familyFilterLoading: boolean;
  familyFilterError: string | null;
  ingredientFilterOptions: ReadonlyArray<string>;
  categoryLabelForCard: (recipeOrCategory: Recipe | string | null | undefined) => string | null;
  categoryFilterLabel: (key: string) => string;
  formatLastCookedDate: (value: string) => string;
  familyPreferenceCountForRecipe: (recipeId: string) => number;
  ingredientMatchCountForRecipe: (recipeId: string) => number;
}>();

const categoriesById = computed(() =>
  buildCategoryLookupMap(props.recipeCategoryRecords ?? []),
);

const activeFilterCategoryOptions = computed(() =>
  (props.recipeCategoryRecords ?? []).filter(cat => cat.archived_at === null),
);

const archivedFilterCategoryOptions = computed(() =>
  (props.recipeCategoryRecords ?? []).filter(cat => cat.archived_at !== null),
);

function categoriesForRecipe(recipe: Recipe): RecipeCategoryRecord[] {
  if (categoriesById.value.size === 0) return [];
  return getRecipeCategoryRecords(recipe, categoriesById.value);
}

const activeMealFilterLabel = computed(
  () => props.activeMealTypes.find(m => m.id === props.selectedMealTypeFilter)?.name ?? '',
);

const emit = defineEmits<{
  (e: 'update:searchQuery', value: string): void;
  (e: 'update:selectedCategoryFilter', value: string): void;
  (e: 'update:selectedMealTypeFilter', value: string): void;
  (e: 'update:selectedIngredientFilters', value: string[]): void;
  (e: 'update:selectedFamilyMemberIds', value: string[]): void;
  (e: 'update:showFavoritesOnly', value: boolean): void;
  (e: 'update:showFilterPanel', value: boolean): void;
  (e: 'update:sortMode', value: RecipeSortMode): void;
  (e: 'toggle-archived', show: boolean): void;
  (e: 'dismiss-archive-notice'): void;
  (e: 'undo-archive-action'): void;
  (e: 'request-restore-archived', recipeId: string): void;
  (e: 'cancel-restore-archived'): void;
  (e: 'restore-archived', recipe: Recipe): void;
  (e: 'family-filter-change'): void;
  (e: 'remove-family-member', memberId: string): void;
  (e: 'remove-ingredient', ingredient: string): void;
  (e: 'reset-filters'): void;
  (e: 'open-create'): void;
  (e: 'open-url-import'): void;
  (e: 'open-cookbook'): void;
  (e: 'open-category-manage'): void;
  (e: 'open-recipe', recipe: Recipe): void;
  (e: 'toggle-favorite', recipeId: string): void;
}>();

function onSearchInput(event: Event): void {
  emit('update:searchQuery', (event.target as HTMLInputElement).value);
}

function onCategoryChange(event: Event): void {
  emit('update:selectedCategoryFilter', (event.target as HTMLSelectElement).value);
}

function onMealTypeFilterChange(event: Event): void {
  emit('update:selectedMealTypeFilter', (event.target as HTMLSelectElement).value);
}

function onSortChange(event: Event): void {
  emit('update:sortMode', (event.target as HTMLSelectElement).value as RecipeSortMode);
}

function onFamilyCheckboxChange(memberId: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  const next = checked
    ? [...new Set([...props.selectedFamilyMemberIds, memberId])]
    : props.selectedFamilyMemberIds.filter(id => id !== memberId);
  emit('update:selectedFamilyMemberIds', next);
  emit('family-filter-change');
}

function onIngredientCheckboxChange(ingredient: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  const next = checked
    ? [...new Set([...props.selectedIngredientFilters, ingredient])]
    : props.selectedIngredientFilters.filter(item => item !== ingredient);
  emit('update:selectedIngredientFilters', next);
}
</script>

<style scoped>
.recipes-mode-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
  padding: 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.recipes-mode-tab {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.recipes-mode-tab:hover {
  color: var(--color-text-primary);
}

.recipes-mode-tab.is-active {
  background: var(--color-bg-surface);
  border-color: var(--color-border);
  color: var(--color-primary-text);
  box-shadow: var(--shadow-card);
}

.archive-notice-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-success-border);
  border-radius: var(--radius-md);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
}

.archive-notice-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.archive-undo-btn {
  min-height: 36px;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.85rem;
  font-weight: 600;
}

.archive-notice-close {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-full);
  color: var(--color-primary-text);
  font-size: 1.3rem;
}

.archive-empty-hint {
  margin-top: var(--space-2);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.controls.recipe-filter-controls {
  display: block;
  width: 100%;
  margin-bottom: var(--space-5);
}

.recipe-search-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  width: 100%;
}

.recipe-search-row .search-input {
  flex: 1 1 200px;
  min-width: 150px;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.quick-fav-chip-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: var(--touch-min);
  padding: 9px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
}

.quick-fav-chip-btn.is-active {
  background: var(--color-favorite-soft);
  border-color: var(--color-favorite-border);
  color: var(--color-warning-text);
}

.recipe-sort-select {
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.9rem;
  font-weight: 600;
}

.filter-toggle-btn,
.filter-close-btn,
.filter-favorites-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: var(--touch-min);
  padding: 9px 15px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.92rem;
  font-weight: 600;
}

.filter-toggle-btn:hover,
.filter-close-btn:hover,
.filter-favorites-btn:hover {
  background: var(--color-bg-secondary);
}

.filter-favorites-btn[aria-pressed='true'] {
  background: var(--color-favorite-soft);
  border-color: var(--color-favorite-border);
  color: var(--color-warning-text);
}

.create-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--touch-min);
  padding: 10px 16px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.94rem;
  font-weight: 600;
}

.create-btn:hover {
  background: var(--color-primary-hover);
  border-color: var(--color-primary-hover);
}

.active-filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin: var(--space-3) 0;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 5px 12px;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-full);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.filter-chip span {
  font-size: 1.05rem;
  font-weight: 700;
}

.filter-clear-all {
  min-height: 36px;
  padding: 5px 10px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  text-decoration: underline;
}

.filter-panel {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  margin-top: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-elevated);
}

.filter-panel-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.filter-panel-section > label,
.filter-category-head > label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.filter-category-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.filter-category-manage-link {
  padding: 0;
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 600;
  text-decoration: underline;
}

.filter-select {
  width: 100%;
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.95rem;
}

.filter-favorites-btn {
  width: 100%;
}

.filter-family-fieldset,
.filter-ingredient-fieldset {
  grid-column: 1 / -1;
  min-width: 0;
  margin: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.filter-family-fieldset legend,
.filter-ingredient-fieldset legend {
  padding: 0 6px;
  font-weight: 700;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.filter-help {
  margin: 4px 0 10px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.filter-family-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
}

.filter-family-option,
.filter-ingredient-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  color: var(--color-text-primary);
  font-size: 0.94rem;
  cursor: pointer;
}

.filter-family-option input,
.filter-ingredient-option input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.family-filter-error {
  margin: var(--space-2) 0 0;
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.filter-ingredient-options {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: 8px 14px;
  max-height: 220px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.filter-panel-footer {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border-subtle);
}

.recipe-category-sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.recipe-category-heading {
  margin: 0 0 var(--space-3);
  font-size: var(--text-lg);
  color: var(--color-text-primary);
}

.recipes-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
  align-items: stretch;
}

.empty-state {
  text-align: center;
  padding: var(--space-8) var(--space-4);
  color: var(--color-text-secondary);
}

.archive-restore-btn,
.archive-restore-confirm-btn {
  width: 100%;
  min-height: var(--touch-min);
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.9rem;
  font-weight: 600;
}

.archive-restore-btn:hover:not(:disabled),
.archive-restore-confirm-btn:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.archive-restore-confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.archive-restore-confirm span {
  flex-basis: 100%;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.archive-restore-confirm-btn {
  flex: 1 1 130px;
}

.archive-restore-cancel-btn {
  min-height: var(--touch-min);
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.88rem;
  font-weight: 600;
}

@media (max-width: 900px) {
  .recipes-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
}

@media (max-width: 580px) {
  .recipes-mode-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
  }

  .recipe-search-row {
    align-items: stretch;
  }

  .recipe-search-row .search-input {
    flex-basis: 100%;
    width: 100%;
  }

  .quick-fav-chip-btn,
  .recipe-sort-select,
  .filter-toggle-btn,
  .recipe-search-row .create-btn {
    flex: 1 1 auto;
  }

  .filter-panel {
    grid-template-columns: 1fr;
    padding: var(--space-3);
  }

  .filter-ingredient-fieldset,
  .filter-panel-footer {
    grid-column: 1;
  }

  .filter-ingredient-options {
    grid-template-columns: 1fr 1fr;
  }

  .recipes-grid {
    grid-template-columns: 1fr;
    gap: var(--space-3);
  }
}
</style>
