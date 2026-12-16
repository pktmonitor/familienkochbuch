<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  getCategoryColorCssVars,
  type RecipeCategoryRecord,
} from '../services/recipe-category-types';
import CategoryBadge from './CategoryBadge.vue';
import CategoryIcon from './CategoryIcon.vue';

const props = withDefaults(
  defineProps<{
    modelValue: string[];
    categories: readonly RecipeCategoryRecord[];
    disabled?: boolean;
    allowManage?: boolean;
    idPrefix?: string;
  }>(),
  {
    disabled: false,
    allowManage: true,
    idPrefix: 'cat-sel',
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
  (e: 'manage'): void;
}>();

const searchQuery = ref('');

const selectedSet = computed(() => new Set(props.modelValue));

const categoriesById = computed(() => {
  const map = new Map<string, RecipeCategoryRecord>();
  for (const cat of props.categories) {
    map.set(cat.id, cat);
  }
  return map;
});

const selectedCategories = computed(() =>
  props.modelValue
    .map(id => categoriesById.value.get(id))
    .filter((cat): cat is RecipeCategoryRecord => Boolean(cat)),
);

const visibleCategories = computed(() => {
  const q = searchQuery.value.trim().toLocaleLowerCase('de');
  return props.categories.filter(cat => {
    const isVisibleByStatus = cat.archived_at === null || selectedSet.value.has(cat.id);
    if (!isVisibleByStatus) return false;
    if (!q) return true;
    return cat.name.toLocaleLowerCase('de').includes(q);
  });
});

function toggleCategory(categoryId: string): void {
  if (props.disabled) return;
  const current = [...props.modelValue];
  const idx = current.indexOf(categoryId);
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    current.push(categoryId);
  }
  emit('update:modelValue', current);
}

function removeCategory(categoryId: string): void {
  if (props.disabled) return;
  emit(
    'update:modelValue',
    props.modelValue.filter(id => id !== categoryId),
  );
}
</script>

<template>
  <div class="category-selector">
    <div class="category-selector-top">
      <div class="category-selector-selected" aria-label="Ausgewählte Kategorien">
        <span
          v-if="selectedCategories.length === 0"
          class="category-selector-empty-hint"
        >
          Keine Kategorie ausgewählt (optional)
        </span>
        <div
          v-for="(cat, idx) in selectedCategories"
          :key="cat.id"
          class="category-selected-chip"
        >
          <CategoryBadge :category="cat" compact />
          <span v-if="idx === 0 && selectedCategories.length > 1" class="category-primary-hint">
            Hauptkategorie
          </span>
          <button
            type="button"
            class="category-selected-remove"
            :disabled="disabled"
            :aria-label="`${cat.name} entfernen`"
            @click="removeCategory(cat.id)"
          >
            &times;
          </button>
        </div>
      </div>

      <button
        v-if="allowManage"
        type="button"
        class="btn btn-secondary btn-sm category-manage-trigger"
        :disabled="disabled"
        @click="emit('manage')"
      >
        Kategorien verwalten
      </button>
    </div>

    <div class="category-selector-search-row">
      <input
        :id="`${idPrefix}-search`"
        v-model="searchQuery"
        type="search"
        class="category-selector-search"
        placeholder="Kategorie suchen …"
        :disabled="disabled"
      />
    </div>

    <div
      class="category-selector-list"
      role="group"
      aria-label="Verfügbare Kategorien"
    >
      <p v-if="visibleCategories.length === 0" class="category-selector-no-match">
        Keine passende Kategorie gefunden.
      </p>

      <label
        v-for="cat in visibleCategories"
        :key="cat.id"
        class="category-selector-option"
        :class="{ 'is-checked': selectedSet.has(cat.id) }"
        :style="getCategoryColorCssVars(cat.color)"
      >
        <input
          type="checkbox"
          :checked="selectedSet.has(cat.id)"
          :disabled="disabled"
          @change="toggleCategory(cat.id)"
        />
        <span class="category-option-dot" aria-hidden="true"></span>
        <CategoryIcon v-if="cat.icon" :icon="cat.icon" :size="15" />
        <span class="category-option-name">{{ cat.name }}</span>
        <span v-if="cat.archived_at" class="category-option-meta">Archiviert</span>
        <span v-else-if="cat.is_system" class="category-option-meta">Standard</span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.category-selector {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.category-selector-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-2);
}

.category-selector-selected {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex: 1 1 200px;
  min-width: 0;
}

.category-selector-empty-hint {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.category-selected-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.category-primary-hint {
  color: var(--color-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
}

.category-selected-remove {
  min-width: 28px;
  min-height: 28px;
  padding: 0 5px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: 0.95rem;
  line-height: 1;
  cursor: pointer;
}

.category-selected-remove:hover:not(:disabled) {
  border-color: var(--color-danger);
  color: var(--color-danger);
}

.category-manage-trigger {
  flex-shrink: 0;
}

.category-selector-search-row {
  display: flex;
}

.category-selector-search {
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
}

.category-selector-list {
  display: grid;
  gap: 4px;
  max-height: 210px;
  overflow-y: auto;
  padding-right: 2px;
}

.category-selector-no-match {
  margin: 0;
  padding: var(--space-2);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.category-selector-option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: 6px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  cursor: pointer;
  user-select: none;
}

.category-selector-option:hover {
  border-color: var(--color-border);
}

.category-selector-option.is-checked {
  border-color: var(--cat-badge-border, var(--color-primary-border));
  background: var(--cat-badge-bg, var(--color-bg-secondary));
}

.category-selector-option input[type='checkbox'] {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.category-option-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--cat-badge-dot, var(--color-text-muted));
  flex-shrink: 0;
}

.category-option-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-text-primary);
}

.category-option-meta {
  font-size: 0.72rem;
  color: var(--color-text-secondary);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
}
</style>
