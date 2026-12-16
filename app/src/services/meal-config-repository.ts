import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import {
  inferPreferredCategoryKey,
  normalizeMealSlotKey,
  type MealDaySkipRecord,
  type MealSlotCategoryKey,
  type MealSlotRecord,
  type MealTypeRecord,
  type MealTypeWithSlots,
} from './meal-config-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

interface MealTypeRow {
  id: string;
  name: string;
  sort_order: number;
  is_active: number;
  is_system: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MealSlotRow {
  id: string;
  meal_type_id: string;
  name: string;
  slot_key: string;
  preferred_category_key: string;
  preferred_category_id?: string | null;
  sort_order: number;
  is_active: number;
  is_system: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MealDaySkipRow {
  id: string;
  plan_date: string;
  meal_type_id: string;
  is_skipped: number;
  updated_by_device_id: string;
  created_at: string;
  updated_at: string;
}

function assertIsoDate(value: string): string {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error('Das Datum muss im Format YYYY-MM-DD vorliegen.');
  }
  return trimmed;
}

function sanitizeCategoryKey(value: string | undefined | null): MealSlotCategoryKey {
  if (value === 'soup' || value === 'main' || value === 'side' || value === 'any') {
    return value;
  }
  return 'any';
}

export class MealConfigRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  private mapMealTypeRow(row: MealTypeRow): MealTypeRecord {
    return {
      id: row.id,
      name: row.name,
      sort_order: Number(row.sort_order ?? 0),
      is_active: Number(row.is_active) === 1,
      is_system: Number(row.is_system) === 1,
      archived_at: row.archived_at ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private mapMealSlotRow(row: MealSlotRow): MealSlotRecord {
    return {
      id: row.id,
      meal_type_id: row.meal_type_id,
      name: row.name,
      slot_key: row.slot_key || 'custom',
      preferred_category_key: sanitizeCategoryKey(row.preferred_category_key),
      preferred_category_id: row.preferred_category_id ?? null,
      sort_order: Number(row.sort_order ?? 0),
      is_active: Number(row.is_active) === 1,
      is_system: Number(row.is_system) === 1,
      archived_at: row.archived_at ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private mapDaySkipRow(row: MealDaySkipRow): MealDaySkipRecord {
    return {
      id: row.id,
      plan_date: row.plan_date,
      meal_type_id: row.meal_type_id,
      is_skipped: Number(row.is_skipped) === 1,
      updated_by_device_id: row.updated_by_device_id ?? '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public async listMealTypesWithSlots(options?: {
    includeArchived?: boolean;
    activeOnly?: boolean;
  }): Promise<MealTypeWithSlots[]> {
    const db = await this.connection();
    const includeArchived = Boolean(options?.includeArchived);
    const activeOnly = Boolean(options?.activeOnly);

    const typeConditions: string[] = [];
    if (!includeArchived) {
      typeConditions.push('archived_at IS NULL');
    }
    if (activeOnly) {
      typeConditions.push('is_active = 1');
    }

    const typeWhere = typeConditions.length > 0 ? `WHERE ${typeConditions.join(' AND ')}` : '';
    const typesRes = await db.query(
      `SELECT id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_types
       ${typeWhere}
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
    );

    const slotConditions: string[] = [];
    if (!includeArchived) {
      slotConditions.push('archived_at IS NULL');
    }
    if (activeOnly) {
      slotConditions.push('is_active = 1');
    }

    const slotWhere = slotConditions.length > 0 ? `WHERE ${slotConditions.join(' AND ')}` : '';
    const slotsRes = await db.query(
      `SELECT id, meal_type_id, name, slot_key, preferred_category_key,
              preferred_category_id, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_slots
       ${slotWhere}
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
    );

    const slotsByMealId = new Map<string, MealSlotRecord[]>();
    for (const row of (slotsRes.values ?? []) as MealSlotRow[]) {
      const mapped = this.mapMealSlotRow(row);
      const list = slotsByMealId.get(mapped.meal_type_id) ?? [];
      list.push(mapped);
      slotsByMealId.set(mapped.meal_type_id, list);
    }

    return ((typesRes.values ?? []) as MealTypeRow[]).map(row => {
      const meal = this.mapMealTypeRow(row);
      return {
        ...meal,
        slots: slotsByMealId.get(meal.id) ?? [],
      };
    });
  }

  public async listActiveMealStructure(): Promise<MealTypeWithSlots[]> {
    return this.listMealTypesWithSlots({ includeArchived: false, activeOnly: true });
  }

  public async getMealTypeById(mealTypeId: string): Promise<MealTypeWithSlots | null> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_types
       WHERE id = ?`,
      [mealTypeId],
    );
    const row = (res.values ?? [])[0] as MealTypeRow | undefined;
    if (!row) return null;

    const slotsRes = await db.query(
      `SELECT id, meal_type_id, name, slot_key, preferred_category_key,
              preferred_category_id, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_slots
       WHERE meal_type_id = ?
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
      [mealTypeId],
    );

    return {
      ...this.mapMealTypeRow(row),
      slots: ((slotsRes.values ?? []) as MealSlotRow[]).map(s => this.mapMealSlotRow(s)),
    };
  }

  public async getMealSlotById(mealSlotId: string): Promise<MealSlotRecord | null> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, meal_type_id, name, slot_key, preferred_category_key,
              preferred_category_id, sort_order, is_active, is_system, archived_at, created_at, updated_at
       FROM meal_slots
       WHERE id = ?`,
      [mealSlotId],
    );
    const row = (res.values ?? [])[0] as MealSlotRow | undefined;
    return row ? this.mapMealSlotRow(row) : null;
  }

  public async setMealTypeActive(mealTypeId: string, isActive: boolean): Promise<MealTypeWithSlots> {
    const db = await this.connection();
    const existing = await this.getMealTypeById(mealTypeId);
    if (!existing) {
      throw new Error('Die ausgewählte Mahlzeit wurde nicht gefunden.');
    }

    const now = new Date().toISOString();
    const nextArchivedAt = isActive ? null : existing.archived_at;
    await db.run(
      `UPDATE meal_types
       SET is_active = ?, archived_at = ?, updated_at = ?
       WHERE id = ?`,
      [isActive ? 1 : 0, nextArchivedAt, now, mealTypeId],
    );

    await this.syncTracking.recordMealTypeUpsert(db, mealTypeId);
    const updated = await this.getMealTypeById(mealTypeId);
    if (!updated) {
      throw new Error('Mahlzeit konnte nach dem Aktualisieren nicht geladen werden.');
    }
    return updated;
  }

  public async createMealType(input: {
    name: string;
    isActive?: boolean;
    initialSlots?: Array<{
      name: string;
      preferredCategoryKey?: MealSlotCategoryKey;
      preferredCategoryId?: string | null;
      isActive?: boolean;
    }>;
  }): Promise<MealTypeWithSlots> {
    const db = await this.connection();
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Bitte einen Namen für die neue Mahlzeit eingeben.');
    }

    const dupRes = await db.query(
      `SELECT id FROM meal_types WHERE lower(trim(name)) = lower(trim(?)) AND archived_at IS NULL LIMIT 1`,
      [trimmedName],
    );
    if ((dupRes.values ?? []).length > 0) {
      throw new Error(`Eine aktive Mahlzeit mit dem Namen „${trimmedName}“ existiert bereits.`);
    }

    const orderRes = await db.query(`SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM meal_types`);
    const maxOrder = Number(((orderRes.values ?? [])[0] as { max_order?: number } | undefined)?.max_order ?? -1);

    const id = makeUuid();
    const now = new Date().toISOString();
    const isActive = input.isActive ?? true;
    const slotDefs =
      input.initialSlots && input.initialSlots.length > 0
        ? input.initialSlots
        : [{ name: 'Hauptgericht', preferredCategoryKey: 'any' as MealSlotCategoryKey, isActive: true }];

    const createdSlotIds: string[] = [];

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO meal_types (
          id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, NULL, ?, ?)`,
        [id, trimmedName, maxOrder + 1, isActive ? 1 : 0, now, now],
      );

      for (let idx = 0; idx < slotDefs.length; idx += 1) {
        const slotDef = slotDefs[idx];
        const slotName = slotDef.name.trim();
        if (!slotName) continue;
        const slotId = makeUuid();
        const slotKey = normalizeMealSlotKey(slotName);
        const preferredCategory = sanitizeCategoryKey(
          slotDef.preferredCategoryKey ?? inferPreferredCategoryKey(slotName),
        );
        const preferredCategoryId = slotDef.preferredCategoryId?.trim() || null;
        await db.run(
          `INSERT INTO meal_slots (
            id, meal_type_id, name, slot_key, preferred_category_key, preferred_category_id,
            sort_order, is_active, is_system, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
          [
            slotId,
            id,
            slotName,
            slotKey,
            preferredCategory,
            preferredCategoryId,
            idx,
            slotDef.isActive === false ? 0 : 1,
            now,
            now,
          ],
        );
        createdSlotIds.push(slotId);
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.syncTracking.recordMealTypeUpsert(db, id);
    for (const slotId of createdSlotIds) {
      await this.syncTracking.recordMealSlotUpsert(db, slotId);
    }

    const created = await this.getMealTypeById(id);
    if (!created) {
      throw new Error('Die neue Mahlzeit konnte nicht gespeichert werden.');
    }
    return created;
  }

  public async renameMealType(mealTypeId: string, name: string): Promise<MealTypeWithSlots> {
    const db = await this.connection();
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Der Name der Mahlzeit darf nicht leer sein.');
    }

    const existing = await this.getMealTypeById(mealTypeId);
    if (!existing) {
      throw new Error('Die ausgewählte Mahlzeit wurde nicht gefunden.');
    }

    const dupRes = await db.query(
      `SELECT id FROM meal_types
       WHERE lower(trim(name)) = lower(trim(?)) AND id <> ? AND archived_at IS NULL
       LIMIT 1`,
      [trimmedName, mealTypeId],
    );
    if ((dupRes.values ?? []).length > 0) {
      throw new Error(`Eine Mahlzeit namens „${trimmedName}“ existiert bereits.`);
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE meal_types SET name = ?, updated_at = ? WHERE id = ?`,
      [trimmedName, now, mealTypeId],
    );

    await this.syncTracking.recordMealTypeUpsert(db, mealTypeId);
    const updated = await this.getMealTypeById(mealTypeId);
    if (!updated) {
      throw new Error('Die Mahlzeit konnte nicht aktualisiert werden.');
    }
    return updated;
  }

  public async archiveMealType(mealTypeId: string): Promise<void> {
    const db = await this.connection();
    const existing = await this.getMealTypeById(mealTypeId);
    if (!existing) {
      throw new Error('Die ausgewählte Mahlzeit wurde nicht gefunden.');
    }
    if (existing.is_system) {
      throw new Error('Standard-Mahlzeiten können deaktiviert, aber nicht archiviert werden.');
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE meal_types SET is_active = 0, archived_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, mealTypeId],
    );
    await this.syncTracking.recordMealTypeUpsert(db, mealTypeId);
  }

  public async restoreMealType(mealTypeId: string): Promise<MealTypeWithSlots> {
    const db = await this.connection();
    const existing = await this.getMealTypeById(mealTypeId);
    if (!existing) {
      throw new Error('Die ausgewählte Mahlzeit wurde nicht gefunden.');
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE meal_types SET archived_at = NULL, is_active = 1, updated_at = ? WHERE id = ?`,
      [now, mealTypeId],
    );
    await this.syncTracking.recordMealTypeUpsert(db, mealTypeId);
    const restored = await this.getMealTypeById(mealTypeId);
    if (!restored) {
      throw new Error('Die Mahlzeit konnte nicht wiederhergestellt werden.');
    }
    return restored;
  }

  public async deleteMealType(mealTypeId: string): Promise<void> {
    const db = await this.connection();
    const existing = await this.getMealTypeById(mealTypeId);
    if (!existing) {
      return;
    }
    if (existing.is_system) {
      throw new Error('Standard-Mahlzeiten können nicht gelöscht, sondern deaktiviert werden.');
    }

    const refRes = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM planned_items WHERE meal_type_id = ?) +
        (SELECT COUNT(*) FROM week_template_items WHERE meal_type_id = ?) AS total_refs`,
      [mealTypeId, mealTypeId],
    );
    const totalRefs = Number(((refRes.values ?? [])[0] as { total_refs?: number } | undefined)?.total_refs ?? 0);
    if (totalRefs > 0) {
      throw new Error(
        'Diese Mahlzeit wird noch im Wochenplan oder in Vorlagen verwendet. Deaktiviere oder archiviere sie stattdessen.',
      );
    }

    const slotIds = existing.slots.map(s => s.id);
    await db.run(`DELETE FROM meal_types WHERE id = ?`, [mealTypeId]);

    for (const slotId of slotIds) {
      await this.syncTracking.recordDelete(db, 'meal_slot', slotId);
    }
    await this.syncTracking.recordDelete(db, 'meal_type', mealTypeId);
  }

  public async reorderMealTypes(orderedIds: string[]): Promise<void> {
    const db = await this.connection();
    const now = new Date().toISOString();
    await db.beginTransaction();
    try {
      for (let i = 0; i < orderedIds.length; i += 1) {
        await db.run(
          `UPDATE meal_types SET sort_order = ?, updated_at = ? WHERE id = ?`,
          [i, now, orderedIds[i]],
        );
      }
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    for (const mealTypeId of orderedIds) {
      await this.syncTracking.recordMealTypeUpsert(db, mealTypeId);
    }
  }

  public async createMealSlot(input: {
    mealTypeId: string;
    name: string;
    preferredCategoryKey?: MealSlotCategoryKey;
    preferredCategoryId?: string | null;
    isActive?: boolean;
  }): Promise<MealSlotRecord> {
    const db = await this.connection();
    const mealType = await this.getMealTypeById(input.mealTypeId);
    if (!mealType) {
      throw new Error('Die zugehörige Mahlzeit wurde nicht gefunden.');
    }

    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Bitte einen Namen für das Gerichtsfeld eingeben.');
    }

    const dupRes = await db.query(
      `SELECT id FROM meal_slots
       WHERE meal_type_id = ? AND lower(trim(name)) = lower(trim(?)) AND archived_at IS NULL
       LIMIT 1`,
      [input.mealTypeId, trimmedName],
    );
    if ((dupRes.values ?? []).length > 0) {
      throw new Error(`Das Gerichtsfeld „${trimmedName}“ existiert in ${mealType.name} bereits.`);
    }

    const orderRes = await db.query(
      `SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM meal_slots WHERE meal_type_id = ?`,
      [input.mealTypeId],
    );
    const maxOrder = Number(((orderRes.values ?? [])[0] as { max_order?: number } | undefined)?.max_order ?? -1);

    const id = makeUuid();
    const now = new Date().toISOString();
    const slotKey = normalizeMealSlotKey(trimmedName);
    const preferredCategory = sanitizeCategoryKey(
      input.preferredCategoryKey ?? inferPreferredCategoryKey(trimmedName),
    );
    const preferredCategoryId = input.preferredCategoryId?.trim() || null;
    const isActive = input.isActive ?? true;

    await db.run(
      `INSERT INTO meal_slots (
        id, meal_type_id, name, slot_key, preferred_category_key, preferred_category_id,
        sort_order, is_active, is_system, archived_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      [
        id,
        input.mealTypeId,
        trimmedName,
        slotKey,
        preferredCategory,
        preferredCategoryId,
        maxOrder + 1,
        isActive ? 1 : 0,
        now,
        now,
      ],
    );

    await this.syncTracking.recordMealSlotUpsert(db, id);
    const created = await this.getMealSlotById(id);
    if (!created) {
      throw new Error('Das Gerichtsfeld konnte nicht erstellt werden.');
    }
    return created;
  }

  public async setMealSlotActive(mealSlotId: string, isActive: boolean): Promise<MealSlotRecord> {
    const db = await this.connection();
    const existing = await this.getMealSlotById(mealSlotId);
    if (!existing) {
      throw new Error('Das ausgewählte Gerichtsfeld wurde nicht gefunden.');
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE meal_slots SET is_active = ?, archived_at = ?, updated_at = ? WHERE id = ?`,
      [isActive ? 1 : 0, isActive ? null : existing.archived_at, now, mealSlotId],
    );

    await this.syncTracking.recordMealSlotUpsert(db, mealSlotId);
    const updated = await this.getMealSlotById(mealSlotId);
    if (!updated) {
      throw new Error('Das Gerichtsfeld konnte nicht aktualisiert werden.');
    }
    return updated;
  }

  public async renameMealSlot(
    mealSlotId: string,
    name: string,
    preferredCategoryKey?: MealSlotCategoryKey,
    preferredCategoryId?: string | null,
  ): Promise<MealSlotRecord> {
    const db = await this.connection();
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Der Name des Gerichtsfeldes darf nicht leer sein.');
    }

    const existing = await this.getMealSlotById(mealSlotId);
    if (!existing) {
      throw new Error('Das ausgewählte Gerichtsfeld wurde nicht gefunden.');
    }

    const dupRes = await db.query(
      `SELECT id FROM meal_slots
       WHERE meal_type_id = ? AND lower(trim(name)) = lower(trim(?)) AND id <> ? AND archived_at IS NULL
       LIMIT 1`,
      [existing.meal_type_id, trimmedName, mealSlotId],
    );
    if ((dupRes.values ?? []).length > 0) {
      throw new Error(`Ein Gerichtsfeld namens „${trimmedName}“ existiert in dieser Mahlzeit bereits.`);
    }

    const now = new Date().toISOString();
    const nextCategory = preferredCategoryKey
      ? sanitizeCategoryKey(preferredCategoryKey)
      : existing.preferred_category_key;
    const nextCategoryId =
      preferredCategoryId !== undefined
        ? preferredCategoryId?.trim() || null
        : existing.preferred_category_id ?? null;
    const nextSlotKey = existing.is_system ? existing.slot_key : normalizeMealSlotKey(trimmedName);

    await db.run(
      `UPDATE meal_slots
       SET name = ?, slot_key = ?, preferred_category_key = ?, preferred_category_id = ?, updated_at = ?
       WHERE id = ?`,
      [trimmedName, nextSlotKey, nextCategory, nextCategoryId, now, mealSlotId],
    );

    await this.syncTracking.recordMealSlotUpsert(db, mealSlotId);
    const updated = await this.getMealSlotById(mealSlotId);
    if (!updated) {
      throw new Error('Das Gerichtsfeld konnte nicht aktualisiert werden.');
    }
    return updated;
  }

  public async reorderMealSlots(mealTypeId: string, orderedSlotIds: string[]): Promise<void> {
    const db = await this.connection();
    const now = new Date().toISOString();
    await db.beginTransaction();
    try {
      for (let i = 0; i < orderedSlotIds.length; i += 1) {
        await db.run(
          `UPDATE meal_slots
           SET sort_order = ?, updated_at = ?
           WHERE id = ? AND meal_type_id = ?`,
          [i, now, orderedSlotIds[i], mealTypeId],
        );
      }
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    for (const slotId of orderedSlotIds) {
      await this.syncTracking.recordMealSlotUpsert(db, slotId);
    }
  }

  public async deleteMealSlot(mealSlotId: string): Promise<void> {
    const db = await this.connection();
    const existing = await this.getMealSlotById(mealSlotId);
    if (!existing) {
      return;
    }
    if (existing.is_system) {
      throw new Error('Standard-Gerichtsfelder können deaktiviert, aber nicht gelöscht werden.');
    }

    const refRes = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM planned_items WHERE meal_slot_id = ?) +
        (SELECT COUNT(*) FROM week_template_items WHERE meal_slot_id = ?) AS total_refs`,
      [mealSlotId, mealSlotId],
    );
    const totalRefs = Number(((refRes.values ?? [])[0] as { total_refs?: number } | undefined)?.total_refs ?? 0);
    if (totalRefs > 0) {
      throw new Error(
        'Dieses Gerichtsfeld wird noch im Wochenplan oder in Vorlagen verwendet. Deaktiviere es stattdessen.',
      );
    }

    await db.run(`DELETE FROM meal_slots WHERE id = ?`, [mealSlotId]);
    await this.syncTracking.recordDelete(db, 'meal_slot', mealSlotId);
  }

  public async listDaySkipsForDates(planDates: string[]): Promise<MealDaySkipRecord[]> {
    const validDates = Array.from(new Set(planDates.map(d => assertIsoDate(d))));
    if (validDates.length === 0) return [];

    const db = await this.connection();
    const placeholders = validDates.map(() => '?').join(', ');
    const res = await db.query(
      `SELECT id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at
       FROM meal_day_skips
       WHERE plan_date IN (${placeholders}) AND is_skipped = 1`,
      validDates,
    );

    return ((res.values ?? []) as MealDaySkipRow[]).map(row => this.mapDaySkipRow(row));
  }

  public async listAllDaySkips(): Promise<MealDaySkipRecord[]> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at
       FROM meal_day_skips
       ORDER BY plan_date ASC, meal_type_id ASC`,
    );
    return ((res.values ?? []) as MealDaySkipRow[]).map(row => this.mapDaySkipRow(row));
  }

  public async setMealDaySkipped(
    planDate: string,
    mealTypeId: string,
    isSkipped: boolean,
  ): Promise<MealDaySkipRecord> {
    const normalizedDate = assertIsoDate(planDate);
    const db = await this.connection();
    const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
    const now = new Date().toISOString();

    const existingRes = await db.query(
      `SELECT id, created_at FROM meal_day_skips
       WHERE plan_date = ? AND meal_type_id = ?`,
      [normalizedDate, mealTypeId],
    );
    const existing = (existingRes.values ?? [])[0] as { id: string; created_at: string } | undefined;
    const recordId = existing?.id ?? makeUuid();

    if (existing) {
      await db.run(
        `UPDATE meal_day_skips
         SET is_skipped = ?, updated_by_device_id = ?, updated_at = ?
         WHERE id = ?`,
        [isSkipped ? 1 : 0, identity.device_id, now, recordId],
      );
    } else {
      await db.run(
        `INSERT INTO meal_day_skips (
          id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [recordId, normalizedDate, mealTypeId, isSkipped ? 1 : 0, identity.device_id, now, now],
      );
    }

    await this.syncTracking.recordMealDaySkipUpsert(db, recordId);

    return {
      id: recordId,
      plan_date: normalizedDate,
      meal_type_id: mealTypeId,
      is_skipped: isSkipped,
      updated_by_device_id: identity.device_id,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
  }
}
