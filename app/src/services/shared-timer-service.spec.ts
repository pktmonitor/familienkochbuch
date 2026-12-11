import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import {
  LanSync,
  type LanRequestOptions,
  type VirtualLanBridge,
} from './lan-sync-plugin';
import { PairingService } from './pairing-service';
import { SharedTimerService } from './shared-timer-service';
import { SyncDeviceService } from './sync-device-service';
import { SyncEngineService } from './sync-engine-service';
import { SyncTrackingService } from './sync-tracking-service';
import {
  createRawSqlJsConnection,
  InMemoryDeviceMediaVault,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

interface SimTimerNode {
  label: string;
  host: string;
  port: number;
  db: TestSqlJsConnection;
  media: InMemoryDeviceMediaVault;
  wifiConnected: boolean;
}

describe('Phasen 9 & 11: Eigenständige Essens-Timer, UTC-Countdown, Synchronisierung & Offline-Konflikte', () => {
  const openDbs: TestSqlJsConnection[] = [];
  let activeNode: SimTimerNode | null = null;
  const nodesByHost = new Map<string, SimTimerNode>();

  async function runAs<T>(node: SimTimerNode, fn: () => Promise<T>): Promise<T> {
    const prev = activeNode;
    activeNode = node;
    SyncEngineService.getInstance().setMediaAdapter(node.media);
    try {
      return await fn();
    } finally {
      activeNode = prev;
      if (prev) {
        SyncEngineService.getInstance().setMediaAdapter(prev.media);
      }
    }
  }

  function installBridge(nodes: SimTimerNode[]) {
    nodesByHost.clear();
    for (const n of nodes) nodesByHost.set(n.host, n);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockImplementation(async () => {
      if (!activeNode) throw new Error('Kein aktiver Simulationsknoten');
      return activeNode.db;
    });

    const bridge: VirtualLanBridge = {
      async getWifiStatus() {
        const cur = activeNode!;
        return {
          connectedToWifi: cur.wifiConnected,
          localIpv4: cur.wifiConnected ? cur.host : null,
          interfaceName: cur.wifiConnected ? 'wlan0' : null,
          hasLocalNetworkPermission: true,
          hasCameraPermission: true,
          sdkInt: 35,
        };
      },
      async ensureDeviceIdentity(deviceId: string) {
        const kp = await globalThis.crypto.subtle.generateKey(
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['sign', 'verify'],
        );
        const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', kp.publicKey));
        const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', spki));
        const spkiSha256 = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
        let bin = '';
        for (const byte of spki) bin += String.fromCharCode(byte);
        return {
          spkiSha256: `${spkiSha256.slice(0, 56)}${deviceId.replace(/-/g, '').slice(0, 8)}`,
          publicKeyB64: btoa(bin),
          certPem: '',
        };
      },
      async getDiscoveredPeers() {
        return [];
      },
      async connectAndExchange(options: LanRequestOptions) {
        const caller = activeNode!;
        if (!caller.wifiConnected) {
          throw new Error('NO_WIFI');
        }
        const target = nodesByHost.get(options.host);
        if (!target || !target.wifiConnected) {
          throw new Error('Peer offline');
        }
        const callerId = await SyncDeviceService.getInstance().getLocalIdentity(caller.db);
        const targetDevices = await SyncDeviceService.getInstance().listDevices(target.db);
        const callerAuthorized = targetDevices.some(
          d =>
            d.status === 'active' &&
            d.spki_sha256.toLowerCase() === callerId.spki_sha256.toLowerCase(),
        );
        const targetId = await SyncDeviceService.getInstance().getLocalIdentity(target.db);
        const responseJson = await runAs(target, () =>
          SyncEngineService.getInstance().processIncomingFrame(options.frameJson, {
            peerIp: caller.host,
            peerSpkiSha256: callerId.spki_sha256,
            isPairingSocket: !callerAuthorized,
            db: target.db,
          }),
        );
        return {
          frameJson: responseJson,
          peerSpkiSha256: targetId.spki_sha256,
        };
      },
    };
    LanSync.setVirtualBridge(bridge);
  }

  async function makeNode(label: string, host: string): Promise<SimTimerNode> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return {
      label,
      host,
      port: 41891,
      db,
      media: new InMemoryDeviceMediaVault(label),
      wifiConnected: true,
    };
  }

  async function pairNodes(nodeA: SimTimerNode, nodeB: SimTimerNode) {
    const engine = SyncEngineService.getInstance();
    const deviceSvc = SyncDeviceService.getInstance();
    await runAs(nodeA, () => deviceSvc.createFamilyGroup('Familie Timer', 'Gerät A'));

    let pendingReq: Parameters<typeof engine.approveIncomingInvitePairRequest>[0] | null = null;
    const unsub = engine.onIncomingPairingRequest(req => {
      pendingReq = req;
    });

    const session = await runAs(nodeA, () =>
      PairingService.getInstance().createPairingSession({
        mode: 'invite',
        port: 41891,
        hostHint: nodeA.host,
      }),
    );
    const scannedOnB = await runAs(nodeB, () =>
      PairingService.getInstance().prepareScannedPairingPreview(session.qrUri),
    );
    await runAs(nodeB, () =>
      engine.initiateInviteJoinFromScannedQr({
        preview: scannedOnB.preview,
        localEphPubKeyB64: scannedOnB.localEphPubKeyB64,
      }),
    );
    await runAs(nodeA, () => engine.approveIncomingInvitePairRequest(pendingReq!));
    await runAs(nodeB, () =>
      engine.completeInviteJoinAfterSasConfirm({
        preview: scannedOnB.preview,
        localDeviceName: 'Gerät B',
      }),
    );
    unsub();
  }

  afterEach(async () => {
    LanSync.setVirtualBridge(null);
    activeNode = null;
    nodesByHost.clear();
    await PairingService.getInstance().cancelSession();
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  it('speichert UTC-Zeitstempel, berechnet Countdown über target_finished_at und behandelt Uhrzeitsprünge & Neustart', async () => {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);

    const timerSvc = SharedTimerService.getInstance();
    const t0 = Date.UTC(2026, 5, 10, 10, 0, 0);

    // Timer 1 mit Minuten + Sekunden + Rezept-ID anlegen
    const t1 = await timerSvc.createTimer(
      {
        title: 'Lasagne im Ofen',
        durationMinutes: 25,
        durationSeconds: 30,
        recipeId: 'recipe-lasagne-1',
        nowMs: t0,
      },
      db,
    );

    // Timer 2 parallel anlegen (Nudelwasser)
    const t2 = await timerSvc.createTimer(
      {
        title: 'Nudelwasser',
        durationMinutes: 8,
        durationSeconds: 0,
        nowMs: t0,
      },
      db,
    );

    expect(t1.duration_ms).toBe(25 * 60_000 + 30_000);
    expect(t1.started_at).toBe('2026-06-10T10:00:00.000Z');
    expect(t1.target_finished_at).toBe('2026-06-10T10:25:30.000Z');
    expect(t1.recipe_id).toBe('recipe-lasagne-1');
    expect(t1.created_by_device_id).toBeTruthy();

    const active = await timerSvc.listTimers({ db, nowMs: t0 });
    expect(active.map(t => t.id)).toEqual([t1.id, t2.id]);

    // Nach 5 Minuten (simulierter App-Neustart: reines Lesen aus target_finished_at)
    const tAfter5m = t0 + 5 * 60_000;
    const rem1 = timerSvc.computeRemainingMs(t1, tAfter5m);
    expect(rem1).toBe(20 * 60_000 + 30_000);

    // Zurückgestellte Systemuhr darf die verbleibende Zeit niemals über remaining_ms hinaus verlängern
    const tBackwards = t0 - 60 * 60_000;
    expect(timerSvc.computeRemainingMs(t1, tBackwards)).toBe(t1.remaining_ms);

    // Pausieren bei t0 + 5m, nach Pause umbenennen und bei t0 + 10m fortsetzen
    const paused = await timerSvc.pauseTimer(t1.id, db, tAfter5m);
    expect(paused.state).toBe('paused');
    expect(paused.paused_at).toBe('2026-06-10T10:05:00.000Z');
    expect(paused.target_finished_at).toBeNull();
    expect(paused.remaining_ms).toBe(20 * 60_000 + 30_000);

    const renamed = await timerSvc.renameTimer(t1.id, 'Spinat-Lasagne', db, tAfter5m + 10_000);
    expect(renamed.title).toBe('Spinat-Lasagne');

    const tResume = t0 + 10 * 60_000;
    const resumed = await timerSvc.resumeTimer(t1.id, db, tResume);
    expect(resumed.state).toBe('running');
    expect(resumed.paused_at).toBeNull();
    expect(resumed.target_finished_at).toBe('2026-06-10T10:30:30.000Z');

    // Timer 2 läuft bei t0 + 8m ab -> automatisch completed mit completion_source='auto'
    const listedAfterT2 = await timerSvc.listTimers({
      includeFinished: true,
      db,
      nowMs: t0 + 8 * 60_000,
    });
    const completedT2 = listedAfterT2.find(t => t.id === t2.id);
    expect(completedT2?.state).toBe('completed');
    expect(completedT2?.remaining_ms).toBe(0);
    expect(completedT2?.completion_source).toBe('auto');

    // Timer 1 abbrechen & anschließend löschen (inkl. Tombstone für Sync)
    await timerSvc.cancelTimer(t1.id, db, tResume + 5_000);
    const afterCancel = await timerSvc.getTimerById(t1.id, db);
    expect(afterCancel?.state).toBe('cancelled');

    await timerSvc.deleteTimer(t1.id, db);
    expect(await timerSvc.getTimerById(t1.id, db)).toBeNull();
    const tombRes = await db.query(
      `SELECT entity_id FROM sync_tombstones WHERE entity_type = 'shared_timer' AND entity_id = ?`,
      [t1.id],
    );
    expect((tombRes.values ?? []).length).toBe(1);
  });

  it('synchronisiert Erstellen, Umbenennen, Pause, Fortsetzen, Abschluss und Löschen zwischen Geräten', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    installBridge([nodeA, nodeB]);
    await pairNodes(nodeA, nodeB);

    const timerSvc = SharedTimerService.getInstance();
    const engine = SyncEngineService.getInstance();
    const identityB = await SyncDeviceService.getInstance().getLocalIdentity(nodeB.db);
    const identityA = await SyncDeviceService.getInstance().getLocalIdentity(nodeA.db);

    const syncBtoA = () =>
      runAs(nodeA, () =>
        engine.syncWithPeer({
          host: nodeB.host,
          port: nodeB.port,
          deviceName: identityB.device_name,
          deviceIdPrefix: identityB.device_id.slice(0, 8),
          deviceId: identityB.device_id,
        }),
      );
    const syncAtoB = () =>
      runAs(nodeB, () =>
        engine.syncWithPeer({
          host: nodeA.host,
          port: nodeA.port,
          deviceName: identityA.device_name,
          deviceIdPrefix: identityA.device_id.slice(0, 8),
          deviceId: identityA.device_id,
        }),
      );

    // 1. A legt Timer an & sync zu B
    const tA = await runAs(nodeA, () =>
      timerSvc.createTimer({
        title: 'Brot backen',
        durationMinutes: 45,
        durationSeconds: 15,
      }),
    );
    await syncBtoA();

    const onB1 = await timerSvc.getTimerById(tA.id, nodeB.db);
    expect(onB1?.title).toBe('Brot backen');
    expect(onB1?.duration_ms).toBe(45 * 60_000 + 15_000);
    expect(onB1?.target_finished_at).toBe(tA.target_finished_at);

    // 2. B benennt um & pausiert -> sync zurück nach A
    await runAs(nodeB, async () => {
      await timerSvc.renameTimer(tA.id, 'Sauerteigbrot');
      await timerSvc.pauseTimer(tA.id);
    });
    await syncBtoA();

    const onA2 = await timerSvc.getTimerById(tA.id, nodeA.db);
    expect(onA2?.title).toBe('Sauerteigbrot');
    expect(onA2?.state).toBe('paused');

    // 3. A setzt fort & schließt manuell ab -> sync zu B
    await runAs(nodeA, async () => {
      await timerSvc.resumeTimer(tA.id);
      await timerSvc.completeTimer(tA.id, { source: 'manual' });
    });
    await syncAtoB();

    const onB3 = await timerSvc.getTimerById(tA.id, nodeB.db);
    expect(onB3?.state).toBe('completed');
    expect(onB3?.completion_source).toBe('manual');

    // 4. B löscht Timer -> Tombstone entfernt ihn auf A
    await runAs(nodeB, () => timerSvc.deleteTimer(tA.id));
    await syncBtoA();
    expect(await timerSvc.getTimerById(tA.id, nodeA.db)).toBeNull();
  });

  it('löst Offline-Konflikte sauber: vor Ablauf pausierter Timer gewinnt gegen passiven Auto-Ablauf & protokolliert Konflikt', async () => {
    vi.useFakeTimers();
    const baseMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    vi.setSystemTime(baseMs);

    const nodeA = await makeNode('Gerät A', '192.168.1.20');
    const nodeB = await makeNode('Gerät B', '192.168.1.21');
    installBridge([nodeA, nodeB]);
    await pairNodes(nodeA, nodeB);

    const timerSvc = SharedTimerService.getInstance();
    const engine = SyncEngineService.getInstance();
    const identityA = await SyncDeviceService.getInstance().getLocalIdentity(nodeA.db);
    const identityB = await SyncDeviceService.getInstance().getLocalIdentity(nodeB.db);

    // Timer um 12:00 auf B mit 10 Minuten anlegen und auf A synchronisieren
    const timer = await runAs(nodeB, () =>
      timerSvc.createTimer({
        title: 'Auflauf',
        durationMinutes: 10,
        nowMs: baseMs,
      }),
    );
    await runAs(nodeA, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: identityB.device_name,
        deviceIdPrefix: identityB.device_id.slice(0, 8),
        deviceId: identityB.device_id,
      }),
    );

    // Beide Geräte sind offline:
    nodeA.wifiConnected = false;
    nodeB.wifiConnected = false;

    // 12:05 Uhr: A pausiert den Timer offline
    const pauseMs = baseMs + 5 * 60_000;
    vi.setSystemTime(pauseMs);
    await runAs(nodeA, () => timerSvc.pauseTimer(timer.id, nodeA.db, pauseMs));

    // 12:11 Uhr: B läuft offline passiv in den automatischen Ablauf
    const expireMs = baseMs + 11 * 60_000;
    vi.setSystemTime(expireMs);
    await runAs(nodeB, () =>
      timerSvc.listTimers({ includeFinished: true, db: nodeB.db, nowMs: expireMs }),
    );
    const expiredOnB = await timerSvc.getTimerById(timer.id, nodeB.db);
    expect(expiredOnB?.state).toBe('completed');
    expect(expiredOnB?.completion_source).toBe('auto');

    // Geräte gehen wieder ins WLAN und synchronisieren
    nodeA.wifiConnected = true;
    nodeB.wifiConnected = true;

    await runAs(nodeA, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: identityB.device_name,
        deviceIdPrefix: identityB.device_id.slice(0, 8),
        deviceId: identityB.device_id,
      }),
    );
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: identityA.device_name,
        deviceIdPrefix: identityA.device_id.slice(0, 8),
        deviceId: identityA.device_id,
      }),
    );

    // Intentionale Pause auf A muss auf BEIDEN Geräten erhalten bleiben!
    const finalA = await timerSvc.getTimerById(timer.id, nodeA.db);
    const finalB = await timerSvc.getTimerById(timer.id, nodeB.db);
    expect(finalA?.state).toBe('paused');
    expect(finalA?.remaining_ms).toBe(5 * 60_000);
    expect(finalB?.state).toBe('paused');
    expect(finalB?.remaining_ms).toBe(5 * 60_000);

    // Konflikt darf nicht stillschweigend verworfen werden, sondern wird protokolliert
    const conflictsOnA = await runAs(nodeA, () => SyncTrackingService.getInstance().getConflicts(true));
    expect(conflictsOnA.some(c => c.entity_type === 'shared_timer' && c.entity_id === timer.id)).toBe(true);
  });
});
