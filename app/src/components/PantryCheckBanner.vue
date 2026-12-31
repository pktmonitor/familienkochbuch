<template>
  <section
    v-if="showBanner && result"
    class="pantry-banner"
    :class="toneClass"
    :role="result.overallStatus === 'missing' ? 'alert' : 'status'"
    :aria-label="result.scope === 'today' ? 'Vorratsstatus für heute' : 'Vorratsstatus für diese Woche'"
  >
    <div class="pantry-banner-main">
      <div class="pantry-banner-copy">
        <span class="pantry-banner-dot" aria-hidden="true"></span>
        <div class="pantry-banner-text">
          <strong class="pantry-banner-headline">{{ result.headline }}</strong>
          <p v-if="result.summaryText" class="pantry-banner-subtext">
            {{ result.summaryText }}
          </p>
        </div>
      </div>

      <ul
        v-if="result.overallStatus === 'missing' && result.previewMissingItems.length > 0"
        class="pantry-banner-list"
      >
        <li
          v-for="item in result.previewMissingItems"
          :key="item.key"
        >
          <span class="pantry-banner-qty tabular-nums">{{ item.shortfallDisplay }}</span>
          <span>{{ item.name }}</span>
          <span v-if="item.onShoppingList" class="pantry-banner-on-list">· auf Liste</span>
        </li>
        <li v-if="result.remainingMissingPreviewCount > 0" class="pantry-banner-more">
          + {{ result.remainingMissingPreviewCount }} weitere fehlende
          {{ result.remainingMissingPreviewCount === 1 ? 'Zutat' : 'Zutaten' }}
        </li>
      </ul>

      <ul
        v-else-if="result.overallStatus === 'needs-check' && result.previewNeedsCheckItems.length > 0"
        class="pantry-banner-list"
      >
        <li
          v-for="item in result.previewNeedsCheckItems"
          :key="item.key"
        >
          <span>{{ item.name }}</span>
        </li>
        <li
          v-if="result.needsCheckCount > result.previewNeedsCheckItems.length"
          class="pantry-banner-more"
        >
          + {{ result.needsCheckCount - result.previewNeedsCheckItems.length }} weitere
        </li>
      </ul>
    </div>

    <div class="pantry-banner-actions">
      <button
        type="button"
        class="pantry-banner-btn is-secondary"
        @click="emit('open-details')"
      >
        Details ansehen
      </button>
      <button
        v-if="result.overallStatus !== 'all-available'"
        type="button"
        class="pantry-banner-btn is-primary"
        @click="emit('open-shopping')"
      >
        Einkaufsliste
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PantryCheckResult } from '../services/pantry-check-service';

const props = defineProps<{
  result: PantryCheckResult | null;
}>();

const emit = defineEmits<{
  (e: 'open-details'): void;
  (e: 'open-shopping'): void;
}>();

const showBanner = computed(
  () => Boolean(props.result && props.result.overallStatus !== 'no-meals'),
);

const toneClass = computed(() => {
  switch (props.result?.overallStatus) {
    case 'missing':
      return 'is-missing';
    case 'needs-check':
      return 'is-warning';
    case 'all-available':
      return 'is-ok';
    default:
      return '';
  }
});
</script>

<style scoped>
.pantry-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.pantry-banner.is-missing {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger);
}

.pantry-banner.is-warning {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.pantry-banner.is-ok {
  background: var(--color-success-soft);
  border-color: var(--color-success-border);
  color: var(--color-success);
}

.pantry-banner-main {
  flex: 1 1 260px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pantry-banner-copy {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.pantry-banner-dot {
  flex: 0 0 10px;
  width: 10px;
  height: 10px;
  margin-top: 6px;
  border-radius: 50%;
  background: currentColor;
}

.pantry-banner-text {
  min-width: 0;
}

.pantry-banner-headline {
  display: block;
  font-size: var(--text-base);
  line-height: var(--leading-snug);
}

.pantry-banner-subtext {
  margin: 2px 0 0;
  font-size: var(--text-xs);
  opacity: 0.9;
}

.pantry-banner-list {
  list-style: none;
  margin: 0;
  padding: 0 0 0 20px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.pantry-banner-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
}

.pantry-banner-list li::before {
  content: '–';
  opacity: 0.6;
}

.pantry-banner-qty {
  font-weight: 600;
}

.pantry-banner-on-list {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.pantry-banner-more {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.pantry-banner-more::before {
  content: '' !important;
}

.pantry-banner-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.pantry-banner-btn {
  min-height: 40px;
  padding: 8px 14px;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid transparent;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.pantry-banner-btn.is-secondary {
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  border-color: var(--color-border-strong);
}

.pantry-banner-btn.is-secondary:hover {
  background: var(--color-bg-secondary);
}

.pantry-banner.is-missing .pantry-banner-btn.is-primary {
  background: var(--color-danger);
  color: #fff;
}

.pantry-banner.is-missing .pantry-banner-btn.is-primary:hover {
  background: var(--color-danger-hover);
}

.pantry-banner.is-warning .pantry-banner-btn.is-primary {
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}

.pantry-banner.is-warning .pantry-banner-btn.is-primary:hover {
  background: var(--color-accent-hover);
}

@media (max-width: 600px) {
  .pantry-banner-actions {
    width: 100%;
  }

  .pantry-banner-btn {
    flex: 1 1 auto;
  }
}
</style>
