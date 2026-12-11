import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import {
  LanSync,
  type LanRequestOptions,
  type VirtualLanBridge,
} from './lan-sync-plugin';
import { PairingService, QR_PAIRING_TTL_MS } from './pairing-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SharedTimerService } from './shared-timer-service';
import { SyncDeviceService } from './sync-device-service';
import { SYNC_PROTOCOL_VERSION } from './sync-tracking-service';
import {
  SyncEngineService,
  type IncomingPairingConfirmationRequest,
} from './sync-engine-service';
import {
  createRawSqlJsConnection,
  InMemoryDeviceMediaVault,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

interface SimDeviceNode {
  label: string;
  host: string;
  port: number;
  db: TestSqlJsConnection;
  media: InMemoryDeviceMediaVault;
  online: boolean;
  wifiConnected: boolean;
  lastPairingReq?: IncomingPairingConfirmationRequest;
}

describe('Phase 5 bis 7: QR-Kopplung, WLAN-P2P-Sync, Multi-Geräte-Konvergenz, Widerruf & Timer', () => {
  const openDbs: TestSqlJsConnection[] = [];
  let activeNode: SimDeviceNode | null = null;
  const nodesByHost = new Map<string, SimDeviceNode>();

  async function runAs<T>(node: SimDeviceNode, fn: () => Promise<T>): Promise<T> {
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

  function installVirtualNetwork(nodes: SimDeviceNode[]) {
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
        const publicKeyB64 = btoa(bin);
        return {
          spkiSha256: `${spkiSha256.slice(0, 56)}${deviceId.replace(/-/g, '').slice(0, 8)}`,
          publicKeyB64,
          certPem: '',
        };
      },
      async getDiscoveredPeers() {
        return [];
      },
      async connectAndExchange(options: LanRequestOptions) {
        const caller = activeNode!;
        if (!caller.wifiConnected) {
          throw new Error('NO_WIFI: Nur im lokalen WLAN erlaubt.');
        }
        // Öffentliche IPs blockieren wie LanSyncPlugin
        if (!options.host.startsWith('192.168.') && !options.host.startsWith('10.')) {
          throw new Error('FORBIDDEN_NON_LOCAL_IP');
        }
        const target = nodesByHost.get(options.host);
        if (!target || !target.online || !target.wifiConnected) {
          throw new Error('Gerät im WLAN nicht erreichbar.');
        }

        const callerIdentity = await SyncDeviceService.getInstance().getLocalIdentity(caller.db);
        const targetDevices = await SyncDeviceService.getInstance().listDevices(target.db);
        const callerAuthorized = targetDevices.some(
          d =>
            d.status === 'active' &&
            d.spki_sha256.toLowerCase() === callerIdentity.spki_sha256.toLowerCase(),
        );

        const targetIdentity = await SyncDeviceService.getInstance().getLocalIdentity(target.db);
        if (
          options.expectedSpkiSha256 &&
          options.expectedSpkiSha256.toLowerCase() !== targetIdentity.spki_sha256.toLowerCase()
        ) {
          throw new Error('SPKI Pinning fehlgeschlagen.');
        }

        if (!callerAuthorized && !options.pairingMode) {
          throw new Error('TLS-Handshake verweigert: Peer nicht autorisiert oder widerrufen.');
        }

        const responseJson = await runAs(target, () =>
          SyncEngineService.getInstance().processIncomingFrame(options.frameJson, {
            peerIp: caller.host,
            peerSpkiSha256: callerIdentity.spki_sha256,
            isPairingSocket: !callerAuthorized,
            db: target.db,
          }),
        );

        return {
          frameJson: responseJson,
          peerSpkiSha256: targetIdentity.spki_sha256,
        };
      },
    };

    LanSync.setVirtualBridge(bridge);
  }

  async function makeNode(label: string, host: string): Promise<SimDeviceNode> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return {
      label,
      host,
      port: 41891,
      db,
      media: new InMemoryDeviceMediaVault(label),
      online: true,
      wifiConnected: true,
    };
  }

  afterEach(async () => {
    LanSync.setVirtualBridge(null);
    activeNode = null;
    nodesByHost.clear();
    await PairingService.getInstance().cancelSession();
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  it('erzwingt QR-Code-Regeln: keine Geheime im QR, max. 120s Gültigkeit, Einmaligkeit, SAS-Abgleich & Abbruch', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    installVirtualNetwork([nodeA, nodeB]);

    await runAs(nodeA, async () => {
      await SyncDeviceService.getInstance().createFamilyGroup('Familie Test', 'Gerät A');
    });

    const epochKeyOnA = await SyncDeviceService.getInstance().getEpochKeyB64(nodeA.db, 1);
    expect(epochKeyOnA).toBeTruthy();

    const session = await runAs(nodeA, () =>
      PairingService.getInstance().createPairingSession({
        mode: 'invite',
        port: 41891,
        hostHint: nodeA.host,
      }),
    );

    // Weder Epochenschlüssel noch QR-Klartextgeheimnisse enthalten
    expect(session.qrUri.startsWith('fkpair://v1/')).toBe(true);
    expect(session.qrUri).not.toContain(epochKeyOnA!);
    expect(session.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // Nach 121s ist der QR abgelaufen
    expect(() =>
      PairingService.getInstance().parseAndValidateQrUri(
        session.qrUri,
        Date.now() + QR_PAIRING_TTL_MS + 1000,
      ),
    ).toThrow(/abgelaufen/i);

    // Sauberer Abbruch löscht aktive Sitzung ohne Nebenwirkung
    await PairingService.getInstance().cancelSession(session.sessionId);
    expect(PairingService.getInstance().getActiveSession(session.sessionId)).toBeNull();
  });

  it('koppelt Geräte via Verfahren A und Verfahren B mit identischem 6-stelligen SAS-Code und synchronisiert dezentral ohne Hauptgerät', async () => {
    const nodeA = await makeNode('Gerät A (Gründer)', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    const nodeC = await makeNode('Gerät C', '192.168.1.12');
    installVirtualNetwork([nodeA, nodeB, nodeC]);

    const engine = SyncEngineService.getInstance();
    const pairing = PairingService.getInstance();
    const deviceSvc = SyncDeviceService.getInstance();

    // 1. Gerät A gründet Familiengruppe & legt erstes Rezept an
    await runAs(nodeA, async () => {
      await deviceSvc.createFamilyGroup('Kochfamilie', 'Tablet Küche');
      const id = await new RecipeRepository().create({
        name: 'Tomatensuppe A',
        description: 'Vom Gründergerät',
        category: 'Suppen',
        default_servings: 4,
        preparation_minutes: 10,
        cooking_minutes: 20,
        ingredients: [{ name: 'Tomaten', quantity: 600, unit: 'g' }],
        steps: ['Pürieren'],
      });
      await new RecipeRepository().setFavorite(id, true);
    });

    // 2. Verfahren A: A zeigt Einladungs-QR -> B scannt -> gleicher SAS auf beiden -> bestätigen
    const inviteSess = await runAs(nodeA, () =>
      pairing.createPairingSession({ mode: 'invite', port: 41891, hostHint: nodeA.host }),
    );
    let capturedReqOnA: IncomingPairingConfirmationRequest | undefined;
    const unsub = engine.onIncomingPairingRequest(req => {
      capturedReqOnA = req;
    });

    const scannedOnB = await runAs(nodeB, () =>
      pairing.prepareScannedPairingPreview(inviteSess.qrUri),
    );
    await runAs(nodeB, () =>
      engine.initiateInviteJoinFromScannedQr({
        preview: scannedOnB.preview,
        localEphPubKeyB64: scannedOnB.localEphPubKeyB64,
      }),
    );
    unsub();

    expect(capturedReqOnA).toBeDefined();
    expect(capturedReqOnA!.sasCode).toBe(scannedOnB.preview.sasCode);
    expect(capturedReqOnA!.sasCode).toMatch(/^\d{3}-\d{3}$/);

    await runAs(nodeA, () => engine.approveIncomingInvitePairRequest(capturedReqOnA!));
    await runAs(nodeB, () =>
      engine.completeInviteJoinAfterSasConfirm({
        preview: scannedOnB.preview,
        localDeviceName: 'Handy B',
      }),
    );

    // Einmaliger QR-Code darf kein zweites Mal verwendet werden
    await expect(
      runAs(nodeC, () => pairing.prepareScannedPairingPreview(inviteSess.qrUri)),
    ).rejects.toThrow(/bereits verwendet/i);

    // B synchronisiert mit A und erhält Tomatensuppe A
    const identityA = await deviceSvc.getLocalIdentity(nodeA.db);
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: identityA.device_name,
        deviceIdPrefix: identityA.device_id.slice(0, 8),
        deviceId: identityA.device_id,
      }),
    );
    const recipesOnB = await runAs(nodeB, () => new RecipeRepository().getAll());
    expect(recipesOnB.map(r => r.name)).toContain('Tomatensuppe A');

    // 3. Verfahren B: C zeigt Beitritts-QR -> B (nicht Hauptgerät!) lädt C ein
    const joinSessOnC = await runAs(nodeC, () =>
      pairing.createPairingSession({ mode: 'join', port: 41891, hostHint: nodeC.host }),
    );
    const scanOnBForC = await runAs(nodeB, () =>
      pairing.prepareScannedPairingPreview(joinSessOnC.qrUri),
    );
    expect(scanOnBForC.preview.sasCode).toMatch(/^\d{3}-\d{3}$/);

    await runAs(nodeB, () =>
      engine.acceptJoinQrFromExistingMember({
        preview: scanOnBForC.preview,
        localEphPubKeyB64: scanOnBForC.localEphPubKeyB64,
      }),
    );
    await runAs(nodeC, () =>
      engine.finalizeJoinQrOnNewDevice({
        sessionId: joinSessOnC.sessionId,
        localDeviceName: 'Handy C',
      }),
    );

    // 4. Hauptgerät A geht dauerhaft OFFLINE -> B & C arbeiten unabhängig und konvergieren!
    nodeA.online = false;

    const timerOnB = await runAs(nodeB, async () => {
      await new RecipeRepository().create({
        name: 'Pesto-Pasta B',
        description: 'Erstellt ohne Hauptgerät',
        category: 'Pasta',
        default_servings: 3,
        preparation_minutes: 5,
        cooking_minutes: 12,
        ingredients: [{ name: 'Nudeln', quantity: 400, unit: 'g' }],
        steps: ['Kochen'],
      });
      await new PantryRepository().createItem({
        name: 'Basilikum',
        quantity: 2,
        unit: 'Bund',
        storage_location_id: null,
        best_before_date: null,
      });
      return SharedTimerService.getInstance().createTimer({
        title: 'Nudelwasser B',
        durationMinutes: 10,
      });
    });

    const identityB = await deviceSvc.getLocalIdentity(nodeB.db);
    await runAs(nodeC, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: identityB.device_name,
        deviceIdPrefix: identityB.device_id.slice(0, 8),
        deviceId: identityB.device_id,
      }),
    );

    const recipesOnC = await runAs(nodeC, () => new RecipeRepository().getAll());
    expect(recipesOnC.map(r => r.name)).toEqual(
      expect.arrayContaining(['Tomatensuppe A', 'Pesto-Pasta B']),
    );
    const pantryOnC = await runAs(nodeC, () => new PantryRepository().getAllItems());
    expect(pantryOnC.map(p => p.name)).toContain('Basilikum');

    // Gemeinsamer Timer auf C läuft auch ohne WLAN lokal weiter!
    const syncedTimerOnC = await SharedTimerService.getInstance().getTimerById(timerOnB.id, nodeC.db);
    expect(syncedTimerOnC).not.toBeNull();
    nodeC.wifiConnected = false;
    const remFuture = SharedTimerService.getInstance().computeRemainingMs(
      syncedTimerOnC!,
      Date.now() + 120_000,
    );
    expect(remFuture).toBeLessThanOrEqual(8 * 60_000 + 2_000);
    expect(remFuture).toBeGreaterThanOrEqual(7 * 60_000);
    nodeC.wifiConnected = true;

    // 5. Geräte-Widerruf: B widerruft C -> Epoche steigt auf 2 -> C wird künftig abgewiesen, A übernimmt Epoche 2 nach Reconnect!
    const identityC = await deviceSvc.getLocalIdentity(nodeC.db);
    const rev = await runAs(nodeB, () => deviceSvc.revokeDevice(identityC.device_id));
    expect(rev.newEpoch).toBe(2);

    await expect(
      runAs(nodeC, () =>
        engine.syncWithPeer({
          host: nodeB.host,
          port: nodeB.port,
          deviceName: identityB.device_name,
          deviceIdPrefix: identityB.device_id.slice(0, 8),
          deviceId: identityB.device_id,
        }),
      ),
    ).rejects.toThrow();

    // Wenn A wieder online kommt, erhält A die neue Epoche 2 und neue Daten von B
    nodeA.online = true;
    await runAs(nodeA, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: identityB.device_name,
        deviceIdPrefix: identityB.device_id.slice(0, 8),
        deviceId: identityB.device_id,
      }),
    );
    const groupOnA = await deviceSvc.getCurrentGroup(nodeA.db);
    expect(groupOnA?.epoch).toBe(2);
    const recipesOnA = await runAs(nodeA, () => new RecipeRepository().getAll());
    expect(recipesOnA.map(r => r.name)).toContain('Pesto-Pasta B');

    // Inkompatible Protokollversion wird sauber abgewiesen
    const rawIncompat = await runAs(nodeB, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'sync_hello_v1',
          protocolVersion: 99,
          minCompatibleVersion: SYNC_PROTOCOL_VERSION + 5,
          groupId: groupOnA!.id,
          senderDeviceId: identityA.device_id,
          epoch: 2,
        }),
        {
          peerIp: nodeA.host,
          peerSpkiSha256: identityA.spki_sha256,
          isPairingSocket: false,
          db: nodeB.db,
        },
      ),
    );
    expect(JSON.parse(rawIncompat).errorCode).toBe('PROTOCOL_VERSION_MISMATCH');
  });
});
