<script setup lang="ts">
import { computed } from 'vue';
import {
  getCategoryColorCssVars,
  type RecipeCategoryRecord,
} from '../services/recipe-category-types';
import CategoryIcon from './CategoryIcon.vue';

const props = withDefaults(
  defineProps<{
    category: RecipeCategoryRecord;
    compact?: boolean;
    showArchivedNote?: boolean;
  }>(),
  {
    compact: false,
    showArchivedNote: true,
  },
);

const badgeStyle = computed(() => getCategoryColorCssVars(props.category.color));
</script>

<template>
  <span
    class="category-badge"
    :class="{
      'is-compact': compact,
      'is-archived': Boolean(category.archived_at),
    }"
    :style="badgeStyle"
  >
    <span class="category-badge-dot" aria-hidden="true"></span>
    <CategoryIcon
      v-if="category.icon"
      :icon="category.icon"
      :size="compact ? 12 : 14"
    />
    <span class="category-badge-name">{{ category.name }}</span>
    <span
      v-if="showArchivedNote && category.archived_at"
      class="category-badge-archived"
    >
      (archiviert)
    </span>
  </span>
</template>

<style scoped>
.category-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--cat-badge-border, var(--color-border));
  background: var(--cat-badge-bg, var(--color-bg-secondary));
  color: var(--cat-badge-text, var(--color-text-secondary));
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.25;
}

.category-badge.is-compact {
  padding: 2px 7px;
  font-size: 0.72rem;
  gap: 4px;
}

.category-badge.is-archived {
  border-style: dashed;
  opacity: 0.85;
}

.category-badge-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cat-badge-dot, currentColor);
  flex-shrink: 0;
}

.category-badge.is-compact .category-badge-dot {
  width: 6px;
  height: 6px;
}

.category-badge-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.category-badge-archived {
  font-weight: 500;
  opacity: 0.85;
  white-space: nowrap;
}
</style>
