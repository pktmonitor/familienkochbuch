<template>
  <section class="voice-settings-view" aria-label="Lokale Sprachsteuerung und lokale KI">
    <!-- Lokales KI-Modell & Verwaltung (Phase 24C) -->
    <div class="voice-card" data-testid="local-llm-manager-card">
      <div class="voice-card-header">
        <div>
          <h2>Lokales KI-Modell &amp; Verwaltung</h2>
          <p>
            Optionales Offline-Sprachmodell auf dem Gerät ({{ DEFAULT_LOCAL_LLM_METADATA.runtimeName }}
            {{ DEFAULT_LOCAL_LLM_METADATA.runtimeVersion }}). Nach einmaligem, ausdrücklich bestätigtem
            Download läuft die gesamte Verarbeitung lokal ohne Internet und ohne Cloud-API.
          </p>
        </div>
        <span :class="['status-badge', modelStatusBadgeClass]" data-testid="llm-status-badge">
          {{ modelStatusLabel }}
        </span>
      </div>

      <dl class="voice-spec-grid" data-testid="llm-status-overview">
        <div>
          <dt>Lokale KI</dt>
          <dd>
            <span
              class="status-badge voice-inline-badge"
              :class="settings.enabled ? 'status-badge-success' : 'status-badge-muted'"
              data-testid="llm-enabled-state"
            >
              {{ settings.enabled ? 'Aktiviert' : 'Deaktiviert' }}
            </span>
          </dd>
        </div>
        <div>
          <dt>Modellname</dt>
          <dd>{{ llmStatus.modelName }}</dd>
        </div>
        <div>
          <dt>Modellversion</dt>
          <dd>v{{ llmStatus.modelVersion }} ({{ llmStatus.quantization }})</dd>
        </div>
        <div>
          <dt>Modellgröße</dt>
          <dd class="tabular-nums">
            {{ formatBytesDe(llmStatus.expectedSizeBytes) }}
            <span v-if="llmStatus.modelInstalled" class="voice-muted-inline">
              (installiert: {{ formatBytesDe(llmStatus.modelFileSizeBytes) }})
            </span>
          </dd>
        </div>
        <div>
          <dt>Modellstatus</dt>
          <dd>{{ modelStatusLabel }}</dd>
        </div>
        <div>
          <dt>Offline-Verfügbarkeit</dt>
          <dd data-testid="llm-offline-availability">{{ offlineAvailabilityLabel }}</dd>
        </div>
        <div>
          <dt>Downloadfortschritt</dt>
          <dd class="tabular-nums" data-testid="llm-download-progress-summary">{{ downloadProgressSummary }}</dd>
        </div>
        <div>
          <dt>Letzter Modelltest</dt>
          <dd data-testid="llm-last-test-summary">
            <template v-if="lastTestTimestamp">
              {{ formatDateTimeDe(lastTestTimestamp) }}
              <span v-if="lastTestDetail" class="voice-muted-inline">
                – {{ lastTestDetail }}
              </span>
            </template>
            <template v-else>Noch nicht getestet</template>
          </dd>
        </div>
        <div>
          <dt>Speicherverbrauch</dt>
          <dd class="tabular-nums" data-testid="llm-storage-usage">
            {{ formatBytesDe(llmStatus.totalModelStorageBytes) }}
            <span v-if="llmStatus.cacheSizeBytes > 0" class="voice-muted-inline">
              (inkl. {{ formatBytesDe(llmStatus.cacheSizeBytes) }} Cache)
            </span>
          </dd>
        </div>
        <div>
          <dt>Speicherort</dt>
          <dd>
            {{
              llmStatus.modelStorageScope === 'app-private'
                ? 'Privater App-Speicher (ohne Backup/Cloud)'
                : 'Nur auf Android-Gerät (arm64-v8a)'
            }}
          </dd>
        </div>
        <div>
          <dt>Hardware &amp; Android</dt>
          <dd>
            <template v-if="llmStatus.platform === 'android'">
              {{ llmStatus.isArm64 ? 'arm64-v8a' : 'nicht kompatibel' }},
              {{ llmStatus.totalRamMb > 0 ? `${llmStatus.totalRamMb} MB RAM` : 'RAM unbekannt' }}
              <template v-if="llmStatus.freeStorageMb > 0">
                · {{ llmStatus.freeStorageMb }} MB frei
              </template>
            </template>
            <template v-else>Web-Vorschau (Android erforderlich)</template>
          </dd>
        </div>
      </dl>

      <!-- WLAN-Standardeinstellung -->
      <label class="voice-toggle-row">
        <input
          v-model="wifiOnly"
          type="checkbox"
          data-testid="llm-wifi-only-toggle"
        />
        <span>
          <strong>Download nur über WLAN (Standard)</strong>
          <small>
            Verhindert hohen Mobilfunkverbrauch ({{ formatBytesDe(llmStatus.expectedSizeBytes) }}).
            <template v-if="llmStatus.platform === 'android'">
              Aktueller Status: {{ llmStatus.wifiConnected ? 'WLAN verbunden' : 'Kein WLAN aktiv' }}.
            </template>
          </small>
        </span>
      </label>

      <!-- Fortschrittsanzeige während Download / Verifizierung / Pause -->
      <div
        v-if="showProgressPanel"
        class="voice-progress-box"
        data-testid="llm-download-progress"
      >
        <div class="voice-progress-header">
          <strong>{{ progressHeadline }}</strong>
          <span class="tabular-nums">{{ progressPercentLabel }}</span>
        </div>
        <div
          class="voice-progress-track"
          role="progressbar"
          :aria-valuenow="Math.round(effectivePercent)"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div
            class="voice-progress-fill"
            :style="{ width: `${effectivePercent}%` }"
          />
        </div>
        <div class="voice-progress-meta tabular-nums">
          <span>
            {{ formatBytesDe(effectiveDownloadedBytes) }} / {{ formatBytesDe(llmStatus.expectedSizeBytes) }}
          </span>
          <span v-if="isDownloading && downloadSpeedBps > 0">
            {{ formatBytesDe(downloadSpeedBps) }}/s
          </span>
        </div>
      </div>

      <!-- Hinweis / Fehlerbox -->
      <div
        v-if="activeNoticeMessage"
        :class="['voice-alert', activeNoticeKind === 'error' ? 'voice-alert-error' : activeNoticeKind === 'success' ? 'voice-alert-success' : 'voice-alert-info']"
        role="status"
        data-testid="llm-manager-notice"
      >
        {{ activeNoticeMessage }}
      </div>

      <!-- Inline-Testergebnis -->
      <div
        v-if="testResult"
        :class="['voice-alert', testResult.ok ? 'voice-alert-success' : 'voice-alert-error']"
        data-testid="llm-test-result"
      >
        <template v-if="testResult.ok">
          <strong>Offline-Test erfolgreich ({{ testResult.durationMs }} ms, {{ testResult.backend?.toUpperCase() || 'CPU' }}):</strong>
          {{ testResult.responseText }}
        </template>
        <template v-else>
          <strong>Offline-Test fehlgeschlagen:</strong>
          {{ testResult.errorMessage || 'Das Modell konnte keine Antwort erzeugen.' }}
        </template>
      </div>

      <!-- Hinweis zur Web-Vorschau -->
      <p v-if="llmStatus.platform === 'web'" class="voice-inline-hint">
        In der Browser-Vorschau kann die native Android-Modelldatei nicht heruntergeladen oder ausgeführt werden.
        Du kannst dir den Aktivierungsdialog mit allen Modell-, Lizenz- und Prüfsummendetails dennoch ansehen.
      </p>

      <!-- Aktionsleiste -->
      <div class="voice-card-actions voice-actions-wrap">
        <button
          v-if="!llmStatus.modelInstalled && !isBusyDownload"
          type="button"
          class="btn btn-primary"
          data-testid="llm-activate-btn"
          @click="openActivationDialog"
        >
          Lokale KI aktivieren
        </button>

        <button
          v-if="canResumeDownload"
          type="button"
          class="btn btn-secondary"
          :disabled="isBusyDownload || isActionRunning"
          data-testid="llm-resume-btn"
          @click="startDownload(false)"
        >
          Download fortsetzen
        </button>

        <button
          v-if="isDownloading"
          type="button"
          class="btn btn-secondary"
          :disabled="isActionRunning"
          data-testid="llm-cancel-btn"
          @click="cancelCurrentDownload"
        >
          Download abbrechen
        </button>

        <button
          v-if="canInstallPartial"
          type="button"
          class="btn btn-primary"
          :disabled="isBusyDownload || isActionRunning"
          data-testid="llm-install-btn"
          @click="installDownloadedModel"
        >
          Modell installieren
        </button>

        <button
          v-if="llmStatus.modelInstalled"
          type="button"
          class="btn btn-primary"
          :disabled="isTesting || isActionRunning || !llmStatus.isCompatible"
          data-testid="llm-test-btn"
          @click="runModelTest"
        >
          {{ isTesting ? 'Teste Modell …' : 'Modell testen' }}
        </button>

        <button
          v-if="llmStatus.modelInstalled || llmStatus.modelFileCorrupt || llmStatus.downloadState === 'error'"
          type="button"
          class="btn btn-secondary"
          :disabled="isBusyDownload || isActionRunning"
          data-testid="llm-redownload-btn"
          @click="redownloadConfirmOpen = true"
        >
          Modell erneut herunterladen
        </button>

        <button
          v-if="llmStatus.modelInstalled || llmStatus.partialFileExists || llmStatus.modelFileCorrupt || llmStatus.totalModelStorageBytes > 0"
          type="button"
          class="btn btn-danger"
          :disabled="isActionRunning"
          data-testid="llm-delete-btn"
          @click="deleteConfirmOpen = true"
        >
          Modell löschen
        </button>
      </div>
    </div>

    <!-- Optionale lokale Sprachsteuerung -->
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

      <label class="voice-toggle-row">
        <input
          type="checkbox"
          :checked="settings.ttsEnabled"
          data-testid="voice-tts-toggle"
          @change="updateField('ttsEnabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>
          <strong>Lokale Sprachausgabe (Offline-TTS) aktivieren</strong>
          <small>
            Antworten können auf Wunsch vorgelesen werden. Verwendet ausschließlich nachweislich lokal installierte Offline-Stimmen (keine Cloud-Sprachsynthese).
          </small>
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
          <dt>Deutsches Offline-Sprachpaket</dt>
          <dd>{{ germanPackLabel }}</dd>
        </div>
        <div>
          <dt>Lokale Sprachausgabe (Offline-TTS)</dt>
          <dd>
            {{
              capabilities.offlineTtsAvailable
                ? `Verfügbar (${capabilities.offlineTtsVoiceName || capabilities.offlineTtsVoiceLocale || 'de-DE'})`
                : 'Keine nachweislich offline verfügbare deutsche Stimme'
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
          <dt>LiteRT-LM Runtime</dt>
          <dd>
            {{
              llmStatus.platform === 'web'
                ? 'Nur auf Android-Gerät aktiv'
                : llmStatus.modelInstalled
                  ? `Modell installiert (${modelStatusLabel})`
                  : llmStatus.isCompatible
                    ? 'Bereit für optionalen Modell-Download'
                    : 'Hardware-Rahmen nicht erfüllt'
            }}
          </dd>
        </div>
        <div>
          <dt>Modell im APK</dt>
          <dd>Nicht gebündelt (optionaler Download im App-Speicher)</dd>
        </div>
      </dl>

      <div
        v-if="(capabilities?.platform === 'android' && capabilities.microphonePermission !== 'granted') || (settings.ttsEnabled && capabilities?.offlineTtsAvailable)"
        class="voice-card-actions voice-actions-wrap"
      >
        <button
          v-if="capabilities?.platform === 'android' && capabilities.microphonePermission !== 'granted'"
          type="button"
          class="btn btn-secondary"
          @click="requestMic"
        >
          Mikrofonberechtigung jetzt prüfen
        </button>
        <button
          v-if="settings.ttsEnabled && capabilities?.offlineTtsAvailable"
          type="button"
          class="btn btn-secondary"
          @click="testOfflineTts"
        >
          Offline-Stimme testen
        </button>
      </div>
      <div v-if="ttsTestMessage" class="voice-alert voice-alert-error" role="status">
        {{ ttsTestMessage }}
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

    <!-- Aktivierungsdialog (Erstmalige ausdrückliche Bestätigung) -->
    <div
      v-if="activationDialogOpen"
      class="voice-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="llm-activation-title"
      data-testid="llm-activation-dialog"
      @click.self="activationDialogOpen = false"
    >
      <div class="voice-modal">
        <div class="voice-modal-header">
          <h3 id="llm-activation-title">Lokale KI aktivieren</h3>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            aria-label="Dialog schließen"
            @click="activationDialogOpen = false"
          >
            Schließen
          </button>
        </div>

        <p class="voice-modal-intro">
          Das Sprachmodell wird einmalig direkt von der offiziellen Quelle in den privaten
          App-Speicher heruntergeladen. Es startet erst nach deiner ausdrücklichen Bestätigung.
        </p>

        <dl class="voice-modal-specs">
          <div>
            <dt>Modellname</dt>
            <dd>{{ llmStatus.modelName }}</dd>
          </div>
          <div>
            <dt>Modellversion</dt>
            <dd>v{{ llmStatus.modelVersion }} ({{ llmStatus.quantization }})</dd>
          </div>
          <div>
            <dt>Modellgröße</dt>
            <dd class="tabular-nums">{{ formatBytesDe(llmStatus.expectedSizeBytes) }} ({{ llmStatus.expectedSizeBytes.toLocaleString('de-DE') }} B)</dd>
          </div>
          <div>
            <dt>Benötigter freier Speicher</dt>
            <dd>{{ DEFAULT_LOCAL_LLM_METADATA.requiredFreeStorageLabel }}</dd>
          </div>
          <div>
            <dt>Unterstützte Android-Versionen</dt>
            <dd>{{ llmStatus.minAndroidLabel }}</dd>
          </div>
          <div>
            <dt>Hardwareanforderungen</dt>
            <dd>{{ DEFAULT_LOCAL_LLM_METADATA.hardwareLabel }}</dd>
          </div>
          <div>
            <dt>Lizenzinformationen</dt>
            <dd>{{ llmStatus.modelLicense }}</dd>
          </div>
          <div>
            <dt>Offizielle Quelle (HTTPS)</dt>
            <dd class="voice-break-all">{{ llmStatus.modelSourceUrl }}</dd>
          </div>
          <div>
            <dt>SHA-256-Prüfsumme</dt>
            <dd class="voice-mono voice-break-all">{{ llmStatus.expectedSha256 }}</dd>
          </div>
        </dl>

        <div class="voice-privacy-note">
          <strong>Vollständig lokale Verarbeitung &amp; Downloadbedingungen:</strong>
          <ul>
            <li>Nach erfolgreichem Download funktioniert die KI auch komplett offline.</li>
            <li>Keine Prompts, Sprachaufnahmen, Rezepte oder Familiendaten werden übertragen.</li>
            <li>Der Download wird per HTTPS durchgeführt; Dateigröße und SHA-256 werden vor der Installation geprüft.</li>
            <li>Fehlerhafte oder unvollständige Dateien werden niemals als installiert markiert.</li>
            <li>Speicherung ausschließlich im privaten App-Speicher (nicht in Downloads, SQLCipher oder Backups).</li>
          </ul>
        </div>

        <label class="voice-toggle-row">
          <input v-model="wifiOnly" type="checkbox" />
          <span>
            <strong>Nur über WLAN herunterladen</strong>
            <small>Empfohlen, um mobile Daten zu schonen.</small>
          </span>
        </label>

        <div class="voice-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            @click="activationDialogOpen = false"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="llmStatus.platform !== 'android' || isBusyDownload"
            data-testid="llm-confirm-download-btn"
            @click="confirmAndStartDownload"
          >
            Zustimmen &amp; herunterladen
          </button>
        </div>
      </div>
    </div>

    <!-- Bestätigungsdialog: Modell löschen -->
    <div
      v-if="deleteConfirmOpen"
      class="voice-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="llm-delete-title"
      data-testid="llm-delete-dialog"
      @click.self="deleteConfirmOpen = false"
    >
      <div class="voice-modal voice-modal-sm">
        <div class="voice-modal-header">
          <h3 id="llm-delete-title">Lokales KI-Modell löschen?</h3>
        </div>
        <p class="voice-modal-intro">
          Die Modelldatei, eventuelle Teildownloads, das Prüfmanifest und der Modell-Cache
          ({{ formatBytesDe(llmStatus.totalModelStorageBytes) }}) werden vollständig entfernt.
          Deine Rezepte, Vorräte und Einkaufslisten bleiben unberührt.
        </p>
        <div class="voice-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            @click="deleteConfirmOpen = false"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger"
            :disabled="isActionRunning"
            data-testid="llm-confirm-delete-btn"
            @click="confirmDeleteModel"
          >
            Endgültig löschen
          </button>
        </div>
      </div>
    </div>

    <!-- Bestätigungsdialog: Erneut herunterladen -->
    <div
      v-if="redownloadConfirmOpen"
      class="voice-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="llm-redownload-title"
      data-testid="llm-redownload-dialog"
      @click.self="redownloadConfirmOpen = false"
    >
      <div class="voice-modal voice-modal-sm">
        <div class="voice-modal-header">
          <h3 id="llm-redownload-title">Modell erneut herunterladen?</h3>
        </div>
        <p class="voice-modal-intro">
          Die vorhandene Modelldatei wird entfernt und {{ llmStatus.modelName }}
          ({{ formatBytesDe(llmStatus.expectedSizeBytes) }}) wird erneut über HTTPS heruntergeladen
          und per SHA-256 überprüft.
        </p>
        <div class="voice-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            @click="redownloadConfirmOpen = false"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="llmStatus.platform !== 'android' || isBusyDownload"
            data-testid="llm-confirm-redownload-btn"
            @click="confirmRedownload"
          >
            Erneut herunterladen
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import {
  DEFAULT_LOCAL_LLM_METADATA,
  computeDownloadPercent,
  createWebFallbackLlmStatus,
  formatBytesDe,
  type LocalLlmDownloadProgressEvent,
  type LocalLlmRuntimeStatus,
  type LocalLlmTestResult,
} from '../services/local-llm-plugin';
import {
  getLocalVoiceCapabilities,
  requestLocalMicrophonePermission,
  speakLocalOffline,
} from '../services/local-voice-plugin';
import { LOCAL_AI_ENGINE_EVALUATION, LocalVoiceAiService } from '../services/local-voice-service';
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

const liteRtBackend = LocalVoiceAiService.getInstance().getLiteRtBackend();

const capabilities = ref<LocalVoiceCapabilities | null>(null);
const checking = ref(false);
const ttsTestMessage = ref('');

const llmStatus = ref<LocalLlmRuntimeStatus>(createWebFallbackLlmStatus());
const wifiOnly = ref(true);
const downloadSpeedBps = ref(0);
const liveDownloadedBytes = ref<number | null>(null);
const livePercent = ref<number | null>(null);

const activationDialogOpen = ref(false);
const deleteConfirmOpen = ref(false);
const redownloadConfirmOpen = ref(false);

const isActionRunning = ref(false);
const isTesting = ref(false);
const testResult = ref<LocalLlmTestResult | null>(null);
const localNotice = ref<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);

let unsubscribeStatus: (() => void) | null = null;
let unsubscribeProgress: (() => void) | null = null;

const isDownloading = computed(() => llmStatus.value.downloadState === 'downloading');
const isVerifying = computed(() => llmStatus.value.downloadState === 'verifying');
const isBusyDownload = computed(() => isDownloading.value || isVerifying.value);

const canResumeDownload = computed(
  () =>
    !llmStatus.value.modelInstalled &&
    !isBusyDownload.value &&
    llmStatus.value.partialFileExists &&
    llmStatus.value.downloadedBytes < llmStatus.value.expectedSizeBytes,
);

const canInstallPartial = computed(
  () =>
    !llmStatus.value.modelInstalled &&
    !isBusyDownload.value &&
    llmStatus.value.partialFileExists &&
    llmStatus.value.downloadedBytes >= llmStatus.value.expectedSizeBytes,
);

const showProgressPanel = computed(
  () =>
    isBusyDownload.value ||
    (llmStatus.value.partialFileExists && !llmStatus.value.modelInstalled),
);

const effectiveDownloadedBytes = computed(
  () => liveDownloadedBytes.value ?? llmStatus.value.downloadedBytes,
);

const effectivePercent = computed(() => {
  if (livePercent.value !== null) return livePercent.value;
  return computeDownloadPercent(
    effectiveDownloadedBytes.value,
    llmStatus.value.expectedSizeBytes,
  );
});

const progressPercentLabel = computed(
  () => `${Math.round(effectivePercent.value)} %`,
);

const progressHeadline = computed(() => {
  if (isVerifying.value) return 'Prüfe Dateigröße & SHA-256 …';
  if (isDownloading.value) return 'Modell wird heruntergeladen …';
  if (canInstallPartial.value) return 'Download vollständig – bereit zur Prüfung & Installation';
  return 'Download pausiert (kann fortgesetzt werden)';
});

const modelStatusLabel = computed(() => {
  if (llmStatus.value.platform === 'web') return 'Android erforderlich';
  if (isVerifying.value) return 'Prüfe SHA-256 …';
  if (isDownloading.value) return 'Wird heruntergeladen …';
  if (llmStatus.value.modelFileCorrupt) return 'Datei beschädigt';
  if (llmStatus.value.modelInstalled) {
    if (llmStatus.value.state === 'ready' || llmStatus.value.state === 'generating') {
      return 'Modell bereit (im RAM)';
    }
    return 'Installiert (Offline bereit)';
  }
  if (llmStatus.value.downloadState === 'error') return 'Download-Fehler';
  if (llmStatus.value.partialFileExists) return 'Download pausiert';
  return 'Nicht installiert';
});

const offlineAvailabilityLabel = computed(() => {
  if (llmStatus.value.platform === 'web') return 'Nicht verfügbar (Web-Vorschau)';
  if (llmStatus.value.modelFileCorrupt) return 'Nicht verfügbar (Datei beschädigt)';
  if (llmStatus.value.modelInstalled && llmStatus.value.offlineReady) {
    return 'Vollständig offline verfügbar';
  }
  if (llmStatus.value.modelInstalled) return 'Installiert (Prüfung ausstehend)';
  return 'Noch nicht geladen';
});

const downloadProgressSummary = computed(() => {
  if (llmStatus.value.modelInstalled && !isBusyDownload.value) {
    return `100 % (${formatBytesDe(llmStatus.value.modelFileSizeBytes)})`;
  }
  if (isVerifying.value) {
    return 'Prüfung (SHA-256) …';
  }
  if (isDownloading.value || llmStatus.value.partialFileExists) {
    return `${progressPercentLabel.value} (${formatBytesDe(effectiveDownloadedBytes.value)} / ${formatBytesDe(llmStatus.value.expectedSizeBytes)})`;
  }
  if (llmStatus.value.downloadState === 'error') {
    return 'Abgebrochen / Fehler';
  }
  return 'Nicht gestartet (0 %)';
});

const lastTestTimestamp = computed(
  () => testResult.value?.testedAt ?? llmStatus.value.lastTestedAt ?? null,
);

const lastTestDetail = computed(() => {
  if (testResult.value) {
    return testResult.value.ok
      ? `Erfolgreich (${testResult.value.durationMs} ms)`
      : 'Fehlgeschlagen';
  }
  return llmStatus.value.lastTestSummary;
});

const modelStatusBadgeClass = computed(() => {
  if (llmStatus.value.modelInstalled && !llmStatus.value.modelFileCorrupt) {
    return 'status-badge-success';
  }
  if (llmStatus.value.modelFileCorrupt || llmStatus.value.downloadState === 'error') {
    return 'status-badge-error';
  }
  if (isBusyDownload.value || llmStatus.value.partialFileExists) {
    return 'status-badge-warning';
  }
  return 'status-badge-muted';
});

const activeNoticeKind = computed(() => {
  if (localNotice.value) return localNotice.value.kind;
  if (llmStatus.value.downloadErrorMessage || llmStatus.value.modelFileCorrupt) return 'error';
  return 'info';
});

const activeNoticeMessage = computed(() => {
  if (localNotice.value) return localNotice.value.text;
  if (llmStatus.value.modelFileCorrupt) {
    return 'Die gespeicherte Modelldatei ist unvollständig oder beschädigt. Bitte lösche sie oder lade sie erneut herunter.';
  }
  if (llmStatus.value.downloadErrorMessage) {
    return llmStatus.value.downloadErrorMessage;
  }
  return '';
});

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

const germanPackLabel = computed(() => {
  if (!capabilities.value || capabilities.value.platform === 'web') {
    return 'Auf Android-Gerät prüfen';
  }
  switch (capabilities.value.germanOfflinePackStatus) {
    case 'installed':
      return 'Installiert (de-DE)';
    case 'missing':
      return 'Fehlt – bitte in Android-Einstellungen laden';
    default:
      return 'Erst ab Android 13 (API 33) sicher prüfbar';
  }
});

function formatDateTimeDe(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function handleStatusUpdate(next: LocalLlmRuntimeStatus): void {
  llmStatus.value = next;
  if (next.downloadState !== 'downloading' && next.downloadState !== 'verifying') {
    downloadSpeedBps.value = 0;
    liveDownloadedBytes.value = null;
    livePercent.value = null;
  }
}

function handleProgressEvent(event: LocalLlmDownloadProgressEvent): void {
  liveDownloadedBytes.value = event.downloadedBytes;
  livePercent.value = event.percent;
  downloadSpeedBps.value = event.bytesPerSecond;
  llmStatus.value = {
    ...llmStatus.value,
    downloadState: event.state,
    downloadedBytes: event.downloadedBytes,
    downloadPercent: event.percent,
    downloadErrorCode: event.errorCode,
    downloadErrorMessage: event.errorMessage,
  };
}

function openActivationDialog(): void {
  localNotice.value = null;
  activationDialogOpen.value = true;
}

async function confirmAndStartDownload(): Promise<void> {
  activationDialogOpen.value = false;
  await startDownload(false);
}

async function confirmRedownload(): Promise<void> {
  redownloadConfirmOpen.value = false;
  testResult.value = null;
  await startDownload(true);
}

async function startDownload(forceRedownload: boolean): Promise<void> {
  isActionRunning.value = true;
  localNotice.value = null;
  testResult.value = null;
  try {
    const next = await liteRtBackend.downloadModel({
      wifiOnly: wifiOnly.value,
      forceRedownload,
    });
    handleStatusUpdate(next);
    if (next.modelInstalled) {
      localNotice.value = {
        kind: 'success',
        text: 'Modell erfolgreich heruntergeladen, per SHA-256 geprüft und offline bereit.',
      };
    } else if (next.downloadErrorMessage) {
      localNotice.value = {
        kind: 'error',
        text: next.downloadErrorMessage,
      };
    }
  } catch (err) {
    localNotice.value = {
      kind: 'error',
      text:
        err instanceof Error
          ? err.message
          : 'Der Download konnte nicht gestartet werden.',
    };
  } finally {
    isActionRunning.value = false;
  }
}

async function cancelCurrentDownload(): Promise<void> {
  isActionRunning.value = true;
  try {
    const next = await liteRtBackend.cancelDownload({ discardPartial: false });
    handleStatusUpdate(next);
    localNotice.value = {
      kind: 'info',
      text: next.partialFileExists
        ? 'Download pausiert. Der bisherige Fortschritt bleibt erhalten und kann fortgesetzt werden.'
        : 'Download abgebrochen.',
    };
  } finally {
    isActionRunning.value = false;
  }
}

async function installDownloadedModel(): Promise<void> {
  isActionRunning.value = true;
  localNotice.value = null;
  try {
    const next = await liteRtBackend.installModel();
    handleStatusUpdate(next);
    if (next.modelInstalled) {
      localNotice.value = {
        kind: 'success',
        text: 'Dateigröße und SHA-256 bestätigt. Das Modell ist jetzt lokal installiert.',
      };
    } else if (next.downloadErrorMessage) {
      localNotice.value = {
        kind: 'error',
        text: next.downloadErrorMessage,
      };
    }
  } finally {
    isActionRunning.value = false;
  }
}

async function runModelTest(): Promise<void> {
  isTesting.value = true;
  testResult.value = null;
  localNotice.value = null;
  try {
    testResult.value = await liteRtBackend.testModel();
  } catch (err) {
    testResult.value = {
      ok: false,
      durationMs: 0,
      responseText: '',
      errorMessage:
        err instanceof Error ? err.message : 'Der lokale Modelltest ist fehlgeschlagen.',
    };
  } finally {
    isTesting.value = false;
  }
}

async function confirmDeleteModel(): Promise<void> {
  deleteConfirmOpen.value = false;
  isActionRunning.value = true;
  testResult.value = null;
  try {
    const next = await liteRtBackend.deleteModel();
    handleStatusUpdate(next);
    localNotice.value = {
      kind: 'success',
      text: 'Lokales KI-Modell, Teildownloads und Cache wurden vollständig gelöscht.',
    };
  } catch (err) {
    localNotice.value = {
      kind: 'error',
      text:
        err instanceof Error
          ? err.message
          : 'Das Modell konnte nicht gelöscht werden.',
    };
  } finally {
    isActionRunning.value = false;
  }
}

async function refreshCapabilities(): Promise<void> {
  checking.value = true;
  try {
    const [caps, status] = await Promise.all([
      getLocalVoiceCapabilities(),
      liteRtBackend.refreshStatus(),
    ]);
    capabilities.value = caps;
    handleStatusUpdate(status);
  } finally {
    checking.value = false;
  }
}

async function requestMic(): Promise<void> {
  await requestLocalMicrophonePermission();
  await refreshCapabilities();
}

async function testOfflineTts(): Promise<void> {
  ttsTestMessage.value = '';
  const res = await speakLocalOffline(
    'Hallo, die lokale Offline-Sprachausgabe funktioniert.',
    props.settings.locale || 'de-DE',
  );
  if (!res.ok && res.errorMessage) {
    ttsTestMessage.value = res.errorMessage;
  }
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

function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (activationDialogOpen.value) activationDialogOpen.value = false;
  if (deleteConfirmOpen.value) deleteConfirmOpen.value = false;
  if (redownloadConfirmOpen.value) redownloadConfirmOpen.value = false;
}

onMounted(() => {
  unsubscribeStatus = liteRtBackend.onStatusChange(handleStatusUpdate);
  unsubscribeProgress = liteRtBackend.onDownloadProgress(handleProgressEvent);
  window.addEventListener('keydown', handleKeydown);
  void refreshCapabilities();
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown);
  unsubscribeStatus?.();
  unsubscribeProgress?.();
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
  max-width: 56ch;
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

.voice-muted-inline {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.voice-inline-badge {
  display: inline-flex;
  align-items: center;
}

.voice-progress-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.voice-progress-header,
.voice-progress-meta {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-progress-header strong {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.voice-progress-track {
  width: 100%;
  height: 10px;
  border-radius: var(--radius-sm);
  background: var(--color-border);
  overflow: hidden;
}

.voice-progress-fill {
  height: 100%;
  background: var(--color-primary, #2563eb);
  transition: width 180ms ease;
}

.voice-alert {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
}

.voice-alert-error {
  border-color: var(--color-danger, #b91c1c);
  background: color-mix(in srgb, var(--color-danger, #b91c1c) 10%, var(--color-bg-surface));
}

.voice-alert-success {
  border-color: var(--color-success, #15803d);
  background: color-mix(in srgb, var(--color-success, #15803d) 10%, var(--color-bg-surface));
}

.voice-inline-hint {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-card-actions {
  display: flex;
  justify-content: flex-start;
  gap: var(--space-2);
}

.voice-actions-wrap {
  flex-wrap: wrap;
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

.status-badge-success {
  border-color: var(--color-success, #15803d);
  color: var(--color-success, #15803d);
}

.status-badge-warning {
  border-color: var(--color-warning, #b45309);
  color: var(--color-warning, #b45309);
}

.status-badge-error {
  border-color: var(--color-danger, #b91c1c);
  color: var(--color-danger, #b91c1c);
}

.voice-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  background: rgba(0, 0, 0, 0.55);
}

.voice-modal {
  width: min(640px, 100%);
  max-height: min(90vh, 780px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.voice-modal-sm {
  width: min(460px, 100%);
}

.voice-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.voice-modal-header h3 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.voice-modal-intro {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-modal-specs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-2) var(--space-3);
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.voice-modal-specs dt {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-muted);
}

.voice-modal-specs dd {
  margin: 2px 0 0;
  font-size: var(--text-xs);
  color: var(--color-text-primary);
}

.voice-break-all {
  word-break: break-all;
}

.voice-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.voice-modal-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
