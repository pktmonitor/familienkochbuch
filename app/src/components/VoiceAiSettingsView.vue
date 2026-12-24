<template>
  <section class="voice-settings-view" aria-label="Lokale Sprachsteuerung und lokale KI">
    <div class="voice-card">
      <div class="voice-card-header">
        <div>
          <h2>Lokale Sprachsteuerung (optional)</h2>
          <p>
            Das Familienkochbuch funktioniert vollständig ohne KI und ohne Mikrofon.
            Wenn aktiviert, werden Spracheingaben ausschließlich lokal verarbeitet — ohne Cloud-KI
            und ohne Speicherung von Sprachaufnahmen.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-primary"
          @click="emit('open-assistant')"
        >
          Eingabe öffnen
        </button>
      </div>

      <label class="voice-toggle-row">
        <input
          type="checkbox"
          :checked="settings.enabled"
          @change="updateField('enabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>
          <strong>Sprachsteuerung aktivieren</strong>
          <small>Zeigt den Mikrofon-Einstieg in der App (standardmäßig deaktiviert).</small>
        </span>
      </label>

      <label class="voice-toggle-row">
        <input
          type="checkbox"
          :checked="settings.showMicShortcut"
          :disabled="!settings.enabled"
          @change="updateField('showMicShortcut', ($event.target as HTMLInputElement).checked)"
        />
        <span>
          <strong>Mikrofon-Symbol im Kopf und Kochmodus anzeigen</strong>
          <small>Nur während aktiver Nutzung, keine dauerhafte Hintergrundaufnahme.</small>
        </span>
      </label>

      <div class="voice-select-row">
        <label for="voice-engine-select">Bevorzugte lokale Eingabemethode</label>
        <select
          id="voice-engine-select"
          :value="settings.preferredSpeechEngine"
          @change="updateEngine(($event.target as HTMLSelectElement).value)"
        >
          <option value="android-on-device">Android On-Device Spracherkennung (API 31+)</option>
          <option value="text-only">Nur Texteingabe (Mikrofon nie anfordern)</option>
          <option value="whisper-cpp" disabled>whisper.cpp (in diesem Build nicht gebündelt)</option>
        </select>
      </div>

      <div class="voice-privacy-note">
        <strong>Datenschutz-Regeln:</strong>
        <ul>
          <li>Kein stillschweigendes Ausweichen auf Cloud-Spracherkennung.</li>
          <li>Mikrofonaufnahme ausschließlich während aktiver Benutzereingabe.</li>
          <li>Keine dauerhafte Speicherung von Audiodateien.</li>
          <li>Vorschau &amp; ausdrückliche Bestätigung vor jeder Änderung in Vorrat, Einkaufsliste oder Timer.</li>
          <li>Direkte Nutzung der bestehenden Einkaufsliste (keine parallele Datenbank).</li>
        </ul>
      </div>
    </div>

    <!-- Live-Geräteprüfung -->
    <div class="voice-card">
      <div class="voice-card-header">
        <h2>Geräteprüfung</h2>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="checking"
          @click="refreshCapabilities"
        >
          {{ checking ? 'Prüfe …' : 'Erneut prüfen' }}
        </button>
      </div>

      <dl v-if="capabilities" class="voice-spec-grid">
        <div>
          <dt>Plattform</dt>
          <dd>{{ capabilities.platform === 'android' ? `Android (API ${capabilities.sdkInt})` : 'Web-Vorschau' }}</dd>
        </div>
        <div>
          <dt>Android On-Device Speech</dt>
          <dd>
            {{
              capabilities.onDeviceSpeechAvailable
                ? 'Verfügbar (lokal)'
                : capabilities.supportsOnDeviceSpeechApi
                  ? 'Nicht verfügbar / Sprachpaket fehlt'
                  : 'Nicht verfügbar (API 31+ erforderlich)'
            }}
          </dd>
        </div>
        <div>
          <dt>Mikrofon-Berechtigung</dt>
          <dd>{{ permissionLabel }}</dd>
        </div>
        <div>
          <dt>Cloud-Fallback</dt>
          <dd>Dauerhaft blockiert</dd>
        </div>
        <div v-if="capabilities.totalRamMb > 0">
          <dt>Arbeitsspeicher (RAM)</dt>
          <dd class="tabular-nums">{{ capabilities.totalRamMb }} MB</dd>
        </div>
        <div v-if="capabilities.freeStorageMb > 0">
          <dt>Freier Speicher</dt>
          <dd class="tabular-nums">{{ capabilities.freeStorageMb }} MB</dd>
        </div>
        <div>
          <dt>LiteRT-LM Einschätzung</dt>
          <dd>
            {{
              capabilities.platform === 'web'
                ? 'Auf Android-Gerät prüfen'
                : capabilities.estimatedLiteRtLmSuitable
                  ? 'Hardware-Rahmen erfüllt (nicht installiert)'
                  : 'Nur deterministische Befehle empfohlen'
            }}
          </dd>
        </div>
        <div>
          <dt>whisper.cpp / LiteRT-LM im APK</dt>
          <dd>Nicht gebündelt (optional, APK bleibt klein)</dd>
        </div>
      </dl>

      <div
        v-if="capabilities?.platform === 'android' && capabilities.microphonePermission !== 'granted'"
        class="voice-card-actions"
      >
        <button
          type="button"
          class="btn btn-secondary"
          @click="requestMic"
        >
          Mikrofonberechtigung jetzt prüfen
        </button>
      </div>
    </div>

    <!-- Bewertete lokale Engines -->
    <div class="voice-card">
      <h2>Geprüfte lokale Sprach- &amp; KI-Bausteine</h2>
      <div class="voice-engine-list">
        <article
          v-for="spec in LOCAL_AI_ENGINE_EVALUATION"
          :key="spec.id"
          class="voice-engine-item"
        >
          <div class="voice-engine-top">
            <h3>{{ spec.name }}</h3>
            <span class="status-badge status-badge-muted">{{ spec.statusLabel }}</span>
          </div>
          <dl class="voice-engine-details">
            <div><dt>Modell-/Speicherbedarf:</dt><dd>{{ spec.diskSizeLabel }}</dd></div>
            <div><dt>Arbeitsspeicher:</dt><dd>{{ spec.ramRequirementLabel }}</dd></div>
            <div><dt>Beschleunigung:</dt><dd>{{ spec.accelerationLabel }}</dd></div>
            <div><dt>Lizenz:</dt><dd>{{ spec.licenseLabel }}</dd></div>
          </dl>
          <p class="voice-engine-note">{{ spec.notes }}</p>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  getLocalVoiceCapabilities,
  requestLocalMicrophonePermission,
} from '../services/local-voice-plugin';
import { LOCAL_AI_ENGINE_EVALUATION } from '../services/local-voice-service';
import type {
  LocalVoiceCapabilities,
  LocalVoiceSettings,
  SpeechEnginePreference,
} from '../services/local-voice-types';

const props = defineProps<{
  settings: LocalVoiceSettings;
}>();

const emit = defineEmits<{
  (e: 'update-settings', next: LocalVoiceSettings): void;
  (e: 'open-assistant'): void;
}>();

const capabilities = ref<LocalVoiceCapabilities | null>(null);
const checking = ref(false);

const permissionLabel = computed(() => {
  switch (capabilities.value?.microphonePermission) {
    case 'granted':
      return 'Erteilt';
    case 'denied':
      return 'Verweigert';
    case 'prompt':
      return 'Noch nicht angefragt';
    default:
      return 'Nicht verfügbar';
  }
});

async function refreshCapabilities(): Promise<void> {
  checking.value = true;
  try {
    capabilities.value = await getLocalVoiceCapabilities();
  } finally {
    checking.value = false;
  }
}

async function requestMic(): Promise<void> {
  await requestLocalMicrophonePermission();
  await refreshCapabilities();
}

function updateField<K extends keyof LocalVoiceSettings>(
  key: K,
  value: LocalVoiceSettings[K],
): void {
  emit('update-settings', {
    ...props.settings,
    [key]: value,
  });
}

function updateEngine(raw: string): void {
  const engine: SpeechEnginePreference =
    raw === 'text-only' ? 'text-only' : 'android-on-device';
  updateField('preferredSpeechEngine', engine);
}

onMounted(() => {
  void refreshCapabilities();
});
</script>

<style scoped>
.voice-settings-view {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.voice-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.voice-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.voice-card h2 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.voice-card-header p {
  margin-top: 4px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  max-width: 52ch;
}

.voice-toggle-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.voice-toggle-row input[type='checkbox'] {
  width: 20px;
  height: 20px;
  margin-top: 2px;
  flex-shrink: 0;
}

.voice-toggle-row span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.voice-toggle-row small {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-select-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.voice-select-row label {
  font-size: var(--text-sm);
  font-weight: 600;
}

.voice-select-row select {
  min-height: 44px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.voice-privacy-note {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-privacy-note ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}

.voice-spec-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: var(--space-3);
  margin: 0;
}

.voice-spec-grid dt {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-muted);
}

.voice-spec-grid dd {
  margin: 2px 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-card-actions {
  display: flex;
  justify-content: flex-start;
}

.voice-engine-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.voice-engine-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.voice-engine-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.voice-engine-top h3 {
  font-size: var(--text-base);
  color: var(--color-text-primary);
}

.voice-engine-details {
  display: grid;
  gap: 4px;
  margin: 0;
  font-size: var(--text-xs);
}

.voice-engine-details > div {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.voice-engine-details dt {
  font-weight: 700;
  color: var(--color-text-muted);
}

.voice-engine-details dd {
  margin: 0;
  color: var(--color-text-primary);
}

.voice-engine-note {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}
</style>
