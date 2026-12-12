import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import type { StoredMediaAsset } from './media-vault';
import {
  buildLocationPath,
  normalizePantryName,
  UNASSIGNED_STORAGE_LOCATION_LABEL,
  type PantryItem,
  type StorageLocation,
} from './pantry-repository';
import {
  areUnitsCompatible,
  combineQuantities,
  subtractQuantities,
} from './shopping-planner-service';
import { mapShoppingItemRow, normalizeShoppingItemName } from './shopping-repository';
import type {
  PantryMatchCandidate,
  PantryMatchCandidateSummary,
  PantryMatchConfidence,
  PantryStockMovementRecord,
  PantryStockMovementType,
  PurchaseCandidateAnalysis,
  ShoppingItem,
  ShoppingPurchaseRecord,
  ShoppingPurchaseStatus,
} from './shopping-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export type CompletePurchaseResolution = 'auto' | 'merge-pantry' | 'create-new';
export type CompletePurchaseRemainingMode = 'complete' | 'keep-remaining-open';

export interface CompletePurchaseInput {
  shoppingItemId: string;
  purchaseId?: string;
  boughtQuantity: number;
  unit?: string;
  resolution?: CompletePurchaseResolution;
  targetPantryItemId?: string | null;
  remainingMode?: CompletePurchaseRemainingMode;
  storageLocationId?: string | null;
  bestBeforeDate?: string | null;
  brand?: string;
  barcode?: string;
  purchasePrice?: number | null;
  photo?: StoredMediaAsset | null;
  purchasedAt?: string;
}

export interface CompletePurchaseResult {
  purchase: ShoppingPurchaseRecord;
  movement: PantryStockMovementRecord;
  shoppingItem: ShoppingItem;
  remainingOpenItem: ShoppingItem | null;
  pantryItemId: string;
  pantryCreated: boolean;
  previousQuantity: number | null;
  newQuantity: number | null;
  newUnit: string;
}

export interface UndoPurchaseResult {
  purchase: ShoppingPurchaseRecord;
  shoppingItem: ShoppingItem | null;
  pantryItemId: string | null;
  pantryRemoved: boolean;
  previousQuantity: number | null;
  newQuantity: number | null;
  clampedToZero: boolean;
  correctionNote: string;
}

function normalizePositiveBoughtQuantity(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Bitte gib eine gekaufte Menge größer als 0 an.');
  }
  return Math.round(num * 1000) / 1000;
}

function normalizeOptionalBestBeforeDate(value: string | null | undefined): string | null {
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

function normalizeOptionalPrice(value: number | null | undefined): number | null {
  if (value === null || value === undefined || value === ('' as unknown)) {
    return null;
  }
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

function areSimilarProductNames(normA: string, normB: string): boolean {
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const pluralSuffixes = ['e', 'en', 'n', 'er', 's'];
  for (const suffix of pluralSuffixes) {
    if (`${normA}${suffix}` === normB || `${normB}${suffix}` === normA) {
      return true;
    }
  }

  const tokensA = normA.split(' ').filter(t => t.length >= 3);
  const tokensB = normB.split(' ').filter(t => t.length >= 3);
  if (tokensA.length === 1 && tokensB.length > 1 && tokensB.includes(tokensA[0])) {
    return true;
  }
  if (tokensB.length === 1 && tokensA.length > 1 && tokensA.includes(tokensB[0])) {
    return true;
  }
  if (normA.length >= 5 && normB.length >= 5 && (normA.includes(normB) || normB.includes(normA))) {
    return true;
  }

  return false;
}

function toCandidateSummary(item: PantryItem): PantryMatchCandidateSummary {
  return {
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    storage_location_id: item.storage_location_id,
    best_before_date: item.best_before_date,
    brand: item.brand ?? '',
    barcode: item.barcode ?? '',
    purchase_price: item.purchase_price ?? null,
    last_purchased_at: item.last_purchased_at ?? null,
    product_photo_id: item.product_photo_id,
  };
}

export function findPantryPurchaseCandidates(
  input: {
    name: string;
    quantity: number;
    unit: string;
    barcode?: string;
    brand?: string;
    bestBeforeDate?: string | null;
  },
  pantryItems: PantryItem[],
  locations: StorageLocation[],
): PurchaseCandidateAnalysis {
  const normQuery = normalizePantryName(input.name);
  const cleanUnit = input.unit.trim();
  const cleanBarcode = (input.barcode ?? '').trim();
  const cleanBrand = normalizePantryName(input.brand ?? '');
  const cleanBestBefore = (input.bestBeforeDate ?? '').trim() || null;

  const exactMatches: PantryItem[] = [];
  const barcodeMatches: PantryItem[] = [];
  const similarMatches: PantryItem[] = [];

  for (const item of pantryItems) {
    const itemBarcode = (item.barcode ?? '').trim();
    if (cleanBarcode && itemBarcode && itemBarcode === cleanBarcode) {
      barcodeMatches.push(item);
      continue;
    }

    const itemNorm = item.normalized_name || normalizePantryName(item.name);
    if (itemNorm === normQuery) {
      exactMatches.push(item);
    } else if (areSimilarProductNames(normQuery, itemNorm)) {
      similarMatches.push(item);
    }
  }

  const allMatchedItems = [
    ...barcodeMatches,
    ...exactMatches,
    ...similarMatches,
  ];

  if (allMatchedItems.length === 0) {
    return {
      status: 'new-product',
      recommendedPantryItemId: null,
      candidates: [],
      incompatibilityWarning: null,
      explanation: 'Kein passender Vorratsartikel vorhanden – beim Kauf wird ein neuer Eintrag angelegt.',
    };
  }

  const candidates: PantryMatchCandidate[] = allMatchedItems.map(item => {
    const isBarcodeMatch =
      Boolean(cleanBarcode) && (item.barcode ?? '').trim() === cleanBarcode;
    const itemNorm = item.normalized_name || normalizePantryName(item.name);
    const isExactName = itemNorm === normQuery;
    const unitCompatible = areUnitsCompatible(item.unit, cleanUnit);
    const locationLabel = item.storage_location_id
      ? buildLocationPath(item.storage_location_id, locations) || 'Lagerort'
      : UNASSIGNED_STORAGE_LOCATION_LABEL;

    let matchConfidence: PantryMatchConfidence;
    let reason: string;
    let previewAfterQuantity: number | null = null;
    let previewAfterUnit = cleanUnit || item.unit;

    if (!unitCompatible) {
      matchConfidence = 'incompatible-unit';
      reason = `Einheit weicht ab (Vorrat: ${item.unit || 'ohne Einheit'}, Kauf: ${cleanUnit || 'ohne Einheit'})`;
    } else if (item.quantity === null) {
      matchConfidence = 'missing-quantity';
      reason = 'Vorhandener Vorrat hat bisher keine Mengenangabe';
      previewAfterQuantity = input.quantity;
      previewAfterUnit = cleanUnit || item.unit;
    } else if (isBarcodeMatch) {
      matchConfidence = 'exact-barcode';
      reason = 'Übereinstimmender Barcode';
      const combined = combineQuantities(item.quantity, item.unit, input.quantity, cleanUnit);
      previewAfterQuantity = combined.quantity;
      previewAfterUnit = combined.unit;
    } else if (isExactName) {
      const exactSameUnit =
        item.unit.trim().toLowerCase() === cleanUnit.trim().toLowerCase();
      matchConfidence = exactSameUnit ? 'exact-name-unit' : 'compatible-unit';
      reason = exactSameUnit
        ? 'Name und Einheit stimmen überein'
        : `Name stimmt überein, umrechenbar (${item.unit || '–'} + ${cleanUnit || '–'})`;
      const combined = combineQuantities(item.quantity, item.unit, input.quantity, cleanUnit);
      previewAfterQuantity = combined.quantity;
      previewAfterUnit = combined.unit;
    } else {
      matchConfidence = 'similar-name';
      reason = `Ähnlicher Produktname (${item.name})`;
      const combined = combineQuantities(item.quantity, item.unit, input.quantity, cleanUnit);
      previewAfterQuantity = combined.quantity;
      previewAfterUnit = combined.unit;
    }

    return {
      pantryItem: toCandidateSummary(item),
      matchConfidence,
      reason,
      unitCompatible,
      locationLabel,
      previewAfterQuantity,
      previewAfterUnit,
    };
  });

  const incompatibleCandidates = candidates.filter(c => !c.unitCompatible);
  const compatibleCandidates = candidates.filter(c => c.unitCompatible);
  const incompatibilityWarning =
    incompatibleCandidates.length > 0 && compatibleCandidates.length === 0
      ? `Die gekaufte Einheit (${cleanUnit || 'ohne Einheit'}) lässt sich nicht automatisch mit dem vorhandenen Vorrat (${incompatibleCandidates[0].pantryItem.unit || 'ohne Einheit'}) zusammenführen. Bitte wähle „Als neuen Vorratsartikel anlegen“ oder passe die Einheit an.`
      : null;

  // Prüfen, ob genau 1 eindeutiger, konfliktfreier Treffer vorliegt.
  const exactOrBarcode = candidates.filter(
    c =>
      c.matchConfidence === 'exact-barcode' ||
      c.matchConfidence === 'exact-name-unit' ||
      c.matchConfidence === 'compatible-unit',
  );

  if (candidates.length === 1 && exactOrBarcode.length === 1) {
    const only = exactOrBarcode[0];
    const candBrand = normalizePantryName(only.pantryItem.brand ?? '');
    const candMhd = only.pantryItem.best_before_date ?? null;
    const brandConflict = Boolean(cleanBrand && candBrand && cleanBrand !== candBrand);
    const mhdConflict = Boolean(cleanBestBefore && candMhd && cleanBestBefore !== candMhd);

    if (!brandConflict && !mhdConflict) {
      return {
        status: 'unique-match',
        recommendedPantryItemId: only.pantryItem.id,
        candidates,
        incompatibilityWarning: null,
        explanation: `Eindeutige Übereinstimmung mit „${only.pantryItem.name}“ (${only.locationLabel}).`,
      };
    }

    const diffReason = brandConflict && mhdConflict
      ? 'Marke und Mindesthaltbarkeitsdatum weichen vom vorhandenen Eintrag ab.'
      : brandConflict
        ? 'Die Marke weicht vom vorhandenen Eintrag ab.'
        : 'Das Mindesthaltbarkeitsdatum weicht vom vorhandenen Eintrag ab.';

    return {
      status: 'ambiguous',
      recommendedPantryItemId: only.pantryItem.id,
      candidates,
      incompatibilityWarning: null,
      explanation: `${diffReason} Bitte bestätige, ob der Bestand zusammengeführt oder ein neuer Vorrat angelegt werden soll.`,
    };
  }

  return {
    status: 'ambiguous',
    recommendedPantryItemId: compatibleCandidates[0]?.pantryItem.id ?? null,
    candidates,
    incompatibilityWarning,
    explanation: incompatibilityWarning
      ? incompatibilityWarning
      : candidates.length > 1
        ? `Es wurden ${candidates.length} mögliche Vorratseinträge gefunden. Bitte wähle das Ziel oder lege einen neuen Eintrag an.`
        : 'Der gefundene Vorratseintrag erfordert eine kurze Bestätigung.',
  };
}

export function mapShoppingPurchaseRow(row: Record<string, unknown>): ShoppingPurchaseRecord {
  const status: ShoppingPurchaseStatus =
    row.status === 'reverted' ? 'reverted' : 'active';
  return {
    id: String(row.id),
    shopping_item_id: row.shopping_item_id ? String(row.shopping_item_id) : null,
    pantry_item_id: row.pantry_item_id ? String(row.pantry_item_id) : null,
    item_name: String(row.item_name ?? ''),
    bought_quantity: Number(row.bought_quantity ?? 0),
    unit: String(row.unit ?? ''),
    purchased_at: String(row.purchased_at ?? ''),
    device_id: String(row.device_id ?? ''),
    stock_movement_id: String(row.stock_movement_id ?? ''),
    status,
    reverted_at: row.reverted_at ? String(row.reverted_at) : null,
    reverted_by_device_id: String(row.reverted_by_device_id ?? ''),
    correction_note: String(row.correction_note ?? ''),
    best_before_date: row.best_before_date ? String(row.best_before_date) : null,
    purchase_price:
      row.purchase_price === null || row.purchase_price === undefined
        ? null
        : Number(row.purchase_price),
    brand: String(row.brand ?? ''),
    barcode: String(row.barcode ?? ''),
    storage_location_id: row.storage_location_id ? String(row.storage_location_id) : null,
    product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export function mapPantryStockMovementRow(
  row: Record<string, unknown>,
): PantryStockMovementRecord {
  const rawType = String(row.movement_type ?? 'purchase');
  const movement_type: PantryStockMovementType =
    rawType === 'purchase_undo' ||
    rawType === 'manual_adjustment' ||
    rawType === 'correction'
      ? rawType
      : 'purchase';
  return {
    id: String(row.id),
    pantry_item_id: String(row.pantry_item_id ?? ''),
    purchase_id: row.purchase_id ? String(row.purchase_id) : null,
    movement_type,
    delta_quantity: Number(row.delta_quantity ?? 0),
    applied_delta: Number(row.applied_delta ?? 0),
    unit: String(row.unit ?? ''),
    occurred_at: String(row.occurred_at ?? ''),
    device_id: String(row.device_id ?? ''),
    note: String(row.note ?? ''),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

const SHOPPING_SELECT_COLUMNS = `
  id, name, normalized_name, quantity, unit, category, note,
  preferred_store, recipe_id, recipe_name, status, checked_at,
  archived_at, bought_quantity, bought_at, bought_by_device_id,
  purchase_id, pantry_item_id, brand, barcode, purchase_price,
  best_before_date, storage_location_id, product_photo_id,
  created_by_device_id, updated_by_device_id, created_at, updated_at
`;

export class ShoppingPurchaseService {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  private async saveMediaAsset(
    db: ISQLiteDBConnection,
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

  private async readShoppingItem(
    db: ISQLiteDBConnection,
    id: string,
  ): Promise<ShoppingItem | null> {
    const res = await db.query(
      `SELECT ${SHOPPING_SELECT_COLUMNS} FROM shopping_items WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? mapShoppingItemRow(row) : null;
  }

  private async readPantryItem(
    db: ISQLiteDBConnection,
    id: string,
  ): Promise<PantryItem | null> {
    const res = await db.query(
      `SELECT id, name, normalized_name, quantity, unit,
              storage_location_id, product_photo_id, best_before_date,
              brand, barcode, purchase_price, last_purchased_at,
              applied_movement_ids_json, created_at, updated_at
       FROM pantry_items WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) return null;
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
      brand: String(row.brand ?? ''),
      barcode: String(row.barcode ?? ''),
      purchase_price:
        row.purchase_price === null || row.purchase_price === undefined
          ? null
          : Number(row.purchase_price),
      last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
      applied_movement_ids: parseAppliedMovementIds(row.applied_movement_ids_json),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    };
  }

  private async readPurchase(
    db: ISQLiteDBConnection,
    id: string,
  ): Promise<ShoppingPurchaseRecord | null> {
    const res = await db.query(
      `SELECT * FROM shopping_purchases WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? mapShoppingPurchaseRow(row) : null;
  }

  private async readMovement(
    db: ISQLiteDBConnection,
    id: string,
  ): Promise<PantryStockMovementRecord | null> {
    const res = await db.query(
      `SELECT * FROM pantry_stock_movements WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? mapPantryStockMovementRow(row) : null;
  }

  public async analyzePurchaseCandidates(
    shoppingItemId: string,
    overrides?: {
      quantity?: number;
      unit?: string;
      barcode?: string;
      brand?: string;
      bestBeforeDate?: string | null;
    },
  ): Promise<PurchaseCandidateAnalysis> {
    const db = await this.connection();
    const item = await this.readShoppingItem(db, shoppingItemId);
    if (!item) {
      throw new Error('Der Einkaufsartikel wurde nicht gefunden.');
    }

    const pantryRes = await db.query(
      `SELECT id, name, normalized_name, quantity, unit,
              storage_location_id, product_photo_id, best_before_date,
              brand, barcode, purchase_price, last_purchased_at,
              applied_movement_ids_json, created_at, updated_at
       FROM pantry_items
       ORDER BY name COLLATE NOCASE ASC`,
    );
    const pantryItems: PantryItem[] = (
      (pantryRes.values ?? []) as Record<string, unknown>[]
    ).map(row => ({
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
      brand: String(row.brand ?? ''),
      barcode: String(row.barcode ?? ''),
      purchase_price:
        row.purchase_price === null || row.purchase_price === undefined
          ? null
          : Number(row.purchase_price),
      last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
      applied_movement_ids: parseAppliedMovementIds(row.applied_movement_ids_json),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }));

    const locRes = await db.query(
      `SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at
       FROM storage_locations
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
    );
    const locations = ((locRes.values ?? []) as StorageLocation[]).map(row => ({
      ...row,
      parent_id: row.parent_id ?? null,
      sort_order: Number(row.sort_order ?? 0),
      photo_id: row.photo_id ?? null,
    }));

    const qty = overrides?.quantity ?? item.quantity ?? 1;
    const unit = (overrides?.unit ?? item.unit).trim();

    return findPantryPurchaseCandidates(
      {
        name: item.name,
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
        unit,
        barcode: overrides?.barcode ?? item.barcode,
        brand: overrides?.brand ?? item.brand,
        bestBeforeDate: overrides?.bestBeforeDate ?? item.best_before_date,
      },
      pantryItems,
      locations,
    );
  }

  public async completePurchase(
    input: CompletePurchaseInput,
  ): Promise<CompletePurchaseResult> {
    const boughtQuantity = normalizePositiveBoughtQuantity(input.boughtQuantity);
    const bestBeforeDate = normalizeOptionalBestBeforeDate(input.bestBeforeDate);
    const purchasePrice = normalizeOptionalPrice(input.purchasePrice);
    const now = new Date().toISOString();
    const purchasedAt = input.purchasedAt?.trim() || now;

    const db = await this.connection();
    await db.beginTransaction();
    try {
      // Idempotenz bei wiederholter Übergabe derselben Kauf-ID
      if (input.purchaseId?.trim()) {
        const existingPurchase = await this.readPurchase(db, input.purchaseId.trim());
        if (existingPurchase) {
          const existingMovement = await this.readMovement(
            db,
            existingPurchase.stock_movement_id,
          );
          const existingShopping = existingPurchase.shopping_item_id
            ? await this.readShoppingItem(db, existingPurchase.shopping_item_id)
            : null;
          const existingPantry = existingPurchase.pantry_item_id
            ? await this.readPantryItem(db, existingPurchase.pantry_item_id)
            : null;
          if (existingMovement && existingShopping && existingPantry) {
            await db.commitTransaction();
            return {
              purchase: existingPurchase,
              movement: existingMovement,
              shoppingItem: existingShopping,
              remainingOpenItem: null,
              pantryItemId: existingPantry.id,
              pantryCreated: false,
              previousQuantity: existingPantry.quantity,
              newQuantity: existingPantry.quantity,
              newUnit: existingPantry.unit,
            };
          }
        }
      }

      const shoppingItem = await this.readShoppingItem(db, input.shoppingItemId);
      if (!shoppingItem) {
        throw new Error('Der Einkaufsartikel wurde nicht gefunden.');
      }

      if (shoppingItem.status === 'bought' && shoppingItem.purchase_id) {
        const existingActive = await this.readPurchase(db, shoppingItem.purchase_id);
        if (existingActive && existingActive.status === 'active') {
          throw new Error('Dieser Einkaufsartikel wurde bereits als gekauft verbucht.');
        }
      }

      const boughtUnit = (input.unit !== undefined ? input.unit : shoppingItem.unit).trim();
      const brand = (input.brand !== undefined ? input.brand : shoppingItem.brand).trim();
      const barcode = (input.barcode !== undefined ? input.barcode : shoppingItem.barcode).trim();
      const requestedLocationId =
        input.storageLocationId !== undefined
          ? input.storageLocationId?.trim() || null
          : shoppingItem.storage_location_id ?? null;

      if (requestedLocationId) {
        const locRes = await db.query(
          'SELECT id FROM storage_locations WHERE id = ?',
          [requestedLocationId],
        );
        if ((locRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte Lagerort existiert nicht.');
        }
      }

      let photoId = shoppingItem.product_photo_id ?? null;
      if (input.photo) {
        await this.saveMediaAsset(db, input.photo);
        photoId = input.photo.mediaId;
      }

      const resolution = input.resolution ?? 'auto';
      let targetPantryId: string | null = input.targetPantryItemId?.trim() || null;

      if (resolution === 'auto' && !targetPantryId) {
        const pantryRes = await db.query(
          `SELECT id, name, normalized_name, quantity, unit,
                  storage_location_id, product_photo_id, best_before_date,
                  brand, barcode, purchase_price, last_purchased_at,
                  applied_movement_ids_json, created_at, updated_at
           FROM pantry_items`,
        );
        const allPantry: PantryItem[] = (
          (pantryRes.values ?? []) as Record<string, unknown>[]
        ).map(row => ({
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
          brand: String(row.brand ?? ''),
          barcode: String(row.barcode ?? ''),
          purchase_price:
            row.purchase_price === null || row.purchase_price === undefined
              ? null
              : Number(row.purchase_price),
          last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
          applied_movement_ids: parseAppliedMovementIds(row.applied_movement_ids_json),
          created_at: String(row.created_at ?? ''),
          updated_at: String(row.updated_at ?? ''),
        }));
        const locRes = await db.query(
          `SELECT id, name, parent_id, sort_order, photo_id, created_at, updated_at
           FROM storage_locations`,
        );
        const locations = (locRes.values ?? []) as StorageLocation[];
        const analysis = findPantryPurchaseCandidates(
          {
            name: shoppingItem.name,
            quantity: boughtQuantity,
            unit: boughtUnit,
            barcode,
            brand,
            bestBeforeDate,
          },
          allPantry,
          locations,
        );
        if (analysis.status === 'unique-match' && analysis.recommendedPantryItemId) {
          targetPantryId = analysis.recommendedPantryItemId;
        } else if (analysis.status === 'ambiguous') {
          throw new Error(analysis.explanation);
        }
      }

      if (resolution === 'merge-pantry' && !targetPantryId) {
        throw new Error('Bitte wähle den vorhandenen Vorratsartikel aus.');
      }
      if (resolution === 'create-new') {
        targetPantryId = null;
      }

      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const purchaseId = input.purchaseId?.trim() || makeUuid();
      const movementId = makeUuid();

      let pantryCreated = false;
      let previousQuantity: number | null = null;
      let newQuantity: number | null = boughtQuantity;
      let newUnit = boughtUnit;
      let finalPantryId: string;
      let finalLocationId: string | null = requestedLocationId;

      if (targetPantryId) {
        const existingPantry = await this.readPantryItem(db, targetPantryId);
        if (!existingPantry) {
          throw new Error('Der ausgewählte Vorratsartikel existiert nicht mehr.');
        }
        if (!areUnitsCompatible(existingPantry.unit, boughtUnit)) {
          throw new Error(
            `Die Einheiten „${boughtUnit || 'ohne Einheit'}“ und „${existingPantry.unit || 'ohne Einheit'}“ sind nicht kompatibel und können nicht automatisch umgerechnet werden.`,
          );
        }

        previousQuantity = existingPantry.quantity;
        const combined = combineQuantities(
          existingPantry.quantity,
          existingPantry.unit,
          boughtQuantity,
          boughtUnit,
        );
        newQuantity = combined.quantity;
        newUnit = combined.unit;
        finalPantryId = existingPantry.id;
        finalLocationId =
          input.storageLocationId !== undefined && input.storageLocationId?.trim()
            ? input.storageLocationId.trim()
            : existingPantry.storage_location_id;

        const nextMovementIds = Array.from(
          new Set([...existingPantry.applied_movement_ids, movementId]),
        );

        await db.run(
          `UPDATE pantry_items
           SET quantity = ?,
               unit = ?,
               storage_location_id = ?,
               product_photo_id = ?,
               best_before_date = ?,
               brand = ?,
               barcode = ?,
               purchase_price = ?,
               last_purchased_at = ?,
               applied_movement_ids_json = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            newQuantity,
            newUnit,
            finalLocationId,
            photoId ?? existingPantry.product_photo_id,
            bestBeforeDate ?? existingPantry.best_before_date,
            brand || existingPantry.brand,
            barcode || existingPantry.barcode,
            purchasePrice ?? existingPantry.purchase_price,
            purchasedAt,
            JSON.stringify(nextMovementIds),
            now,
            finalPantryId,
          ],
          false,
        );
      } else {
        pantryCreated = true;
        finalPantryId = makeUuid();
        newQuantity = boughtQuantity;
        newUnit = boughtUnit;

        await db.run(
          `INSERT INTO pantry_items (
            id, name, normalized_name, quantity, unit,
            storage_location_id, product_photo_id, best_before_date,
            brand, barcode, purchase_price, last_purchased_at,
            applied_movement_ids_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            finalPantryId,
            shoppingItem.name,
            normalizePantryName(shoppingItem.name),
            newQuantity,
            newUnit,
            finalLocationId,
            photoId,
            bestBeforeDate,
            brand,
            barcode,
            purchasePrice,
            purchasedAt,
            JSON.stringify([movementId]),
            now,
            now,
          ],
          false,
        );
      }

      // Bestandsbewegung protokollieren
      await db.run(
        `INSERT INTO pantry_stock_movements (
          id, pantry_item_id, purchase_id, movement_type,
          delta_quantity, applied_delta, unit, occurred_at,
          device_id, note, created_at, updated_at
        ) VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          movementId,
          finalPantryId,
          purchaseId,
          boughtQuantity,
          boughtQuantity,
          boughtUnit,
          purchasedAt,
          identity.device_id,
          `Einkauf: ${shoppingItem.name}`,
          now,
          now,
        ],
        false,
      );

      // Kaufereignis protokollieren
      await db.run(
        `INSERT INTO shopping_purchases (
          id, shopping_item_id, pantry_item_id, item_name,
          bought_quantity, unit, purchased_at, device_id,
          stock_movement_id, status, reverted_at, reverted_by_device_id,
          correction_note, best_before_date, purchase_price,
          brand, barcode, storage_location_id, product_photo_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, '', '', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          purchaseId,
          shoppingItem.id,
          finalPantryId,
          shoppingItem.name,
          boughtQuantity,
          boughtUnit,
          purchasedAt,
          identity.device_id,
          movementId,
          bestBeforeDate,
          purchasePrice,
          brand,
          barcode,
          finalLocationId,
          photoId,
          now,
          now,
        ],
        false,
      );

      // Teilkauf: optional Restmenge als neuen offenen Einkaufsartikel behalten
      let remainingOpenItem: ShoppingItem | null = null;
      const shouldKeepRemaining =
        input.remainingMode === 'keep-remaining-open' &&
        shoppingItem.quantity !== null &&
        areUnitsCompatible(shoppingItem.unit, boughtUnit);

      if (shouldKeepRemaining && shoppingItem.quantity !== null) {
        const sub = subtractQuantities(
          shoppingItem.quantity,
          shoppingItem.unit,
          boughtQuantity,
          boughtUnit,
        );
        if (
          sub.compatible &&
          sub.remainingQuantity !== null &&
          sub.remainingQuantity > 0
        ) {
          const remainderId = makeUuid();
          await db.run(
            `INSERT INTO shopping_items (
              id, name, normalized_name, quantity, unit, category, note,
              preferred_store, recipe_id, recipe_name, status, checked_at,
              archived_at, bought_quantity, bought_at, bought_by_device_id,
              purchase_id, pantry_item_id, brand, barcode, purchase_price,
              best_before_date, storage_location_id, product_photo_id,
              created_by_device_id, updated_by_device_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, NULL, NULL, '', NULL, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
            [
              remainderId,
              shoppingItem.name,
              normalizeShoppingItemName(shoppingItem.name),
              sub.remainingQuantity,
              sub.remainingUnit || shoppingItem.unit,
              shoppingItem.category,
              shoppingItem.note,
              shoppingItem.preferred_store,
              shoppingItem.recipe_id,
              shoppingItem.recipe_name,
              brand,
              barcode,
              purchasePrice,
              finalLocationId,
              photoId,
              identity.device_id,
              identity.device_id,
              now,
              now,
            ],
            false,
          );
          await this.syncTracking.recordShoppingItemSnapshot(db, remainderId);
          remainingOpenItem = await this.readShoppingItem(db, remainderId);
        }
      }

      // Gekauften Artikel als 'bought' markieren und verknüpfen
      await db.run(
        `UPDATE shopping_items
         SET status = 'bought',
             checked_at = COALESCE(checked_at, ?),
             archived_at = NULL,
             bought_quantity = ?,
             bought_at = ?,
             bought_by_device_id = ?,
             purchase_id = ?,
             pantry_item_id = ?,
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
          purchasedAt,
          boughtQuantity,
          purchasedAt,
          identity.device_id,
          purchaseId,
          finalPantryId,
          brand,
          barcode,
          purchasePrice,
          bestBeforeDate,
          finalLocationId,
          photoId,
          identity.device_id,
          now,
          shoppingItem.id,
        ],
        false,
      );

      await this.syncTracking.recordPantryItemSnapshot(db, finalPantryId);
      await this.syncTracking.recordShoppingItemSnapshot(db, shoppingItem.id);
      await this.syncTracking.recordShoppingPurchaseSnapshot(db, purchaseId);
      await this.syncTracking.recordPantryStockMovementSnapshot(db, movementId);

      const savedPurchase = await this.readPurchase(db, purchaseId);
      const savedMovement = await this.readMovement(db, movementId);
      const savedShopping = await this.readShoppingItem(db, shoppingItem.id);

      if (!savedPurchase || !savedMovement || !savedShopping) {
        throw new Error('Der Kaufvorgang konnte nicht vollständig gespeichert werden.');
      }

      await db.commitTransaction();
      return {
        purchase: savedPurchase,
        movement: savedMovement,
        shoppingItem: savedShopping,
        remainingOpenItem,
        pantryItemId: finalPantryId,
        pantryCreated,
        previousQuantity,
        newQuantity,
        newUnit,
      };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async undoPurchase(options: {
    shoppingItemId?: string;
    purchaseId?: string;
  }): Promise<UndoPurchaseResult> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      let targetPurchase: ShoppingPurchaseRecord | null = null;
      if (options.purchaseId?.trim()) {
        targetPurchase = await this.readPurchase(db, options.purchaseId.trim());
      } else if (options.shoppingItemId?.trim()) {
        const item = await this.readShoppingItem(db, options.shoppingItemId.trim());
        if (item?.purchase_id) {
          targetPurchase = await this.readPurchase(db, item.purchase_id);
        }
        if (!targetPurchase) {
          const fallbackRes = await db.query(
            `SELECT * FROM shopping_purchases
             WHERE shopping_item_id = ? AND status = 'active'
             ORDER BY purchased_at DESC LIMIT 1`,
            [options.shoppingItemId.trim()],
          );
          const row = (fallbackRes.values ?? [])[0] as Record<string, unknown> | undefined;
          if (row) targetPurchase = mapShoppingPurchaseRow(row);
        }
      }

      if (!targetPurchase) {
        throw new Error('Kein zugehöriger Kaufvorgang gefunden.');
      }

      if (targetPurchase.status === 'reverted') {
        const item = targetPurchase.shopping_item_id
          ? await this.readShoppingItem(db, targetPurchase.shopping_item_id)
          : null;
        await db.commitTransaction();
        return {
          purchase: targetPurchase,
          shoppingItem: item,
          pantryItemId: targetPurchase.pantry_item_id,
          pantryRemoved: false,
          previousQuantity: null,
          newQuantity: null,
          clampedToZero: false,
          correctionNote: targetPurchase.correction_note,
        };
      }

      const identity = await this.syncTracking.getOrCreateLocalIdentity(db);
      const now = new Date().toISOString();
      let pantryRemoved = false;
      let previousQuantity: number | null = null;
      let newQuantity: number | null = null;
      let clampedToZero = false;
      let correctionNote = '';

      if (targetPurchase.pantry_item_id) {
        const pantry = await this.readPantryItem(db, targetPurchase.pantry_item_id);
        if (pantry) {
          previousQuantity = pantry.quantity;
          const undoMoveId = makeUuid();

          const allMovesRes = await db.query(
            `SELECT COUNT(*) AS cnt FROM pantry_stock_movements WHERE pantry_item_id = ?`,
            [pantry.id],
          );
          const moveCount = Number(
            ((allMovesRes.values ?? [])[0] as { cnt?: number } | undefined)?.cnt ?? 0,
          );

          const sub = subtractQuantities(
            pantry.quantity,
            pantry.unit,
            targetPurchase.bought_quantity,
            targetPurchase.unit,
          );

          if (!sub.compatible) {
            correctionNote =
              'Der Vorratseintrag wurde zwischenzeitlich auf eine andere Einheit umgestellt; Kaufstatus zurückgesetzt.';
            newQuantity = pantry.quantity;

            await db.run(
              `INSERT INTO pantry_stock_movements (
                id, pantry_item_id, purchase_id, movement_type,
                delta_quantity, applied_delta, unit, occurred_at,
                device_id, note, created_at, updated_at
              ) VALUES (?, ?, ?, 'purchase_undo', ?, 0, ?, ?, ?, ?, ?, ?)`,
              [
                undoMoveId,
                pantry.id,
                targetPurchase.id,
                -targetPurchase.bought_quantity,
                targetPurchase.unit,
                now,
                identity.device_id,
                correctionNote,
                now,
                now,
              ],
              false,
            );
            await this.syncTracking.recordPantryStockMovementSnapshot(db, undoMoveId);
          } else {
            clampedToZero = sub.clampedToZero;
            newQuantity = sub.remainingQuantity;

            if (sub.clampedToZero) {
              correctionNote = `Teilbestand bereits verbraucht: Storno von ${targetPurchase.bought_quantity}${targetPurchase.unit ? ` ${targetPurchase.unit}` : ''} wurde sicher auf 0 begrenzt (abgezogen: ${sub.appliedRemovedQuantity}${targetPurchase.unit ? ` ${targetPurchase.unit}` : ''}).`;
            }

            const isSoleUnmodifiedAutoCreated =
              moveCount <= 1 &&
              !sub.clampedToZero &&
              sub.remainingQuantity === 0 &&
              pantry.created_at === pantry.updated_at;

            await db.run(
              `INSERT INTO pantry_stock_movements (
                id, pantry_item_id, purchase_id, movement_type,
                delta_quantity, applied_delta, unit, occurred_at,
                device_id, note, created_at, updated_at
              ) VALUES (?, ?, ?, 'purchase_undo', ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                undoMoveId,
                pantry.id,
                targetPurchase.id,
                -targetPurchase.bought_quantity,
                -sub.appliedRemovedQuantity,
                targetPurchase.unit,
                now,
                identity.device_id,
                correctionNote || `Kauf storniert: ${targetPurchase.item_name}`,
                now,
                now,
              ],
              false,
            );
            await this.syncTracking.recordPantryStockMovementSnapshot(db, undoMoveId);

            if (sub.clampedToZero) {
              const correctionMoveId = makeUuid();
              const diffDelta =
                Math.round((targetPurchase.bought_quantity - sub.appliedRemovedQuantity) * 1000) /
                1000;
              await db.run(
                `INSERT INTO pantry_stock_movements (
                  id, pantry_item_id, purchase_id, movement_type,
                  delta_quantity, applied_delta, unit, occurred_at,
                  device_id, note, created_at, updated_at
                ) VALUES (?, ?, ?, 'correction', ?, 0, ?, ?, ?, ?, ?, ?)`,
                [
                  correctionMoveId,
                  pantry.id,
                  targetPurchase.id,
                  diffDelta,
                  targetPurchase.unit,
                  now,
                  identity.device_id,
                  correctionNote,
                  now,
                  now,
                ],
                false,
              );
              await this.syncTracking.recordPantryStockMovementSnapshot(db, correctionMoveId);
            }

            if (isSoleUnmodifiedAutoCreated) {
              await db.run('DELETE FROM pantry_items WHERE id = ?', [pantry.id], false);
              await this.syncTracking.recordPantryItemDelete(db, pantry.id);
              pantryRemoved = true;
            } else {
              const nextMovementIds = Array.from(
                new Set([...pantry.applied_movement_ids, undoMoveId]),
              );
              await db.run(
                `UPDATE pantry_items
                 SET quantity = ?,
                     unit = ?,
                     applied_movement_ids_json = ?,
                     updated_at = ?
                 WHERE id = ?`,
                [
                  sub.remainingQuantity,
                  sub.remainingUnit || pantry.unit,
                  JSON.stringify(nextMovementIds),
                  now,
                  pantry.id,
                ],
                false,
              );
              await this.syncTracking.recordPantryItemSnapshot(db, pantry.id);
            }
          }
        } else {
          correctionNote =
            'Der verknüpfte Vorratsartikel wurde bereits entfernt; Einkaufsstatus wieder geöffnet.';
        }
      }

      await db.run(
        `UPDATE shopping_purchases
         SET status = 'reverted',
             reverted_at = ?,
             reverted_by_device_id = ?,
             correction_note = ?,
             updated_at = ?
         WHERE id = ?`,
        [now, identity.device_id, correctionNote, now, targetPurchase.id],
        false,
      );
      await this.syncTracking.recordShoppingPurchaseSnapshot(db, targetPurchase.id);

      let updatedItem: ShoppingItem | null = null;
      if (targetPurchase.shopping_item_id) {
        const existingItem = await this.readShoppingItem(
          db,
          targetPurchase.shopping_item_id,
        );
        if (existingItem) {
          await db.run(
            `UPDATE shopping_items
             SET status = 'open',
                 checked_at = NULL,
                 archived_at = NULL,
                 bought_quantity = NULL,
                 bought_at = NULL,
                 bought_by_device_id = '',
                 purchase_id = NULL,
                 pantry_item_id = NULL,
                 updated_by_device_id = ?,
                 updated_at = ?
             WHERE id = ?`,
            [identity.device_id, now, existingItem.id],
            false,
          );
          await this.syncTracking.recordShoppingItemSnapshot(db, existingItem.id);
          updatedItem = await this.readShoppingItem(db, existingItem.id);
        }
      }

      const updatedPurchase = await this.readPurchase(db, targetPurchase.id);
      if (!updatedPurchase) {
        throw new Error('Stornierter Kauf konnte nicht gelesen werden.');
      }

      await db.commitTransaction();
      return {
        purchase: updatedPurchase,
        shoppingItem: updatedItem,
        pantryItemId: targetPurchase.pantry_item_id,
        pantryRemoved,
        previousQuantity,
        newQuantity,
        clampedToZero,
        correctionNote,
      };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async listPurchases(options?: {
    shoppingItemId?: string;
    pantryItemId?: string;
  }): Promise<ShoppingPurchaseRecord[]> {
    const db = await this.connection();
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (options?.shoppingItemId) {
      clauses.push('shopping_item_id = ?');
      params.push(options.shoppingItemId);
    }
    if (options?.pantryItemId) {
      clauses.push('pantry_item_id = ?');
      params.push(options.pantryItemId);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await db.query(
      `SELECT * FROM shopping_purchases ${where} ORDER BY purchased_at DESC, created_at DESC`,
      params,
    );
    return ((res.values ?? []) as Record<string, unknown>[]).map(
      mapShoppingPurchaseRow,
    );
  }

  public async listStockMovements(
    pantryItemId?: string,
  ): Promise<PantryStockMovementRecord[]> {
    const db = await this.connection();
    const res = pantryItemId
      ? await db.query(
          `SELECT * FROM pantry_stock_movements
           WHERE pantry_item_id = ?
           ORDER BY occurred_at DESC, created_at DESC`,
          [pantryItemId],
        )
      : await db.query(
          `SELECT * FROM pantry_stock_movements
           ORDER BY occurred_at DESC, created_at DESC`,
        );
    return ((res.values ?? []) as Record<string, unknown>[]).map(
      mapPantryStockMovementRow,
    );
  }
}
