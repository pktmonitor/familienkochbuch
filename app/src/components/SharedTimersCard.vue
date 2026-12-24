<template>
  <section
    v-if="!hideWhenEmpty || visibleTimers.length > 0"
    class="shared-timers-card"
    aria-label="Gemeinsame Essens-Timer"
  >
    <div class="shared-timers-header">
      <div>
        <h3>Essens-Timer</h3>
        <p>Laufen auch ohne WLAN weiter und werden im lokalen WLAN geteilt.</p>
      </div>
      <div class="shared-timers-header-actions">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="showNewForm = !showNewForm"
        >
          {{ showNewForm ? 'Schließen' : '+ Timer' }}
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="emit('open-timers')"
        >
          Alle Timer ›
        </button>
      </div>
    </div>

    <!-- Schnellstart-Presets -->
    <div class="shared-timers-presets">
      <button
        v-for="mins in [5, 10, 15, 30]"
        :key="mins"
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="busy"
        @click="startQuickTimer(mins)"
      >
        + {{ mins }} Min
      </button>
    </div>

    <form v-if="showNewForm" class="shared-timer-form" @submit.prevent="createCustomTimer">
      <input
        v-model="titleInput"
        type="text"
        placeholder="z. B. Kartoffeln oder Backofen"
        maxlength="60"
        aria-label="Timer-Bezeichnung"
      />
      <input
        v-model.number="minutesInput"
        type="number"
        min="0"
        max="1440"
        step="1"
        aria-label="Minuten"
        placeholder="Min"
      />
      <input
        v-model.number="secondsInput"
        type="number"
        min="0"
        max="59"
        step="1"
        aria-label="Sekunden"
        placeholder="Sek"
      />
      <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">
        Starten
      </button>
    </form>

    <p v-if="errorMessage" class="shared-timer-error" role="alert">
      {{ errorMessage }}
    </p>

    <div v-if="visibleTimers.length > 0" class="shared-timers-list">
      <article
        v-for="timer in visibleTimers"
        :key="timer.id"
        class="shared-timer-row"
        :class="{
          'is-paused': timer.state === 'paused',
          'is-done': timer.state === 'completed' || remainingFor(timer) === 0,
        }"
      >
        <div class="shared-timer-info">
          <strong>{{ timer.title }}</strong>
          <span class="shared-timer-state tabular-nums">
            <template v-if="timer.state === 'completed' || remainingFor(timer) === 0">
              Essen ist fertig!
            </template>
            <template v-else-if="timer.state === 'paused'">
              Pausiert
            </template>
            <template v-else>
              Läuft · fertig ca. {{ formatFinishClock(timer) }} Uhr
            </template>
          </span>
        </div>

        <strong class="shared-timer-clock tabular-nums">
          {{
            timer.state === 'completed' || remainingFor(timer) === 0
              ? 'Fertig!'
              : formatClock(remainingFor(timer))
          }}
        </strong>

        <div class="shared-timer-actions">
          <button
            v-if="timer.state === 'running' && remainingFor(timer) > 0"
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="handlePause(timer.id)"
          >
            Pause
          </button>
          <button
            v-else-if="timer.state === 'paused'"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="handleResume(timer.id)"
          >
            Weiter
          </button>
          <button
            v-if="timer.state === 'completed' || remainingFor(timer) === 0"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="handleDelete(timer.id)"
          >
            Erledigt
          </button>
          <button
            v-else
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="handleCancel(timer.id)"
          >
            Abbrechen
          </button>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { formatTimerDuration, SharedTimerService } from '../services/shared-timer-service';
import type { SharedTimerRecord } from '../services/sync-types';

const props = withDefaults(
  defineProps<{
    refreshToken?: number;
    hideWhenEmpty?: boolean;
  }>(),
  {
    hideWhenEmpty: false,
  },
);

const emit = defineEmits<{
  (e: 'open-timers'): void;
  (e: 'timers-changed'): void;
}>();

const timerService = SharedTimerService.getInstance();

const timers = ref<SharedTimerRecord[]>([]);
const nowTick = ref(Date.now());
const busy = ref(false);
const showNewForm = ref(false);
const titleInput = ref('');
const minutesInput = ref(12);
const secondsInput = ref(0);
const errorMessage = ref<string | null>(null);

let tickTimer: number | null = null;
let autoFinishCheckPending = false;

const visibleTimers = computed(() =>
  timers.value.filter(t => t.state === 'running' || t.state === 'paused' || t.state === 'completed'),
);

async function loadTimers(): Promise<void> {
  nowTick.value = Date.now();
  timers.value = await timerService.listTimers({ includeFinished: true, nowMs: nowTick.value });
}

function remainingFor(timer: SharedTimerRecord): number {
  return timerService.computeRemainingMs(timer, nowTick.value);
}

function formatClock(ms: number): string {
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

async function startQuickTimer(minutes: number): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await timerService.createTimer({
      title: `${minutes}-Minuten-Timer`,
      durationMinutes: minutes,
    });
    await loadTimers();
    emit('timers-changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    busy.value = false;
  }
}

async function createCustomTimer(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await timerService.createTimer({
      title: titleInput.value.trim() || 'Essens-Timer',
      durationMinutes: Number(minutesInput.value) || 0,
      durationSeconds: Number(secondsInput.value) || 0,
    });
    titleInput.value = '';
    minutesInput.value = 12;
    secondsInput.value = 0;
    showNewForm.value = false;
    await loadTimers();
    emit('timers-changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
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
  },
);

onMounted(() => {
  void loadTimers();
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
.shared-timers-card {
  margin-top: var(--space-4);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shared-timers-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.shared-timers-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shared-timers-header h3 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.shared-timers-header p {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.shared-timers-presets {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shared-timer-form {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shared-timer-form input[type='text'] {
  flex: 1 1 150px;
  min-height: var(--touch-min);
  padding: 0 var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
}

.shared-timer-form input[type='number'] {
  width: 72px;
  min-height: var(--touch-min);
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
}

.shared-timer-error {
  font-size: var(--text-sm);
  color: var(--color-danger);
}

.shared-timers-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shared-timer-row {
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

.shared-timer-row.is-done {
  border-color: var(--color-accent-border);
  background: var(--color-accent-soft);
}

.shared-timer-info {
  flex: 1 1 140px;
  display: flex;
  flex-direction: column;
}

.shared-timer-state {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.shared-timer-clock {
  font-size: var(--text-lg);
  color: var(--color-primary-text);
  min-width: 72px;
  text-align: center;
}

.shared-timer-actions {
  display: flex;
  gap: var(--space-2);
}
</style>
