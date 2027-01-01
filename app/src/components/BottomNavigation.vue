<template>
  <nav
    v-if="visible"
    class="bottom-navigation"
    aria-label="Hauptnavigation"
  >
    <div class="bottom-navigation-track">
      <button
        v-for="item in navItems"
        :key="item.view"
        type="button"
        class="bottom-nav-item"
        :class="{ 'is-active': isTabActive(item.view) }"
        :aria-current="isTabActive(item.view) ? 'page' : undefined"
        @click="emit('navigate', item.view)"
      >
        <span class="bottom-nav-indicator" aria-hidden="true"></span>
        <span class="bottom-nav-icon" aria-hidden="true">
          <!-- Heute -->
          <svg v-if="item.view === 'today'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2" />
            <path d="M12 20v2" />
            <path d="M4.93 4.93l1.41 1.41" />
            <path d="M17.66 17.66l1.41 1.41" />
            <path d="M2 12h2" />
            <path d="M20 12h2" />
            <path d="M6.34 17.66l-1.41 1.41" />
            <path d="M19.07 4.93l-1.41 1.41" />
          </svg>

          <!-- Rezepte -->
          <svg v-else-if="item.view === 'recipes'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            <path d="M9 7h7" />
            <path d="M9 11h5" />
          </svg>

          <!-- Wochenplan -->
          <svg v-else-if="item.view === 'weekly'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4" />
            <path d="M8 2v4" />
            <path d="M3 10h18" />
            <path d="M8 14h.01" />
            <path d="M12 14h.01" />
            <path d="M16 14h.01" />
            <path d="M8 18h.01" />
            <path d="M12 18h.01" />
          </svg>

          <!-- Vorrat -->
          <svg v-else-if="item.view === 'pantry'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 7h16" />
            <path d="M5 7v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7" />
            <path d="M3 7l2-4h14l2 4" />
            <path d="M10 12h4" />
          </svg>

          <!-- Einkaufsliste -->
          <svg v-else-if="item.view === 'shopping'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="9" cy="20" r="1.5" />
            <circle cx="18" cy="20" r="1.5" />
            <path d="M2.5 3.5h3l2.2 11.2a1.5 1.5 0 0 0 1.5 1.2h9.2a1.5 1.5 0 0 0 1.45-1.15L21.5 7H6.2" />
          </svg>

          <!-- Mehr -->
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
          </svg>
        </span>

        <span class="bottom-nav-label">
          {{ item.label }}<span v-if="item.view === 'shopping' && openShoppingCount > 0" class="bottom-nav-count tabular-nums"> ({{ openShoppingCount }})</span>
        </span>
      </button>
    </div>
  </nav>
</template>

<script setup lang="ts">
export type NavTabView = 'today' | 'recipes' | 'weekly' | 'pantry' | 'shopping' | 'more';
export type AnyAppView =
  | 'home'
  | NavTabView
  | 'timers'
  | 'family'
  | 'history'
  | 'backup'
  | 'devices'
  | 'settings'
  | 'voice'
  | 'cookbook';

const props = withDefaults(
  defineProps<{
    currentView: AnyAppView;
    visible: boolean;
    openShoppingCount?: number;
  }>(),
  {
    openShoppingCount: 0,
  },
);

const emit = defineEmits<{
  (e: 'navigate', view: NavTabView): void;
}>();

const navItems: Array<{ view: NavTabView; label: string }> = [
  { view: 'today', label: 'Heute' },
  { view: 'recipes', label: 'Rezepte' },
  { view: 'weekly', label: 'Wochenplan' },
  { view: 'pantry', label: 'Vorrat' },
  { view: 'shopping', label: 'Einkaufsliste' },
  { view: 'more', label: 'Mehr' },
];

const MORE_SUBVIEWS = new Set<AnyAppView>([
  'more',
  'family',
  'history',
  'backup',
  'devices',
  'settings',
  'voice',
  'cookbook',
]);

function isTabActive(tabView: NavTabView): boolean {
  if (tabView === 'more') {
    return MORE_SUBVIEWS.has(props.currentView);
  }
  return props.currentView === tabView;
}
</script>

<style scoped>
.bottom-navigation {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-bottom-nav);
  padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  background: var(--color-nav-backdrop);
  border-top: 1px solid var(--color-border);
  box-shadow: var(--shadow-nav);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.bottom-navigation-track {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  align-items: stretch;
  max-width: 820px;
  min-height: var(--bottom-nav-height);
  margin: 0 auto;
  padding: 2px 3px;
}

.bottom-nav-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 54px;
  padding: 6px 1px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  text-align: center;
  -webkit-tap-highlight-color: transparent;
}

.bottom-nav-item:hover {
  color: var(--color-text-primary);
}

.bottom-nav-item:active {
  transform: scale(0.96);
}

.bottom-nav-indicator {
  position: absolute;
  top: 0;
  left: 22%;
  right: 22%;
  height: 2.5px;
  border-radius: 0 0 3px 3px;
  background: transparent;
  transition: background-color var(--transition-fast);
}

.bottom-nav-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 28px;
  border-radius: var(--radius-full);
  transition: background-color var(--transition-fast), color var(--transition-fast);
}

.bottom-nav-icon svg {
  width: 21px;
  height: 21px;
}

.bottom-nav-label {
  max-width: 100%;
  font-size: 0.63rem;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.015em;
  overflow-wrap: normal;
  word-break: keep-all;
}

.bottom-nav-count {
  font-weight: 700;
  color: var(--color-primary-text);
}

.bottom-nav-item.is-active {
  color: var(--color-primary-text);
}

.bottom-nav-item.is-active .bottom-nav-indicator {
  background: var(--color-primary);
}

.bottom-nav-item.is-active .bottom-nav-icon {
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.bottom-nav-item.is-active .bottom-nav-label {
  font-weight: 700;
}

@media (min-width: 440px) {
  .bottom-nav-label {
    font-size: 0.7rem;
    letter-spacing: 0;
  }
}

@media (min-width: 768px) {
  .bottom-navigation {
    left: 50%;
    right: auto;
    bottom: max(14px, env(safe-area-inset-bottom, 0px));
    width: min(calc(100% - 32px), 760px);
    padding: 5px;
    transform: translateX(-50%);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-elevated);
  }

  .bottom-navigation-track {
    min-height: 58px;
    padding: 0;
    gap: 4px;
  }

  .bottom-nav-indicator {
    display: none;
  }

  .bottom-nav-item {
    border-radius: var(--radius-md);
    padding: 6px 4px;
  }

  .bottom-nav-item.is-active {
    background: var(--color-primary-soft);
  }

  .bottom-nav-label {
    font-size: 0.78rem;
  }
}
</style>
