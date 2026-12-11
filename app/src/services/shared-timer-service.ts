import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import { parseHlc, SyncTrackingService } from './sync-tracking-service';
import type { SharedTimerRecord } from './sync-types';
import { makeUuid } from './uuid';

export interface NativeTimerScheduleItem {
  timerId: string;
  title: string;
  remainingMs: number;
  targetFinishedAtMs: number;
}

export interface SharedTimerNativePlugin {
  startOrUpdateLocalTimer(options: NativeTimerScheduleItem): Promise<void>;
  cancelLocalTimer(options: { timerId: string }): Promise<void>;
  syncAllLocalTimers(options: { timers: NativeTimerScheduleItem[] }): Promise<void>;
  checkExactAlarmPermission(): Promise<{ granted: boolean }>;
  requestExactAlarmPermission(): Promise<{ granted: boolean }>;
}

const NativeSharedTimer = registerPlugin<SharedTimerNativePlugin>('SharedTimer');

const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

export function formatTimerDuration(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export class SharedTimerService {
  private static instance: SharedTimerService;
  private readonly database = DatabaseService.getInstance();
  private readonly tracking = SyncTrackingService.getInstance();

  private constructor() {}

  public static getInstance(): SharedTimerService {
    if (!SharedTimerService.instance) {
      SharedTimerService.instance = new SharedTimerService();
    }
    return SharedTimerService.instance;
  }

  private mapRow(row: Record<string, unknown>): SharedTimerRecord {
    const completionSourceRaw = row.completion_source ? String(row.completion_source) : null;
    const completionSource: SharedTimerRecord['completion_source'] =
      completionSourceRaw === 'auto' || completionSourceRaw === 'manual'
        ? completionSourceRaw
        : null;

    return {
      id: String(row.id),
      title: String(row.title),
      recipe_id: row.recipe_id ? String(row.recipe_id) : null,
      planned_item_id: row.planned_item_id ? String(row.planned_item_id) : null,
      duration_ms: Number(row.duration_ms),
      remaining_ms: Number(row.remaining_ms),
      state: String(row.state) as SharedTimerRecord['state'],
      started_at: row.started_at ? String(row.started_at) : String(row.created_at),
      target_finished_at: row.target_finished_at ? String(row.target_finished_at) : null,
      paused_at: row.paused_at ? String(row.paused_at) : null,
      completed_at: row.completed_at ? String(row.completed_at) : null,
      completion_source: completionSource,
      anchor_hlc: String(row.anchor_hlc),
      created_by_device_id: row.created_by_device_id
        ? String(row.created_by_device_id)
        : String(row.updated_by_device_id),
      updated_by_device_id: String(row.updated_by_device_id),
      version: Number(row.version),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  /**
   * Liefert den absoluten UTC-Fertigstellungszeitpunkt (Epoch-Millisekunden) eines laufenden Timers.
   * Falls ältere Zeilen noch keinen expliziten Wert besitzen, wird er aus anchor_hlc + remaining_ms abgeleitet.
   */
  public computeTargetFinishedAtMs(timer: SharedTimerRecord, nowMs = Date.now()): number | null {
    if (timer.state !== 'running') {
      return null;
    }
    if (timer.target_finished_at) {
      const explicitMs = Date.parse(timer.target_finished_at);
      if (Number.isFinite(explicitMs)) {
        return explicitMs;
      }
    }
    const parsed = parseHlc(timer.anchor_hlc);
    const anchorMs =
      parsed.physicalMs > 0
        ? parsed.physicalMs
        : Date.parse(timer.updated_at || timer.started_at || timer.created_at) || nowMs;
    return anchorMs + Math.max(0, Math.trunc(timer.remaining_ms));
  }

  /**
   * Liefert für die Anzeige die voraussichtliche (oder bereits erreichte) Fertigstellungszeit.
   */
  public computeEstimatedFinishMs(timer: SharedTimerRecord, nowMs = Date.now()): number | null {
    if (timer.state === 'running') {
      return this.computeTargetFinishedAtMs(timer, nowMs);
    }
    if (timer.state === 'paused') {
      return nowMs + Math.max(0, Math.trunc(timer.remaining_ms));
    }
    if (timer.state === 'completed') {
      const raw = timer.completed_at ?? timer.target_finished_at ?? timer.updated_at;
      const ms = raw ? Date.parse(raw) : NaN;
      return Number.isFinite(ms) ? ms : null;
    }
    return null;
  }

  /**
   * Berechnet die Restlaufzeit stets aus dem gespeicherten Fertigstellungszeitpunkt (UTC).
   * Begrenzt zusätzlich auf [0, remaining_ms], sodass ein Zurückstellen der Systemuhr die
   * Restlaufzeit niemals künstlich über den gespeicherten Stand hinaus verlängert.
   */
  public computeRemainingMs(timer: SharedTimerRecord, nowMs = Date.now()): number {
    if (timer.state === 'completed' || timer.state === 'cancelled') {
      return 0;
    }
    const storedRemaining = Math.max(0, Math.trunc(timer.remaining_ms));
    if (timer.state === 'paused') {
      return storedRemaining;
    }

    const targetMs = this.computeTargetFinishedAtMs(timer, nowMs);
    if (targetMs === null) {
      return 0;
    }
    const diff = Math.max(0, Math.trunc(targetMs - nowMs));
    return Math.min(storedRemaining, diff);
  }

  public async listTimers(
    options: { includeFinished?: boolean; db?: ISQLiteDBConnection; nowMs?: number } = {},
  ): Promise<SharedTimerRecord[]> {
    const db = options.db ?? (await this.database.getDatabase());
    const includeFinished = options.includeFinished ?? false;
    const sql = includeFinished
      ? `SELECT * FROM shared_timers ORDER BY updated_at DESC, created_at DESC`
      : `SELECT * FROM shared_timers WHERE state IN ('running', 'paused') ORDER BY created_at ASC`;

    const res = await db.query(sql);
    const rows = ((res.values ?? []) as Array<Record<string, unknown>>).map(row => this.mapRow(row));

    const nowMs = options.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (let i = 0; i < rows.length; i += 1) {
      const timer = rows[i];
      if (timer.state === 'running' && this.computeRemainingMs(timer, nowMs) === 0) {
        const completedAtIso = timer.target_finished_at ?? nowIso;
        const identity = await this.tracking.getOrCreateLocalIdentity(db);
        const hlc = await this.tracking.nextHlc(db, identity.device_id);
        await db.beginTransaction();
        try {
          const updateRes = await db.run(
            `UPDATE shared_timers
             SET state = 'completed',
                 remaining_ms = 0,
                 paused_at = NULL,
                 completed_at = COALESCE(completed_at, ?),
                 completion_source = 'auto',
                 anchor_hlc = ?,
                 updated_by_device_id = ?,
                 version = version + 1,
                 updated_at = ?
             WHERE id = ? AND state = 'running'`,
            [completedAtIso, hlc, identity.device_id, completedAtIso, timer.id],
            false,
          );
          if (Number(updateRes.changes?.changes ?? 0) > 0) {
            await this.tracking.recordSharedTimerSnapshot(db, timer.id);
          }
          await db.commitTransaction();
        } catch (error) {
          await db.rollbackTransaction();
          throw error;
        }
        const refreshed = await this.getTimerById(timer.id, db);
        if (refreshed) {
          rows[i] = refreshed;
        } else {
          timer.state = 'completed';
          timer.remaining_ms = 0;
          timer.completed_at = completedAtIso;
          timer.completion_source = 'auto';
        }
      }
    }

    return includeFinished
      ? rows
      : rows.filter(r => r.state === 'running' || r.state === 'paused');
  }

  public async getTimerById(
    timerId: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<SharedTimerRecord | null> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.query(`SELECT * FROM shared_timers WHERE id = ?`, [timerId]);
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapRow(row);
  }

  public async createTimer(
    input: {
      title: string;
      durationMinutes?: number;
      durationSeconds?: number;
      recipeId?: string | null;
      plannedItemId?: string | null;
      nowMs?: number;
    },
    dbArg?: ISQLiteDBConnection,
  ): Promise<SharedTimerRecord> {
    const trimmedTitle = input.title.trim() || 'Essens-Timer';
    const mins = Math.max(0, Math.trunc(input.durationMinutes ?? 0));
    const secs = Math.max(0, Math.trunc(input.durationSeconds ?? 0));
    const totalMs = Math.trunc(mins * 60_000 + secs * 1_000);
    if (totalMs <= 0 || totalMs > MAX_TIMER_MS) {
      throw new Error('Bitte wähle eine Timer-Dauer zwischen 1 Sekunde und 24 Stunden.');
    }

    const db = dbArg ?? (await this.database.getDatabase());
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const targetFinishedAtIso = new Date(nowMs + totalMs).toISOString();
    const id = makeUuid();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO shared_timers (
          id, title, recipe_id, planned_item_id, duration_ms, remaining_ms,
          state, started_at, target_finished_at, paused_at, completed_at, completion_source,
          anchor_hlc, created_by_device_id, updated_by_device_id, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, NULL, NULL, NULL, ?, ?, ?, 1, ?, ?)`,
        [
          id,
          trimmedTitle,
          input.recipeId ?? null,
          input.plannedItemId ?? null,
          totalMs,
          totalMs,
          nowIso,
          targetFinishedAtIso,
          hlc,
          identity.device_id,
          identity.device_id,
          nowIso,
          nowIso,
        ],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    const created = (await this.getTimerById(id, db))!;
    await this.pushTimerToNative(created, nowMs);
    return created;
  }

  public async pauseTimer(
    timerId: string,
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<SharedTimerRecord> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) {
      throw new Error('Timer wurde nicht gefunden.');
    }
    if (existing.state !== 'running') {
      return existing;
    }

    const remaining = this.computeRemainingMs(existing, nowMs);
    const isFinished = remaining <= 0;
    const nextState: SharedTimerRecord['state'] = isFinished ? 'completed' : 'paused';
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowIso = new Date(nowMs).toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE shared_timers
         SET remaining_ms = ?,
             state = ?,
             target_finished_at = ?,
             paused_at = ?,
             completed_at = ?,
             completion_source = ?,
             anchor_hlc = ?,
             updated_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [
          remaining,
          nextState,
          isFinished ? (existing.target_finished_at ?? nowIso) : null,
          isFinished ? null : nowIso,
          isFinished ? (existing.target_finished_at ?? nowIso) : null,
          isFinished ? 'auto' : null,
          hlc,
          identity.device_id,
          nowIso,
          timerId,
        ],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    const updated = (await this.getTimerById(timerId, db))!;
    await this.pushTimerToNative(updated, nowMs);
    return updated;
  }

  public async resumeTimer(
    timerId: string,
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<SharedTimerRecord> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) {
      throw new Error('Timer wurde nicht gefunden.');
    }
    if (existing.state !== 'paused' || existing.remaining_ms <= 0) {
      return existing;
    }

    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowIso = new Date(nowMs).toISOString();
    const targetFinishedAtIso = new Date(nowMs + existing.remaining_ms).toISOString();
    const startedAtIso = existing.started_at || nowIso;
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE shared_timers
         SET state = 'running',
             started_at = ?,
             target_finished_at = ?,
             paused_at = NULL,
             completed_at = NULL,
             completion_source = NULL,
             anchor_hlc = ?,
             updated_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [startedAtIso, targetFinishedAtIso, hlc, identity.device_id, nowIso, timerId],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    const updated = (await this.getTimerById(timerId, db))!;
    await this.pushTimerToNative(updated, nowMs);
    return updated;
  }

  public async renameTimer(
    timerId: string,
    newTitle: string,
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<SharedTimerRecord> {
    const trimmed = newTitle.trim();
    if (!trimmed) {
      throw new Error('Bitte gib eine Bezeichnung für den Timer ein.');
    }

    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) {
      throw new Error('Timer wurde nicht gefunden.');
    }
    if (existing.title === trimmed) {
      return existing;
    }

    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowIso = new Date(nowMs).toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE shared_timers
         SET title = ?,
             anchor_hlc = ?,
             updated_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [trimmed, hlc, identity.device_id, nowIso, timerId],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    const updated = (await this.getTimerById(timerId, db))!;
    if (updated.state === 'running') {
      await this.pushTimerToNative(updated, nowMs);
    }
    return updated;
  }

  public async completeTimer(
    timerId: string,
    options: { source?: 'manual' | 'auto' } = {},
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<SharedTimerRecord> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) {
      throw new Error('Timer wurde nicht gefunden.');
    }
    if (existing.state === 'completed') {
      return existing;
    }

    const source = options.source ?? 'manual';
    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowIso = new Date(nowMs).toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE shared_timers
         SET state = 'completed',
             remaining_ms = 0,
             paused_at = NULL,
             completed_at = ?,
             completion_source = ?,
             anchor_hlc = ?,
             updated_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [nowIso, source, hlc, identity.device_id, nowIso, timerId],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    const updated = (await this.getTimerById(timerId, db))!;
    if (source === 'manual') {
      await this.cancelNativeTimer(timerId);
    }
    return updated;
  }

  public async cancelTimer(
    timerId: string,
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) return;

    const identity = await this.tracking.getOrCreateLocalIdentity(db);
    const nowIso = new Date(nowMs).toISOString();
    const hlc = await this.tracking.nextHlc(db, identity.device_id);

    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE shared_timers
         SET state = 'cancelled',
             remaining_ms = 0,
             target_finished_at = NULL,
             paused_at = NULL,
             completed_at = NULL,
             completion_source = NULL,
             anchor_hlc = ?,
             updated_by_device_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [hlc, identity.device_id, nowIso, timerId],
        false,
      );
      await this.tracking.recordSharedTimerSnapshot(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.cancelNativeTimer(timerId);
  }

  public async deleteTimer(
    timerId: string,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const existing = await this.getTimerById(timerId, db);
    if (!existing) {
      await this.cancelNativeTimer(timerId);
      return;
    }

    await db.beginTransaction();
    try {
      await db.run(`DELETE FROM shared_timers WHERE id = ?`, [timerId], false);
      await this.tracking.recordSharedTimerDelete(db, timerId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.cancelNativeTimer(timerId);
  }

  public async syncLocalAlarms(
    dbArg?: ISQLiteDBConnection,
    nowMs = Date.now(),
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const timers = await this.listTimers({ includeFinished: true, db, nowMs });

    if (Capacitor.getPlatform() !== 'android') {
      return;
    }

    const activeSchedules: NativeTimerScheduleItem[] = [];
    for (const timer of timers) {
      if (timer.state === 'running') {
        const remaining = this.computeRemainingMs(timer, nowMs);
        const targetFinishedAtMs =
          this.computeTargetFinishedAtMs(timer, nowMs) ?? nowMs + remaining;
        if (remaining > 0) {
          activeSchedules.push({
            timerId: timer.id,
            title: timer.title,
            remainingMs: remaining,
            targetFinishedAtMs,
          });
          continue;
        }
      }
      if (timer.state === 'paused' || timer.state === 'cancelled') {
        await this.cancelNativeTimer(timer.id);
      }
    }

    await NativeSharedTimer.syncAllLocalTimers({ timers: activeSchedules }).catch(async () => {
      for (const item of activeSchedules) {
        await NativeSharedTimer.startOrUpdateLocalTimer(item).catch(() => {});
      }
    });
  }

  public async checkExactAlarmPermission(): Promise<boolean> {
    if (Capacitor.getPlatform() !== 'android') {
      return true;
    }
    try {
      const res = await NativeSharedTimer.checkExactAlarmPermission();
      return Boolean(res.granted);
    } catch {
      return true;
    }
  }

  public async requestExactAlarmPermission(): Promise<boolean> {
    if (Capacitor.getPlatform() !== 'android') {
      return true;
    }
    try {
      const res = await NativeSharedTimer.requestExactAlarmPermission();
      return Boolean(res.granted);
    } catch {
      return false;
    }
  }

  private async cancelNativeTimer(timerId: string): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') {
      return;
    }
    await NativeSharedTimer.cancelLocalTimer({ timerId }).catch(() => {});
  }

  private async pushTimerToNative(timer: SharedTimerRecord, nowMs = Date.now()): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') {
      return;
    }
    if (timer.state === 'running') {
      const remaining = this.computeRemainingMs(timer, nowMs);
      const targetFinishedAtMs =
        this.computeTargetFinishedAtMs(timer, nowMs) ?? nowMs + remaining;
      if (remaining > 0) {
        await NativeSharedTimer.startOrUpdateLocalTimer({
          timerId: timer.id,
          title: timer.title,
          remainingMs: remaining,
          targetFinishedAtMs,
        }).catch(() => {});
        return;
      }
    }
    await NativeSharedTimer.cancelLocalTimer({ timerId: timer.id }).catch(() => {});
  }
}
