import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import { wouldCreateLocationCycle, type StorageLocation } from './pantry-repository';
import {
  areUnitsCompatible,
  combineQuantities,
  subtractQuantities,
} from './shopping-planner-service';
import { SyncTrackingService, compareHlc, parseHlc } from './sync-tracking-service';
import type {
  SyncOperation,
  SyncableEntityType,
} from './sync-types';
import { makeUuid } from './uuid';
import {
  MEAL_TYPE_IDS,
  normalizeMealSlotKey,
  resolveLegacyDinnerSlotId,
} from './meal-config-types';

function parseAppliedMovementIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map(v => String(v)).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export interface IncomingSyncEvent {
  event_id: string;
  origin_device_id: string;
  origin_seq: number;
  hlc_ts: string;
  entity_type: SyncableEntityType;
  entity_id: string;
  operation: SyncOperation;
  version: number;
  payload_json: string;
}

export type ApplyEventOutcome =
  | 'applied'
  | 'duplicate'
  | 'stale'
  | 'conflict-local-kept'
  | 'conflict-remote-won'
  | 'rejected-revoked'
  | 'skipped-missing-parent';

export interface BatchConflictSummary {
  entityType: SyncableEntityType;
  entityId: string;
  winner: 'local' | 'remote' | 'merged';
  summary: string;
}

export interface BatchApplyResult {
  applied: number;
  appliedCount: number;
  duplicateCount: number;
  conflictCount: number;
  rejectedCount: number;
  deferredCount: number;
  conflicts: BatchConflictSummary[];
  outcomes: Array<{ event_id: string; outcome: ApplyEventOutcome }>;
}

const ENTITY_APPLY_PRIORITY: Record<SyncableEntityType, number> = {
  sync_device: 0,
  media_asset: 1,
  family_member: 2,
  storage_location: 3,
  meal_type: 4,
  meal_slot: 5,
  recipe: 6,
  member_recipe_preference: 7,
  pantry_item: 8,
  weekly_plan: 9,
  meal_day_skip: 10,
  planned_item: 11,
  week_template: 12,
  cooking_event: 13,
  shared_timer: 14,
  shopping_category_order: 15,
  shopping_item: 16,
  shopping_purchase: 17,
  pantry_stock_movement: 18,
};

function computeMondayIso(dateIso: string): string {
  const date = new Date(`${dateIso}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Ungültiges Datum im Sync-Event: ${dateIso}`);
  }
  const day = date.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diffToMonday);
  return date.toISOString().slice(0, 10);
}

export class SyncConflictResolver {
  private static instance: SyncConflictResolver;
  private readonly database = DatabaseService.getInstance();
  private readonly tracking = SyncTrackingService.getInstance();

  private constructor() {}

  public static getInstance(): SyncConflictResolver {
    if (!SyncConflictResolver.instance) {
      SyncConflictResolver.instance = new SyncConflictResolver();
    }
    return SyncConflictResolver.instance;
  }

  private sortEventsForApply(events: IncomingSyncEvent[]): IncomingSyncEvent[] {
    return [...events].sort((a, b) => {
      if (a.operation !== b.operation) {
        // Upserts vor Deletes nur wenn unterschiedliche Typen? Nein: HLC/Originreihenfolge wahren,
        // aber Eltern-Entitäten (z. B. Rezept vor geplanter Mahlzeit) zuerst anwenden.
      }
      const pA = ENTITY_APPLY_PRIORITY[a.entity_type] ?? 99;
      const pB = ENTITY_APPLY_PRIORITY[b.entity_type] ?? 99;
      if (pA !== pB) return pA - pB;
      return compareHlc(a.hlc_ts, a.origin_device_id, b.hlc_ts, b.origin_device_id);
    });
  }

  public async applyIncomingBatch(
    events: IncomingSyncEvent[],
    peerDeviceId?: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<BatchApplyResult> {
    if (events.length === 0) {
      return {
        applied: 0,
        appliedCount: 0,
        duplicateCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        deferredCount: 0,
        conflicts: [],
        outcomes: [],
      };
    }

    const db = dbArg ?? (await this.database.getDatabase());
    const sorted = this.sortEventsForApply(events);
    const result: BatchApplyResult = {
      applied: 0,
      appliedCount: 0,
      duplicateCount: 0,
      conflictCount: 0,
      rejectedCount: 0,
      deferredCount: 0,
      conflicts: [],
      outcomes: [],
    };

    await this.tracking.runWithoutTracking(async () => {
      await db.beginTransaction();
      try {
        // Zwei Durchläufe erlauben es, falls ein Eltern-Objekt im selben Batch später einsortiert war.
        let pending = sorted;
        for (let pass = 0; pass < 2 && pending.length > 0; pass += 1) {
          const retryNext: IncomingSyncEvent[] = [];
          for (const event of pending) {
            const outcome = await this.applySingleEventInTx(
              db,
              event,
              peerDeviceId,
              result.conflicts,
            );
            if (outcome === 'skipped-missing-parent' && pass === 0) {
              retryNext.push(event);
              continue;
            }

            result.outcomes.push({ event_id: event.event_id, outcome });
            if (outcome === 'duplicate') {
              result.duplicateCount += 1;
            } else if (outcome === 'rejected-revoked') {
              result.rejectedCount += 1;
            } else if (outcome === 'skipped-missing-parent') {
              result.deferredCount += 1;
            } else if (outcome === 'conflict-local-kept') {
              result.conflictCount += 1;
            } else if (outcome === 'conflict-remote-won') {
              result.conflictCount += 1;
              result.appliedCount += 1;
            } else if (outcome === 'applied') {
              result.appliedCount += 1;
            }
          }
          pending = retryNext;
        }

        result.applied = result.appliedCount;
        await db.commitTransaction();
      } catch (error) {
        await db.rollbackTransaction();
        throw error;
      }
    });

    return result;
  }

  private async isDeviceRevoked(
    db: ISQLiteDBConnection,
    deviceId: string,
  ): Promise<boolean> {
    const res = await db.query(
      `SELECT status FROM sync_devices WHERE device_id = ?`,
      [deviceId],
    );
    const row = (res.values ?? [])[0] as { status?: string } | undefined;
    return row?.status === 'revoked';
  }

  private async applySingleEventInTx(
    db: ISQLiteDBConnection,
    event: IncomingSyncEvent,
    peerDeviceId?: string,
    batchConflicts?: BatchConflictSummary[],
  ): Promise<ApplyEventOutcome> {
    const dupRes = await db.query(
      `SELECT event_id FROM sync_applied_events
       WHERE event_id = ? OR (origin_device_id = ? AND origin_seq = ?)
       LIMIT 1`,
      [event.event_id, event.origin_device_id, event.origin_seq],
    );
    if ((dupRes.values ?? []).length > 0) {
      return 'duplicate';
    }

    if (
      event.entity_type !== 'sync_device' &&
      (await this.isDeviceRevoked(db, event.origin_device_id))
    ) {
      return 'rejected-revoked';
    }

    const now = new Date().toISOString();
    const metaRes = await db.query(
      `SELECT entity_type, entity_id, created_at, updated_at,
              updated_by_device_id, hlc_ts, version, sync_status, deleted_at
       FROM sync_entity_meta
       WHERE entity_type = ? AND entity_id = ?`,
      [event.entity_type, event.entity_id],
    );
    const localMeta = (metaRes.values ?? [])[0] as
      | {
          created_at: string;
          updated_at: string;
          updated_by_device_id: string;
          hlc_ts: string;
          version: number;
          deleted_at: string | null;
        }
      | undefined;

    const tombRes = await db.query(
      `SELECT deleted_at, deleted_hlc, origin_device_id, version
       FROM sync_tombstones
       WHERE entity_type = ? AND entity_id = ?`,
      [event.entity_type, event.entity_id],
    );
    const tombstone = (tombRes.values ?? [])[0] as
      | {
          deleted_at: string;
          deleted_hlc: string;
          origin_device_id: string;
          version: number;
        }
      | undefined;

    let payload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(event.payload_json) as unknown;
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = {};
    }

    if (event.operation === 'delete') {
      if (
        tombstone &&
        compareHlc(
          tombstone.deleted_hlc,
          tombstone.origin_device_id,
          event.hlc_ts,
          event.origin_device_id,
        ) >= 0
      ) {
        await this.markEventAppliedAndRelay(db, event, now);
        return 'stale';
      }

      if (
        localMeta &&
        !localMeta.deleted_at &&
        compareHlc(
          localMeta.hlc_ts,
          localMeta.updated_by_device_id,
          event.hlc_ts,
          event.origin_device_id,
        ) > 0
      ) {
        const localSnap = await this.readCurrentEntityJson(
          db,
          event.entity_type,
          event.entity_id,
        );
        await this.logConflict(db, {
          entityType: event.entity_type,
          entityId: event.entity_id,
          summary: `${event.entity_type}: Lokale Bearbeitung neuer als entfernte Löschung`,
          localSnapshotJson: localSnap,
          remoteSnapshotJson: event.payload_json,
          winner: 'local',
          localHlc: localMeta.hlc_ts,
          remoteHlc: event.hlc_ts,
          localDeviceId: localMeta.updated_by_device_id,
          remoteDeviceId: event.origin_device_id,
          createdAt: now,
        }, batchConflicts);
        await this.markEventAppliedAndRelay(db, event, now);
        return 'conflict-local-kept';
      }

      await this.executeDelete(db, event.entity_type, event.entity_id, payload, now);

      const nextVer = Math.max(
        Number(localMeta?.version ?? 0),
        Number(tombstone?.version ?? 0),
        Number(event.version ?? 1),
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
        [
          event.entity_type,
          event.entity_id,
          now,
          event.hlc_ts,
          event.origin_device_id,
          nextVer,
        ],
        false,
      );

      await db.run(
        `INSERT INTO sync_entity_meta (
          entity_type, entity_id, created_at, updated_at,
          updated_by_device_id, hlc_ts, version, sync_status, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', ?)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          updated_at = excluded.updated_at,
          updated_by_device_id = excluded.updated_by_device_id,
          hlc_ts = excluded.hlc_ts,
          version = excluded.version,
          sync_status = 'synced',
          deleted_at = excluded.deleted_at`,
        [
          event.entity_type,
          event.entity_id,
          localMeta?.created_at ?? now,
          now,
          event.origin_device_id,
          event.hlc_ts,
          nextVer,
          now,
        ],
        false,
      );

      await this.markEventAppliedAndRelay(db, event, now);
      return 'applied';
    }

    // UPSERT path
    if (
      tombstone &&
      compareHlc(
        tombstone.deleted_hlc,
        tombstone.origin_device_id,
        event.hlc_ts,
        event.origin_device_id,
      ) >= 0
    ) {
      if (tombstone.origin_device_id !== event.origin_device_id) {
        await this.logConflict(db, {
          entityType: event.entity_type,
          entityId: event.entity_id,
          summary: `${event.entity_type}: Datensatz wurde bereits auf einem anderen Gerät gelöscht`,
          localSnapshotJson: JSON.stringify(tombstone),
          remoteSnapshotJson: event.payload_json,
          winner: 'local',
          localHlc: tombstone.deleted_hlc,
          remoteHlc: event.hlc_ts,
          localDeviceId: tombstone.origin_device_id,
          remoteDeviceId: event.origin_device_id,
          createdAt: now,
        }, batchConflicts);
        await this.markEventAppliedAndRelay(db, event, now);
        return 'conflict-local-kept';
      }
      await this.markEventAppliedAndRelay(db, event, now);
      return 'stale';
    }

    let isConcurrentConflict = false;
    let bypassOlderHlcForTimerRule = false;

    if (localMeta && !localMeta.deleted_at) {
      const differentDeviceConcurrent =
        localMeta.updated_by_device_id !== event.origin_device_id;

      if (event.entity_type === 'shared_timer' && differentDeviceConcurrent) {
        const localTimerRes = await db.query(
          `SELECT state, completion_source, target_finished_at, paused_at, updated_at
           FROM shared_timers WHERE id = ?`,
          [event.entity_id],
        );
        const localTimer = (localTimerRes.values ?? [])[0] as
          | {
              state: string;
              completion_source: string | null;
              target_finished_at: string | null;
              paused_at: string | null;
              updated_at: string;
            }
          | undefined;

        if (localTimer) {
          const incomingState = String(payload.state ?? 'paused');
          const incomingSource = payload.completion_source ? String(payload.completion_source) : null;
          const incomingIsAuto = incomingState === 'completed' && incomingSource === 'auto';
          const localIsAuto =
            localTimer.state === 'completed' && localTimer.completion_source === 'auto';
          const incomingTargetMs = payload.target_finished_at
            ? Date.parse(String(payload.target_finished_at))
            : NaN;
          const localTargetMs = localTimer.target_finished_at
            ? Date.parse(localTimer.target_finished_at)
            : NaN;

          if (incomingIsAuto) {
            const localPausedBeforeTarget =
              (localTimer.state === 'paused' || localTimer.state === 'cancelled') &&
              (() => {
                const actionMs = Date.parse(localTimer.paused_at || localTimer.updated_at);
                if (!Number.isFinite(incomingTargetMs) || !Number.isFinite(actionMs)) return true;
                return actionMs <= incomingTargetMs;
              })();
            const localResumedLater =
              localTimer.state === 'running' &&
              Number.isFinite(localTargetMs) &&
              Number.isFinite(incomingTargetMs) &&
              localTargetMs > incomingTargetMs;

            if (localPausedBeforeTarget || localResumedLater) {
              const localSnap = await this.readCurrentEntityJson(
                db,
                event.entity_type,
                event.entity_id,
              );
              await this.logConflict(
                db,
                {
                  entityType: event.entity_type,
                  entityId: event.entity_id,
                  summary:
                    'shared_timer: Lokale Timer-Aktion (Pause/Abbruch/Fortsetzen) vor Ablauf gegenüber automatischem Ablauf behalten',
                  localSnapshotJson: localSnap,
                  remoteSnapshotJson: event.payload_json,
                  winner: 'local',
                  localHlc: localMeta.hlc_ts,
                  remoteHlc: event.hlc_ts,
                  localDeviceId: localMeta.updated_by_device_id,
                  remoteDeviceId: event.origin_device_id,
                  createdAt: now,
                },
                batchConflicts,
              );
              await this.markEventAppliedAndRelay(db, event, now);
              return 'conflict-local-kept';
            }
          }

          if (localIsAuto) {
            const remoteActionMs =
              Date.parse(String(payload.paused_at || payload.updated_at || '')) ||
              parseHlc(event.hlc_ts).physicalMs;
            const remotePausedOrCancelledBeforeTarget =
              (incomingState === 'paused' || incomingState === 'cancelled') &&
              (!Number.isFinite(localTargetMs) ||
                !Number.isFinite(remoteActionMs) ||
                remoteActionMs <= localTargetMs);
            const remoteResumedLater =
              incomingState === 'running' &&
              Number.isFinite(localTargetMs) &&
              Number.isFinite(incomingTargetMs) &&
              incomingTargetMs > localTargetMs;

            if (remotePausedOrCancelledBeforeTarget || remoteResumedLater) {
              bypassOlderHlcForTimerRule = true;
              isConcurrentConflict = true;
            }
          }
        }
      }

      if (!bypassOlderHlcForTimerRule) {
        const cmp = compareHlc(
          event.hlc_ts,
          event.origin_device_id,
          localMeta.hlc_ts,
          localMeta.updated_by_device_id,
        );

        if (cmp <= 0) {
          if (differentDeviceConcurrent && cmp < 0) {
            const localSnap = await this.readCurrentEntityJson(
              db,
              event.entity_type,
              event.entity_id,
            );
            await this.logConflict(db, {
              entityType: event.entity_type,
              entityId: event.entity_id,
              summary: `${event.entity_type}: Gleichzeitige Offline-Änderung — neuere lokale Version beibehalten`,
              localSnapshotJson: localSnap,
              remoteSnapshotJson: event.payload_json,
              winner: 'local',
              localHlc: localMeta.hlc_ts,
              remoteHlc: event.hlc_ts,
              localDeviceId: localMeta.updated_by_device_id,
              remoteDeviceId: event.origin_device_id,
              createdAt: now,
            }, batchConflicts);
            await this.markEventAppliedAndRelay(db, event, now);
            return 'conflict-local-kept';
          }
          await this.markEventAppliedAndRelay(db, event, now);
          return 'stale';
        }

        if (differentDeviceConcurrent) {
          isConcurrentConflict = true;
        }
      }
    }

    const prevLocalSnap = isConcurrentConflict
      ? await this.readCurrentEntityJson(db, event.entity_type, event.entity_id)
      : '{}';

    const applyStatus = await this.executeUpsert(
      db,
      event,
      payload,
      now,
      peerDeviceId,
      batchConflicts,
    );

    if (applyStatus === 'missing-parent') {
      return 'skipped-missing-parent';
    }
    if (applyStatus === 'local-kept-by-rule') {
      await this.markEventAppliedAndRelay(db, event, now);
      return 'conflict-local-kept';
    }

    if (isConcurrentConflict && localMeta) {
      await this.logConflict(db, {
        entityType: event.entity_type,
        entityId: event.entity_id,
        summary: `${event.entity_type}: Gleichzeitige Offline-Änderung — neuere Version übernommen`,
        localSnapshotJson: prevLocalSnap,
        remoteSnapshotJson: event.payload_json,
        winner: applyStatus === 'merged' ? 'merged' : 'remote',
        localHlc: localMeta.hlc_ts,
        remoteHlc: event.hlc_ts,
        localDeviceId: localMeta.updated_by_device_id,
        remoteDeviceId: event.origin_device_id,
        createdAt: now,
      }, batchConflicts);
    }

    await db.run(
      `DELETE FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?`,
      [event.entity_type, event.entity_id],
      false,
    );

    const nextVersion = Math.max(
      Number(localMeta?.version ?? 0),
      Number(event.version ?? 1),
    );

    await db.run(
      `INSERT INTO sync_entity_meta (
        entity_type, entity_id, created_at, updated_at,
        updated_by_device_id, hlc_ts, version, sync_status, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', NULL)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        updated_at = excluded.updated_at,
        updated_by_device_id = excluded.updated_by_device_id,
        hlc_ts = excluded.hlc_ts,
        version = excluded.version,
        sync_status = 'synced',
        deleted_at = NULL`,
      [
        event.entity_type,
        event.entity_id,
        localMeta?.created_at ?? String(payload.created_at ?? now),
        String(payload.updated_at ?? now),
        event.origin_device_id,
        event.hlc_ts,
        nextVersion,
      ],
      false,
    );

    await this.markEventAppliedAndRelay(db, event, now);
    return isConcurrentConflict ? 'conflict-remote-won' : 'applied';
  }

  private async markEventAppliedAndRelay(
    db: ISQLiteDBConnection,
    event: IncomingSyncEvent,
    now: string,
  ): Promise<void> {
    await db.run(
      `INSERT OR IGNORE INTO sync_applied_events (
        event_id, origin_device_id, origin_seq, applied_at
      ) VALUES (?, ?, ?, ?)`,
      [event.event_id, event.origin_device_id, event.origin_seq, now],
      false,
    );
    await this.tracking.recordRemoteEventInOutbox(db, event);
  }

  private async logConflict(
    db: ISQLiteDBConnection,
    input: {
      entityType: SyncableEntityType;
      entityId: string;
      summary: string;
      localSnapshotJson: string;
      remoteSnapshotJson: string;
      winner: 'local' | 'remote' | 'merged';
      localHlc: string;
      remoteHlc: string;
      localDeviceId: string;
      remoteDeviceId: string;
      createdAt: string;
    },
    batchConflicts?: BatchConflictSummary[],
  ): Promise<void> {
    if (batchConflicts) {
      batchConflicts.push({
        entityType: input.entityType,
        entityId: input.entityId,
        winner: input.winner,
        summary: input.summary,
      });
    }
    await db.run(
      `INSERT INTO sync_conflicts (
        id, entity_type, entity_id, summary,
        local_snapshot_json, remote_snapshot_json, winner,
        local_hlc, remote_hlc, local_device_id, remote_device_id,
        resolved, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        makeUuid(),
        input.entityType,
        input.entityId,
        input.summary,
        input.localSnapshotJson,
        input.remoteSnapshotJson,
        input.winner,
        input.localHlc,
        input.remoteHlc,
        input.localDeviceId,
        input.remoteDeviceId,
        input.createdAt,
      ],
      false,
    );
  }

  private async readCurrentEntityJson(
    db: ISQLiteDBConnection,
    entityType: SyncableEntityType,
    entityId: string,
  ): Promise<string> {
    const tableMap: Partial<Record<SyncableEntityType, { table: string; col: string }>> = {
      recipe: { table: 'recipes', col: 'id' },
      family_member: { table: 'family_members', col: 'id' },
      member_recipe_preference: { table: 'member_recipe_preferences', col: 'id' },
      meal_type: { table: 'meal_types', col: 'id' },
      meal_slot: { table: 'meal_slots', col: 'id' },
      meal_day_skip: { table: 'meal_day_skips', col: 'id' },
      weekly_plan: { table: 'weekly_plans', col: 'id' },
      planned_item: { table: 'planned_items', col: 'id' },
      week_template: { table: 'week_templates', col: 'id' },
      cooking_event: { table: 'cooking_events', col: 'id' },
      storage_location: { table: 'storage_locations', col: 'id' },
      pantry_item: { table: 'pantry_items', col: 'id' },
      media_asset: { table: 'media_assets', col: 'id' },
      shared_timer: { table: 'shared_timers', col: 'id' },
      shopping_item: { table: 'shopping_items', col: 'id' },
      shopping_category_order: { table: 'shopping_category_orders', col: 'id' },
      shopping_purchase: { table: 'shopping_purchases', col: 'id' },
      pantry_stock_movement: { table: 'pantry_stock_movements', col: 'id' },
      sync_device: { table: 'sync_devices', col: 'device_id' },
    };
    const spec = tableMap[entityType];
    if (!spec) return '{}';
    const res = await db.query(
      `SELECT * FROM ${spec.table} WHERE ${spec.col} = ?`,
      [entityId],
    );
    const row = (res.values ?? [])[0];
    return row ? JSON.stringify(row) : '{}';
  }

  private async executeDelete(
    db: ISQLiteDBConnection,
    entityType: SyncableEntityType,
    entityId: string,
    payload: Record<string, unknown>,
    now: string,
  ): Promise<void> {
    switch (entityType) {
      case 'recipe':
        await db.run(
          `UPDATE recipes SET archived_at = COALESCE(archived_at, ?), updated_at = ? WHERE id = ?`,
          [now, now, entityId],
          false,
        );
        return;
      case 'family_member':
        await db.run(`DELETE FROM family_members WHERE id = ?`, [entityId], false);
        return;
      case 'member_recipe_preference':
        if (payload.member_id && payload.recipe_id) {
          await db.run(
            `DELETE FROM member_recipe_preferences WHERE id = ? OR (member_id = ? AND recipe_id = ?)`,
            [entityId, String(payload.member_id), String(payload.recipe_id)],
            false,
          );
        } else {
          await db.run(
            `DELETE FROM member_recipe_preferences WHERE id = ?`,
            [entityId],
            false,
          );
        }
        return;
      case 'planned_item':
        await db.run(`DELETE FROM planned_items WHERE id = ?`, [entityId], false);
        return;
      case 'week_template':
        await db.run(`DELETE FROM week_templates WHERE id = ?`, [entityId], false);
        return;
      case 'cooking_event':
        await db.run(`DELETE FROM cooking_events WHERE id = ?`, [entityId], false);
        return;
      case 'storage_location':
        await db.run(
          `UPDATE pantry_items SET storage_location_id = NULL, updated_at = ? WHERE storage_location_id = ?`,
          [now, entityId],
          false,
        );
        await db.run(
          `UPDATE storage_locations SET parent_id = NULL, updated_at = ? WHERE parent_id = ?`,
          [now, entityId],
          false,
        );
        await db.run(`DELETE FROM storage_locations WHERE id = ?`, [entityId], false);
        return;
      case 'pantry_item':
        await db.run(`DELETE FROM pantry_items WHERE id = ?`, [entityId], false);
        return;
      case 'media_asset':
        await db.run(
          `DELETE FROM media_assets
           WHERE id = ?
             AND NOT EXISTS (SELECT 1 FROM recipes WHERE main_photo_id = ?)
             AND NOT EXISTS (SELECT 1 FROM cooking_events WHERE photo_id = ?)
             AND NOT EXISTS (SELECT 1 FROM storage_locations WHERE photo_id = ?)
             AND NOT EXISTS (SELECT 1 FROM pantry_items WHERE product_photo_id = ?)
             AND NOT EXISTS (SELECT 1 FROM shopping_items WHERE product_photo_id = ?)
             AND NOT EXISTS (SELECT 1 FROM shopping_purchases WHERE product_photo_id = ?)`,
          [entityId, entityId, entityId, entityId, entityId, entityId, entityId],
          false,
        );
        return;
      case 'shared_timer':
        await db.run(`DELETE FROM shared_timers WHERE id = ?`, [entityId], false);
        return;
      case 'shopping_item':
        await db.run(`DELETE FROM shopping_items WHERE id = ?`, [entityId], false);
        return;
      case 'shopping_category_order':
        await db.run(`DELETE FROM shopping_category_orders WHERE id = ?`, [entityId], false);
        return;
      case 'shopping_purchase':
        await db.run(`DELETE FROM shopping_purchases WHERE id = ?`, [entityId], false);
        return;
      case 'pantry_stock_movement':
        await db.run(`DELETE FROM pantry_stock_movements WHERE id = ?`, [entityId], false);
        return;
      case 'meal_type':
        await db.run(`DELETE FROM meal_types WHERE id = ?`, [entityId], false);
        return;
      case 'meal_slot':
        await db.run(`DELETE FROM meal_slots WHERE id = ?`, [entityId], false);
        return;
      case 'meal_day_skip':
        await db.run(`DELETE FROM meal_day_skips WHERE id = ?`, [entityId], false);
        return;
      default:
        return;
    }
  }

  private async ensureWeeklyPlanByStartDate(
    db: ISQLiteDBConnection,
    weekStartDate: string,
    preferredPlanId: string,
    now: string,
  ): Promise<string> {
    const existingRes = await db.query(
      `SELECT id FROM weekly_plans WHERE week_start_date = ? OR id = ? LIMIT 1`,
      [weekStartDate, preferredPlanId],
    );
    const existing = (existingRes.values ?? [])[0] as { id: string } | undefined;
    if (existing) {
      return existing.id;
    }

    const planId = preferredPlanId || makeUuid();
    await db.run(
      `INSERT INTO weekly_plans (id, week_start_date, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      [planId, weekStartDate, now, now],
      false,
    );

    const monday = new Date(`${weekStartDate}T00:00:00.000Z`);
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(monday.getTime());
      d.setUTCDate(d.getUTCDate() + i);
      const dayIso = d.toISOString().slice(0, 10);
      await db.run(
        `INSERT OR IGNORE INTO weekly_plan_days (id, plan_id, plan_date)
         VALUES (?, ?, ?)`,
        [makeUuid(), planId, dayIso],
        false,
      );
    }
    return planId;
  }

  private async executeUpsert(
    db: ISQLiteDBConnection,
    event: IncomingSyncEvent,
    p: Record<string, unknown>,
    now: string,
    peerDeviceId?: string,
    batchConflicts?: BatchConflictSummary[],
  ): Promise<'ok' | 'merged' | 'missing-parent' | 'local-kept-by-rule'> {
    switch (event.entity_type) {
      case 'media_asset': {
        const mediaId = String(p.id ?? event.entity_id);
        const relPath = String(p.relative_path ?? `recipe_media/${mediaId}.fkm`);
        const mimeType = String(p.mime_type ?? 'image/jpeg');
        const byteSize = Number(p.byte_size ?? 0);
        const sha256 = String(p.sha256 ?? '');
        const plainSha256 = p.plain_sha256 ? String(p.plain_sha256) : null;
        const encVer = Number(p.encryption_version ?? 1);
        const createdAt = String(p.created_at ?? now);

        const existingRes = await db.query(
          `SELECT id, plain_sha256 FROM media_assets WHERE id = ?`,
          [mediaId],
        );
        const existingMedia = (existingRes.values ?? [])[0] as
          | { id: string; plain_sha256?: string | null }
          | undefined;

        await db.run(
          `INSERT INTO media_assets (
            id, relative_path, mime_type, byte_size, sha256, plain_sha256, encryption_version, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            mime_type = excluded.mime_type,
            byte_size = excluded.byte_size,
            sha256 = excluded.sha256,
            plain_sha256 = COALESCE(excluded.plain_sha256, media_assets.plain_sha256),
            encryption_version = excluded.encryption_version`,
          [mediaId, relPath, mimeType, byteSize, sha256, plainSha256, encVer, createdAt],
          false,
        );

        const expectedSha = plainSha256 ?? sha256;
        if (!existingMedia && expectedSha) {
          await db.run(
            `INSERT INTO sync_media_transfers (
              media_id, peer_device_id, sha256, mime_type, total_bytes,
              received_bytes, chunk_size, chunks_received_json, temp_file_token, status, updated_at
            ) VALUES (?, ?, ?, ?, ?, 0, 65536, '[]', NULL, 'pending', ?)
            ON CONFLICT(media_id) DO NOTHING`,
            [
              mediaId,
              peerDeviceId ?? event.origin_device_id,
              expectedSha,
              mimeType,
              byteSize,
              now,
            ],
            false,
          );
        }
        return 'ok';
      }

      case 'family_member': {
        await db.run(
          `INSERT INTO family_members (id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             updated_at = excluded.updated_at`,
          [
            String(p.id ?? event.entity_id),
            String(p.name ?? 'Familienmitglied'),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'meal_type': {
        const mealTypeId = String(p.id ?? event.entity_id);
        await db.run(
          `INSERT INTO meal_types (
            id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            sort_order = excluded.sort_order,
            is_active = excluded.is_active,
            is_system = MAX(meal_types.is_system, excluded.is_system),
            archived_at = excluded.archived_at,
            updated_at = excluded.updated_at`,
          [
            mealTypeId,
            String(p.name ?? 'Mahlzeit'),
            Number(p.sort_order ?? 0),
            p.is_active === false || p.is_active === 0 ? 0 : 1,
            p.is_system === true || p.is_system === 1 ? 1 : 0,
            p.archived_at ? String(p.archived_at) : null,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'meal_slot': {
        const slotId = String(p.id ?? event.entity_id);
        const mealTypeId = String(p.meal_type_id ?? '');
        if (!mealTypeId) return 'ok';
        const parentRes = await db.query(`SELECT id FROM meal_types WHERE id = ?`, [mealTypeId]);
        if ((parentRes.values ?? []).length === 0) {
          return 'missing-parent';
        }
        const slotName = String(p.name ?? 'Gericht').trim() || 'Gericht';
        const rawPref = String(p.preferred_category_key ?? 'any');
        const preferredCategory =
          rawPref === 'soup' || rawPref === 'main' || rawPref === 'side' || rawPref === 'any'
            ? rawPref
            : 'any';
        await db.run(
          `INSERT INTO meal_slots (
            id, meal_type_id, name, slot_key, preferred_category_key,
            sort_order, is_active, is_system, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            meal_type_id = excluded.meal_type_id,
            name = excluded.name,
            slot_key = excluded.slot_key,
            preferred_category_key = excluded.preferred_category_key,
            sort_order = excluded.sort_order,
            is_active = excluded.is_active,
            is_system = MAX(meal_slots.is_system, excluded.is_system),
            archived_at = excluded.archived_at,
            updated_at = excluded.updated_at`,
          [
            slotId,
            mealTypeId,
            slotName,
            String(p.slot_key ?? normalizeMealSlotKey(slotName)),
            preferredCategory,
            Number(p.sort_order ?? 0),
            p.is_active === false || p.is_active === 0 ? 0 : 1,
            p.is_system === true || p.is_system === 1 ? 1 : 0,
            p.archived_at ? String(p.archived_at) : null,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'meal_day_skip': {
        const skipId = String(p.id ?? event.entity_id);
        const planDate = String(p.plan_date ?? '');
        const mealTypeId = String(p.meal_type_id ?? '');
        if (!planDate || !mealTypeId) return 'ok';
        const parentRes = await db.query(`SELECT id FROM meal_types WHERE id = ?`, [mealTypeId]);
        if ((parentRes.values ?? []).length === 0) {
          return 'missing-parent';
        }

        const occupantRes = await db.query(
          `SELECT id, is_skipped FROM meal_day_skips
           WHERE plan_date = ? AND meal_type_id = ? AND id <> ?
           LIMIT 1`,
          [planDate, mealTypeId, skipId],
        );
        const occupant = (occupantRes.values ?? [])[0] as
          | { id: string; is_skipped: number }
          | undefined;
        let mergedConflict = false;
        if (occupant) {
          const occMetaRes = await db.query(
            `SELECT hlc_ts, updated_by_device_id FROM sync_entity_meta
             WHERE entity_type = 'meal_day_skip' AND entity_id = ?`,
            [occupant.id],
          );
          const occMeta = (occMetaRes.values ?? [])[0] as
            | { hlc_ts: string; updated_by_device_id: string }
            | undefined;
          const occHlc = occMeta?.hlc_ts ?? '';
          const occDev = occMeta?.updated_by_device_id ?? '';
          if (occHlc && compareHlc(event.hlc_ts, event.origin_device_id, occHlc, occDev) <= 0) {
            await this.logConflict(db, {
              entityType: 'meal_day_skip',
              entityId: skipId,
              summary: `Tages-Auslassung ${planDate}: Bestehender lokaler Status war neuer`,
              localSnapshotJson: JSON.stringify(occupant),
              remoteSnapshotJson: event.payload_json,
              winner: 'local',
              localHlc: occHlc,
              remoteHlc: event.hlc_ts,
              localDeviceId: occDev,
              remoteDeviceId: event.origin_device_id,
              createdAt: now,
            }, batchConflicts);
            return 'local-kept-by-rule';
          }
          mergedConflict = true;
          await db.run(`DELETE FROM meal_day_skips WHERE id = ?`, [occupant.id], false);
        }

        await db.run(
          `INSERT INTO meal_day_skips (
            id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            plan_date = excluded.plan_date,
            meal_type_id = excluded.meal_type_id,
            is_skipped = excluded.is_skipped,
            updated_by_device_id = excluded.updated_by_device_id,
            updated_at = excluded.updated_at`,
          [
            skipId,
            planDate,
            mealTypeId,
            p.is_skipped === false || p.is_skipped === 0 ? 0 : 1,
            String(p.updated_by_device_id ?? event.origin_device_id),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return mergedConflict ? 'merged' : 'ok';
      }

      case 'recipe': {
        const recipeId = String(p.id ?? event.entity_id);
        let suitableMealTypeIdsJson = '[]';
        if (typeof p.suitable_meal_type_ids_json === 'string' && p.suitable_meal_type_ids_json.trim()) {
          try {
            const parsed = JSON.parse(p.suitable_meal_type_ids_json);
            if (Array.isArray(parsed)) {
              suitableMealTypeIdsJson = JSON.stringify(
                [...new Set(parsed.map(v => String(v).trim()).filter(Boolean))],
              );
            }
          } catch {
            suitableMealTypeIdsJson = '[]';
          }
        } else if (Array.isArray(p.suitable_meal_type_ids)) {
          suitableMealTypeIdsJson = JSON.stringify(
            [...new Set(p.suitable_meal_type_ids.map(v => String(v).trim()).filter(Boolean))],
          );
        }

        await db.run(
          `INSERT INTO recipes (
            id, name, description, category, suitable_meal_type_ids_json, main_photo_id,
            default_servings, preparation_minutes, cooking_minutes,
            is_favorite, created_at, updated_at, archived_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            category = excluded.category,
            suitable_meal_type_ids_json = excluded.suitable_meal_type_ids_json,
            main_photo_id = excluded.main_photo_id,
            default_servings = excluded.default_servings,
            preparation_minutes = excluded.preparation_minutes,
            cooking_minutes = excluded.cooking_minutes,
            is_favorite = excluded.is_favorite,
            updated_at = excluded.updated_at,
            archived_at = excluded.archived_at`,
          [
            recipeId,
            String(p.name ?? 'Unbenanntes Rezept'),
            String(p.description ?? ''),
            String(p.category ?? ''),
            suitableMealTypeIdsJson,
            p.main_photo_id ? String(p.main_photo_id) : null,
            Number(p.default_servings ?? 4),
            Number(p.preparation_minutes ?? 0),
            Number(p.cooking_minutes ?? 0),
            p.is_favorite ? 1 : 0,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
            p.archived_at ? String(p.archived_at) : null,
          ],
          false,
        );

        await db.run(`DELETE FROM recipe_ingredients WHERE recipe_id = ?`, [recipeId], false);
        const ingredients = Array.isArray(p.ingredients)
          ? (p.ingredients as Array<Record<string, unknown>>)
          : [];
        for (const [idx, ing] of ingredients.entries()) {
          const name = String(ing.name ?? '').trim();
          if (!name) continue;
          await db.run(
            `INSERT INTO recipe_ingredients (id, recipe_id, name, quantity, unit, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              String(ing.id ?? makeUuid()),
              recipeId,
              name,
              ing.quantity === null || ing.quantity === undefined ? null : Number(ing.quantity),
              String(ing.unit ?? ''),
              Number(ing.position ?? idx),
            ],
            false,
          );
        }

        await db.run(`DELETE FROM recipe_steps WHERE recipe_id = ?`, [recipeId], false);
        const steps = Array.isArray(p.steps)
          ? (p.steps as Array<Record<string, unknown> | string>)
          : [];
        for (const [idx, step] of steps.entries()) {
          const instruction = typeof step === 'string'
            ? step.trim()
            : String(step.instruction ?? '').trim();
          if (!instruction) continue;
          await db.run(
            `INSERT INTO recipe_steps (id, recipe_id, instruction, position)
             VALUES (?, ?, ?, ?)`,
            [
              typeof step === 'string' ? makeUuid() : String(step.id ?? makeUuid()),
              recipeId,
              instruction,
              typeof step === 'string' ? idx : Number(step.position ?? idx),
            ],
            false,
          );
        }
        return 'ok';
      }

      case 'member_recipe_preference': {
        const memberId = String(p.member_id ?? '');
        const recipeId = String(p.recipe_id ?? '');
        const pref = String(p.preference ?? '');
        if (!memberId || !recipeId || (pref !== 'likes' && pref !== 'dislikes')) {
          return 'ok';
        }
        const mRes = await db.query(`SELECT id FROM family_members WHERE id = ?`, [memberId]);
        const rRes = await db.query(`SELECT id FROM recipes WHERE id = ?`, [recipeId]);
        if ((mRes.values ?? []).length === 0 || (rRes.values ?? []).length === 0) {
          return 'missing-parent';
        }
        await db.run(
          `INSERT INTO member_recipe_preferences (id, member_id, recipe_id, preference)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(member_id, recipe_id) DO UPDATE SET
             preference = excluded.preference`,
          [String(p.id ?? event.entity_id), memberId, recipeId, pref],
          false,
        );
        return 'ok';
      }

      case 'storage_location': {
        const locId = String(p.id ?? event.entity_id);
        let parentId = p.parent_id ? String(p.parent_id) : null;
        let mergedCycle = false;

        if (parentId) {
          const allRes = await db.query(
            `SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at
             FROM storage_locations`,
          );
          const allLocs = (allRes.values ?? []) as StorageLocation[];
          const parentExists = allLocs.some(loc => loc.id === parentId);
          if (!parentExists) {
            return 'missing-parent';
          }
          if (wouldCreateLocationCycle(locId, parentId, allLocs)) {
            parentId = null;
            mergedCycle = true;
          }
        }

        const photoId = p.photo_id ? String(p.photo_id) : null;
        let safePhotoId = photoId;
        if (photoId) {
          const mRes = await db.query(`SELECT id FROM media_assets WHERE id = ?`, [photoId]);
          if ((mRes.values ?? []).length === 0) {
            safePhotoId = null;
          }
        }

        await db.run(
          `INSERT INTO storage_locations (id, name, parent_id, sort_order, photo_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             parent_id = excluded.parent_id,
             sort_order = excluded.sort_order,
             photo_id = excluded.photo_id,
             updated_at = excluded.updated_at`,
          [
            locId,
            String(p.name ?? 'Lagerort'),
            parentId,
            Number(p.sort_order ?? 0),
            safePhotoId,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return mergedCycle ? 'merged' : 'ok';
      }

      case 'pantry_item': {
        const pantryId = String(p.id ?? event.entity_id);
        const locationId = p.storage_location_id ? String(p.storage_location_id) : null;
        if (locationId) {
          const locRes = await db.query(
            `SELECT id FROM storage_locations WHERE id = ?`,
            [locationId],
          );
          if ((locRes.values ?? []).length === 0) {
            return 'missing-parent';
          }
        }
        let photoId = p.product_photo_id ? String(p.product_photo_id) : null;
        if (photoId) {
          const mRes = await db.query(`SELECT id FROM media_assets WHERE id = ?`, [photoId]);
          if ((mRes.values ?? []).length === 0) {
            photoId = null;
          }
        }

        const existingRes = await db.query(
          `SELECT quantity, unit, applied_movement_ids_json, last_purchased_at
           FROM pantry_items WHERE id = ?`,
          [pantryId],
        );
        const existingLocal = (existingRes.values ?? [])[0] as
          | {
              quantity: number | null;
              unit: string;
              applied_movement_ids_json: string;
              last_purchased_at: string | null;
            }
          | undefined;

        let finalQty =
          p.quantity === null || p.quantity === undefined ? null : Number(p.quantity);
        let finalUnit = String(p.unit ?? '');
        const remoteApplied = parseAppliedMovementIds(p.applied_movement_ids_json);
        const localApplied = existingLocal
          ? parseAppliedMovementIds(existingLocal.applied_movement_ids_json)
          : [];
        const remoteSet = new Set(remoteApplied);
        const unmergedLocalMovementIds = localApplied.filter(id => !remoteSet.has(id));
        let mergedLocalMovements = false;

        if (existingLocal && unmergedLocalMovementIds.length > 0 && finalQty !== null) {
          const placeholders = unmergedLocalMovementIds.map(() => '?').join(', ');
          const moveRes = await db.query(
            `SELECT id, movement_type, applied_delta, unit
             FROM pantry_stock_movements
             WHERE id IN (${placeholders})
             ORDER BY occurred_at ASC`,
            unmergedLocalMovementIds,
          );
          for (const mv of (moveRes.values ?? []) as Array<{
            id: string;
            movement_type: string;
            applied_delta: number;
            unit: string;
          }>) {
            const delta = Number(mv.applied_delta ?? 0);
            if (!Number.isFinite(delta) || delta === 0 || mv.movement_type === 'correction') {
              continue;
            }
            if (!areUnitsCompatible(finalUnit, mv.unit)) continue;
            if (delta > 0) {
              const combined = combineQuantities(finalQty, finalUnit, delta, mv.unit);
              if (combined.compatible && combined.quantity !== null) {
                finalQty = combined.quantity;
                finalUnit = combined.unit;
                mergedLocalMovements = true;
              }
            } else {
              const sub = subtractQuantities(finalQty, finalUnit, Math.abs(delta), mv.unit);
              if (sub.compatible && sub.remainingQuantity !== null) {
                finalQty = sub.remainingQuantity;
                finalUnit = sub.remainingUnit || finalUnit;
                mergedLocalMovements = true;
              }
            }
          }
        }

        const unionApplied = Array.from(new Set([...localApplied, ...remoteApplied]));
        const incomingLastPurchased = p.last_purchased_at ? String(p.last_purchased_at) : null;
        const mergedLastPurchased =
          existingLocal?.last_purchased_at && incomingLastPurchased
            ? existingLocal.last_purchased_at > incomingLastPurchased
              ? existingLocal.last_purchased_at
              : incomingLastPurchased
            : incomingLastPurchased ?? existingLocal?.last_purchased_at ?? null;

        await db.run(
          `INSERT INTO pantry_items (
            id, name, normalized_name, quantity, unit,
            storage_location_id, product_photo_id, best_before_date,
            brand, barcode, purchase_price, last_purchased_at,
            applied_movement_ids_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            normalized_name = excluded.normalized_name,
            quantity = excluded.quantity,
            unit = excluded.unit,
            storage_location_id = excluded.storage_location_id,
            product_photo_id = excluded.product_photo_id,
            best_before_date = excluded.best_before_date,
            brand = excluded.brand,
            barcode = excluded.barcode,
            purchase_price = excluded.purchase_price,
            last_purchased_at = excluded.last_purchased_at,
            applied_movement_ids_json = excluded.applied_movement_ids_json,
            updated_at = excluded.updated_at`,
          [
            pantryId,
            String(p.name ?? 'Vorrat'),
            String(p.normalized_name ?? String(p.name ?? 'vorrat').toLowerCase()),
            finalQty,
            finalUnit,
            locationId,
            photoId,
            p.best_before_date ? String(p.best_before_date) : null,
            String(p.brand ?? ''),
            String(p.barcode ?? ''),
            p.purchase_price === null || p.purchase_price === undefined
              ? null
              : Number(p.purchase_price),
            mergedLastPurchased,
            JSON.stringify(unionApplied),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return mergedLocalMovements ? 'merged' : 'ok';
      }

      case 'weekly_plan': {
        const weekStartDate = String(p.week_start_date ?? '');
        if (!weekStartDate) return 'ok';
        const canonicalPlanId = await this.ensureWeeklyPlanByStartDate(
          db,
          weekStartDate,
          String(p.id ?? event.entity_id),
          now,
        );

        await db.run(
          `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
          [String(p.updated_at ?? now), canonicalPlanId],
          false,
        );

        const days = Array.isArray(p.days)
          ? (p.days as Array<Record<string, unknown>>)
          : [];
        for (const day of days) {
          const planDate = String(day.plan_date ?? '');
          if (!planDate) continue;
          const dayRes = await db.query(
            `SELECT id FROM weekly_plan_days WHERE plan_id = ? AND plan_date = ?`,
            [canonicalPlanId, planDate],
          );
          let dayId = ((dayRes.values ?? [])[0] as { id: string } | undefined)?.id;
          if (!dayId) {
            dayId = makeUuid();
            await db.run(
              `INSERT INTO weekly_plan_days (id, plan_id, plan_date) VALUES (?, ?, ?)`,
              [dayId, canonicalPlanId, planDate],
              false,
            );
          }

          const attendees = Array.isArray(day.attendees)
            ? (day.attendees as unknown[]).map(String)
            : [];
          await db.run(`DELETE FROM weekly_plan_attendees WHERE plan_day_id = ?`, [dayId], false);
          for (const memberId of attendees) {
            const mRes = await db.query(`SELECT id FROM family_members WHERE id = ?`, [memberId]);
            if ((mRes.values ?? []).length > 0) {
              await db.run(
                `INSERT OR IGNORE INTO weekly_plan_attendees (id, plan_day_id, member_id)
                 VALUES (?, ?, ?)`,
                [makeUuid(), dayId, memberId],
                false,
              );
            }
          }

          if (
            day.shuffleConfirmedProposalKey &&
            ['A', 'B', 'C'].includes(String(day.shuffleConfirmedProposalKey))
          ) {
            await db.run(
              `INSERT INTO weekly_shuffle_confirmations (plan_day_id, proposal_key, confirmed_at)
               VALUES (?, ?, ?)
               ON CONFLICT(plan_day_id) DO UPDATE SET
                 proposal_key = excluded.proposal_key,
                 confirmed_at = excluded.confirmed_at`,
              [
                dayId,
                String(day.shuffleConfirmedProposalKey),
                String(day.shuffleConfirmedAt ?? now),
              ],
              false,
            );
          }
        }
        return 'ok';
      }

      case 'planned_item': {
        const itemId = String(p.id ?? event.entity_id);
        const planDate = String(p.plan_date ?? '');
        const recipeId = String(p.recipe_id ?? '');
        const slot = String(p.slot ?? 'main');
        const mealTypeId = p.meal_type_id ? String(p.meal_type_id) : MEAL_TYPE_IDS.dinner;
        const mealSlotId = p.meal_slot_id
          ? String(p.meal_slot_id)
          : resolveLegacyDinnerSlotId(slot);
        const status = p.status === 'cooked' ? 'cooked' : 'planned';
        if (!planDate || !recipeId) return 'ok';

        const rRes = await db.query(`SELECT id FROM recipes WHERE id = ?`, [recipeId]);
        if ((rRes.values ?? []).length === 0) {
          return 'missing-parent';
        }

        const weekStartDate = p.week_start_date
          ? String(p.week_start_date)
          : computeMondayIso(planDate);
        const canonicalPlanId = await this.ensureWeeklyPlanByStartDate(
          db,
          weekStartDate,
          String(p.plan_id ?? ''),
          now,
        );

        let wasSlotConflict = false;
        if (status === 'planned') {
          const occupantRes = await db.query(
            `SELECT id, recipe_id FROM planned_items
             WHERE plan_date = ? AND meal_slot_id = ? AND status = 'planned' AND id <> ?
             LIMIT 1`,
            [planDate, mealSlotId, itemId],
          );
          const occupant = (occupantRes.values ?? [])[0] as
            | { id: string; recipe_id: string }
            | undefined;

          if (occupant) {
            const occMetaRes = await db.query(
              `SELECT hlc_ts, updated_by_device_id FROM sync_entity_meta
               WHERE entity_type = 'planned_item' AND entity_id = ?`,
              [occupant.id],
            );
            const occMeta = (occMetaRes.values ?? [])[0] as
              | { hlc_ts: string; updated_by_device_id: string }
              | undefined;
            const occHlc = occMeta?.hlc_ts ?? '';
            const occDev = occMeta?.updated_by_device_id ?? '';

            if (occHlc && compareHlc(event.hlc_ts, event.origin_device_id, occHlc, occDev) <= 0) {
              await this.logConflict(db, {
                entityType: 'planned_item',
                entityId: itemId,
                summary: `Wochenplan-Slot ${planDate} (${slot}): Bestehender lokaler Eintrag war neuer`,
                localSnapshotJson: JSON.stringify(occupant),
                remoteSnapshotJson: event.payload_json,
                winner: 'local',
                localHlc: occHlc,
                remoteHlc: event.hlc_ts,
                localDeviceId: occDev,
                remoteDeviceId: event.origin_device_id,
                createdAt: now,
              }, batchConflicts);
              return 'local-kept-by-rule';
            }

            wasSlotConflict = true;
            await this.logConflict(db, {
              entityType: 'planned_item',
              entityId: itemId,
              summary: `Wochenplan-Slot ${planDate} (${slot}): Gleichzeitige Planung auf mehreren Geräten`,
              localSnapshotJson: JSON.stringify(occupant),
              remoteSnapshotJson: event.payload_json,
              winner: 'remote',
              localHlc: occHlc,
              remoteHlc: event.hlc_ts,
              localDeviceId: occDev,
              remoteDeviceId: event.origin_device_id,
              createdAt: now,
            }, batchConflicts);
            await db.run(`DELETE FROM planned_items WHERE id = ?`, [occupant.id], false);
          }
        }

        await db.run(
          `INSERT INTO planned_items (
            id, plan_id, plan_date, meal_type_id, meal_slot_id, slot,
            recipe_id, servings, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            plan_id = excluded.plan_id,
            plan_date = excluded.plan_date,
            meal_type_id = excluded.meal_type_id,
            meal_slot_id = excluded.meal_slot_id,
            slot = excluded.slot,
            recipe_id = excluded.recipe_id,
            servings = excluded.servings,
            status = excluded.status,
            updated_at = excluded.updated_at`,
          [
            itemId,
            canonicalPlanId,
            planDate,
            mealTypeId,
            mealSlotId,
            slot,
            recipeId,
            Number(p.servings ?? 4),
            status,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );

        await db.run(
          `DELETE FROM planned_item_attendees WHERE planned_item_id = ?`,
          [itemId],
          false,
        );
        const attendees = Array.isArray(p.attendees)
          ? (p.attendees as Array<Record<string, unknown>>)
          : [];
        for (const att of attendees) {
          const memberId = String(att.member_id ?? '');
          if (!memberId) continue;
          const mRes = await db.query(`SELECT id FROM family_members WHERE id = ?`, [memberId]);
          if ((mRes.values ?? []).length > 0) {
            await db.run(
              `INSERT OR IGNORE INTO planned_item_attendees (id, planned_item_id, member_id)
               VALUES (?, ?, ?)`,
              [String(att.id ?? makeUuid()), itemId, memberId],
              false,
            );
          }
        }
        return wasSlotConflict ? 'merged' : 'ok';
      }

      case 'week_template': {
        const tplId = String(p.id ?? event.entity_id);
        await db.run(
          `INSERT INTO week_templates (id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             updated_at = excluded.updated_at`,
          [
            tplId,
            String(p.name ?? 'Wochenvorlage'),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );

        await db.run(`DELETE FROM week_template_items WHERE template_id = ?`, [tplId], false);
        const items = Array.isArray(p.items)
          ? (p.items as Array<Record<string, unknown>>)
          : [];
        for (const item of items) {
          const recipeId = String(item.recipe_id ?? '');
          if (!recipeId) continue;
          const rRes = await db.query(`SELECT id FROM recipes WHERE id = ?`, [recipeId]);
          if ((rRes.values ?? []).length === 0) continue;
          const itemSlot = String(item.slot ?? 'main');
          const mealTypeId = item.meal_type_id ? String(item.meal_type_id) : MEAL_TYPE_IDS.dinner;
          const mealSlotId = item.meal_slot_id
            ? String(item.meal_slot_id)
            : resolveLegacyDinnerSlotId(itemSlot);
          await db.run(
            `INSERT INTO week_template_items (
              id, template_id, day_offset, meal_type_id, meal_slot_id, slot, recipe_id, servings
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              String(item.id ?? makeUuid()),
              tplId,
              Number(item.day_offset ?? 0),
              mealTypeId,
              mealSlotId,
              itemSlot,
              recipeId,
              Number(item.servings ?? 4),
            ],
            false,
          );
        }
        return 'ok';
      }

      case 'cooking_event': {
        const eventId = String(p.id ?? event.entity_id);
        const recipeId = String(p.recipe_id ?? '');
        if (!recipeId) return 'ok';
        const rRes = await db.query(`SELECT id FROM recipes WHERE id = ?`, [recipeId]);
        if ((rRes.values ?? []).length === 0) {
          return 'missing-parent';
        }

        let plannedItemId = p.planned_item_id ? String(p.planned_item_id) : null;
        const incomingType =
          p.completion_type === 'auto_archived' ? 'auto_archived' : 'cooked';

        if (incomingType === 'auto_archived') {
          const sameRes = await db.query(
            `SELECT id, completion_type FROM cooking_events WHERE id = ?`,
            [eventId],
          );
          const sameRow = (sameRes.values ?? [])[0] as
            | { id: string; completion_type: 'cooked' | 'auto_archived' }
            | undefined;
          if (sameRow?.completion_type === 'cooked') {
            await this.logConflict(db, {
              entityType: 'cooking_event',
              entityId: eventId,
              summary: 'Echtes Kochereignis darf nicht durch automatische Archivierung ersetzt werden',
              localSnapshotJson: JSON.stringify(sameRow),
              remoteSnapshotJson: event.payload_json,
              winner: 'local',
              localHlc: '',
              remoteHlc: event.hlc_ts,
              localDeviceId: '',
              remoteDeviceId: event.origin_device_id,
              createdAt: now,
            }, batchConflicts);
            return 'local-kept-by-rule';
          }
        }

        if (plannedItemId) {
          const piRes = await db.query(
            `SELECT id FROM planned_items WHERE id = ?`,
            [plannedItemId],
          );
          if ((piRes.values ?? []).length === 0) {
            plannedItemId = null;
          } else {
            const linkedRes = await db.query(
              `SELECT id, completion_type FROM cooking_events
               WHERE planned_item_id = ? AND id <> ?`,
              [plannedItemId, eventId],
            );
            const linked = (linkedRes.values ?? [])[0] as
              | { id: string; completion_type: 'cooked' | 'auto_archived' }
              | undefined;
            if (linked) {
              if (linked.completion_type === 'cooked' && incomingType === 'auto_archived') {
                await this.logConflict(db, {
                  entityType: 'cooking_event',
                  entityId: eventId,
                  summary: 'Echtes Kochereignis darf nicht durch automatische Archivierung ersetzt werden',
                  localSnapshotJson: JSON.stringify(linked),
                  remoteSnapshotJson: event.payload_json,
                  winner: 'local',
                  localHlc: '',
                  remoteHlc: event.hlc_ts,
                  localDeviceId: '',
                  remoteDeviceId: event.origin_device_id,
                  createdAt: now,
                }, batchConflicts);
                return 'local-kept-by-rule';
              }
              await db.run(`DELETE FROM cooking_events WHERE id = ?`, [linked.id], false);
            }
          }
        }

        let cookedById = p.cooked_by_member_id ? String(p.cooked_by_member_id) : null;
        if (cookedById) {
          const mRes = await db.query(`SELECT id FROM family_members WHERE id = ?`, [cookedById]);
          if ((mRes.values ?? []).length === 0) cookedById = null;
        }

        let photoId = p.photo_id ? String(p.photo_id) : null;
        if (photoId) {
          const aRes = await db.query(`SELECT id FROM media_assets WHERE id = ?`, [photoId]);
          if ((aRes.values ?? []).length === 0) photoId = null;
        }

        await db.run(
          `INSERT INTO cooking_events (
            id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
            meal_type_name, meal_slot_name, cooked_at, servings,
            cooked_by_member_id, photo_id, completion_type, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            planned_item_id = excluded.planned_item_id,
            meal_type_id = COALESCE(excluded.meal_type_id, cooking_events.meal_type_id),
            meal_slot_id = COALESCE(excluded.meal_slot_id, cooking_events.meal_slot_id),
            meal_type_name = CASE
              WHEN excluded.meal_type_name <> '' THEN excluded.meal_type_name
              ELSE cooking_events.meal_type_name
            END,
            meal_slot_name = CASE
              WHEN excluded.meal_slot_name <> '' THEN excluded.meal_slot_name
              ELSE cooking_events.meal_slot_name
            END,
            cooked_at = excluded.cooked_at,
            servings = excluded.servings,
            cooked_by_member_id = excluded.cooked_by_member_id,
            photo_id = excluded.photo_id,
            completion_type = CASE
              WHEN cooking_events.completion_type = 'cooked' THEN 'cooked'
              ELSE excluded.completion_type
            END,
            updated_at = excluded.updated_at`,
          [
            eventId,
            recipeId,
            plannedItemId,
            p.meal_type_id ? String(p.meal_type_id) : null,
            p.meal_slot_id ? String(p.meal_slot_id) : null,
            String(p.meal_type_name ?? ''),
            String(p.meal_slot_name ?? ''),
            String(p.cooked_at ?? now),
            p.servings === null || p.servings === undefined ? null : Number(p.servings),
            cookedById,
            photoId,
            incomingType,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'shared_timer': {
        const completionSource =
          p.completion_source === 'auto' || p.completion_source === 'manual'
            ? String(p.completion_source)
            : null;
        await db.run(
          `INSERT INTO shared_timers (
            id, title, recipe_id, planned_item_id, duration_ms, remaining_ms,
            state, started_at, target_finished_at, paused_at, completed_at, completion_source,
            anchor_hlc, created_by_device_id, updated_by_device_id, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            recipe_id = excluded.recipe_id,
            planned_item_id = excluded.planned_item_id,
            duration_ms = excluded.duration_ms,
            remaining_ms = excluded.remaining_ms,
            state = excluded.state,
            started_at = excluded.started_at,
            target_finished_at = excluded.target_finished_at,
            paused_at = excluded.paused_at,
            completed_at = excluded.completed_at,
            completion_source = excluded.completion_source,
            anchor_hlc = excluded.anchor_hlc,
            created_by_device_id = CASE
              WHEN shared_timers.created_by_device_id <> '' THEN shared_timers.created_by_device_id
              ELSE excluded.created_by_device_id
            END,
            updated_by_device_id = excluded.updated_by_device_id,
            version = excluded.version,
            updated_at = excluded.updated_at`,
          [
            String(p.id ?? event.entity_id),
            String(p.title ?? 'Timer'),
            p.recipe_id ? String(p.recipe_id) : null,
            p.planned_item_id ? String(p.planned_item_id) : null,
            Math.max(1, Number(p.duration_ms ?? 60_000)),
            Math.max(0, Number(p.remaining_ms ?? 0)),
            String(p.state ?? 'paused'),
            String(p.started_at ?? p.created_at ?? now),
            p.target_finished_at ? String(p.target_finished_at) : null,
            p.paused_at ? String(p.paused_at) : null,
            p.completed_at ? String(p.completed_at) : null,
            completionSource,
            String(p.anchor_hlc ?? event.hlc_ts),
            String(p.created_by_device_id ?? event.origin_device_id),
            String(p.updated_by_device_id ?? event.origin_device_id),
            Number(p.version ?? event.version ?? 1),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'shopping_item': {
        const itemId = String(p.id ?? event.entity_id);
        const itemName = String(p.name ?? '').trim();
        if (!itemName) return 'ok';
        const rawStatus = String(p.status ?? 'open');
        const status =
          rawStatus === 'bought' || rawStatus === 'done' || rawStatus === 'archived'
            ? rawStatus
            : 'open';
        const qty =
          p.quantity === null || p.quantity === undefined || !Number.isFinite(Number(p.quantity))
            ? null
            : Math.max(0, Math.round(Number(p.quantity) * 1000) / 1000);
        const boughtQty =
          p.bought_quantity === null ||
          p.bought_quantity === undefined ||
          !Number.isFinite(Number(p.bought_quantity))
            ? null
            : Math.max(0, Math.round(Number(p.bought_quantity) * 1000) / 1000);
        const normalizedName =
          String(p.normalized_name ?? '').trim() ||
          itemName
            .toLowerCase()
            .replace(/ä/g, 'ae')
            .replace(/ö/g, 'oe')
            .replace(/ü/g, 'ue')
            .replace(/ß/g, 'ss')
            .replace(/\s+/g, ' ');

        let productPhotoId = p.product_photo_id ? String(p.product_photo_id) : null;
        if (productPhotoId) {
          const mRes = await db.query(`SELECT id FROM media_assets WHERE id = ?`, [productPhotoId]);
          if ((mRes.values ?? []).length === 0) productPhotoId = null;
        }

        await db.run(
          `INSERT INTO shopping_items (
            id, name, normalized_name, quantity, unit, category, note,
            preferred_store, recipe_id, recipe_name, status, checked_at,
            archived_at, bought_quantity, bought_at, bought_by_device_id,
            purchase_id, pantry_item_id, brand, barcode, purchase_price,
            best_before_date, storage_location_id, product_photo_id,
            created_by_device_id, updated_by_device_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            normalized_name = excluded.normalized_name,
            quantity = excluded.quantity,
            unit = excluded.unit,
            category = excluded.category,
            note = excluded.note,
            preferred_store = excluded.preferred_store,
            recipe_id = excluded.recipe_id,
            recipe_name = excluded.recipe_name,
            status = excluded.status,
            checked_at = excluded.checked_at,
            archived_at = excluded.archived_at,
            bought_quantity = excluded.bought_quantity,
            bought_at = excluded.bought_at,
            bought_by_device_id = excluded.bought_by_device_id,
            purchase_id = excluded.purchase_id,
            pantry_item_id = excluded.pantry_item_id,
            brand = excluded.brand,
            barcode = excluded.barcode,
            purchase_price = excluded.purchase_price,
            best_before_date = excluded.best_before_date,
            storage_location_id = excluded.storage_location_id,
            product_photo_id = excluded.product_photo_id,
            created_by_device_id = CASE
              WHEN shopping_items.created_by_device_id <> '' THEN shopping_items.created_by_device_id
              ELSE excluded.created_by_device_id
            END,
            updated_by_device_id = excluded.updated_by_device_id,
            updated_at = excluded.updated_at`,
          [
            itemId,
            itemName,
            normalizedName,
            qty,
            String(p.unit ?? '').trim(),
            String(p.category ?? 'Sonstiges').trim() || 'Sonstiges',
            String(p.note ?? '').trim(),
            String(p.preferred_store ?? '').trim(),
            p.recipe_id ? String(p.recipe_id) : null,
            String(p.recipe_name ?? '').trim(),
            status,
            status === 'open' ? null : (p.checked_at ? String(p.checked_at) : now),
            status === 'archived' ? (p.archived_at ? String(p.archived_at) : now) : null,
            boughtQty,
            p.bought_at ? String(p.bought_at) : null,
            String(p.bought_by_device_id ?? ''),
            p.purchase_id ? String(p.purchase_id) : null,
            p.pantry_item_id ? String(p.pantry_item_id) : null,
            String(p.brand ?? ''),
            String(p.barcode ?? ''),
            p.purchase_price === null || p.purchase_price === undefined
              ? null
              : Number(p.purchase_price),
            p.best_before_date ? String(p.best_before_date) : null,
            p.storage_location_id ? String(p.storage_location_id) : null,
            productPhotoId,
            String(p.created_by_device_id ?? event.origin_device_id),
            String(p.updated_by_device_id ?? event.origin_device_id),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'shopping_category_order': {
        const orderId = String(p.id ?? event.entity_id) === 'default' ? 'default' : 'default';
        const orderJson =
          typeof p.order_json === 'string' && p.order_json.trim()
            ? p.order_json
            : JSON.stringify(Array.isArray(p.order) ? p.order : []);
        await db.run(
          `INSERT INTO shopping_category_orders (
            id, order_json, updated_by_device_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            order_json = excluded.order_json,
            updated_by_device_id = excluded.updated_by_device_id,
            updated_at = excluded.updated_at`,
          [
            orderId,
            orderJson,
            String(p.updated_by_device_id ?? event.origin_device_id),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'shopping_purchase': {
        const purchaseId = String(p.id ?? event.entity_id);
        const itemName = String(p.item_name ?? '').trim();
        if (!itemName) return 'ok';
        const boughtQty = Math.max(0.001, Number(p.bought_quantity ?? 1));
        const status = p.status === 'reverted' ? 'reverted' : 'active';
        let productPhotoId = p.product_photo_id ? String(p.product_photo_id) : null;
        if (productPhotoId) {
          const mRes = await db.query(`SELECT id FROM media_assets WHERE id = ?`, [productPhotoId]);
          if ((mRes.values ?? []).length === 0) productPhotoId = null;
        }

        await db.run(
          `INSERT INTO shopping_purchases (
            id, shopping_item_id, pantry_item_id, item_name, bought_quantity,
            unit, purchased_at, device_id, stock_movement_id, status,
            reverted_at, reverted_by_device_id, correction_note, best_before_date,
            purchase_price, brand, barcode, storage_location_id, product_photo_id,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            reverted_at = excluded.reverted_at,
            reverted_by_device_id = excluded.reverted_by_device_id,
            correction_note = excluded.correction_note,
            updated_at = excluded.updated_at`,
          [
            purchaseId,
            p.shopping_item_id ? String(p.shopping_item_id) : null,
            p.pantry_item_id ? String(p.pantry_item_id) : null,
            itemName,
            boughtQty,
            String(p.unit ?? ''),
            String(p.purchased_at ?? now),
            String(p.device_id ?? event.origin_device_id),
            String(p.stock_movement_id ?? ''),
            status,
            p.reverted_at ? String(p.reverted_at) : null,
            String(p.reverted_by_device_id ?? ''),
            String(p.correction_note ?? ''),
            p.best_before_date ? String(p.best_before_date) : null,
            p.purchase_price === null || p.purchase_price === undefined
              ? null
              : Number(p.purchase_price),
            String(p.brand ?? ''),
            String(p.barcode ?? ''),
            p.storage_location_id ? String(p.storage_location_id) : null,
            productPhotoId,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );
        return 'ok';
      }

      case 'pantry_stock_movement': {
        const movementId = String(p.id ?? event.entity_id);
        const pantryItemId = String(p.pantry_item_id ?? '').trim();
        if (!pantryItemId) return 'ok';
        const purchaseId = p.purchase_id ? String(p.purchase_id) : null;
        const rawType = String(p.movement_type ?? 'purchase');
        const movementType =
          rawType === 'purchase_undo' ||
          rawType === 'manual_adjustment' ||
          rawType === 'correction'
            ? rawType
            : 'purchase';
        const deltaQty = Number(p.delta_quantity ?? 0);
        const appliedDelta = Number(p.applied_delta ?? deltaQty);
        const moveUnit = String(p.unit ?? '');
        const occurredAt = String(p.occurred_at ?? now);

        const dupMoveRes = purchaseId
          ? await db.query(
              `SELECT id FROM pantry_stock_movements
               WHERE id = ? OR (purchase_id = ? AND movement_type = ?)
               LIMIT 1`,
              [movementId, purchaseId, movementType],
            )
          : await db.query(
              `SELECT id FROM pantry_stock_movements WHERE id = ? LIMIT 1`,
              [movementId],
            );
        if ((dupMoveRes.values ?? []).length > 0) {
          return 'ok';
        }

        const pantryRes = await db.query(
          `SELECT id, quantity, unit, applied_movement_ids_json, last_purchased_at
           FROM pantry_items WHERE id = ?`,
          [pantryItemId],
        );
        const pantryRow = (pantryRes.values ?? [])[0] as
          | {
              id: string;
              quantity: number | null;
              unit: string;
              applied_movement_ids_json: string;
              last_purchased_at: string | null;
            }
          | undefined;

        if (!pantryRow) {
          const tombRes = await db.query(
            `SELECT entity_id FROM sync_tombstones WHERE entity_type = 'pantry_item' AND entity_id = ?`,
            [pantryItemId],
          );
          if ((tombRes.values ?? []).length === 0) {
            return 'missing-parent';
          }
        }

        await db.run(
          `INSERT OR IGNORE INTO pantry_stock_movements (
            id, pantry_item_id, purchase_id, movement_type,
            delta_quantity, applied_delta, unit, occurred_at,
            device_id, note, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            movementId,
            pantryItemId,
            purchaseId,
            movementType,
            deltaQty,
            appliedDelta,
            moveUnit,
            occurredAt,
            String(p.device_id ?? event.origin_device_id),
            String(p.note ?? ''),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );

        if (!pantryRow) {
          return 'ok';
        }

        const appliedIds = parseAppliedMovementIds(pantryRow.applied_movement_ids_json);
        if (appliedIds.includes(movementId)) {
          return 'ok';
        }

        let nextQty =
          pantryRow.quantity === null || pantryRow.quantity === undefined
            ? null
            : Number(pantryRow.quantity);
        let nextUnit = String(pantryRow.unit ?? '');
        let stockChanged = false;

        if (
          movementType !== 'correction' &&
          Number.isFinite(appliedDelta) &&
          appliedDelta !== 0 &&
          areUnitsCompatible(nextUnit, moveUnit)
        ) {
          if (appliedDelta > 0) {
            const combined = combineQuantities(nextQty, nextUnit, appliedDelta, moveUnit);
            if (combined.compatible) {
              nextQty = combined.quantity;
              nextUnit = combined.unit;
              stockChanged = true;
            }
          } else {
            const sub = subtractQuantities(
              nextQty,
              nextUnit,
              Math.abs(appliedDelta),
              moveUnit,
            );
            if (sub.compatible) {
              nextQty = sub.remainingQuantity;
              nextUnit = sub.remainingUnit || nextUnit;
              stockChanged = true;
            }
          }
        }

        const nextAppliedIds = Array.from(new Set([...appliedIds, movementId]));
        const nextLastPurchased =
          movementType === 'purchase' &&
          (!pantryRow.last_purchased_at || occurredAt > pantryRow.last_purchased_at)
            ? occurredAt
            : pantryRow.last_purchased_at;

        await db.run(
          `UPDATE pantry_items
           SET quantity = ?,
               unit = ?,
               last_purchased_at = ?,
               applied_movement_ids_json = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            nextQty,
            nextUnit,
            nextLastPurchased,
            JSON.stringify(nextAppliedIds),
            now,
            pantryItemId,
          ],
          false,
        );

        return stockChanged ? 'merged' : 'ok';
      }

      case 'sync_device': {
        const deviceId = String(p.device_id ?? event.entity_id);
        const groupId = String(p.group_id ?? '');
        if (!groupId) return 'ok';
        const role = p.role === 'primary' ? 'primary' : 'member';
        const status = p.status === 'revoked' ? 'revoked' : 'active';
        const permJson =
          typeof p.permissions_json === 'string'
            ? p.permissions_json
            : JSON.stringify(
                p.permissions ?? {
                  read: true,
                  write: true,
                  invite: true,
                  revoke: true,
                  timer: true,
                },
              );

        await db.run(
          `INSERT INTO sync_devices (
            device_id, group_id, device_name, role, permissions_json,
            spki_sha256, public_key_b64, cert_pem, status,
            added_at_hlc, added_by_device_id, revoked_at_hlc, revoked_by_device_id,
            signature_b64, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(device_id) DO UPDATE SET
            device_name = excluded.device_name,
            role = excluded.role,
            permissions_json = excluded.permissions_json,
            spki_sha256 = CASE WHEN excluded.spki_sha256 <> '' THEN excluded.spki_sha256 ELSE sync_devices.spki_sha256 END,
            public_key_b64 = CASE WHEN excluded.public_key_b64 <> '' THEN excluded.public_key_b64 ELSE sync_devices.public_key_b64 END,
            cert_pem = CASE WHEN excluded.cert_pem <> '' THEN excluded.cert_pem ELSE sync_devices.cert_pem END,
            status = CASE WHEN sync_devices.status = 'revoked' THEN 'revoked' ELSE excluded.status END,
            revoked_at_hlc = COALESCE(excluded.revoked_at_hlc, sync_devices.revoked_at_hlc),
            revoked_by_device_id = COALESCE(excluded.revoked_by_device_id, sync_devices.revoked_by_device_id),
            version = excluded.version,
            updated_at = excluded.updated_at`,
          [
            deviceId,
            groupId,
            String(p.device_name ?? 'Familiengerät'),
            role,
            permJson,
            String(p.spki_sha256 ?? ''),
            String(p.public_key_b64 ?? ''),
            String(p.cert_pem ?? ''),
            status,
            String(p.added_at_hlc ?? event.hlc_ts),
            String(p.added_by_device_id ?? event.origin_device_id),
            p.revoked_at_hlc ? String(p.revoked_at_hlc) : null,
            p.revoked_by_device_id ? String(p.revoked_by_device_id) : null,
            String(p.signature_b64 ?? ''),
            Number(p.version ?? event.version ?? 1),
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );

        await db.run(
          `INSERT INTO sync_group_memberships (
            id, group_id, device_id, role, permissions_json, status, epoch, updated_at_hlc, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(group_id, device_id) DO UPDATE SET
            role = excluded.role,
            permissions_json = excluded.permissions_json,
            status = CASE WHEN sync_group_memberships.status = 'revoked' THEN 'revoked' ELSE excluded.status END,
            epoch = MAX(sync_group_memberships.epoch, excluded.epoch),
            updated_at_hlc = excluded.updated_at_hlc,
            updated_at = excluded.updated_at`,
          [
            makeUuid(),
            groupId,
            deviceId,
            role,
            permJson,
            status,
            Number(p.epoch ?? 1),
            event.hlc_ts,
            String(p.created_at ?? now),
            String(p.updated_at ?? now),
          ],
          false,
        );

        return 'ok';
      }

      default:
        return 'ok';
    }
  }
}
