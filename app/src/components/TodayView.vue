<template>
  <div class="today-board" :class="{ 'is-single-view': isSingleDishTotal }">
    <!-- Dezente Kopfzeile: Datum links, stiller Link zum Wochenplan rechts -->
    <div v-if="hasTodayPlannedMeals" class="today-board-bar">
      <div class="today-board-date">
        <span class="today-board-kicker">Heute</span>
        <span class="today-board-sep" aria-hidden="true">·</span>
        <span class="today-board-date-text">{{ todayDateLabel }}</span>
      </div>
      <button
        type="button"
        class="today-board-subtle-link"
        @click="emit('open-weekly')"
      >
        Wochenplan ›
      </button>
    </div>

    <PantryCheckBanner
      v-if="!weeklyLoading && !weeklyError && pantryCheck && pantryCheck.overallStatus !== 'no-meals'"
      :result="pantryCheck"
      @open-details="emit('open-pantry-details')"
      @open-shopping="emit('open-pantry-shopping')"
    />

    <p
      v-if="weeklyLoading"
      class="today-loading"
      role="status"
    >
      Tagesmenü wird geladen ...
    </p>

    <p
      v-else-if="weeklyError"
      class="weekly-message weekly-error"
      role="alert"
    >
      {{ weeklyError }}
    </p>

    <template v-else-if="todayWeeklyDay">
      <p
        v-if="weeklySuccess"
        class="weekly-message weekly-success"
        role="status"
      >
        {{ weeklySuccess }}
      </p>

      <!-- HAUPTANSICHT: Das heutige Menü groß und ruhig als Tablet-Menütafel -->
      <template v-if="hasTodayPlannedMeals">
        <div
          class="today-menu-layout"
          :class="{
            'is-single': totalPlannedCount === 1,
            'is-pair': totalPlannedCount === 2,
            'is-multi': totalPlannedCount >= 3,
          }"
          aria-label="Heutiges Menü"
        >
          <article
            v-for="entry in flatPlannedEntries"
            :key="`${entry.meal.id}-${entry.slot.id}`"
            class="today-menu-card"
            :class="{
              'is-hero-spread': totalPlannedCount === 1,
              'is-cooked': entry.item.status === 'cooked',
            }"
          >
            <button
              type="button"
              class="today-menu-media-trigger"
              :aria-label="`${recipeNameForId(entry.item.recipe_id)} öffnen`"
              @click="emit('open-planned-recipe', entry.slot.id)"
            >
              <img
                :src="photoForEntry(entry)"
                :alt="recipeNameForId(entry.item.recipe_id)"
                class="today-menu-photo"
                loading="eager"
                decoding="async"
              />
              <span
                v-if="entry.item.status === 'cooked'"
                class="today-menu-cooked-corner"
                role="status"
              >
                {{
                  entry.item.completion_type === 'auto_archived'
                    ? 'Automatisch abgeschlossen'
                    : '✓ Gekocht'
                }}
              </span>
            </button>

            <div class="today-menu-copy">
              <div class="today-menu-meta">
                <span class="today-menu-course">{{ courseLabel(entry) }}</span>
                <span aria-hidden="true" class="today-menu-dot">·</span>
                <span class="today-menu-servings tabular-nums">
                  {{ entry.item.servings }} {{ entry.item.servings === 1 ? 'Portion' : 'Portionen' }}
                </span>
              </div>

              <button
                type="button"
                class="today-menu-title-trigger"
                @click="emit('open-planned-recipe', entry.slot.id)"
              >
                <h2 class="today-menu-title">
                  {{ recipeNameForId(entry.item.recipe_id) }}
                </h2>
              </button>

              <div class="today-menu-actions">
                <template v-if="entry.item.status === 'cooked'">
                  <button
                    type="button"
                    class="btn btn-secondary today-menu-action-main"
                    @click="emit('open-planned-recipe', entry.slot.id)"
                  >
                    Rezept ansehen
                  </button>
                  <button
                    v-if="entry.item.completion_type !== 'auto_archived'"
                    type="button"
                    class="today-menu-quiet-btn"
                    :disabled="weeklyBusy"
                    @click="emit('undo-cooked', todayWeeklyDay, entry.slot.id)"
                  >
                    Rückgängig
                  </button>
                </template>
                <template v-else>
                  <button
                    type="button"
                    class="btn btn-primary today-menu-action-main"
                    :disabled="weeklyBusy"
                    @click="emit('mark-cooked', todayWeeklyDay, entry.slot.id)"
                  >
                    Als gekocht markieren
                  </button>
                  <button
                    type="button"
                    class="today-menu-quiet-btn"
                    @click="emit('open-planned-recipe', entry.slot.id)"
                  >
                    Rezept ›
                  </button>
                </template>
              </div>
            </div>
          </article>
        </div>

        <div
          v-if="skippedMealsToday.length > 0"
          class="today-skipped-notice"
          role="status"
        >
          <span>
            Heute ausgelassen:
            {{ skippedMealsToday.map(m => m.name).join(', ') }}
          </span>
          <div class="today-skipped-actions">
            <button
              v-for="meal in skippedMealsToday"
              :key="meal.id"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="weeklyBusy"
              @click="emit('restore-skipped-meal', meal.id)"
            >
              {{ meal.name }} wieder aktivieren
            </button>
          </div>
        </div>
      </template>

      <!-- RUHIGER LEERZUSTAND MIT LOKALEM EDITORIAL-FOTO -->
      <section v-else class="today-empty-hero" aria-label="Heute noch nicht geplant">
        <img
          :src="heroKitchenImage"
          alt=""
          class="today-empty-hero-bg"
          aria-hidden="true"
        />
        <div class="today-empty-hero-scrim" aria-hidden="true"></div>
        <div class="today-empty-hero-content">
          <span class="today-empty-kicker">{{ todayDateLabel }}</span>
          <h2 class="today-empty-title">Heute noch frei</h2>
          <p v-if="activeMealsForToday.length > 0" class="today-empty-subtitle">
            Für heute ist noch kein Gericht im Plan. Wähle ein Lieblingsrezept für euren Tisch.
          </p>
          <p v-else-if="skippedMealsToday.length > 0" class="today-empty-subtitle">
            Alle aktiven Mahlzeiten wurden für heute ausgelassen.
          </p>
          <p v-else class="today-empty-subtitle">
            Aktuell sind keine Mahlzeiten oder Gerichtsfelder aktiviert.
          </p>

          <div class="today-empty-actions">
            <button
              v-if="activeMealsForToday.length > 0"
              type="button"
              class="btn btn-primary today-empty-cta"
              @click="emit('open-weekly')"
            >
              Wochenplan öffnen
            </button>
            <button
              v-for="meal in skippedMealsToday"
              :key="meal.id"
              type="button"
              class="btn btn-primary today-empty-cta"
              :disabled="weeklyBusy"
              @click="emit('restore-skipped-meal', meal.id)"
            >
              {{ meal.name }} wieder aktivieren
            </button>
            <button
              type="button"
              class="today-empty-secondary-btn"
              @click="emit('open-meal-config')"
            >
              Mahlzeiten verwalten
            </button>
          </div>
        </div>
      </section>
    </template>

    <p
      v-else-if="!weeklyLoading"
      class="family-empty-state"
    >
      Für heute ist noch kein Tagesplan vorhanden.
    </p>

    <LeftoverRescueSection
      v-if="leftoverRescue && leftoverWarningDays !== undefined"
      :result="leftoverRescue"
      :warning-days="leftoverWarningDays"
      @update-warning-days="days => emit('update-leftover-warning-days', days)"
      @open-suggestion="suggestion => emit('open-leftover-suggestion', suggestion)"
    />

    <!-- Timer erscheinen auf der Heute-Tafel ausschließlich, wenn tatsächlich einer läuft oder fertig ist -->
    <SharedTimersCard
      :refresh-token="timerRefreshToken"
      :hide-when-empty="true"
      @open-timers="emit('open-timers')"
      @timers-changed="emit('timers-changed')"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import SharedTimersCard from './SharedTimersCard.vue';
import PantryCheckBanner from './PantryCheckBanner.vue';
import LeftoverRescueSection from './LeftoverRescueSection.vue';
import type { PantryCheckResult } from '../services/pantry-check-service';
import type {
  LeftoverRescueResult,
  RecipeRescueSuggestion,
} from '../services/leftover-rescue-service';
import {
  HERO_KITCHEN_IMAGE,
  editorialImageForSlot,
} from '../services/editorial-images';
import type {
  MealSlotRecord,
  MealTypeWithSlots,
} from '../services/meal-config-types';
import type {
  PlannedItem,
  WeeklyPlanDay,
} from '../services/weekly-plan-repository';

interface FlatPlannedEntry {
  meal: MealTypeWithSlots;
  slot: MealSlotRecord;
  item: PlannedItem;
}

const props = defineProps<{
  todayDateLabel: string;
  weeklyLoading: boolean;
  weeklyError: string | null;
  weeklySuccess?: string | null;
  weeklyBusy: boolean;
  todayWeeklyDay: WeeklyPlanDay | null;
  activeMealsForToday: ReadonlyArray<MealTypeWithSlots>;
  skippedMealsToday: ReadonlyArray<MealTypeWithSlots>;
  recipePhotoPreviews: Record<string, string>;
  recipeNameForId: (recipeId: string) => string;
  getTodayDisplayedPlanItem: (mealSlotId: string) => PlannedItem | null;
  timerRefreshToken?: number;
  pantryCheck?: PantryCheckResult | null;
  leftoverRescue?: LeftoverRescueResult | null;
  leftoverWarningDays?: number;
}>();

const emit = defineEmits<{
  (e: 'open-weekly'): void;
  (e: 'open-meal-config'): void;
  (e: 'open-timers'): void;
  (e: 'timers-changed'): void;
  (e: 'open-planned-recipe', mealSlotId: string): void;
  (e: 'mark-cooked', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'undo-cooked', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'restore-skipped-meal', mealTypeId: string): void;
  (e: 'open-pantry-details'): void;
  (e: 'open-pantry-shopping'): void;
  (e: 'update-leftover-warning-days', days: number): void;
  (e: 'open-leftover-suggestion', suggestion: RecipeRescueSuggestion): void;
}>();

const heroKitchenImage = HERO_KITCHEN_IMAGE;

const plannedMealSections = computed(() =>
  props.activeMealsForToday
    .map(meal => {
      const entries = meal.slots
        .map(slot => {
          const item = props.getTodayDisplayedPlanItem(slot.id);
          return item ? { slot, item } : null;
        })
        .filter((entry): entry is { slot: MealSlotRecord; item: PlannedItem } => entry !== null);
      return { meal, slots: entries };
    })
    .filter(section => section.slots.length > 0),
);

const flatPlannedEntries = computed<FlatPlannedEntry[]>(() => {
  const result: FlatPlannedEntry[] = [];
  for (const section of plannedMealSections.value) {
    for (const entry of section.slots) {
      result.push({ meal: section.meal, slot: entry.slot, item: entry.item });
    }
  }
  return result;
});

const totalPlannedCount = computed(() => flatPlannedEntries.value.length);
const hasTodayPlannedMeals = computed(() => totalPlannedCount.value > 0);
const isSingleDishTotal = computed(() => totalPlannedCount.value === 1);

function courseLabel(entry: FlatPlannedEntry): string {
  if (plannedMealSections.value.length > 1 || props.activeMealsForToday.length > 1) {
    return `${entry.meal.name} · ${entry.slot.name}`;
  }
  return entry.slot.name;
}

function photoForEntry(entry: FlatPlannedEntry): string {
  if (entry.item.recipe_id && props.recipePhotoPreviews[entry.item.recipe_id]) {
    return props.recipePhotoPreviews[entry.item.recipe_id];
  }
  return editorialImageForSlot(entry.slot, props.recipeNameForId(entry.item.recipe_id));
}
</script>

<style scoped>
/* ==========================================================================
   Heute-Tafel: Ruhige, großformatige Menü-Präsentation (Tablet-optimiert)
   ========================================================================== */

.today-board {
  width: 100%;
  max-width: var(--container-menu-max);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-1) 0 var(--space-4);
}

/* Whisper-quiet Datumszeile */
.today-board-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 0 var(--space-1) var(--space-2);
  border-bottom: 1px solid var(--color-border-subtle);
}

.today-board-date {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.today-board-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--color-primary-text);
}

.today-board-sep {
  color: var(--color-border-strong);
}

.today-board-date-text {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  text-transform: capitalize;
}

.today-board-subtle-link {
  min-height: 36px;
  padding: 4px 2px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.today-board-subtle-link:hover {
  color: var(--color-primary-text);
}

.today-loading {
  text-align: center;
  padding: var(--space-10) var(--space-4);
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--color-text-secondary);
}

/* Layout-Varianten nach Anzahl der heutigen Gerichte */
.today-menu-layout {
  display: grid;
  gap: var(--space-5);
  width: 100%;
}

.today-menu-layout.is-single {
  grid-template-columns: minmax(0, 1fr);
}

.today-menu-layout.is-pair {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-5);
}

.today-menu-layout.is-multi {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: var(--space-5);
}

/* Einzelkarte der Menütafel */
.today-menu-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-elevated);
  transition: border-color var(--transition-normal), box-shadow var(--transition-normal);
}

.today-menu-card.is-cooked {
  border-color: var(--color-primary-border);
}

/* Bildfläche */
.today-menu-media-trigger {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: var(--color-bg-secondary);
  overflow: hidden;
  aspect-ratio: 4 / 3;
  cursor: pointer;
}

.today-menu-photo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.today-menu-media-trigger:hover .today-menu-photo {
  transform: scale(1.025);
}

.today-menu-cooked-corner {
  position: absolute;
  top: var(--space-4);
  left: var(--space-4);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  background: rgba(252, 251, 248, 0.94);
  border: 1px solid var(--color-primary-border);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.03em;
  backdrop-filter: blur(8px);
}

:root[data-theme="dark"] .today-menu-cooked-corner {
  background: rgba(24, 30, 26, 0.92);
}

/* Textbereich der Menütafel */
.today-menu-copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--space-3);
  padding: var(--space-6) var(--space-6) var(--space-6);
}

.today-menu-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.today-menu-course {
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-accent-text);
}

.today-menu-dot {
  color: var(--color-border-strong);
}

.today-menu-servings {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-text-secondary);
}

.today-menu-title-trigger {
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.today-menu-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: clamp(1.55rem, 2.7vw, 2.25rem);
  line-height: 1.15;
  letter-spacing: -0.02em;
  color: var(--color-text-primary);
  text-wrap: balance;
  overflow-wrap: anywhere;
}

.today-menu-title-trigger:hover .today-menu-title {
  color: var(--color-primary-text);
}

.today-menu-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: auto;
  padding-top: var(--space-3);
}

.today-menu-action-main {
  min-height: 48px;
  padding: 12px 22px;
  font-size: 0.95rem;
}

.today-menu-quiet-btn {
  min-height: 44px;
  padding: 8px 12px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
  border-radius: var(--radius-sm);
}

.today-menu-quiet-btn:hover:not(:disabled) {
  background: var(--color-bg-secondary);
  color: var(--color-text-primary);
}

/* ==========================================================================
   Einzelgericht: Großzügiger Tablet-Magazin-Spread (füllt das Display ruhig)
   ========================================================================== */
@media (min-width: 780px) {
  .today-menu-card.is-hero-spread {
    display: grid;
    grid-template-columns: minmax(0, 1.38fr) minmax(300px, 0.88fr);
    min-height: clamp(440px, 68dvh, 680px);
  }

  .today-menu-card.is-hero-spread .today-menu-media-trigger {
    aspect-ratio: auto;
    height: 100%;
    min-height: 100%;
  }

  .today-menu-card.is-hero-spread .today-menu-copy {
    justify-content: center;
    padding: clamp(28px, 4vw, 56px);
    gap: var(--space-4);
  }

  .today-menu-card.is-hero-spread .today-menu-title {
    font-size: clamp(2.15rem, 3.8vw, 3.4rem);
    line-height: 1.1;
  }

  .today-menu-card.is-hero-spread .today-menu-actions {
    margin-top: var(--space-4);
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-border-subtle);
  }

  .today-menu-layout.is-pair .today-menu-media-trigger {
    aspect-ratio: 4 / 3;
    min-height: clamp(260px, 38dvh, 420px);
  }

  .today-menu-layout.is-pair .today-menu-title {
    font-size: clamp(1.75rem, 2.7vw, 2.55rem);
  }
}

/* ==========================================================================
   Ruhiger Leerzustand mit lokalem Editorial-Foto
   ========================================================================== */
.today-empty-hero {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: clamp(380px, 64dvh, 640px);
  overflow: hidden;
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-elevated);
  text-align: center;
}

.today-empty-hero-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

.today-empty-hero-scrim {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 72% 68% at 50% 50%,
    rgba(250, 248, 243, 0.88) 0%,
    rgba(244, 241, 234, 0.62) 60%,
    rgba(235, 231, 222, 0.42) 100%
  );
}

:root[data-theme="dark"] .today-empty-hero-scrim {
  background: radial-gradient(
    ellipse 72% 68% at 50% 50%,
    rgba(18, 22, 19, 0.86) 0%,
    rgba(18, 22, 19, 0.66) 62%,
    rgba(18, 22, 19, 0.5) 100%
  );
}

.today-empty-hero-content {
  position: relative;
  z-index: 1;
  max-width: 520px;
  padding: var(--space-8) var(--space-6);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
}

.today-empty-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--color-primary-text);
}

.today-empty-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(2rem, 4.4vw, 3.1rem);
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.02em;
  color: var(--color-text-primary);
}

.today-empty-subtitle {
  max-width: 38ch;
  color: var(--color-text-secondary);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.today-empty-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.today-empty-cta {
  min-height: 48px;
  padding: 12px 24px;
}

.today-empty-secondary-btn {
  min-height: 44px;
  padding: 10px 14px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
  border-radius: var(--radius-sm);
}

.today-empty-secondary-btn:hover {
  background: rgba(29, 33, 30, 0.08);
}

:root[data-theme="dark"] .today-empty-secondary-btn:hover {
  background: rgba(239, 236, 228, 0.1);
}

/* Hinweis für ausgelassene Mahlzeiten */
.today-skipped-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.today-skipped-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/* Mobil-Optimierung */
@media (max-width: 779px) {
  .today-menu-layout.is-pair {
    grid-template-columns: 1fr;
  }

  .today-menu-card {
    border-radius: var(--radius-lg);
  }

  .today-menu-copy {
    padding: var(--space-5) var(--space-4) var(--space-5);
    gap: var(--space-2);
  }

  .today-menu-title {
    font-size: clamp(1.5rem, 6.2vw, 2rem);
  }

  .today-menu-actions {
    flex-direction: row;
    padding-top: var(--space-3);
  }

  .today-menu-action-main {
    flex: 1 1 auto;
  }

  .today-empty-hero {
    min-height: 52dvh;
    border-radius: var(--radius-lg);
  }
}
</style>
