import { DatabaseService } from './database-service';
import {
  MEAL_TYPE_IDS,
  resolveLegacyDinnerSlotId,
} from './meal-config-types';
import type { ShuffleProposalKey } from './shuffle-service';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export type PlanSlot = string;
export type PlannedItemStatus = 'planned' | 'cooked';
export type PlannedItemCompletionType = 'cooked' | 'auto_archived';

export interface PlannedMenuItemInput {
  slot: PlanSlot;
  mealTypeId?: string;
  mealSlotId?: string;
  recipeId: string;
  servings: number;
  memberIds: string[];
}

export interface PlannedItem {
  id: string;
  plan_id: string;
  plan_date: string;
  meal_type_id: string;
  meal_slot_id: string;
  slot: PlanSlot;
  recipe_id: string;
  servings: number;
  status: PlannedItemStatus;
  completion_type: PlannedItemCompletionType | null;
  attendees: string[];
  created_at: string;
  updated_at: string;
}

export interface WeeklyPlanDay {
  id: string;
  plan_date: string;
  attendees: string[];
  planned_items: PlannedItem[];
  shuffleConfirmedProposalKey: ShuffleProposalKey | null;
}

export interface WeeklyPlan {
  id: string;
  week_start_date: string;
  created_at: string;
  updated_at: string;
  days: WeeklyPlanDay[];
}

interface WeeklyPlanRow {
  id: string;
  week_start_date: string;
  created_at: string;
  updated_at: string;
}

interface WeeklyPlanDayRow {
  id: string;
  plan_id: string;
  plan_date: string;
}

interface AttendeeRow {
  plan_day_id: string;
  member_id: string;
}

interface PlannedItemAttendeeRow {
  planned_item_id: string;
  member_id: string;
}

interface ShuffleConfirmationRow {
  plan_day_id: string;
  proposal_key: ShuffleProposalKey;
}

export {};

function parseIsoDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Das Datum muss im Format YYYY-MM-DD angegeben werden.');
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Das angegebene Kalenderdatum ist ungültig.');
  }

  return date;
}

function assertMonday(value: string): Date {
  const date = parseIsoDate(value);

  if (date.getUTCDay() !== 1) {
    throw new Error('Der Wochenplan muss mit einem Montag beginnen.');
  }

  return date;
}

function addDays(date: Date, count: number): string {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + count);
  return next.toISOString().slice(0, 10);
}

const SLOT_ORDER_SQL =
  "CASE slot WHEN 'soup' THEN 0 WHEN 'main' THEN 1 WHEN 'side' THEN 2 ELSE 3 END";

export class WeeklyPlanRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  /**
   * Erstellt eine Woche mit sieben Tagen.
   * Beim erstmaligen Anlegen werden alle vorhandenen Familienmitglieder
   * für jeden Tag als Teilnehmer eingetragen.
   */
  public async getOrCreateWeek(weekStartDate: string): Promise<string> {
    const monday = assertMonday(weekStartDate);
    const db = await this.connection();

    await db.beginTransaction();

    try {
      const existing = await db.query(
        `SELECT id FROM weekly_plans WHERE week_start_date = ?`,
        [weekStartDate],
      );

      const existingId = (existing.values ?? [])[0] as
        { id: string } | undefined;

      if (existingId) {
        await db.commitTransaction();
        return existingId.id;
      }

      const planId = makeUuid();
      const now = new Date().toISOString();

      await db.run(
        `INSERT INTO weekly_plans
         (id, week_start_date, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
        [planId, weekStartDate, now, now],
       false);

      const memberResult = await db.query(
        `SELECT id FROM family_members ORDER BY name COLLATE NOCASE ASC`,
      );
      const members = (memberResult.values ?? []) as { id: string }[];

      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        const planDate = addDays(monday, dayIndex);
        const planDayId = makeUuid();

        await db.run(
          `INSERT INTO weekly_plan_days (id, plan_id, plan_date)
           VALUES (?, ?, ?)`,
          [planDayId, planId, planDate],
         false);

        for (const member of members) {
          await db.run(
            `INSERT INTO weekly_plan_attendees
             (id, plan_day_id, member_id)
             VALUES (?, ?, ?)`,
            [makeUuid(), planDayId, member.id],
           false);
        }
      }

      await this.syncTracking.recordWeeklyPlanSnapshot(db, planId);
      await db.commitTransaction();
      return planId;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async getWeek(weekStartDate: string): Promise<WeeklyPlan | null> {
    assertMonday(weekStartDate);
    const db = await this.connection();

    const planResult = await db.query(
      `SELECT id, week_start_date, created_at, updated_at
       FROM weekly_plans
       WHERE week_start_date = ?`,
      [weekStartDate],
    );

    const plan = (planResult.values ?? [])[0] as
      WeeklyPlanRow | undefined;

    if (!plan) return null;

    const dayResult = await db.query(
      `SELECT id, plan_id, plan_date
       FROM weekly_plan_days
       WHERE plan_id = ?
       ORDER BY plan_date ASC`,
      [plan.id],
    );

    const days = (dayResult.values ?? []) as WeeklyPlanDayRow[];

    const attendeeResult = await db.query(
      `SELECT a.plan_day_id, a.member_id
       FROM weekly_plan_attendees a
       INNER JOIN weekly_plan_days d ON d.id = a.plan_day_id
       WHERE d.plan_id = ?
       ORDER BY d.plan_date, a.member_id`,
      [plan.id],
    );

    const attendees = (attendeeResult.values ?? []) as AttendeeRow[];

    const itemResult = await db.query(
      `SELECT i.id, i.plan_id, i.plan_date,
              i.meal_type_id, i.meal_slot_id,
              i.slot, i.recipe_id,
              i.servings, i.status,
              e.completion_type AS completion_type,
              i.created_at, i.updated_at
       FROM planned_items i
       LEFT JOIN cooking_events e ON e.planned_item_id = i.id
       WHERE i.plan_id = ?
       ORDER BY i.plan_date ASC, ${SLOT_ORDER_SQL}`,
      [plan.id],
    );

    const items = (itemResult.values ?? []) as Array<
      PlannedItem & { meal_type_id?: string | null; meal_slot_id?: string | null }
    >;

    const itemAttendeeResult = await db.query(
      `SELECT a.planned_item_id, a.member_id
       FROM planned_item_attendees a
       INNER JOIN planned_items i ON i.id = a.planned_item_id
       WHERE i.plan_id = ?
       ORDER BY a.planned_item_id, a.member_id`,
      [plan.id],
    );
    const itemAttendees = (itemAttendeeResult.values ?? []) as
      PlannedItemAttendeeRow[];

    const confirmationResult = await db.query(
      `SELECT c.plan_day_id, c.proposal_key
       FROM weekly_shuffle_confirmations c
       INNER JOIN weekly_plan_days d ON d.id = c.plan_day_id
       WHERE d.plan_id = ?`,
      [plan.id],
    );
    const confirmations = (confirmationResult.values ?? []) as
      ShuffleConfirmationRow[];

    const mappedItems: PlannedItem[] = items.map(item => ({
      ...item,
      meal_type_id: item.meal_type_id || MEAL_TYPE_IDS.dinner,
      meal_slot_id: item.meal_slot_id || resolveLegacyDinnerSlotId(item.slot),
      attendees: itemAttendees
        .filter(attendee => attendee.planned_item_id === item.id)
        .map(attendee => attendee.member_id),
    }));

    const mappedDays: WeeklyPlanDay[] = days.map(day => ({
      id: day.id,
      plan_date: day.plan_date,
      attendees: attendees
        .filter(attendee => attendee.plan_day_id === day.id)
        .map(attendee => attendee.member_id),
      planned_items: mappedItems.filter(item => item.plan_date === day.plan_date),
      shuffleConfirmedProposalKey:
        confirmations.find(item => item.plan_day_id === day.id)?.proposal_key ?? null,
    }));

    return {
      id: plan.id,
      week_start_date: plan.week_start_date,
      created_at: plan.created_at,
      updated_at: plan.updated_at,
      days: mappedDays,
    };
  }

  /**
   * Ersetzt ausschließlich die Teilnehmerauswahl eines bestimmten Tages.
   */
  public async setDayAttendees(
    planId: string,
    planDate: string,
    memberIds: string[],
  ): Promise<void> {
    parseIsoDate(planDate);
    const uniqueMemberIds = [...new Set(memberIds)];

    if (uniqueMemberIds.some(id => !id.trim())) {
      throw new Error('Die Teilnehmerliste enthält eine ungültige Personen-ID.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const dayResult = await db.query(
        `SELECT id FROM weekly_plan_days
         WHERE plan_id = ? AND plan_date = ?`,
        [planId, planDate],
      );

      const day = (dayResult.values ?? [])[0] as
        { id: string } | undefined;

      if (!day) {
        throw new Error('Der ausgewählte Tag gehört nicht zu diesem Wochenplan.');
      }

      await db.run(
        `DELETE FROM weekly_plan_attendees WHERE plan_day_id = ?`,
        [day.id],
       false);

      for (const memberId of uniqueMemberIds) {
        await db.run(
          `INSERT INTO weekly_plan_attendees
           (id, plan_day_id, member_id)
           VALUES (?, ?, ?)`,
          [makeUuid(), day.id, memberId],
         false);
      }

      await db.run(
        `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), planId],
       false);

      await this.syncTracking.recordWeeklyPlanSnapshot(db, planId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  /**
   * Legt einen Planeintrag an oder aktualisiert den aktiven Eintrag
   * desselben Datums und Slots. Gekochte Einträge bleiben erhalten.
   */
  public async savePlannedItem(
    planId: string,
    planDate: string,
    slot: PlanSlot,
    recipeId: string,
    servings: number,
    memberIds: string[] = [],
    mealContext?: { mealTypeId?: string; mealSlotId?: string },
  ): Promise<string> {
    parseIsoDate(planDate);

    const cleanSlot = slot.trim();
    if (!cleanSlot) {
      throw new Error('Der ausgewählte Planplatz ist ungültig.');
    }

    if (!mealContext?.mealSlotId && !['soup', 'main', 'side'].includes(cleanSlot)) {
      throw new Error('Der ausgewählte Planplatz ist ungültig.');
    }

    const mealTypeId = mealContext?.mealTypeId?.trim() || MEAL_TYPE_IDS.dinner;
    const mealSlotId = mealContext?.mealSlotId?.trim() || resolveLegacyDinnerSlotId(cleanSlot);

    if (!Number.isFinite(servings) || servings <= 0) {
      throw new Error('Die Portionszahl muss größer als null sein.');
    }

    if (!recipeId.trim()) {
      throw new Error('Es muss ein Rezept ausgewählt werden.');
    }

    const uniqueMemberIds = [...new Set(memberIds)];
    if (uniqueMemberIds.some(id => !id.trim())) {
      throw new Error('Die Teilnehmerliste enthält eine ungültige Personen-ID.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const planResult = await db.query(
        `SELECT week_start_date FROM weekly_plans WHERE id = ?`,
        [planId],
      );

      const plan = (planResult.values ?? [])[0] as
        { week_start_date: string } | undefined;

      if (!plan) {
        throw new Error('Der Wochenplan wurde nicht gefunden.');
      }

      const monday = assertMonday(plan.week_start_date);
      const firstDay = plan.week_start_date;
      const lastDay = addDays(monday, 6);

      if (planDate < firstDay || planDate > lastDay) {
        throw new Error('Das Datum liegt außerhalb dieser Planungswoche.');
      }

      const existingResult = await db.query(
        `SELECT id FROM planned_items
         WHERE plan_date = ? AND meal_slot_id = ? AND status = 'planned'
         LIMIT 1`,
        [planDate, mealSlotId],
      );

      const existing = (existingResult.values ?? [])[0] as
        { id: string } | undefined;

      const now = new Date().toISOString();
      let itemId: string;

      if (existing) {
        itemId = existing.id;

        await db.run(
          `UPDATE planned_items
           SET plan_id = ?, meal_type_id = ?, meal_slot_id = ?, slot = ?,
               recipe_id = ?, servings = ?, updated_at = ?
           WHERE id = ?`,
          [planId, mealTypeId, mealSlotId, cleanSlot, recipeId, servings, now, itemId],
         false);
      } else {
        itemId = makeUuid();

        await db.run(
          `INSERT INTO planned_items
           (id, plan_id, plan_date, meal_type_id, meal_slot_id, slot, recipe_id, servings,
            status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)`,
          [itemId, planId, planDate, mealTypeId, mealSlotId, cleanSlot, recipeId, servings, now, now],
         false);
      }

      // Die Teilnehmer eines Gerichts werden unabhängig von den
      // Tages-Teilnehmern innerhalb derselben Transaktion ersetzt.
      await db.run(
        `DELETE FROM planned_item_attendees WHERE planned_item_id = ?`,
        [itemId],
        false,
      );

      for (const memberId of uniqueMemberIds) {
        await db.run(
          `INSERT INTO planned_item_attendees
           (id, planned_item_id, member_id)
           VALUES (?, ?, ?)`,
          [makeUuid(), itemId, memberId],
          false,
        );
      }

      await db.run(
        `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
        [now, planId],
        false,
      );

      await this.syncTracking.recordPlannedItemSnapshot(db, itemId);
      await db.commitTransaction();
      return itemId;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }


  /**
   * Speichert mehrere Gerichte eines Tages atomar.
   * Wenn replaceExistingPlanned gesetzt ist, werden zuvor alle noch nicht
   * gekochten Planeinträge dieses Tages gelöscht (z. B. beim erneuten Shuffeln).
   * Bereits gekochte Einträge bleiben stets unverändert erhalten.
   */
  public async saveDayMenu(
    planId: string,
    planDate: string,
    items: PlannedMenuItemInput[],
    confirmedProposalKey?: ShuffleProposalKey,
    replaceExistingPlanned = false,
  ): Promise<Partial<Record<string, string>>> {
    parseIsoDate(planDate);

    if (!planId.trim()) {
      throw new Error('Die Wochenplan-ID darf nicht leer sein.');
    }

    if (items.length === 0) {
      throw new Error('Es muss mindestens ein Gericht übernommen werden.');
    }

    if (
      confirmedProposalKey !== undefined &&
      !['A', 'B', 'C'].includes(confirmedProposalKey)
    ) {
      throw new Error('Der bestätigte Shuffle-Vorschlag ist ungültig.');
    }

    const seenSlotIds = new Set<string>();

    const normalizedItems = items.map(item => {
      const cleanSlot = item.slot.trim();
      if (!cleanSlot || (!item.mealSlotId && !['soup', 'main', 'side'].includes(cleanSlot))) {
        throw new Error('Der ausgewählte Planplatz ist ungültig.');
      }

      const mealTypeId = item.mealTypeId?.trim() || MEAL_TYPE_IDS.dinner;
      const mealSlotId = item.mealSlotId?.trim() || resolveLegacyDinnerSlotId(cleanSlot);

      if (seenSlotIds.has(mealSlotId)) {
        throw new Error('Ein Planplatz darf nur einmal übernommen werden.');
      }
      seenSlotIds.add(mealSlotId);

      const recipeId = item.recipeId.trim();
      if (!recipeId) {
        throw new Error('Es muss ein Rezept ausgewählt werden.');
      }

      if (!Number.isFinite(item.servings) || item.servings <= 0) {
        throw new Error('Die Portionszahl muss größer als null sein.');
      }

      const memberIds = [...new Set(item.memberIds)];
      if (memberIds.some(id => !id.trim())) {
        throw new Error(
          'Die Teilnehmerliste enthält eine ungültige Personen-ID.',
        );
      }

      return {
        slot: cleanSlot,
        mealTypeId,
        mealSlotId,
        recipeId,
        servings: item.servings,
        memberIds,
      };
    });

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const planResult = await db.query(
        `SELECT week_start_date FROM weekly_plans WHERE id = ?`,
        [planId],
      );

      const plan = (planResult.values ?? [])[0] as
        { week_start_date: string } | undefined;

      if (!plan) {
        throw new Error('Der Wochenplan wurde nicht gefunden.');
      }

      const monday = assertMonday(plan.week_start_date);
      const lastDay = addDays(monday, 6);

      if (planDate < plan.week_start_date || planDate > lastDay) {
        throw new Error('Das Datum liegt außerhalb dieser Planungswoche.');
      }

      const dayResult = await db.query(
        `SELECT id FROM weekly_plan_days
         WHERE plan_id = ? AND plan_date = ?`,
        [planId, planDate],
      );

      const day = (dayResult.values ?? [])[0] as
        { id: string } | undefined;

      if (!day) {
        throw new Error(
          'Der ausgewählte Tag gehört nicht zu diesem Wochenplan.',
        );
      }

      let replacedIds: string[] = [];
      if (replaceExistingPlanned) {
        replacedIds = await this.syncTracking.findPlannedItemIdsForDate(db, planDate);
        await db.run(
          `DELETE FROM planned_items
           WHERE plan_date = ? AND status = 'planned'`,
          [planDate],
          false,
        );
        for (const deletedId of replacedIds) {
          await this.syncTracking.recordPlannedItemDelete(db, deletedId);
        }
      }

      const now = new Date().toISOString();
      const savedItems: Partial<Record<string, string>> = {};

      for (const item of normalizedItems) {
        const existingResult = await db.query(
          `SELECT id FROM planned_items
           WHERE plan_date = ? AND meal_slot_id = ? AND status = 'planned'
           LIMIT 1`,
          [planDate, item.mealSlotId],
        );

        const existing = (existingResult.values ?? [])[0] as
          { id: string } | undefined;

        let itemId: string;

        if (existing) {
          itemId = existing.id;

          await db.run(
            `UPDATE planned_items
             SET meal_type_id = ?, meal_slot_id = ?, slot = ?, recipe_id = ?, servings = ?, updated_at = ?
             WHERE id = ? AND status = 'planned'`,
            [item.mealTypeId, item.mealSlotId, item.slot, item.recipeId, item.servings, now, itemId],
            false,
          );
        } else {
          itemId = makeUuid();

          await db.run(
            `INSERT INTO planned_items
             (id, plan_id, plan_date, meal_type_id, meal_slot_id, slot, recipe_id, servings,
              status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)`,
            [
              itemId,
              planId,
              planDate,
              item.mealTypeId,
              item.mealSlotId,
              item.slot,
              item.recipeId,
              item.servings,
              now,
              now,
            ],
            false,
          );
        }

        // Teilnehmer je Gericht unabhängig vom Tagesplan ersetzen.
        await db.run(
          `DELETE FROM planned_item_attendees WHERE planned_item_id = ?`,
          [itemId],
          false,
        );

        for (const memberId of item.memberIds) {
          await db.run(
            `INSERT INTO planned_item_attendees
             (id, planned_item_id, member_id)
             VALUES (?, ?, ?)`,
            [makeUuid(), itemId, memberId],
            false,
          );
        }

        const usesLegacyOnlyKey = !items.some(i => i.mealSlotId);
        savedItems[usesLegacyOnlyKey ? item.slot : item.mealSlotId] = itemId;
      }

      if (confirmedProposalKey !== undefined) {
        await db.run(
          `INSERT INTO weekly_shuffle_confirmations
           (plan_day_id, proposal_key, confirmed_at)
           VALUES (?, ?, ?)
           ON CONFLICT(plan_day_id) DO UPDATE SET
             proposal_key = excluded.proposal_key,
             confirmed_at = excluded.confirmed_at`,
          [day.id, confirmedProposalKey, now],
          false,
        );
      }

      await db.run(
        `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
        [now, planId],
        false,
      );

      for (const savedId of Object.values(savedItems)) {
        if (savedId) {
          await this.syncTracking.recordPlannedItemSnapshot(db, savedId);
        }
      }
      if (confirmedProposalKey !== undefined) {
        await this.syncTracking.recordWeeklyPlanSnapshot(db, planId);
      }

      await db.commitTransaction();
      return savedItems;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async removePlannedItem(itemId: string): Promise<void> {
    const db = await this.connection();
    await db.beginTransaction();

    try {
      const result = await db.query(
        `SELECT plan_id FROM planned_items WHERE id = ?`,
        [itemId],
      );

      const item = (result.values ?? [])[0] as
        { plan_id: string } | undefined;

      if (item) {
        await db.run(
          `DELETE FROM planned_items WHERE id = ?`,
          [itemId],
         false);

        await db.run(
          `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
          [new Date().toISOString(), item.plan_id],
         false);

        await this.syncTracking.recordPlannedItemDelete(db, itemId);
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
