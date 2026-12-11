import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import { LanSync } from './lan-sync-plugin';
import { SyncTrackingService } from './sync-tracking-service';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  DEFAULT_PRIMARY_PERMISSIONS,
  type DevicePermissions,
  type DeviceRole,
  type LocalDeviceIdentity,
  type SyncDeviceRecord,
  type SyncGroup,
} from './sync-types';
import { makeUuid } from './uuid';

const KV_EPOCH_KEY_PREFIX = 'group_epoch_key_wrapped_';
const GROUP_KEY_ALIAS = 'de.familienkochbuch.app.sync.epochwrap.v1';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256HexFromUtf8(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', copy));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

export function generateRandom256BitB64(): string {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  globalThis.crypto.getRandomValues(bytes);
  return toBase64(bytes);
}

export class SyncDeviceService {
  private static instance: SyncDeviceService;
  private readonly database = DatabaseService.getInstance();
  private readonly tracking = SyncTrackingService.getInstance();

  private constructor() {}

  public static getInstance(): SyncDeviceService {
    if (!SyncDeviceService.instance) {
      SyncDeviceService.instance = new SyncDeviceService();
    }
    return SyncDeviceService.instance;
  }

  public async getLocalIdentity(dbArg?: ISQLiteDBConnection): Promise<LocalDeviceIdentity> {
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.tracking.getOrCreateLocalIdentity(db);

    if (!identity.spki_sha256 || !identity.public_key_b64) {
      const hw = await LanSync.ensureDeviceIdentity(identity.device_id);
      const now = new Date().toISOString();
      await db.run(
        `UPDATE sync_device_identity
         SET spki_sha256 = ?, public_key_b64 = ?, cert_pem = ?, updated_at = ?
         WHERE id = 'local'`,
        [hw.spkiSha256, hw.publicKeyB64, hw.certPem, now],
      );
      return {
        ...identity,
        spki_sha256: hw.spkiSha256,
        public_key_b64: hw.publicKeyB64,
        cert_pem: hw.certPem,
        updated_at: now,
      };
    }

    return identity;
  }

  public async getCurrentGroup(dbArg?: ISQLiteDBConnection): Promise<SyncGroup | null> {
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    if (!identity.group_id) return null;

    const res = await db.query(
      `SELECT id, name, epoch, created_by_device_id, created_at, updated_at
       FROM sync_groups WHERE id = ?`,
      [identity.group_id],
    );
    const row = (res.values ?? [])[0] as SyncGroup | undefined;
    return row ? { ...row, epoch: Number(row.epoch) } : null;
  }

  public async listDevices(dbArg?: ISQLiteDBConnection): Promise<SyncDeviceRecord[]> {
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    if (!identity.group_id) return [];

    const res = await db.query(
      `SELECT * FROM sync_devices WHERE group_id = ? ORDER BY added_at_hlc ASC`,
      [identity.group_id],
    );

    return ((res.values ?? []) as Array<Record<string, unknown>>).map(row => {
      let permissions: DevicePermissions = { ...DEFAULT_MEMBER_PERMISSIONS };
      try {
        permissions = JSON.parse(String(row.permissions_json ?? '{}')) as DevicePermissions;
      } catch {
        permissions = { ...DEFAULT_MEMBER_PERMISSIONS };
      }
      return {
        device_id: String(row.device_id),
        group_id: String(row.group_id),
        device_name: String(row.device_name),
        role: row.role === 'primary' ? 'primary' : 'member',
        permissions,
        spki_sha256: String(row.spki_sha256 ?? ''),
        public_key_b64: String(row.public_key_b64 ?? ''),
        cert_pem: String(row.cert_pem ?? ''),
        status: row.status === 'revoked' ? 'revoked' : 'active',
        added_at_hlc: String(row.added_at_hlc ?? ''),
        added_by_device_id: String(row.added_by_device_id ?? ''),
        revoked_at_hlc: row.revoked_at_hlc ? String(row.revoked_at_hlc) : null,
        revoked_by_device_id: row.revoked_by_device_id
          ? String(row.revoked_by_device_id)
          : null,
        signature_b64: String(row.signature_b64 ?? ''),
        version: Number(row.version ?? 1),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      };
    });
  }

  public async computeGroupHash(groupId: string): Promise<string> {
    return (await sha256HexFromUtf8(`familienkochbuch-group:${groupId}`)).slice(0, 16);
  }

  public async storeEpochKey(
    db: ISQLiteDBConnection,
    epoch: number,
    epochKeyB64: string,
  ): Promise<void> {
    const wrapped = await LanSync.wrapSecret(GROUP_KEY_ALIAS, epochKeyB64);
    await db.run(
      `INSERT INTO sync_state_kv (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`,
      [`${KV_EPOCH_KEY_PREFIX}${epoch}`, wrapped, new Date().toISOString()],
      false,
    );
  }

  public async getEpochKeyB64(
    dbArg?: ISQLiteDBConnection,
    epochArg?: number,
  ): Promise<string | null> {
    const db = dbArg ?? (await this.database.getDatabase());
    let epoch = epochArg;
    if (epoch === undefined) {
      const group = await this.getCurrentGroup(db);
      if (!group) return null;
      epoch = group.epoch;
    }

    const res = await db.query(
      `SELECT value FROM sync_state_kv WHERE key = ?`,
      [`${KV_EPOCH_KEY_PREFIX}${epoch}`],
    );
    const wrapped = ((res.values ?? [])[0] as { value?: string } | undefined)?.value;
    if (!wrapped) return null;
    return LanSync.unwrapSecret(GROUP_KEY_ALIAS, wrapped);
  }

  public async encryptForEpoch(
    plaintextUtf8: string,
    epochKeyB64: string,
    aadUtf8: string,
  ): Promise<{ ivB64: string; cipherB64: string }> {
    const keyBytes = fromBase64(epochKeyB64);
    const aesKey = await globalThis.crypto.subtle.importKey(
      'raw',
      keyBytes,
      'AES-GCM',
      false,
      ['encrypt'],
    );
    const iv = new Uint8Array(new ArrayBuffer(12));
    globalThis.crypto.getRandomValues(iv);
    const ptEncoded = new TextEncoder().encode(plaintextUtf8);
    const pt = new Uint8Array(new ArrayBuffer(ptEncoded.byteLength));
    pt.set(ptEncoded);
    const aadEncoded = new TextEncoder().encode(aadUtf8);
    const aad = new Uint8Array(new ArrayBuffer(aadEncoded.byteLength));
    aad.set(aadEncoded);

    const encrypted = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        aesKey,
        pt,
      ),
    );
    return {
      ivB64: toBase64(iv),
      cipherB64: toBase64(encrypted),
    };
  }

  public async decryptForEpoch(
    ivB64: string,
    cipherB64: string,
    epochKeyB64: string,
    aadUtf8: string,
  ): Promise<string> {
    const keyBytes = fromBase64(epochKeyB64);
    const aesKey = await globalThis.crypto.subtle.importKey(
      'raw',
      keyBytes,
      'AES-GCM',
      false,
      ['decrypt'],
    );
    const iv = fromBase64(ivB64);
    const cipher = fromBase64(cipherB64);
    const aadEncoded = new TextEncoder().encode(aadUtf8);
    const aad = new Uint8Array(new ArrayBuffer(aadEncoded.byteLength));
    aad.set(aadEncoded);

    const plain = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        aesKey,
        cipher,
      ),
    );
    return new TextDecoder().decode(plain);
  }

  public async createFamilyGroup(
    groupName: string,
    deviceName: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<{ group: SyncGroup; identity: LocalDeviceIdentity }> {
    const trimmedGroup = groupName.trim();
    const trimmedDevice = deviceName.trim();
    if (!trimmedGroup) {
      throw new Error('Bitte gib einen Namen für die Familiengruppe ein.');
    }
    if (!trimmedDevice) {
      throw new Error('Bitte gib einen Gerätenamen ein.');
    }

    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.getLocalIdentity(db);
    if (identity.group_id) {
      throw new Error('Dieses Gerät gehört bereits zu einer Familiengruppe.');
    }

    const groupId = makeUuid();
    const now = new Date().toISOString();
    const epochKeyB64 = generateRandom256BitB64();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO sync_groups (id, name, epoch, created_by_device_id, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?, ?)`,
        [groupId, trimmedGroup, identity.device_id, now, now],
        false,
      );

      await db.run(
        `UPDATE sync_device_identity
         SET device_name = ?, is_primary = 1, group_id = ?, sync_enabled = 1, updated_at = ?
         WHERE id = 'local'`,
        [trimmedDevice, groupId, now],
        false,
      );

      await db.run(
        `INSERT INTO sync_devices (
          device_id, group_id, device_name, role, permissions_json,
          spki_sha256, public_key_b64, cert_pem, status,
          added_at_hlc, added_by_device_id, revoked_at_hlc, revoked_by_device_id,
          signature_b64, version, created_at, updated_at
        ) VALUES (?, ?, ?, 'primary', ?, ?, ?, ?, 'active', ?, ?, NULL, NULL, '', 1, ?, ?)`,
        [
          identity.device_id,
          groupId,
          trimmedDevice,
          JSON.stringify(DEFAULT_PRIMARY_PERMISSIONS),
          identity.spki_sha256,
          identity.public_key_b64,
          identity.cert_pem,
          hlc,
          identity.device_id,
          now,
          now,
        ],
        false,
      );

      await db.run(
        `INSERT INTO sync_group_memberships (
          id, group_id, device_id, role, permissions_json, status, epoch, updated_at_hlc, created_at, updated_at
        ) VALUES (?, ?, ?, 'primary', ?, 'active', 1, ?, ?, ?)`,
        [
          makeUuid(),
          groupId,
          identity.device_id,
          JSON.stringify(DEFAULT_PRIMARY_PERMISSIONS),
          hlc,
          now,
          now,
        ],
        false,
      );

      await this.storeEpochKey(db, 1, epochKeyB64);
      await this.tracking.recordSyncDeviceSnapshot(db, identity.device_id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.tracking.ensurePreSyncBaseline(db);
    await this.pushAuthorizedPeersToNative(db);

    const updatedIdentity = await this.getLocalIdentity(db);
    const group = (await this.getCurrentGroup(db))!;
    return { group, identity: updatedIdentity };
  }

  public async completeJoinedGroupSetup(params: {
    groupId: string;
    groupName: string;
    epoch: number;
    epochKeyB64: string;
    localDeviceName?: string;
    peers: Array<{
      device_id: string;
      device_name: string;
      role: DeviceRole;
      spki_sha256: string;
      public_key_b64: string;
      cert_pem?: string;
      permissions?: DevicePermissions;
      status?: 'active' | 'revoked';
      added_at_hlc?: string;
      added_by_device_id?: string;
    }>;
    inviterDeviceId: string;
    db?: ISQLiteDBConnection;
  }): Promise<SyncGroup> {
    const db = params.db ?? (await this.database.getDatabase());
    const identity = await this.getLocalIdentity(db);
    const now = new Date().toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);
    const effectiveDeviceName = params.localDeviceName?.trim() || identity.device_name;

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO sync_groups (id, name, epoch, created_by_device_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           epoch = MAX(sync_groups.epoch, excluded.epoch),
           updated_at = excluded.updated_at`,
        [
          params.groupId,
          params.groupName.trim() || 'Familiengruppe',
          params.epoch,
          params.inviterDeviceId,
          now,
          now,
        ],
        false,
      );

      await db.run(
        `UPDATE sync_device_identity
         SET device_name = ?, is_primary = 0, group_id = ?, sync_enabled = 1, updated_at = ?
         WHERE id = 'local'`,
        [effectiveDeviceName, params.groupId, now],
        false,
      );

      await db.run(
        `INSERT INTO sync_devices (
          device_id, group_id, device_name, role, permissions_json,
          spki_sha256, public_key_b64, cert_pem, status,
          added_at_hlc, added_by_device_id, revoked_at_hlc, revoked_by_device_id,
          signature_b64, version, created_at, updated_at
        ) VALUES (?, ?, ?, 'member', ?, ?, ?, ?, 'active', ?, ?, NULL, NULL, '', 1, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET
          group_id = excluded.group_id,
          device_name = excluded.device_name,
          status = 'active',
          updated_at = excluded.updated_at`,
        [
          identity.device_id,
          params.groupId,
          effectiveDeviceName,
          JSON.stringify(DEFAULT_MEMBER_PERMISSIONS),
          identity.spki_sha256,
          identity.public_key_b64,
          identity.cert_pem,
          hlc,
          params.inviterDeviceId,
          now,
          now,
        ],
        false,
      );

      await db.run(
        `INSERT INTO sync_group_memberships (
          id, group_id, device_id, role, permissions_json, status, epoch, updated_at_hlc, created_at, updated_at
        ) VALUES (?, ?, ?, 'member', ?, 'active', ?, ?, ?, ?)
        ON CONFLICT(group_id, device_id) DO UPDATE SET
          status = 'active',
          epoch = excluded.epoch,
          updated_at_hlc = excluded.updated_at_hlc,
          updated_at = excluded.updated_at`,
        [
          makeUuid(),
          params.groupId,
          identity.device_id,
          JSON.stringify(DEFAULT_MEMBER_PERMISSIONS),
          params.epoch,
          hlc,
          now,
          now,
        ],
        false,
      );

      for (const peer of params.peers) {
        if (!peer.device_id || peer.device_id === identity.device_id) continue;
        const permJson = JSON.stringify(
          peer.permissions ??
            (peer.role === 'primary'
              ? DEFAULT_PRIMARY_PERMISSIONS
              : DEFAULT_MEMBER_PERMISSIONS),
        );
        await db.run(
          `INSERT INTO sync_devices (
            device_id, group_id, device_name, role, permissions_json,
            spki_sha256, public_key_b64, cert_pem, status,
            added_at_hlc, added_by_device_id, revoked_at_hlc, revoked_by_device_id,
            signature_b64, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, '', 1, ?, ?)
          ON CONFLICT(device_id) DO UPDATE SET
            device_name = excluded.device_name,
            role = excluded.role,
            spki_sha256 = excluded.spki_sha256,
            public_key_b64 = excluded.public_key_b64,
            status = excluded.status,
            updated_at = excluded.updated_at`,
          [
            peer.device_id,
            params.groupId,
            peer.device_name,
            peer.role,
            permJson,
            peer.spki_sha256,
            peer.public_key_b64,
            peer.cert_pem ?? '',
            peer.status ?? 'active',
            peer.added_at_hlc ?? hlc,
            peer.added_by_device_id ?? params.inviterDeviceId,
            now,
            now,
          ],
          false,
        );

        await db.run(
          `INSERT INTO sync_group_memberships (
            id, group_id, device_id, role, permissions_json, status, epoch, updated_at_hlc, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(group_id, device_id) DO UPDATE SET
            role = excluded.role,
            status = excluded.status,
            epoch = MAX(sync_group_memberships.epoch, excluded.epoch),
            updated_at = excluded.updated_at`,
          [
            makeUuid(),
            params.groupId,
            peer.device_id,
            peer.role,
            permJson,
            peer.status ?? 'active',
            params.epoch,
            hlc,
            now,
            now,
          ],
          false,
        );
      }

      await this.storeEpochKey(db, params.epoch, params.epochKeyB64);
      await this.tracking.recordSyncDeviceSnapshot(db, identity.device_id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.tracking.ensurePreSyncBaseline(db);
    await this.pushAuthorizedPeersToNative(db);

    return (await this.getCurrentGroup(db))!;
  }

  public async registerPairedPeer(params: {
    groupId: string;
    peerDeviceId: string;
    peerDeviceName: string;
    peerSpkiSha256: string;
    peerPublicKeyB64: string;
    peerCertPem?: string;
    role?: DeviceRole;
    db?: ISQLiteDBConnection;
  }): Promise<SyncDeviceRecord> {
    const db = params.db ?? (await this.database.getDatabase());
    const identity = await this.getLocalIdentity(db);
    const group = await this.getCurrentGroup(db);
    if (!group || group.id !== params.groupId) {
      throw new Error('Dieses Gerät ist nicht Mitglied der angegebenen Familiengruppe.');
    }

    const now = new Date().toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);
    const role: DeviceRole = params.role ?? 'member';
    const permJson = JSON.stringify(
      role === 'primary' ? DEFAULT_PRIMARY_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS,
    );

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO sync_devices (
          device_id, group_id, device_name, role, permissions_json,
          spki_sha256, public_key_b64, cert_pem, status,
          added_at_hlc, added_by_device_id, revoked_at_hlc, revoked_by_device_id,
          signature_b64, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL, NULL, '', 1, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET
          device_name = excluded.device_name,
          spki_sha256 = excluded.spki_sha256,
          public_key_b64 = excluded.public_key_b64,
          cert_pem = excluded.cert_pem,
          status = 'active',
          revoked_at_hlc = NULL,
          revoked_by_device_id = NULL,
          version = sync_devices.version + 1,
          updated_at = excluded.updated_at`,
        [
          params.peerDeviceId,
          params.groupId,
          params.peerDeviceName.trim() || 'Neues Familiengerät',
          role,
          permJson,
          params.peerSpkiSha256,
          params.peerPublicKeyB64,
          params.peerCertPem ?? '',
          hlc,
          identity.device_id,
          now,
          now,
        ],
        false,
      );

      await db.run(
        `INSERT INTO sync_group_memberships (
          id, group_id, device_id, role, permissions_json, status, epoch, updated_at_hlc, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
        ON CONFLICT(group_id, device_id) DO UPDATE SET
          status = 'active',
          epoch = excluded.epoch,
          updated_at_hlc = excluded.updated_at_hlc,
          updated_at = excluded.updated_at`,
        [
          makeUuid(),
          params.groupId,
          params.peerDeviceId,
          role,
          permJson,
          group.epoch,
          hlc,
          now,
          now,
        ],
        false,
      );

      await this.tracking.recordSyncDeviceSnapshot(db, params.peerDeviceId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.pushAuthorizedPeersToNative(db);
    const devices = await this.listDevices(db);
    return devices.find(d => d.device_id === params.peerDeviceId)!;
  }

  public async revokeDevice(
    targetDeviceId: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<{ newEpoch: number }> {
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.getLocalIdentity(db);
    const group = await this.getCurrentGroup(db);

    if (!group || !identity.group_id) {
      throw new Error('Es ist keine aktive Familiengruppe vorhanden.');
    }
    if (targetDeviceId === identity.device_id) {
      throw new Error('Das eigene Gerät kann nicht über einen Widerruf entfernt werden.');
    }

    const devices = await this.listDevices(db);
    const target = devices.find(d => d.device_id === targetDeviceId);
    if (!target) {
      throw new Error('Das ausgewählte Gerät wurde in der Familiengruppe nicht gefunden.');
    }

    const now = new Date().toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);
    const newEpoch = group.epoch + 1;
    const rotatedKeyB64 = generateRandom256BitB64();

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE sync_devices
         SET status = 'revoked',
             revoked_at_hlc = ?,
             revoked_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE device_id = ? AND group_id = ?`,
        [hlc, identity.device_id, now, targetDeviceId, group.id],
        false,
      );

      await db.run(
        `UPDATE sync_group_memberships
         SET status = 'revoked',
             epoch = ?,
             updated_at_hlc = ?,
             updated_at = ?
         WHERE device_id = ? AND group_id = ?`,
        [newEpoch, hlc, now, targetDeviceId, group.id],
        false,
      );

      await db.run(
        `UPDATE sync_groups SET epoch = ?, updated_at = ? WHERE id = ?`,
        [newEpoch, now, group.id],
        false,
      );

      await this.storeEpochKey(db, newEpoch, rotatedKeyB64);
      await this.tracking.recordSyncDeviceSnapshot(db, targetDeviceId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.pushAuthorizedPeersToNative(db);
    return { newEpoch };
  }

  public async renameLocalDevice(
    newName: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const trimmed = newName.trim();
    if (!trimmed) {
      throw new Error('Der Gerätename darf nicht leer sein.');
    }
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.getLocalIdentity(db);
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE sync_device_identity SET device_name = ?, updated_at = ? WHERE id = 'local'`,
        [trimmed, now],
        false,
      );
      if (identity.group_id) {
        await db.run(
          `UPDATE sync_devices
           SET device_name = ?, version = version + 1, updated_at = ?
           WHERE device_id = ?`,
          [trimmed, now, identity.device_id],
          false,
        );
        await this.tracking.recordSyncDeviceSnapshot(db, identity.device_id);
      }
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async setSyncEnabled(
    enabled: boolean,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const now = new Date().toISOString();
    await db.run(
      `UPDATE sync_device_identity SET sync_enabled = ?, updated_at = ? WHERE id = 'local'`,
      [enabled ? 1 : 0, now],
    );
    if (!enabled) {
      await LanSync.stopDiscovery();
      await LanSync.stopServer();
    } else {
      await this.pushAuthorizedPeersToNative(db);
    }
  }

  public async pushAuthorizedPeersToNative(dbArg?: ISQLiteDBConnection): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const devices = await this.listDevices(db);
    const peers = devices
      .filter(d => d.status === 'active' && d.device_id !== identity.device_id && d.spki_sha256)
      .map(d => ({
        deviceId: d.device_id,
        spkiSha256: d.spki_sha256,
        deviceName: d.device_name,
      }));
    await LanSync.setAuthorizedPeers(peers);
  }
}
