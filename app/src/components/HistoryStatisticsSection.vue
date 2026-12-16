<template>
  <section class="stats-view" aria-label="Kochstatistiken">
    <div class="stats-kpi-grid">
      <article class="stats-kpi-card">
        <strong class="tabular-nums">{{ stats.totalActualCooks }}</strong>
        <span>Tatsächlich gekocht</span>
      </article>
      <article class="stats-kpi-card">
        <strong class="tabular-nums">{{ stats.distinctCookedRecipesCount }}</strong>
        <span>Verschiedene Rezepte</span>
      </article>
      <article class="stats-kpi-card">
        <strong class="tabular-nums">{{ stats.monthlyOverview.totalCooks }}</strong>
        <span>{{ stats.monthlyOverview.monthLabel }}</span>
      </article>
    </div>

    <p
      v-if="stats.autoArchivedExcludedCount > 0"
      class="stats-exclusion-note"
    >
      Hinweis: {{ stats.autoArchivedExcludedCount }} automatisch abgeschlossene, nicht ausdrücklich als gekocht bestätigte Einträge werden hier nicht als Kochvorgänge gezählt.
    </p>

    <div v-if="stats.totalActualCooks === 0" class="stats-card stats-empty-card">
      <h3>Noch keine Kochstatistiken</h3>
      <p>
        Markiere geplante Gerichte ausdrücklich als gekocht oder trage sie in der Kochhistorie ein, um Auswertungen zu sehen.
      </p>
    </div>

    <template v-else>
      <!-- Top 10 Rezepte -->
      <section class="stats-card">
        <div class="stats-card-header">
          <h3>Häufigste zehn Rezepte</h3>
          <span class="stats-card-sub">Nach tatsächlichen Kochvorgängen</span>
        </div>

        <ol class="stats-ranking-list">
          <li
            v-for="(item, index) in stats.topRecipes"
            :key="item.recipeId"
            class="stats-ranking-row"
          >
            <span class="stats-rank-badge tabular-nums">{{ index + 1 }}.</span>
            <div class="stats-ranking-main">
              <button
                type="button"
                class="stats-recipe-link"
                @click="emit('open-recipe', item.recipeId)"
              >
                {{ item.recipeName }}
              </button>
              <span class="stats-ranking-meta">
                {{ item.categoryLabel }}
                <span aria-hidden="true">·</span>
                Zuletzt: {{ formatShortDate(item.lastCookedAt) }}
              </span>
            </div>
            <strong class="stats-count-pill tabular-nums">
              {{ item.cookCount }}×
            </strong>
          </li>
        </ol>
      </section>

      <!-- Monatliche Übersicht -->
      <section class="stats-card">
        <div class="stats-card-header">
          <h3>Monatliche Kochübersicht</h3>
          <div class="stats-filter-controls">
            <select
              v-model.number="selectedMonth"
              aria-label="Monat auswählen"
              class="stats-select"
            >
              <option
                v-for="m in monthChoices"
                :key="m.value"
                :value="m.value"
              >
                {{ m.label }}
              </option>
            </select>
            <select
              v-model.number="selectedYear"
              aria-label="Jahr auswählen"
              class="stats-select"
            >
              <option
                v-for="year in stats.availableYears"
                :key="year"
                :value="year"
              >
                {{ year }}
              </option>
            </select>
          </div>
        </div>

        <div class="stats-month-summary">
          <div>
            <strong class="tabular-nums">{{ stats.monthlyOverview.totalCooks }}</strong>
            <span>Kochvorgänge</span>
          </div>
          <div>
            <strong class="tabular-nums">{{ stats.monthlyOverview.distinctRecipeCount }}</strong>
            <span>Rezepte</span>
          </div>
          <div>
            <strong class="tabular-nums">{{ stats.monthlyOverview.activeDaysCount }}</strong>
            <span>Kochtage</span>
          </div>
        </div>

        <ul v-if="stats.monthlyOverview.topRecipes.length > 0" class="stats-simple-list">
          <li
            v-for="item in stats.monthlyOverview.topRecipes"
            :key="item.recipeId"
          >
            <button
              type="button"
              class="stats-recipe-link"
              @click="emit('open-recipe', item.recipeId)"
            >
              {{ item.recipeName }}
            </button>
            <span class="tabular-nums">{{ item.cookCount }}×</span>
          </li>
        </ul>
        <p v-else class="stats-muted">
          In {{ stats.monthlyOverview.monthLabel }} wurden keine tatsächlichen Kochvorgänge erfasst.
        </p>
      </section>

      <!-- 12-Monats-Jahresübersicht -->
      <section class="stats-card">
        <div class="stats-card-header">
          <h3>Jahresübersicht {{ stats.yearlyOverview.year }}</h3>
          <span class="stats-card-sub tabular-nums">
            {{ stats.yearlyOverview.totalCooks }} Kochvorgänge · {{ stats.yearlyOverview.distinctRecipeCount }} Rezepte
          </span>
        </div>

        <div class="stats-year-bars">
          <button
            v-for="m in stats.yearlyOverview.months"
            :key="m.month"
            type="button"
            class="stats-year-month-row"
            :class="{ 'is-selected': m.month === selectedMonth }"
            @click="selectedMonth = m.month"
          >
            <span class="stats-year-month-label">{{ m.shortLabel }}</span>
            <span class="stats-year-bar-track" aria-hidden="true">
              <span
                class="stats-year-bar-fill"
                :style="{ width: yearBarWidthPercent(m.cookCount) }"
              />
            </span>
            <span class="stats-year-month-value tabular-nums">
              {{ m.cookCount }}
            </span>
          </button>
        </div>
      </section>

      <!-- Meistgekochte Kategorien -->
      <section v-if="stats.topCategories.length > 0" class="stats-card">
        <div class="stats-card-header">
          <h3>Meistgekochte Kategorien</h3>
        </div>
        <ul class="stats-category-list">
          <li
            v-for="cat in stats.topCategories"
            :key="cat.categoryLabel"
            class="stats-category-row"
          >
            <span>{{ cat.categoryLabel }}</span>
            <span class="tabular-nums">
              <strong>{{ cat.cookCount }}×</strong> ({{ cat.sharePercent }} %)
            </span>
          </li>
        </ul>
      </section>

      <!-- Aktive Planungsstruktur -->
      <section
        v-if="stats.activeStructureStats && stats.activeStructureStats.meals.length > 0"
        class="stats-card"
      >
        <div class="stats-card-header">
          <h3>Aktive Planungsstruktur</h3>
          <span class="stats-card-sub tabular-nums">
            {{ stats.activeStructureStats.activeMealsCount }}
            {{ stats.activeStructureStats.activeMealsCount === 1 ? 'Mahlzeit' : 'Mahlzeiten' }}
            · {{ stats.activeStructureStats.activeSlotsCount }} Felder
          </span>
        </div>

        <ul class="stats-active-meals-list">
          <li
            v-for="meal in stats.activeStructureStats.meals"
            :key="meal.mealTypeId"
            class="stats-active-meal-row"
          >
            <div class="stats-active-meal-head">
              <strong>{{ meal.mealTypeName }}</strong>
              <span class="tabular-nums">
                <strong>{{ meal.cookCount }}×</strong>
                <template v-if="stats.activeStructureStats.totalCooksInActiveMeals > 0">
                  ({{ meal.sharePercent }} %)
                </template>
              </span>
            </div>
            <div class="stats-active-meal-meta tabular-nums">
              <span>{{ meal.distinctRecipeCount }} gekochte Rezepte</span>
              <span>· {{ meal.suitableRecipeCount }} geeignete Rezepte</span>
            </div>
            <div
              v-if="meal.slotBreakdown.length > 0"
              class="stats-active-slot-chips"
            >
              <span
                v-for="slot in meal.slotBreakdown"
                :key="slot.mealSlotId"
                class="stats-active-slot-chip tabular-nums"
              >
                {{ slot.slotName }}: {{ slot.cookCount }}×
              </span>
            </div>
          </li>
        </ul>

        <p
          v-if="stats.activeStructureStats.inactiveOrUnassignedCooksCount > 0"
          class="stats-muted"
        >
          Hinweis: {{ stats.activeStructureStats.inactiveOrUnassignedCooksCount }} frühere Einträge stammen aus inzwischen deaktivierten Mahlzeiten oder manuellen Nachträgen und bleiben in der Gesamthistorie erhalten.
        </p>
      </section>
    </template>

    <!-- Lange nicht gekochte Rezepte -->
    <section class="stats-card">
      <div class="stats-card-header">
        <h3>Lange nicht gekochte Rezepte</h3>
        <select
          v-model.number="longUncookedDays"
          aria-label="Mindestalter seit dem letzten Kochen"
          class="stats-select"
        >
          <option :value="30">≥ 30 Tage</option>
          <option :value="60">≥ 60 Tage</option>
          <option :value="90">≥ 90 Tage</option>
        </select>
      </div>

      <ul v-if="stats.longUncookedRecipes.length > 0" class="stats-simple-list">
        <li
          v-for="item in stats.longUncookedRecipes"
          :key="item.recipeId"
        >
          <div class="stats-ranking-main">
            <button
              type="button"
              class="stats-recipe-link"
              @click="emit('open-recipe', item.recipeId)"
            >
              {{ item.recipeName }}
            </button>
            <span class="stats-ranking-meta">
              {{ item.categoryLabel }} · Zuletzt: {{ formatShortDate(item.lastCookedAt) }}
            </span>
          </div>
          <span class="stats-days-badge tabular-nums">
            vor {{ item.daysSinceLastCook }} Tagen
          </span>
        </li>
      </ul>
      <p v-else class="stats-muted">
        Derzeit gibt es keine aktiven Rezepte, die vor mindestens {{ longUncookedDays }} Tagen zuletzt gekocht wurden.
      </p>
    </section>

    <!-- Noch nie gekochte Rezepte -->
    <section class="stats-card">
      <div class="stats-card-header">
        <h3>Noch nie gekochte Rezepte</h3>
        <span class="stats-card-sub tabular-nums">
          {{ stats.neverCookedRecipes.length }} aktiv
        </span>
      </div>

      <ul v-if="stats.neverCookedRecipes.length > 0" class="stats-simple-list">
        <li
          v-for="item in stats.neverCookedRecipes"
          :key="item.recipeId"
        >
          <button
            type="button"
            class="stats-recipe-link"
            @click="emit('open-recipe', item.recipeId)"
          >
            {{ item.recipeName }}
          </button>
          <span class="stats-ranking-meta">{{ item.categoryLabel }}</span>
        </li>
      </ul>
      <p v-else class="stats-muted">
        Alle aktiven Rezepte wurden bereits mindestens einmal gekocht.
      </p>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CookingHistoryEntry } from '../services/cooking-history-repository';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import type { Recipe } from '../services/recipe-repository';
import { computeCookingStatistics } from '../services/cooking-stats-service';

const props = defineProps<{
  entries: ReadonlyArray<CookingHistoryEntry>;
  allRecipes: ReadonlyArray<Recipe>;
  activeMealStructure?: ReadonlyArray<MealTypeWithSlots>;
  recipeCategories?: ReadonlyArray<RecipeCategoryRecord>;
}>();

const emit = defineEmits<{
  (e: 'open-recipe', recipeId: string): void;
}>();

const now = new Date();
const selectedYear = ref(now.getFullYear());
const selectedMonth = ref(now.getMonth() + 1);
const longUncookedDays = ref(30);

const monthChoices = [
  { value: 1, label: 'Januar' },
  { value: 2, label: 'Februar' },
  { value: 3, label: 'März' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mai' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Dezember' },
];

const stats = computed(() =>
  computeCookingStatistics(props.entries, props.allRecipes, {
    selectedYear: selectedYear.value,
    selectedMonth: selectedMonth.value,
    longUncookedMinDays: longUncookedDays.value,
    activeMealStructure: props.activeMealStructure,
    categories: props.recipeCategories,
  }),
);

const maxYearMonthCount = computed(() =>
  Math.max(1, ...stats.value.yearlyOverview.months.map(m => m.cookCount)),
);

function yearBarWidthPercent(count: number): string {
  if (count <= 0) return '0%';
  return `${Math.max(8, Math.round((count / maxYearMonthCount.value) * 100))}%`;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unbekannt';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}
</script>

<style scoped>
.stats-view {
  display: grid;
  gap: var(--space-4);
}

.stats-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}

.stats-kpi-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.stats-kpi-card strong {
  font-size: 1.45rem;
  color: var(--color-primary-text);
}

.stats-kpi-card span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  font-weight: 600;
}

.stats-exclusion-note {
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.stats-card {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.stats-empty-card p,
.stats-muted {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.stats-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.stats-card-header h3 {
  font-size: var(--text-lg);
}

.stats-card-sub {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.stats-filter-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.stats-select {
  min-height: 38px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  font-size: var(--text-sm);
  font-weight: 600;
}

.stats-ranking-list,
.stats-simple-list,
.stats-category-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-2);
}

.stats-ranking-row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.stats-ranking-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.stats-rank-badge {
  color: var(--color-text-secondary);
  font-weight: 700;
}

.stats-ranking-main {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.stats-recipe-link {
  justify-self: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary-text);
  font-size: var(--text-base);
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
}

.stats-ranking-meta {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.stats-count-pill,
.stats-days-badge {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
  white-space: nowrap;
}

.stats-days-badge {
  border-color: var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
}

.stats-month-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.stats-month-summary > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stats-month-summary strong {
  font-size: 1.15rem;
  color: var(--color-text-primary);
}

.stats-month-summary span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.stats-simple-list li,
.stats-category-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: var(--text-sm);
}

.stats-simple-list li:last-child,
.stats-category-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.stats-year-bars {
  display: grid;
  gap: 6px;
}

.stats-year-month-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 32px;
  align-items: center;
  gap: var(--space-2);
  min-height: 32px;
  padding: 4px 6px;
  border-radius: var(--radius-xs);
  text-align: left;
}

.stats-year-month-row:hover,
.stats-year-month-row.is-selected {
  background: var(--color-bg-elevated);
}

.stats-year-month-row.is-selected .stats-year-month-label {
  color: var(--color-primary-text);
  font-weight: 700;
}

.stats-year-month-label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.stats-year-bar-track {
  display: block;
  height: 10px;
  border-radius: var(--radius-full);
  background: var(--color-bg-secondary);
  overflow: hidden;
}

.stats-year-bar-fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-full);
  background: var(--color-primary);
}

.stats-year-month-value {
  text-align: right;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-primary);
}

@media (max-width: 580px) {
  .stats-kpi-grid {
    gap: var(--space-2);
  }

  .stats-kpi-card {
    padding: var(--space-3);
  }

  .stats-kpi-card strong {
    font-size: 1.2rem;
  }
}

.stats-active-meals-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-3);
}

.stats-active-meal-row {
  display: grid;
  gap: 6px;
  padding: var(--space-3);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.stats-active-meal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.stats-active-meal-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.stats-active-slot-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stats-active-slot-chip {
  padding: 3px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}
</style>
