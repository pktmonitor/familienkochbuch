<template>
  <div class="today-view">
    <header v-if="!hasTodayPlannedMeals" class="today-view-heading">
      <div class="today-view-heading-row">
        <div>
          <span class="today-view-eyebrow">Tagesübersicht</span>
          <h2>{{ todayDateLabel }}</h2>
          <p>Deine geplanten Gerichte für heute</p>
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-sm today-plan-link-btn"
          @click="emit('open-weekly')"
        >
          Im Wochenplan planen
        </button>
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
      <section
        v-if="hasTodayPlannedMeals"
        class="today-meal-grid is-filled"
        :class="{ 'is-single': todayDisplayedSlots.length === 1 }"
        aria-label="Deine geplanten Gerichte für heute"
      >
        <article
          v-for="slot in todayDisplayedSlots"
          :key="slot.value"
          class="today-meal-card"
          :class="{
            'is-cooked': getTodayDisplayedPlanItem(slot.value)?.status === 'cooked'
          }"
        >
          <button
            type="button"
            class="today-meal-card-trigger"
            @click="emit('open-planned-recipe', slot.value)"
          >
            <div class="today-meal-card-image">
              <img
                v-if="
                  getTodayDisplayedPlanItem(slot.value)?.recipe_id &&
                  recipePhotoPreviews[
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  ]
                "
                :src="
                  recipePhotoPreviews[
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  ]
                "
                :alt="
                  'Foto von ' +
                  recipeNameForId(
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  )
                "
                loading="lazy"
                decoding="async"
              />

              <span
                v-else
                class="today-meal-placeholder"
                aria-hidden="true"
              >
                {{ slot.value === 'soup' ? '🍲' : slot.value === 'main' ? '🍽️' : '🥗' }}
              </span>
            </div>

            <div class="today-meal-card-content">
              <span class="today-meal-category">
                {{ slot.label }}
              </span>

              <strong>
                {{
                  recipeNameForId(
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  )
                }}
              </strong>

              <small class="today-meal-servings">
                {{ getTodayDisplayedPlanItem(slot.value)?.servings }} Portionen
              </small>
            </div>

            <span class="today-meal-arrow" aria-hidden="true">›</span>
          </button>

          <div class="today-meal-card-footer">
            <template
              v-if="getTodayDisplayedPlanItem(slot.value)?.status === 'cooked'"
            >
              <span
                class="today-meal-cooked-badge"
                :class="{
                  'is-auto': getTodayDisplayedPlanItem(slot.value)?.completion_type === 'auto_archived'
                }"
                role="status"
              >
                {{
                  getTodayDisplayedPlanItem(slot.value)?.completion_type === 'auto_archived'
                    ? 'Automatisch abgeschlossen'
                    : '✓ Gekocht'
                }}
              </span>

              <button
                v-if="getTodayDisplayedPlanItem(slot.value)?.completion_type !== 'auto_archived'"
                type="button"
                class="today-meal-undo-btn"
                :disabled="weeklyBusy"
                @click="emit('undo-cooked', todayWeeklyDay, slot.value)"
              >
                Rückgängig
              </button>
            </template>

            <button
              v-else
              type="button"
              class="today-meal-cook-btn"
              :disabled="weeklyBusy"
              @click="emit('mark-cooked', todayWeeklyDay, slot.value)"
            >
              Als gekocht markieren
            </button>
          </div>
        </article>
      </section>

      <section
        v-else
        class="today-meal-grid"
        aria-label="Die drei Gerichte des heutigen Tages"
      >
        <article
          v-for="slot in weeklySlots"
          :key="slot.value"
          class="today-meal-card is-empty"
        >
          <button
            type="button"
            class="today-meal-card-trigger"
            @click="emit('open-weekly')"
          >
            <div class="today-meal-card-image">
              <span class="today-meal-placeholder" aria-hidden="true">
                {{ slot.value === 'soup' ? '🍲' : slot.value === 'main' ? '🍽️' : '🥗' }}
              </span>
            </div>

            <div class="today-meal-card-content">
              <span class="today-meal-category">
                {{ slot.label }}
              </span>
              <strong>Noch nicht geplant</strong>
            </div>
          </button>
        </article>
      </section>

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
  PlannedItem,
  PlanSlot,
  WeeklyPlanDay,
} from '../services/weekly-plan-repository';

const props = defineProps<{
  todayDateLabel: string;
  weeklyLoading: boolean;
  weeklyError: string | null;
  weeklyBusy: boolean;
  todayWeeklyDay: WeeklyPlanDay | null;
  weeklySlots: ReadonlyArray<{ value: PlanSlot; label: string }>;
  recipePhotoPreviews: Record<string, string>;
  recipeNameForId: (recipeId: string) => string;
  getTodayDisplayedPlanItem: (slot: PlanSlot) => PlannedItem | null;
  timerRefreshToken?: number;
}>();

const emit = defineEmits<{
  (e: 'open-weekly'): void;
  (e: 'open-timers'): void;
  (e: 'timers-changed'): void;
  (e: 'open-planned-recipe', slot: PlanSlot): void;
  (e: 'mark-cooked', day: WeeklyPlanDay, slot: PlanSlot): void;
  (e: 'undo-cooked', day: WeeklyPlanDay, slot: PlanSlot): void;
}>();

const todayDisplayedSlots = computed(() =>
  props.weeklySlots.filter(slot => Boolean(props.getTodayDisplayedPlanItem(slot.value))),
);

const hasTodayPlannedMeals = computed(
  () => todayDisplayedSlots.value.length > 0,
);
</script>
