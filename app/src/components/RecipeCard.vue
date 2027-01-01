<template>
  <article class="recipe-card" :class="{ 'is-archive': isArchive }">
    <div class="recipe-card-body">
      <button
        type="button"
        class="recipe-card-trigger"
        :class="{ 'has-fav-toggle': showFavoriteToggle }"
        @click="emit('open', recipe)"
      >
        <div class="recipe-card-photo">
          <img
            :src="resolvedPhotoUrl"
            :alt="photoUrl ? 'Foto von ' + recipe.name : recipe.name"
            loading="lazy"
            decoding="async"
          />
        </div>

        <div class="recipe-card-content">
          <div class="recipe-card-header">
            <h3 class="recipe-card-title">{{ recipe.name }}</h3>
            <span
              v-if="!showFavoriteToggle && recipe.is_favorite"
              class="recipe-card-static-fav"
              aria-label="Favorit"
            >
              ★
            </span>
          </div>

          <div
            v-if="familyMatchLabel || ingredientMatchLabel"
            class="recipe-card-matches"
          >
            <span
              v-if="familyMatchLabel"
              class="recipe-match-tag is-family tabular-nums"
              :aria-label="familyMatchAria"
            >
              ♥ {{ familyMatchLabel }}
            </span>

            <span
              v-if="ingredientMatchLabel"
              class="recipe-match-tag is-ingredient tabular-nums"
              :aria-label="ingredientMatchAria"
            >
              ✓ {{ ingredientMatchLabel }}
            </span>
          </div>

          <div class="recipe-card-meta">
            <div
              v-if="categories && categories.length > 0"
              class="recipe-card-badges"
            >
              <CategoryBadge
                v-for="cat in categories"
                :key="cat.id"
                :category="cat"
                compact
                :show-archived-note="false"
              />
            </div>
            <span v-else-if="categoryLabel" class="recipe-card-category">
              {{ categoryLabel }}
            </span>

            <span v-if="recipe.is_demo" class="recipe-card-demo-badge">
              Beispiel
            </span>

            <span v-if="totalMinutes > 0" class="recipe-card-time tabular-nums">
              {{ totalMinutes }} Min.
            </span>

            <span v-if="archivedDateLabel" class="recipe-card-archived-date">
              Archiviert: {{ archivedDateLabel }}
            </span>
          </div>
        </div>
      </button>

      <button
        v-if="showFavoriteToggle"
        type="button"
        class="recipe-card-fav-btn"
        :class="{ 'is-favorite': recipe.is_favorite }"
        :disabled="favoriteBusy"
        :aria-pressed="recipe.is_favorite"
        :aria-label="
          recipe.is_favorite
            ? recipe.name + ' aus Favoriten entfernen'
            : recipe.name + ' als Favorit markieren'
        "
        @click.stop="emit('toggleFavorite', recipe.id)"
      >
        <svg viewBox="0 0 24 24" :fill="recipe.is_favorite ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      </button>
    </div>

    <div v-if="$slots.actions" class="recipe-card-actions">
      <slot name="actions" />
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import CategoryBadge from './CategoryBadge.vue';
import { editorialImageForRecipe } from '../services/editorial-images';
import type { Recipe } from '../services/recipe-repository';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';

const props = withDefaults(defineProps<{
  recipe: Recipe;
  photoUrl?: string | null;
  categories?: ReadonlyArray<RecipeCategoryRecord>;
  categoryLabel?: string | null;
  favoriteBusy?: boolean;
  showFavoriteToggle?: boolean;
  familyMatchLabel?: string | null;
  familyMatchAria?: string;
  ingredientMatchLabel?: string | null;
  ingredientMatchAria?: string;
  archivedDateLabel?: string | null;
  isArchive?: boolean;
}>(), {
  photoUrl: null,
  categories: () => [],
  categoryLabel: null,
  favoriteBusy: false,
  showFavoriteToggle: true,
  familyMatchLabel: null,
  familyMatchAria: undefined,
  ingredientMatchLabel: null,
  ingredientMatchAria: undefined,
  archivedDateLabel: null,
  isArchive: false,
});

const emit = defineEmits<{
  (e: 'open', recipe: Recipe): void;
  (e: 'toggleFavorite', recipeId: string): void;
}>();

const totalMinutes = computed(
  () => (props.recipe.preparation_minutes || 0) + (props.recipe.cooking_minutes || 0),
);

const resolvedPhotoUrl = computed(() => {
  if (props.photoUrl) return props.photoUrl;
  const catHint = props.categories.map(c => c.name).join(' ') || props.categoryLabel || '';
  return editorialImageForRecipe(catHint, props.recipe.name);
});
</script>

<style scoped>
.recipe-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  overflow: hidden;
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.recipe-card:hover {
  border-color: var(--color-primary-border);
  box-shadow: var(--shadow-elevated);
}

.recipe-card-body {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
}

.recipe-card-trigger {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.recipe-card-trigger:active {
  transform: scale(0.99);
}

.recipe-card-photo {
  width: 100%;
  aspect-ratio: var(--aspect-recipe-card);
  flex: 0 0 auto;
  overflow: hidden;
  background: var(--color-bg-secondary);
}

.recipe-card-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.recipe-card-photo-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-muted);
}

.recipe-card-photo-placeholder svg {
  width: 34px;
  height: 34px;
  opacity: 0.72;
}

.recipe-card-content {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 6px;
  min-width: 0;
  padding: var(--space-3) var(--space-3) var(--space-4);
}

.recipe-card-trigger.has-fav-toggle .recipe-card-header {
  padding-right: 36px;
}

.recipe-card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.recipe-card-title {
  margin: 0;
  min-width: 0;
  font-family: var(--font-display);
  font-size: 1.08rem;
  font-weight: 600;
  line-height: 1.28;
  letter-spacing: -0.01em;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
  word-break: break-word;
}

.recipe-card-static-fav {
  flex: 0 0 auto;
  color: var(--color-favorite);
  font-size: 1rem;
  line-height: 1.2;
}

.recipe-card-matches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.recipe-match-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--text-xs);
  font-weight: 700;
}

.recipe-match-tag.is-family {
  color: var(--color-accent-text);
}

.recipe-match-tag.is-ingredient {
  color: var(--color-primary-text);
}

.recipe-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-top: auto;
  padding-top: 2px;
  color: var(--color-text-secondary);
  font-size: 0.82rem;
  line-height: 1.35;
}

.recipe-card-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 100%;
}

.recipe-card-category {
  color: var(--color-primary-text);
  font-weight: 600;
}

.recipe-card-demo-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
  font-size: 0.72rem;
  font-weight: 700;
  line-height: 1.4;
  white-space: nowrap;
}

.recipe-card-time {
  white-space: nowrap;
}

.recipe-card-archived-date {
  color: var(--color-text-muted);
  font-size: 0.78rem;
}

/* Favoriten-Schaltfläche direkt an der Karte (oben rechts im Content oder rechts in der mobilen Zeile) */
.recipe-card-fav-btn {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  min-width: 40px;
  min-height: 40px;
  padding: 0;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: rgba(252, 251, 248, 0.92);
  color: var(--color-text-secondary);
  box-shadow: 0 2px 8px rgba(18, 22, 19, 0.14);
  backdrop-filter: blur(8px);
}

:root[data-theme="dark"] .recipe-card-fav-btn {
  background: rgba(26, 30, 27, 0.88);
}

.recipe-card-fav-btn svg {
  width: 19px;
  height: 19px;
}

.recipe-card-fav-btn:hover:not(:disabled) {
  background: var(--color-bg-surface);
  border-color: var(--color-favorite-border);
  color: var(--color-favorite);
}

.recipe-card-fav-btn.is-favorite {
  background: var(--color-favorite-soft);
  border-color: var(--color-favorite-border);
  color: var(--color-favorite);
}

.recipe-card-fav-btn:disabled {
  opacity: 0.5;
  cursor: wait;
}

.recipe-card-actions {
  padding: var(--space-2) var(--space-3) var(--space-3);
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
}

/* Smartphone: kompakte horizontale Karten für schnelle Scanbarkeit und volle Titel-Lesbarkeit */
@media (max-width: 580px) {
  .recipe-card {
    border-radius: var(--radius-md);
  }

  .recipe-card-trigger {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-3);
    padding: 10px 12px;
  }

  .recipe-card-trigger.has-fav-toggle {
    padding-right: 52px;
  }

  .recipe-card-trigger.has-fav-toggle .recipe-card-header {
    padding-right: 0;
  }

  .recipe-card-photo {
    width: 92px;
    height: 92px;
    aspect-ratio: var(--aspect-recipe-thumb);
    border-radius: var(--radius-sm);
  }

  .recipe-card-content {
    padding: 0;
    gap: 5px;
  }

  .recipe-card-title {
    font-size: 1rem;
  }

  .recipe-card-fav-btn {
    top: 8px;
    right: 8px;
    width: var(--touch-min);
    height: var(--touch-min);
    min-width: var(--touch-min);
    min-height: var(--touch-min);
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  .recipe-card-fav-btn:hover:not(:disabled) {
    background: var(--color-bg-secondary);
  }

  .recipe-card-fav-btn.is-favorite {
    background: var(--color-favorite-soft);
    border-color: var(--color-favorite-border);
  }
}
</style>
