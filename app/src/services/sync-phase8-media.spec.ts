import { afterEach, describe, expect, it, vi } from 'vitest';
import { CookingHistoryRepository } from './cooking-history-repository';
import { DatabaseService } from './database-service';
import { LanSync, type LanRequestOptions, type VirtualLanBridge } from './lan-sync-plugin';
import { MediaSyncService } from './media-sync-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SyncDeviceService } from './sync-device-service';
import { SyncEngineService } from './sync-engine-service';
import {
  createRawSqlJsConnection,
  InMemoryDeviceMediaVault,
  type TestSqlJsConnection,
} from './test-sqljs-helper';
import { makeUuid } from './uuid';

function makeJpegBytes(size = 320): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(size));
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  for (let i = 4; i < size; i += 1) {
    bytes[i] = (i * 31) % 251;
  }
  return bytes;
}

function makePngBytes(size = 256): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(size));
  bytes[0] = 0x89;
  bytes[1] = 0x50;
  bytes[2] = 0x4e;
  bytes[3] = 0x47;
  for (let i = 4; i < size; i += 1) {
    bytes[i] = (i * 17) % 241;
  }
  return bytes;
}

function makeWebpBytes(size = 240): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(size));
  bytes[0] = 0x52;
  bytes[1] = 0x49;
  bytes[2] = 0x46;
  bytes[3] = 0x46;
  bytes[8] = 0x57;
  bytes[9] = 0x45;
  bytes[10] = 0x42;
  bytes[11] = 0x50;
  for (let i = 12; i < size; i += 1) {
    bytes[i] = (i * 13) % 239;
  }
  return bytes;
}

interface MediaNode {
  label: string;
  host: string;
  db: TestSqlJsConnection;
  media: InMemoryDeviceMediaVault;
}

describe('Phase 8: Verschlüsselte Mediensynchronisation (Chunks, Wiederaufnahme, Deduplizierung & Integritätsprüfung)', () => {
  const openDbs: TestSqlJsConnection[] = [];
  let activeNode: MediaNode | null = null;
  const byHost = new Map<string, MediaNode>();

  async function runAs<T>(node: MediaNode, fn: () => Promise<T>): Promise<T> {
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

  async function makePairedPair(): Promise<{ nodeA: MediaNode; nodeB: MediaNode }> {
    const dbA = await createRawSqlJsConnection();
    const dbB = await createRawSqlJsConnection();
    openDbs.push(dbA, dbB);
    await DatabaseService.getInstance().runSchemaMigration(dbA);
    await DatabaseService.getInstance().runSchemaMigration(dbB);

    const nodeA: MediaNode = {
      label: 'A',
      host: '192.168.1.20',
      db: dbA,
      media: new InMemoryDeviceMediaVault('vault-A'),
    };
    const nodeB: MediaNode = {
      label: 'B',
      host: '192.168.1.21',
      db: dbB,
      media: new InMemoryDeviceMediaVault('vault-B'),
    };

    byHost.set(nodeA.host, nodeA);
    byHost.set(nodeB.host, nodeB);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockImplementation(async () => {
      return activeNode!.db;
    });

    const bridge: VirtualLanBridge = {
      async getWifiStatus() {
        return {
          connectedToWifi: true,
          localIpv4: activeNode!.host,
          interfaceName: 'wlan0',
          hasLocalNetworkPermission: true,
          hasCameraPermission: true,
          sdkInt: 35,
        };
      },
      async ensureDeviceIdentity(deviceId: string) {
        const hex = `${deviceId.replace(/-/g, '')}${'f'.repeat(64)}`.slice(0, 64);
        return { spkiSha256: hex, publicKeyB64: `pk_${deviceId}`, certPem: '' };
      },
      async getDiscoveredPeers() {
        return [];
      },
      async connectAndExchange(options: LanRequestOptions) {
        const caller = activeNode!;
        const target = byHost.get(options.host)!;
        const callerId = await SyncDeviceService.getInstance().getLocalIdentity(caller.db);
        const targetId = await SyncDeviceService.getInstance().getLocalIdentity(target.db);
        const resp = await runAs(target, () =>
          SyncEngineService.getInstance().processIncomingFrame(options.frameJson, {
            peerIp: caller.host,
            peerSpkiSha256: callerId.spki_sha256,
            isPairingSocket: false,
            db: target.db,
          }),
        );
        return { frameJson: resp, peerSpkiSha256: targetId.spki_sha256 };
      },
    };
    LanSync.setVirtualBridge(bridge);

    const deviceSvc = SyncDeviceService.getInstance();
    const { group, identity: idA } = await runAs(nodeA, () =>
      deviceSvc.createFamilyGroup('Medienfamilie', 'Gerät A'),
    );
    const epochKey = (await deviceSvc.getEpochKeyB64(nodeA.db, group.epoch))!;
    const idB = await runAs(nodeB, () => deviceSvc.getLocalIdentity(nodeB.db));

    await runAs(nodeA, () =>
      deviceSvc.registerPairedPeer({
        groupId: group.id,
        peerDeviceId: idB.device_id,
        peerDeviceName: 'Gerät B',
        peerSpkiSha256: idB.spki_sha256,
        peerPublicKeyB64: idB.public_key_b64,
        db: nodeA.db,
      }),
    );

    await runAs(nodeB, () =>
      deviceSvc.completeJoinedGroupSetup({
        groupId: group.id,
        groupName: group.name,
        epoch: group.epoch,
        epochKeyB64: epochKey,
        localDeviceName: 'Gerät B',
        inviterDeviceId: idA.device_id,
        peers: [
          {
            device_id: idA.device_id,
            device_name: idA.device_name,
            role: 'primary',
            spki_sha256: idA.spki_sha256,
            public_key_b64: idA.public_key_b64,
          },
        ],
        db: nodeB.db,
      }),
    );

    return { nodeA, nodeB };
  }

  afterEach(async () => {
    LanSync.setVirtualBridge(null);
    activeNode = null;
    byHost.clear();
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  it('synchronisiert Rezept-, Vorrats-, Lagerort- und Kochhistorien-Fotos mit kanonischen IDs und lokal eigenem Ciphertext-Hash', async () => {
    const { nodeA, nodeB } = await makePairedPair();

    const recipePhotoId = makeUuid();
    const locPhotoId = makeUuid();
    const pantryPhotoId = makeUuid();
    const historyPhotoId = makeUuid();

    const recipeBytes = makeJpegBytes(320);
    const locBytes = makePngBytes(256);
    const pantryBytes = makeWebpBytes(240);
    const historyBytes = makeJpegBytes(300);

    await runAs(nodeA, async () => {
      const aRecipePhoto = await nodeA.media.seedPlainMedia(recipePhotoId, 'image/jpeg', recipeBytes);
      const aLocPhoto = await nodeA.media.seedPlainMedia(locPhotoId, 'image/png', locBytes);
      const aPantryPhoto = await nodeA.media.seedPlainMedia(pantryPhotoId, 'image/webp', pantryBytes);
      const aHistPhoto = await nodeA.media.seedPlainMedia(historyPhotoId, 'image/jpeg', historyBytes);

      const recipeId = await new RecipeRepository().create(
        {
          name: 'Kartoffelgratin',
          description: '',
          category: 'Hauptgericht',
          default_servings: 4,
          preparation_minutes: 15,
          cooking_minutes: 40,
          ingredients: [{ name: 'Kartoffeln', quantity: 800, unit: 'g' }],
          steps: ['Überbacken'],
        },
        aRecipePhoto,
      );

      const locId = await new PantryRepository().createLocation(
        { name: 'Kellerregal', parent_id: null },
        aLocPhoto,
      );

      await new PantryRepository().createItem(
        {
          name: 'Olivenöl',
          quantity: 1,
          unit: 'Flasche',
          storage_location_id: locId,
          best_before_date: null,
        },
        aPantryPhoto,
      );

      await new CookingHistoryRepository().createManualEvent(recipeId, {
        cookedAt: '2026-05-12T18:00:00.000Z',
        servings: 4,
        photoAsset: aHistPhoto,
      });
    });

    const idA = await SyncDeviceService.getInstance().getLocalIdentity(nodeA.db);
    await runAs(nodeB, () =>
      SyncEngineService.getInstance().syncWithPeer({
        host: nodeA.host,
        port: 41891,
        deviceName: idA.device_name,
        deviceIdPrefix: idA.device_id.slice(0, 8),
        deviceId: idA.device_id,
      }),
    );

    // Alle 4 Medien sind auf B lokal gespeichert und bytegenau identisch
    for (const [id, orig] of [
      [recipePhotoId, recipeBytes],
      [locPhotoId, locBytes],
      [pantryPhotoId, pantryBytes],
      [historyPhotoId, historyBytes],
    ] as const) {
      expect(nodeB.media.hasLocalFile(id)).toBe(true);
      expect(Array.from(nodeB.media.getStoredBytes(id)!)).toEqual(Array.from(orig));

      // Gerätespezifische lokale Keystore-Ciphertext-SHA unterscheidet sich von Gerät A!
      const rowA = await nodeA.db.query(`SELECT sha256, plain_sha256 FROM media_assets WHERE id = ?`, [id]);
      const rowB = await nodeB.db.query(`SELECT sha256, plain_sha256 FROM media_assets WHERE id = ?`, [id]);
      expect(rowB.values?.[0]?.plain_sha256).toBe(rowA.values?.[0]?.plain_sha256);
      expect(rowB.values?.[0]?.sha256).not.toBe(rowA.values?.[0]?.sha256);
    }
  });

  it('setzt unterbrochene Chunk-Übertragungen fort, dedupliziert identische Dateien und weist manipulierten/ungültigen Inhalt ab', async () => {
    const { nodeA, nodeB } = await makePairedPair();
    const mediaId = makeUuid();
    const largeJpeg = makeJpegBytes(320);

    const seededA = await nodeA.media.seedPlainMedia(mediaId, 'image/jpeg', largeJpeg);
    await nodeB.db.run(
      `INSERT INTO media_assets (id, relative_path, mime_type, byte_size, sha256, plain_sha256, encryption_version, created_at)
       VALUES (?, ?, 'image/jpeg', ?, 'pending', ?, 1, ?)`,
      [mediaId, `recipe_media/${mediaId}.fkm`, seededA.byteSize, seededA.plainSha256, new Date().toISOString()],
    );
    await nodeB.db.run(
      `INSERT INTO sync_media_transfers (media_id, peer_device_id, sha256, mime_type, total_bytes, received_bytes, chunk_size, chunks_received_json, temp_file_token, status, updated_at)
       VALUES (?, 'A', ?, 'image/jpeg', ?, 0, 64, '[]', NULL, 'pending', ?)`,
      [mediaId, seededA.plainSha256 ?? seededA.sha256, seededA.byteSize, new Date().toISOString()],
    );

    const mediaSync = MediaSyncService.getInstance();
    const fetcher = {
      fetchInfo: (id: string) => nodeA.media.getEncryptedMediaInfo(id),
      fetchChunk: (id: string, offset: number, length: number) =>
        nodeA.media.readDecryptedChunk(id, offset, length),
    };

    // 1. Abbruch nach 2 Chunks à 64 Byte (128 / 320 Bytes empfangen)
    await mediaSync.syncPendingMediaWithFetcher(fetcher, 'A', {
      db: nodeB.db,
      adapter: nodeB.media,
      chunkSizeBytes: 64,
      maxChunksPerRun: 2,
    });

    const midRow = await nodeB.db.query(
      `SELECT status, received_bytes FROM sync_media_transfers WHERE media_id = ?`,
      [mediaId],
    );
    expect(midRow.values?.[0]?.status).toBe('in_progress');
    expect(Number(midRow.values?.[0]?.received_bytes)).toBe(128);
    expect(nodeB.media.hasLocalFile(mediaId)).toBe(false);

    // 2. Fortsetzen lädt nur die restlichen Chunks und schließt erfolgreich ab
    const resumeSummary = await mediaSync.syncPendingMediaWithFetcher(fetcher, 'A', {
      db: nodeB.db,
      adapter: nodeB.media,
      chunkSizeBytes: 64,
    });
    expect(resumeSummary.completed).toBe(1);
    expect(Array.from(nodeB.media.getStoredBytes(mediaId)!)).toEqual(Array.from(largeJpeg));

    // 3. Deduplizierung: erneuter Pending-Job für denselben Hash lädt keine Chunks neu
    await nodeB.db.run(
      `UPDATE sync_media_transfers SET status = 'pending', received_bytes = 0 WHERE media_id = ?`,
      [mediaId],
    );
    const dedupSummary = await mediaSync.syncPendingMediaWithFetcher(fetcher, 'A', {
      db: nodeB.db,
      adapter: nodeB.media,
      chunkSizeBytes: 64,
    });
    expect(dedupSummary.deduplicated).toBe(1);

    // 4. Manipuliertes / ungültiges Format wird strikt abgewiesen und verworfen
    const badId = makeUuid();
    const fakeHeaderBytes = new Uint8Array(new ArrayBuffer(64));
    fakeHeaderBytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a als JPEG getarnt
    const badMeta = await nodeA.media.seedPlainMedia(badId, 'image/jpeg', fakeHeaderBytes);

    await nodeB.db.run(
      `INSERT INTO media_assets (id, relative_path, mime_type, byte_size, sha256, plain_sha256, encryption_version, created_at)
       VALUES (?, ?, 'image/jpeg', ?, 'pending', ?, 1, ?)`,
      [badId, `recipe_media/${badId}.fkm`, badMeta.byteSize, badMeta.plainSha256, new Date().toISOString()],
    );
    await nodeB.db.run(
      `INSERT INTO sync_media_transfers (media_id, peer_device_id, sha256, mime_type, total_bytes, received_bytes, chunk_size, chunks_received_json, temp_file_token, status, updated_at)
       VALUES (?, 'A', ?, 'image/jpeg', ?, 0, 32, '[]', NULL, 'pending', ?)`,
      [badId, badMeta.plainSha256 ?? badMeta.sha256, badMeta.byteSize, new Date().toISOString()],
    );

    const badSummary = await mediaSync.syncPendingMediaWithFetcher(fetcher, 'A', {
      db: nodeB.db,
      adapter: nodeB.media,
      chunkSizeBytes: 32,
    });
    expect(badSummary.failed).toBe(1);
    expect(nodeB.media.hasLocalFile(badId)).toBe(false);
  });
});
