import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import type {
  LocalDeviceIdentity,
  SyncConflictRecord,
  SyncEntityMeta,
  SyncOperation,
  SyncOutboxEvent,
  SyncTombstone,
  SyncableEntityType,
  VersionVector,
} from './sync-types';
import { makeUuid } from './uuid';

export const SYNC_PROTOCOL_VERSION = 1;
export const SYNC_MIN_COMPATIBLE_VERSION = 1;

const KV_LOCAL_SEQ = 'local_seq';
const KV_LAST_HLC = 'last_hlc';

function padCounter(counter: number): string {
  return String(Math.max(0, Math.min(9999, Math.trunc(counter)))).padStart(4, '0');
}

export function formatHlc(physicalMs: number, counter: number, deviceId: string): string {
  const safeMs = Number.isFinite(physicalMs) && physicalMs > 0 ? Math.trunc(physicalMs) : Date.now();
  const iso = new Date(safeMs).toISOString();
  return `${iso}|${padCounter(counter)}|${deviceId}`;
}

export function parseHlc(hlc: string): {
  physicalMs: number;
  counter: number;
  deviceId: string;
} {
  const parts = hlc.split('|');
  if (parts.length >= 3) {
    const ms = Date.parse(parts[0]);
    const counter = Number.parseInt(parts[1], 10);
    const deviceId = parts.slice(2).join('|');
    if (Number.isFinite(ms) && Number.isFinite(counter)) {
      return { physicalMs: ms, counter, deviceId };
    }
  }
  const fallbackMs = Date.parse(hlc);
  return {
    physicalMs: Number.isFinite(fallbackMs) ? fallbackMs : 0,
    counter: 0,
    deviceId: '',
  };
}

export function compareHlc(
  hlcA: string,
  deviceA: string,
  hlcB: string,
  deviceB: string,
): number {
  const a = parseHlc(hlcA);
  const b = parseHlc(hlcB);
  if (a.physicalMs !== b.physicalMs) {
    return a.physicalMs < b.physicalMs ? -1 : 1;
  }
  if (a.counter !== b.counter) {
    return a.counter < b.counter ? -1 : 1;
  }
  const devA = deviceA || a.deviceId;
  const devB = deviceB || b.deviceId;
  if (devA === devB) return 0;
  return devA < devB ? -1 : 1;
}

export class SyncTrackingService {
  private static instance: SyncTrackingService;
  private readonly database = DatabaseService.getInstance();
  private suppressDepth = 0;

  private constructor() {}

  public static getInstance(): SyncTrackingService {
    if (!SyncTrackingService.instance) {
      SyncTrackingService.instance = new SyncTrackingService();
    }
    return SyncTrackingService.instance;
  }

  public isTrackingSuppressed(): boolean {
    return this.suppressDepth > 0;
  }

  public async runWithoutTracking<T>(work: () => Promise<T>): Promise<T> {
    this.suppressDepth += 1;
    try {
      return await work();
    } finally {
      this.suppressDepth = Math.max(0, this.suppressDepth - 1);
    }
  }

  private async getKv(
    db: ISQLiteDBConnection,
    key: string,
  ): Promise<string | null> {
    const res = await db.query('SELECT value FROM sync_state_kv WHERE key = ?', [key]);
    const row = (res.values ?? [])[0] as { value?: string } | undefined;
    return row?.value ?? null;
  }

  private async setKv(
    db: ISQLiteDBConnection,
    key: string,
    value: string,
    now: string,
  ): Promise<void> {
    await db.run(
      `INSERT INTO sync_state_kv (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`,
      [key, value, now],
      false,
    );
  }

  public async getOrCreateLocalIdentity(
    dbArg?: ISQLiteDBConnection,
    defaultName = 'Dieses Gerät',
  ): Promise<LocalDeviceIdentity> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existingRes = await db.query(
      `SELECT device_id, device_name, is_primary, spki_sha256,
              public_key_b64, cert_pem, group_id, sync_enabled,
              created_at, updated_at
       FROM sync_device_identity
       WHERE id = 'local'`,
    );

    const existing = (existingRes.values ?? [])[0] as
      | {
          device_id: string;
          device_name: string;
          is_primary: number;
          spki_sha256: string;
          public_key_b64: string;
          cert_pem: string;
          group_id: string | null;
          sync_enabled: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (existing) {
      return {
        device_id: existing.device_id,
        device_name: existing.device_name,
        is_primary: Number(existing.is_primary) === 1,
        spki_sha256: existing.spki_sha256 ?? '',
        public_key_b64: existing.public_key_b64 ?? '',
        cert_pem: existing.cert_pem ?? '',
        group_id: existing.group_id ?? null,
        sync_enabled: Number(existing.sync_enabled) === 1,
        created_at: existing.created_at,
        updated_at: existing.updated_at,
      };
    }

    const deviceId = makeUuid();
    const now = new Date().toISOString();
    const safeName = defaultName.trim() || 'Dieses Gerät';

    await db.run(
      `INSERT OR IGNORE INTO sync_device_identity (
        id, device_id, device_name, is_primary, spki_sha256,
        public_key_b64, cert_pem, group_id, sync_enabled, created_at, updated_at
      ) VALUES ('local', ?, ?, 0, '', '', '', NULL, 0, ?, ?)`,
      [deviceId, safeName, now, now],
      false,
    );

    return this.getOrCreateLocalIdentity(db, safeName);
  }

  public async nextHlc(
    db: ISQLiteDBConnection,
    deviceId: string,
    remoteHlc?: string,
  ): Promise<string> {
    const nowMs = Date.now();
    const storedHlc = await this.getKv(db, KV_LAST_HLC);
    const localParsed = storedHlc
      ? parseHlc(storedHlc)
      : { physicalMs: 0, counter: 0, deviceId };
    const remoteParsed = remoteHlc
      ? parseHlc(remoteHlc)
      : { physicalMs: 0, counter: 0, deviceId: '' };

    const maxPhysical = Math.max(nowMs, localParsed.physicalMs, remoteParsed.physicalMs);
    let nextCounter = 0;

    if (maxPhysical === localParsed.physicalMs && maxPhysical === remoteParsed.physicalMs) {
      nextCounter = Math.max(localParsed.counter, remoteParsed.counter) + 1;
    } else if (maxPhysical === localParsed.physicalMs) {
      nextCounter = localParsed.counter + 1;
    } else if (maxPhysical === remoteParsed.physicalMs) {
      nextCounter = remoteParsed.counter + 1;
    }

    const next = formatHlc(maxPhysical, nextCounter, deviceId);
    await this.setKv(db, KV_LAST_HLC, next, new Date().toISOString());
    return next;
  }

  private async nextOriginSeq(db: ISQLiteDBConnection): Promise<number> {
    const raw = await this.getKv(db, KV_LOCAL_SEQ);
    const current = raw ? Number.parseInt(raw, 10) : 0;
    const next = Number.isFinite(current) && current >= 0 ? current + 1 : 1;
    await this.setKv(db, KV_LOCAL_SEQ, String(next), new Date().toISOString());
    return next;
  }

  public async recordUpsert(
    db: ISQLiteDBConnection,
    entityType: SyncableEntityType,
    entityId: string,
    payload: unknown,
    options?: { createdAt?: string; updatedAt?: string },
  ): Promise<void> {
    if (this.suppressDepth > 0 || !entityId.trim()) {
      return;
    }

    const identity = await this.getOrCreateLocalIdentity(db);
    const now = options?.updatedAt ?? new Date().toISOString();
    const createdAt = options?.createdAt ?? now;
    const hlc = await this.nextHlc(db, identity.device_id);
    const originSeq = await this.nextOriginSeq(db);
    const eventId = makeUuid();

    const metaRes = await db.query(
      `SELECT version, created_at FROM sync_entity_meta
       WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
    );
    const existingMeta = (metaRes.values ?? [])[0] as
      | { version?: number; created_at?: string }
      | undefined;

    const nextVersion = Number(existingMeta?.version ?? 0) + 1;
    const effectiveCreatedAt = existingMeta?.created_at ?? createdAt;

    await db.run(
      `INSERT INTO sync_entity_meta (
        entity_type, entity_id, created_at, updated_at,
        updated_by_device_id, hlc_ts, version, sync_status, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        updated_at = excluded.updated_at,
        updated_by_device_id = excluded.updated_by_device_id,
        hlc_ts = excluded.hlc_ts,
        version = excluded.version,
        sync_status = 'pending',
        deleted_at = NULL`,
      [
        entityType,
        entityId,
        effectiveCreatedAt,
        now,
        identity.device_id,
        hlc,
        nextVersion,
      ],
      false,
    );

    await db.run(
      `DELETE FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
      false,
    );

    await db.run(
      `INSERT INTO sync_outbox (
        event_id, origin_device_id, origin_seq, hlc_ts,
        entity_type, entity_id, operation, version,
        payload_json, sync_status, retry_count, last_attempt_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'upsert', ?, ?, 'pending', 0, NULL, ?)`,
      [
        eventId,
        identity.device_id,
        originSeq,
        hlc,
        entityType,
        entityId,
        nextVersion,
        JSON.stringify(payload),
        now,
      ],
      false,
    );

    await db.run(
      `INSERT OR IGNORE INTO sync_applied_events (
        event_id, origin_device_id, origin_seq, applied_at
      ) VALUES (?, ?, ?, ?)`,
      [eventId, identity.device_id, originSeq, now],
      false,
    );
  }

  public async recordDelete(
    db: ISQLiteDBConnection,
    entityType: SyncableEntityType,
    entityId: string,
    payload: unknown = { id: entityId },
  ): Promise<void> {
    if (this.suppressDepth > 0 || !entityId.trim()) {
      return;
    }

    const identity = await this.getOrCreateLocalIdentity(db);
    const now = new Date().toISOString();
    const hlc = await this.nextHlc(db, identity.device_id);
    const originSeq = await this.nextOriginSeq(db);
    const eventId = makeUuid();

    const metaRes = await db.query(
      `SELECT version, created_at FROM sync_entity_meta
       WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
    );
    const existingMeta = (metaRes.values ?? [])[0] as
      | { version?: number; created_at?: string }
      | undefined;
    const nextVersion = Number(existingMeta?.version ?? 0) + 1;

    await db.run(
      `INSERT INTO sync_entity_meta (
        entity_type, entity_id, created_at, updated_at,
        updated_by_device_id, hlc_ts, version, sync_status, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        updated_at = excluded.updated_at,
        updated_by_device_id = excluded.updated_by_device_id,
        hlc_ts = excluded.hlc_ts,
        version = excluded.version,
        sync_status = 'pending',
        deleted_at = excluded.deleted_at`,
      [
        entityType,
        entityId,
        existingMeta?.created_at ?? now,
        now,
        identity.device_id,
        hlc,
        nextVersion,
        now,
      ],
      false,
    );

    await db.run(
      `INSERT INTO sync_tombstones (
        entity_type, entity_id, deleted_at, deleted_hlc, origin_device_id, version
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        deleted_at = excluded.deleted_at,
        deleted_hlc = excluded.deleted_hlc,
        origin_device_id = excluded.origin_device_id,
        version = excluded.version`,
      [entityType, entityId, now, hlc, identity.device_id, nextVersion],
      false,
    );

    await db.run(
      `INSERT INTO sync_outbox (
        event_id, origin_device_id, origin_seq, hlc_ts,
        entity_type, entity_id, operation, version,
        payload_json, sync_status, retry_count, last_attempt_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'delete', ?, ?, 'pending', 0, NULL, ?)`,
      [
        eventId,
        identity.device_id,
        originSeq,
        hlc,
        entityType,
        entityId,
        nextVersion,
        JSON.stringify(payload),
        now,
      ],
      false,
    );

    await db.run(
      `INSERT OR IGNORE INTO sync_applied_events (
        event_id, origin_device_id, origin_seq, applied_at
      ) VALUES (?, ?, ?, ?)`,
      [eventId, identity.device_id, originSeq, now],
      false,
    );
  }

  public async recordRemoteEventInOutbox(
    db: ISQLiteDBConnection,
    event: {
      event_id: string;
      origin_device_id: string;
      origin_seq: number;
      hlc_ts: string;
      entity_type: SyncableEntityType;
      entity_id: string;
      operation: SyncOperation;
      version: number;
      payload_json: string;
    },
  ): Promise<void> {
    await db.run(
      `INSERT OR IGNORE INTO sync_outbox (
        event_id, origin_device_id, origin_seq, hlc_ts,
        entity_type, entity_id, operation, version,
        payload_json, sync_status, retry_count, last_attempt_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'acked', 0, NULL, ?)`,
      [
        event.event_id,
        event.origin_device_id,
        event.origin_seq,
        event.hlc_ts,
        event.entity_type,
        event.entity_id,
        event.operation,
        event.version,
        event.payload_json,
        new Date().toISOString(),
      ],
      false,
    );
  }

  public async recoverInterruptedTransfers(
    dbArg?: ISQLiteDBConnection,
  ): Promise<number> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.run(
      `UPDATE sync_outbox
       SET sync_status = 'pending',
           retry_count = retry_count + 1
       WHERE sync_status = 'in_flight'`,
      [],
      false,
    );

    await db.run(
      `UPDATE sync_entity_meta
       SET sync_status = 'pending'
       WHERE sync_status = 'in_flight'`,
      [],
      false,
    );

    return Number(res.changes?.changes ?? 0);
  }

  public async markOutboxInFlight(
    db: ISQLiteDBConnection,
    eventIds: string[],
  ): Promise<void> {
    if (eventIds.length === 0) return;
    const now = new Date().toISOString();
    const placeholders = eventIds.map(() => '?').join(', ');
    await db.run(
      `UPDATE sync_outbox
       SET sync_status = 'in_flight', last_attempt_at = ?
       WHERE event_id IN (${placeholders})
         AND sync_status IN ('pending', 'failed')`,
      [now, ...eventIds],
      false,
    );
  }

  public async markOutboxFailed(
    db: ISQLiteDBConnection,
    eventIds: string[],
  ): Promise<void> {
    if (eventIds.length === 0) return;
    const placeholders = eventIds.map(() => '?').join(', ');
    await db.run(
      `UPDATE sync_outbox
       SET sync_status = 'pending', retry_count = retry_count + 1
       WHERE event_id IN (${placeholders})
         AND sync_status = 'in_flight'`,
      eventIds,
      false,
    );
  }

  public async markOutboxAcked(
    db: ISQLiteDBConnection,
    eventIds: string[],
  ): Promise<void> {
    if (eventIds.length === 0) return;
    const placeholders = eventIds.map(() => '?').join(', ');
    await db.run(
      `UPDATE sync_outbox
       SET sync_status = 'acked'
       WHERE event_id IN (${placeholders})`,
      eventIds,
      false,
    );

    await db.run(
      `UPDATE sync_entity_meta
       SET sync_status = 'synced'
       WHERE EXISTS (
         SELECT 1 FROM sync_outbox o
         WHERE o.event_id IN (${placeholders})
           AND o.entity_type = sync_entity_meta.entity_type
           AND o.entity_id = sync_entity_meta.entity_id
           AND o.sync_status = 'acked'
       )
       AND NOT EXISTS (
         SELECT 1 FROM sync_outbox o2
         WHERE o2.entity_type = sync_entity_meta.entity_type
           AND o2.entity_id = sync_entity_meta.entity_id
           AND o2.sync_status IN ('pending', 'in_flight', 'failed')
       )`,
      eventIds,
      false,
    );
  }

  public async getLocalVersionVector(
    dbArg?: ISQLiteDBConnection,
  ): Promise<VersionVector> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.query(
      `SELECT origin_device_id, MAX(origin_seq) AS max_seq
       FROM sync_applied_events
       GROUP BY origin_device_id`,
    );
    const vector: VersionVector = {};
    for (const row of (res.values ?? []) as Array<{
      origin_device_id: string;
      max_seq: number;
    }>) {
      if (row.origin_device_id) {
        vector[row.origin_device_id] = Number(row.max_seq ?? 0);
      }
    }

    const identity = await this.getOrCreateLocalIdentity(db);
    const localSeqRaw = await this.getKv(db, KV_LOCAL_SEQ);
    const localSeq = localSeqRaw ? Number.parseInt(localSeqRaw, 10) : 0;
    if (Number.isFinite(localSeq) && localSeq > (vector[identity.device_id] ?? 0)) {
      vector[identity.device_id] = localSeq;
    }

    return vector;
  }

  public async getMissingEventsForVector(
    dbArg: ISQLiteDBConnection | undefined,
    remoteVector: VersionVector,
    limit = 100,
  ): Promise<SyncOutboxEvent[]> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.query(
      `SELECT seq, event_id, origin_device_id, origin_seq, hlc_ts,
              entity_type, entity_id, operation, version,
              payload_json, sync_status, retry_count, last_attempt_at, created_at
       FROM sync_outbox
       ORDER BY seq ASC`,
    );

    const rows = (res.values ?? []) as SyncOutboxEvent[];
    const missing: SyncOutboxEvent[] = [];
    for (const row of rows) {
      const acked = Number(remoteVector[row.origin_device_id] ?? 0);
      if (Number(row.origin_seq) > acked) {
        missing.push({
          ...row,
          seq: Number(row.seq),
          origin_seq: Number(row.origin_seq),
          version: Number(row.version),
          retry_count: Number(row.retry_count ?? 0),
        });
        if (missing.length >= limit) break;
      }
    }
    return missing;
  }

  public async getEntityMeta(
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<SyncEntityMeta | null> {
    const db = await this.database.getDatabase();
    const res = await db.query(
      `SELECT * FROM sync_entity_meta WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
    );
    const row = (res.values ?? [])[0] as SyncEntityMeta | undefined;
    return row ? { ...row, version: Number(row.version) } : null;
  }

  public async getTombstone(
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<SyncTombstone | null> {
    const db = await this.database.getDatabase();
    const res = await db.query(
      `SELECT * FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
    );
    const row = (res.values ?? [])[0] as SyncTombstone | undefined;
    return row ? { ...row, version: Number(row.version) } : null;
  }

  public async getConflicts(unresolvedOnly = false): Promise<SyncConflictRecord[]> {
    const db = await this.database.getDatabase();
    const sql = unresolvedOnly
      ? `SELECT * FROM sync_conflicts WHERE resolved = 0 ORDER BY created_at DESC`
      : `SELECT * FROM sync_conflicts ORDER BY created_at DESC`;
    const res = await db.query(sql);
    return ((res.values ?? []) as Array<Omit<SyncConflictRecord, 'resolved'> & { resolved: number }>).map(
      row => ({
        ...row,
        resolved: Number(row.resolved) === 1,
      }),
    );
  }

  public async resolveConflict(conflictId: string): Promise<void> {
    const db = await this.database.getDatabase();
    await db.run(
      `UPDATE sync_conflicts SET resolved = 1 WHERE id = ?`,
      [conflictId],
    );
  }

  public async getPendingOutboxCount(): Promise<number> {
    const db = await this.database.getDatabase();
    const res = await db.query(
      `SELECT COUNT(*) AS cnt FROM sync_outbox WHERE sync_status IN ('pending', 'in_flight', 'failed')`,
    );
    const row = (res.values ?? [])[0] as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  public async recordMediaAssetSnapshot(
    db: ISQLiteDBConnection,
    asset: {
      mediaId: string;
      relativePath: string;
      mimeType: string;
      byteSize: number;
      sha256: string;
      plainSha256?: string | null;
      encryptionVersion: number;
      createdAt?: string;
    },
  ): Promise<void> {
    if (this.suppressDepth > 0) return;
    const now = asset.createdAt ?? new Date().toISOString();
    await this.recordUpsert(
      db,
      'media_asset',
      asset.mediaId,
      {
        id: asset.mediaId,
        relative_path: asset.relativePath,
        mime_type: asset.mimeType,
        byte_size: asset.byteSize,
        sha256: asset.sha256,
        plain_sha256: asset.plainSha256 ?? null,
        encryption_version: asset.encryptionVersion,
        created_at: now,
      },
      { createdAt: now, updatedAt: now },
    );
  }

  public async recordRecipeSnapshot(
    db: ISQLiteDBConnection,
    recipeId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !recipeId.trim()) return;
    const res = await db.query(`SELECT * FROM recipes WHERE id = ?`, [recipeId]);
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;

    const ingRes = await db.query(
      `SELECT id, name, quantity, unit, position, pantry_item_id, pantry_link_mode
       FROM recipe_ingredients WHERE recipe_id = ? ORDER BY position ASC`,
      [recipeId],
    );
    const stepRes = await db.query(
      `SELECT id, instruction, position
       FROM recipe_steps WHERE recipe_id = ? ORDER BY position ASC`,
      [recipeId],
    );

    await this.recordUpsert(
      db,
      'recipe',
      recipeId,
      {
        ...row,
        suitable_meal_type_ids_json:
          typeof row.suitable_meal_type_ids_json === 'string' && row.suitable_meal_type_ids_json.trim()
            ? row.suitable_meal_type_ids_json
            : '[]',
        is_favorite: Number(row.is_favorite ?? 0),
        is_demo: Number(row.is_demo ?? 0) === 1 ? 1 : 0,
        default_servings: Number(row.default_servings ?? 4),
        preparation_minutes: Number(row.preparation_minutes ?? 0),
        cooking_minutes: Number(row.cooking_minutes ?? 0),
        ingredients: ingRes.values ?? [],
        steps: stepRes.values ?? [],
      },
      {
        createdAt: String(row.created_at ?? new Date().toISOString()),
        updatedAt: String(row.updated_at ?? new Date().toISOString()),
      },
    );
  }

  public async recordFamilyMemberSnapshot(
    db: ISQLiteDBConnection,
    memberId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !memberId.trim()) return;
    const res = await db.query(
      `SELECT id, name, created_at, updated_at FROM family_members WHERE id = ?`,
      [memberId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'family_member', memberId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordFamilyMemberDelete(
    db: ISQLiteDBConnection,
    memberId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !memberId.trim()) return;
    await this.recordDelete(db, 'family_member', memberId, { id: memberId });
  }

  public async findMemberPreferenceId(
    db: ISQLiteDBConnection,
    memberId: string,
    recipeId: string,
  ): Promise<string | null> {
    if (this.suppressDepth > 0) return null;
    const res = await db.query(
      `SELECT id FROM member_recipe_preferences WHERE member_id = ? AND recipe_id = ?`,
      [memberId, recipeId],
    );
    const row = (res.values ?? [])[0] as { id?: string } | undefined;
    return row?.id ?? null;
  }

  public async recordMemberPreferenceSnapshot(
    db: ISQLiteDBConnection,
    memberId: string,
    recipeId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0) return;
    const res = await db.query(
      `SELECT id, member_id, recipe_id, preference
       FROM member_recipe_preferences WHERE member_id = ? AND recipe_id = ?`,
      [memberId, recipeId],
    );
    const row = (res.values ?? [])[0] as {
      id: string;
      member_id: string;
      recipe_id: string;
      preference: string;
    } | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'member_recipe_preference', row.id, row);
  }

  public async recordMemberPreferenceDelete(
    db: ISQLiteDBConnection,
    prefId: string | null,
    memberId: string,
    recipeId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !prefId) return;
    await this.recordDelete(db, 'member_recipe_preference', prefId, {
      id: prefId,
      member_id: memberId,
      recipe_id: recipeId,
    });
  }

  public async recordWeeklyPlanSnapshot(
    db: ISQLiteDBConnection,
    planId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !planId.trim()) return;
    const planRes = await db.query(
      `SELECT id, week_start_date, created_at, updated_at FROM weekly_plans WHERE id = ?`,
      [planId],
    );
    const plan = (planRes.values ?? [])[0] as {
      id: string;
      week_start_date: string;
      created_at: string;
      updated_at: string;
    } | undefined;
    if (!plan) return;

    const daysRes = await db.query(
      `SELECT id, plan_date FROM weekly_plan_days WHERE plan_id = ? ORDER BY plan_date ASC`,
      [planId],
    );
    const attRes = await db.query(
      `SELECT a.plan_day_id, a.member_id
       FROM weekly_plan_attendees a
       INNER JOIN weekly_plan_days d ON d.id = a.plan_day_id
       WHERE d.plan_id = ?`,
      [planId],
    );
    const confRes = await db.query(
      `SELECT c.plan_day_id, c.proposal_key, c.confirmed_at
       FROM weekly_shuffle_confirmations c
       INNER JOIN weekly_plan_days d ON d.id = c.plan_day_id
       WHERE d.plan_id = ?`,
      [planId],
    );

    const attendees = (attRes.values ?? []) as Array<{ plan_day_id: string; member_id: string }>;
    const confs = (confRes.values ?? []) as Array<{
      plan_day_id: string;
      proposal_key: string;
      confirmed_at: string;
    }>;

    const days = ((daysRes.values ?? []) as Array<{ id: string; plan_date: string }>).map(d => {
      const conf = confs.find(c => c.plan_day_id === d.id);
      return {
        id: d.id,
        plan_date: d.plan_date,
        attendees: attendees.filter(a => a.plan_day_id === d.id).map(a => a.member_id),
        shuffleConfirmedProposalKey: conf?.proposal_key ?? null,
        shuffleConfirmedAt: conf?.confirmed_at ?? null,
      };
    });

    await this.recordUpsert(
      db,
      'weekly_plan',
      plan.id,
      { ...plan, days },
      { createdAt: plan.created_at, updatedAt: plan.updated_at },
    );
  }

  public async findPlannedItemIdsForDate(
    db: ISQLiteDBConnection,
    planDate: string,
  ): Promise<string[]> {
    if (this.suppressDepth > 0) return [];
    const res = await db.query(
      `SELECT id FROM planned_items WHERE plan_date = ? AND status = 'planned'`,
      [planDate],
    );
    return ((res.values ?? []) as Array<{ id: string }>).map(r => r.id);
  }

  public async recordPlannedItemSnapshot(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    const res = await db.query(
      `SELECT i.id, i.plan_id, p.week_start_date, i.plan_date,
              i.meal_type_id, i.meal_slot_id, i.slot,
              i.recipe_id, i.servings, i.status, i.created_at, i.updated_at
       FROM planned_items i
       INNER JOIN weekly_plans p ON p.id = i.plan_id
       WHERE i.id = ?`,
      [itemId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;

    const attRes = await db.query(
      `SELECT id, member_id FROM planned_item_attendees WHERE planned_item_id = ?`,
      [itemId],
    );
    await this.recordUpsert(
      db,
      'planned_item',
      itemId,
      {
        ...row,
        servings: Number(row.servings ?? 1),
        attendees: attRes.values ?? [],
      },
      {
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    );
  }

  public async recordPlannedItemDelete(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    await this.recordDelete(db, 'planned_item', itemId, { id: itemId });
  }

  public async recordWeekTemplateSnapshot(
    db: ISQLiteDBConnection,
    templateId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !templateId.trim()) return;
    const res = await db.query(
      `SELECT id, name, created_at, updated_at FROM week_templates WHERE id = ?`,
      [templateId],
    );
    const row = (res.values ?? [])[0] as {
      id: string;
      name: string;
      created_at: string;
      updated_at: string;
    } | undefined;
    if (!row) return;

    const itemsRes = await db.query(
      `SELECT id, day_offset, meal_type_id, meal_slot_id, slot, recipe_id, servings
       FROM week_template_items WHERE template_id = ? ORDER BY day_offset ASC`,
      [templateId],
    );
    await this.recordUpsert(
      db,
      'week_template',
      templateId,
      {
        ...row,
        items: (itemsRes.values ?? []) as Array<Record<string, unknown>>,
      },
      { createdAt: row.created_at, updatedAt: row.updated_at },
    );
  }

  public async recordWeekTemplateDelete(
    db: ISQLiteDBConnection,
    templateId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !templateId.trim()) return;
    await this.recordDelete(db, 'week_template', templateId, { id: templateId });
  }

  public async recordCookingEventSnapshot(
    db: ISQLiteDBConnection,
    eventId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !eventId.trim()) return;
    const res = await db.query(
      `SELECT id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
              meal_type_name, meal_slot_name, cooked_at, servings,
              cooked_by_member_id, photo_id, completion_type, note, created_at, updated_at
       FROM cooking_events WHERE id = ?`,
      [eventId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'cooking_event', eventId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordMealTypeUpsert(
    db: ISQLiteDBConnection,
    mealTypeId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !mealTypeId.trim()) return;
    const res = await db.query(
      `SELECT id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_types WHERE id = ?`,
      [mealTypeId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(
      db,
      'meal_type',
      mealTypeId,
      {
        ...row,
        sort_order: Number(row.sort_order ?? 0),
        is_active: Number(row.is_active ?? 1) === 1 ? 1 : 0,
        is_system: Number(row.is_system ?? 0) === 1 ? 1 : 0,
      },
      {
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    );
  }

  public async recordMealSlotUpsert(
    db: ISQLiteDBConnection,
    mealSlotId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !mealSlotId.trim()) return;
    const res = await db.query(
      `SELECT id, meal_type_id, name, slot_key, preferred_category_key,
              preferred_category_id, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_slots WHERE id = ?`,
      [mealSlotId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(
      db,
      'meal_slot',
      mealSlotId,
      {
        ...row,
        preferred_category_id: row.preferred_category_id ?? null,
        sort_order: Number(row.sort_order ?? 0),
        is_active: Number(row.is_active ?? 1) === 1 ? 1 : 0,
        is_system: Number(row.is_system ?? 0) === 1 ? 1 : 0,
      },
      {
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    );
  }

  public async recordRecipeCategorySnapshot(
    db: ISQLiteDBConnection,
    categoryId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !categoryId.trim()) return;
    const res = await db.query(
      `SELECT id, name, normalized_name, color, icon, sort_order,
              is_system, system_key, archived_at, created_at, updated_at
       FROM recipe_categories WHERE id = ?`,
      [categoryId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(
      db,
      'recipe_category',
      categoryId,
      {
        ...row,
        sort_order: Number(row.sort_order ?? 0),
        is_system: Number(row.is_system ?? 0) === 1 ? 1 : 0,
        system_key: row.system_key ?? null,
        archived_at: row.archived_at ?? null,
      },
      {
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    );
  }

  public async recordRecipeCategoryDelete(
    db: ISQLiteDBConnection,
    categoryId: string,
    mergedIntoCategoryId?: string | null,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !categoryId.trim()) return;
    await this.recordDelete(db, 'recipe_category', categoryId, {
      id: categoryId,
      merged_into_category_id: mergedIntoCategoryId?.trim() || null,
    });
  }

  public async recordMealDaySkipUpsert(
    db: ISQLiteDBConnection,
    skipId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !skipId.trim()) return;
    const res = await db.query(
      `SELECT id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at
       FROM meal_day_skips WHERE id = ?`,
      [skipId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(
      db,
      'meal_day_skip',
      skipId,
      {
        ...row,
        is_skipped: Number(row.is_skipped ?? 1) === 1 ? 1 : 0,
      },
      {
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    );
  }

  public async recordCookingEventDelete(
    db: ISQLiteDBConnection,
    eventId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !eventId.trim()) return;
    await this.recordDelete(db, 'cooking_event', eventId, { id: eventId });
  }

  public async recordStorageLocationSnapshot(
    db: ISQLiteDBConnection,
    locationId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !locationId.trim()) return;
    const res = await db.query(
      `SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at
       FROM storage_locations WHERE id = ?`,
      [locationId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'storage_location', locationId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordStorageLocationDelete(
    db: ISQLiteDBConnection,
    locationId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !locationId.trim()) return;
    await this.recordDelete(db, 'storage_location', locationId, { id: locationId });
  }

  public async findMovedPantryAndLocationIds(
    db: ISQLiteDBConnection,
    deletedLocationId: string,
  ): Promise<{ pantryItemIds: string[]; childLocationIds: string[] }> {
    if (this.suppressDepth > 0) {
      return { pantryItemIds: [], childLocationIds: [] };
    }
    const itemRes = await db.query(
      `SELECT id FROM pantry_items WHERE storage_location_id = ?`,
      [deletedLocationId],
    );
    const locRes = await db.query(
      `SELECT id FROM storage_locations WHERE parent_id = ?`,
      [deletedLocationId],
    );
    return {
      pantryItemIds: ((itemRes.values ?? []) as Array<{ id: string }>).map(r => r.id),
      childLocationIds: ((locRes.values ?? []) as Array<{ id: string }>).map(r => r.id),
    };
  }

  public async recordProductCatalogSnapshot(
    db: ISQLiteDBConnection,
    productId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !productId.trim()) return;
    const res = await db.query(
      `SELECT id, barcode, name, normalized_name, brand, category,
              default_quantity, default_unit, package_label,
              ingredients_text, allergens_json, nutriments_json,
              product_photo_id, source, source_attribution, source_license,
              external_product_url, default_storage_location_id, cached_at,
              last_used_at, use_count, created_at, updated_at
       FROM product_catalog WHERE id = ?`,
      [productId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'product_catalog', productId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordProductCatalogDelete(
    db: ISQLiteDBConnection,
    productId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !productId.trim()) return;
    await this.recordDelete(db, 'product_catalog', productId, { id: productId });
  }

  public async recordPantryItemSnapshot(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    const res = await db.query(
      `SELECT id, name, normalized_name, quantity, unit,
              storage_location_id, product_photo_id, best_before_date, expiry_type,
              brand, barcode, purchase_price, last_purchased_at,
              applied_movement_ids_json, product_id, category,
              ingredients_text, allergens_json, nutriments_json,
              source_attribution, created_at, updated_at
       FROM pantry_items WHERE id = ?`,
      [itemId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'pantry_item', itemId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordPantryItemDelete(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    await this.recordDelete(db, 'pantry_item', itemId, { id: itemId });
  }

  public async recordSharedTimerSnapshot(
    db: ISQLiteDBConnection,
    timerId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !timerId.trim()) return;
    const res = await db.query(`SELECT * FROM shared_timers WHERE id = ?`, [timerId]);
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'shared_timer', timerId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordSharedTimerDelete(
    db: ISQLiteDBConnection,
    timerId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !timerId.trim()) return;
    await this.recordDelete(db, 'shared_timer', timerId, { id: timerId });
  }

  public async recordRecipeNextTimeNoteSnapshot(
    db: ISQLiteDBConnection,
    noteId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !noteId.trim()) return;
    const res = await db.query(
      `SELECT id, recipe_id, cooking_event_id, scope, member_id,
              note_text, status, acknowledged_at, created_at, updated_at
       FROM recipe_next_time_notes WHERE id = ?`,
      [noteId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'recipe_next_time_note', noteId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordRecipeNextTimeNoteDelete(
    db: ISQLiteDBConnection,
    noteId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !noteId.trim()) return;
    await this.recordDelete(db, 'recipe_next_time_note', noteId, { id: noteId });
  }

  public async recordShoppingItemSnapshot(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    const res = await db.query(
      `SELECT id, name, normalized_name, quantity, unit, category, note,
              preferred_store, recipe_id, recipe_name, status, checked_at,
              archived_at, bought_quantity, bought_at, bought_by_device_id,
              purchase_id, pantry_item_id, brand, barcode, purchase_price,
              best_before_date, storage_location_id, product_photo_id,
              created_by_device_id, updated_by_device_id, created_at, updated_at
       FROM shopping_items WHERE id = ?`,
      [itemId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'shopping_item', itemId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordShoppingItemDelete(
    db: ISQLiteDBConnection,
    itemId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !itemId.trim()) return;
    await this.recordDelete(db, 'shopping_item', itemId, { id: itemId });
  }

  public async recordShoppingCategoryOrderSnapshot(
    db: ISQLiteDBConnection,
    orderId = 'default',
  ): Promise<void> {
    if (this.suppressDepth > 0 || !orderId.trim()) return;
    const res = await db.query(
      `SELECT id, order_json, updated_by_device_id, created_at, updated_at
       FROM shopping_category_orders WHERE id = ?`,
      [orderId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'shopping_category_order', orderId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordShoppingPurchaseSnapshot(
    db: ISQLiteDBConnection,
    purchaseId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !purchaseId.trim()) return;
    const res = await db.query(
      `SELECT * FROM shopping_purchases WHERE id = ?`,
      [purchaseId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'shopping_purchase', purchaseId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordShoppingPurchaseDelete(
    db: ISQLiteDBConnection,
    purchaseId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !purchaseId.trim()) return;
    await this.recordDelete(db, 'shopping_purchase', purchaseId, { id: purchaseId });
  }

  public async recordPantryStockMovementSnapshot(
    db: ISQLiteDBConnection,
    movementId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !movementId.trim()) return;
    const res = await db.query(
      `SELECT * FROM pantry_stock_movements WHERE id = ?`,
      [movementId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'pantry_stock_movement', movementId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordCookingPantryConsumptionSnapshot(
    db: ISQLiteDBConnection,
    consumptionId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !consumptionId.trim()) return;
    const res = await db.query(
      `SELECT * FROM cooking_pantry_consumptions WHERE id = ?`,
      [consumptionId],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'cooking_pantry_consumption', consumptionId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async recordCookingPantryConsumptionDelete(
    db: ISQLiteDBConnection,
    consumptionId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !consumptionId.trim()) return;
    await this.recordDelete(db, 'cooking_pantry_consumption', consumptionId, {
      id: consumptionId,
    });
  }

  public async recordSyncDeviceSnapshot(
    db: ISQLiteDBConnection,
    deviceId: string,
  ): Promise<void> {
    if (this.suppressDepth > 0 || !deviceId.trim()) return;
    const res = await db.query(`SELECT * FROM sync_devices WHERE device_id = ?`, [deviceId]);
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await this.recordUpsert(db, 'sync_device', deviceId, row, {
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  public async ensurePreSyncBaseline(
    dbArg?: ISQLiteDBConnection,
  ): Promise<number> {
    const db = dbArg ?? (await this.database.getDatabase());
    let createdCount = 0;

    const backfillIds = async (
      entityType: SyncableEntityType,
      tableName: string,
      idCol: string,
      writer: (id: string) => Promise<void>,
    ): Promise<void> => {
      const res = await db.query(
        `SELECT t.${idCol} AS id
         FROM ${tableName} t
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_entity_meta m
           WHERE m.entity_type = ? AND m.entity_id = t.${idCol}
         )`,
        [entityType],
      );
      for (const row of (res.values ?? []) as Array<{ id: string }>) {
        await writer(row.id);
        createdCount += 1;
      }
    };

    await db.beginTransaction();
    try {
      const mediaRes = await db.query(
        `SELECT m.id, m.relative_path, m.mime_type, m.byte_size, m.sha256,
                m.plain_sha256, m.encryption_version, m.created_at
         FROM media_assets m
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_entity_meta s
           WHERE s.entity_type = 'media_asset' AND s.entity_id = m.id
         )`,
      );
      for (const row of (mediaRes.values ?? []) as Array<{
        id: string;
        relative_path: string;
        mime_type: string;
        byte_size: number;
        sha256: string;
        plain_sha256: string | null;
        encryption_version: number;
        created_at: string;
      }>) {
        await this.recordMediaAssetSnapshot(db, {
          mediaId: row.id,
          relativePath: row.relative_path,
          mimeType: row.mime_type,
          byteSize: Number(row.byte_size),
          sha256: row.sha256,
          plainSha256: row.plain_sha256 ?? null,
          encryptionVersion: Number(row.encryption_version),
          createdAt: row.created_at,
        });
        createdCount += 1;
      }

      await backfillIds('recipe_category', 'recipe_categories', 'id', id =>
        this.recordRecipeCategorySnapshot(db, id),
      );
      await backfillIds('recipe', 'recipes', 'id', id => this.recordRecipeSnapshot(db, id));
      await backfillIds('family_member', 'family_members', 'id', id =>
        this.recordFamilyMemberSnapshot(db, id),
      );

      const prefRes = await db.query(
        `SELECT p.member_id, p.recipe_id
         FROM member_recipe_preferences p
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_entity_meta m
           WHERE m.entity_type = 'member_recipe_preference' AND m.entity_id = p.id
         )`,
      );
      for (const row of (prefRes.values ?? []) as Array<{ member_id: string; recipe_id: string }>) {
        await this.recordMemberPreferenceSnapshot(db, row.member_id, row.recipe_id);
        createdCount += 1;
      }

      await backfillIds('storage_location', 'storage_locations', 'id', id =>
        this.recordStorageLocationSnapshot(db, id),
      );
      await backfillIds('product_catalog', 'product_catalog', 'id', id =>
        this.recordProductCatalogSnapshot(db, id),
      );
      await backfillIds('pantry_item', 'pantry_items', 'id', id =>
        this.recordPantryItemSnapshot(db, id),
      );
      await backfillIds('meal_type', 'meal_types', 'id', id =>
        this.recordMealTypeUpsert(db, id),
      );
      await backfillIds('meal_slot', 'meal_slots', 'id', id =>
        this.recordMealSlotUpsert(db, id),
      );
      await backfillIds('meal_day_skip', 'meal_day_skips', 'id', id =>
        this.recordMealDaySkipUpsert(db, id),
      );
      await backfillIds('weekly_plan', 'weekly_plans', 'id', id =>
        this.recordWeeklyPlanSnapshot(db, id),
      );
      await backfillIds('planned_item', 'planned_items', 'id', id =>
        this.recordPlannedItemSnapshot(db, id),
      );
      await backfillIds('week_template', 'week_templates', 'id', id =>
        this.recordWeekTemplateSnapshot(db, id),
      );
      await backfillIds('cooking_event', 'cooking_events', 'id', id =>
        this.recordCookingEventSnapshot(db, id),
      );
      await backfillIds('recipe_next_time_note', 'recipe_next_time_notes', 'id', id =>
        this.recordRecipeNextTimeNoteSnapshot(db, id),
      );
      await backfillIds('shared_timer', 'shared_timers', 'id', id =>
        this.recordSharedTimerSnapshot(db, id),
      );
      await backfillIds('shopping_item', 'shopping_items', 'id', id =>
        this.recordShoppingItemSnapshot(db, id),
      );
      await backfillIds('shopping_category_order', 'shopping_category_orders', 'id', id =>
        this.recordShoppingCategoryOrderSnapshot(db, id),
      );
      await backfillIds('shopping_purchase', 'shopping_purchases', 'id', id =>
        this.recordShoppingPurchaseSnapshot(db, id),
      );
      await backfillIds('pantry_stock_movement', 'pantry_stock_movements', 'id', id =>
        this.recordPantryStockMovementSnapshot(db, id),
      );
      await backfillIds(
        'cooking_pantry_consumption',
        'cooking_pantry_consumptions',
        'id',
        id => this.recordCookingPantryConsumptionSnapshot(db, id),
      );
      await backfillIds('sync_device', 'sync_devices', 'device_id', id =>
        this.recordSyncDeviceSnapshot(db, id),
      );

      await db.commitTransaction();
      return createdCount;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
