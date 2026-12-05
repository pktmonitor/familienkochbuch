import { DatabaseService } from './database-service';

export interface CookingEventOptions {
  cookedAt?: string;
  servings?: number | null;
  cookedByMemberId?: string | null;
  photoId?: string | null;
}

export interface CookingEventUpdate {
  cookedAt: string;
  servings: number | null;
  cookedByMemberId: string | null;
}

export type CookingCompletionType = 'cooked' | 'auto_archived';

export interface CookingEvent {
  id: string;
  recipe_id: string;
  planned_item_id: string | null;
  cooked_at: string;
  servings: number | null;
  cooked_by_member_id: string | null;
  photo_id: string | null;
  completion_type: CookingCompletionType;
  created_at: string;
  updated_at: string;
}

export interface CookingHistoryEntry extends CookingEvent {
  recipe_name: string;
  cooked_by_member_name: string | null;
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
}

interface PastPlannedItemRow {
  id: string;
  recipe_id: string;
  plan_date: string;
  servings: number;
  slot: string;
  status: 'planned' | 'cooked';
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

function makeUuid(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(
    bytes,
    value => value.toString(16).padStart(2, '0'),
  ).join('');

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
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

  private async connection() {
    return this.database.getDatabase();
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
    const photoId = normalizeOptionalId(options.photoId, 'Die Foto-ID');

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT id, recipe_id, servings, status
         FROM planned_items
         WHERE id = ?`,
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

      const eventId = makeUuid();
      const now = new Date().toISOString();
      const servings = normalizeServings(options.servings, item.servings);

      await db.run(
        `INSERT INTO cooking_events
         (id, recipe_id, planned_item_id, cooked_at, servings,
          cooked_by_member_id, photo_id, completion_type,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'cooked', ?, ?)`,
        [
          eventId,
          item.recipe_id,
          item.id,
          cookedAt,
          servings,
          cookedByMemberId,
          photoId,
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
   *
   * Kochereignis und Statusänderung erfolgen gemeinsam in einer Transaktion.
   * Der eindeutige Index auf cooking_events.planned_item_id und
   * ein gezieltes ON CONFLICT verhindern doppelte Ereignisse.
   * Bereits abgeschlossene Einträge ohne Ereignis werden nachrepariert.
   *
   * todayDate verwendet das lokale Kalenderdatum der App.
   */
  public async archivePastPlannedItems(
    todayDate = getLocalDateIso(),
  ): Promise<number> {
    const cutoffDate = normalizeLocalDate(todayDate);
    const db = await this.connection();

    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT id, recipe_id, plan_date, servings, slot, status
         FROM planned_items
         WHERE plan_date < ?
           AND (
             status = 'planned'
             OR (
               status = 'cooked'
               AND NOT EXISTS (
                 SELECT 1
                 FROM cooking_events e
                 WHERE e.planned_item_id = planned_items.id
               )
             )
           )
         ORDER BY plan_date ASC, id ASC`,
        [cutoffDate],
      );

      const items = (result.values ?? []) as PastPlannedItemRow[];

      if (items.length === 0) {
        await db.commitTransaction();
        return 0;
      }

      const now = new Date().toISOString();

      for (const item of items) {
        const cookedAt = getLocalDayEndIso(item.plan_date);

        await db.run(
          `INSERT INTO cooking_events
           (id, recipe_id, planned_item_id, cooked_at, servings,
            cooked_by_member_id, photo_id, completion_type,
            created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, 'auto_archived', ?, ?)
           ON CONFLICT(planned_item_id)
           WHERE planned_item_id IS NOT NULL
           DO NOTHING`,
          [
            makeUuid(),
            item.recipe_id,
            item.id,
            cookedAt,
            normalizeServings(item.servings, null),
            now,
            now,
          ],
          false,
        );

        // Nach dem Einfügen ausdrücklich prüfen, dass ein verknüpftes
        // Historienereignis vorhanden ist. Bei einem fehlenden oder
        // falschen Datensatz wird die gesamte Transaktion zurückgerollt.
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

        if (item.status === 'planned') {
          await db.run(
            `UPDATE planned_items
             SET status = 'cooked', updated_at = ?
             WHERE id = ? AND status = 'planned'`,
            [now, item.id],
            false,
          );
        }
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
        return 'plan-not-found';
      }

      if (item.status !== 'cooked') {
        await db.commitTransaction();
        return 'not-cooked';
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

      await db.commitTransaction();
      return 'restored';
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
    const photoId = normalizeOptionalId(options.photoId, 'Die Foto-ID');

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO cooking_events
       (id, recipe_id, planned_item_id, cooked_at, servings,
        cooked_by_member_id, photo_id, completion_type,
        created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, 'cooked', ?, ?)`,
      [
        id,
        recipeId.trim(),
        cookedAt,
        servings,
        cookedByMemberId,
        photoId,
        now,
        now,
      ],
    );

    return id;
  }

  /**
   * Korrigiert Datum, Portionen und kochende Person.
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

      await db.run(
        `UPDATE cooking_events
         SET cooked_at = ?, servings = ?, cooked_by_member_id = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          cookedAt,
          servings,
          cookedByMemberId,
          new Date().toISOString(),
          eventId,
        ],
        false,
      );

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
        return false;
      }

      if (event.planned_item_id !== null) {
        throw new Error(
          'Dieses Ereignis ist noch mit einem Planeintrag verknüpft. ' +
          'Nutze stattdessen die Rückgängig-Funktion des Wochenplans.',
        );
      }

      await db.run(
        `DELETE FROM cooking_events
         WHERE id = ? AND planned_item_id IS NULL`,
        [eventId],
        false,
      );

      await db.commitTransaction();
      return true;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Liefert die jüngsten Kochereignisse mit Rezept- und Personennamen.
   */
  public async getRecentHistory(
    limit = 100,
  ): Promise<CookingHistoryEntry[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error('Das Historienlimit muss zwischen 1 und 500 liegen.');
    }

    const db = await this.connection();

    const result = await db.query(
      `SELECT e.id, e.recipe_id, e.planned_item_id, e.cooked_at,
              e.servings, e.cooked_by_member_id, e.photo_id,
              e.completion_type, e.created_at, e.updated_at,
              r.name AS recipe_name,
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
