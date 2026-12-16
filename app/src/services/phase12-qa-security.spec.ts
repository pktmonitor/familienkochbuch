import { afterEach, describe, expect, it, vi } from 'vitest';
import { CookingHistoryRepository } from './cooking-history-repository';
import { DatabaseService } from './database-service';
import { FamilyRepository } from './family-repository';
import {
  LanSync,
  type LanRequestOptions,
  type VirtualLanBridge,
} from './lan-sync-plugin';
import { PairingService, QR_PAIRING_TTL_MS } from './pairing-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SharedTimerService } from './shared-timer-service';
import { SyncConflictResolver } from './sync-conflict-resolver';
import { SyncDeviceService } from './sync-device-service';
import {
  SyncEngineService,
  type IncomingPairingConfirmationRequest,
} from './sync-engine-service';
import { SYNC_PROTOCOL_VERSION, SyncTrackingService } from './sync-tracking-service';
import {
  createRawSqlJsConnection,
  createSqlJsConnectionFromSnapshot,
  InMemoryDeviceMediaVault,
  type TestSqlJsConnection,
} from './test-sqljs-helper';
import { WeeklyPlanRepository } from './weekly-plan-repository';

interface SimDeviceNode {
  label: string;
  host: string;
  subnetPrefix: string;
  port: number;
  db: TestSqlJsConnection;
  media: InMemoryDeviceMediaVault;
  online: boolean;
  wifiConnected: boolean;
  apIsolated: boolean;
}

function encodeBase64UrlJson(obj: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `fkpair://v1/${b64}`;
}

describe('Phase 12 QA & Sicherheit: Vollständige Abnahme-Matrix', () => {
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
        return {
          spkiSha256: `${spkiSha256.slice(0, 56)}${deviceId.replace(/-/g, '').slice(0, 8)}`,
          publicKeyB64: btoa(bin),
          certPem: '',
        };
      },
      async getDiscoveredPeers() {
        const cur = activeNode!;
        if (!cur.wifiConnected || cur.apIsolated) return [];
        const peers: Array<{
          serviceName: string;
          host: string;
          port: number;
          deviceIdPrefix: string;
          deviceName: string;
          groupHash: string;
          mode: 'sync' | 'pair';
          epoch: number;
        }> = [];
        for (const n of nodesByHost.values()) {
          if (
            n !== cur &&
            n.online &&
            n.wifiConnected &&
            !n.apIsolated &&
            n.subnetPrefix === cur.subnetPrefix
          ) {
            const id = await SyncDeviceService.getInstance().getLocalIdentity(n.db);
            const grp = await SyncDeviceService.getInstance().getCurrentGroup(n.db);
            if (!grp) continue;
            const grpHash = await SyncDeviceService.getInstance().computeGroupHash(grp.id);
            peers.push({
              serviceName: `fk-${id.device_id.slice(0, 8)}`,
              host: n.host,
              port: n.port,
              deviceIdPrefix: id.device_id.slice(0, 8),
              deviceName: id.device_name,
              groupHash: grpHash,
              mode: 'sync',
              epoch: grp.epoch,
            });
          }
        }
        return peers;
      },
      async connectAndExchange(options: LanRequestOptions) {
        const caller = activeNode!;
        if (!caller.wifiConnected) {
          throw new Error('NO_WIFI: Kein aktives lokales WLAN verbunden.');
        }
        const isPrivate =
          options.host.startsWith('192.168.') ||
          options.host.startsWith('10.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(options.host) ||
          options.host.startsWith('169.254.');
        if (!isPrivate) {
          throw new Error('FORBIDDEN_NON_LOCAL_IP');
        }
        const target = nodesByHost.get(options.host);
        if (
          !target ||
          !target.online ||
          !target.wifiConnected ||
          caller.apIsolated ||
          target.apIsolated ||
          caller.subnetPrefix !== target.subnetPrefix
        ) {
          throw new Error('Peer im lokalen WLAN nicht erreichbar (AP-Isolation/anderes Subnetz).');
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
          throw new Error('SPKI-Pinning fehlgeschlagen.');
        }

        if (!callerAuthorized && !options.pairingMode) {
          throw new Error('TLS-Handshake verweigert: Unbekanntes oder widerrufenes Gerät.');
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

  async function makeNode(
    label: string,
    host: string,
    subnetPrefix = '192.168.1.',
  ): Promise<SimDeviceNode> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return {
      label,
      host,
      subnetPrefix,
      port: 41891,
      db,
      media: new InMemoryDeviceMediaVault(label),
      online: true,
      wifiConnected: true,
      apIsolated: false,
    };
  }

  async function pairNodesViaInvite(inviter: SimDeviceNode, joiner: SimDeviceNode, joinerName: string) {
    const engine = SyncEngineService.getInstance();
    const pairing = PairingService.getInstance();
    const session = await runAs(inviter, () =>
      pairing.createPairingSession({ mode: 'invite', port: 41891, hostHint: inviter.host }),
    );
    let capturedReq: IncomingPairingConfirmationRequest | undefined;
    const unsub = engine.onIncomingPairingRequest(req => {
      capturedReq = req;
    });

    const scanned = await runAs(joiner, () => pairing.prepareScannedPairingPreview(session.qrUri));
    await runAs(joiner, () =>
      engine.initiateInviteJoinFromScannedQr({
        preview: scanned.preview,
        localEphPubKeyB64: scanned.localEphPubKeyB64,
      }),
    );
    unsub();

    expect(capturedReq?.sasCode).toBe(scanned.preview.sasCode);
    await runAs(inviter, () => engine.approveIncomingInvitePairRequest(capturedReq!));
    await runAs(joiner, () =>
      engine.completeInviteJoinAfterSasConfirm({
        preview: scanned.preview,
        localDeviceName: joinerName,
      }),
    );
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

  it('Sektion 1 & 6: lehnt manipulierte QR-Codes, unbekannte Geräte, falsche Pairing-Frames und Pairing-Socket-Missbrauch sicher ab', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    const rogue = await makeNode('Angreifer R', '192.168.1.99');
    installVirtualNetwork([nodeA, nodeB, rogue]);

    const pairing = PairingService.getInstance();
    const deviceSvc = SyncDeviceService.getInstance();
    const engine = SyncEngineService.getInstance();

    await runAs(nodeA, () => deviceSvc.createFamilyGroup('Sicherheitstest', 'Gerät A'));
    const validInvite = await runAs(nodeA, () =>
      pairing.createPairingSession({ mode: 'invite', port: 41891, hostHint: nodeA.host }),
    );
    const basePayload = validInvite.qrPayload;

    // 1. Manipulierte QR-Codes strikt abweisen
    expect(() => pairing.parseAndValidateQrUri('https://evil.example/pair')).toThrow(/Ungültiger QR-Code/i);

    expect(() =>
      pairing.parseAndValidateQrUri(
        encodeBase64UrlJson({ ...basePayload, hostHint: '8.8.8.8' }),
      ),
    ).toThrow(/nicht-lokale Zieladresse/i);

    expect(() =>
      pairing.parseAndValidateQrUri(
        encodeBase64UrlJson({ ...basePayload, hostHint: '127.0.0.1' }),
      ),
    ).toThrow(/nicht-lokale Zieladresse/i);

    expect(() =>
      pairing.parseAndValidateQrUri(
        encodeBase64UrlJson({ ...basePayload, senderSpkiSha256: 'deadbeef' }),
      ),
    ).toThrow(/Fingerabdruck/i);

    expect(() =>
      pairing.parseAndValidateQrUri(
        encodeBase64UrlJson({ ...basePayload, port: 443 }),
      ),
    ).toThrow(/Port/i);

    expect(() =>
      pairing.parseAndValidateQrUri(
        encodeBase64UrlJson({
          ...basePayload,
          expiresAtMs: Date.now() + QR_PAIRING_TTL_MS + 600_000,
        }),
      ),
    ).toThrow(/unplausibel/i);

    // 2. Unbekanntes Gerät wird bei Pairing-Socket & Sync-Protokoll abgewiesen
    const groupA = (await deviceSvc.getCurrentGroup(nodeA.db))!;
    const rogueIdentity = await runAs(rogue, () => deviceSvc.getLocalIdentity(rogue.db));

    const rogueSyncAttempt = await runAs(nodeA, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'sync_hello_v1',
          protocolVersion: SYNC_PROTOCOL_VERSION,
          minCompatibleVersion: 1,
          groupId: groupA.id,
          senderDeviceId: rogueIdentity.device_id,
          epoch: 1,
          ivB64: 'AAAA',
          cipherB64: 'BBBB',
        }),
        {
          peerIp: rogue.host,
          peerSpkiSha256: rogueIdentity.spki_sha256,
          isPairingSocket: false,
          db: nodeA.db,
        },
      ),
    );
    expect(JSON.parse(rogueSyncAttempt).errorCode).toBe('DEVICE_REVOKED_OR_UNAUTHORIZED');

    // Sync-Nachricht über Pairing-Socket wird abgewiesen
    const pairingSocketAttempt = await runAs(nodeA, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'sync_hello_v1',
          protocolVersion: SYNC_PROTOCOL_VERSION,
          minCompatibleVersion: 1,
          groupId: groupA.id,
          senderDeviceId: rogueIdentity.device_id,
          epoch: 1,
        }),
        {
          peerIp: rogue.host,
          peerSpkiSha256: rogueIdentity.spki_sha256,
          isPairingSocket: true,
          db: nodeA.db,
        },
      ),
    );
    expect(JSON.parse(pairingSocketAttempt).errorCode).toBe('UNAUTHORIZED_PAIRING_SOCKET');

    // 3. Manipulierter Ephemeral Key in pair_hello_v1 liefert strukturierten pair_error_v1
    const badHello = await runAs(nodeA, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'pair_hello_v1',
          sessionId: validInvite.sessionId,
          initiatorDeviceId: rogueIdentity.device_id,
          initiatorName: 'Fake',
          initiatorSpkiSha256: rogueIdentity.spki_sha256,
          initiatorPublicKeyB64: rogueIdentity.public_key_b64,
          initiatorEphPubKeyB64: 'ungueltiger-schluessel',
        }),
        {
          peerIp: rogue.host,
          peerSpkiSha256: rogueIdentity.spki_sha256,
          isPairingSocket: true,
          db: nodeA.db,
        },
      ),
    );
    expect(JSON.parse(badHello).errorCode).toBe('INVALID_EPHEMERAL_KEY');

    // 4. Manipuliertes pair_deliver_bundle_v1 blockiert laufende Join-Sitzung auf B nicht
    const joinSessOnB = await runAs(nodeB, () =>
      pairing.createPairingSession({ mode: 'join', port: 41891, hostHint: nodeB.host }),
    );
    const badDeliver = await runAs(nodeB, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'pair_deliver_bundle_v1',
          sessionId: joinSessOnB.sessionId,
          ivB64: 'AAAAAAAAAAAA',
          cipherB64: 'BBBBBBBBBBBB',
          responderDeviceId: rogueIdentity.device_id,
          responderEphPubKeyB64: validInvite.ephPubKeyB64,
        }),
        {
          peerIp: rogue.host,
          peerSpkiSha256: rogueIdentity.spki_sha256,
          isPairingSocket: true,
          db: nodeB.db,
        },
      ),
    );
    expect(JSON.parse(badDeliver).errorCode).toBe('INVALID_PAIR_BUNDLE');
    expect(pairing.getActiveSession(joinSessOnB.sessionId)).not.toBeNull();

    // Legitime Kopplung über genau dieselbe Join-Sitzung funktioniert weiterhin
    const scanA = await runAs(nodeA, () => pairing.prepareScannedPairingPreview(joinSessOnB.qrUri));
    await runAs(nodeA, () =>
      engine.acceptJoinQrFromExistingMember({
        preview: scanA.preview,
        localEphPubKeyB64: scanA.localEphPubKeyB64,
      }),
    );
    await runAs(nodeB, () =>
      engine.finalizeJoinQrOnNewDevice({
        sessionId: joinSessOnB.sessionId,
        localDeviceName: 'Gerät B',
      }),
    );
    expect((await deviceSvc.getCurrentGroup(nodeB.db))?.id).toBe(groupA.id);

    // 5. Manipulierter E2E-Ciphertext (AES-256-GCM) wird abgewiesen
    const idB = await runAs(nodeB, () => deviceSvc.getLocalIdentity(nodeB.db));
    const tamperedSync = await runAs(nodeA, () =>
      engine.processIncomingFrame(
        JSON.stringify({
          type: 'sync_hello_v1',
          protocolVersion: SYNC_PROTOCOL_VERSION,
          minCompatibleVersion: 1,
          groupId: groupA.id,
          senderDeviceId: idB.device_id,
          epoch: 1,
          ivB64: 'AAAAAAAAAAAAAAAA',
          cipherB64: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        }),
        {
          peerIp: nodeB.host,
          peerSpkiSha256: idB.spki_sha256,
          isPairingSocket: false,
          db: nodeA.db,
        },
      ),
    );
    expect(JSON.parse(tamperedSync).errorCode).toBe('DECRYPT_FAILED');
  });

  it('Sektion 1 & 6: propagiert Epochen-Rotation und Gerätewiderruf auch wenn das widerrufende Gerät initiiert, und weist gerelayte Events widerrufener Geräte ab', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    const nodeC = await makeNode('Gerät C', '192.168.1.12');
    installVirtualNetwork([nodeA, nodeB, nodeC]);

    const deviceSvc = SyncDeviceService.getInstance();
    const engine = SyncEngineService.getInstance();

    await runAs(nodeA, () => deviceSvc.createFamilyGroup('Familie Widerruf', 'Gerät A'));
    await pairNodesViaInvite(nodeA, nodeB, 'Gerät B');
    await pairNodesViaInvite(nodeA, nodeC, 'Gerät C');

    const idA = await deviceSvc.getLocalIdentity(nodeA.db);
    const idB = await deviceSvc.getLocalIdentity(nodeB.db);
    const idC = await deviceSvc.getLocalIdentity(nodeC.db);

    // B synchronisiert zunächst mit A, damit B Gerät C als aktives Mitglied kennt
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    // A widerruft Gerät C -> Epoch steigt auf A auf 2
    const rev = await runAs(nodeA, () => deviceSvc.revokeDevice(idC.device_id));
    expect(rev.newEpoch).toBe(2);

    // A initiiert aktiv Sync zu B (A ist in Epoche 2, B noch in Epoche 1!)
    await runAs(nodeA, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: idB.device_name,
        deviceIdPrefix: idB.device_id.slice(0, 8),
        deviceId: idB.device_id,
      }),
    );

    const groupOnB = await deviceSvc.getCurrentGroup(nodeB.db);
    expect(groupOnB?.epoch).toBe(2);
    const cOnB = (await deviceSvc.listDevices(nodeB.db)).find(d => d.device_id === idC.device_id);
    expect(cOnB?.status).toBe('revoked');

    // Ein altes/gerelaytes Outbox-Event mit Ursprung auf dem widerrufenen Gerät C wird abgewiesen
    await runAs(nodeC, () =>
      new RecipeRepository().create({
        name: 'Verbotenes Rezept C',
        description: '',
        category: 'Dessert',
        default_servings: 2,
        preparation_minutes: 5,
        cooking_minutes: 5,
        ingredients: [{ name: 'Zucker', quantity: 50, unit: 'g' }],
        steps: ['Rühren'],
      }),
    );
    const allPendingFromC = await SyncTrackingService.getInstance().getMissingEventsForVector(nodeC.db, {}, 200);
    const forbiddenRecipeEvents = allPendingFromC.filter(
      e => e.origin_device_id === idC.device_id && e.entity_type === 'recipe',
    );
    expect(forbiddenRecipeEvents.length).toBeGreaterThan(0);

    const batchRes = await runAs(nodeB, () =>
      SyncConflictResolver.getInstance().applyIncomingBatch(forbiddenRecipeEvents, idA.device_id, nodeB.db),
    );
    expect(batchRes.rejectedCount).toBe(forbiddenRecipeEvents.length);
    const recipesOnB = await runAs(nodeB, () => new RecipeRepository().getAll());
    expect(recipesOnB.map(r => r.name)).not.toContain('Verbotenes Rezept C');
  });

  it('Sektion 2: arbeitet ohne Internet, blockiert Mobilfunk/öffentliche IPs/AP-Isolation und erholt sich nach WLAN-Abbruch & App-Neustart', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10', '192.168.1.');
    const nodeB = await makeNode('Gerät B', '192.168.1.11', '192.168.1.');
    const otherWifi = await makeNode('Gerät Fremd-WLAN', '10.0.5.20', '10.0.5.');
    installVirtualNetwork([nodeA, nodeB, otherWifi]);

    const fetchSpy = vi.fn(() => {
      throw new Error('Netzwerkzugriff nach außen verboten!');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const deviceSvc = SyncDeviceService.getInstance();
    const engine = SyncEngineService.getInstance();
    const tracking = SyncTrackingService.getInstance();

    await runAs(nodeA, () => deviceSvc.createFamilyGroup('Netztest', 'Gerät A'));
    await pairNodesViaInvite(nodeA, nodeB, 'Gerät B');

    const idA = await deviceSvc.getLocalIdentity(nodeA.db);
    const idB = await deviceSvc.getLocalIdentity(nodeB.db);

    // 1. Mobilfunk / kein WLAN: Sync bricht sauber mit lokalem Hinweis ab
    nodeA.wifiConnected = false;
    await expect(runAs(nodeA, () => engine.triggerManualSync())).rejects.toThrow(/Kein aktives WLAN/i);
    await expect(
      runAs(nodeA, () =>
        LanSync.connectAndExchange({
          host: '93.184.216.34',
          port: 41891,
          frameJson: '{}',
        }),
      ),
    ).rejects.toThrow();

    // 2. Öffentliche IP auch bei aktivem WLAN verboten
    nodeA.wifiConnected = true;
    await expect(
      runAs(nodeA, () =>
        LanSync.connectAndExchange({
          host: '93.184.216.34',
          port: 41891,
          frameJson: '{}',
        }),
      ),
    ).rejects.toThrow(/FORBIDDEN_NON_LOCAL_IP/);

    // 3. Gerät im anderen WLAN (anderes Subnetz) bzw. AP-Isolation wird nicht erreicht
    nodeB.apIsolated = true;
    await expect(
      runAs(nodeA, () =>
        engine.syncWithPeer({
          host: nodeB.host,
          port: nodeB.port,
          deviceName: idB.device_name,
          deviceIdPrefix: idB.device_id.slice(0, 8),
          deviceId: idB.device_id,
        }),
      ),
    ).rejects.toThrow(/nicht erreichbar/i);
    await expect(runAs(nodeA, () => LanSync.getWifiStatus())).resolves.toMatchObject({
      connectedToWifi: true,
    });
    expect(await runAs(otherWifi, () => LanSync.getWifiStatus())).toBeTruthy();

    // 4. Outbox-Eintrag anlegen, Verbindungsabbruch über App-Neustart simulieren -> anschließender Sync konvergiert
    nodeB.apIsolated = false;
    await runAs(nodeA, () =>
      new RecipeRepository().create({
        name: 'Neustart-Eintopf',
        description: 'Überlebt App-Neustart und WLAN-Abbruch',
        category: 'Suppen',
        default_servings: 4,
        preparation_minutes: 10,
        cooking_minutes: 25,
        ingredients: [{ name: 'Linsen', quantity: 250, unit: 'g' }],
        steps: ['Kochen'],
      }),
    );

    // Simulierten App-Neustart auf Gerät A durchführen (SQLite-Snapshot exportieren, schließen, neu öffnen)
    const snapshotBytes = nodeA.db.exportBytes();
    await nodeA.db.close();
    const reopenedDb = await createSqlJsConnectionFromSnapshot(snapshotBytes);
    openDbs.push(reopenedDb);
    nodeA.db = reopenedDb;

    // Markiere einen künstlich hängengebliebenen in_flight-Zustand und stelle über recoverInterruptedTransfers wieder her
    await reopenedDb.run(`UPDATE sync_outbox SET sync_status = 'in_flight'`);
    await tracking.recoverInterruptedTransfers(reopenedDb);
    const pendingAfterRestart = await tracking.getMissingEventsForVector(reopenedDb, {}, 200);
    expect(pendingAfterRestart.some(e => e.entity_type === 'recipe')).toBe(true);

    // Synchronisierung nach Reconnect ohne Internetzugang (fetch wurde 0-mal aufgerufen)
    await runAs(nodeA, () =>
      engine.syncWithPeer({
        host: nodeB.host,
        port: nodeB.port,
        deviceName: idB.device_name,
        deviceIdPrefix: idB.device_id.slice(0, 8),
        deviceId: idB.device_id,
      }),
    );

    const recipesOnB = await runAs(nodeB, () => new RecipeRepository().getAll());
    expect(recipesOnB.map(r => r.name)).toContain('Neustart-Eintopf');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Verhindere ungenutzte Variable Warnung
    expect(idA.device_id).toBeTruthy();
  });

  it('Sektion 3: synchronisiert alle Fachbereiche, löst gleichzeitige Offline-Änderungen konsistent und bleibt bei doppelter Übertragung idempotent', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    installVirtualNetwork([nodeA, nodeB]);

    const deviceSvc = SyncDeviceService.getInstance();
    const engine = SyncEngineService.getInstance();

    await runAs(nodeA, () => deviceSvc.createFamilyGroup('Volltest', 'Gerät A'));
    await pairNodesViaInvite(nodeA, nodeB, 'Gerät B');

    const idA = await deviceSvc.getLocalIdentity(nodeA.db);
    const idB = await deviceSvc.getLocalIdentity(nodeB.db);

    let recipe1Id = '';
    let recipe2Id = '';
    let memberId = '';

    await runAs(nodeA, async () => {
      const recipeRepo = new RecipeRepository();
      recipe1Id = await recipeRepo.create({
        name: 'Kaiserschmarrn',
        description: 'Süßspeise',
        category: 'Dessert',
        default_servings: 2,
        preparation_minutes: 10,
        cooking_minutes: 15,
        ingredients: [{ name: 'Mehl', quantity: 200, unit: 'g' }],
        steps: ['Ausbacken'],
      });
      await recipeRepo.update(recipe1Id, {
        name: 'Kaiserschmarrn Klassik',
        description: 'Mit Rosinen',
        category: 'Dessert',
        default_servings: 3,
        preparation_minutes: 12,
        cooking_minutes: 15,
        ingredients: [{ name: 'Mehl', quantity: 250, unit: 'g' }],
        steps: ['Ausbacken', 'Zupfen'],
      });

      recipe2Id = await recipeRepo.create({
        name: 'Archiviertes Testgericht',
        description: 'Wird gelöscht',
        category: 'Sonstiges',
        default_servings: 2,
        preparation_minutes: 5,
        cooking_minutes: 5,
        ingredients: [{ name: 'Wasser', quantity: 100, unit: 'ml' }],
        steps: ['Kochen'],
      });
      await recipeRepo.archive(recipe2Id);

      const famRepo = new FamilyRepository();
      memberId = await famRepo.create('Lukas');
      await famRepo.update(memberId, 'Lukas M.');
      await famRepo.setPreference(memberId, recipe1Id, 'likes');

      const planRepo = new WeeklyPlanRepository();
      const planId = await planRepo.getOrCreateWeek('2026-06-08');
      const itemId = await planRepo.savePlannedItem(
        planId,
        '2026-06-09',
        'main',
        recipe1Id,
        3,
        [memberId],
      );

      await new CookingHistoryRepository().markPlannedItemCooked(itemId, {
        cookedAt: '2026-06-09T18:30:00.000Z',
        servings: 3,
        cookedByMemberId: memberId,
      });

      const pantryRepo = new PantryRepository();
      const locId = await pantryRepo.createLocation({ name: 'Speisekammer', parent_id: null });
      await pantryRepo.createItem({
        name: 'Dinkelmehl',
        quantity: 2,
        unit: 'kg',
        storage_location_id: locId,
        best_before_date: '2027-01-01',
      });
    });

    // Offline gleichzeitige Änderung auf B (legt eigenes Rezept an)
    await runAs(nodeB, async () => {
      await new RecipeRepository().create({
        name: 'Gemüsecurry B',
        description: 'Offline auf B',
        category: 'Hauptgericht',
        default_servings: 4,
        preparation_minutes: 15,
        cooking_minutes: 20,
        ingredients: [{ name: 'Kokosmilch', quantity: 400, unit: 'ml' }],
        steps: ['Köcheln'],
      });
    });

    // Sync B <-> A
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    // Alle Entitäten müssen auf B & A vorhanden sein
    await runAs(nodeB, async () => {
      const activeRecipes = await new RecipeRepository().getAll();
      expect(activeRecipes.map(r => r.name)).toEqual(
        expect.arrayContaining(['Kaiserschmarrn Klassik', 'Gemüsecurry B']),
      );
      const archived = await new RecipeRepository().getArchived();
      expect(archived.map(r => r.id)).toContain(recipe2Id);

      const members = await new FamilyRepository().getAll();
      expect(members.map(m => m.name)).toContain('Lukas M.');
      const prefs = await new FamilyRepository().getPreferencesForMember(memberId);
      expect(prefs.find(p => p.recipe_id === recipe1Id)?.preference).toBe('likes');

      const week = await new WeeklyPlanRepository().getWeek('2026-06-08');
      const planned = week?.days.flatMap(d => d.planned_items).find(i => i.recipe_id === recipe1Id);
      expect(planned?.status).toBe('cooked');

      const history = await new CookingHistoryRepository().getRecentHistory(10);
      expect(history.map(h => h.recipe_id)).toContain(recipe1Id);

      const locs = await new PantryRepository().getAllLocations();
      expect(locs.map(l => l.name)).toContain('Speisekammer');
      const items = await new PantryRepository().getAllItems();
      expect(items.map(i => i.name)).toContain('Dinkelmehl');
    });

    // Gleichzeitige Offline-Änderung desselben Rezepts auf A & B -> kein stilles Verschwinden, Konflikteintrag wird protokolliert
    nodeA.online = false;
    await runAs(nodeB, async () => {
      const rec = (await new RecipeRepository().getById(recipe1Id))!;
      await new RecipeRepository().update(recipe1Id, {
        name: 'Kaiserschmarrn B-Edit',
        description: rec.description,
        category: rec.category,
        default_servings: rec.default_servings,
        preparation_minutes: rec.preparation_minutes,
        cooking_minutes: rec.cooking_minutes,
        ingredients: rec.ingredients,
        steps: rec.steps,
      });
    });

    nodeA.online = true;
    await new Promise(resolve => setTimeout(resolve, 15));
    await runAs(nodeA, async () => {
      const rec = (await new RecipeRepository().getById(recipe1Id))!;
      await new RecipeRepository().update(recipe1Id, {
        name: 'Kaiserschmarrn A-Neuer',
        description: rec.description,
        category: rec.category,
        default_servings: rec.default_servings,
        preparation_minutes: rec.preparation_minutes,
        cooking_minutes: rec.cooking_minutes,
        ingredients: rec.ingredients,
        steps: rec.steps,
      });
    });

    const syncRes = await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );
    expect(syncRes.conflicts.length).toBeGreaterThanOrEqual(1);
    expect((await runAs(nodeA, () => new RecipeRepository().getById(recipe1Id)))?.name).toBe(
      'Kaiserschmarrn A-Neuer',
    );
    expect((await runAs(nodeB, () => new RecipeRepository().getById(recipe1Id)))?.name).toBe(
      'Kaiserschmarrn A-Neuer',
    );

    // Doppelte Zustellung derselben Outbox-Events bleibt idempotent (duplicateCount)
    const sampleOutbox = await SyncTrackingService.getInstance().getMissingEventsForVector(nodeA.db, {}, 10);
    const firstOutboxRows = await nodeA.db.query(`SELECT * FROM sync_outbox LIMIT 5`);
    const replayEvents = (firstOutboxRows.values ?? []) as unknown as Parameters<
      SyncConflictResolver['applyIncomingBatch']
    >[0];
    if (replayEvents.length > 0) {
      const dupRes = await runAs(nodeB, () =>
        SyncConflictResolver.getInstance().applyIncomingBatch(replayEvents, idA.device_id, nodeB.db),
      );
      expect(dupRes.duplicateCount).toBe(replayEvents.length);
      expect(dupRes.appliedCount).toBe(0);
    }
    expect(Array.isArray(sampleOutbox)).toBe(true);
    expect(idB.device_id).toBeTruthy();
  });

  it('Sektion 5: verwaltet parallele Timer, Ablauf ohne WLAN, Neustart-Persistenz, Abbruch-Sync & gleichzeitige Timer-Konflikte', async () => {
    const nodeA = await makeNode('Gerät A', '192.168.1.10');
    const nodeB = await makeNode('Gerät B', '192.168.1.11');
    installVirtualNetwork([nodeA, nodeB]);

    await runAs(nodeA, () => SyncDeviceService.getInstance().createFamilyGroup('Timerfamilie', 'Gerät A'));
    await pairNodesViaInvite(nodeA, nodeB, 'Gerät B');

    const idA = await SyncDeviceService.getInstance().getLocalIdentity(nodeA.db);
    const engine = SyncEngineService.getInstance();
    const timerSvc = SharedTimerService.getInstance();

    const baseNow = Date.now();

    // Zwei parallele Timer auf Gerät A starten
    const t1 = await runAs(nodeA, () =>
      timerSvc.createTimer({ title: 'Kartoffeln', durationMinutes: 20, nowMs: baseNow }),
    );
    const t2 = await runAs(nodeA, () =>
      timerSvc.createTimer({ title: 'Soße', durationMinutes: 5, nowMs: baseNow }),
    );

    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    const activeOnB = await runAs(nodeB, () =>
      timerSvc.listTimers({ includeFinished: false, nowMs: baseNow + 30_000 }),
    );
    expect(activeOnB).toHaveLength(2);

    // WLAN abschalten -> App-Neustart auf B simulieren -> Soßen-Timer läuft offline ab!
    nodeB.wifiConnected = false;
    const snapB = nodeB.db.exportBytes();
    await nodeB.db.close();
    const reopenedB = await createSqlJsConnectionFromSnapshot(snapB);
    openDbs.push(reopenedB);
    nodeB.db = reopenedB;

    const after5MinOnB = await runAs(nodeB, () =>
      timerSvc.listTimers({ includeFinished: true, nowMs: baseNow + 5 * 60_000 + 500 }),
    );
    const expiredSauceOnB = after5MinOnB.find(t => t.id === t2.id);
    expect(expiredSauceOnB?.state).toBe('completed');
    expect(expiredSauceOnB?.completion_source).toBe('auto');

    // A pausiert währenddessen Kartoffeln vor Ablauf & bricht danach ab
    await runAs(nodeA, () => timerSvc.pauseTimer(t1.id, nodeA.db, baseNow + 6 * 60_000));
    await runAs(nodeA, () => timerSvc.cancelTimer(t1.id, nodeA.db, baseNow + 7 * 60_000));

    // Reconnect: Abbruch auf A & Ablauf auf B konvergieren auf beiden Geräten
    nodeB.wifiConnected = true;
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    expect((await timerSvc.getTimerById(t1.id, nodeB.db))?.state).toBe('cancelled');
    expect((await timerSvc.getTimerById(t2.id, nodeA.db))?.state).toBe('completed');

    // Gleichzeitiger Timer-Konflikt: A & B pausieren denselben Timer mit unterschiedlichen Restzeiten -> späterer HLC gewinnt mit Konfliktprotokoll
    const t3 = await runAs(nodeA, () =>
      timerSvc.createTimer({ title: 'Brot backen', durationMinutes: 30, nowMs: baseNow }),
    );
    await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    nodeA.online = false;
    await runAs(nodeB, () => timerSvc.pauseTimer(t3.id, nodeB.db, baseNow + 2_000));
    nodeA.online = true;
    await new Promise(resolve => setTimeout(resolve, 15));
    await runAs(nodeA, () => timerSvc.pauseTimer(t3.id, nodeA.db, baseNow + 10_000));

    const timerSyncRes = await runAs(nodeB, () =>
      engine.syncWithPeer({
        host: nodeA.host,
        port: nodeA.port,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );
    expect(timerSyncRes.conflicts.some(c => c.entity_type === 'shared_timer')).toBe(true);
    expect((await timerSvc.getTimerById(t3.id, nodeA.db))?.state).toBe('paused');
    expect((await timerSvc.getTimerById(t3.id, nodeB.db))?.state).toBe('paused');
  });
});
