<template>
  <div class="today-view">
    <header v-if="!hasTodayPlannedMeals" class="today-view-heading">
      <div class="today-view-heading-row">
        <div>
          <span class="today-view-eyebrow">Tagesübersicht</span>
          <h2>{{ todayDateLabel }}</h2>
          <p v-if="activeMealsForToday.length > 0">
            Deine geplanten Gerichte für heute
          </p>
          <p v-else-if="skippedMealsToday.length > 0">
            Für heute wurden alle aktiven Mahlzeiten ausgelassen.
          </p>
          <p v-else>
            Aktuell sind keine Mahlzeiten oder Gerichtsfelder aktiv.
          </p>
        </div>
        <div class="today-heading-actions">
          <button
            v-if="activeMealsForToday.length > 0"
            type="button"
            class="btn btn-secondary btn-sm today-plan-link-btn"
            @click="emit('open-weekly')"
          >
            Im Wochenplan planen
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('open-meal-config')"
          >
            Mahlzeiten verwalten
          </button>
        </div>
      </div>
    </header>

    <p
      v-if="weeklyLoading"
      class="today-loading"
      role="status"
    >
      Tagesplan wird geladen ...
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
      <template v-if="hasTodayPlannedMeals">
        <div
          v-for="section in plannedMealSections"
          :key="section.meal.id"
          class="today-meal-section"
        >
          <h3 v-if="plannedMealSections.length > 1 || activeMealsForToday.length > 1" class="today-meal-section-title">
            {{ section.meal.name }}
          </h3>

          <section
            class="today-meal-grid is-filled"
            :class="{ 'is-single': section.slots.length === 1 && plannedMealSections.length === 1 }"
            :aria-label="`Geplante Gerichte für ${section.meal.name}`"
          >
            <article
              v-for="entry in section.slots"
              :key="entry.slot.id"
              class="today-meal-card"
              :class="{
                'is-cooked': entry.item.status === 'cooked'
              }"
            >
              <button
                type="button"
                class="today-meal-card-trigger"
                @click="emit('open-planned-recipe', entry.slot.id)"
              >
                <div class="today-meal-card-image">
                  <img
                    v-if="
                      entry.item.recipe_id &&
                      recipePhotoPreviews[entry.item.recipe_id]
                    "
                    :src="recipePhotoPreviews[entry.item.recipe_id]"
                    :alt="'Foto von ' + recipeNameForId(entry.item.recipe_id)"
                    loading="lazy"
                    decoding="async"
                  />

                  <span
                    v-else
                    class="today-meal-placeholder"
                    aria-hidden="true"
                  >
                    {{ slotEmoji(entry.slot) }}
                  </span>
                </div>

                <div class="today-meal-card-content">
                  <span class="today-meal-category">
                    {{
                      plannedMealSections.length === 1 && activeMealsForToday.length === 1
                        ? entry.slot.name
                        : `${section.meal.name} · ${entry.slot.name}`
                    }}
                  </span>

                  <strong>
                    {{ recipeNameForId(entry.item.recipe_id) }}
                  </strong>

                  <small class="today-meal-servings">
                    {{ entry.item.servings }} Portionen
                  </small>
                </div>

                <span class="today-meal-arrow" aria-hidden="true">›</span>
              </button>

              <div class="today-meal-card-footer">
                <template v-if="entry.item.status === 'cooked'">
                  <span
                    class="today-meal-cooked-badge"
                    :class="{
                      'is-auto': entry.item.completion_type === 'auto_archived'
                    }"
                    role="status"
                  >
                    {{
                      entry.item.completion_type === 'auto_archived'
                        ? 'Automatisch abgeschlossen'
                        : '✓ Gekocht'
                    }}
                  </span>

                  <button
                    v-if="entry.item.completion_type !== 'auto_archived'"
                    type="button"
                    class="today-meal-undo-btn"
                    :disabled="weeklyBusy"
                    @click="emit('undo-cooked', todayWeeklyDay, entry.slot.id)"
                  >
                    Rückgängig
                  </button>
                </template>

                <button
                  v-else
                  type="button"
                  class="today-meal-cook-btn"
                  :disabled="weeklyBusy"
                  @click="emit('mark-cooked', todayWeeklyDay, entry.slot.id)"
                >
                  Als gekocht markieren
                </button>
              </div>
            </article>
          </section>
        </div>
      </template>

      <template v-else-if="activeMealsForToday.length > 0">
        <div
          v-for="meal in activeMealsForToday"
          :key="meal.id"
          class="today-meal-section"
        >
          <h3 v-if="activeMealsForToday.length > 1" class="today-meal-section-title">
            {{ meal.name }}
          </h3>

          <section
            class="today-meal-grid"
            :class="{ 'is-single': meal.slots.length === 1 }"
            :aria-label="`Gerichte für ${meal.name}`"
          >
            <article
              v-for="slot in meal.slots"
              :key="slot.id"
              class="today-meal-card is-empty"
            >
              <button
                type="button"
                class="today-meal-card-trigger"
                @click="emit('open-weekly')"
              >
                <div class="today-meal-card-image">
                  <span class="today-meal-placeholder" aria-hidden="true">
                    {{ slotEmoji(slot) }}
                  </span>
                </div>

                <div class="today-meal-card-content">
                  <span class="today-meal-category">
                    {{ slot.name }}
                  </span>
                  <strong>Noch nicht geplant</strong>
                </div>
              </button>
            </article>
          </section>
        </div>
      </template>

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

      <div v-if="hasTodayPlannedMeals" class="today-view-footer-actions">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="emit('open-weekly')"
        >
          Im Wochenplan anpassen
        </button>
      </div>
    </template>

    <p
      v-else-if="!weeklyLoading"
      class="family-empty-state"
    >
      Für heute ist noch kein Tagesplan vorhanden.
    </p>

    <SharedTimersCard
      :refresh-token="timerRefreshToken"
      @open-timers="emit('open-timers')"
      @timers-changed="emit('timers-changed')"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import SharedTimersCard from './SharedTimersCard.vue';
import type {
  MealSlotRecord,
  MealTypeWithSlots,
} from '../services/meal-config-types';
import type {
  PlannedItem,
  WeeklyPlanDay,
} from '../services/weekly-plan-repository';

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
}>();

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

const hasTodayPlannedMeals = computed(
  () => plannedMealSections.value.length > 0,
);

function slotEmoji(slot: MealSlotRecord): string {
  const key = slot.slot_key.toLowerCase();
  if (slot.preferred_category_key === 'soup' || key.includes('suppe') || key === 'soup') {
    return '🍲';
  }
  if (slot.preferred_category_key === 'side' || key.includes('beilage') || key.includes('salat') || key === 'side') {
    return '🥗';
  }
  if (key.includes('dessert') || key.includes('nachtisch')) {
    return '🍨';
  }
  if (key.includes('frueh') || key.includes('früh')) {
    return '🥐';
  }
  if (slot.preferred_category_key === 'main' || key === 'main') {
    return '🍽️';
  }
  return '🍴';
}
</script>

<style scoped>
.today-heading-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.today-meal-section {
  display: grid;
  gap: var(--space-3);
  margin-bottom: var(--space-5);
}

.today-meal-section-title {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
}

.today-skipped-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.today-skipped-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
