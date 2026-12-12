import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import { normalizePantryName } from './pantry-repository';
import {
  DEFAULT_SHOPPING_CATEGORIES,
  type ShoppingItem,
  type ShoppingItemDraft,
  type ShoppingItemStatus,
  type ShoppingItemUpdate,
} from './shopping-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export interface ApprovedShoppingAddition {
  mode: 'create' | 'merge';
  existingItemId?: string;
  name: string;
  quantity: number | null;
  unit: string;
  category: string;
  note?: string;
  preferred_store?: string;
  recipe_id?: string | null;
  recipe_name?: string;
}

export function normalizeShoppingItemName(value: string): string {
  return normalizePantryName(value);
}

export function sanitizeShoppingCategoryOrder(
  order?: readonly string[] | null,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const raw of order ?? []) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }

  for (const def of DEFAULT_SHOPPING_CATEGORIES) {
    if (!seen.has(def)) {
      seen.add(def);
      result.push(def);
    }
  }

  return result;
}

function normalizeQuantity(value: number | null | undefined): number | null {
  if (value === null || value === undefined || value === ('' as unknown)) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Die Menge darf nicht negativ sein.');
  }
  return Math.round(num * 1000) / 1000;
}

function normalizeStatus(value: unknown): ShoppingItemStatus {
  if (value === 'bought' || value === 'done' || value === 'archived') {
    return value;
  }
  return 'open';
}

function normalizePurchasePrice(value: number | null | undefined): number | null {
  if (value === null || value === undefined || value === ('' as unknown)) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Der Kaufpreis darf nicht negativ sein.');
  }
  return Math.round(num * 100) / 100;
}

const SHOPPING_SELECT_COLUMNS = `
  id, name, normalized_name, quantity, unit, category, note,
  preferred_store, recipe_id, recipe_name, status, checked_at,
  archived_at, bought_quantity, bought_at, bought_by_device_id,
  purchase_id, pantry_item_id, brand, barcode, purchase_price,
  best_before_date, storage_location_id, product_photo_id,
  created_by_device_id, updated_by_device_id, created_at, updated_at
`;

export function mapShoppingItemRow(row: Record<string, unknown>): ShoppingItem {
  const status = normalizeStatus(row.status);
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    normalized_name: String(row.normalized_name ?? ''),
    quantity:
      row.quantity === null || row.quantity === undefined
        ? null
        : Number(row.quantity),
    unit: String(row.unit ?? ''),
    category: String(row.category ?? 'Sonstiges') || 'Sonstiges',
    note: String(row.note ?? ''),
    preferred_store: String(row.preferred_store ?? ''),
    recipe_id: row.recipe_id ? String(row.recipe_id) : null,
    recipe_name: String(row.recipe_name ?? ''),
    status,
    checked_at: row.checked_at ? String(row.checked_at) : null,
    archived_at: row.archived_at ? String(row.archived_at) : null,
    bought_quantity:
      row.bought_quantity === null || row.bought_quantity === undefined
        ? null
        : Number(row.bought_quantity),
    bought_at: row.bought_at ? String(row.bought_at) : null,
    bought_by_device_id: String(row.bought_by_device_id ?? ''),
    purchase_id: row.purchase_id ? String(row.purchase_id) : null,
    pantry_item_id: row.pantry_item_id ? String(row.pantry_item_id) : null,
    brand: String(row.brand ?? ''),
    barcode: String(row.barcode ?? ''),
    purchase_price:
      row.purchase_price === null || row.purchase_price === undefined
        ? null
        : Number(row.purchase_price),
    best_before_date: row.best_before_date ? String(row.best_before_date) : null,
    storage_location_id: row.storage_location_id ? String(row.storage_location_id) : null,
    product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
    created_by_device_id: String(row.created_by_device_id ?? ''),
    updated_by_device_id: String(row.updated_by_device_id ?? ''),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export class ShoppingRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  public async getItemById(id: string): Promise<ShoppingItem | null> {
    const db = await this.connection();
    return this.readItemById(db, id);
  }

  private async readItemById(
    db: ISQLiteDBConnection,
    id: string,
  ): Promise<ShoppingItem | null> {
    const res = await db.query(
      `SELECT ${SHOPPING_SELECT_COLUMNS}
       FROM shopping_items
       WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? mapShoppingItemRow(row) : null;
  }

  public async listItems(options?: {
    includeArchived?: boolean;
  }): Promise<ShoppingItem[]> {
    const db = await this.connection();
    const includeArchived = options?.includeArchived ?? true;
    const sql = includeArchived
      ? `SELECT ${SHOPPING_SELECT_COLUMNS}
         FROM shopping_items
         ORDER BY
           CASE status WHEN 'open' THEN 0 WHEN 'done' THEN 1 WHEN 'bought' THEN 2 ELSE 3 END ASC,
           created_at ASC,
           name COLLATE NOCASE ASC`
      : `SELECT ${SHOPPING_SELECT_COLUMNS}
         FROM shopping_items
         WHERE status IN ('open', 'done', 'bought')
         ORDER BY
           CASE status WHEN 'open' THEN 0 WHEN 'done' THEN 1 ELSE 2 END ASC,
           created_at ASC,
           name COLLATE NOCASE ASC`;
    const res = await db.query(sql);
    return ((res.values ?? []) as Record<string, unknown>[]).map(mapShoppingItemRow);
  }

  public async getOpenCount(): Promise<number> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT COUNT(*) AS cnt FROM shopping_items WHERE status = 'open'`,
    );
    const row = (res.values ?? [])[0] as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  public async createItem(draft: ShoppingItemDraft): Promise<ShoppingItem> {
    const name = draft.name.trim();
    if (!name) {
      throw new Error('Bitte gib mindestens einen Produktnamen an.');
    }

    const quantity = normalizeQuantity(draft.quantity);
    const unit = (draft.unit ?? '').trim();
    const category = (draft.category ?? '').trim() || 'Sonstiges';
    const note = (draft.note ?? '').trim();
    const preferredStore = (draft.preferred_store ?? '').trim();
    const recipeId = draft.recipe_id?.trim() || null;
    const recipeName = (draft.recipe_name ?? '').trim();
    const brand = (draft.brand ?? '').trim();
    const barcode = (draft.barcode ?? '').trim();
    const purchasePrice = normalizePurchasePrice(draft.purchase_price);
    const bestBeforeDate = draft.best_before_date?.trim() || null;
    const storageLocationId = draft.storage_location_id?.trim() || null;
    const productPhotoId = draft.product_photo_id?.trim() || null;

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      await db.run(
        `INSERT INTO shopping_items (
          id, name, normalized_name, quantity, unit, category, note,
          preferred_store, recipe_id, recipe_name, status, checked_at,
          archived_at, bought_quantity, bought_at, bought_by_device_id,
          purchase_id, pantry_item_id, brand, barcode, purchase_price,
          best_before_date, storage_location_id, product_photo_id,
          created_by_device_id, updated_by_device_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, NULL, NULL, '', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          normalizeShoppingItemName(name),
          quantity,
          unit,
          category,
          note,
          preferredStore,
          recipeId,
          recipeName,
          brand,
          barcode,
          purchasePrice,
          bestBeforeDate,
          storageLocationId,
          productPhotoId,
          identity.device_id,
          identity.device_id,
          now,
          now,
        ],
        false,
      );
      await this.syncTracking.recordShoppingItemSnapshot(db, id);
      const created = await this.readItemById(db, id);
      if (!created) {
        throw new Error('Einkaufsartikel konnte nicht gespeichert werden.');
      }
      await db.commitTransaction();
      return created;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async updateItem(
    id: string,
    patch: ShoppingItemUpdate,
  ): Promise<ShoppingItem> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const existing = await this.readItemById(db, id);
      if (!existing) {
        throw new Error('Der Einkaufsartikel wurde nicht gefunden.');
      }

      const name = patch.name !== undefined ? patch.name.trim() : existing.name;
      if (!name) {
        throw new Error('Der Produktname darf nicht leer sein.');
      }

      const quantity =
        patch.quantity !== undefined
          ? normalizeQuantity(patch.quantity)
          : existing.quantity;
      const unit =
        patch.unit !== undefined ? patch.unit.trim() : existing.unit;
      const category =
        patch.category !== undefined
          ? patch.category.trim() || 'Sonstiges'
          : existing.category;
      const note =
        patch.note !== undefined ? patch.note.trim() : existing.note;
      const preferredStore =
        patch.preferred_store !== undefined
          ? patch.preferred_store.trim()
          : existing.preferred_store;
      const recipeId =
        patch.recipe_id !== undefined
          ? patch.recipe_id?.trim() || null
          : existing.recipe_id;
      const recipeName =
        patch.recipe_name !== undefined
          ? patch.recipe_name.trim()
          : existing.recipe_name;
      const brand =
        patch.brand !== undefined ? patch.brand.trim() : existing.brand;
      const barcode =
        patch.barcode !== undefined ? patch.barcode.trim() : existing.barcode;
      const purchasePrice =
        patch.purchase_price !== undefined
          ? normalizePurchasePrice(patch.purchase_price)
          : existing.purchase_price;
      const bestBeforeDate =
        patch.best_before_date !== undefined
          ? patch.best_before_date?.trim() || null
          : existing.best_before_date;
      const storageLocationId =
        patch.storage_location_id !== undefined
          ? patch.storage_location_id?.trim() || null
          : existing.storage_location_id;
      const productPhotoId =
        patch.product_photo_id !== undefined
          ? patch.product_photo_id?.trim() || null
          : existing.product_photo_id;

      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();

      await db.run(
        `UPDATE shopping_items
         SET name = ?,
             normalized_name = ?,
             quantity = ?,
             unit = ?,
             category = ?,
             note = ?,
             preferred_store = ?,
             recipe_id = ?,
             recipe_name = ?,
             brand = ?,
             barcode = ?,
             purchase_price = ?,
             best_before_date = ?,
             storage_location_id = ?,
             product_photo_id = ?,
             updated_by_device_id = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          name,
          normalizeShoppingItemName(name),
          quantity,
          unit,
          category,
          note,
          preferredStore,
          recipeId,
          recipeName,
          brand,
          barcode,
          purchasePrice,
          bestBeforeDate,
          storageLocationId,
          productPhotoId,
          identity.device_id,
          now,
          id,
        ],
        false,
      );

      await this.syncTracking.recordShoppingItemSnapshot(db, id);
      const updated = await this.readItemById(db, id);
      if (!updated) {
        throw new Error('Der Einkaufsartikel konnte nicht aktualisiert werden.');
      }
      await db.commitTransaction();
      return updated;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async adjustQuantity(
    id: string,
    delta: number,
  ): Promise<ShoppingItem> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const existing = await this.readItemById(db, id);
      if (!existing) {
        throw new Error('Der Einkaufsartikel wurde nicht gefunden.');
      }

      const current = existing.quantity ?? 1;
      const next = Math.max(0, Math.round((current + delta) * 1000) / 1000);
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();

      await db.run(
        `UPDATE shopping_items
         SET quantity = ?, updated_by_device_id = ?, updated_at = ?
         WHERE id = ?`,
        [next, identity.device_id, now, id],
        false,
      );
      await this.syncTracking.recordShoppingItemSnapshot(db, id);
      const updated = await this.readItemById(db, id);
      if (!updated) {
        throw new Error('Menge konnte nicht aktualisiert werden.');
      }
      await db.commitTransaction();
      return updated;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async markDone(id: string): Promise<ShoppingItem> {
    return this.setStatus(id, 'done');
  }

  public async reactivateItem(id: string): Promise<ShoppingItem> {
    return this.setStatus(id, 'open');
  }

  public async setStatus(
    id: string,
    status: ShoppingItemStatus,
  ): Promise<ShoppingItem> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const existing = await this.readItemById(db, id);
      if (!existing) {
        throw new Error('Der Einkaufsartikel wurde nicht gefunden.');
      }
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();
      const checkedAt =
        status === 'open' ? null : existing.checked_at ?? now;
      const archivedAt = status === 'archived' ? now : null;

      await db.run(
        `UPDATE shopping_items
         SET status = ?,
             checked_at = ?,
             archived_at = ?,
             updated_by_device_id = ?,
             updated_at = ?
         WHERE id = ?`,
        [status, checkedAt, archivedAt, identity.device_id, now, id],
        false,
      );
      await this.syncTracking.recordShoppingItemSnapshot(db, id);
      const updated = await this.readItemById(db, id);
      if (!updated) {
        throw new Error('Status konnte nicht gespeichert werden.');
      }
      await db.commitTransaction();
      return updated;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async archiveCompletedItems(options?: {
    includeBought?: boolean;
  }): Promise<number> {
    const includeBought = options?.includeBought ?? false;
    const statuses = includeBought ? ['done', 'bought'] : ['done'];
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const placeholders = statuses.map(() => '?').join(', ');
      const doneRes = await db.query(
        `SELECT id FROM shopping_items WHERE status IN (${placeholders})`,
        statuses,
      );
      const ids = ((doneRes.values ?? []) as Array<{ id: string }>).map(
        r => r.id,
      );
      if (ids.length === 0) {
        await db.commitTransaction();
        return 0;
      }

      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();

      await db.run(
        `UPDATE shopping_items
         SET status = 'archived',
             archived_at = ?,
             updated_by_device_id = ?,
             updated_at = ?
         WHERE status IN (${placeholders})`,
        [now, identity.device_id, now, ...statuses],
        false,
      );

      for (const id of ids) {
        await this.syncTracking.recordShoppingItemSnapshot(db, id);
      }

      await db.commitTransaction();
      return ids.length;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async deleteItem(id: string): Promise<ShoppingItem | null> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const snapshot = await this.readItemById(db, id);
      if (!snapshot) {
        await db.commitTransaction();
        return null;
      }

      await db.run(`DELETE FROM shopping_items WHERE id = ?`, [id], false);
      await this.syncTracking.recordShoppingItemDelete(db, id);
      await db.commitTransaction();
      return snapshot;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async restoreDeletedItem(
    snapshot: ShoppingItem,
  ): Promise<ShoppingItem> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();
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
          updated_by_device_id = excluded.updated_by_device_id,
          updated_at = excluded.updated_at`,
        [
          snapshot.id,
          snapshot.name,
          snapshot.normalized_name || normalizeShoppingItemName(snapshot.name),
          normalizeQuantity(snapshot.quantity),
          snapshot.unit,
          snapshot.category || 'Sonstiges',
          snapshot.note,
          snapshot.preferred_store,
          snapshot.recipe_id,
          snapshot.recipe_name,
          snapshot.status,
          snapshot.checked_at,
          snapshot.archived_at,
          snapshot.bought_quantity ?? null,
          snapshot.bought_at ?? null,
          snapshot.bought_by_device_id ?? '',
          snapshot.purchase_id ?? null,
          snapshot.pantry_item_id ?? null,
          snapshot.brand ?? '',
          snapshot.barcode ?? '',
          snapshot.purchase_price ?? null,
          snapshot.best_before_date ?? null,
          snapshot.storage_location_id ?? null,
          snapshot.product_photo_id ?? null,
          snapshot.created_by_device_id || identity.device_id,
          identity.device_id,
          snapshot.created_at || now,
          now,
        ],
        false,
      );
      await this.syncTracking.recordShoppingItemSnapshot(db, snapshot.id);
      const restored = await this.readItemById(db, snapshot.id);
      if (!restored) {
        throw new Error('Artikel konnte nicht wiederhergestellt werden.');
      }
      await db.commitTransaction();
      return restored;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async applyApprovedAdditions(
    operations: ApprovedShoppingAddition[],
  ): Promise<{ addedCount: number; updatedCount: number }> {
    const validOps = operations.filter(op => op.name.trim().length > 0);
    if (validOps.length === 0) {
      return { addedCount: 0, updatedCount: 0 };
    }

    const db = await this.connection();
    let addedCount = 0;
    let updatedCount = 0;

    await db.beginTransaction();
    try {
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();

      for (const op of validOps) {
        const cleanName = op.name.trim();
        const qty = normalizeQuantity(op.quantity);
        const unit = (op.unit ?? '').trim();
        const category = (op.category ?? '').trim() || 'Sonstiges';
        const note = (op.note ?? '').trim();
        const preferredStore = (op.preferred_store ?? '').trim();
        const recipeId = op.recipe_id?.trim() || null;
        const recipeName = (op.recipe_name ?? '').trim();

        if (op.mode === 'merge' && op.existingItemId) {
          const existing = await this.readItemById(db, op.existingItemId);
          if (existing && existing.status === 'open') {
            const nextNote = note
              ? existing.note && existing.note !== note
                ? `${existing.note} · ${note}`
                : note
              : existing.note;
            const nextRecipeName =
              recipeName && existing.recipe_name && existing.recipe_name !== recipeName
                ? `${existing.recipe_name}, ${recipeName}`
                : existing.recipe_name || recipeName;

            await db.run(
              `UPDATE shopping_items
               SET quantity = ?,
                   unit = ?,
                   note = ?,
                   recipe_name = ?,
                   updated_by_device_id = ?,
                   updated_at = ?
               WHERE id = ?`,
              [
                qty,
                unit || existing.unit,
                nextNote,
                nextRecipeName,
                identity.device_id,
                now,
                existing.id,
              ],
              false,
            );
            await this.syncTracking.recordShoppingItemSnapshot(db, existing.id);
            updatedCount += 1;
            continue;
          }
        }

        const newId = makeUuid();
        await db.run(
          `INSERT INTO shopping_items (
            id, name, normalized_name, quantity, unit, category, note,
            preferred_store, recipe_id, recipe_name, status, checked_at,
            archived_at, created_by_device_id, updated_by_device_id,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, ?, ?, ?)`,
          [
            newId,
            cleanName,
            normalizeShoppingItemName(cleanName),
            qty,
            unit,
            category,
            note,
            preferredStore,
            recipeId,
            recipeName,
            identity.device_id,
            identity.device_id,
            now,
            now,
          ],
          false,
        );
        await this.syncTracking.recordShoppingItemSnapshot(db, newId);
        addedCount += 1;
      }

      await db.commitTransaction();
      return { addedCount, updatedCount };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async getCategoryOrder(): Promise<string[]> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT order_json FROM shopping_category_orders WHERE id = 'default'`,
    );
    const row = (res.values ?? [])[0] as { order_json?: string } | undefined;
    if (!row?.order_json) {
      return [...DEFAULT_SHOPPING_CATEGORIES];
    }
    try {
      const parsed = JSON.parse(row.order_json) as unknown;
      if (Array.isArray(parsed)) {
        return sanitizeShoppingCategoryOrder(parsed.map(String));
      }
    } catch {
      // Fallback auf Standardreihenfolge
    }
    return [...DEFAULT_SHOPPING_CATEGORIES];
  }

  public async saveCategoryOrder(order: string[]): Promise<string[]> {
    const sanitized = sanitizeShoppingCategoryOrder(order);
    const db = await this.connection();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      await db.run(
        `INSERT INTO shopping_category_orders (
          id, order_json, updated_by_device_id, created_at, updated_at
        ) VALUES ('default', ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          order_json = excluded.order_json,
          updated_by_device_id = excluded.updated_by_device_id,
          updated_at = excluded.updated_at`,
        [JSON.stringify(sanitized), identity.device_id, now, now],
        false,
      );
      await this.syncTracking.recordShoppingCategoryOrderSnapshot(db, 'default');
      await db.commitTransaction();
      return sanitized;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async resetCategoryOrder(): Promise<string[]> {
    return this.saveCategoryOrder([...DEFAULT_SHOPPING_CATEGORIES]);
  }
}
