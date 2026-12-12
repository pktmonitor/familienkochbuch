<template>
  <header class="app-header" :class="{ 'is-home': currentView === 'home' }">
    <div v-if="currentView === 'home'" class="app-home-header-inner">
      <div class="app-brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <path d="M9 7h7" />
          <path d="M9 11h5" />
        </svg>
      </div>
      <div class="app-home-brand-copy">
        <h1>Familienkochbuch</h1>
        <p>Rezepte, Wochenplan &amp; Familienvorlieben</p>
      </div>
      <button
        type="button"
        class="app-timer-shortcut btn btn-secondary btn-sm tabular-nums"
        :class="{ 'is-finished': finishedTimerCount > 0, 'is-active': activeTimerCount > 0 && finishedTimerCount === 0 }"
        aria-label="Essens-Timer öffnen"
        @click="emit('open-timers')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 1.5" />
          <path d="M9 3h6" />
        </svg>
        <span>{{ timerButtonLabel }}</span>
      </button>
    </div>

    <div v-else class="app-subpage-header">
      <button
        type="button"
        class="app-home-button btn-secondary btn-icon"
        aria-label="Zurück"
        @click="emit('back')"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </button>

      <h1>{{ pageTitle }}</h1>

      <div class="app-subpage-actions">
        <button
          v-if="currentView !== 'timers'"
          type="button"
          class="app-timer-shortcut btn btn-secondary btn-sm tabular-nums"
          :class="{ 'is-finished': finishedTimerCount > 0, 'is-active': activeTimerCount > 0 && finishedTimerCount === 0 }"
          aria-label="Essens-Timer öffnen"
          @click="emit('open-timers')"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="13" r="8" />
            <path d="M12 9v4l2.5 1.5" />
            <path d="M9 3h6" />
          </svg>
          <span v-if="finishedTimerCount > 0">Fertig!</span>
          <span v-else-if="activeTimerCount > 0">{{ activeTimerCount }}</span>
        </button>

        <button
          type="button"
          class="app-header-home-shortcut btn-ghost btn-icon"
          aria-label="Zur Startseite"
          title="Startseite"
          @click="emit('home')"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V20h5v-5h4v5h5V9.5" />
          </svg>
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';

export type AppView =
  | 'home'
  | 'today'
  | 'recipes'
  | 'weekly'
  | 'pantry'
  | 'shopping'
  | 'timers'
  | 'more'
  | 'family'
  | 'history'
  | 'backup'
  | 'devices'
  | 'settings';

const props = withDefaults(
  defineProps<{
    currentView: AppView;
    activeTimerCount?: number;
    finishedTimerCount?: number;
    openShoppingCount?: number;
  }>(),
  {
    activeTimerCount: 0,
    finishedTimerCount: 0,
    openShoppingCount: 0,
  },
);

const emit = defineEmits<{
  (e: 'back'): void;
  (e: 'home'): void;
  (e: 'open-timers'): void;
}>();

const timerButtonLabel = computed(() => {
  if (props.finishedTimerCount > 0) {
    return props.finishedTimerCount === 1 ? 'Fertig!' : `${props.finishedTimerCount} Fertig!`;
  }
  if (props.activeTimerCount > 0) {
    return `${props.activeTimerCount} Timer`;
  }
  return 'Timer';
});

const pageTitle = computed(() => {
  switch (props.currentView) {
    case 'today':
      return 'Heute';
    case 'recipes':
      return 'Rezepte';
    case 'weekly':
      return 'Wochenplanung';
    case 'pantry':
      return 'Vorrat & Lagerorte';
    case 'shopping':
      return props.openShoppingCount > 0
        ? `Einkaufsliste (${props.openShoppingCount})`
        : 'Einkaufsliste';
    case 'timers':
      return 'Essens-Timer';
    case 'more':
      return 'Mehr';
    case 'family':
      return 'Familie';
    case 'history':
      return 'Kochhistorie';
    case 'backup':
      return 'Backup & Export';
    case 'devices':
      return 'Familiengeräte & Sync';
    case 'settings':
      return 'Darstellung';
    default:
      return 'Familienkochbuch';
  }
});
</script>

<style scoped>
.app-header {
  position: sticky;
  top: 0;
  z-index: var(--z-header);
  padding:
    calc(env(safe-area-inset-top, 0px) + var(--space-3))
    var(--space-4)
    var(--space-3);
  background: var(--color-header-backdrop);
  border-bottom: 1px solid var(--color-border-subtle);
  backdrop-filter: blur(8px);
}

.app-header.is-home {
  position: static;
  padding-top: calc(env(safe-area-inset-top, 0px) + var(--space-5));
  padding-bottom: var(--space-4);
  background: transparent;
  border-bottom-color: transparent;
  backdrop-filter: none;
}

.app-home-header-inner {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  max-width: var(--container-max);
  margin: 0 auto;
}

.app-home-brand-copy {
  flex: 1;
  min-width: 0;
}

.app-brand-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border-radius: var(--radius-md);
  background: var(--color-primary-soft);
  border: 1px solid var(--color-primary-border);
  color: var(--color-primary);
}

.app-brand-mark svg {
  width: 24px;
  height: 24px;
}

.app-home-header-inner h1 {
  color: var(--color-text-primary);
  font-size: var(--text-2xl);
  letter-spacing: -0.015em;
}

.app-home-header-inner p {
  margin-top: 2px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.app-subpage-header {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2);
  max-width: var(--container-max);
  margin: 0 auto;
  min-height: 44px;
}

.app-subpage-header h1 {
  margin: 0;
  text-align: center;
  font-size: var(--text-lg);
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.app-subpage-actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.app-timer-shortcut {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 10px;
}

.app-timer-shortcut svg {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
}

.app-timer-shortcut.is-active {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.app-timer-shortcut.is-finished {
  border-color: var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
  font-weight: 700;
}

.app-home-button svg,
.app-header-home-shortcut svg {
  width: 21px;
  height: 21px;
}
</style>
