<template>
  <section class="timers-view" aria-label="Essens-Timer">
    <!-- Android Benachrichtigungs- & Alarm-Hinweise -->
    <div
      v-if="isAndroid && (!notificationGranted || !exactAlarmGranted)"
      class="timers-permission-card"
      role="region"
      aria-label="Timer-Berechtigungen"
    >
      <div v-if="!notificationGranted" class="timers-permission-row">
        <div>
          <strong>Benachrichtigungen für Timer erlauben</strong>
          <p>Damit „Essen ist fertig!“ auch bei gesperrtem Bildschirm oder geschlossener App erscheint.</p>
        </div>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          @click="handleRequestNotifications"
        >
          Erlauben
        </button>
      </div>

      <div v-if="!exactAlarmGranted" class="timers-permission-row">
        <div>
          <strong>Exakte Weckzeit unter Android aktivieren</strong>
          <p>Ohne diese Systemfreigabe kann Android Alarme im Energiesparmodus leicht verzögern.</p>
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="handleRequestExactAlarms"
        >
          Freigeben
        </button>
      </div>
    </div>

    <!-- Unübersehbare Anzeige abgelaufener Timer ("Essen ist fertig!") -->
    <section
      v-if="completedTimers.length > 0"
      class="timers-done-banner-list"
      aria-label="Fertige Timer"
      role="status"
    >
      <article
        v-for="timer in completedTimers"
        :key="timer.id"
        class="timers-done-card"
      >
        <div class="timers-done-copy">
          <span class="timers-done-eyebrow">Essen ist fertig!</span>
          <h2>{{ timer.title }}</h2>
          <p class="tabular-nums">
            Abgelaufen um {{ formatFinishClock(timer) }} Uhr
            <template v-if="recipeNameFor(timer.recipe_id)">
              · {{ recipeNameFor(timer.recipe_id) }}
            </template>
          </p>
        </div>

        <div class="timers-done-actions">
          <button
            v-if="timer.recipe_id && recipeNameFor(timer.recipe_id)"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('open-recipe', timer.recipe_id)"
          >
            Rezept öffnen
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="handleDelete(timer.id)"
          >
            Bestätigen &amp; entfernen
          </button>
        </div>
      </article>
    </section>

    <!-- Neuen Timer anlegen (unabhängig vom Wochenplan) -->
    <section class="timers-create-card" aria-labelledby="timers-create-heading">
      <div class="timers-section-head">
        <div>
          <h2 id="timers-create-heading">Neuer Essens-Timer</h2>
          <p>Läuft offline, überlebt App- und Smartphone-Neustart und synchronisiert im lokalen WLAN.</p>
        </div>
      </div>

      <div class="timers-presets" aria-label="Schnellstart">
        <button
          v-for="mins in [3, 5, 10, 15, 25]"
          :key="mins"
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="handleQuickStart(mins)"
        >
          + {{ mins }} Min
        </button>
      </div>

      <form class="timers-create-form" @submit.prevent="handleCreateTimer">
        <div class="timers-field">
          <label for="timer-title-input">Bezeichnung</label>
          <input
            id="timer-title-input"
            v-model="titleInput"
            type="text"
            maxlength="80"
            placeholder="z. B. Lasagne im Ofen"
          />
        </div>

        <div class="timers-field">
          <label for="timer-recipe-select">Rezept (optional)</label>
          <select
            id="timer-recipe-select"
            v-model="selectedRecipeId"
            @change="handleRecipeSelected"
          >
            <option value="">Kein Rezept verknüpft</option>
            <option
              v-for="recipe in sortedRecipes"
              :key="recipe.id"
              :value="recipe.id"
            >
              {{ recipe.name }}
            </option>
          </select>
        </div>

        <div class="timers-duration-grid">
          <div class="timers-field">
            <label for="timer-minutes-input">Minuten</label>
            <input
              id="timer-minutes-input"
              v-model.number="minutesInput"
              type="number"
              min="0"
              max="1440"
              step="1"
              class="tabular-nums"
            />
          </div>

          <div class="timers-field">
            <label for="timer-seconds-input">Sekunden</label>
            <input
              id="timer-seconds-input"
              v-model.number="secondsInput"
              type="number"
              min="0"
              max="59"
              step="1"
              class="tabular-nums"
            />
          </div>
        </div>

        <p v-if="errorMessage" class="timers-error" role="alert">
          {{ errorMessage }}
        </p>

        <button
          type="submit"
          class="btn btn-primary timers-submit-btn"
          :disabled="busy"
        >
          Timer starten
        </button>
      </form>
    </section>

    <!-- Aktive & pausierte Timer -->
    <section class="timers-list-section" aria-labelledby="timers-active-heading">
      <div class="timers-section-head">
        <h2 id="timers-active-heading">
          Aktive Timer ({{ activeTimers.length }})
        </h2>
      </div>

      <p v-if="activeTimers.length === 0" class="timers-empty-state">
        Aktuell läuft kein Timer. Starte oben einen neuen Timer oder wähle eine Schnellstart-Dauer.
      </p>

      <div v-else class="timers-cards-grid">
        <article
          v-for="timer in activeTimers"
          :key="timer.id"
          class="timer-card"
          :class="{
            'is-paused': timer.state === 'paused',
            'is-expiring': remainingFor(timer) > 0 && remainingFor(timer) <= 10_000,
          }"
        >
          <div class="timer-card-top">
            <div class="timer-card-title-block">
              <form
                v-if="editingTimerId === timer.id"
                class="timer-rename-form"
                @submit.prevent="saveRename(timer.id)"
              >
                <input
                  v-model="editingTitle"
                  type="text"
                  maxlength="80"
                  aria-label="Neuer Timer-Name"
                />
                <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">
                  Speichern
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busy"
                  @click="cancelRename"
                >
                  Abbrechen
                </button>
              </form>

              <template v-else>
                <div class="timer-card-title-row">
                  <h3>{{ timer.title }}</h3>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm timer-rename-trigger"
                    :disabled="busy"
                    @click="startRename(timer)"
                  >
                    Umbenennen
                  </button>
                </div>
              </template>

              <button
                v-if="timer.recipe_id && recipeNameFor(timer.recipe_id)"
                type="button"
                class="timer-recipe-link"
                @click="emit('open-recipe', timer.recipe_id)"
              >
                Rezept: {{ recipeNameFor(timer.recipe_id) }} ›
              </button>
            </div>

            <span class="timer-status-label">
              {{ timer.state === 'paused' ? 'Pausiert' : 'Läuft' }}
            </span>
          </div>

          <div class="timer-card-clock-block">
            <strong class="timer-card-countdown tabular-nums">
              {{ formatDuration(remainingFor(timer)) }}
            </strong>
            <span class="timer-card-meta tabular-nums">
              <template v-if="timer.state === 'running'">
                Fertig ca. {{ formatFinishClock(timer) }} Uhr
              </template>
              <template v-else>
                Gesamtdauer: {{ formatDuration(timer.duration_ms) }}
              </template>
            </span>
          </div>

          <div class="timer-card-actions">
            <button
              v-if="timer.state === 'running'"
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="handlePause(timer.id)"
            >
              Pause
            </button>
            <button
              v-else
              type="button"
              class="btn btn-primary"
              :disabled="busy"
              @click="handleResume(timer.id)"
            >
              Fortsetzen
            </button>

            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="handleCompleteNow(timer.id)"
            >
              Fertig
            </button>

            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="handleCancel(timer.id)"
            >
              Abbrechen
            </button>

            <button
              type="button"
              class="btn btn-danger"
              :disabled="busy"
              @click="handleDelete(timer.id)"
            >
              Löschen
            </button>
          </div>
        </article>
      </div>
    </section>

    <!-- Abgebrochene Timer (falls vorhanden) -->
    <section
      v-if="cancelledTimers.length > 0"
      class="timers-list-section"
      aria-labelledby="timers-cancelled-heading"
    >
      <div class="timers-section-head">
        <h2 id="timers-cancelled-heading">Abgebrochene Timer ({{ cancelledTimers.length }})</h2>
      </div>

      <div class="timers-cancelled-list">
        <article
          v-for="timer in cancelledTimers"
          :key="timer.id"
          class="timer-cancelled-row"
        >
          <div class="timer-cancelled-info">
            <strong>{{ timer.title }}</strong>
            <span class="tabular-nums">Abgebrochen · Ursprünglich {{ formatDuration(timer.duration_ms) }}</span>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="handleDelete(timer.id)"
          >
            Entfernen
          </button>
        </article>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Recipe } from '../services/recipe-repository';
import {
  checkMealReminderPermission,
  requestMealReminderPermission,
} from '../services/meal-reminder-service';
import {
  formatTimerDuration,
  SharedTimerService,
} from '../services/shared-timer-service';
import type { SharedTimerRecord } from '../services/sync-types';

const props = defineProps<{
  recipes: ReadonlyArray<Recipe>;
  refreshToken?: number;
  prefillRecipeId?: string | null;
}>();

const emit = defineEmits<{
  (e: 'open-recipe', recipeId: string): void;
  (e: 'timers-changed'): void;
}>();

const timerService = SharedTimerService.getInstance();
const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const timers = ref<SharedTimerRecord[]>([]);
const nowTick = ref(Date.now());
const busy = ref(false);
const errorMessage = ref<string | null>(null);

const titleInput = ref('');
const selectedRecipeId = ref('');
const minutesInput = ref(15);
const secondsInput = ref(0);

const editingTimerId = ref<string | null>(null);
const editingTitle = ref('');

const notificationGranted = ref(true);
const exactAlarmGranted = ref(true);

let tickTimer: number | null = null;
let autoFinishCheckPending = false;

const sortedRecipes = computed(() =>
  [...props.recipes].sort((a, b) => a.name.localeCompare(b.name, 'de')),
);

const activeTimers = computed(() =>
  timers.value.filter(t => t.state === 'running' || t.state === 'paused'),
);

const completedTimers = computed(() =>
  timers.value.filter(t => t.state === 'completed'),
);

const cancelledTimers = computed(() =>
  timers.value.filter(t => t.state === 'cancelled'),
);

function recipeNameFor(recipeId: string | null): string | null {
  if (!recipeId) return null;
  const match = props.recipes.find(r => r.id === recipeId);
  return match?.name ?? null;
}

function remainingFor(timer: SharedTimerRecord): number {
  return timerService.computeRemainingMs(timer, nowTick.value);
}

function formatDuration(ms: number): string {
  return formatTimerDuration(ms);
}

function formatFinishClock(timer: SharedTimerRecord): string {
  const targetMs = timerService.computeEstimatedFinishMs(timer, nowTick.value);
  if (!targetMs) return '--:--';
  return new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(targetMs));
}

async function refreshPermissions(): Promise<void> {
  if (!isAndroid) return;
  const [notifState, exactOk] = await Promise.all([
    checkMealReminderPermission(),
    timerService.checkExactAlarmPermission(),
  ]);
  notificationGranted.value = notifState === 'granted';
  exactAlarmGranted.value = exactOk;
}

async function handleRequestNotifications(): Promise<void> {
  const next = await requestMealReminderPermission();
  notificationGranted.value = next === 'granted';
}

async function handleRequestExactAlarms(): Promise<void> {
  exactAlarmGranted.value = await timerService.requestExactAlarmPermission();
}

async function loadTimers(): Promise<void> {
  nowTick.value = Date.now();
  timers.value = await timerService.listTimers({
    includeFinished: true,
    nowMs: nowTick.value,
  });
}

function applyRecipePrefill(recipeId: string | null | undefined): void {
  if (!recipeId) return;
  const found = props.recipes.find(r => r.id === recipeId);
  if (!found) return;
  selectedRecipeId.value = found.id;
  titleInput.value = found.name;
  if (found.cooking_minutes > 0) {
    minutesInput.value = found.cooking_minutes;
    secondsInput.value = 0;
  }
}

function handleRecipeSelected(): void {
  if (!selectedRecipeId.value) return;
  const found = props.recipes.find(r => r.id === selectedRecipeId.value);
  if (!found) return;
  if (!titleInput.value.trim()) {
    titleInput.value = found.name;
  }
  if (found.cooking_minutes > 0 && minutesInput.value === 15 && secondsInput.value === 0) {
    minutesInput.value = found.cooking_minutes;
  }
}

async function handleQuickStart(minutes: number): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await timerService.createTimer({
      title: titleInput.value.trim() || `${minutes}-Minuten-Timer`,
      durationMinutes: minutes,
      durationSeconds: 0,
      recipeId: selectedRecipeId.value || null,
    });
    titleInput.value = '';
    selectedRecipeId.value = '';
    await loadTimers();
    emit('timers-changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    busy.value = false;
  }
}

async function handleCreateTimer(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    const linkedName = recipeNameFor(selectedRecipeId.value || null);
    await timerService.createTimer({
      title: titleInput.value.trim() || linkedName || 'Essens-Timer',
      durationMinutes: Number(minutesInput.value) || 0,
      durationSeconds: Number(secondsInput.value) || 0,
      recipeId: selectedRecipeId.value || null,
    });
    titleInput.value = '';
    selectedRecipeId.value = '';
    minutesInput.value = 15;
    secondsInput.value = 0;
    await loadTimers();
    emit('timers-changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    busy.value = false;
  }
}

function startRename(timer: SharedTimerRecord): void {
  editingTimerId.value = timer.id;
  editingTitle.value = timer.title;
}

function cancelRename(): void {
  editingTimerId.value = null;
  editingTitle.value = '';
}

async function saveRename(timerId: string): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await timerService.renameTimer(timerId, editingTitle.value);
    editingTimerId.value = null;
    editingTitle.value = '';
    await loadTimers();
    emit('timers-changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht umbenannt werden.';
  } finally {
    busy.value = false;
  }
}

async function handlePause(timerId: string): Promise<void> {
  busy.value = true;
  try {
    await timerService.pauseTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    busy.value = false;
  }
}

async function handleResume(timerId: string): Promise<void> {
  busy.value = true;
  try {
    await timerService.resumeTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    busy.value = false;
  }
}

async function handleCompleteNow(timerId: string): Promise<void> {
  busy.value = true;
  try {
    await timerService.completeTimer(timerId, { source: 'manual' });
    await loadTimers();
    emit('timers-changed');
  } finally {
    busy.value = false;
  }
}

async function handleCancel(timerId: string): Promise<void> {
  busy.value = true;
  try {
    await timerService.cancelTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    busy.value = false;
  }
}

async function handleDelete(timerId: string): Promise<void> {
  busy.value = true;
  try {
    await timerService.deleteTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    busy.value = false;
  }
}

watch(
  () => props.refreshToken,
  () => {
    void loadTimers();
    void refreshPermissions();
  },
);

watch(
  () => props.prefillRecipeId,
  newId => {
    applyRecipePrefill(newId);
  },
  { immediate: true },
);

onMounted(() => {
  void loadTimers();
  void refreshPermissions();
  tickTimer = window.setInterval(() => {
    const now = Date.now();
    nowTick.value = now;
    const anyExpired = timers.value.some(
      t => t.state === 'running' && timerService.computeRemainingMs(t, now) === 0,
    );
    if (anyExpired && !autoFinishCheckPending) {
      autoFinishCheckPending = true;
      void loadTimers()
        .then(() => emit('timers-changed'))
        .finally(() => {
          autoFinishCheckPending = false;
        });
    }
  }, 1000);
});

onUnmounted(() => {
  if (tickTimer !== null) {
    window.clearInterval(tickTimer);
    tickTimer = null;
  }
});
</script>

<style scoped>
.timers-view {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.timers-permission-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
}

.timers-permission-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.timers-permission-row strong {
  display: block;
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.timers-permission-row p {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.timers-done-banner-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.timers-done-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 2px solid var(--color-accent);
  background: var(--color-accent-soft);
  box-shadow: var(--shadow-card);
}

.timers-done-eyebrow {
  display: inline-block;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-accent-text);
}

.timers-done-copy h2 {
  margin-top: 2px;
  font-size: var(--text-xl);
  color: var(--color-text-primary);
}

.timers-done-copy p {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.timers-done-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.timers-create-card,
.timers-list-section {
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.timers-section-head h2 {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
}

.timers-section-head p {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.timers-presets {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.timers-create-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.timers-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.timers-field label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.timers-field input,
.timers-field select {
  width: 100%;
  min-height: var(--touch-min);
  padding: 0 var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.timers-duration-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.timers-error {
  font-size: var(--text-sm);
  color: var(--color-danger);
}

.timers-submit-btn {
  width: 100%;
  min-height: var(--touch-comfortable);
}

.timers-empty-state {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.timers-cards-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.timer-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.timer-card.is-paused {
  border-style: dashed;
}

.timer-card.is-expiring {
  border-color: var(--color-accent-border);
}

.timer-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.timer-card-title-block {
  flex: 1;
  min-width: 0;
}

.timer-card-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.timer-card-title-row h3 {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.timer-rename-trigger {
  min-height: 36px;
  padding: 4px 10px;
}

.timer-rename-form {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.timer-rename-form input {
  flex: 1 1 180px;
  min-height: var(--touch-min);
  padding: 0 var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.timer-recipe-link {
  margin-top: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 600;
  text-align: left;
  text-decoration: underline;
}

.timer-status-label {
  flex: 0 0 auto;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.timer-card-clock-block {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) 0;
  border-top: 1px solid var(--color-border-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
}

.timer-card-countdown {
  font-size: clamp(1.85rem, 5vw, 2.5rem);
  line-height: 1.1;
  color: var(--color-primary-text);
}

.timer-card-meta {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.timer-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.timer-card-actions .btn {
  flex: 1 1 110px;
}

.timers-cancelled-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.timer-cancelled-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.timer-cancelled-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.timer-cancelled-info span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}
</style>
