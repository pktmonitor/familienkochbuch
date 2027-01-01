<template>
  <section class="cookbook-view" aria-label="Internes Kochbuch">
    <div class="cookbook-intro-card">
      <div class="cookbook-intro-copy">
        <h2>Internes Kochbuch (Offline-Sammlung)</h2>
        <p>
          {{ totalCount }} selbst verfasste, urheberrechtsfreie Familienrezepte aus 6 Küchen
          (Türkisch, Italienisch, Deutsch, Griechisch, Mexikanisch &amp; Spanisch) — komplett
          offline und mit alltagstauglicher Kochreihenfolge (Backofen erst nach der Vorbereitung vorheizen).
          Jedes Rezept lässt sich einzeln oder als Auswahl in deine Hauptsammlung übernehmen und dort
          jederzeit frei anpassen.
        </p>
      </div>
      <div class="cookbook-intro-stats tabular-nums">
        <span class="cookbook-stat-pill">{{ existingCount }} von {{ totalCount }} übernommen</span>
      </div>
    </div>

    <div class="cookbook-controls">
      <div class="cookbook-search-row">
        <input
          v-model="searchQuery"
          type="search"
          class="cookbook-search-input"
          placeholder="Nach Gericht, Zutat oder Tag suchen …"
          aria-label="Internes Kochbuch durchsuchen"
        />
        <button
          v-if="hasActiveFilters"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="resetFilters"
        >
          Zurücksetzen
        </button>
      </div>

      <div class="cookbook-chip-group" role="group" aria-label="Küche filtern">
        <button
          type="button"
          class="cookbook-chip"
          :class="{ 'is-active': selectedCuisine === '' }"
          @click="selectedCuisine = ''"
        >
          Alle ({{ totalCount }})
        </button>
        <button
          v-for="cuisine in cuisines"
          :key="cuisine"
          type="button"
          class="cookbook-chip"
          :class="{ 'is-active': selectedCuisine === cuisine }"
          @click="selectedCuisine = cuisine"
        >
          {{ cuisine }} ({{ countByCuisine(cuisine) }})
        </button>
      </div>

      <div class="cookbook-chip-group is-tags" role="group" aria-label="Eigenschaft filtern">
        <button
          type="button"
          class="cookbook-chip is-subtle"
          :class="{ 'is-active': selectedTag === '' }"
          @click="selectedTag = ''"
        >
          Alle Tags
        </button>
        <button
          v-for="tag in tags"
          :key="tag"
          type="button"
          class="cookbook-chip is-subtle"
          :class="{ 'is-active': selectedTag === tag }"
          @click="selectedTag = tag"
        >
          {{ tag }}
        </button>
      </div>
    </div>

    <div class="cookbook-toolbar">
      <p class="cookbook-result-count tabular-nums">
        {{ filteredRecipes.length }} Treffer
        <template v-if="missingFilteredIds.length > 0">
          · {{ missingFilteredIds.length }} noch nicht in deiner Sammlung
        </template>
      </p>

      <button
        v-if="missingFilteredIds.length > 0"
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="busy"
        data-testid="cookbook-batch-import-btn"
        @click="importBatch(missingFilteredIds)"
      >
        {{
          busy
            ? 'Übernehme …'
            : missingFilteredIds.length === 1
              ? '1 neues übernehmen'
              : `Alle ${missingFilteredIds.length} neuen übernehmen`
        }}
      </button>
    </div>

    <p v-if="feedbackMessage" class="cookbook-feedback" role="status">
      {{ feedbackMessage }}
    </p>
    <p v-if="errorMessage" class="cookbook-error" role="alert">
      {{ errorMessage }}
    </p>

    <div v-if="filteredRecipes.length === 0" class="cookbook-empty">
      <p>Keine Rezepte im internen Kochbuch passen zu deiner Suche.</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="resetFilters">
        Filter zurücksetzen
      </button>
    </div>

    <div v-else class="cookbook-grid">
      <article
        v-for="recipe in filteredRecipes"
        :key="recipe.id"
        class="cookbook-card"
        :class="{ 'is-added': existingIds.has(recipe.id) }"
      >
        <button
          type="button"
          class="cookbook-card-preview-trigger"
          @click="previewRecipe = recipe"
        >
          <div class="cookbook-card-media">
            <img
              :src="editorialImageForRecipe(recipe.category, recipe.name)"
              :alt="recipe.name"
              loading="lazy"
              decoding="async"
            />
          </div>
          <div class="cookbook-card-body">
            <div class="cookbook-card-eyebrow">
              <span>{{ recipe.cuisine }}</span>
              <span v-if="existingIds.has(recipe.id)" class="cookbook-added-badge">
                In Sammlung
              </span>
            </div>
            <h3 class="cookbook-card-title">{{ recipe.name }}</h3>
            <p class="cookbook-card-desc">{{ recipe.description }}</p>
            <div class="cookbook-card-meta tabular-nums">
              <span>{{ recipe.category }}</span>
              <span>· {{ recipe.preparation_minutes + recipe.cooking_minutes }} Min.</span>
              <span>· {{ recipe.default_servings }} Port.</span>
            </div>
          </div>
        </button>

        <div class="cookbook-card-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="previewRecipe = recipe"
          >
            Ansehen
          </button>

          <button
            v-if="existingIds.has(recipe.id)"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('open-existing-recipe', recipe.id)"
          >
            Öffnen &amp; ändern
          </button>
          <button
            v-else
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="importSingle(recipe, false)"
          >
            + Übernehmen
          </button>
        </div>
      </article>
    </div>

    <div class="cookbook-converter-card">
      <div>
        <h3>Eigene oder Open-Source-Sammlungen importieren</h3>
        <p>
          Du hast bereits Rezepte in <strong>Mealie</strong>, <strong>Tandoor</strong>,
          <strong>Paprika</strong>, <strong>Cooklang (.cook)</strong>,
          <strong>Nextcloud Cookbook</strong>, <strong>RecipeSage</strong> oder als
          <strong>schema.org JSON-LD</strong>? Über unseren integrierten Rezeptkonverter
          importierst du ganze Sammlungen lokal mit Vorschau und Duplikaterkennung.
        </p>
      </div>
      <button
        type="button"
        class="btn btn-secondary"
        @click="emit('open-converter')"
      >
        Zum Rezeptkonverter
      </button>
    </div>

    <!-- Vorschau-Modal mit Zutaten & logischen Zubereitungsschritten -->
    <div
      v-if="previewRecipe"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cookbook-preview-title"
      @click="previewRecipe = null"
    >
      <div class="modal-content cookbook-preview-dialog" @click.stop>
        <div class="cookbook-preview-header">
          <div>
            <span class="cookbook-preview-eyebrow">
              {{ previewRecipe.cuisine }} · {{ previewRecipe.category }}
            </span>
            <h2 id="cookbook-preview-title">{{ previewRecipe.name }}</h2>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="previewRecipe = null"
          >
            Schließen
          </button>
        </div>

        <p class="cookbook-preview-desc">{{ previewRecipe.description }}</p>

        <div class="cookbook-preview-meta tabular-nums">
          <span>🍽 {{ previewRecipe.default_servings }} Portionen</span>
          <span>⏱ {{ previewRecipe.preparation_minutes }} Min. Vorbereiten</span>
          <span>🔥 {{ previewRecipe.cooking_minutes }} Min. Garen</span>
        </div>

        <div class="cookbook-preview-tags">
          <span v-for="tag in previewRecipe.tags" :key="tag" class="cookbook-tag-pill">
            {{ tag }}
          </span>
        </div>

        <div class="cookbook-preview-section">
          <h3>Zutaten ({{ previewRecipe.ingredients.length }})</h3>
          <ul class="cookbook-ingredient-list">
            <li v-for="(ing, idx) in previewRecipe.ingredients" :key="idx">
              <strong v-if="ing.quantity !== null" class="tabular-nums">
                {{ formatQuantity(ing.quantity) }} {{ ing.unit }}
              </strong>
              <strong v-else>{{ ing.unit }}</strong>
              <span>{{ ing.name }}</span>
            </li>
          </ul>
        </div>

        <div class="cookbook-preview-section">
          <h3>Zubereitung (logische Reihenfolge)</h3>
          <ol class="cookbook-step-list">
            <li v-for="(step, idx) in previewRecipe.steps" :key="idx">
              {{ step }}
            </li>
          </ol>
        </div>

        <div class="cookbook-preview-actions">
          <template v-if="existingIds.has(previewRecipe.id)">
            <button
              type="button"
              class="btn btn-primary"
              @click="openExistingAndClose(previewRecipe.id)"
            >
              In Sammlung öffnen &amp; anpassen
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="importSingle(previewRecipe, false)"
            >
              Nur übernehmen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy"
              @click="importSingle(previewRecipe, true)"
            >
              Übernehmen &amp; anpassen
            </button>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  COOKBOOK_CUISINES,
  COOKBOOK_TAGS,
  filterCookbookRecipes,
  INTERNAL_COOKBOOK_RECIPES,
  type CookbookCuisine,
  type CookbookRecipeDefinition,
  type CookbookTag,
} from '../services/cookbook';
import { DemoOnboardingService } from '../services/demo-onboarding-service';
import { editorialImageForRecipe } from '../services/editorial-images';

const emit = defineEmits<{
  (e: 'imported', payload: { recipeIds: string[]; openEditId?: string }): void;
  (e: 'open-existing-recipe', recipeId: string): void;
  (e: 'open-converter'): void;
}>();

const onboardingService = new DemoOnboardingService();
const cuisines = COOKBOOK_CUISINES;
const tags = COOKBOOK_TAGS;
const allRecipes = INTERNAL_COOKBOOK_RECIPES;
const totalCount = allRecipes.length;

const searchQuery = ref('');
const selectedCuisine = ref<CookbookCuisine | ''>('');
const selectedTag = ref<CookbookTag | ''>('');
const existingIds = ref<Set<string>>(new Set());
const previewRecipe = ref<CookbookRecipeDefinition | null>(null);
const busy = ref(false);
const feedbackMessage = ref('');
const errorMessage = ref('');

const existingCount = computed(() =>
  allRecipes.reduce((acc, recipe) => acc + (existingIds.value.has(recipe.id) ? 1 : 0), 0),
);

const filteredRecipes = computed(() =>
  filterCookbookRecipes(allRecipes, {
    query: searchQuery.value,
    cuisine: selectedCuisine.value,
    tag: selectedTag.value,
  }),
);

const missingFilteredIds = computed(() =>
  filteredRecipes.value
    .filter(recipe => !existingIds.value.has(recipe.id))
    .map(recipe => recipe.id),
);

const hasActiveFilters = computed(
  () => Boolean(searchQuery.value.trim() || selectedCuisine.value || selectedTag.value),
);

function countByCuisine(cuisine: CookbookCuisine): number {
  return allRecipes.filter(recipe => recipe.cuisine === cuisine).length;
}

function resetFilters(): void {
  searchQuery.value = '';
  selectedCuisine.value = '';
  selectedTag.value = '';
}

function formatQuantity(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(value).replace('.', ',');
}

async function refreshExistingIds(): Promise<void> {
  existingIds.value = await onboardingService.getExistingCookbookRecipeIds();
}

onMounted(() => {
  void refreshExistingIds().catch(() => {
    errorMessage.value = 'Vorhandene Rezepte konnten nicht abgeglichen werden.';
  });
});

async function importSingle(
  recipe: CookbookRecipeDefinition,
  openForEdit: boolean,
): Promise<void> {
  busy.value = true;
  errorMessage.value = '';
  feedbackMessage.value = '';
  try {
    const status = await onboardingService.addCookbookRecipeToCollection(recipe.id, {
      markAsDemo: false,
    });
    await refreshExistingIds();
    if (status === 'already_exists') {
      feedbackMessage.value = `„${recipe.name}“ ist bereits in deiner Hauptsammlung.`;
    } else {
      feedbackMessage.value = `„${recipe.name}“ wurde als eigenes, frei anpassbares Rezept übernommen.`;
    }
    if (openForEdit) {
      previewRecipe.value = null;
      emit('imported', { recipeIds: [recipe.id], openEditId: recipe.id });
    } else {
      emit('imported', { recipeIds: [recipe.id] });
    }
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Das Rezept konnte nicht übernommen werden.';
  } finally {
    busy.value = false;
  }
}

async function importBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  busy.value = true;
  errorMessage.value = '';
  feedbackMessage.value = '';
  try {
    const result = await onboardingService.addCookbookRecipesToCollection(ids, {
      markAsDemo: false,
    });
    await refreshExistingIds();
    feedbackMessage.value =
      result.insertedCount === 1
        ? '1 Rezept wurde in deine Hauptsammlung übernommen und kann dort frei angepasst werden.'
        : `${result.insertedCount} Rezepte wurden in deine Hauptsammlung übernommen und können dort frei angepasst werden.`;
    emit('imported', { recipeIds: result.recipeIds });
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Die Auswahl konnte nicht übernommen werden.';
  } finally {
    busy.value = false;
  }
}

function openExistingAndClose(recipeId: string): void {
  previewRecipe.value = null;
  emit('open-existing-recipe', recipeId);
}
</script>

<style scoped>
.cookbook-view {
  max-width: 980px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.cookbook-intro-card {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
}

.cookbook-intro-copy {
  flex: 1;
  min-width: 240px;
}

.cookbook-intro-copy h2 {
  margin: 0 0 6px;
  font-size: var(--text-xl);
  color: var(--color-primary-text);
}

.cookbook-intro-copy p {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.cookbook-stat-pill {
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-surface);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
  white-space: nowrap;
}

.cookbook-controls {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.cookbook-search-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.cookbook-search-input {
  flex: 1;
  min-width: 200px;
  min-height: var(--touch-min);
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.cookbook-chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cookbook-chip {
  min-height: 36px;
  padding: 4px 12px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.cookbook-chip.is-active {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.cookbook-chip.is-subtle.is-active {
  border-color: var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
}

.cookbook-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.cookbook-result-count {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  font-weight: 600;
}

.cookbook-feedback {
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cookbook-error {
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cookbook-empty {
  padding: var(--space-6);
  text-align: center;
  border-radius: var(--radius-lg);
  border: 1px dashed var(--color-border);
  background: var(--color-bg-surface);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
}

.cookbook-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: var(--space-3);
}

.cookbook-card {
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.cookbook-card.is-added {
  border-color: var(--color-primary-border);
}

.cookbook-card-preview-trigger {
  display: flex;
  flex-direction: column;
  flex: 1;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.cookbook-card-media {
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--color-bg-secondary);
}

.cookbook-card-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.cookbook-card-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 6px;
  padding: var(--space-3);
}

.cookbook-card-eyebrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-accent-text);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.cookbook-added-badge {
  padding: 2px 8px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  text-transform: none;
  letter-spacing: 0;
}

.cookbook-card-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.05rem;
  line-height: 1.3;
  color: var(--color-text-primary);
}

.cookbook-card-desc {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.45;
  color: var(--color-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.cookbook-card-meta {
  margin-top: auto;
  padding-top: 4px;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.cookbook-card-actions {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3) var(--space-3);
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
}

.cookbook-converter-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.cookbook-converter-card h3 {
  margin: 0 0 4px;
  font-size: var(--text-md);
}

.cookbook-converter-card p {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  max-width: 620px;
  line-height: 1.5;
}

.cookbook-preview-dialog {
  max-width: 640px;
  width: min(100%, 640px);
  max-height: 90dvh;
  overflow-y: auto;
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.cookbook-preview-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.cookbook-preview-eyebrow {
  display: block;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-accent-text);
  text-transform: uppercase;
  margin-bottom: 2px;
}

.cookbook-preview-header h2 {
  margin: 0;
  font-size: var(--text-xl);
  color: var(--color-text-primary);
}

.cookbook-preview-desc {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.cookbook-preview-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  font-weight: 600;
}

.cookbook-preview-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cookbook-tag-pill {
  padding: 2px 9px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cookbook-preview-section h3 {
  margin: 0 0 8px;
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.cookbook-ingredient-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 6px 12px;
  font-size: var(--text-sm);
}

.cookbook-ingredient-list li {
  display: flex;
  gap: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.cookbook-ingredient-list strong {
  color: var(--color-primary-text);
  white-space: nowrap;
}

.cookbook-step-list {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text-primary);
}

.cookbook-preview-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}
</style>
