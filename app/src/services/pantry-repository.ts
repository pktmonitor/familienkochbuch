import { PANTRY_COOKING_DEDUCTION_SETTINGS_KEY } from './cooking-consumption-types';
import { DatabaseService } from './database-service';
import type { StoredMediaAsset } from './media-vault';
import type { ProductNutriments } from './product-recognition-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export interface StorageLocation {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  photo_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface StorageLocationDraft {
  name: string;
  parent_id: string | null;
  sort_order?: number;
}

export const UNASSIGNED_STORAGE_LOCATION_LABEL = 'Noch keinem Lagerort zugeordnet';

export interface PantryItem {
  id: string;
  name: string;
  normalized_name: string;
  quantity: number | null;
  unit: string;
  storage_location_id: string | null;
  product_photo_id: string | null;
  best_before_date: string | null;
  expiry_type?: PantryExpiryType;
  brand: string;
  barcode: string;
  purchase_price: number | null;
  last_purchased_at: string | null;
  applied_movement_ids: string[];
  product_id?: string | null;
  category?: string;
  ingredients_text?: string;
  allergens?: string[];
  nutriments?: ProductNutriments;
  source_attribution?: string;
  created_at: string;
  updated_at: string;
}

export interface PantryItemDraft {
  name: string;
  quantity: number | null;
  unit: string;
  storage_location_id: string | null;
  best_before_date: string | null;
  expiry_type?: PantryExpiryType;
  brand?: string;
  barcode?: string;
  purchase_price?: number | null;
  last_purchased_at?: string | null;
  product_id?: string | null;
  category?: string;
  ingredients_text?: string;
  allergens?: string[];
  nutriments?: ProductNutriments;
  source_attribution?: string;
}

export interface LocationDeleteImpact {
  childLocations: StorageLocation[];
  directItemCount: number;
  descendantItemCount: number;
}

export type DeleteLocationStrategy =
  | { mode: 'abort' }
  | { mode: 'unassign' }
  | { mode: 'move'; targetLocationId: string | null };

export type PantryExpiryType = 'mhd' | 'use_by';

export type ExpiryStatus = 'none' | 'expired' | 'soon' | 'ok';

export function normalizeExpiryType(value: unknown): PantryExpiryType {
  return value === 'use_by' ? 'use_by' : 'mhd';
}



export function normalizePantryName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');
}

function normalizeBestBeforeDate(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error('Das Mindesthaltbarkeitsdatum muss das Format JJJJ-MM-TT haben.');
  }
  const [year, month, day] = trimmed.split('-').map(Number);
  const check = new Date(year, month - 1, day, 12);
  if (
    Number.isNaN(check.getTime()) ||
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    throw new Error('Das Mindesthaltbarkeitsdatum ist ungültig.');
  }
  return trimmed;
}

function normalizeQuantity(
  value: number | null | undefined,
  allowNegative = false,
): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || (!allowNegative && value < 0)) {
    throw new Error('Die Menge darf nicht negativ sein.');
  }
  return Math.round(value * 1000) / 1000;
}

function normalizePurchasePrice(value: number | null | undefined): number | null {
  if (value === null || value === undefined || value === ('' as unknown)) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Der Kaufpreis darf nicht negativ sein.');
  }
  return Math.round(num * 100) / 100;
}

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

function parseStringArrayJson(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map(v => String(v).trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function parseNutrimentsJson(raw: unknown): ProductNutriments {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as ProductNutriments;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ProductNutriments;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function getLocalTodayIso(reference = new Date()): string {
  const year = reference.getFullYear();
  const month = String(reference.getMonth() + 1).padStart(2, '0');
  const day = String(reference.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDaysUntilExpiry(
  bestBeforeDate: string | null,
  todayIso = getLocalTodayIso(),
): number | null {
  if (!bestBeforeDate || !/^\d{4}-\d{2}-\d{2}$/.test(bestBeforeDate)) {
    return null;
  }
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [ey, em, ed] = bestBeforeDate.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const expiryUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((expiryUtc - todayUtc) / 86400000);
}

export function getExpiryStatus(
  bestBeforeDate: string | null,
  todayIso = getLocalTodayIso(),
  soonThresholdDays = 7,
): ExpiryStatus {
  const days = getDaysUntilExpiry(bestBeforeDate, todayIso);
  if (days === null) return 'none';
  if (days < 0) return 'expired';
  if (days <= soonThresholdDays) return 'soon';
  return 'ok';
}

export function buildLocationPath(
  locationId: string | null,
  locations: StorageLocation[],
): string {
  if (!locationId) return '';
  const map = new Map(locations.map(loc => [loc.id, loc]));
  const parts: string[] = [];
  const visited = new Set<string>();

  let currentId: string | null = locationId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const node = map.get(currentId);
    if (!node) break;
    parts.unshift(node.name);
    currentId = node.parent_id;
  }

  return parts.join(' › ');
}

export function getDescendantLocationIds(
  rootId: string,
  locations: StorageLocation[],
): Set<string> {
  const result = new Set<string>();
  const childrenByParent = new Map<string, string[]>();

  for (const loc of locations) {
    if (!loc.parent_id) continue;
    const list = childrenByParent.get(loc.parent_id) ?? [];
    list.push(loc.id);
    childrenByParent.set(loc.parent_id, list);
  }

  const stack = [rootId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (result.has(current)) continue;
    result.add(current);
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      stack.push(childId);
    }
  }

  return result;
}

export function wouldCreateLocationCycle(
  locationId: string,
  proposedParentId: string | null,
  locations: StorageLocation[],
): boolean {
  if (!proposedParentId) return false;
  if (proposedParentId === locationId) return true;

  const map = new Map(locations.map(loc => [loc.id, loc]));
  const visited = new Set<string>();
  let cursor: string | null = proposedParentId;

  while (cursor && !visited.has(cursor)) {
    if (cursor === locationId) {
      return true;
    }
    visited.add(cursor);
    cursor = map.get(cursor)?.parent_id ?? null;
  }

  return false;
}

export class PantryRepository {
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

  public async getAllLocations(): Promise<StorageLocation[]> {
    const db = await this.connection();
    const result = await db.query(`
      SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at
      FROM storage_locations
      ORDER BY sort_order ASC, name COLLATE NOCASE ASC
    `);
    return ((result.values ?? []) as StorageLocation[]).map(row => ({
      ...row,
      parent_id: row.parent_id ?? null,
      sort_order: Number(row.sort_order ?? 0),
      photo_id: row.photo_id ?? null,
    }));
  }

  public async createLocation(
    draft: StorageLocationDraft,
    photo: StoredMediaAsset | null = null,
  ): Promise<string> {
    const name = draft.name.trim();
    if (!name) {
      throw new Error('Der Name des Lagerorts darf nicht leer sein.');
    }

    const parentId = draft.parent_id?.trim() || null;
    const sortOrder = Number.isFinite(draft.sort_order)
      ? Number(draft.sort_order)
      : 0;

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      if (parentId) {
        const parentRes = await db.query(
          'SELECT id FROM storage_locations WHERE id = ?',
          [parentId],
        );
        if ((parentRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte übergeordnete Lagerort existiert nicht.');
        }
      }

      if (photo) {
        await this.saveMediaAsset(db, photo);
      }

      await db.run(
        `INSERT INTO storage_locations
         (id, name, parent_id, sort_order, photo_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, name, parentId, sortOrder, photo?.mediaId ?? null, now, now],
        false,
      );

      await this.syncTracking.recordStorageLocationSnapshot(db, id);
      await db.commitTransaction();
      return id;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async updateLocation(
    id: string,
    draft: StorageLocationDraft,
    photoChange?: StoredMediaAsset | null,
  ): Promise<string | null> {
    if (!id.trim()) {
      throw new Error('Die Lagerort-ID darf nicht leer sein.');
    }
    const name = draft.name.trim();
    if (!name) {
      throw new Error('Der Name des Lagerorts darf nicht leer sein.');
    }

    const parentId = draft.parent_id?.trim() || null;
    const sortOrder = Number.isFinite(draft.sort_order)
      ? Number(draft.sort_order)
      : 0;

    const db = await this.connection();
    await db.beginTransaction();

    let previousPhotoId: string | null = null;

    try {
      const existingAllResult = await db.query(
        'SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at FROM storage_locations',
      );
      const allLocations = (existingAllResult.values ?? []) as StorageLocation[];
      const target = allLocations.find(loc => loc.id === id);

      if (!target) {
        throw new Error('Der Lagerort wurde nicht gefunden.');
      }

      if (parentId) {
        if (!allLocations.some(loc => loc.id === parentId)) {
          throw new Error('Der übergeordnete Lagerort wurde nicht gefunden.');
        }
        if (wouldCreateLocationCycle(id, parentId, allLocations)) {
          throw new Error(
            'Ein Lagerort kann nicht in sich selbst oder einen eigenen Unterort verschoben werden.',
          );
        }
      }

      previousPhotoId = target.photo_id ?? null;

      if (photoChange !== undefined) {
        if (photoChange && photoChange.mediaId !== previousPhotoId) {
          await this.saveMediaAsset(db, photoChange);
        }
        await db.run(
          'UPDATE storage_locations SET photo_id = ? WHERE id = ?',
          [photoChange?.mediaId ?? null, id],
          false,
        );
      }

      await db.run(
        `UPDATE storage_locations
         SET name = ?, parent_id = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        [name, parentId, sortOrder, new Date().toISOString(), id],
        false,
      );

      await this.syncTracking.recordStorageLocationSnapshot(db, id);
      await db.commitTransaction();

      if (
        photoChange !== undefined &&
        previousPhotoId &&
        previousPhotoId !== (photoChange?.mediaId ?? null)
      ) {
        return previousPhotoId;
      }
      return null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async getLocationDeleteImpact(
    id: string,
  ): Promise<LocationDeleteImpact> {
    const locations = await this.getAllLocations();
    const descendantIds = getDescendantLocationIds(id, locations);
    const childLocations = locations.filter(loc => loc.parent_id === id);

    const db = await this.connection();
    const directRes = await db.query(
      'SELECT COUNT(*) AS cnt FROM pantry_items WHERE storage_location_id = ?',
      [id],
    );
    const directItemCount = Number(
      ((directRes.values ?? [])[0] as { cnt?: number } | undefined)?.cnt ?? 0,
    );

    const idsArray = [...descendantIds];
    let descendantItemCount = directItemCount;
    if (idsArray.length > 0) {
      const placeholders = idsArray.map(() => '?').join(', ');
      const descRes = await db.query(
        `SELECT COUNT(*) AS cnt FROM pantry_items WHERE storage_location_id IN (${placeholders})`,
        idsArray,
      );
      descendantItemCount = Number(
        ((descRes.values ?? [])[0] as { cnt?: number } | undefined)?.cnt ?? 0,
      );
    }

    return {
      childLocations,
      directItemCount,
      descendantItemCount,
    };
  }

  public async deleteLocation(
    id: string,
    strategy: DeleteLocationStrategy = { mode: 'abort' },
  ): Promise<string | null> {
    if (!id.trim()) {
      throw new Error('Die Lagerort-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const allRes = await db.query(
        'SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at FROM storage_locations',
      );
      const allLocations = (allRes.values ?? []) as StorageLocation[];
      const target = allLocations.find(loc => loc.id === id);

      if (!target) {
        await db.commitTransaction();
        return null;
      }

      const childLocations = allLocations.filter(loc => loc.parent_id === id);
      const directItemsRes = await db.query(
        'SELECT COUNT(*) AS cnt FROM pantry_items WHERE storage_location_id = ?',
        [id],
      );
      const directItemCount = Number(
        ((directItemsRes.values ?? [])[0] as { cnt?: number } | undefined)?.cnt ?? 0,
      );

      const isNonEmpty = childLocations.length > 0 || directItemCount > 0;
      if (isNonEmpty && strategy.mode === 'abort') {
        throw new Error(
          'Dieser Lagerort enthält noch Unterorte oder Vorräte. Bitte wähle zuerst, was mit den Inhalten geschehen soll.',
        );
      }

      const now = new Date().toISOString();
      let moved = { pantryItemIds: [] as string[], childLocationIds: [] as string[] };

      if (strategy.mode === 'move') {
        const destinationId = strategy.targetLocationId?.trim() || null;
        if (destinationId) {
          if (!allLocations.some(loc => loc.id === destinationId)) {
            throw new Error('Der Ziel-Lagerort existiert nicht.');
          }
          const descendants = getDescendantLocationIds(id, allLocations);
          if (descendants.has(destinationId)) {
            throw new Error(
              'Inhalte können nicht in den gelöschten Ort oder einen seiner Unterorte verschoben werden.',
            );
          }
        }

        moved = await this.syncTracking.findMovedPantryAndLocationIds(db, id);

        await db.run(
          `UPDATE pantry_items
           SET storage_location_id = ?, updated_at = ?
           WHERE storage_location_id = ?`,
          [destinationId, now, id],
          false,
        );

        await db.run(
          `UPDATE storage_locations
           SET parent_id = ?, updated_at = ?
           WHERE parent_id = ?`,
          [destinationId, now, id],
          false,
        );
      } else if (strategy.mode === 'unassign') {
        moved = await this.syncTracking.findMovedPantryAndLocationIds(db, id);

        await db.run(
          `UPDATE pantry_items
           SET storage_location_id = NULL, updated_at = ?
           WHERE storage_location_id = ?`,
          [now, id],
          false,
        );

        await db.run(
          `UPDATE storage_locations
           SET parent_id = ?, updated_at = ?
           WHERE parent_id = ?`,
          [target.parent_id ?? null, now, id],
          false,
        );
      }

      await db.run(
        'DELETE FROM storage_locations WHERE id = ?',
        [id],
        false,
      );

      for (const itemId of moved.pantryItemIds) {
        await this.syncTracking.recordPantryItemSnapshot(db, itemId);
      }
      for (const childId of moved.childLocationIds) {
        await this.syncTracking.recordStorageLocationSnapshot(db, childId);
      }
      await this.syncTracking.recordStorageLocationDelete(db, id);

      await db.commitTransaction();
      return target.photo_id ?? null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  private mapPantryRow(row: Record<string, unknown>): PantryItem {
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      normalized_name: String(row.normalized_name ?? ''),
      quantity:
        row.quantity === null || row.quantity === undefined
          ? null
          : Number(row.quantity),
      unit: String(row.unit ?? ''),
      storage_location_id: row.storage_location_id ? String(row.storage_location_id) : null,
      product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
      best_before_date: row.best_before_date ? String(row.best_before_date) : null,
      expiry_type: normalizeExpiryType(row.expiry_type),
      brand: String(row.brand ?? ''),
      barcode: String(row.barcode ?? ''),
      purchase_price:
        row.purchase_price === null || row.purchase_price === undefined
          ? null
          : Number(row.purchase_price),
      last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
      applied_movement_ids: parseAppliedMovementIds(row.applied_movement_ids_json),
      product_id: row.product_id ? String(row.product_id) : null,
      category: String(row.category ?? ''),
      ingredients_text: String(row.ingredients_text ?? ''),
      allergens: parseStringArrayJson(row.allergens_json ?? row.allergens),
      nutriments: parseNutrimentsJson(row.nutriments_json ?? row.nutriments),
      source_attribution: String(row.source_attribution ?? ''),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    };
  }

  public async getAllItems(): Promise<PantryItem[]> {
    const db = await this.connection();
    const result = await db.query(`
      SELECT id, name, normalized_name, quantity, unit,
             storage_location_id, product_photo_id, best_before_date, expiry_type,
             brand, barcode, purchase_price, last_purchased_at,
             applied_movement_ids_json, product_id, category,
             ingredients_text, allergens_json, nutriments_json,
             source_attribution, created_at, updated_at
      FROM pantry_items
      ORDER BY
        CASE WHEN best_before_date IS NULL OR best_before_date = '' THEN 1 ELSE 0 END ASC,
        best_before_date ASC,
        name COLLATE NOCASE ASC
    `);

    return ((result.values ?? []) as Record<string, unknown>[]).map(row =>
      this.mapPantryRow(row),
    );
  }

  public async getUnassignedItems(): Promise<PantryItem[]> {
    const db = await this.connection();
    const result = await db.query(`
      SELECT id, name, normalized_name, quantity, unit,
             storage_location_id, product_photo_id, best_before_date, expiry_type,
             brand, barcode, purchase_price, last_purchased_at,
             applied_movement_ids_json, product_id, category,
             ingredients_text, allergens_json, nutriments_json,
             source_attribution, created_at, updated_at
      FROM pantry_items
      WHERE storage_location_id IS NULL OR trim(storage_location_id) = ''
      ORDER BY
        CASE WHEN last_purchased_at IS NULL OR last_purchased_at = '' THEN 1 ELSE 0 END ASC,
        last_purchased_at DESC,
        name COLLATE NOCASE ASC
    `);

    return ((result.values ?? []) as Record<string, unknown>[]).map(row =>
      this.mapPantryRow(row),
    );
  }

  public async assignStorageLocation(
    itemIds: string[],
    storageLocationId: string | null,
  ): Promise<number> {
    const cleanIds = Array.from(new Set(itemIds.map(id => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return 0;

    const targetLocId = storageLocationId?.trim() || null;
    const db = await this.connection();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      if (targetLocId) {
        const locRes = await db.query(
          'SELECT id FROM storage_locations WHERE id = ?',
          [targetLocId],
        );
        if ((locRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte Lagerort existiert nicht.');
        }
      }

      let updatedCount = 0;
      for (const itemId of cleanIds) {
        const res = await db.run(
          `UPDATE pantry_items
           SET storage_location_id = ?, updated_at = ?
           WHERE id = ?`,
          [targetLocId, now, itemId],
          false,
        );
        if ((res.changes?.changes ?? 0) > 0) {
          await this.syncTracking.recordPantryItemSnapshot(db, itemId);
          updatedCount += 1;
        }
      }

      await db.commitTransaction();
      return updatedCount;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async createItem(
    draft: PantryItemDraft,
    photo: StoredMediaAsset | null = null,
  ): Promise<string> {
    const name = draft.name.trim();
    if (!name) {
      throw new Error('Der Name des Vorrats darf nicht leer sein.');
    }

    const quantity = normalizeQuantity(draft.quantity);
    const unit = draft.unit.trim();
    const locationId = draft.storage_location_id?.trim() || null;
    const bestBeforeDate = normalizeBestBeforeDate(draft.best_before_date);
    const expiryType = normalizeExpiryType(draft.expiry_type);
    const brand = (draft.brand ?? '').trim();
    const barcode = (draft.barcode ?? '').trim();
    const purchasePrice = normalizePurchasePrice(draft.purchase_price);
    const lastPurchasedAt = draft.last_purchased_at?.trim() || null;
    const productId = draft.product_id?.trim() || null;
    const category = (draft.category ?? '').trim();
    const ingredientsText = (draft.ingredients_text ?? '').trim();
    const allergensJson = JSON.stringify(
      Array.isArray(draft.allergens)
        ? draft.allergens.map(a => String(a).trim()).filter(Boolean)
        : [],
    );
    const nutrimentsJson = JSON.stringify(draft.nutriments ?? {});
    const sourceAttribution = (draft.source_attribution ?? '').trim();

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      if (locationId) {
        const locRes = await db.query(
          'SELECT id FROM storage_locations WHERE id = ?',
          [locationId],
        );
        if ((locRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte Lagerort existiert nicht.');
        }
      }

      if (photo) {
        await this.saveMediaAsset(db, photo);
      }

      await db.run(
        `INSERT INTO pantry_items
         (id, name, normalized_name, quantity, unit,
          storage_location_id, product_photo_id, best_before_date, expiry_type,
          brand, barcode, purchase_price, last_purchased_at,
          applied_movement_ids_json, product_id, category,
          ingredients_text, allergens_json, nutriments_json,
          source_attribution, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          normalizePantryName(name),
          quantity,
          unit,
          locationId,
          photo?.mediaId ?? null,
          bestBeforeDate,
          expiryType,
          brand,
          barcode,
          purchasePrice,
          lastPurchasedAt,
          productId,
          category,
          ingredientsText,
          allergensJson,
          nutrimentsJson,
          sourceAttribution,
          now,
          now,
        ],
        false,
      );

      await this.syncTracking.recordPantryItemSnapshot(db, id);
      await db.commitTransaction();
      return id;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async updateItem(
    id: string,
    draft: PantryItemDraft,
    photoChange?: StoredMediaAsset | null,
  ): Promise<string | null> {
    if (!id.trim()) {
      throw new Error('Die Vorrats-ID darf nicht leer sein.');
    }

    const name = draft.name.trim();
    if (!name) {
      throw new Error('Der Name des Vorrats darf nicht leer sein.');
    }

    const unit = draft.unit.trim();
    const locationId = draft.storage_location_id?.trim() || null;
    const bestBeforeDate = normalizeBestBeforeDate(draft.best_before_date);

    const db = await this.connection();
    let allowNegative = false;
    if (draft.quantity !== null && draft.quantity !== undefined && draft.quantity < 0) {
      try {
        const settingRes = await db.query(
          `SELECT value_json FROM app_settings WHERE key = ? LIMIT 1`,
          [PANTRY_COOKING_DEDUCTION_SETTINGS_KEY],
        );
        const rawJson = (
          (settingRes.values ?? [])[0] as { value_json?: string } | undefined
        )?.value_json;
        if (rawJson) {
          const parsed = JSON.parse(rawJson) as { allowNegativeStock?: boolean };
          allowNegative = Boolean(parsed?.allowNegativeStock);
        }
      } catch {
        allowNegative = false;
      }
    }
    const quantity = normalizeQuantity(draft.quantity, allowNegative);

    await db.beginTransaction();

    let previousPhotoId: string | null = null;

    try {
      const existingRes = await db.query(
        `SELECT id, product_photo_id, expiry_type, brand, barcode, purchase_price, last_purchased_at,
                product_id, category, ingredients_text, allergens_json, nutriments_json, source_attribution
         FROM pantry_items WHERE id = ?`,
        [id],
      );
      const existing = (existingRes.values ?? [])[0] as
        | {
            id: string;
            product_photo_id?: string | null;
            expiry_type?: string;
            brand?: string;
            barcode?: string;
            purchase_price?: number | null;
            last_purchased_at?: string | null;
            product_id?: string | null;
            category?: string;
            ingredients_text?: string;
            allergens_json?: string;
            nutriments_json?: string;
            source_attribution?: string;
          }
        | undefined;

      if (!existing) {
        throw new Error('Der Vorratseintrag wurde nicht gefunden.');
      }

      if (locationId) {
        const locRes = await db.query(
          'SELECT id FROM storage_locations WHERE id = ?',
          [locationId],
        );
        if ((locRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte Lagerort existiert nicht.');
        }
      }

      previousPhotoId = existing.product_photo_id ?? null;

      if (photoChange !== undefined) {
        if (photoChange && photoChange.mediaId !== previousPhotoId) {
          await this.saveMediaAsset(db, photoChange);
        }
        await db.run(
          'UPDATE pantry_items SET product_photo_id = ? WHERE id = ?',
          [photoChange?.mediaId ?? null, id],
          false,
        );
      }

      const brand =
        draft.brand !== undefined ? draft.brand.trim() : String(existing.brand ?? '');
      const barcode =
        draft.barcode !== undefined ? draft.barcode.trim() : String(existing.barcode ?? '');
      const purchasePrice =
        draft.purchase_price !== undefined
          ? normalizePurchasePrice(draft.purchase_price)
          : existing.purchase_price === null || existing.purchase_price === undefined
            ? null
            : Number(existing.purchase_price);
      const lastPurchasedAt =
        draft.last_purchased_at !== undefined
          ? draft.last_purchased_at?.trim() || null
          : existing.last_purchased_at ?? null;
      const productId =
        draft.product_id !== undefined
          ? draft.product_id?.trim() || null
          : existing.product_id ?? null;
      const category =
        draft.category !== undefined ? draft.category.trim() : String(existing.category ?? '');
      const ingredientsText =
        draft.ingredients_text !== undefined
          ? draft.ingredients_text.trim()
          : String(existing.ingredients_text ?? '');
      const allergensJson =
        draft.allergens !== undefined
          ? JSON.stringify(draft.allergens.map(a => String(a).trim()).filter(Boolean))
          : String(existing.allergens_json ?? '[]');
      const nutrimentsJson =
        draft.nutriments !== undefined
          ? JSON.stringify(draft.nutriments ?? {})
          : String(existing.nutriments_json ?? '{}');
      const sourceAttribution =
        draft.source_attribution !== undefined
          ? draft.source_attribution.trim()
          : String(existing.source_attribution ?? '');

      const expiryType =
        draft.expiry_type !== undefined
          ? normalizeExpiryType(draft.expiry_type)
          : normalizeExpiryType(existing.expiry_type);

      await db.run(
        `UPDATE pantry_items
         SET name = ?, normalized_name = ?, quantity = ?, unit = ?,
             storage_location_id = ?, best_before_date = ?, expiry_type = ?,
             brand = ?, barcode = ?, purchase_price = ?, last_purchased_at = ?,
             product_id = ?, category = ?, ingredients_text = ?,
             allergens_json = ?, nutriments_json = ?, source_attribution = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          name,
          normalizePantryName(name),
          quantity,
          unit,
          locationId,
          bestBeforeDate,
          expiryType,
          brand,
          barcode,
          purchasePrice,
          lastPurchasedAt,
          productId,
          category,
          ingredientsText,
          allergensJson,
          nutrimentsJson,
          sourceAttribution,
          new Date().toISOString(),
          id,
        ],
        false,
      );

      await this.syncTracking.recordPantryItemSnapshot(db, id);
      await db.commitTransaction();

      if (
        photoChange !== undefined &&
        previousPhotoId &&
        previousPhotoId !== (photoChange?.mediaId ?? null)
      ) {
        return previousPhotoId;
      }

      return null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async deleteItem(id: string): Promise<string | null> {
    if (!id.trim()) {
      throw new Error('Die Vorrats-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    await db.beginTransaction();

    try {
      const existingRes = await db.query(
        'SELECT product_photo_id FROM pantry_items WHERE id = ?',
        [id],
      );
      const existing = (existingRes.values ?? [])[0] as
        | { product_photo_id?: string | null }
        | undefined;

      if (!existing) {
        await db.commitTransaction();
        return null;
      }

      await db.run('DELETE FROM pantry_items WHERE id = ?', [id], false);
      await this.syncTracking.recordPantryItemDelete(db, id);
      await db.commitTransaction();
      return existing.product_photo_id ?? null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
