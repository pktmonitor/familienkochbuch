import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import type { PluginListenerHandle } from '@capacitor/core';
import { DatabaseService } from './database-service';
import {
  LanSync,
  type LanIncomingRequestEvent,
  type WifiStatusResult,
} from './lan-sync-plugin';
import {
  createDefaultMediaTransferAdapter,
  MediaSyncService,
  type MediaTransferAdapter,
} from './media-sync-service';
import { PairingService, type PairingSasPreview } from './pairing-service';
import { SharedTimerService } from './shared-timer-service';
import { SyncConflictResolver } from './sync-conflict-resolver';
import { SyncDeviceService } from './sync-device-service';
import {
  SYNC_MIN_COMPATIBLE_VERSION,
  SYNC_PROTOCOL_VERSION,
  SyncTrackingService,
} from './sync-tracking-service';
import type {
  DeviceRole,
  DiscoveredLanPeer,
  SyncConflictRecord,
  SyncOutboxEvent,
  SyncProgressPhase,
  VersionVector,
} from './sync-types';

const KV_LAST_SYNC_AT = 'last_sync_at';
const KV_LAST_SYNC_ERROR = 'last_sync_error';
const DEFAULT_SYNC_PORT = 41891;
const EVENT_BATCH_SIZE = 50;

export interface SyncStatusSnapshot {
  phase: SyncProgressPhase;
  statusLabel: string;
  isSyncing: boolean;
  discoveredPeers: DiscoveredLanPeer[];
  wifi: WifiStatusResult;
  lastSyncAt: string | null;
  lastError: string | null;
  pendingOutboxCount: number;
  unresolvedConflictCount: number;
  pendingMediaCount: number;
}

export interface IncomingPairingConfirmationRequest {
  requestId: string;
  sessionId: string;
  mode: 'invite' | 'join';
  sasCode: string;
  peerDeviceId: string;
  peerDeviceName: string;
  peerSpkiSha256: string;
  peerPublicKeyB64: string;
  peerCertPem: string;
  peerEphPubKeyB64: string;
  hostHint: string;
  port: number;
}

interface PairingJoinBundle {
  groupId: string;
  groupName: string;
  epoch: number;
  epochKeyB64: string;
  inviterDeviceId: string;
  peers: Array<{
    device_id: string;
    device_name: string;
    role: DeviceRole;
    spki_sha256: string;
    public_key_b64: string;
    cert_pem?: string;
    status?: 'active' | 'revoked';
    added_at_hlc?: string;
    added_by_device_id?: string;
  }>;
}

class SyncFrameError extends Error {
  public readonly code: string;
  public readonly peerEpoch: number;

  public constructor(code: string, message: string, peerEpoch: number) {
    super(message);
    this.name = 'SyncFrameError';
    this.code = code;
    this.peerEpoch = peerEpoch;
  }
}

interface EpochUpgradeDeviceHint {
  device_id: string;
  status?: 'active' | 'revoked';
  revoked_at_hlc?: string | null;
  revoked_by_device_id?: string | null;
}

interface EncryptedEnvelopeFrame {
  type:
    | 'sync_hello_v1'
    | 'sync_hello_ack_v1'
    | 'sync_epoch_upgrade_v1'
    | 'sync_pull_events_v1'
    | 'sync_pull_events_ack_v1'
    | 'sync_push_events_v1'
    | 'sync_push_events_ack_v1'
    | 'media_info_req_v1'
    | 'media_info_ack_v1'
    | 'media_chunk_req_v1'
    | 'media_chunk_ack_v1'
    | 'sync_error_v1';
  protocolVersion: number;
  minCompatibleVersion: number;
  groupId: string;
  senderDeviceId: string;
  epoch: number;
  ivB64?: string;
  cipherB64?: string;
  errorCode?: string;
  errorMessage?: string;
}

export class SyncEngineService {
  private static instance: SyncEngineService;
  private readonly database = DatabaseService.getInstance();
  private readonly tracking = SyncTrackingService.getInstance();
  private readonly deviceService = SyncDeviceService.getInstance();
  private readonly conflictResolver = SyncConflictResolver.getInstance();
  private readonly pairingService = PairingService.getInstance();
  private readonly mediaSync = MediaSyncService.getInstance();
  private readonly timerService = SharedTimerService.getInstance();

  private mediaAdapter: MediaTransferAdapter = createDefaultMediaTransferAdapter();
  private discoveredPeers = new Map<string, DiscoveredLanPeer>();
  private listenerHandles: PluginListenerHandle[] = [];
  private statusListeners = new Set<(status: SyncStatusSnapshot) => void>();
  private dataSyncedListeners = new Set<() => void>();
  private pairingRequestListeners = new Set<(req: IncomingPairingConfirmationRequest) => void>();

  private readyPairingBundles = new Map<
    string,
    {
      peerSpkiSha256: string;
      ivB64: string;
      cipherB64: string;
      responderDeviceId: string;
      responderName: string;
      responderSpkiSha256: string;
      responderPublicKeyB64: string;
      responderEphPubKeyB64: string;
      localEphPrivateKey?: CryptoKey;
      localEphPubKeyB64?: string;
      pairingSecretB64?: string;
      expiresAtMs: number;
    }
  >();

  private phase: SyncProgressPhase = 'idle';
  private lastError: string | null = null;
  private isSyncing = false;
  private syncInFlightPromise: Promise<void> | null = null;
  private serverRunning = false;
  private localServerPort = DEFAULT_SYNC_PORT;

  private constructor() {}

  public static getInstance(): SyncEngineService {
    if (!SyncEngineService.instance) {
      SyncEngineService.instance = new SyncEngineService();
    }
    return SyncEngineService.instance;
  }

  public setMediaAdapter(adapter: MediaTransferAdapter): void {
    this.mediaAdapter = adapter;
  }

  public onStatusChange(listener: (status: SyncStatusSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  public onDataSynced(listener: () => void): () => void {
    this.dataSyncedListeners.add(listener);
    return () => this.dataSyncedListeners.delete(listener);
  }

  public onIncomingPairingRequest(
    listener: (req: IncomingPairingConfirmationRequest) => void,
  ): () => void {
    this.pairingRequestListeners.add(listener);
    return () => this.pairingRequestListeners.delete(listener);
  }

  public static labelForPhase(phase: SyncProgressPhase, peerCount: number): string {
    switch (phase) {
      case 'peers-found':
        return peerCount > 0 ? `Geräte gefunden (${peerCount})` : 'Geräte gefunden';
      case 'connecting':
        return 'Verbindung wird aufgebaut';
      case 'syncing':
        return 'Synchronisierung läuft';
      case 'completed':
        return 'Synchronisierung abgeschlossen';
      case 'failed':
        return 'Synchronisierung fehlgeschlagen';
      default:
        return 'Bereit im lokalen WLAN';
    }
  }

  public async getStatusSnapshot(dbArg?: ISQLiteDBConnection): Promise<SyncStatusSnapshot> {
    const db = dbArg ?? (await this.database.getDatabase());
    const wifi = await LanSync.getWifiStatus();
    const lastSyncRes = await db.query(
      `SELECT key, value FROM sync_state_kv WHERE key IN (?, ?)`,
      [KV_LAST_SYNC_AT, KV_LAST_SYNC_ERROR],
    );
    let lastSyncAt: string | null = null;
    let storedErr: string | null = this.lastError;
    for (const row of (lastSyncRes.values ?? []) as Array<{ key: string; value: string }>) {
      if (row.key === KV_LAST_SYNC_AT) lastSyncAt = row.value || null;
      if (row.key === KV_LAST_SYNC_ERROR && !storedErr) storedErr = row.value || null;
    }

    const outboxRes = await db.query(
      `SELECT COUNT(*) AS cnt FROM sync_outbox WHERE sync_status IN ('pending', 'in_flight', 'failed')`,
    );
    const conflictRes = await db.query(
      `SELECT COUNT(*) AS cnt FROM sync_conflicts WHERE resolved = 0`,
    );
    const mediaRes = await db.query(
      `SELECT COUNT(*) AS cnt FROM sync_media_transfers WHERE status IN ('pending', 'in_progress', 'failed')`,
    );

    const peers = Array.from(this.discoveredPeers.values());
    const effectivePhase =
      this.phase === 'idle' && peers.length > 0 ? 'peers-found' : this.phase;

    return {
      phase: effectivePhase,
      statusLabel: SyncEngineService.labelForPhase(effectivePhase, peers.length),
      isSyncing: this.isSyncing,
      discoveredPeers: peers,
      wifi,
      lastSyncAt,
      lastError: storedErr,
      pendingOutboxCount: Number(((outboxRes.values ?? [])[0] as { cnt?: number })?.cnt ?? 0),
      unresolvedConflictCount: Number(
        ((conflictRes.values ?? [])[0] as { cnt?: number })?.cnt ?? 0,
      ),
      pendingMediaCount: Number(((mediaRes.values ?? [])[0] as { cnt?: number })?.cnt ?? 0),
    };
  }

  private async emitStatus(dbArg?: ISQLiteDBConnection): Promise<void> {
    if (this.statusListeners.size === 0) return;
    try {
      const snap = await this.getStatusSnapshot(dbArg);
      for (const listener of this.statusListeners) {
        listener(snap);
      }
    } catch {
      // Status-Emit nicht fatal machen.
    }
  }

  public async startSyncRuntime(options: { forceDiscovery?: boolean } = {}): Promise<void> {
    const db = await this.database.getDatabase();
    await this.tracking.recoverInterruptedTransfers(db);
    await this.mediaSync.fillMissingLocalPlainSha256(this.mediaAdapter, db);
    await this.deviceService.pushAuthorizedPeersToNative(db);
    await this.timerService.syncLocalAlarms(db);

    if (this.listenerHandles.length === 0) {
      const foundHandle = await LanSync.addListener('peerFound', peer => {
        this.discoveredPeers.set(peer.serviceName, peer);
        if (!this.isSyncing && this.phase !== 'failed') {
          this.phase = 'peers-found';
        }
        void this.emitStatus();
      });
      if (foundHandle) this.listenerHandles.push(foundHandle);

      const lostHandle = await LanSync.addListener('peerLost', peer => {
        this.discoveredPeers.delete(peer.serviceName);
        if (this.discoveredPeers.size === 0 && !this.isSyncing) {
          this.phase = 'idle';
        }
        void this.emitStatus();
      });
      if (lostHandle) this.listenerHandles.push(lostHandle);

      const reqHandle = await LanSync.addListener('incomingRequest', event => {
        void this.handleNativeIncomingRequest(event);
      });
      if (reqHandle) this.listenerHandles.push(reqHandle);
    }

    const identity = await this.deviceService.getLocalIdentity(db);
    const group = await this.deviceService.getCurrentGroup(db);
    const wifi = await LanSync.getWifiStatus();

    const hasActivePairing = options.forceDiscovery ?? false;
    if (!wifi.connectedToWifi || (!identity.sync_enabled && !hasActivePairing && !group)) {
      await this.emitStatus(db);
      return;
    }

    if (group && identity.sync_enabled) {
      const groupHash = await this.deviceService.computeGroupHash(group.id);
      const started = await LanSync.startServer({
        port: this.localServerPort,
        deviceId: identity.device_id,
        deviceName: identity.device_name,
        groupHash,
        epoch: group.epoch,
        mode: 'sync',
      });
      this.localServerPort = started.port;
      this.serverRunning = true;
      await LanSync.startDiscovery(groupHash);
    }

    await this.emitStatus(db);
  }

  public async stopSyncRuntime(): Promise<void> {
    this.discoveredPeers.clear();
    for (const h of this.listenerHandles) {
      await h.remove().catch(() => {});
    }
    this.listenerHandles = [];
    this.serverRunning = false;
    await LanSync.stopDiscovery();
    await LanSync.stopServer();
    this.phase = 'idle';
    await this.emitStatus();
  }

  public async startPairingServer(mode: 'invite' | 'join'): Promise<number> {
    const db = await this.database.getDatabase();
    const identity = await this.deviceService.getLocalIdentity(db);
    const group = await this.deviceService.getCurrentGroup(db);
    if (this.serverRunning && mode === 'invite' && group) {
      return this.localServerPort;
    }
    const groupHash = group ? await this.deviceService.computeGroupHash(group.id) : 'pairing';
    const started = await LanSync.startServer({
      port: this.localServerPort,
      deviceId: identity.device_id,
      deviceName: identity.device_name,
      groupHash,
      epoch: group?.epoch ?? 0,
      mode: mode === 'invite' && group ? 'sync' : 'pair',
    });
    this.localServerPort = started.port;
    this.serverRunning = true;
    return started.port;
  }

  public getLocalServerPort(): number {
    return this.localServerPort;
  }

  private async handleNativeIncomingRequest(event: LanIncomingRequestEvent): Promise<void> {
    const responseJson = await this.processIncomingFrame(event.frameJson, {
      peerIp: event.peerIp,
      peerSpkiSha256: event.peerSpkiSha256,
      isPairingSocket: event.isPairingSocket,
    });
    await LanSync.respondToRequest(event.requestId, responseJson);
  }

  /**
   * Zentrale Protokollverarbeitung auf Empfängerseite — sowohl von LanSyncPlugin
   * als auch von VirtualLanBridge in Integrationstests verwendet.
   */
  public async processIncomingFrame(
    frameJson: string,
    transportContext: {
      peerIp: string;
      peerSpkiSha256: string;
      isPairingSocket: boolean;
      db?: ISQLiteDBConnection;
    },
  ): Promise<string> {
    const db = transportContext.db ?? (await this.database.getDatabase());
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(frameJson) as Record<string, unknown>;
    } catch {
      return JSON.stringify({
        type: 'sync_error_v1',
        protocolVersion: SYNC_PROTOCOL_VERSION,
        minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
        errorCode: 'INVALID_JSON',
        errorMessage: 'Ungültige Synchronisierungsnachricht.',
      });
    }

    const type = String(raw.type ?? '');

    if (type === 'pair_hello_v1') {
      return JSON.stringify(
        await this.handlePairHello(raw, transportContext.peerIp, transportContext.peerSpkiSha256),
      );
    }

    if (type === 'pair_fetch_v1') {
      return JSON.stringify(
        await this.handlePairFetch(raw, transportContext.peerSpkiSha256),
      );
    }

    if (type === 'pair_deliver_bundle_v1') {
      return JSON.stringify(
        await this.handlePairDeliverBundle(raw, transportContext.peerSpkiSha256),
      );
    }

    // Ab hier nur autorisierte Gruppen-Geräte ohne offenen Pairing-Fallback.
    if (transportContext.isPairingSocket) {
      return JSON.stringify({
        type: 'sync_error_v1',
        protocolVersion: SYNC_PROTOCOL_VERSION,
        minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
        errorCode: 'UNAUTHORIZED_PAIRING_SOCKET',
        errorMessage: 'Sync-Nachrichten sind über Pairing-Verbindungen nicht erlaubt.',
      });
    }

    return JSON.stringify(
      await this.handleAuthorizedSyncFrame(
        db,
        raw as unknown as EncryptedEnvelopeFrame,
        transportContext.peerSpkiSha256,
      ),
    );
  }

  private async handlePairHello(
    raw: Record<string, unknown>,
    peerIp: string,
    peerSpkiSha256: string,
  ): Promise<Record<string, unknown>> {
    const sessionId = String(raw.sessionId ?? '');
    const session = this.pairingService.getActiveSession(sessionId);
    if (!session) {
      return {
        type: 'pair_error_v1',
        errorCode: 'PAIRING_SESSION_INVALID',
        errorMessage: 'Die QR-Kopplungssitzung ist abgelaufen, ungültig oder wurde bereits verwendet.',
      };
    }

    const senderSpki = String(raw.initiatorSpkiSha256 ?? '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(senderSpki) || senderSpki !== peerSpkiSha256.toLowerCase()) {
      return {
        type: 'pair_error_v1',
        errorCode: 'SPKI_MISMATCH',
        errorMessage: 'Der TLS-Gerätefingerabdruck stimmt nicht mit der Anfrage überein.',
      };
    }

    const peerEphPubKeyB64 = String(raw.initiatorEphPubKeyB64 ?? '');
    let sasCode: string;
    try {
      const derived = await this.pairingService.computeSessionKeysAndSas({
        localEphPrivateKey: session.ephKeyPair.privateKey,
        localEphPubKeyB64: session.ephPubKeyB64,
        remoteEphPubKeyB64: peerEphPubKeyB64,
        pairingSecretB64: session.pairingSecretB64,
        sessionId,
      });
      sasCode = derived.sasCode;
    } catch {
      return {
        type: 'pair_error_v1',
        errorCode: 'INVALID_EPHEMERAL_KEY',
        errorMessage: 'Ungültiger Sitzungsschlüssel bei der Kopplungsanfrage.',
      };
    }

    const confirmationReq: IncomingPairingConfirmationRequest = {
      requestId: String(raw.requestId ?? sessionId),
      sessionId,
      mode: session.mode,
      sasCode,
      peerDeviceId: String(raw.initiatorDeviceId ?? ''),
      peerDeviceName: String(raw.initiatorName ?? 'Familiengerät'),
      peerSpkiSha256: senderSpki,
      peerPublicKeyB64: String(raw.initiatorPublicKeyB64 ?? ''),
      peerCertPem: String(raw.initiatorCertPem ?? ''),
      peerEphPubKeyB64,
      hostHint: peerIp,
      port: Number(raw.initiatorPort ?? DEFAULT_SYNC_PORT),
    };

    for (const listener of this.pairingRequestListeners) {
      listener(confirmationReq);
    }

    return {
      type: 'pair_hello_ack_v1',
      sessionId,
      sasCode,
      status: 'awaiting_user_confirmation',
    };
  }

  public async approveIncomingInvitePairRequest(
    req: IncomingPairingConfirmationRequest,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const session = this.pairingService.getActiveSession(req.sessionId);
    if (!session) {
      throw new Error('Die QR-Kopplungssitzung ist abgelaufen oder bereits beendet.');
    }

    const group = await this.deviceService.getCurrentGroup(db);
    const identity = await this.deviceService.getLocalIdentity(db);
    const epochKeyB64 = group ? await this.deviceService.getEpochKeyB64(db, group.epoch) : null;
    if (!group || !epochKeyB64) {
      throw new Error('Es ist keine aktive Familiengruppe zum Teilen vorhanden.');
    }

    const { sessionAesKey } = await this.pairingService.computeSessionKeysAndSas({
      localEphPrivateKey: session.ephKeyPair.privateKey,
      localEphPubKeyB64: session.ephPubKeyB64,
      remoteEphPubKeyB64: req.peerEphPubKeyB64,
      pairingSecretB64: session.pairingSecretB64,
      sessionId: req.sessionId,
    });

    await this.deviceService.registerPairedPeer({
      groupId: group.id,
      peerDeviceId: req.peerDeviceId,
      peerDeviceName: req.peerDeviceName,
      peerSpkiSha256: req.peerSpkiSha256,
      peerPublicKeyB64: req.peerPublicKeyB64,
      peerCertPem: req.peerCertPem,
      db,
    });

    const peers = await this.deviceService.listDevices(db);
    const bundle: PairingJoinBundle = {
      groupId: group.id,
      groupName: group.name,
      epoch: group.epoch,
      epochKeyB64,
      inviterDeviceId: identity.device_id,
      peers: peers.map(p => ({
        device_id: p.device_id,
        device_name: p.device_name,
        role: p.role,
        spki_sha256: p.spki_sha256,
        public_key_b64: p.public_key_b64,
        cert_pem: p.cert_pem,
        status: p.status,
        added_at_hlc: p.added_at_hlc,
        added_by_device_id: p.added_by_device_id,
      })),
    };

    const encrypted = await this.pairingService.encryptPairingPayload(
      sessionAesKey,
      req.sessionId,
      bundle as unknown as Record<string, unknown>,
    );

    this.readyPairingBundles.set(req.sessionId, {
      peerSpkiSha256: req.peerSpkiSha256.toLowerCase(),
      ivB64: encrypted.ivB64,
      cipherB64: encrypted.cipherB64,
      responderDeviceId: identity.device_id,
      responderName: identity.device_name,
      responderSpkiSha256: identity.spki_sha256,
      responderPublicKeyB64: identity.public_key_b64,
      responderEphPubKeyB64: session.ephPubKeyB64,
      expiresAtMs: session.expiresAtMs,
    });
    this.pairingService.markSessionConsumed(req.sessionId);
  }

  private async handlePairFetch(
    raw: Record<string, unknown>,
    peerSpkiSha256: string,
  ): Promise<Record<string, unknown>> {
    const sessionId = String(raw.sessionId ?? '');
    const bundle = this.readyPairingBundles.get(sessionId);
    if (!bundle) {
      return {
        type: 'pair_fetch_ack_v1',
        ready: false,
      };
    }
    if (Date.now() > bundle.expiresAtMs) {
      this.readyPairingBundles.delete(sessionId);
      return {
        type: 'pair_error_v1',
        errorCode: 'PAIRING_EXPIRED',
        errorMessage: 'Die Kopplungsfreigabe ist abgelaufen.',
      };
    }
    if (bundle.peerSpkiSha256 !== peerSpkiSha256.toLowerCase()) {
      return {
        type: 'pair_error_v1',
        errorCode: 'SPKI_MISMATCH',
        errorMessage: 'Unbekanntes Gerät beim Abholen der Kopplungsdaten.',
      };
    }

    this.readyPairingBundles.delete(sessionId);
    return {
      type: 'pair_fetch_ack_v1',
      ready: true,
      sessionId,
      ivB64: bundle.ivB64,
      cipherB64: bundle.cipherB64,
      responderDeviceId: bundle.responderDeviceId,
      responderName: bundle.responderName,
      responderSpkiSha256: bundle.responderSpkiSha256,
      responderPublicKeyB64: bundle.responderPublicKeyB64,
      responderEphPubKeyB64: bundle.responderEphPubKeyB64,
    };
  }

  private async handlePairDeliverBundle(
    raw: Record<string, unknown>,
    peerSpkiSha256: string,
  ): Promise<Record<string, unknown>> {
    const sessionId = String(raw.sessionId ?? '');
    const session = this.pairingService.getActiveSession(sessionId);
    if (!session || session.mode !== 'join') {
      return {
        type: 'pair_error_v1',
        errorCode: 'PAIRING_SESSION_INVALID',
        errorMessage: 'Keine passende Beitrittssitzung aktiv.',
      };
    }

    const ivB64 = String(raw.ivB64 ?? '');
    const cipherB64 = String(raw.cipherB64 ?? '');
    const responderEphPubKeyB64 = String(raw.responderEphPubKeyB64 ?? '');
    if (!ivB64 || !cipherB64 || !responderEphPubKeyB64) {
      return {
        type: 'pair_error_v1',
        errorCode: 'INVALID_PAIR_BUNDLE',
        errorMessage: 'Unvollständiges Gruppenpaket in der Kopplungsanfrage.',
      };
    }

    // Authentizität & Entschlüsselbarkeit vor Verbrauch der Sitzung prüfen,
    // damit ein manipulierter Frame die laufende Beitrittssitzung nicht blockiert.
    try {
      const { sessionAesKey } = await this.pairingService.computeSessionKeysAndSas({
        localEphPrivateKey: session.ephKeyPair.privateKey,
        localEphPubKeyB64: session.ephPubKeyB64,
        remoteEphPubKeyB64: responderEphPubKeyB64,
        pairingSecretB64: session.pairingSecretB64,
        sessionId,
      });
      const bundle = await this.pairingService.decryptPairingPayload<PairingJoinBundle>(
        sessionAesKey,
        sessionId,
        ivB64,
        cipherB64,
      );
      if (!bundle || !bundle.groupId || !bundle.epochKeyB64) {
        return {
          type: 'pair_error_v1',
          errorCode: 'INVALID_PAIR_BUNDLE',
          errorMessage: 'Das empfangene Gruppenpaket ist unvollständig.',
        };
      }
    } catch {
      return {
        type: 'pair_error_v1',
        errorCode: 'INVALID_PAIR_BUNDLE',
        errorMessage: 'Das empfangene Gruppenpaket konnte nicht authentifiziert werden.',
      };
    }

    this.readyPairingBundles.set(sessionId, {
      peerSpkiSha256: peerSpkiSha256.toLowerCase(),
      ivB64,
      cipherB64,
      responderDeviceId: String(raw.responderDeviceId ?? ''),
      responderName: String(raw.responderName ?? ''),
      responderSpkiSha256: peerSpkiSha256.toLowerCase(),
      responderPublicKeyB64: String(raw.responderPublicKeyB64 ?? ''),
      responderEphPubKeyB64,
      localEphPrivateKey: session.ephKeyPair.privateKey,
      localEphPubKeyB64: session.ephPubKeyB64,
      pairingSecretB64: session.pairingSecretB64,
      expiresAtMs: session.expiresAtMs,
    });
    this.pairingService.markSessionConsumed(sessionId);
    return {
      type: 'pair_deliver_ack_v1',
      accepted: true,
    };
  }

  public async initiateInviteJoinFromScannedQr(params: {
    preview: PairingSasPreview;
    localEphPubKeyB64: string;
    db?: ISQLiteDBConnection;
  }): Promise<{ status: 'pending' | 'ready' }> {
    const db = params.db ?? (await this.database.getDatabase());
    const identity = await this.deviceService.getLocalIdentity(db);
    if (!params.preview.hostHint) {
      throw new Error('Die lokale WLAN-Adresse des einladenden Geräts fehlt im QR-Code.');
    }

    const helloFrame = {
      type: 'pair_hello_v1',
      sessionId: params.preview.sessionId,
      initiatorDeviceId: identity.device_id,
      initiatorName: identity.device_name,
      initiatorSpkiSha256: identity.spki_sha256,
      initiatorPublicKeyB64: identity.public_key_b64,
      initiatorCertPem: identity.cert_pem,
      initiatorEphPubKeyB64: params.localEphPubKeyB64,
      initiatorPort: this.localServerPort,
    };

    const res = await LanSync.connectAndExchange({
      host: params.preview.hostHint,
      port: params.preview.port,
      expectedSpkiSha256: params.preview.peerSpkiSha256,
      pairingMode: true,
      frameJson: JSON.stringify(helloFrame),
    });

    const parsed = JSON.parse(res.frameJson) as Record<string, unknown>;
    if (parsed.type === 'pair_error_v1') {
      throw new Error(String(parsed.errorMessage ?? 'Kopplung wurde abgelehnt.'));
    }
    return { status: 'pending' };
  }

  public async completeInviteJoinAfterSasConfirm(params: {
    preview: PairingSasPreview;
    localDeviceName?: string;
    db?: ISQLiteDBConnection;
  }): Promise<void> {
    const db = params.db ?? (await this.database.getDatabase());
    if (!params.preview.hostHint) {
      throw new Error('Keine lokale Zieladresse vorhanden.');
    }
    const fetchRes = await LanSync.connectAndExchange({
      host: params.preview.hostHint,
      port: params.preview.port,
      expectedSpkiSha256: params.preview.peerSpkiSha256,
      pairingMode: true,
      frameJson: JSON.stringify({
        type: 'pair_fetch_v1',
        sessionId: params.preview.sessionId,
      }),
    });

    const ack = JSON.parse(fetchRes.frameJson) as Record<string, unknown>;
    if (ack.type === 'pair_error_v1') {
      throw new Error(String(ack.errorMessage ?? 'Kopplungsfreigabe abgelehnt.'));
    }
    if (!ack.ready) {
      throw new Error(
        'Das andere Gerät hat den Vergleichscode noch nicht bestätigt. Bitte dort erst „Gerät zulassen“ antippen.',
      );
    }

    const bundle = await this.pairingService.decryptPairingPayload<PairingJoinBundle>(
      params.preview.sessionAesKey,
      params.preview.sessionId,
      String(ack.ivB64),
      String(ack.cipherB64),
    );

    await this.deviceService.completeJoinedGroupSetup({
      groupId: bundle.groupId,
      groupName: bundle.groupName,
      epoch: bundle.epoch,
      epochKeyB64: bundle.epochKeyB64,
      localDeviceName: params.localDeviceName,
      peers: bundle.peers,
      inviterDeviceId: bundle.inviterDeviceId,
      db,
    });
    this.pairingService.markSessionConsumed(params.preview.sessionId);
    await this.emitStatus(db);
  }

  public async acceptJoinQrFromExistingMember(params: {
    preview: PairingSasPreview;
    localEphPubKeyB64: string;
    db?: ISQLiteDBConnection;
  }): Promise<void> {
    const db = params.db ?? (await this.database.getDatabase());
    const identity = await this.deviceService.getLocalIdentity(db);
    const group = await this.deviceService.getCurrentGroup(db);
    const epochKeyB64 = group ? await this.deviceService.getEpochKeyB64(db, group.epoch) : null;
    if (!group || !epochKeyB64 || !params.preview.hostHint) {
      throw new Error('Familiengruppe oder Zieladresse des neuen Geräts nicht verfügbar.');
    }

    await this.deviceService.registerPairedPeer({
      groupId: group.id,
      peerDeviceId: params.preview.peerDeviceId,
      peerDeviceName: params.preview.peerDeviceName,
      peerSpkiSha256: params.preview.peerSpkiSha256,
      peerPublicKeyB64: params.preview.peerPublicKeyB64,
      db,
    });

    const peers = await this.deviceService.listDevices(db);
    const bundle: PairingJoinBundle = {
      groupId: group.id,
      groupName: group.name,
      epoch: group.epoch,
      epochKeyB64,
      inviterDeviceId: identity.device_id,
      peers: peers.map(p => ({
        device_id: p.device_id,
        device_name: p.device_name,
        role: p.role,
        spki_sha256: p.spki_sha256,
        public_key_b64: p.public_key_b64,
        cert_pem: p.cert_pem,
        status: p.status,
        added_at_hlc: p.added_at_hlc,
        added_by_device_id: p.added_by_device_id,
      })),
    };

    const encrypted = await this.pairingService.encryptPairingPayload(
      params.preview.sessionAesKey,
      params.preview.sessionId,
      bundle as unknown as Record<string, unknown>,
    );

    const res = await LanSync.connectAndExchange({
      host: params.preview.hostHint,
      port: params.preview.port,
      expectedSpkiSha256: params.preview.peerSpkiSha256,
      pairingMode: true,
      frameJson: JSON.stringify({
        type: 'pair_deliver_bundle_v1',
        sessionId: params.preview.sessionId,
        ivB64: encrypted.ivB64,
        cipherB64: encrypted.cipherB64,
        responderDeviceId: identity.device_id,
        responderName: identity.device_name,
        responderPublicKeyB64: identity.public_key_b64,
        responderEphPubKeyB64: params.localEphPubKeyB64,
      }),
    });

    const ack = JSON.parse(res.frameJson) as Record<string, unknown>;
    if (!ack.accepted) {
      throw new Error(String(ack.errorMessage ?? 'Das neue Gerät hat die Einladung nicht angenommen.'));
    }
    this.pairingService.markSessionConsumed(params.preview.sessionId);
    await this.emitStatus(db);
  }

  public async finalizeJoinQrOnNewDevice(params: {
    sessionId: string;
    localDeviceName?: string;
    db?: ISQLiteDBConnection;
  }): Promise<void> {
    const db = params.db ?? (await this.database.getDatabase());
    const delivered = this.readyPairingBundles.get(params.sessionId);
    const session = this.pairingService.getActiveSession(params.sessionId);
    const localEphPrivateKey = delivered?.localEphPrivateKey ?? session?.ephKeyPair.privateKey;
    const localEphPubKeyB64 = delivered?.localEphPubKeyB64 ?? session?.ephPubKeyB64;
    const pairingSecretB64 = delivered?.pairingSecretB64 ?? session?.pairingSecretB64;

    if (!delivered || !localEphPrivateKey || !localEphPubKeyB64 || !pairingSecretB64) {
      throw new Error('Es wurde noch kein bestätigtes Gruppenpaket vom Familiengerät empfangen.');
    }
    if (Date.now() > delivered.expiresAtMs) {
      this.readyPairingBundles.delete(params.sessionId);
      throw new Error('Die QR-Kopplungssitzung ist abgelaufen.');
    }

    const { sessionAesKey } = await this.pairingService.computeSessionKeysAndSas({
      localEphPrivateKey,
      localEphPubKeyB64,
      remoteEphPubKeyB64: delivered.responderEphPubKeyB64,
      pairingSecretB64,
      sessionId: params.sessionId,
    });

    const bundle = await this.pairingService.decryptPairingPayload<PairingJoinBundle>(
      sessionAesKey,
      params.sessionId,
      delivered.ivB64,
      delivered.cipherB64,
    );

    await this.deviceService.completeJoinedGroupSetup({
      groupId: bundle.groupId,
      groupName: bundle.groupName,
      epoch: bundle.epoch,
      epochKeyB64: bundle.epochKeyB64,
      localDeviceName: params.localDeviceName,
      peers: bundle.peers,
      inviterDeviceId: bundle.inviterDeviceId,
      db,
    });

    this.readyPairingBundles.delete(params.sessionId);
    this.pairingService.markSessionConsumed(params.sessionId);
    await this.emitStatus(db);
  }

  private async handleAuthorizedSyncFrame(
    db: ISQLiteDBConnection,
    frame: EncryptedEnvelopeFrame,
    peerSpkiSha256: string,
  ): Promise<EncryptedEnvelopeFrame> {
    const identity = await this.deviceService.getLocalIdentity(db);
    const group = await this.deviceService.getCurrentGroup(db);
    const makeErr = (errorCode: string, errorMessage: string): EncryptedEnvelopeFrame => ({
      type: 'sync_error_v1',
      protocolVersion: SYNC_PROTOCOL_VERSION,
      minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
      groupId: group?.id ?? '',
      senderDeviceId: identity.device_id,
      epoch: group?.epoch ?? 0,
      errorCode,
      errorMessage,
    });

    if (!group || !identity.sync_enabled) {
      return makeErr('SYNC_DISABLED', 'Synchronisierung ist auf diesem Gerät deaktiviert.');
    }
    if (
      frame.protocolVersion < SYNC_MIN_COMPATIBLE_VERSION ||
      SYNC_PROTOCOL_VERSION < (frame.minCompatibleVersion ?? 1)
    ) {
      return makeErr(
        'PROTOCOL_VERSION_MISMATCH',
        'Die App-Versionen auf den Geräten sind für diesen Sync nicht kompatibel.',
      );
    }
    if (frame.groupId !== group.id) {
      return makeErr('GROUP_MISMATCH', 'Das Gerät gehört zu einer anderen Familiengruppe.');
    }

    const devices = await this.deviceService.listDevices(db);
    const peerRecord = devices.find(d => d.device_id === frame.senderDeviceId);
    if (
      !peerRecord ||
      peerRecord.status !== 'active' ||
      peerRecord.spki_sha256.toLowerCase() !== peerSpkiSha256.toLowerCase()
    ) {
      return makeErr(
        'DEVICE_REVOKED_OR_UNAUTHORIZED',
        'Dieses Gerät wurde widerrufen oder ist nicht für diese Familiengruppe autorisiert.',
      );
    }

    if (frame.epoch < group.epoch) {
      // Wenn dieses Gerät autorisiert & aktiv ist, aber eine ältere Epoche besitzt,
      // senden wir das aktuelle Epochen-Update sicher verpackt im vorigen Epochenschlüssel
      // an den mTLS-verifizierten, aktiven Peer mit.
      const prevKey = await this.deviceService.getEpochKeyB64(db, frame.epoch);
      const currKey = await this.deviceService.getEpochKeyB64(db, group.epoch);
      if (frame.type === 'sync_hello_v1' && prevKey && currKey && frame.ivB64 && frame.cipherB64) {
        try {
          await this.deviceService.decryptForEpoch(
            frame.ivB64,
            frame.cipherB64,
            prevKey,
            `fk-sync:${group.id}:${frame.epoch}:${frame.senderDeviceId}:sync_hello_v1`,
          );
          const wrappedUpdate = await this.deviceService.encryptForEpoch(
            JSON.stringify({
              newEpoch: group.epoch,
              newEpochKeyB64: currKey,
              devices: devices.filter(d => d.status === 'revoked' || d.status === 'active'),
            }),
            prevKey,
            `fk-sync:${group.id}:${frame.epoch}:${identity.device_id}:epoch_upgrade`,
          );
          return {
            type: 'sync_hello_ack_v1',
            protocolVersion: SYNC_PROTOCOL_VERSION,
            minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
            groupId: group.id,
            senderDeviceId: identity.device_id,
            epoch: frame.epoch,
            ivB64: wrappedUpdate.ivB64,
            cipherB64: wrappedUpdate.cipherB64,
          };
        } catch {
          return makeErr('EPOCH_STALE', 'Schlüssel-Epoche veraltet.');
        }
      }
      return makeErr('EPOCH_STALE', 'Schlüssel-Epoche des anfragenden Geräts ist veraltet.');
    }

    const epochKey = await this.deviceService.getEpochKeyB64(db, frame.epoch);
    if (!epochKey || !frame.ivB64 || !frame.cipherB64) {
      return makeErr('MISSING_EPOCH_KEY', 'Epochenschlüssel für diese Sitzung fehlt.');
    }

    let decrypted: Record<string, unknown>;
    try {
      const jsonStr = await this.deviceService.decryptForEpoch(
        frame.ivB64,
        frame.cipherB64,
        epochKey,
        `fk-sync:${group.id}:${frame.epoch}:${frame.senderDeviceId}:${frame.type}`,
      );
      decrypted = JSON.parse(jsonStr) as Record<string, unknown>;
    } catch {
      return makeErr('DECRYPT_FAILED', 'Ende-zu-Ende-Entschlüsselung fehlgeschlagen.');
    }

    const respondEncrypted = async (
      respType: EncryptedEnvelopeFrame['type'],
      payload: Record<string, unknown>,
      overrideEpoch?: number,
      overrideKey?: string,
    ): Promise<EncryptedEnvelopeFrame> => {
      const targetEpoch = overrideEpoch ?? group.epoch;
      const targetKey = overrideKey ?? epochKey;
      const enc = await this.deviceService.encryptForEpoch(
        JSON.stringify(payload),
        targetKey,
        `fk-sync:${group.id}:${targetEpoch}:${identity.device_id}:${respType}`,
      );
      return {
        type: respType,
        protocolVersion: SYNC_PROTOCOL_VERSION,
        minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
        groupId: group.id,
        senderDeviceId: identity.device_id,
        epoch: targetEpoch,
        ivB64: enc.ivB64,
        cipherB64: enc.cipherB64,
      };
    };

    switch (frame.type) {
      case 'sync_hello_v1': {
        const localVector = await this.tracking.getLocalVersionVector(db);
        return respondEncrypted('sync_hello_ack_v1', {
          vector: localVector,
          epoch: group.epoch,
          deviceName: identity.device_name,
        });
      }

      case 'sync_epoch_upgrade_v1': {
        const newEpoch = Number(decrypted.newEpoch ?? 0);
        const newEpochKeyB64 = String(decrypted.newEpochKeyB64 ?? '');
        if (!Number.isInteger(newEpoch) || newEpoch <= group.epoch || !newEpochKeyB64) {
          return makeErr('EPOCH_STALE', 'Ungültiges Epochen-Upgrade.');
        }
        const revokedDevices = Array.isArray(decrypted.devices)
          ? (decrypted.devices as EpochUpgradeDeviceHint[])
          : [];
        await this.applyEpochUpgradeState(db, group.id, newEpoch, newEpochKeyB64, revokedDevices);
        const localVector = await this.tracking.getLocalVersionVector(db);
        return respondEncrypted(
          'sync_hello_ack_v1',
          {
            vector: localVector,
            epoch: newEpoch,
            deviceName: identity.device_name,
          },
          newEpoch,
          newEpochKeyB64,
        );
      }

      case 'sync_pull_events_v1': {
        const sinceVector = (decrypted.sinceVector ?? {}) as VersionVector;
        const limit = Math.min(100, Math.max(1, Number(decrypted.limit ?? EVENT_BATCH_SIZE)));
        const events = await this.tracking.getMissingEventsForVector(db, sinceVector, limit + 1);
        const hasMore = events.length > limit;
        const batch = hasMore ? events.slice(0, limit) : events;
        const vector = await this.tracking.getLocalVersionVector(db);
        return respondEncrypted('sync_pull_events_ack_v1', {
          events: batch,
          hasMore,
          vector,
        });
      }

      case 'sync_push_events_v1': {
        const events = (decrypted.events ?? []) as SyncOutboxEvent[];
        const applyRes = await this.conflictResolver.applyIncomingBatch(
          events,
          frame.senderDeviceId,
          db,
        );
        await this.deviceService.pushAuthorizedPeersToNative(db);
        await this.timerService.syncLocalAlarms(db);
        const vector = await this.tracking.getLocalVersionVector(db);
        for (const listener of this.dataSyncedListeners) {
          listener();
        }
        const ackedEventIds = applyRes.outcomes
          .filter(o => o.outcome !== 'rejected-revoked' && o.outcome !== 'skipped-missing-parent')
          .map(o => o.event_id);
        return respondEncrypted('sync_push_events_ack_v1', {
          ...applyRes,
          ackedEventIds,
          vector,
        });
      }

      case 'media_info_req_v1': {
        const mediaId = String(decrypted.mediaId ?? '');
        const info = await this.mediaAdapter.getEncryptedMediaInfo(mediaId);
        return respondEncrypted('media_info_ack_v1', info);
      }

      case 'media_chunk_req_v1': {
        const mediaId = String(decrypted.mediaId ?? '');
        const offset = Number(decrypted.offset ?? 0);
        const length = Number(decrypted.length ?? 131_072);
        const chunk = await this.mediaAdapter.readDecryptedChunk(mediaId, offset, length);
        return respondEncrypted('media_chunk_ack_v1', chunk);
      }

      default:
        return makeErr('UNSUPPORTED_MESSAGE', `Unbekannter Nachrichtentyp: ${frame.type}`);
    }
  }

  private async applyEpochUpgradeState(
    db: ISQLiteDBConnection,
    groupId: string,
    newEpoch: number,
    newEpochKeyB64: string,
    devices: EpochUpgradeDeviceHint[] = [],
  ): Promise<void> {
    const now = new Date().toISOString();
    await db.run(
      `UPDATE sync_groups SET epoch = ?, updated_at = ? WHERE id = ? AND epoch < ?`,
      [newEpoch, now, groupId, newEpoch],
    );
    await this.deviceService.storeEpochKey(db, newEpoch, newEpochKeyB64);

    for (const d of devices) {
      if (d.status === 'revoked' && d.device_id) {
        await db.run(
          `UPDATE sync_devices
           SET status = 'revoked',
               revoked_at_hlc = COALESCE(?, revoked_at_hlc),
               revoked_by_device_id = COALESCE(?, revoked_by_device_id),
               updated_at = ?
           WHERE device_id = ? AND group_id = ?`,
          [d.revoked_at_hlc ?? null, d.revoked_by_device_id ?? null, now, d.device_id, groupId],
        );
        await db.run(
          `UPDATE sync_group_memberships
           SET status = 'revoked', epoch = MAX(epoch, ?), updated_at = ?
           WHERE device_id = ? AND group_id = ?`,
          [newEpoch, now, d.device_id, groupId],
        );
      }
    }
    await this.deviceService.pushAuthorizedPeersToNative(db);
  }

  private async sendEncryptedSyncRequest<T = Record<string, unknown>>(params: {
    db: ISQLiteDBConnection;
    host: string;
    port: number;
    expectedSpkiSha256: string;
    type: EncryptedEnvelopeFrame['type'];
    payload: Record<string, unknown>;
    overrideEpoch?: number;
  }): Promise<T & { _rawResponse?: EncryptedEnvelopeFrame }> {
    const identity = await this.deviceService.getLocalIdentity(params.db);
    const group = await this.deviceService.getCurrentGroup(params.db);
    const sendEpoch = params.overrideEpoch ?? group?.epoch ?? 0;
    const epochKey = group
      ? await this.deviceService.getEpochKeyB64(params.db, sendEpoch)
      : null;
    if (!group || !epochKey) {
      throw new Error('Keine aktive Familiengruppe oder kein Epochenschlüssel vorhanden.');
    }

    const enc = await this.deviceService.encryptForEpoch(
      JSON.stringify(params.payload),
      epochKey,
      `fk-sync:${group.id}:${sendEpoch}:${identity.device_id}:${params.type}`,
    );

    const requestFrame: EncryptedEnvelopeFrame = {
      type: params.type,
      protocolVersion: SYNC_PROTOCOL_VERSION,
      minCompatibleVersion: SYNC_MIN_COMPATIBLE_VERSION,
      groupId: group.id,
      senderDeviceId: identity.device_id,
      epoch: sendEpoch,
      ivB64: enc.ivB64,
      cipherB64: enc.cipherB64,
    };

    const rawRes = await LanSync.connectAndExchange({
      host: params.host,
      port: params.port,
      expectedSpkiSha256: params.expectedSpkiSha256,
      pairingMode: false,
      frameJson: JSON.stringify(requestFrame),
    });

    const parsed = JSON.parse(rawRes.frameJson) as EncryptedEnvelopeFrame;
    if (parsed.type === 'sync_error_v1') {
      throw new SyncFrameError(
        parsed.errorCode ?? 'SYNC_ERROR',
        parsed.errorMessage || parsed.errorCode || 'Synchronisierungsfehler.',
        Number(parsed.epoch ?? 0),
      );
    }

    const respKey =
      parsed.epoch === sendEpoch
        ? epochKey
        : await this.deviceService.getEpochKeyB64(params.db, parsed.epoch);

    if (!respKey || !parsed.ivB64 || !parsed.cipherB64) {
      throw new Error('Antwort des Partnergeräts war nicht verschlüsselt.');
    }

    // Epochen-Upgrade-Nachricht beim Antworten auf sync_hello_v1 entschlüsseln
    let decryptedText: string;
    try {
      decryptedText = await this.deviceService.decryptForEpoch(
        parsed.ivB64,
        parsed.cipherB64,
        respKey,
        `fk-sync:${group.id}:${parsed.epoch}:${parsed.senderDeviceId}:${parsed.type}`,
      );
    } catch {
      decryptedText = await this.deviceService.decryptForEpoch(
        parsed.ivB64,
        parsed.cipherB64,
        respKey,
        `fk-sync:${group.id}:${parsed.epoch}:${parsed.senderDeviceId}:epoch_upgrade`,
      );
    }

    const data = JSON.parse(decryptedText) as T & { _rawResponse?: EncryptedEnvelopeFrame };
    data._rawResponse = parsed;
    return data;
  }

  public async syncWithPeer(
    peer: Pick<DiscoveredLanPeer, 'host' | 'port' | 'deviceName' | 'deviceIdPrefix' | 'deviceId'>,
    dbArg?: ISQLiteDBConnection,
  ): Promise<{
    pulledEvents: number;
    pushedEvents: number;
    conflicts: SyncConflictRecord[];
  }> {
    const db = dbArg ?? (await this.database.getDatabase());
    const devices = await this.deviceService.listDevices(db);
    const identity = await this.deviceService.getLocalIdentity(db);
    let group = await this.deviceService.getCurrentGroup(db);
    if (!group || !identity.sync_enabled) {
      throw new Error('Synchronisierung ist nicht aktiviert oder keine Familiengruppe vorhanden.');
    }

    const peerRecord = devices.find(
      d =>
        d.device_id !== identity.device_id &&
        d.status === 'active' &&
        (d.device_id === peer.deviceId || d.device_id.startsWith(peer.deviceIdPrefix)),
    );
    if (!peerRecord) {
      throw new Error(`Gerät „${peer.deviceName}“ ist nicht mehr autorisiert.`);
    }

    await this.mediaSync.fillMissingLocalPlainSha256(this.mediaAdapter, db);

    this.phase = 'connecting';
    this.lastError = null;
    await this.emitStatus(db);

    const localVector = await this.tracking.getLocalVersionVector(db);
    let helloAck: {
      vector?: VersionVector;
      epoch?: number;
      newEpoch?: number;
      newEpochKeyB64?: string;
      devices?: EpochUpgradeDeviceHint[];
    };
    try {
      helloAck = await this.sendEncryptedSyncRequest<{
        vector?: VersionVector;
        epoch?: number;
        newEpoch?: number;
        newEpochKeyB64?: string;
        devices?: EpochUpgradeDeviceHint[];
      }>({
        db,
        host: peer.host,
        port: peer.port,
        expectedSpkiSha256: peerRecord.spki_sha256,
        type: 'sync_hello_v1',
        payload: { vector: localVector, epoch: group.epoch },
      });
    } catch (error) {
      if (
        error instanceof SyncFrameError &&
        error.code === 'MISSING_EPOCH_KEY' &&
        error.peerEpoch >= 1 &&
        error.peerEpoch < group.epoch
      ) {
        const currKey = await this.deviceService.getEpochKeyB64(db, group.epoch);
        const peerEpochKey = await this.deviceService.getEpochKeyB64(db, error.peerEpoch);
        if (!currKey || !peerEpochKey) {
          throw error;
        }
        helloAck = await this.sendEncryptedSyncRequest<{
          vector?: VersionVector;
          epoch?: number;
        }>({
          db,
          host: peer.host,
          port: peer.port,
          expectedSpkiSha256: peerRecord.spki_sha256,
          type: 'sync_epoch_upgrade_v1',
          overrideEpoch: error.peerEpoch,
          payload: {
            newEpoch: group.epoch,
            newEpochKeyB64: currKey,
            devices: devices.filter(d => d.status === 'revoked' || d.status === 'active'),
          },
        });
      } else {
        throw error;
      }
    }

    if (helloAck.newEpoch && helloAck.newEpochKeyB64 && helloAck.newEpoch > group.epoch) {
      await this.applyEpochUpgradeState(
        db,
        group.id,
        helloAck.newEpoch,
        helloAck.newEpochKeyB64,
        helloAck.devices ?? [],
      );
      group = (await this.deviceService.getCurrentGroup(db))!;
      helloAck = await this.sendEncryptedSyncRequest<{
        vector?: VersionVector;
        epoch?: number;
      }>({
        db,
        host: peer.host,
        port: peer.port,
        expectedSpkiSha256: peerRecord.spki_sha256,
        type: 'sync_hello_v1',
        payload: { vector: localVector, epoch: group.epoch },
      });
    }

    this.phase = 'syncing';
    await this.emitStatus(db);

    let pulledEvents = 0;
    let pushedEvents = 0;

    // 1) Pull fehlender Ereignisse vom Partner in Batches
    let hasMore = true;
    while (hasMore) {
      const currentVector = await this.tracking.getLocalVersionVector(db);
      const pullAck = await this.sendEncryptedSyncRequest<{
        events: SyncOutboxEvent[];
        hasMore: boolean;
      }>({
        db,
        host: peer.host,
        port: peer.port,
        expectedSpkiSha256: peerRecord.spki_sha256,
        type: 'sync_pull_events_v1',
        payload: { sinceVector: currentVector, limit: EVENT_BATCH_SIZE },
      });

      if (pullAck.events.length === 0) {
        hasMore = false;
        break;
      }

      const applied = await this.conflictResolver.applyIncomingBatch(
        pullAck.events,
        peerRecord.device_id,
        db,
      );
      pulledEvents += applied.applied + applied.conflicts.length;
      hasMore = pullAck.hasMore && pullAck.events.length > 0;
    }

    // 2) Push fehlender lokaler/gerelayter Ereignisse zum Partner in Batches
    let peerVector = helloAck.vector ?? {};
    while (true) {
      const outgoing = await this.tracking.getMissingEventsForVector(
        db,
        peerVector,
        EVENT_BATCH_SIZE,
      );
      if (outgoing.length === 0) break;

      const ids = outgoing.map(e => e.event_id);
      await this.tracking.markOutboxInFlight(db, ids);
      try {
        const pushAck = await this.sendEncryptedSyncRequest<{
          ackedEventIds: string[];
          vector: VersionVector;
        }>({
          db,
          host: peer.host,
          port: peer.port,
          expectedSpkiSha256: peerRecord.spki_sha256,
          type: 'sync_push_events_v1',
          payload: { events: outgoing },
        });
        await this.tracking.markOutboxAcked(db, pushAck.ackedEventIds);
        pushedEvents += outgoing.length;
        peerVector = pushAck.vector;
      } catch (err) {
        await this.tracking.markOutboxFailed(db, ids);
        throw err;
      }
    }

    // 3) Synchronisierung noch fehlender Medien-Assets
    await this.mediaSync.syncPendingMediaWithFetcher(
      {
        fetchInfo: mediaId =>
          this.sendEncryptedSyncRequest({
            db,
            host: peer.host,
            port: peer.port,
            expectedSpkiSha256: peerRecord.spki_sha256,
            type: 'media_info_req_v1',
            payload: { mediaId },
          }),
        fetchChunk: (mediaId, offset, length) =>
          this.sendEncryptedSyncRequest({
            db,
            host: peer.host,
            port: peer.port,
            expectedSpkiSha256: peerRecord.spki_sha256,
            type: 'media_chunk_req_v1',
            payload: { mediaId, offset, length },
          }),
      },
      peerRecord.device_id,
      { db, adapter: this.mediaAdapter },
    );

    const updatedVector = await this.tracking.getLocalVersionVector(db);
    const now = new Date().toISOString();
    const vectorEntries = Object.entries(updatedVector);
    if (vectorEntries.length === 0) {
      vectorEntries.push([peerRecord.device_id, 0]);
    }
    for (const [originDeviceId, ackedSeq] of vectorEntries) {
      await db.run(
        `INSERT INTO sync_peer_watermarks (
           peer_device_id, origin_device_id, last_acked_seq, last_sync_at, last_status, last_error
         ) VALUES (?, ?, ?, ?, 'ok', NULL)
         ON CONFLICT(peer_device_id, origin_device_id) DO UPDATE SET
           last_acked_seq = MAX(sync_peer_watermarks.last_acked_seq, excluded.last_acked_seq),
           last_sync_at = excluded.last_sync_at,
           last_status = 'ok',
           last_error = NULL`,
        [peerRecord.device_id, originDeviceId, Number(ackedSeq), now],
        false,
      );
    }

    await db.run(
      `INSERT INTO sync_state_kv (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [KV_LAST_SYNC_AT, now, now],
      false,
    );
    await db.run(
      `DELETE FROM sync_state_kv WHERE key = ?`,
      [KV_LAST_SYNC_ERROR],
      false,
    );

    await this.deviceService.pushAuthorizedPeersToNative(db);
    await this.timerService.syncLocalAlarms(db);

    const conflicts = await this.tracking.getConflicts(true);
    return { pulledEvents, pushedEvents, conflicts };
  }

  public async triggerManualSync(): Promise<void> {
    if (this.syncInFlightPromise) {
      return this.syncInFlightPromise;
    }

    this.syncInFlightPromise = (async () => {
      const db = await this.database.getDatabase();
      const wifi = await LanSync.getWifiStatus();
      if (!wifi.connectedToWifi) {
        this.phase = 'failed';
        this.lastError =
          'Kein aktives WLAN. Synchronisierung ist ausschließlich im lokalen WLAN möglich.';
        await this.emitStatus(db);
        throw new Error(this.lastError);
      }

      const peers = Array.from(this.discoveredPeers.values());
      if (peers.length === 0) {
        this.phase = 'idle';
        this.lastError = null;
        await this.emitStatus(db);
        return;
      }

      this.isSyncing = true;
      this.lastError = null;
      try {
        for (const peer of peers) {
          await this.syncWithPeer(peer, db);
        }
        this.phase = 'completed';
        for (const listener of this.dataSyncedListeners) {
          listener();
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Synchronisierung fehlgeschlagen.';
        this.phase = 'failed';
        this.lastError = message;
        await db.run(
          `INSERT INTO sync_state_kv (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [KV_LAST_SYNC_ERROR, message, new Date().toISOString()],
          false,
        );
        throw error;
      } finally {
        this.isSyncing = false;
        this.syncInFlightPromise = null;
        await this.emitStatus(db);
      }
    })();

    return this.syncInFlightPromise;
  }
}
