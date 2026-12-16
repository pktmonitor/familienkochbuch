import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { DatabaseService } from './database-service';
import type { StoredMediaAsset } from './media-vault';
import {
  getLocalTodayIso,
  normalizePantryName,
  type PantryItem,
} from './pantry-repository';
import {
  areEquivalentBarcodes,
  normalizeBarcodeDigits,
} from './product-recognition-parser';
import type {
  ProductCatalogDraft,
  ProductCatalogItem,
  ProductNutriments,
  ProductSource,
} from './product-recognition-types';
import { combineQuantities } from './shopping-planner-service';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export type DuplicateMatchReason = 'product_id' | 'barcode' | 'name';

export interface PantryDuplicateCandidate {
  item: PantryItem;
  matchReason: DuplicateMatchReason;
}

export interface OfflineProductLookupResult {
  catalogItem: ProductCatalogItem | null;
  duplicateCandidates: PantryDuplicateCandidate[];
  exactBarcodePantryMatch: PantryItem | null;
  suggestedPurchasePrice: number | null;
  suggestedLocationId: string | null;
}

export interface ProductHistoryEntry {
  catalogItem: ProductCatalogItem;
  matchedPantryItem: PantryItem | null;
  isSyntheticFromPantry: boolean;
  totalPantryQuantity: number | null;
  pantryUnit: string;
  pantryEntryCount: number;
}

export interface ConfirmScannedProductInput {
  productId?: string | null;
  barcode?: string;
  name: string;
  brand?: string;
  category?: string;
  packCount?: number | null;
  unitQuantity?: number | null;
  quantity?: number | null;
  unit: string;
  packageLabel?: string;
  storageLocationId?: string | null;
  bestBeforeDate?: string | null;
  purchasePrice?: number | null;
  ingredientsText?: string;
  allergens?: string[];
  nutriments?: ProductNutriments;
  source?: ProductSource;
  sourceAttribution?: string;
  sourceLicense?: string;
  externalProductUrl?: string;
  cachedAt?: string | null;
  photo?: StoredMediaAsset | null;
  existingPhotoId?: string | null;
  mode: 'restock' | 'create_new';
  targetPantryItemId?: string | null;
}

export interface ConfirmScannedProductResult {
  catalogItem: ProductCatalogItem;
  pantryItemId: string;
  stockMovementId: string | null;
  action: 'restocked' | 'created';
  finalQuantity: number | null;
  finalUnit: string;
}

function parseJsonArrayStrings(raw: unknown): string[] {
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

function parseJsonNutriments(raw: unknown): ProductNutriments {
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

function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export class ProductCatalogRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection(): Promise<ISQLiteDBConnection> {
    return this.database.getDatabase();
  }

  private mapCatalogRow(row: Record<string, unknown>): ProductCatalogItem {
    const rawSource = String(row.source ?? 'manual');
    const source: ProductSource =
      rawSource === 'openfoodfacts' || rawSource === 'ocr' || rawSource === 'pantry'
        ? rawSource
        : 'manual';

    return {
      id: String(row.id),
      barcode: String(row.barcode ?? ''),
      name: String(row.name ?? ''),
      normalized_name: String(row.normalized_name ?? ''),
      brand: String(row.brand ?? ''),
      category: String(row.category ?? ''),
      default_quantity:
        row.default_quantity === null || row.default_quantity === undefined
          ? null
          : Number(row.default_quantity),
      default_unit: String(row.default_unit ?? ''),
      package_label: String(row.package_label ?? ''),
      ingredients_text: String(row.ingredients_text ?? ''),
      allergens: parseJsonArrayStrings(row.allergens_json ?? row.allergens),
      nutriments: parseJsonNutriments(row.nutriments_json ?? row.nutriments),
      product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
      source,
      source_attribution: String(row.source_attribution ?? ''),
      source_license: String(row.source_license ?? ''),
      external_product_url: String(row.external_product_url ?? ''),
      default_storage_location_id: row.default_storage_location_id
        ? String(row.default_storage_location_id)
        : null,
      cached_at: row.cached_at ? String(row.cached_at) : null,
      last_used_at: String(row.last_used_at ?? row.updated_at ?? ''),
      use_count: Math.max(1, Number(row.use_count ?? 1)),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    };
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
      brand: String(row.brand ?? ''),
      barcode: String(row.barcode ?? ''),
      purchase_price:
        row.purchase_price === null || row.purchase_price === undefined
          ? null
          : Number(row.purchase_price),
      last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
      applied_movement_ids: parseJsonArrayStrings(row.applied_movement_ids_json),
      product_id: row.product_id ? String(row.product_id) : null,
      category: String(row.category ?? ''),
      ingredients_text: String(row.ingredients_text ?? ''),
      allergens: parseJsonArrayStrings(row.allergens_json ?? row.allergens),
      nutriments: parseJsonNutriments(row.nutriments_json ?? row.nutriments),
      source_attribution: String(row.source_attribution ?? ''),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    };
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

  public async getAllProducts(): Promise<ProductCatalogItem[]> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT * FROM product_catalog
       ORDER BY last_used_at DESC, use_count DESC, name COLLATE NOCASE ASC`,
    );
    return ((res.values ?? []) as Record<string, unknown>[]).map(r =>
      this.mapCatalogRow(r),
    );
  }

  public async findCatalogByBarcode(barcode: string): Promise<ProductCatalogItem | null> {
    const clean = normalizeBarcodeDigits(barcode);
    if (!clean) return null;

    const db = await this.connection();
    const res = await db.query(
      `SELECT * FROM product_catalog
       WHERE barcode <> ''
       ORDER BY last_used_at DESC, use_count DESC`,
    );
    const rows = ((res.values ?? []) as Record<string, unknown>[]).map(r =>
      this.mapCatalogRow(r),
    );
    return rows.find(item => areEquivalentBarcodes(item.barcode, clean)) ?? null;
  }

  public async findCatalogById(id: string): Promise<ProductCatalogItem | null> {
    const cleanId = id.trim();
    if (!cleanId) return null;
    const db = await this.connection();
    const res = await db.query(`SELECT * FROM product_catalog WHERE id = ? LIMIT 1`, [
      cleanId,
    ]);
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? this.mapCatalogRow(row) : null;
  }

  public async findDuplicatePantryCandidates(input: {
    productId?: string | null;
    barcode?: string;
    name?: string;
  }): Promise<PantryDuplicateCandidate[]> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT * FROM pantry_items ORDER BY updated_at DESC, name COLLATE NOCASE ASC`,
    );
    const items = ((res.values ?? []) as Record<string, unknown>[]).map(r =>
      this.mapPantryRow(r),
    );

    const productId = input.productId?.trim() || null;
    const barcode = normalizeBarcodeDigits(input.barcode ?? '');
    const normName = input.name?.trim() ? normalizePantryName(input.name) : '';

    const byIdMatches: PantryDuplicateCandidate[] = [];
    const barcodeMatches: PantryDuplicateCandidate[] = [];
    const nameMatches: PantryDuplicateCandidate[] = [];
    const seen = new Set<string>();

    for (const item of items) {
      if (productId && item.product_id === productId) {
        seen.add(item.id);
        byIdMatches.push({ item, matchReason: 'product_id' });
        continue;
      }
      if (barcode && item.barcode && areEquivalentBarcodes(item.barcode, barcode)) {
        seen.add(item.id);
        barcodeMatches.push({ item, matchReason: 'barcode' });
        continue;
      }
    }

    if (normName) {
      for (const item of items) {
        if (seen.has(item.id)) continue;
        if (item.normalized_name === normName) {
          nameMatches.push({ item, matchReason: 'name' });
        }
      }
    }

    return [...byIdMatches, ...barcodeMatches, ...nameMatches];
  }

  public async lookupOfflineByBarcodeOrId(input: {
    barcode?: string;
    productId?: string | null;
  }): Promise<OfflineProductLookupResult> {
    const cleanBarcode = normalizeBarcodeDigits(input.barcode ?? '');
    let catalogItem: ProductCatalogItem | null = null;

    if (input.productId?.trim()) {
      catalogItem = await this.findCatalogById(input.productId);
    }
    if (!catalogItem && cleanBarcode) {
      catalogItem = await this.findCatalogByBarcode(cleanBarcode);
    }

    const duplicateCandidates = await this.findDuplicatePantryCandidates({
      productId: catalogItem?.id ?? input.productId,
      barcode: cleanBarcode || catalogItem?.barcode,
      name: catalogItem?.name,
    });

    const exactBarcodePantryMatch =
      duplicateCandidates.find(
        c => c.matchReason === 'product_id' || c.matchReason === 'barcode',
      )?.item ?? null;

    const suggestedPurchasePrice =
      duplicateCandidates.find(c => c.item.purchase_price !== null)?.item
        .purchase_price ?? null;

    const suggestedLocationId =
      catalogItem?.default_storage_location_id ??
      duplicateCandidates.find(c => Boolean(c.item.storage_location_id))?.item
        .storage_location_id ??
      null;

    return {
      catalogItem,
      duplicateCandidates,
      exactBarcodePantryMatch,
      suggestedPurchasePrice,
      suggestedLocationId,
    };
  }

  public async getProductHistory(options?: {
    search?: string;
    limit?: number;
  }): Promise<ProductHistoryEntry[]> {
    const db = await this.connection();
    const [catalogRes, pantryRes] = await Promise.all([
      db.query(
        `SELECT * FROM product_catalog
         ORDER BY last_used_at DESC, use_count DESC, name COLLATE NOCASE ASC`,
      ),
      db.query(
        `SELECT * FROM pantry_items
         ORDER BY updated_at DESC, name COLLATE NOCASE ASC`,
      ),
    ]);

    const catalogItems = ((catalogRes.values ?? []) as Record<string, unknown>[]).map(r =>
      this.mapCatalogRow(r),
    );
    const pantryItems = ((pantryRes.values ?? []) as Record<string, unknown>[]).map(r =>
      this.mapPantryRow(r),
    );

    const entries: ProductHistoryEntry[] = [];
    const coveredPantryIds = new Set<string>();

    for (const prod of catalogItems) {
      const matchingPantry = pantryItems.filter(
        p =>
          p.product_id === prod.id ||
          (prod.barcode && p.barcode && areEquivalentBarcodes(p.barcode, prod.barcode)) ||
          (!prod.barcode && !p.barcode && p.normalized_name === prod.normalized_name),
      );
      for (const m of matchingPantry) {
        coveredPantryIds.add(m.id);
      }

      const primaryMatch = matchingPantry[0] ?? null;
      let totalQty: number | null = primaryMatch?.quantity ?? null;
      let totalUnit = primaryMatch?.unit ?? prod.default_unit;
      for (let i = 1; i < matchingPantry.length; i += 1) {
        const next = matchingPantry[i];
        const combined = combineQuantities(totalQty, totalUnit, next.quantity, next.unit);
        if (combined.compatible) {
          totalQty = combined.quantity;
          totalUnit = combined.unit;
        }
      }

      entries.push({
        catalogItem: prod,
        matchedPantryItem: primaryMatch,
        isSyntheticFromPantry: false,
        totalPantryQuantity: totalQty,
        pantryUnit: totalUnit,
        pantryEntryCount: matchingPantry.length,
      });
    }

    // Vorratsartikel mit Barcode/Marke/Kategorie, die noch keinen Katalogeintrag haben, ebenfalls anbieten
    for (const p of pantryItems) {
      if (coveredPantryIds.has(p.id)) continue;
      if (!p.barcode && !p.brand) continue;

      const synthetic: ProductCatalogItem = {
        id: `pantry:${p.id}`,
        barcode: p.barcode,
        name: p.name,
        normalized_name: p.normalized_name,
        brand: p.brand,
        category: p.category ?? '',
        default_quantity: p.quantity,
        default_unit: p.unit,
        package_label: '',
        ingredients_text: p.ingredients_text ?? '',
        allergens: p.allergens ?? [],
        nutriments: p.nutriments ?? {},
        product_photo_id: p.product_photo_id,
        source: 'pantry',
        source_attribution: p.source_attribution ?? '',
        source_license: '',
        external_product_url: '',
        default_storage_location_id: p.storage_location_id,
        cached_at: null,
        last_used_at: p.last_purchased_at || p.updated_at,
        use_count: 1,
        created_at: p.created_at,
        updated_at: p.updated_at,
      };

      entries.push({
        catalogItem: synthetic,
        matchedPantryItem: p,
        isSyntheticFromPantry: true,
        totalPantryQuantity: p.quantity,
        pantryUnit: p.unit,
        pantryEntryCount: 1,
      });
    }

    const searchRaw = options?.search?.trim().toLowerCase() ?? '';
    const filtered = searchRaw
      ? entries.filter(entry => {
          const c = entry.catalogItem;
          return (
            c.name.toLowerCase().includes(searchRaw) ||
            c.brand.toLowerCase().includes(searchRaw) ||
            c.barcode.toLowerCase().includes(searchRaw) ||
            c.category.toLowerCase().includes(searchRaw)
          );
        })
      : entries;

    filtered.sort((a, b) =>
      b.catalogItem.last_used_at.localeCompare(a.catalogItem.last_used_at),
    );

    const limit = options?.limit ?? 100;
    return filtered.slice(0, limit);
  }

  private async upsertCatalogInTx(
    db: ISQLiteDBConnection,
    draft: ProductCatalogDraft,
    options: {
      photo?: StoredMediaAsset | null;
      existingPhotoId?: string | null;
      incrementUsage?: boolean;
      now: string;
    },
  ): Promise<ProductCatalogItem> {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      throw new Error('Der Produktname darf nicht leer sein.');
    }

    const cleanBarcode = normalizeBarcodeDigits(draft.barcode ?? '');
    const normalizedName = normalizePantryName(cleanName);
    const { now } = options;

    let existingRow: ProductCatalogItem | null = null;
    if (draft.id && !draft.id.startsWith('pantry:')) {
      const byIdRes = await db.query(
        `SELECT * FROM product_catalog WHERE id = ? LIMIT 1`,
        [draft.id],
      );
      const row = (byIdRes.values ?? [])[0] as Record<string, unknown> | undefined;
      if (row) existingRow = this.mapCatalogRow(row);
    }

    if (!existingRow && cleanBarcode) {
      const byBarcodeRes = await db.query(
        `SELECT * FROM product_catalog WHERE barcode <> '' ORDER BY last_used_at DESC`,
      );
      const rows = ((byBarcodeRes.values ?? []) as Record<string, unknown>[]).map(r =>
        this.mapCatalogRow(r),
      );
      existingRow = rows.find(item => areEquivalentBarcodes(item.barcode, cleanBarcode)) ?? null;
    }

    let safeLocId = draft.default_storage_location_id?.trim() || null;
    if (safeLocId) {
      const locRes = await db.query(
        `SELECT id FROM storage_locations WHERE id = ? LIMIT 1`,
        [safeLocId],
      );
      if ((locRes.values ?? []).length === 0) {
        safeLocId = null;
      }
    }

    if (options.photo) {
      await this.saveMediaAsset(db, options.photo);
    }

    const effectivePhotoId =
      options.photo?.mediaId ??
      (draft.product_photo_id !== undefined
        ? draft.product_photo_id
        : options.existingPhotoId ?? existingRow?.product_photo_id ?? null);

    const id = existingRow?.id ?? (draft.id && !draft.id.startsWith('pantry:') ? draft.id : makeUuid());
    const useCount = existingRow
      ? options.incrementUsage
        ? existingRow.use_count + 1
        : existingRow.use_count
      : 1;

    const defaultQty =
      draft.default_quantity !== undefined
        ? draft.default_quantity !== null && Number.isFinite(draft.default_quantity) && draft.default_quantity > 0
          ? roundQty(draft.default_quantity)
          : null
        : existingRow?.default_quantity ?? null;

    const effectiveBarcode =
      existingRow?.barcode &&
      cleanBarcode &&
      areEquivalentBarcodes(existingRow.barcode, cleanBarcode) &&
      existingRow.barcode.length > cleanBarcode.length
        ? existingRow.barcode
        : cleanBarcode || existingRow?.barcode || '';
    const effectiveBrand = (draft.brand ?? existingRow?.brand ?? '').trim();
    const effectiveCategory = (draft.category ?? existingRow?.category ?? '').trim();
    const effectiveUnit = (draft.default_unit ?? existingRow?.default_unit ?? '').trim();
    const effectivePackageLabel = (draft.package_label ?? existingRow?.package_label ?? '').trim();
    const effectiveIngredients = (draft.ingredients_text ?? existingRow?.ingredients_text ?? '').trim();
    const effectiveAllergens =
      draft.allergens !== undefined
        ? draft.allergens.map(a => String(a).trim()).filter(Boolean)
        : existingRow?.allergens ?? [];
    const effectiveNutriments =
      draft.nutriments !== undefined ? draft.nutriments : existingRow?.nutriments ?? {};
    const effectiveSource: ProductSource = draft.source ?? existingRow?.source ?? 'manual';
    const effectiveAttribution = (draft.source_attribution ?? existingRow?.source_attribution ?? '').trim();
    const effectiveLicense = (draft.source_license ?? existingRow?.source_license ?? '').trim();
    const effectiveExternalUrl = (draft.external_product_url ?? existingRow?.external_product_url ?? '').trim();
    const effectiveCachedAt =
      draft.cached_at !== undefined ? draft.cached_at : existingRow?.cached_at ?? null;
    const effectiveLocId = safeLocId ?? existingRow?.default_storage_location_id ?? null;
    const createdAt = existingRow?.created_at || now;

    await db.run(
      `INSERT INTO product_catalog (
        id, barcode, name, normalized_name, brand, category,
        default_quantity, default_unit, package_label,
        ingredients_text, allergens_json, nutriments_json,
        product_photo_id, source, source_attribution, source_license,
        external_product_url, default_storage_location_id, cached_at,
        last_used_at, use_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        barcode = excluded.barcode,
        name = excluded.name,
        normalized_name = excluded.normalized_name,
        brand = excluded.brand,
        category = excluded.category,
        default_quantity = excluded.default_quantity,
        default_unit = excluded.default_unit,
        package_label = excluded.package_label,
        ingredients_text = excluded.ingredients_text,
        allergens_json = excluded.allergens_json,
        nutriments_json = excluded.nutriments_json,
        product_photo_id = excluded.product_photo_id,
        source = excluded.source,
        source_attribution = excluded.source_attribution,
        source_license = excluded.source_license,
        external_product_url = excluded.external_product_url,
        default_storage_location_id = excluded.default_storage_location_id,
        cached_at = excluded.cached_at,
        last_used_at = excluded.last_used_at,
        use_count = excluded.use_count,
        updated_at = excluded.updated_at`,
      [
        id,
        effectiveBarcode,
        cleanName,
        normalizedName,
        effectiveBrand,
        effectiveCategory,
        defaultQty,
        effectiveUnit,
        effectivePackageLabel,
        effectiveIngredients,
        JSON.stringify(effectiveAllergens),
        JSON.stringify(effectiveNutriments),
        effectivePhotoId,
        effectiveSource,
        effectiveAttribution,
        effectiveLicense,
        effectiveExternalUrl,
        effectiveLocId,
        effectiveCachedAt,
        now,
        useCount,
        createdAt,
        now,
      ],
      false,
    );

    await this.syncTracking.recordProductCatalogSnapshot(db, id);

    return {
      id,
      barcode: effectiveBarcode,
      name: cleanName,
      normalized_name: normalizedName,
      brand: effectiveBrand,
      category: effectiveCategory,
      default_quantity: defaultQty,
      default_unit: effectiveUnit,
      package_label: effectivePackageLabel,
      ingredients_text: effectiveIngredients,
      allergens: effectiveAllergens,
      nutriments: effectiveNutriments,
      product_photo_id: effectivePhotoId,
      source: effectiveSource,
      source_attribution: effectiveAttribution,
      source_license: effectiveLicense,
      external_product_url: effectiveExternalUrl,
      default_storage_location_id: effectiveLocId,
      cached_at: effectiveCachedAt,
      last_used_at: now,
      use_count: useCount,
      created_at: createdAt,
      updated_at: now,
    };
  }

  public async upsertCatalogProduct(
    draft: ProductCatalogDraft,
    photo: StoredMediaAsset | null = null,
    options: { incrementUsage?: boolean } = {},
  ): Promise<ProductCatalogItem> {
    const db = await this.connection();
    const now = new Date().toISOString();
    await db.beginTransaction();
    try {
      const saved = await this.upsertCatalogInTx(db, draft, {
        photo,
        incrementUsage: options.incrementUsage ?? false,
        now,
      });
      await db.commitTransaction();
      return saved;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async confirmProductIntoPantry(
    input: ConfirmScannedProductInput,
  ): Promise<ConfirmScannedProductResult> {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Bitte gib einen Produktnamen an.');
    }

    const cleanUnit = input.unit.trim();
    const packCount =
      input.packCount !== null &&
      input.packCount !== undefined &&
      Number.isFinite(input.packCount) &&
      input.packCount > 0
        ? roundQty(input.packCount)
        : null;
    const unitQty =
      input.unitQuantity !== null &&
      input.unitQuantity !== undefined &&
      Number.isFinite(input.unitQuantity) &&
      input.unitQuantity > 0
        ? roundQty(input.unitQuantity)
        : null;

    let effectiveAddQuantity: number | null = null;
    if (input.quantity !== null && input.quantity !== undefined) {
      if (!Number.isFinite(input.quantity) || input.quantity < 0) {
        throw new Error('Die Menge darf nicht negativ sein.');
      }
      effectiveAddQuantity = roundQty(input.quantity);
    } else if (packCount !== null && unitQty !== null) {
      effectiveAddQuantity = roundQty(packCount * unitQty);
    } else if (packCount !== null) {
      effectiveAddQuantity = packCount;
    } else if (unitQty !== null) {
      effectiveAddQuantity = unitQty;
    }

    const db = await this.connection();
    const now = new Date().toISOString();
    const todayIso = getLocalTodayIso();
    const cleanBarcode = normalizeBarcodeDigits(input.barcode ?? '');
    const identity = await this.syncTracking.getOrCreateLocalIdentity(db);

    await db.beginTransaction();
    try {
      let safeLocationId = input.storageLocationId?.trim() || null;
      if (safeLocationId) {
        const locRes = await db.query(
          `SELECT id FROM storage_locations WHERE id = ? LIMIT 1`,
          [safeLocationId],
        );
        if ((locRes.values ?? []).length === 0) {
          throw new Error('Der ausgewählte Lagerort existiert nicht.');
        }
      }

      const catalogDefaultQty =
        unitQty ??
        (packCount && packCount > 1 && effectiveAddQuantity !== null
          ? roundQty(effectiveAddQuantity / packCount)
          : effectiveAddQuantity);

      const catalogItem = await this.upsertCatalogInTx(
        db,
        {
          id: input.productId ?? undefined,
          barcode: cleanBarcode || undefined,
          name: cleanName,
          brand: input.brand,
          category: input.category,
          default_quantity: catalogDefaultQty,
          default_unit: cleanUnit || undefined,
          package_label: input.packageLabel,
          ingredients_text: input.ingredientsText,
          allergens: input.allergens,
          nutriments: input.nutriments,
          source: input.source,
          source_attribution: input.sourceAttribution,
          source_license: input.sourceLicense,
          external_product_url: input.externalProductUrl,
          default_storage_location_id: safeLocationId,
          cached_at: input.cachedAt,
        },
        {
          photo: input.photo ?? null,
          existingPhotoId: input.existingPhotoId ?? null,
          incrementUsage: true,
          now,
        },
      );

      let targetRow: PantryItem | null = null;
      if (input.mode === 'restock' && input.targetPantryItemId?.trim()) {
        const targetRes = await db.query(
          `SELECT * FROM pantry_items WHERE id = ? LIMIT 1`,
          [input.targetPantryItemId.trim()],
        );
        const found = (targetRes.values ?? [])[0] as Record<string, unknown> | undefined;
        if (found) {
          targetRow = this.mapPantryRow(found);
        }
      }

      const effectivePhotoId = catalogItem.product_photo_id ?? input.existingPhotoId ?? null;
      const effectiveBrand = (input.brand ?? catalogItem.brand).trim();
      const effectiveCategory = (input.category ?? catalogItem.category).trim();
      const effectiveIngredients = (input.ingredientsText ?? catalogItem.ingredients_text).trim();
      const effectiveAllergens = input.allergens ?? catalogItem.allergens;
      const effectiveNutriments = input.nutriments ?? catalogItem.nutriments;
      const effectiveAttribution = (input.sourceAttribution ?? catalogItem.source_attribution).trim();

      if (targetRow) {
        const combined = combineQuantities(
          targetRow.quantity,
          targetRow.unit,
          effectiveAddQuantity,
          cleanUnit,
        );
        if (!combined.compatible) {
          throw new Error(
            `Die Einheiten „${targetRow.unit || 'ohne Einheit'}“ und „${cleanUnit || 'ohne Einheit'}“ passen nicht zusammen. Lege das Produkt als separaten Eintrag an oder passe die Einheit an.`,
          );
        }

        let stockMovementId: string | null = null;
        const nextAppliedIds = [...targetRow.applied_movement_ids];

        if (effectiveAddQuantity !== null && effectiveAddQuantity > 0) {
          stockMovementId = makeUuid();
          nextAppliedIds.push(stockMovementId);
          await db.run(
            `INSERT INTO pantry_stock_movements (
              id, pantry_item_id, purchase_id, cooking_consumption_id,
              movement_type, delta_quantity, applied_delta, unit,
              occurred_at, device_id, note, created_at, updated_at
            ) VALUES (?, ?, NULL, NULL, 'manual_adjustment', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              stockMovementId,
              targetRow.id,
              effectiveAddQuantity,
              effectiveAddQuantity,
              cleanUnit,
              now,
              identity.device_id,
              packCount && packCount > 1
                ? `Produkterfassung (${packCount}×)`
                : 'Produkterfassung / Nachbuchung',
              now,
              now,
            ],
            false,
          );
          await this.syncTracking.recordPantryStockMovementSnapshot(db, stockMovementId);
        }

        const nextLocationId =
          safeLocationId !== null ? safeLocationId : targetRow.storage_location_id;
        const nextBestBefore =
          input.bestBeforeDate !== undefined
            ? input.bestBeforeDate || targetRow.best_before_date
            : targetRow.best_before_date;
        const nextPurchasePrice =
          input.purchasePrice !== undefined && input.purchasePrice !== null
            ? input.purchasePrice
            : targetRow.purchase_price;

        await db.run(
          `UPDATE pantry_items
           SET name = ?,
               normalized_name = ?,
               quantity = ?,
               unit = ?,
               storage_location_id = ?,
               product_photo_id = COALESCE(?, product_photo_id),
               best_before_date = ?,
               brand = CASE WHEN ? <> '' THEN ? ELSE brand END,
               barcode = CASE WHEN ? <> '' THEN ? ELSE barcode END,
               purchase_price = ?,
               last_purchased_at = ?,
               applied_movement_ids_json = ?,
               product_id = ?,
               category = CASE WHEN ? <> '' THEN ? ELSE category END,
               ingredients_text = CASE WHEN ? <> '' THEN ? ELSE ingredients_text END,
               allergens_json = CASE WHEN ? <> '[]' THEN ? ELSE allergens_json END,
               nutriments_json = CASE WHEN ? <> '{}' THEN ? ELSE nutriments_json END,
               source_attribution = CASE WHEN ? <> '' THEN ? ELSE source_attribution END,
               updated_at = ?
           WHERE id = ?`,
          [
            cleanName,
            normalizePantryName(cleanName),
            combined.quantity,
            combined.unit,
            nextLocationId,
            effectivePhotoId,
            nextBestBefore,
            effectiveBrand,
            effectiveBrand,
            cleanBarcode,
            cleanBarcode,
            nextPurchasePrice,
            todayIso,
            JSON.stringify(Array.from(new Set(nextAppliedIds))),
            catalogItem.id,
            effectiveCategory,
            effectiveCategory,
            effectiveIngredients,
            effectiveIngredients,
            JSON.stringify(effectiveAllergens),
            JSON.stringify(effectiveAllergens),
            JSON.stringify(effectiveNutriments),
            JSON.stringify(effectiveNutriments),
            effectiveAttribution,
            effectiveAttribution,
            now,
            targetRow.id,
          ],
          false,
        );

        await this.syncTracking.recordPantryItemSnapshot(db, targetRow.id);
        await db.commitTransaction();

        return {
          catalogItem,
          pantryItemId: targetRow.id,
          stockMovementId,
          action: 'restocked',
          finalQuantity: combined.quantity,
          finalUnit: combined.unit,
        };
      }

      const newPantryId = makeUuid();
      let stockMovementId: string | null = null;
      const appliedIds: string[] = [];

      await db.run(
        `INSERT INTO pantry_items (
          id, name, normalized_name, quantity, unit,
          storage_location_id, product_photo_id, best_before_date,
          brand, barcode, purchase_price, last_purchased_at,
          applied_movement_ids_json, product_id, category,
          ingredients_text, allergens_json, nutriments_json,
          source_attribution, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newPantryId,
          cleanName,
          normalizePantryName(cleanName),
          effectiveAddQuantity,
          cleanUnit,
          safeLocationId,
          effectivePhotoId,
          input.bestBeforeDate?.trim() || null,
          effectiveBrand,
          cleanBarcode,
          input.purchasePrice ?? null,
          todayIso,
          catalogItem.id,
          effectiveCategory,
          effectiveIngredients,
          JSON.stringify(effectiveAllergens),
          JSON.stringify(effectiveNutriments),
          effectiveAttribution,
          now,
          now,
        ],
        false,
      );

      if (effectiveAddQuantity !== null && effectiveAddQuantity > 0) {
        stockMovementId = makeUuid();
        appliedIds.push(stockMovementId);
        await db.run(
          `INSERT INTO pantry_stock_movements (
            id, pantry_item_id, purchase_id, cooking_consumption_id,
            movement_type, delta_quantity, applied_delta, unit,
            occurred_at, device_id, note, created_at, updated_at
          ) VALUES (?, ?, NULL, NULL, 'manual_adjustment', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            stockMovementId,
            newPantryId,
            effectiveAddQuantity,
            effectiveAddQuantity,
            cleanUnit,
            now,
            identity.device_id,
            packCount && packCount > 1
              ? `Produkterfassung (${packCount}×)`
              : 'Produkterfassung (Neu)',
            now,
            now,
          ],
          false,
        );
        await db.run(
          `UPDATE pantry_items SET applied_movement_ids_json = ? WHERE id = ?`,
          [JSON.stringify(appliedIds), newPantryId],
          false,
        );
        await this.syncTracking.recordPantryStockMovementSnapshot(db, stockMovementId);
      }

      await this.syncTracking.recordPantryItemSnapshot(db, newPantryId);
      await db.commitTransaction();

      return {
        catalogItem,
        pantryItemId: newPantryId,
        stockMovementId,
        action: 'created',
        finalQuantity: effectiveAddQuantity,
        finalUnit: cleanUnit,
      };
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async deleteCatalogProduct(productId: string): Promise<string | null> {
    const cleanId = productId.trim();
    if (!cleanId) return null;

    const db = await this.connection();
    await db.beginTransaction();
    try {
      const existingRes = await db.query(
        `SELECT product_photo_id FROM product_catalog WHERE id = ? LIMIT 1`,
        [cleanId],
      );
      const existing = (existingRes.values ?? [])[0] as
        | { product_photo_id?: string | null }
        | undefined;
      if (!existing) {
        await db.commitTransaction();
        return null;
      }

      const linkedPantryRes = await db.query(
        `SELECT id FROM pantry_items WHERE product_id = ?`,
        [cleanId],
      );
      const linkedPantryIds = (
        (linkedPantryRes.values ?? []) as Array<{ id: string }>
      ).map(r => r.id);

      await db.run(
        `UPDATE pantry_items SET product_id = NULL, updated_at = ? WHERE product_id = ?`,
        [new Date().toISOString(), cleanId],
        false,
      );
      await db.run(`DELETE FROM product_catalog WHERE id = ?`, [cleanId], false);

      for (const pantryId of linkedPantryIds) {
        await this.syncTracking.recordPantryItemSnapshot(db, pantryId);
      }
      await this.syncTracking.recordProductCatalogDelete(db, cleanId);

      await db.commitTransaction();
      return existing.product_photo_id ?? null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
