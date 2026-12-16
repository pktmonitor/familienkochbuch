import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import {
  normalizeCategoryNameForMatch,
  parseCategoryIdsJson,
} from './recipe-categories';
import {
  RECIPE_CATEGORY_COLORS,
  deriveLegacyCategoryUuid,
  sanitizeRecipeCategoryColor,
  sanitizeRecipeCategoryIcon,
  type RecipeCategoryColorKey,
  type RecipeCategoryDraft,
  type RecipeCategoryIconKey,
  type RecipeCategoryRecord,
  type RecipeCategoryUsageStats,
  type StandardRecipeCategorySystemKey,
} from './recipe-category-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

interface RecipeCategoryRow {
  id: string;
  name: string;
  normalized_name: string;
  color: string;
  icon: string;
  sort_order: number;
  is_system: number;
  system_key: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export class RecipeCategoryRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  private mapRow(row: RecipeCategoryRow): RecipeCategoryRecord {
    const systemKey =
      row.system_key === 'main' || row.system_key === 'soup' || row.system_key === 'side'
        ? (row.system_key as StandardRecipeCategorySystemKey)
        : null;

    return {
      id: row.id,
      name: row.name,
      normalized_name: row.normalized_name || normalizeCategoryNameForMatch(row.name),
      color: sanitizeRecipeCategoryColor(row.color, 'sage'),
      icon: sanitizeRecipeCategoryIcon(row.icon),
      sort_order: Number(row.sort_order ?? 0),
      is_system: Number(row.is_system) === 1,
      system_key: systemKey,
      archived_at: row.archived_at ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public async listCategories(options?: {
    includeArchived?: boolean;
  }): Promise<RecipeCategoryRecord[]> {
    const db = await this.connection();
    const includeArchived = Boolean(options?.includeArchived);
    const whereClause = includeArchived ? '' : 'WHERE archived_at IS NULL';
    const res = await db.query(
      `SELECT id, name, normalized_name, color, icon, sort_order,
              is_system, system_key, archived_at, created_at, updated_at
       FROM recipe_categories
       ${whereClause}
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC;`,
    );
    return ((res.values ?? []) as RecipeCategoryRow[]).map(row => this.mapRow(row));
  }

  public async getById(id: string): Promise<RecipeCategoryRecord | null> {
    const trimmed = id.trim();
    if (!trimmed) return null;
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, name, normalized_name, color, icon, sort_order,
              is_system, system_key, archived_at, created_at, updated_at
       FROM recipe_categories
       WHERE id = ?
       LIMIT 1;`,
      [trimmed],
    );
    const row = (res.values ?? [])[0] as RecipeCategoryRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  public async createCategory(draft: RecipeCategoryDraft): Promise<RecipeCategoryRecord> {
    const db = await this.connection();
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      throw new Error('Bitte einen Namen für die Kategorie eingeben.');
    }

    const normalized = normalizeCategoryNameForMatch(trimmedName);
    if (!normalized) {
      throw new Error('Bitte einen gültigen Kategorienamen eingeben.');
    }

    const existingRes = await db.query(
      `SELECT id, name, archived_at FROM recipe_categories WHERE normalized_name = ? LIMIT 1;`,
      [normalized],
    );
    const existing = (existingRes.values ?? [])[0] as
      | { id: string; name: string; archived_at: string | null }
      | undefined;
    if (existing) {
      if (existing.archived_at) {
        throw new Error(
          `Eine archivierte Kategorie „${existing.name}“ existiert bereits. Du kannst sie unten wieder aktivieren.`,
        );
      }
      throw new Error(`Die Kategorie „${existing.name}“ existiert bereits.`);
    }

    const orderRes = await db.query(
      `SELECT COALESCE(MAX(sort_order), 0) AS max_order, COUNT(*) AS total_count FROM recipe_categories;`,
    );
    const orderRow = (orderRes.values ?? [])[0] as
      | { max_order?: number; total_count?: number }
      | undefined;
    const nextOrder =
      draft.sort_order !== undefined
        ? Number(draft.sort_order)
        : Number(orderRow?.max_order ?? 0) + 10;
    const totalCount = Number(orderRow?.total_count ?? 0);

    const defaultColor =
      RECIPE_CATEGORY_COLORS[totalCount % RECIPE_CATEGORY_COLORS.length].key;
    const color = sanitizeRecipeCategoryColor(draft.color, defaultColor);
    const icon = sanitizeRecipeCategoryIcon(draft.icon);
    const now = new Date().toISOString();
    const id = makeUuid();

    await db.run(
      `INSERT INTO recipe_categories (
        id, name, normalized_name, color, icon, sort_order,
        is_system, system_key, archived_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?);`,
      [id, trimmedName, normalized, color, icon, nextOrder, now, now],
    );

    await this.syncTracking.recordRecipeCategorySnapshot(db, id);
    const created = await this.getById(id);
    if (!created) {
      throw new Error('Die neue Kategorie konnte nicht gespeichert werden.');
    }
    return created;
  }

  public async updateCategory(
    id: string,
    patch: {
      name?: string;
      color?: RecipeCategoryColorKey;
      icon?: RecipeCategoryIconKey;
    },
  ): Promise<RecipeCategoryRecord> {
    const db = await this.connection();
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error('Die Kategorie wurde nicht gefunden.');
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (!nextName) {
      throw new Error('Der Name der Kategorie darf nicht leer sein.');
    }
    const nextNormalized = normalizeCategoryNameForMatch(nextName);
    if (!nextNormalized) {
      throw new Error('Bitte einen gültigen Kategorienamen eingeben.');
    }

    if (nextNormalized !== existing.normalized_name) {
      const dupRes = await db.query(
        `SELECT id, name FROM recipe_categories WHERE normalized_name = ? AND id <> ? LIMIT 1;`,
        [nextNormalized, id],
      );
      const dup = (dupRes.values ?? [])[0] as { id: string; name: string } | undefined;
      if (dup) {
        throw new Error(`Eine Kategorie mit dem Namen „${dup.name}“ existiert bereits.`);
      }
    }

    const nextColor =
      patch.color !== undefined
        ? sanitizeRecipeCategoryColor(patch.color, existing.color)
        : existing.color;
    const nextIcon =
      patch.icon !== undefined ? sanitizeRecipeCategoryIcon(patch.icon) : existing.icon;
    const now = new Date().toISOString();

    await db.run(
      `UPDATE recipe_categories
       SET name = ?, normalized_name = ?, color = ?, icon = ?, updated_at = ?
       WHERE id = ?;`,
      [nextName, nextNormalized, nextColor, nextIcon, now, id],
    );

    if (nextName !== existing.name) {
      await this.refreshLegacyCategoryTextCache(db, [id]);
    }

    await this.syncTracking.recordRecipeCategorySnapshot(db, id);
    const updated = await this.getById(id);
    if (!updated) {
      throw new Error('Die Kategorie konnte nicht aktualisiert werden.');
    }
    return updated;
  }

  public async archiveCategory(id: string): Promise<RecipeCategoryRecord> {
    const db = await this.connection();
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error('Die Kategorie wurde nicht gefunden.');
    }
    if (existing.is_system) {
      throw new Error('Standardkategorien können nicht archiviert werden.');
    }
    if (existing.archived_at) {
      return existing;
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE recipe_categories SET archived_at = ?, updated_at = ? WHERE id = ?;`,
      [now, now, id],
    );
    await this.syncTracking.recordRecipeCategorySnapshot(db, id);

    const updated = await this.getById(id);
    if (!updated) {
      throw new Error('Die Kategorie konnte nicht archiviert werden.');
    }
    return updated;
  }

  public async restoreCategory(id: string): Promise<RecipeCategoryRecord> {
    const db = await this.connection();
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error('Die Kategorie wurde nicht gefunden.');
    }
    if (!existing.archived_at) {
      return existing;
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE recipe_categories SET archived_at = NULL, updated_at = ? WHERE id = ?;`,
      [now, id],
    );
    await this.syncTracking.recordRecipeCategorySnapshot(db, id);

    const restored = await this.getById(id);
    if (!restored) {
      throw new Error('Die Kategorie konnte nicht wiederhergestellt werden.');
    }
    return restored;
  }

  public async reorderCategories(orderedIds: string[]): Promise<void> {
    const uniqueIds = Array.from(new Set(orderedIds.map(id => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return;

    const db = await this.connection();
    const now = new Date().toISOString();
    await db.beginTransaction();
    try {
      for (let index = 0; index < uniqueIds.length; index += 1) {
        await db.run(
          `UPDATE recipe_categories SET sort_order = ?, updated_at = ? WHERE id = ?;`,
          [(index + 1) * 10, now, uniqueIds[index]],
        );
      }
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    for (const categoryId of uniqueIds) {
      await this.syncTracking.recordRecipeCategorySnapshot(db, categoryId);
    }
  }

  public async countAllUsage(): Promise<Record<string, RecipeCategoryUsageStats>> {
    const db = await this.connection();
    const stats: Record<string, RecipeCategoryUsageStats> = {};

    const ensure = (catId: string): RecipeCategoryUsageStats => {
      if (!stats[catId]) {
        stats[catId] = { categoryId: catId, recipeCount: 0, mealSlotCount: 0 };
      }
      return stats[catId];
    };

    const recipesRes = await db.query(
      `SELECT id, category_id, category_ids_json FROM recipes;`,
    );
    for (const row of (recipesRes.values ?? []) as {
      id: string;
      category_id: string | null;
      category_ids_json: string;
    }[]) {
      const ids = parseCategoryIdsJson(row.category_ids_json);
      if (row.category_id && !ids.includes(row.category_id)) {
        ids.unshift(row.category_id);
      }
      for (const catId of ids) {
        ensure(catId).recipeCount += 1;
      }
    }

    const slotsRes = await db.query(
      `SELECT preferred_category_id FROM meal_slots WHERE preferred_category_id IS NOT NULL;`,
    );
    for (const row of (slotsRes.values ?? []) as { preferred_category_id: string | null }[]) {
      if (row.preferred_category_id) {
        ensure(row.preferred_category_id).mealSlotCount += 1;
      }
    }

    return stats;
  }

  public async countUsage(categoryId: string): Promise<RecipeCategoryUsageStats> {
    const all = await this.countAllUsage();
    return all[categoryId] ?? { categoryId, recipeCount: 0, mealSlotCount: 0 };
  }

  public async mergeCategories(
    sourceId: string,
    targetId: string,
  ): Promise<{ updatedRecipeCount: number; updatedSlotCount: number }> {
    const trimmedSource = sourceId.trim();
    const trimmedTarget = targetId.trim();
    if (!trimmedSource || !trimmedTarget || trimmedSource === trimmedTarget) {
      throw new Error('Bitte eine andere Zielkategorie zum Zusammenführen auswählen.');
    }

    const db = await this.connection();
    const source = await this.getById(trimmedSource);
    const target = await this.getById(trimmedTarget);

    if (!source) {
      throw new Error('Die ausgewählte Quellkategorie wurde nicht gefunden.');
    }
    if (!target) {
      throw new Error('Die ausgewählte Zielkategorie wurde nicht gefunden.');
    }
    if (source.is_system) {
      throw new Error('Standardkategorien können nicht als Quelle zusammengeführt oder entfernt werden.');
    }

    const allCats = await this.listCategories({ includeArchived: true });
    const namesById = new Map<string, string>(allCats.map(item => [item.id, item.name]));
    const now = new Date().toISOString();

    const affectedRecipeIds: string[] = [];
    const affectedSlotIds: string[] = [];

    await db.beginTransaction();
    try {
      const recipesRes = await db.query(
        `SELECT id, category, category_id, category_ids_json FROM recipes;`,
      );
      for (const row of (recipesRes.values ?? []) as {
        id: string;
        category: string;
        category_id: string | null;
        category_ids_json: string;
      }[]) {
        const currentIds = parseCategoryIdsJson(row.category_ids_json);
        if (row.category_id && !currentIds.includes(row.category_id)) {
          currentIds.unshift(row.category_id);
        }
        if (!currentIds.includes(trimmedSource)) {
          continue;
        }

        const remappedIds: string[] = [];
        for (const id of currentIds) {
          const nextId = id === trimmedSource ? trimmedTarget : id;
          if (nextId && !remappedIds.includes(nextId)) {
            remappedIds.push(nextId);
          }
        }
        const nextPrimaryId = remappedIds[0] ?? trimmedTarget;
        const nextCategoryText = remappedIds
          .map(id => namesById.get(id) ?? '')
          .filter(Boolean)
          .join(', ');

        await db.run(
          `UPDATE recipes
           SET category_id = ?, category_ids_json = ?, category = ?, updated_at = ?
           WHERE id = ?;`,
          [nextPrimaryId, JSON.stringify(remappedIds), nextCategoryText, now, row.id],
        );
        affectedRecipeIds.push(row.id);
      }

      const slotsRes = await db.query(
        `SELECT id, preferred_category_key FROM meal_slots WHERE preferred_category_id = ?;`,
        [trimmedSource],
      );
      for (const slotRow of (slotsRes.values ?? []) as {
        id: string;
        preferred_category_key: string;
      }[]) {
        const nextKey = target.system_key ?? slotRow.preferred_category_key;
        await db.run(
          `UPDATE meal_slots
           SET preferred_category_id = ?, preferred_category_key = ?, updated_at = ?
           WHERE id = ?;`,
          [trimmedTarget, nextKey, now, slotRow.id],
        );
        affectedSlotIds.push(slotRow.id);
      }

      await db.run(
        `INSERT INTO recipe_category_merges (
          source_category_id, target_category_id, source_name, merged_at
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(source_category_id) DO UPDATE SET
          target_category_id = excluded.target_category_id,
          source_name = excluded.source_name,
          merged_at = excluded.merged_at;`,
        [trimmedSource, trimmedTarget, source.name, now],
      );

      await db.run(
        `UPDATE recipe_category_merges
         SET target_category_id = ?, merged_at = ?
         WHERE target_category_id = ?;`,
        [trimmedTarget, now, trimmedSource],
      );

      await db.run(`DELETE FROM recipe_categories WHERE id = ?;`, [trimmedSource]);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    for (const recipeId of affectedRecipeIds) {
      await this.syncTracking.recordRecipeSnapshot(db, recipeId);
    }
    for (const slotId of affectedSlotIds) {
      await this.syncTracking.recordMealSlotUpsert(db, slotId);
    }
    await this.syncTracking.recordRecipeCategoryDelete(db, trimmedSource, trimmedTarget);

    return {
      updatedRecipeCount: affectedRecipeIds.length,
      updatedSlotCount: affectedSlotIds.length,
    };
  }

  public async deleteCategory(
    id: string,
    options?: {
      reassignToCategoryId?: string | null;
      removeFromRecipes?: boolean;
    },
  ): Promise<void> {
    const trimmedId = id.trim();
    if (!trimmedId) return;

    const db = await this.connection();
    const existing = await this.getById(trimmedId);
    if (!existing) return;

    if (existing.is_system) {
      throw new Error('Standardkategorien können nicht gelöscht werden.');
    }

    if (options?.reassignToCategoryId) {
      await this.mergeCategories(trimmedId, options.reassignToCategoryId);
      return;
    }

    const usage = await this.countUsage(trimmedId);
    if (
      (usage.recipeCount > 0 || usage.mealSlotCount > 0) &&
      options?.removeFromRecipes !== true
    ) {
      throw new Error(
        `„${existing.name}“ wird noch in ${usage.recipeCount} Rezept(en) bzw. ${usage.mealSlotCount} Gerichtsfeld(ern) verwendet. Bitte zuerst einer anderen Kategorie zuordnen oder zusammenführen.`,
      );
    }

    const allCats = await this.listCategories({ includeArchived: true });
    const namesById = new Map<string, string>(allCats.map(item => [item.id, item.name]));
    const now = new Date().toISOString();
    const affectedRecipeIds: string[] = [];
    const affectedSlotIds: string[] = [];

    await db.beginTransaction();
    try {
      if (usage.recipeCount > 0) {
        const recipesRes = await db.query(
          `SELECT id, category_id, category_ids_json FROM recipes;`,
        );
        for (const row of (recipesRes.values ?? []) as {
          id: string;
          category_id: string | null;
          category_ids_json: string;
        }[]) {
          const currentIds = parseCategoryIdsJson(row.category_ids_json);
          if (row.category_id && !currentIds.includes(row.category_id)) {
            currentIds.unshift(row.category_id);
          }
          if (!currentIds.includes(trimmedId)) continue;

          const remaining = currentIds.filter(catId => catId !== trimmedId);
          const nextPrimary = remaining[0] ?? null;
          const nextText = remaining
            .map(catId => namesById.get(catId) ?? '')
            .filter(Boolean)
            .join(', ');

          await db.run(
            `UPDATE recipes
             SET category_id = ?, category_ids_json = ?, category = ?, updated_at = ?
             WHERE id = ?;`,
            [nextPrimary, JSON.stringify(remaining), nextText, now, row.id],
          );
          affectedRecipeIds.push(row.id);
        }
      }

      if (usage.mealSlotCount > 0) {
        const slotsRes = await db.query(
          `SELECT id FROM meal_slots WHERE preferred_category_id = ?;`,
          [trimmedId],
        );
        for (const slotRow of (slotsRes.values ?? []) as { id: string }[]) {
          await db.run(
            `UPDATE meal_slots SET preferred_category_id = NULL, updated_at = ? WHERE id = ?;`,
            [now, slotRow.id],
          );
          affectedSlotIds.push(slotRow.id);
        }
      }

      await db.run(`DELETE FROM recipe_categories WHERE id = ?;`, [trimmedId]);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    for (const recipeId of affectedRecipeIds) {
      await this.syncTracking.recordRecipeSnapshot(db, recipeId);
    }
    for (const slotId of affectedSlotIds) {
      await this.syncTracking.recordMealSlotUpsert(db, slotId);
    }
    await this.syncTracking.recordRecipeCategoryDelete(db, trimmedId, null);
  }

  public async resolveOrCreateCategoriesByNames(
    dbArg: ISQLiteDBConnection | undefined,
    rawNames: ReadonlyArray<string>,
  ): Promise<RecipeCategoryRecord[]> {
    const db = dbArg ?? (await this.connection());
    const cleaned = rawNames.map(name => name.trim()).filter(Boolean);
    if (cleaned.length === 0) return [];

    const existingRes = await db.query(
      `SELECT id, name, normalized_name, color, icon, sort_order,
              is_system, system_key, archived_at, created_at, updated_at
       FROM recipe_categories
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC;`,
    );
    const existing = ((existingRes.values ?? []) as RecipeCategoryRow[]).map(row =>
      this.mapRow(row),
    );
    const byNormalized = new Map<string, RecipeCategoryRecord>();
    let maxSort = 30;
    for (const cat of existing) {
      byNormalized.set(cat.normalized_name, cat);
      maxSort = Math.max(maxSort, cat.sort_order);
    }

    const resolved: RecipeCategoryRecord[] = [];
    const seenIds = new Set<string>();
    const now = new Date().toISOString();

    for (const rawName of cleaned) {
      const norm = normalizeCategoryNameForMatch(rawName);
      if (!norm) continue;
      let match = byNormalized.get(norm);
      if (!match) {
        maxSort += 10;
        const id = deriveLegacyCategoryUuid(norm);
        const color =
          RECIPE_CATEGORY_COLORS[byNormalized.size % RECIPE_CATEGORY_COLORS.length].key;
        await db.run(
          `INSERT OR IGNORE INTO recipe_categories (
            id, name, normalized_name, color, icon, sort_order,
            is_system, system_key, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', ?, 0, NULL, NULL, ?, ?);`,
          [id, rawName, norm, color, maxSort, now, now],
        );
        match = {
          id,
          name: rawName,
          normalized_name: norm,
          color,
          icon: '',
          sort_order: maxSort,
          is_system: false,
          system_key: null,
          archived_at: null,
          created_at: now,
          updated_at: now,
        };
        byNormalized.set(norm, match);
      }

      if (!seenIds.has(match.id)) {
        seenIds.add(match.id);
        resolved.push(match);
      }
    }

    return resolved;
  }

  private async refreshLegacyCategoryTextCache(
    db: ISQLiteDBConnection,
    changedCategoryIds: ReadonlyArray<string>,
  ): Promise<void> {
    if (changedCategoryIds.length === 0) return;
    const changedSet = new Set(changedCategoryIds);

    const catsRes = await db.query(`SELECT id, name FROM recipe_categories;`);
    const namesById = new Map<string, string>();
    for (const row of (catsRes.values ?? []) as { id: string; name: string }[]) {
      namesById.set(row.id, row.name);
    }

    const recipesRes = await db.query(
      `SELECT id, category_id, category_ids_json FROM recipes;`,
    );
    for (const row of (recipesRes.values ?? []) as {
      id: string;
      category_id: string | null;
      category_ids_json: string;
    }[]) {
      const ids = parseCategoryIdsJson(row.category_ids_json);
      if (row.category_id && !ids.includes(row.category_id)) {
        ids.unshift(row.category_id);
      }
      if (!ids.some(catId => changedSet.has(catId))) {
        continue;
      }
      const nextText = ids
        .map(catId => namesById.get(catId) ?? '')
        .filter(Boolean)
        .join(', ');
      await db.run(`UPDATE recipes SET category = ? WHERE id = ?;`, [nextText, row.id]);
    }
  }
}
