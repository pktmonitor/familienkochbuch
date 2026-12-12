import { DatabaseService } from './database-service';
import {
  MEAL_TYPE_IDS,
  resolveLegacyDinnerSlotId,
} from './meal-config-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';
import { WeeklyPlanRepository, type PlanSlot } from './weekly-plan-repository';

export interface WeekTemplateItem {
  id: string;
  template_id: string;
  day_offset: number;
  meal_type_id: string;
  meal_slot_id: string;
  slot: PlanSlot;
  recipe_id: string;
  servings: number;
  recipe_name?: string;
}

export interface WeekTemplate {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  items: WeekTemplateItem[];
}

export interface WeekPlanTransferEntry {
  dayOffset: number;
  targetDate: string;
  mealTypeId: string;
  mealSlotId: string;
  slot: PlanSlot;
  recipeId: string;
  recipeName: string;
  servings: number;
}

export interface WeekPlanConflict {
  dayOffset: number;
  targetDate: string;
  mealTypeId: string;
  mealSlotId: string;
  slot: PlanSlot;
  incomingRecipeId: string;
  incomingRecipeName: string;
  incomingServings: number;
  existingRecipeId: string;
  existingRecipeName: string;
  existingServings: number;
  existingStatus: 'planned' | 'cooked';
}

export interface WeekApplyPreview {
  sourceKind: 'week-copy' | 'template';
  sourceLabel: string;
  targetWeekStartDate: string;
  entries: WeekPlanTransferEntry[];
  conflicts: WeekPlanConflict[];
  plannedConflictCount: number;
  cookedConflictCount: number;
  skippedMissingRecipeCount: number;
  skippedInactiveMealCount?: number;
}

export type WeekConflictStrategy = 'fill-empty' | 'overwrite-planned';

export interface WeekApplyResult {
  appliedCount: number;
  skippedConflictCount: number;
  skippedCookedCount: number;
}

interface WeekTemplateRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface WeekTemplateItemRow {
  id: string;
  template_id: string;
  day_offset: number;
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  slot: PlanSlot;
  recipe_id: string;
  servings: number;
  recipe_name?: string;
}

interface SourcePlannedRow {
  plan_date: string;
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  slot: PlanSlot;
  recipe_id: string;
  servings: number;
  recipe_name: string;
}

interface TargetItemRow {
  id: string;
  plan_date: string;
  meal_type_id?: string | null;
  meal_slot_id?: string | null;
  slot: PlanSlot;
  recipe_id: string;
  servings: number;
  status: 'planned' | 'cooked';
  recipe_name: string;
}



function parseIsoMonday(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Das Wochenstart-Datum muss im Format YYYY-MM-DD angegeben werden.');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    date.getUTCDay() !== 1
  ) {
    throw new Error('Der Wochenstart muss ein gültiger Montag sein.');
  }
  return date;
}

function addDaysUtc(monday: Date, offset: number): string {
  const next = new Date(monday.getTime());
  next.setUTCDate(next.getUTCDate() + offset);
  return next.toISOString().slice(0, 10);
}

function diffDaysUtc(monday: Date, targetDateIso: string): number {
  const target = new Date(`${targetDateIso}T00:00:00.000Z`);
  return Math.round((target.getTime() - monday.getTime()) / 86_400_000);
}

const SLOT_ORDER: Record<PlanSlot, number> = {
  soup: 0,
  main: 1,
  side: 2,
};

function normalizeTemplateName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Bitte gib einen Namen für die Wochenvorlage ein.');
  }
  if (trimmed.length > 80) {
    throw new Error('Der Name der Wochenvorlage darf höchstens 80 Zeichen lang sein.');
  }
  return trimmed;
}

export class WeeklyTemplateRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly weeklyPlanRepository = new WeeklyPlanRepository();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  public async listTemplates(): Promise<WeekTemplate[]> {
    const db = await this.connection();

    const [tplResult, itemResult] = await Promise.all([
      db.query(
        `SELECT id, name, created_at, updated_at
         FROM week_templates
         ORDER BY updated_at DESC, name COLLATE NOCASE ASC`,
      ),
      db.query(
        `SELECT i.id, i.template_id, i.day_offset,
                i.meal_type_id, i.meal_slot_id,
                i.slot, i.recipe_id,
                i.servings, r.name AS recipe_name
         FROM week_template_items i
         LEFT JOIN recipes r ON r.id = i.recipe_id
         ORDER BY i.day_offset ASC`,
      ),
    ]);

    const templates = (tplResult.values ?? []) as WeekTemplateRow[];
    const items = (itemResult.values ?? []) as WeekTemplateItemRow[];

    return templates.map(tpl => ({
      ...tpl,
      items: items
        .filter(item => item.template_id === tpl.id)
        .sort(
          (a, b) =>
            Number(a.day_offset) - Number(b.day_offset) ||
            (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9),
        )
        .map(item => ({
          ...item,
          meal_type_id: item.meal_type_id || MEAL_TYPE_IDS.dinner,
          meal_slot_id: item.meal_slot_id || resolveLegacyDinnerSlotId(item.slot),
          day_offset: Number(item.day_offset),
          servings: Number(item.servings),
        })),
    }));
  }

  /**
   * Speichert eine bestehende Woche als benannte Wochenvorlage.
   * Übernimmt ausschließlich geplante Mahlzeiten (status = 'planned'),
   * niemals bereits gekochte oder archivierte Einträge.
   */
  public async saveTemplateFromWeek(
    weekStartDate: string,
    name: string,
  ): Promise<WeekTemplate> {
    const monday = parseIsoMonday(weekStartDate);
    const normalizedName = normalizeTemplateName(name);
    const db = await this.connection();

    const sourceResult = await db.query(
      `SELECT i.plan_date, i.meal_type_id, i.meal_slot_id, i.slot, i.recipe_id, i.servings, r.name AS recipe_name
       FROM planned_items i
       INNER JOIN weekly_plans p ON p.id = i.plan_id
       INNER JOIN recipes r ON r.id = i.recipe_id
       WHERE p.week_start_date = ?
         AND i.status = 'planned'
       ORDER BY i.plan_date ASC`,
      [weekStartDate],
    );

    const rows = (sourceResult.values ?? []) as SourcePlannedRow[];
    if (rows.length === 0) {
      throw new Error(
        'In dieser Woche gibt es keine geplanten Mahlzeiten, die als Vorlage gespeichert werden könnten.',
      );
    }

    const templateId = makeUuid();
    const now = new Date().toISOString();
    const savedItems: WeekTemplateItem[] = [];

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO week_templates (id, name, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
        [templateId, normalizedName, now, now],
        false,
      );

      for (const row of rows) {
        const dayOffset = diffDaysUtc(monday, row.plan_date);
        if (dayOffset < 0 || dayOffset > 6) continue;

        const itemId = makeUuid();
        const servings = Number(row.servings);
        const mealTypeId = row.meal_type_id || MEAL_TYPE_IDS.dinner;
        const mealSlotId = row.meal_slot_id || resolveLegacyDinnerSlotId(row.slot);

        await db.run(
          `INSERT INTO week_template_items
           (id, template_id, day_offset, meal_type_id, meal_slot_id, slot, recipe_id, servings)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, templateId, dayOffset, mealTypeId, mealSlotId, row.slot, row.recipe_id, servings],
          false,
        );

        savedItems.push({
          id: itemId,
          template_id: templateId,
          day_offset: dayOffset,
          meal_type_id: mealTypeId,
          meal_slot_id: mealSlotId,
          slot: row.slot,
          recipe_id: row.recipe_id,
          servings,
          recipe_name: row.recipe_name,
        });
      }

      if (savedItems.length === 0) {
        throw new Error(
          'In dieser Woche konnten keine gültigen geplanten Mahlzeiten übernommen werden.',
        );
      }

      await this.syncTracking.recordWeekTemplateSnapshot(db, templateId);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    savedItems.sort(
      (a, b) =>
        a.day_offset - b.day_offset ||
        (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9),
    );

    return {
      id: templateId,
      name: normalizedName,
      created_at: now,
      updated_at: now,
      items: savedItems,
    };
  }

  public async renameTemplate(templateId: string, name: string): Promise<void> {
    if (!templateId.trim()) {
      throw new Error('Die Vorlagen-ID darf nicht leer sein.');
    }
    const normalizedName = normalizeTemplateName(name);
    const db = await this.connection();
    const res = await db.run(
      `UPDATE week_templates SET name = ?, updated_at = ? WHERE id = ?`,
      [normalizedName, new Date().toISOString(), templateId],
    );
    if ((res.changes?.changes ?? 0) === 0) {
      throw new Error('Die ausgewählte Wochenvorlage wurde nicht gefunden.');
    }
    await this.syncTracking.recordWeekTemplateSnapshot(db, templateId);
  }

  public async deleteTemplate(templateId: string): Promise<void> {
    if (!templateId.trim()) {
      throw new Error('Die Vorlagen-ID darf nicht leer sein.');
    }
    const db = await this.connection();
    await db.run(`DELETE FROM week_templates WHERE id = ?`, [templateId]);
    await this.syncTracking.recordWeekTemplateDelete(db, templateId);
  }

  /**
   * Analysiert das Kopieren einer bestehenden Woche in eine Zielwoche.
   * Berücksichtigt ausschließlich geplante Mahlzeiten (status = 'planned')
   * und prüft Konflikte in der Zielwoche vorab.
   */
  public async analyzeWeekCopy(
    sourceWeekStartDate: string,
    targetWeekStartDate: string,
  ): Promise<WeekApplyPreview> {
    const sourceMonday = parseIsoMonday(sourceWeekStartDate);
    const targetMonday = parseIsoMonday(targetWeekStartDate);

    if (sourceWeekStartDate === targetWeekStartDate) {
      throw new Error('Quellwoche und Zielwoche dürfen nicht identisch sein.');
    }

    const db = await this.connection();
    const sourceResult = await db.query(
      `SELECT i.plan_date, i.meal_type_id, i.meal_slot_id, i.slot, i.recipe_id, i.servings, r.name AS recipe_name
       FROM planned_items i
       INNER JOIN weekly_plans p ON p.id = i.plan_id
       INNER JOIN recipes r ON r.id = i.recipe_id
       WHERE p.week_start_date = ?
         AND i.status = 'planned'
       ORDER BY i.plan_date ASC`,
      [sourceWeekStartDate],
    );

    const rows = (sourceResult.values ?? []) as SourcePlannedRow[];
    if (rows.length === 0) {
      throw new Error(
        'Die ausgewählte Quellwoche enthält keine geplanten Mahlzeiten zum Kopieren.',
      );
    }

    const incomingEntries: WeekPlanTransferEntry[] = [];
    for (const row of rows) {
      const dayOffset = diffDaysUtc(sourceMonday, row.plan_date);
      if (dayOffset < 0 || dayOffset > 6) continue;
      incomingEntries.push({
        dayOffset,
        targetDate: addDaysUtc(targetMonday, dayOffset),
        mealTypeId: row.meal_type_id || MEAL_TYPE_IDS.dinner,
        mealSlotId: row.meal_slot_id || resolveLegacyDinnerSlotId(row.slot),
        slot: row.slot,
        recipeId: row.recipe_id,
        recipeName: row.recipe_name,
        servings: Number(row.servings),
      });
    }

    const formattedSource = new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(sourceMonday);

    return this.buildApplyPreview(
      'week-copy',
      `Woche ab ${formattedSource}`,
      targetWeekStartDate,
      incomingEntries,
      0,
    );
  }

  /**
   * Analysiert die Übernahme einer gespeicherten Vorlage in eine Zielwoche.
   */
  public async analyzeTemplateApply(
    templateId: string,
    targetWeekStartDate: string,
  ): Promise<WeekApplyPreview> {
    if (!templateId.trim()) {
      throw new Error('Es muss eine Wochenvorlage ausgewählt werden.');
    }
    const targetMonday = parseIsoMonday(targetWeekStartDate);
    const db = await this.connection();

    const tplRes = await db.query(
      `SELECT id, name FROM week_templates WHERE id = ?`,
      [templateId],
    );
    const tpl = (tplRes.values ?? [])[0] as { id: string; name: string } | undefined;
    if (!tpl) {
      throw new Error('Die ausgewählte Wochenvorlage wurde nicht gefunden.');
    }

    const itemsRes = await db.query(
      `SELECT i.day_offset, i.meal_type_id, i.meal_slot_id, i.slot, i.recipe_id, i.servings, r.name AS recipe_name
       FROM week_template_items i
       LEFT JOIN recipes r ON r.id = i.recipe_id
       WHERE i.template_id = ?
       ORDER BY i.day_offset ASC`,
      [templateId],
    );

    const rows = (itemsRes.values ?? []) as Array<{
      day_offset: number;
      meal_type_id?: string | null;
      meal_slot_id?: string | null;
      slot: PlanSlot;
      recipe_id: string;
      servings: number;
      recipe_name: string | null;
    }>;

    let skippedMissingRecipeCount = 0;
    const incomingEntries: WeekPlanTransferEntry[] = [];

    for (const row of rows) {
      if (!row.recipe_name) {
        skippedMissingRecipeCount += 1;
        continue;
      }
      const dayOffset = Number(row.day_offset);
      incomingEntries.push({
        dayOffset,
        targetDate: addDaysUtc(targetMonday, dayOffset),
        mealTypeId: row.meal_type_id || MEAL_TYPE_IDS.dinner,
        mealSlotId: row.meal_slot_id || resolveLegacyDinnerSlotId(row.slot),
        slot: row.slot,
        recipeId: row.recipe_id,
        recipeName: row.recipe_name,
        servings: Number(row.servings),
      });
    }

    if (incomingEntries.length === 0) {
      throw new Error('Diese Vorlage enthält keine verfügbaren Rezepte mehr.');
    }

    return this.buildApplyPreview(
      'template',
      `Vorlage „${tpl.name}“`,
      targetWeekStartDate,
      incomingEntries,
      skippedMissingRecipeCount,
    );
  }

  private async buildApplyPreview(
    sourceKind: 'week-copy' | 'template',
    sourceLabel: string,
    targetWeekStartDate: string,
    entries: WeekPlanTransferEntry[],
    skippedMissingRecipeCount: number,
  ): Promise<WeekApplyPreview> {
    const db = await this.connection();

    // Prüfen, ob aktive Mahlzeitenstruktur vorliegt: deaktivierte Mahlzeiten/Gerichtsfelder werden nicht in aktive Ziele eingetragen.
    const activeStructureRes = await db.query(
      `SELECT ms.id AS meal_slot_id, ms.meal_type_id
       FROM meal_slots ms
       INNER JOIN meal_types mt ON mt.id = ms.meal_type_id
       WHERE mt.archived_at IS NULL
         AND mt.is_active = 1
         AND ms.archived_at IS NULL
         AND ms.is_active = 1`,
    );
    const activeSlotRows = (activeStructureRes.values ?? []) as Array<{
      meal_slot_id: string;
      meal_type_id: string;
    }>;
    const hasConfiguredSlots = activeSlotRows.length > 0;
    const activeSlotIds = new Set(activeSlotRows.map(r => r.meal_slot_id));

    let skippedInactiveMealCount = 0;
    const filteredEntries = hasConfiguredSlots
      ? entries.filter(entry => {
          const isActive = activeSlotIds.has(entry.mealSlotId);
          if (!isActive) skippedInactiveMealCount += 1;
          return isActive;
        })
      : entries;

    const targetRes = await db.query(
      `SELECT i.id, i.plan_date, i.meal_type_id, i.meal_slot_id, i.slot, i.recipe_id, i.servings, i.status,
              r.name AS recipe_name
       FROM planned_items i
       INNER JOIN weekly_plans p ON p.id = i.plan_id
       LEFT JOIN recipes r ON r.id = i.recipe_id
       WHERE p.week_start_date = ?`,
      [targetWeekStartDate],
    );

    const existingRows = (targetRes.values ?? []) as TargetItemRow[];
    // Bei gleichem Datum+Slot hat 'planned' Vorrang für die Konfliktprüfung;
    // falls nur 'cooked' vorliegt, bleibt der bereits gekochte Eintrag geschützt.
    const existingBySlot = new Map<string, TargetItemRow>();
    for (const row of existingRows) {
      const slotId = row.meal_slot_id || resolveLegacyDinnerSlotId(row.slot);
      const key = `${row.plan_date}_${slotId}`;
      const current = existingBySlot.get(key);
      if (!current || row.status === 'planned') {
        existingBySlot.set(key, row);
      }
    }

    const sortedEntries = [...filteredEntries].sort(
      (a, b) =>
        a.dayOffset - b.dayOffset ||
        (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9),
    );

    const conflicts: WeekPlanConflict[] = [];
    for (const entry of sortedEntries) {
      const existing = existingBySlot.get(`${entry.targetDate}_${entry.mealSlotId}`);
      if (!existing) continue;

      conflicts.push({
        dayOffset: entry.dayOffset,
        targetDate: entry.targetDate,
        mealTypeId: entry.mealTypeId,
        mealSlotId: entry.mealSlotId,
        slot: entry.slot,
        incomingRecipeId: entry.recipeId,
        incomingRecipeName: entry.recipeName,
        incomingServings: entry.servings,
        existingRecipeId: existing.recipe_id,
        existingRecipeName: existing.recipe_name || 'Unbekanntes Rezept',
        existingServings: Number(existing.servings),
        existingStatus: existing.status,
      });
    }

    const plannedConflictCount = conflicts.filter(
      c => c.existingStatus === 'planned',
    ).length;
    const cookedConflictCount = conflicts.filter(
      c => c.existingStatus === 'cooked',
    ).length;

    return {
      sourceKind,
      sourceLabel,
      targetWeekStartDate,
      entries: sortedEntries,
      conflicts,
      plannedConflictCount,
      cookedConflictCount,
      skippedMissingRecipeCount,
      skippedInactiveMealCount,
    };
  }

  public async executeWeekCopy(
    sourceWeekStartDate: string,
    targetWeekStartDate: string,
    strategy: WeekConflictStrategy,
  ): Promise<WeekApplyResult> {
    const preview = await this.analyzeWeekCopy(
      sourceWeekStartDate,
      targetWeekStartDate,
    );
    return this.applyPreviewToTargetWeek(preview, strategy);
  }

  public async executeTemplateApply(
    templateId: string,
    targetWeekStartDate: string,
    strategy: WeekConflictStrategy,
  ): Promise<WeekApplyResult> {
    const preview = await this.analyzeTemplateApply(
      templateId,
      targetWeekStartDate,
    );
    return this.applyPreviewToTargetWeek(preview, strategy);
  }

  /**
   * Überträgt geprüfte Einträge atomar in die Zielwoche.
   * Es werden keine Mitessenden angelegt oder übernommen.
   * Bereits gekochte Einträge in der Zielwoche bleiben stets geschützt.
   */
  public async applyPreviewToTargetWeek(
    preview: WeekApplyPreview,
    strategy: WeekConflictStrategy,
  ): Promise<WeekApplyResult> {
    parseIsoMonday(preview.targetWeekStartDate);
    if (preview.entries.length === 0) {
      return { appliedCount: 0, skippedConflictCount: 0, skippedCookedCount: 0 };
    }

    const planId = await this.weeklyPlanRepository.getOrCreateWeek(
      preview.targetWeekStartDate,
    );
    const db = await this.connection();
    const now = new Date().toISOString();

    let appliedCount = 0;
    let skippedConflictCount = 0;
    let skippedCookedCount = 0;
    const touchedItemIds: string[] = [];

    await db.beginTransaction();
    try {
      for (const entry of preview.entries) {
        const mealTypeId = entry.mealTypeId || MEAL_TYPE_IDS.dinner;
        const mealSlotId = entry.mealSlotId || resolveLegacyDinnerSlotId(entry.slot);

        const existingPlannedRes = await db.query(
          `SELECT id FROM planned_items
           WHERE plan_date = ? AND meal_slot_id = ? AND status = 'planned'
           LIMIT 1`,
          [entry.targetDate, mealSlotId],
        );
        const existingPlanned = (existingPlannedRes.values ?? [])[0] as
          | { id: string }
          | undefined;

        const existingCookedRes = await db.query(
          `SELECT id FROM planned_items
           WHERE plan_date = ? AND meal_slot_id = ? AND status = 'cooked'
           LIMIT 1`,
          [entry.targetDate, mealSlotId],
        );
        const existingCooked = (existingCookedRes.values ?? [])[0] as
          | { id: string }
          | undefined;

        if (!existingPlanned && existingCooked) {
          // Gekochte Mahlzeiten werden niemals überschrieben.
          skippedCookedCount += 1;
          continue;
        }

        if (existingPlanned) {
          if (strategy === 'fill-empty') {
            skippedConflictCount += 1;
            continue;
          }

          await db.run(
            `UPDATE planned_items
             SET plan_id = ?, meal_type_id = ?, meal_slot_id = ?, slot = ?,
                 recipe_id = ?, servings = ?, updated_at = ?
             WHERE id = ? AND status = 'planned'`,
            [planId, mealTypeId, mealSlotId, entry.slot, entry.recipeId, entry.servings, now, existingPlanned.id],
            false,
          );
          touchedItemIds.push(existingPlanned.id);
          appliedCount += 1;
        } else {
          const itemId = makeUuid();
          await db.run(
            `INSERT INTO planned_items
             (id, plan_id, plan_date, meal_type_id, meal_slot_id, slot, recipe_id, servings,
              status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)`,
            [
              itemId,
              planId,
              entry.targetDate,
              mealTypeId,
              mealSlotId,
              entry.slot,
              entry.recipeId,
              entry.servings,
              now,
              now,
            ],
            false,
          );
          touchedItemIds.push(itemId);
          appliedCount += 1;
        }
      }

      if (appliedCount > 0) {
        await db.run(
          `UPDATE weekly_plans SET updated_at = ? WHERE id = ?`,
          [now, planId],
          false,
        );
        for (const itemId of touchedItemIds) {
          await this.syncTracking.recordPlannedItemSnapshot(db, itemId);
        }
      }

      await db.commitTransaction();
      return { appliedCount, skippedConflictCount, skippedCookedCount };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
