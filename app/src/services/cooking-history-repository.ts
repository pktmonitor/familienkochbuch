import { CookingConsumptionService } from './cooking-consumption-service';
import type { CookingIngredientMappingOverride } from './cooking-consumption-types';
import { DatabaseService } from './database-service';
import type { StoredMediaAsset } from './media-vault';
import { resolveLegacySlotLabel } from './meal-config-types';
import type { Recipe } from './recipe-repository';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export interface CookingPantryDeductionRequest {
  enabled: boolean;
  recipe: Recipe;
  mappings?: ReadonlyArray<CookingIngredientMappingOverride>;
  confirmEnableSettings?: boolean;
}

export interface CookingEventOptions {
  cookedAt?: string;
  servings?: number | null;
  cookedByMemberId?: string | null;
  photoId?: string | null;
  photoAsset?: StoredMediaAsset | null;
  mealTypeId?: string | null;
  mealSlotId?: string | null;
  mealTypeName?: string;
  mealSlotName?: string;
  note?: string | null;
  pantryDeduction?: CookingPantryDeductionRequest;
}

export interface CookingEventUpdate {
  cookedAt: string;
  servings: number | null;
  cookedByMemberId: string | null;
  photoId?: string | null;
  photoAsset?: StoredMediaAsset | null;
  note?: string | null;
}

export type CookingCompletionType = 'cooked' | 'auto_archived';

export interface CookingEvent {
  id: string;
  recipe_id: string;
  planned_item_id: string | null;
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  meal_type_name?: string;
  meal_slot_name?: string;
  cooked_at: string;
  servings: number | null;
  cooked_by_member_id: string | null;
  photo_id: string | null;
  completion_type: CookingCompletionType;
  note?: string;
  created_at: string;
  updated_at: string;
}

export interface CookingHistoryEntry extends CookingEvent {
  recipe_name: string;
  recipe_category?: string;
  cooked_by_member_name: string | null;
}

export interface RecipeCookingStat {
  recipe_id: string;
  recipe_name: string;
  cooked_count: number;
  last_cooked_at: string;
}

export type UndoPlannedCookResult =
  | 'restored'
  | 'plan-not-found'
  | 'not-cooked';

interface PlannedItemRow {
  id: string;
  recipe_id: string;
  servings: number;
  status: 'planned' | 'cooked';
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  slot?: string;
  meal_type_name?: string | null;
  meal_slot_name?: string | null;
}

interface PastPlannedItemRow {
  id: string;
  recipe_id: string;
  plan_date: string;
  servings: number;
  slot: string;
  status: 'planned' | 'cooked';
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  meal_type_name?: string | null;
  meal_slot_name?: string | null;
}

interface LinkedEventRow {
  id: string;
}

interface UnlinkedEventRow {
  planned_item_id: string | null;
}

interface LatestCookedRow {
  recipe_id: string;
  cooked_at: string;
}



function normalizeTimestamp(value?: string): string {
  const date = value === undefined ? new Date() : new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error('Der Kochzeitpunkt ist ungültig.');
  }

  return date.toISOString();
}

function getLocalDateIso(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function normalizeLocalDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Das Tagesabschlussdatum ist ungültig.');
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error('Das Tagesabschlussdatum ist ungültig.');
  }

  return value;
}

function getLocalDayEndIso(value: string): string {
  const normalized = normalizeLocalDate(value);
  const [year, month, day] = normalized.split('-').map(Number);

  // Der Historieneintrag erscheint dadurch am ursprünglichen Plantag.
  return new Date(
    year,
    month - 1,
    day,
    23,
    59,
    59,
    999,
  ).toISOString();
}

function normalizeOptionalId(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === undefined || value === null) return null;

  const normalized = value.trim();

  if (!normalized) {
    throw new Error(`${label} darf nicht leer sein.`);
  }

  return normalized;
}

function normalizeServings(
  value: number | null | undefined,
  fallback: number | null,
): number | null {
  const servings = value === undefined ? fallback : value;

  if (servings === null) return null;

  if (!Number.isFinite(servings) || servings <= 0) {
    throw new Error('Die Portionszahl muss größer als null sein.');
  }

  return servings;
}

export class CookingHistoryRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  private async saveMediaAsset(
    db: Awaited<ReturnType<DatabaseService['getDatabase']>>,
    asset: StoredMediaAsset,
  ): Promise<void> {
    const now = new Date().toISOString();
    await db.run(
      `INSERT OR IGNORE INTO media_assets (
        id, relative_path, mime_type, byte_size,
        sha256, encryption_version, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        asset.mediaId,
        asset.relativePath,
        asset.mimeType,
        asset.byteSize,
        asset.sha256,
        asset.encryptionVersion,
        now,
      ],
      false,
    );
    if (asset.plainSha256) {
      await db.run(
        `UPDATE media_assets SET plain_sha256 = ? WHERE id = ?`,
        [asset.plainSha256, asset.mediaId],
        false,
      );
    }
    await this.syncTracking.recordMediaAssetSnapshot(db, {
      ...asset,
      createdAt: now,
    });
  }

  /**
   * Markiert einen geplanten Planeintrag als gekocht.
   * Kochereignis und Statusänderung erfolgen gemeinsam in einer Transaktion.
   */
  public async markPlannedItemCooked(
    plannedItemId: string,
    options: CookingEventOptions = {},
  ): Promise<string> {
    if (!plannedItemId.trim()) {
      throw new Error('Die Planeintrag-ID darf nicht leer sein.');
    }

    const cookedAt = normalizeTimestamp(options.cookedAt);
    const cookedByMemberId = normalizeOptionalId(
      options.cookedByMemberId,
      'Die Personen-ID',
    );
    const photoId = options.photoAsset
      ? options.photoAsset.mediaId
      : normalizeOptionalId(options.photoId, 'Die Foto-ID');

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT p.id, p.recipe_id, p.servings, p.status,
                p.meal_type_id, p.meal_slot_id, p.slot,
                mt.name AS meal_type_name,
                ms.name AS meal_slot_name
         FROM planned_items p
         LEFT JOIN meal_types mt ON mt.id = p.meal_type_id
         LEFT JOIN meal_slots ms ON ms.id = p.meal_slot_id
         WHERE p.id = ?`,
        [plannedItemId],
      );

      const item = (result.values ?? [])[0] as
        PlannedItemRow | undefined;

      if (!item) {
        throw new Error('Der Planeintrag wurde nicht gefunden.');
      }

      if (item.status !== 'planned') {
        throw new Error('Dieses Gericht ist bereits als gekocht markiert.');
      }

      if (options.photoAsset) {
        await this.saveMediaAsset(db, options.photoAsset);
      }

      const eventId = makeUuid();
      const now = new Date().toISOString();
      const servings = normalizeServings(options.servings, item.servings);
      const mealTypeId = item.meal_type_id ?? null;
      const mealSlotId = item.meal_slot_id ?? null;
      const mealTypeName = (item.meal_type_name ?? '').trim() || (mealTypeId ? 'Abendessen' : '');
      const mealSlotName = (item.meal_slot_name ?? '').trim() || (item.slot ? resolveLegacySlotLabel(item.slot) : '');

      const note = typeof options.note === 'string' ? options.note.trim() : '';

      await db.run(
        `INSERT INTO cooking_events
         (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
          meal_type_name, meal_slot_name, cooked_at, servings,
          cooked_by_member_id, photo_id, completion_type, note,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cooked', ?, ?, ?)`,
        [
          eventId,
          item.recipe_id,
          item.id,
          mealTypeId,
          mealSlotId,
          mealTypeName,
          mealSlotName,
          cookedAt,
          servings,
          cookedByMemberId,
          photoId,
          note,
          now,
          now,
        ],
        false,
      );

      await db.run(
        `UPDATE planned_items
         SET status = 'cooked', updated_at = ?
         WHERE id = ? AND status = 'planned'`,
        [now, item.id],
        false,
      );

      await this.syncTracking.recordCookingEventSnapshot(db, eventId);
      await this.syncTracking.recordPlannedItemSnapshot(db, item.id);

      if (options.pantryDeduction?.enabled) {
        const consumptionService = CookingConsumptionService.getInstance();
        if (options.pantryDeduction.confirmEnableSettings) {
          await consumptionService.confirmAndEnable({}, db);
        }
        await consumptionService.applyConsumptionForCookingEventInTx(db, {
          cookingEventId: eventId,
          recipe: options.pantryDeduction.recipe,
          plannedServings: item.servings,
          cookedServings:
            servings ?? options.pantryDeduction.recipe.default_servings ?? 4,
          occurredAt: cookedAt,
          mappings: options.pantryDeduction.mappings,
        });
      }

      await db.commitTransaction();
      return eventId;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Übernimmt alle noch offenen Planeinträge vergangener Tage in die Historie.
   *
   * Die Einträge werden ausdrücklich NICHT als tatsächlich gekocht
   * klassifiziert. Das Ereignis erhält completion_type = 'auto_archived'.
   */
  public async archivePastPlannedItems(
    todayDate = getLocalDateIso(),
  ): Promise<number> {
    const cutoffDate = normalizeLocalDate(todayDate);
    const db = await this.connection();

    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT p.id, p.recipe_id, p.plan_date, p.servings, p.slot, p.status,
                p.meal_type_id, p.meal_slot_id,
                mt.name AS meal_type_name,
                ms.name AS meal_slot_name
         FROM planned_items p
         LEFT JOIN meal_types mt ON mt.id = p.meal_type_id
         LEFT JOIN meal_slots ms ON ms.id = p.meal_slot_id
         WHERE p.plan_date < ?
           AND (
             p.status = 'planned'
             OR (
               p.status = 'cooked'
               AND NOT EXISTS (
                 SELECT 1
                 FROM cooking_events e
                 WHERE e.planned_item_id = p.id
               )
             )
           )
         ORDER BY p.plan_date ASC, p.id ASC`,
        [cutoffDate],
      );

      const items = (result.values ?? []) as PastPlannedItemRow[];

      if (items.length === 0) {
        await db.commitTransaction();
        return 0;
      }

      const now = new Date().toISOString();
      const syncedEventIds: string[] = [];
      const syncedPlannedItemIds: string[] = [];

      for (const item of items) {
        const cookedAt = getLocalDayEndIso(item.plan_date);
        const mealTypeId = item.meal_type_id ?? null;
        const mealSlotId = item.meal_slot_id ?? null;
        const mealTypeName = (item.meal_type_name ?? '').trim() || (mealTypeId ? 'Abendessen' : '');
        const mealSlotName = (item.meal_slot_name ?? '').trim() || (item.slot ? resolveLegacySlotLabel(item.slot) : '');

        await db.run(
          `INSERT INTO cooking_events
           (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
            meal_type_name, meal_slot_name, cooked_at, servings,
            cooked_by_member_id, photo_id, completion_type,
            created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'auto_archived', ?, ?)
           ON CONFLICT(planned_item_id)
           WHERE planned_item_id IS NOT NULL
           DO NOTHING`,
          [
            makeUuid(),
            item.recipe_id,
            item.id,
            mealTypeId,
            mealSlotId,
            mealTypeName,
            mealSlotName,
            cookedAt,
            normalizeServings(item.servings, null),
            now,
            now,
          ],
          false,
        );

        const linkedEventResult = await db.query(
          `SELECT id, recipe_id
           FROM cooking_events
           WHERE planned_item_id = ?`,
          [item.id],
        );

        const linkedEvent = (linkedEventResult.values ?? [])[0] as
          { id: string; recipe_id: string } | undefined;

        if (!linkedEvent || linkedEvent.recipe_id !== item.recipe_id) {
          throw new Error(
            `Für den Planeintrag ${item.id} konnte kein passender Historieneintrag bestätigt werden.`,
          );
        }

        syncedEventIds.push(linkedEvent.id);

        if (item.status === 'planned') {
          await db.run(
            `UPDATE planned_items
             SET status = 'cooked', updated_at = ?
             WHERE id = ? AND status = 'planned'`,
            [now, item.id],
            false,
          );
          syncedPlannedItemIds.push(item.id);
        }
      }

      for (const evId of syncedEventIds) {
        await this.syncTracking.recordCookingEventSnapshot(db, evId);
      }
      for (const piId of syncedPlannedItemIds) {
        await this.syncTracking.recordPlannedItemSnapshot(db, piId);
      }

      await db.commitTransaction();
      return items.length;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Macht ausschließlich das Kochereignis dieses Planeintrags rückgängig.
   * Wurde der Planeintrag schon gelöscht, bleibt das Historienereignis erhalten.
   */
  public async undoPlannedItemCooked(
    plannedItemId: string,
  ): Promise<UndoPlannedCookResult> {
    const detailed = await this.undoPlannedItemCookedDetailed(plannedItemId);
    return detailed.status;
  }

  public async undoPlannedItemCookedDetailed(
    plannedItemId: string,
  ): Promise<{
    status: UndoPlannedCookResult;
    revertedCount: number;
    restoredItemNames: string[];
  }> {
    if (!plannedItemId.trim()) {
      throw new Error('Die Planeintrag-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const itemResult = await db.query(
        `SELECT id, status
         FROM planned_items
         WHERE id = ?`,
        [plannedItemId],
      );

      const item = (itemResult.values ?? [])[0] as
        { id: string; status: 'planned' | 'cooked' } | undefined;

      if (!item) {
        await db.commitTransaction();
        return { status: 'plan-not-found', revertedCount: 0, restoredItemNames: [] };
      }

      if (item.status !== 'cooked') {
        await db.commitTransaction();
        return { status: 'not-cooked', revertedCount: 0, restoredItemNames: [] };
      }

      const eventResult = await db.query(
        `SELECT id FROM cooking_events WHERE planned_item_id = ?`,
        [plannedItemId],
      );

      const event = (eventResult.values ?? [])[0] as
        LinkedEventRow | undefined;

      if (!event) {
        throw new Error(
          'Zum gekochten Planeintrag wurde kein Kochereignis gefunden.',
        );
      }

      const revertSummary =
        await CookingConsumptionService.getInstance().revertConsumptionsForCookingEventInTx(
          db,
          event.id,
        );

      await db.run(
        `DELETE FROM cooking_events
         WHERE id = ? AND planned_item_id = ?`,
        [event.id, plannedItemId],
        false,
      );

      await db.run(
        `UPDATE planned_items
         SET status = 'planned', updated_at = ?
         WHERE id = ? AND status = 'cooked'`,
        [new Date().toISOString(), plannedItemId],
        false,
      );

      await this.syncTracking.recordCookingEventDelete(db, event.id);
      await this.syncTracking.recordPlannedItemSnapshot(db, plannedItemId);
      await db.commitTransaction();
      return {
        status: 'restored',
        revertedCount: revertSummary.revertedCount,
        restoredItemNames: revertSummary.restoredItemNames,
      };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Erfasst ein manuell gekochtes Gericht ohne Wochenplaneintrag.
   */
  public async createManualEvent(
    recipeId: string,
    options: CookingEventOptions = {},
  ): Promise<string> {
    if (!recipeId.trim()) {
      throw new Error('Es muss ein Rezept ausgewählt werden.');
    }

    const cookedAt = normalizeTimestamp(options.cookedAt);
    const servings = normalizeServings(options.servings, null);
    const cookedByMemberId = normalizeOptionalId(
      options.cookedByMemberId,
      'Die Personen-ID',
    );
    const photoId = options.photoAsset
      ? options.photoAsset.mediaId
      : normalizeOptionalId(options.photoId, 'Die Foto-ID');

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();
    const mealTypeId = options.mealTypeId?.trim() || null;
    const mealSlotId = options.mealSlotId?.trim() || null;
    const mealTypeName = (options.mealTypeName ?? '').trim();
    const mealSlotName = (options.mealSlotName ?? '').trim();
    const note = typeof options.note === 'string' ? options.note.trim() : '';

    if (options.photoAsset || options.pantryDeduction?.enabled) {
      await db.beginTransaction();
      try {
        if (options.photoAsset) {
          await this.saveMediaAsset(db, options.photoAsset);
        }
        await db.run(
          `INSERT INTO cooking_events
           (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
            meal_type_name, meal_slot_name, cooked_at, servings,
            cooked_by_member_id, photo_id, completion_type, note,
            created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'cooked', ?, ?, ?)`,
          [
            id,
            recipeId.trim(),
            mealTypeId,
            mealSlotId,
            mealTypeName,
            mealSlotName,
            cookedAt,
            servings,
            cookedByMemberId,
            photoId,
            note,
            now,
            now,
          ],
          false,
        );
        await this.syncTracking.recordCookingEventSnapshot(db, id);

        if (options.pantryDeduction?.enabled) {
          const consumptionService = CookingConsumptionService.getInstance();
          if (options.pantryDeduction.confirmEnableSettings) {
            await consumptionService.confirmAndEnable({}, db);
          }
          await consumptionService.applyConsumptionForCookingEventInTx(db, {
            cookingEventId: id,
            recipe: options.pantryDeduction.recipe,
            plannedServings: null,
            cookedServings:
              servings ?? options.pantryDeduction.recipe.default_servings ?? 4,
            occurredAt: cookedAt,
            mappings: options.pantryDeduction.mappings,
          });
        }

        await db.commitTransaction();
        return id;
      } catch (error) {
        await db.rollbackTransaction();
        throw error;
      }
    }

    await db.run(
      `INSERT INTO cooking_events
       (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
        meal_type_name, meal_slot_name, cooked_at, servings,
        cooked_by_member_id, photo_id, completion_type, note,
        created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'cooked', ?, ?, ?)`,
      [
        id,
        recipeId.trim(),
        mealTypeId,
        mealSlotId,
        mealTypeName,
        mealSlotName,
        cookedAt,
        servings,
        cookedByMemberId,
        photoId,
        note,
        now,
        now,
      ],
    );
    await this.syncTracking.recordCookingEventSnapshot(db, id);

    return id;
  }

  /**
   * Korrigiert Datum, Portionen, kochende Person und optional Foto.
   * Rezept und Verbindung zum Wochenplan bleiben unverändert.
   */
  public async updateEvent(
    eventId: string,
    options: CookingEventUpdate,
  ): Promise<boolean> {
    if (!eventId.trim()) {
      throw new Error('Die Ereignis-ID darf nicht leer sein.');
    }

    const cookedAt = normalizeTimestamp(options.cookedAt);
    const servings = normalizeServings(options.servings, null);
    const cookedByMemberId = normalizeOptionalId(
      options.cookedByMemberId,
      'Die Personen-ID',
    );
    const hasPhotoUpdate =
      options.photoAsset !== undefined || options.photoId !== undefined;
    const nextPhotoId = options.photoAsset
      ? options.photoAsset.mediaId
      : options.photoId === undefined
        ? undefined
        : normalizeOptionalId(options.photoId, 'Die Foto-ID');

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT id FROM cooking_events WHERE id = ?`,
        [eventId],
      );

      const event = (result.values ?? [])[0] as
        { id: string } | undefined;

      if (!event) {
        await db.commitTransaction();
        return false;
      }

      if (options.photoAsset) {
        await this.saveMediaAsset(db, options.photoAsset);
      }

      const hasNoteUpdate = options.note !== undefined;
      const nextNote = typeof options.note === 'string' ? options.note.trim() : '';
      const setClauses = [
        'cooked_at = ?',
        'servings = ?',
        'cooked_by_member_id = ?',
      ];
      const params: Array<string | number | null> = [
        cookedAt,
        servings,
        cookedByMemberId,
      ];
      if (hasPhotoUpdate) {
        setClauses.push('photo_id = ?');
        params.push(nextPhotoId ?? null);
      }
      if (hasNoteUpdate) {
        setClauses.push('note = ?');
        params.push(nextNote);
      }
      setClauses.push('updated_at = ?');
      params.push(new Date().toISOString(), eventId);

      await db.run(
        `UPDATE cooking_events
         SET ${setClauses.join(', ')}
         WHERE id = ?`,
        params,
        false,
      );

      await this.syncTracking.recordCookingEventSnapshot(db, eventId);
      await db.commitTransaction();
      return true;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Entfernt nur manuelle oder bereits vom Planeintrag getrennte Ereignisse.
   * Ein noch verknüpftes Ereignis muss über undoPlannedItemCooked zurückgenommen werden.
   */
  public async deleteUnlinkedEvent(eventId: string): Promise<boolean> {
    const detailed = await this.deleteUnlinkedEventDetailed(eventId);
    return detailed.deleted;
  }

  public async deleteUnlinkedEventDetailed(eventId: string): Promise<{
    deleted: boolean;
    revertedCount: number;
    restoredItemNames: string[];
  }> {
    if (!eventId.trim()) {
      throw new Error('Die Ereignis-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT planned_item_id
         FROM cooking_events
         WHERE id = ?`,
        [eventId],
      );

      const event = (result.values ?? [])[0] as
        UnlinkedEventRow | undefined;

      if (!event) {
        await db.commitTransaction();
        return { deleted: false, revertedCount: 0, restoredItemNames: [] };
      }

      if (event.planned_item_id !== null) {
        throw new Error(
          'Dieses Ereignis ist noch mit einem Planeintrag verknüpft. ' +
          'Nutze stattdessen die Rückgängig-Funktion des Wochenplans.',
        );
      }

      const revertSummary =
        await CookingConsumptionService.getInstance().revertConsumptionsForCookingEventInTx(
          db,
          eventId,
        );

      await db.run(
        `DELETE FROM cooking_events
         WHERE id = ? AND planned_item_id IS NULL`,
        [eventId],
        false,
      );

      await this.syncTracking.recordCookingEventDelete(db, eventId);
      await db.commitTransaction();
      return {
        deleted: true,
        revertedCount: revertSummary.revertedCount,
        restoredItemNames: revertSummary.restoredItemNames,
      };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Liefert Kochereignisse ohne künstliche 500-Einträge-Obergrenze.
   * Optional kann ein positives Limit übergeben werden.
   */
  public async getRecentHistory(
    limit?: number,
  ): Promise<CookingHistoryEntry[]> {
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new Error('Das Historienlimit muss eine ganze Zahl größer als 0 sein.');
    }

    const db = await this.connection();

    if (limit !== undefined) {
      const result = await db.query(
        `SELECT e.id, e.recipe_id, e.planned_item_id,
                e.meal_type_id, e.meal_slot_id, e.meal_type_name, e.meal_slot_name,
                e.cooked_at, e.servings, e.cooked_by_member_id, e.photo_id,
                e.completion_type, e.note, e.created_at, e.updated_at,
                r.name AS recipe_name,
                r.category AS recipe_category,
                m.name AS cooked_by_member_name
         FROM cooking_events e
         INNER JOIN recipes r ON r.id = e.recipe_id
         LEFT JOIN family_members m ON m.id = e.cooked_by_member_id
         ORDER BY e.cooked_at DESC, e.created_at DESC
         LIMIT ?`,
        [limit],
      );

      return (result.values ?? []) as CookingHistoryEntry[];
    }

    const result = await db.query(
      `SELECT e.id, e.recipe_id, e.planned_item_id,
              e.meal_type_id, e.meal_slot_id, e.meal_type_name, e.meal_slot_name,
              e.cooked_at, e.servings, e.cooked_by_member_id, e.photo_id,
              e.completion_type, e.note, e.created_at, e.updated_at,
              r.name AS recipe_name,
              r.category AS recipe_category,
              m.name AS cooked_by_member_name
       FROM cooking_events e
       INNER JOIN recipes r ON r.id = e.recipe_id
       LEFT JOIN family_members m ON m.id = e.cooked_by_member_id
       ORDER BY e.cooked_at DESC, e.created_at DESC`,
    );

    return (result.values ?? []) as CookingHistoryEntry[];
  }

  /**
   * Lädt alle Kochereignisse für einen Datumsbereich (z. B. Monatskalender)
   * ohne globale Obergrenze.
   */
  public async getHistoryByDateRange(
    startIsoInclusive: string,
    endIsoExclusive: string,
  ): Promise<CookingHistoryEntry[]> {
    const startIso = normalizeTimestamp(startIsoInclusive);
    const endIso = normalizeTimestamp(endIsoExclusive);

    const db = await this.connection();
    const result = await db.query(
      `SELECT e.id, e.recipe_id, e.planned_item_id,
              e.meal_type_id, e.meal_slot_id, e.meal_type_name, e.meal_slot_name,
              e.cooked_at, e.servings, e.cooked_by_member_id, e.photo_id,
              e.completion_type, e.note, e.created_at, e.updated_at,
              r.name AS recipe_name,
              r.category AS recipe_category,
              m.name AS cooked_by_member_name
       FROM cooking_events e
       INNER JOIN recipes r ON r.id = e.recipe_id
       LEFT JOIN family_members m ON m.id = e.cooked_by_member_id
       WHERE e.cooked_at >= ? AND e.cooked_at < ?
       ORDER BY e.cooked_at DESC, e.created_at DESC`,
      [startIso, endIso],
    );

    return (result.values ?? []) as CookingHistoryEntry[];
  }

  /**
   * Durchsucht die vollständige Kochhistorie nach Rezeptnamen.
   */
  public async searchHistory(
    queryText: string,
  ): Promise<CookingHistoryEntry[]> {
    const normalized = queryText.trim();
    if (!normalized) {
      return this.getRecentHistory();
    }

    const db = await this.connection();
    const result = await db.query(
      `SELECT e.id, e.recipe_id, e.planned_item_id,
              e.meal_type_id, e.meal_slot_id, e.meal_type_name, e.meal_slot_name,
              e.cooked_at, e.servings, e.cooked_by_member_id, e.photo_id,
              e.completion_type, e.note, e.created_at, e.updated_at,
              r.name AS recipe_name,
              r.category AS recipe_category,
              m.name AS cooked_by_member_name
       FROM cooking_events e
       INNER JOIN recipes r ON r.id = e.recipe_id
       LEFT JOIN family_members m ON m.id = e.cooked_by_member_id
       WHERE r.name LIKE ? COLLATE NOCASE
       ORDER BY e.cooked_at DESC, e.created_at DESC`,
      [`%${normalized}%`],
    );

    return (result.values ?? []) as CookingHistoryEntry[];
  }

  /**
   * Liefert Häufigkeitsdaten je Rezept als Grundlage für spätere Statistiken.
   */
  public async getRecipeCookingStats(): Promise<RecipeCookingStat[]> {
    const db = await this.connection();
    const result = await db.query(
      `SELECT e.recipe_id,
              r.name AS recipe_name,
              COUNT(e.id) AS cooked_count,
              MAX(e.cooked_at) AS last_cooked_at
       FROM cooking_events e
       INNER JOIN recipes r ON r.id = e.recipe_id
       WHERE e.completion_type = 'cooked'
       GROUP BY e.recipe_id, r.name
       ORDER BY cooked_count DESC, last_cooked_at DESC`,
    );

    return ((result.values ?? []) as RecipeCookingStat[]).map(row => ({
      ...row,
      cooked_count: Number(row.cooked_count ?? 0),
    }));
  }

  /**
   * Liefert das letzte Kochdatum je Rezept für die Shuffle-Filterung.
   */
  public async getLatestCookedAtByRecipe(
    recipeIds: string[],
  ): Promise<Map<string, string>> {
    const uniqueIds = [...new Set(recipeIds.map(id => id.trim()))]
      .filter(id => id.length > 0);

    if (uniqueIds.length === 0) return new Map();

    const db = await this.connection();
    const placeholders = uniqueIds.map(() => '?').join(', ');

    const result = await db.query(
      `SELECT recipe_id, MAX(cooked_at) AS cooked_at
       FROM cooking_events
       WHERE recipe_id IN (${placeholders})
         AND completion_type = 'cooked'
       GROUP BY recipe_id`,
      uniqueIds,
    );

    const rows = (result.values ?? []) as LatestCookedRow[];

    return new Map(
      rows.map(row => [row.recipe_id, row.cooked_at]),
    );
  }
}
