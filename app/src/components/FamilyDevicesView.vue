<template>
  <section class="devices-sync-view" aria-label="Familiengeräte und lokale Synchronisierung">
    <!-- WLAN- und Berechtigungsstatus -->
    <div class="sync-card">
      <div class="sync-card-header">
        <div>
          <h2>Lokales WLAN &amp; Geräteschutz</h2>
          <p class="sync-subtitle">
            Direkte Ende-zu-Ende-Übertragung ausschließlich im selben WLAN. Kein Cloud-Server.
          </p>
        </div>
        <span
          class="status-badge"
          :class="syncStatus.wifi.connectedToWifi ? 'status-badge-success' : 'status-badge-muted'"
        >
          {{ syncStatus.wifi.connectedToWifi ? 'WLAN aktiv' : 'Kein WLAN' }}
        </span>
      </div>

      <div class="sync-meta-rows">
        <div class="sync-meta-item">
          <span>Lokale IP-Adresse</span>
          <strong class="tabular-nums">{{ syncStatus.wifi.localIpv4 || 'Nicht verbunden' }}</strong>
        </div>
        <div v-if="localIdentity" class="sync-meta-item">
          <span>Geräte-Fingerabdruck (SPKI)</span>
          <strong class="sync-fingerprint">{{ formatFingerprint(localIdentity.spki_sha256) }}</strong>
        </div>
      </div>

      <div
        v-if="!syncStatus.wifi.hasLocalNetworkPermission || !syncStatus.wifi.hasCameraPermission"
        class="sync-permission-banner"
      >
        <p>
          Für WLAN-Gerätesuche und das Scannen von QR-Codes werden die Berechtigungen für
          lokales Netzwerk bzw. Kamera benötigt.
        </p>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="handleRequestPermissions"
        >
          Berechtigungen anfragen
        </button>
      </div>
    </div>

    <p v-if="feedbackError" class="sync-feedback sync-feedback-error" role="alert">
      {{ feedbackError }}
    </p>
    <p v-if="feedbackSuccess" class="sync-feedback sync-feedback-success" role="status">
      {{ feedbackSuccess }}
    </p>

    <!-- Noch keine Familiengruppe vorhanden -->
    <template v-if="!group">
      <div class="sync-card">
        <h2>Neue Familiengruppe erstellen</h2>
        <p class="sync-subtitle">
          Dieses Gerät legt die Gruppe an. Weitere Geräte treten danach per QR-Code gleichberechtigt bei.
        </p>

        <form class="sync-form" @submit.prevent="handleCreateGroup">
          <label class="sync-field">
            <span>Name der Familiengruppe</span>
            <input
              v-model="groupNameInput"
              type="text"
              placeholder="z. B. Familie Weber"
              maxlength="60"
              required
            />
          </label>
          <label class="sync-field">
            <span>Name dieses Geräts</span>
            <input
              v-model="deviceNameInput"
              type="text"
              placeholder="z. B. Küchen-Tablet"
              maxlength="50"
              required
            />
          </label>
          <button type="submit" class="btn btn-primary" :disabled="busy">
            Familiengruppe erstellen
          </button>
        </form>
      </div>

      <div class="sync-card">
        <h2>Einer bestehenden Familie beitreten</h2>
        <p class="sync-subtitle">
          Scanne einen Einladungs-QR-Code (Verfahren A) oder zeige einen zeitlich begrenzten
          Beitritts-QR-Code auf diesem Gerät an (Verfahren B).
        </p>

        <div class="sync-action-row">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="openQrScanner('invite')"
          >
            Einladungs-QR scannen (Verfahren A)
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busy"
            @click="startJoinQrDisplay"
          >
            Beitritts-QR anzeigen (Verfahren B)
          </button>
        </div>
      </div>
    </template>

    <!-- Bestehende Familiengruppe -->
    <template v-else>
      <div class="sync-card">
        <div class="sync-card-header">
          <div>
            <h2>{{ group.name }}</h2>
            <p class="sync-subtitle">
              Gerät: <strong>{{ localIdentity?.device_name }}</strong>
              · Schlüsselepoche {{ group.epoch }}
            </p>
          </div>

          <label class="sync-switch">
            <input
              type="checkbox"
              :checked="Boolean(localIdentity?.sync_enabled)"
              :disabled="busy"
              @change="handleToggleSync"
            />
            <span>WLAN-Sync aktiv</span>
          </label>
        </div>

        <!-- Inline Gerätename umbenennen -->
        <div v-if="editingDeviceName" class="sync-rename-row">
          <input
            v-model="renameDraft"
            type="text"
            maxlength="50"
            aria-label="Neuer Gerätename"
          />
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="saveRename">
            Speichern
          </button>
          <button type="button" class="btn btn-secondary btn-sm" @click="editingDeviceName = false">
            Abbrechen
          </button>
        </div>
        <div v-else class="sync-inline-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="startRename"
          >
            Gerätenamen ändern
          </button>
        </div>
      </div>

      <!-- Synchronisierungsstatus -->
      <div class="sync-card">
        <div class="sync-card-header">
          <div>
            <h2>Synchronisierung</h2>
            <p class="sync-status-line" role="status">
              Status: <strong>{{ syncStatus.statusLabel }}</strong>
            </p>
          </div>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy || syncStatus.isSyncing || !localIdentity?.sync_enabled"
            @click="handleManualSync"
          >
            {{ syncStatus.isSyncing ? 'Synchronisiere …' : 'Jetzt synchronisieren' }}
          </button>
        </div>

        <div class="sync-meta-rows">
          <div class="sync-meta-item">
            <span>Letzte erfolgreiche Synchronisierung</span>
            <strong>{{ formatLastSync(syncStatus.lastSyncAt) }}</strong>
          </div>
          <div class="sync-meta-item">
            <span>Ausstehende Änderungen / Fotos</span>
            <strong class="tabular-nums">
              {{ syncStatus.pendingOutboxCount }} Änderungen · {{ syncStatus.pendingMediaCount }} Fotos
            </strong>
          </div>
        </div>

        <p v-if="syncStatus.lastError" class="sync-feedback sync-feedback-error" role="alert">
          {{ syncStatus.lastError }}
        </p>

        <!-- Gefundene Geräte im selben WLAN -->
        <div v-if="syncStatus.discoveredPeers.length > 0" class="sync-peers-list">
          <h3>Geräte im selben WLAN</h3>
          <div
            v-for="peer in syncStatus.discoveredPeers"
            :key="peer.serviceName"
            class="sync-peer-row"
          >
            <div>
              <strong>{{ peer.deviceName }}</strong>
              <span class="sync-peer-host">{{ peer.host }}:{{ peer.port }}</span>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busy || syncStatus.isSyncing"
              @click="handleSyncWithPeer(peer)"
            >
              Mit Gerät abgleichen
            </button>
          </div>
        </div>
        <p v-else class="sync-muted-note">
          Sobald ein weiteres autorisiertes Familiengerät im selben WLAN geöffnet ist, erscheint es hier automatisch.
        </p>
      </div>

      <!-- Neues Gerät hinzufügen -->
      <div class="sync-card">
        <h2>Weiteres Gerät hinzufügen</h2>
        <p class="sync-subtitle">
          QR-Codes sind 120 Sekunden gültig, einmalig und enthalten keine Langzeitschlüssel.
        </p>
        <div class="sync-action-row">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="startInviteQrDisplay"
          >
            Gerät per QR einladen (Verfahren A)
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busy"
            @click="openQrScanner('join')"
          >
            Beitritts-QR scannen (Verfahren B)
          </button>
        </div>
      </div>

      <!-- Autorisierte Geräte -->
      <div class="sync-card">
        <h2>Familiengeräte ({{ devices.length }})</h2>
        <div class="sync-device-list">
          <article
            v-for="device in devices"
            :key="device.device_id"
            class="sync-device-item"
            :class="{ 'is-revoked': device.status === 'revoked' }"
          >
            <div class="sync-device-main">
              <div class="sync-device-title-row">
                <strong>{{ device.device_name }}</strong>
                <span
                  v-if="device.device_id === localIdentity?.device_id"
                  class="status-badge status-badge-success"
                >
                  Dieses Gerät
                </span>
                <span
                  v-if="device.role === 'primary'"
                  class="status-badge status-badge-muted"
                >
                  Gründergerät
                </span>
                <span
                  v-if="device.status === 'revoked'"
                  class="status-badge status-badge-danger"
                >
                  Widerrufen
                </span>
              </div>
              <p class="sync-fingerprint">
                Fingerabdruck: {{ formatFingerprint(device.spki_sha256) }}
              </p>
            </div>

            <div
              v-if="device.device_id !== localIdentity?.device_id && device.status === 'active'"
              class="sync-device-actions"
            >
              <template v-if="revokeConfirmDeviceId === device.device_id">
                <span class="sync-confirm-label">Wirklich entfernen?</span>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="busy"
                  @click="confirmRevokeDevice(device.device_id)"
                >
                  Ja, widerrufen
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click="revokeConfirmDeviceId = null"
                >
                  Abbrechen
                </button>
              </template>
              <button
                v-else
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="revokeConfirmDeviceId = device.device_id"
              >
                Gerät entfernen
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- Konfliktprotokoll -->
      <div v-if="conflicts.length > 0" class="sync-card">
        <h2>Synchronisierungskonflikte ({{ conflicts.length }})</h2>
        <p class="sync-subtitle">
          Gleichzeitige Offline-Änderungen wurden nachvollziehbar aufgelöst und hier protokolliert.
        </p>
        <div class="sync-conflict-list">
          <article
            v-for="conflict in conflicts"
            :key="conflict.id"
            class="sync-conflict-item"
          >
            <div>
              <strong>{{ conflict.summary }}</strong>
              <p class="sync-muted-note">
                Ergebnis: {{ winnerLabel(conflict.winner) }} · {{ formatLastSync(conflict.created_at) }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="handleResolveConflict(conflict.id)"
            >
              Verstanden
            </button>
          </article>
        </div>
      </div>
    </template>

    <!-- Aktive QR-Anzeige (Verfahren A Einladung oder Verfahren B Beitrittswunsch) -->
    <div v-if="activeQrSession" class="sync-modal-backdrop" role="dialog" aria-modal="true">
      <div class="sync-modal">
        <h3>
          {{
            activeQrSession.mode === 'invite'
              ? 'Einladungs-QR-Code (Verfahren A)'
              : 'Beitritts-QR-Code (Verfahren B)'
          }}
        </h3>
        <p class="sync-subtitle">
          {{
            activeQrSession.mode === 'invite'
              ? 'Scanne diesen Code mit dem neuen Familiengerät.'
              : 'Lass ein bestehendes Familiengerät diesen Code scannen.'
          }}
        </p>

        <div class="sync-qr-frame">
          <img
            :src="activeQrSession.qrDataUrl"
            alt="Einmaliger Kopplungs-QR-Code"
            width="240"
            height="240"
          />
        </div>

        <p class="sync-qr-timer tabular-nums">
          Gültig für noch <strong>{{ qrRemainingSeconds }}</strong> Sekunden
        </p>

        <details class="sync-qr-uri-details">
          <summary>Kopplungscode als Text anzeigen</summary>
          <code>{{ activeQrSession.qrUri }}</code>
        </details>

        <div class="sync-modal-actions">
          <button
            v-if="activeQrSession.mode === 'join'"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="completeJoinFromDisplayedQr"
          >
            Beitritt nach Bestätigung abschließen
          </button>
          <button type="button" class="btn btn-secondary" @click="cancelActiveQr">
            Abbrechen
          </button>
        </div>
      </div>
    </div>

    <!-- QR-Scanner Modal -->
    <div v-if="scannerOpen" class="sync-modal-backdrop" role="dialog" aria-modal="true">
      <div class="sync-modal">
        <h3>QR-Code scannen</h3>
        <p class="sync-subtitle">
          Halte die Kamera auf den QR-Code des anderen Familiengeräts oder wähle ein Foto.
        </p>

        <div class="sync-scanner-box">
          <video ref="videoEl" autoplay playsinline muted class="sync-scanner-video"></video>
          <canvas ref="canvasEl" class="sync-scanner-canvas"></canvas>
          <p v-if="cameraError" class="sync-muted-note">{{ cameraError }}</p>
        </div>

        <div class="sync-scanner-fallbacks">
          <label class="btn btn-secondary btn-sm sync-file-btn">
            QR-Bild aus Galerie wählen
            <input type="file" accept="image/*" @change="handleQrImageFile" />
          </label>
        </div>

        <form class="sync-manual-uri" @submit.prevent="submitManualQrUri">
          <input
            v-model="manualQrInput"
            type="text"
            placeholder="fkpair://v1/..."
            aria-label="Kopplungscode einfügen"
          />
          <button type="submit" class="btn btn-secondary btn-sm">Prüfen</button>
        </form>

        <div class="sync-modal-actions">
          <button type="button" class="btn btn-secondary" @click="closeQrScanner">
            Schließen
          </button>
        </div>
      </div>
    </div>

    <!-- SAS-Bestätigung nach QR-Scan -->
    <div v-if="scannedPreview" class="sync-modal-backdrop" role="dialog" aria-modal="true">
      <div class="sync-modal">
        <h3>Gerät &amp; Sicherheitscode prüfen</h3>
        <p class="sync-subtitle">
          Partnergerät: <strong>{{ scannedPreview.peerDeviceName }}</strong>
          <br />
          Fingerabdruck: <code>{{ formatFingerprint(scannedPreview.peerSpkiSha256) }}</code>
        </p>

        <div class="sync-sas-box" aria-label="6-stelliger Vergleichscode">
          <span>Vergleichscode auf beiden Geräten abgleichen:</span>
          <strong class="sync-sas-code tabular-nums">{{ scannedPreview.sasCode }}</strong>
        </div>

        <div class="sync-modal-actions">
          <button
            v-if="scannedPreview.mode === 'invite' && !inviteInitiated"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="sendInviteHelloFromScanner"
          >
            Code auf dem anderen Gerät anzeigen
          </button>
          <button
            v-else-if="scannedPreview.mode === 'invite' && inviteInitiated"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="finishInviteJoinFromScanner"
          >
            Code stimmt — Familie beitreten
          </button>
          <button
            v-else
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="confirmJoinScanAsExistingMember"
          >
            Code stimmt — Gerät einladen
          </button>
          <button type="button" class="btn btn-secondary" @click="abortScannedPairing">
            Abbrechen
          </button>
        </div>
      </div>
    </div>

    <!-- Eingehende Pairing-Anfrage mit SAS-Vergleichscode -->
    <div v-if="incomingPairReq" class="sync-modal-backdrop" role="dialog" aria-modal="true">
      <div class="sync-modal">
        <h3>Kopplungsanfrage bestätigen</h3>
        <p class="sync-subtitle">
          Das Gerät <strong>{{ incomingPairReq.peerDeviceName }}</strong> möchte sich mit der
          Familiengruppe verbinden.
          <br />
          Fingerabdruck: <code>{{ formatFingerprint(incomingPairReq.peerSpkiSha256) }}</code>
        </p>

        <div class="sync-sas-box">
          <span>Vergleichscode:</span>
          <strong class="sync-sas-code tabular-nums">{{ incomingPairReq.sasCode }}</strong>
        </div>

        <div class="sync-modal-actions">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="approveIncomingPairReq"
          >
            Code stimmt — Gerät zulassen
          </button>
          <button type="button" class="btn btn-secondary" @click="rejectIncomingPairReq">
            Ablehnen
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { LanSync } from '../services/lan-sync-plugin';
import {
  PairingService,
  type ActivePairingSession,
  type PairingSasPreview,
} from '../services/pairing-service';
import { SyncDeviceService } from '../services/sync-device-service';
import {
  SyncEngineService,
  type IncomingPairingConfirmationRequest,
  type SyncStatusSnapshot,
} from '../services/sync-engine-service';
import { SyncTrackingService } from '../services/sync-tracking-service';
import type {
  DiscoveredLanPeer,
  LocalDeviceIdentity,
  SyncConflictRecord,
  SyncDeviceRecord,
  SyncGroup,
} from '../services/sync-types';

const props = defineProps<{
  syncStatus: SyncStatusSnapshot;
}>();

const emit = defineEmits<{
  (e: 'synced'): void;
}>();

const deviceService = SyncDeviceService.getInstance();
const pairingService = PairingService.getInstance();
const syncEngine = SyncEngineService.getInstance();
const tracking = SyncTrackingService.getInstance();

const busy = ref(false);
const feedbackError = ref<string | null>(null);
const feedbackSuccess = ref<string | null>(null);

const localIdentity = ref<LocalDeviceIdentity | null>(null);
const group = ref<SyncGroup | null>(null);
const devices = ref<SyncDeviceRecord[]>([]);
const conflicts = ref<SyncConflictRecord[]>([]);

const groupNameInput = ref('Unsere Familie');
const deviceNameInput = ref('Mein Gerät');
const editingDeviceName = ref(false);
const renameDraft = ref('');
const revokeConfirmDeviceId = ref<string | null>(null);

const activeQrSession = ref<ActivePairingSession | null>(null);
const qrRemainingSeconds = ref(0);
let qrCountdownTimer: number | null = null;

const scannerOpen = ref(false);
const scannerExpectedMode = ref<'invite' | 'join'>('invite');
const videoEl = ref<HTMLVideoElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const cameraError = ref<string | null>(null);
const manualQrInput = ref('');
let cameraStream: MediaStream | null = null;
let scanInterval: number | null = null;

const scannedPreview = ref<PairingSasPreview | null>(null);
const scannedLocalEphPub = ref('');
const inviteInitiated = ref(false);
const incomingPairReq = ref<IncomingPairingConfirmationRequest | null>(null);

let removeIncomingPairListener: (() => void) | null = null;

async function refreshState(): Promise<void> {
  localIdentity.value = await deviceService.getLocalIdentity();
  group.value = await deviceService.getCurrentGroup();
  devices.value = await deviceService.listDevices();
  conflicts.value = await tracking.getConflicts(true);
}

function formatFingerprint(sha: string): string {
  if (!sha) return '—';
  const clean = sha.slice(0, 16).toUpperCase();
  return clean.match(/.{1,4}/g)?.join('-') ?? clean;
}

function formatLastSync(iso: string | null): string {
  if (!iso) return 'Noch nie';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function winnerLabel(w: SyncConflictRecord['winner']): string {
  if (w === 'local') return 'Lokale Änderung behalten';
  if (w === 'remote') return 'Geräteänderung übernommen';
  return 'Zusammengeführt';
}

async function handleRequestPermissions(): Promise<void> {
  feedbackError.value = null;
  try {
    await LanSync.requestSyncPermissions();
    await syncEngine.startSyncRuntime();
    await refreshState();
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Berechtigungsanfrage fehlgeschlagen.';
  }
}

async function handleCreateGroup(): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  feedbackSuccess.value = null;
  try {
    await deviceService.createFamilyGroup(groupNameInput.value, deviceNameInput.value);
    await syncEngine.startSyncRuntime();
    await refreshState();
    feedbackSuccess.value = 'Familiengruppe wurde erstellt.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Familiengruppe konnte nicht erstellt werden.';
  } finally {
    busy.value = false;
  }
}

function startRename(): void {
  renameDraft.value = localIdentity.value?.device_name ?? '';
  editingDeviceName.value = true;
}

async function saveRename(): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  try {
    await deviceService.renameLocalDevice(renameDraft.value);
    editingDeviceName.value = false;
    await refreshState();
    feedbackSuccess.value = 'Gerätename gespeichert.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Name konnte nicht gespeichert werden.';
  } finally {
    busy.value = false;
  }
}

async function handleToggleSync(event: Event): Promise<void> {
  const checked = (event.target as HTMLInputElement).checked;
  busy.value = true;
  feedbackError.value = null;
  try {
    await deviceService.setSyncEnabled(checked);
    if (checked) {
      await syncEngine.startSyncRuntime();
    } else {
      await syncEngine.stopSyncRuntime();
    }
    await refreshState();
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Sync-Einstellung konnte nicht geändert werden.';
  } finally {
    busy.value = false;
  }
}

async function handleManualSync(): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  feedbackSuccess.value = null;
  try {
    await syncEngine.triggerManualSync();
    await refreshState();
    emit('synced');
    feedbackSuccess.value = 'Synchronisierung abgeschlossen.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Synchronisierung fehlgeschlagen.';
  } finally {
    busy.value = false;
  }
}

async function handleSyncWithPeer(peer: DiscoveredLanPeer): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  feedbackSuccess.value = null;
  try {
    const res = await syncEngine.syncWithPeer(peer);
    await refreshState();
    emit('synced');
    feedbackSuccess.value = `Abgleich mit „${peer.deviceName}“ abgeschlossen (${res.pulledEvents} empfangen, ${res.pushedEvents} gesendet).`;
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Geräteabgleich fehlgeschlagen.';
  } finally {
    busy.value = false;
  }
}

async function confirmRevokeDevice(deviceId: string): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  feedbackSuccess.value = null;
  try {
    await deviceService.revokeDevice(deviceId);
    revokeConfirmDeviceId.value = null;
    await refreshState();
    feedbackSuccess.value = 'Gerätezugriff widerrufen und Familienschlüssel erneuert.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Gerät konnte nicht entfernt werden.';
  } finally {
    busy.value = false;
  }
}

async function handleResolveConflict(conflictId: string): Promise<void> {
  await tracking.resolveConflict(conflictId);
  await refreshState();
}

function stopQrCountdown(): void {
  if (qrCountdownTimer !== null) {
    window.clearInterval(qrCountdownTimer);
    qrCountdownTimer = null;
  }
}

function startQrCountdown(expiresAtMs: number): void {
  stopQrCountdown();
  const update = () => {
    const rem = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
    qrRemainingSeconds.value = rem;
    if (rem <= 0) {
      void cancelActiveQr();
      feedbackError.value = 'Der QR-Code ist nach 120 Sekunden abgelaufen.';
    }
  };
  update();
  qrCountdownTimer = window.setInterval(update, 1000);
}

async function startInviteQrDisplay(): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  try {
    const port = await syncEngine.startPairingServer('invite');
    const session = await pairingService.createPairingSession({
      mode: 'invite',
      port,
    });
    activeQrSession.value = session;
    startQrCountdown(session.expiresAtMs);
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Einladungs-QR konnte nicht erstellt werden.';
  } finally {
    busy.value = false;
  }
}

async function startJoinQrDisplay(): Promise<void> {
  busy.value = true;
  feedbackError.value = null;
  try {
    const port = await syncEngine.startPairingServer('join');
    const session = await pairingService.createPairingSession({
      mode: 'join',
      port,
    });
    activeQrSession.value = session;
    startQrCountdown(session.expiresAtMs);
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Beitritts-QR konnte nicht erstellt werden.';
  } finally {
    busy.value = false;
  }
}

async function completeJoinFromDisplayedQr(): Promise<void> {
  if (!activeQrSession.value) return;
  busy.value = true;
  feedbackError.value = null;
  try {
    await syncEngine.finalizeJoinQrOnNewDevice({
      sessionId: activeQrSession.value.sessionId,
      localDeviceName: deviceNameInput.value,
    });
    stopQrCountdown();
    activeQrSession.value = null;
    await syncEngine.startSyncRuntime();
    await refreshState();
    emit('synced');
    feedbackSuccess.value = 'Beitritt zur Familiengruppe abgeschlossen.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Beitritt konnte nicht abgeschlossen werden.';
  } finally {
    busy.value = false;
  }
}

async function cancelActiveQr(): Promise<void> {
  stopQrCountdown();
  const sid = activeQrSession.value?.sessionId;
  activeQrSession.value = null;
  if (sid) {
    await pairingService.cancelSession(sid);
  }
}

async function openQrScanner(mode: 'invite' | 'join'): Promise<void> {
  feedbackError.value = null;
  cameraError.value = null;
  manualQrInput.value = '';
  scannerExpectedMode.value = mode;
  scannerOpen.value = true;

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      window.setTimeout(() => {
        if (videoEl.value && cameraStream) {
          videoEl.value.srcObject = cameraStream;
          startCameraDecodeLoop();
        }
      }, 60);
    } catch {
      cameraError.value =
        'Kamera nicht verfügbar oder nicht freigegeben. Du kannst unten ein QR-Bild auswählen oder den Code einfügen.';
    }
  } else {
    cameraError.value = 'Live-Kamera hier nicht verfügbar. Bitte QR-Bild wählen oder Code einfügen.';
  }
}

function startCameraDecodeLoop(): void {
  if (scanInterval !== null) {
    window.clearInterval(scanInterval);
  }
  scanInterval = window.setInterval(() => {
    const video = videoEl.value;
    const canvas = canvasEl.value;
    if (!video || !canvas || video.readyState < 2 || video.videoWidth <= 0) {
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const decoded = pairingService.decodeQrFromImageData(imgData);
    if (decoded) {
      void handleDecodedQrString(decoded);
    }
  }, 180);
}

function closeQrScanner(): void {
  if (scanInterval !== null) {
    window.clearInterval(scanInterval);
    scanInterval = null;
  }
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) {
      track.stop();
    }
    cameraStream = null;
  }
  scannerOpen.value = false;
}

async function handleQrImageFile(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      el.src = imgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Bildverarbeitung fehlgeschlagen.');
    ctx.drawImage(img, 0, 0);
    const decoded = pairingService.decodeQrFromImageData(
      ctx.getImageData(0, 0, canvas.width, canvas.height),
    );
    if (!decoded) {
      throw new Error('Auf dem ausgewählten Bild wurde kein gültiger QR-Code erkannt.');
    }
    await handleDecodedQrString(decoded);
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'QR-Bild konnte nicht gelesen werden.';
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

async function submitManualQrUri(): Promise<void> {
  if (!manualQrInput.value.trim()) return;
  await handleDecodedQrString(manualQrInput.value.trim());
}

async function handleDecodedQrString(uri: string): Promise<void> {
  closeQrScanner();
  busy.value = true;
  feedbackError.value = null;
  try {
    const res = await pairingService.prepareScannedPairingPreview(uri);
    if (res.preview.mode !== scannerExpectedMode.value) {
      throw new Error(
        scannerExpectedMode.value === 'invite'
          ? 'Dieser QR-Code ist kein Einladungs-Code.'
          : 'Dieser QR-Code ist kein Beitritts-Code.',
      );
    }
    scannedPreview.value = res.preview;
    scannedLocalEphPub.value = res.localEphPubKeyB64;
    inviteInitiated.value = false;
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'QR-Code ungültig.';
  } finally {
    busy.value = false;
  }
}

async function sendInviteHelloFromScanner(): Promise<void> {
  if (!scannedPreview.value) return;
  busy.value = true;
  feedbackError.value = null;
  try {
    await syncEngine.initiateInviteJoinFromScannedQr({
      preview: scannedPreview.value,
      localEphPubKeyB64: scannedLocalEphPub.value,
    });
    inviteInitiated.value = true;
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Verbindung zum einladenden Gerät fehlgeschlagen.';
  } finally {
    busy.value = false;
  }
}

async function finishInviteJoinFromScanner(): Promise<void> {
  if (!scannedPreview.value) return;
  busy.value = true;
  feedbackError.value = null;
  try {
    await syncEngine.completeInviteJoinAfterSasConfirm({
      preview: scannedPreview.value,
      localDeviceName: deviceNameInput.value,
    });
    scannedPreview.value = null;
    inviteInitiated.value = false;
    await syncEngine.startSyncRuntime();
    await refreshState();
    emit('synced');
    feedbackSuccess.value = 'Gerät erfolgreich zur Familiengruppe hinzugefügt.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Beitritt fehlgeschlagen.';
  } finally {
    busy.value = false;
  }
}

async function confirmJoinScanAsExistingMember(): Promise<void> {
  if (!scannedPreview.value) return;
  busy.value = true;
  feedbackError.value = null;
  try {
    await syncEngine.acceptJoinQrFromExistingMember({
      preview: scannedPreview.value,
      localEphPubKeyB64: scannedLocalEphPub.value,
    });
    scannedPreview.value = null;
    await refreshState();
    feedbackSuccess.value = 'Geräteeinladung gesendet. Das neue Gerät kann nun beitreten.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Geräteeinladung fehlgeschlagen.';
  } finally {
    busy.value = false;
  }
}

function abortScannedPairing(): void {
  scannedPreview.value = null;
  inviteInitiated.value = false;
}

async function approveIncomingPairReq(): Promise<void> {
  if (!incomingPairReq.value) return;
  busy.value = true;
  feedbackError.value = null;
  try {
    await syncEngine.approveIncomingInvitePairRequest(incomingPairReq.value);
    incomingPairReq.value = null;
    stopQrCountdown();
    activeQrSession.value = null;
    await refreshState();
    feedbackSuccess.value = 'Neues Gerät wurde zugelassen.';
  } catch (err) {
    feedbackError.value = err instanceof Error ? err.message : 'Gerät konnte nicht zugelassen werden.';
  } finally {
    busy.value = false;
  }
}

async function rejectIncomingPairReq(): Promise<void> {
  const sid = incomingPairReq.value?.sessionId;
  incomingPairReq.value = null;
  if (sid) {
    await pairingService.cancelSession(sid);
  }
}

onMounted(() => {
  void refreshState();
  removeIncomingPairListener = syncEngine.onIncomingPairingRequest(req => {
    incomingPairReq.value = req;
  });
});

onUnmounted(() => {
  stopQrCountdown();
  closeQrScanner();
  if (removeIncomingPairListener) {
    removeIncomingPairListener();
    removeIncomingPairListener = null;
  }
});
</script>

<style scoped>
.devices-sync-view {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.sync-card {
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.sync-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.sync-card-header h2,
.sync-card > h2 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.sync-subtitle,
.sync-muted-note {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.sync-meta-rows {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-3);
}

.sync-meta-item {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sync-meta-item span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.sync-fingerprint {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: var(--text-xs);
  word-break: break-all;
}

.sync-permission-banner {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.sync-feedback {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
}

.sync-feedback-error {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger);
}

.sync-feedback-success {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success);
}

.sync-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.sync-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sync-field span {
  font-size: var(--text-sm);
  font-weight: 600;
}

.sync-field input,
.sync-rename-row input,
.sync-manual-uri input {
  min-height: var(--touch-min);
  padding: 0 var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.sync-action-row,
.sync-inline-actions,
.sync-rename-row,
.sync-modal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.sync-switch {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
  font-size: var(--text-sm);
  min-height: var(--touch-min);
}

.sync-peers-list,
.sync-device-list,
.sync-conflict-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.sync-peers-list h3 {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.sync-peer-row,
.sync-device-item,
.sync-conflict-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.sync-device-item.is-revoked {
  opacity: 0.65;
}

.sync-peer-host {
  display: block;
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.sync-device-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.sync-device-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.sync-confirm-label {
  font-size: var(--text-xs);
  color: var(--color-danger);
  font-weight: 600;
}

.status-badge-danger {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger);
}

.sync-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  background: var(--color-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
}

.sync-modal {
  width: min(100%, 460px);
  max-height: 90vh;
  overflow-y: auto;
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-modal);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.sync-qr-frame {
  display: flex;
  justify-content: center;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: #ffffff;
  border: 1px solid var(--color-border);
}

.sync-qr-timer {
  text-align: center;
  font-size: var(--text-sm);
}

.sync-qr-uri-details code {
  display: block;
  margin-top: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--color-bg-secondary);
  font-size: 0.72rem;
  word-break: break-all;
}

.sync-scanner-box {
  position: relative;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--color-bg-secondary);
  min-height: 200px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-2);
}

.sync-scanner-video {
  width: 100%;
  max-height: 260px;
  border-radius: var(--radius-sm);
  object-fit: cover;
}

.sync-scanner-canvas {
  display: none;
}

.sync-file-btn {
  position: relative;
  overflow: hidden;
}

.sync-file-btn input[type='file'] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.sync-manual-uri {
  display: flex;
  gap: var(--space-2);
}

.sync-manual-uri input {
  flex: 1;
  min-width: 0;
}

.sync-sas-box {
  padding: var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-primary-soft);
  border: 1px solid var(--color-primary-border);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.sync-sas-box span {
  font-size: var(--text-xs);
  color: var(--color-primary-text);
}

.sync-sas-code {
  font-size: 2rem;
  letter-spacing: 0.14em;
  color: var(--color-primary-text);
}
</style>
