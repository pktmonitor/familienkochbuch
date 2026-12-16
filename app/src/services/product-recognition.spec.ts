import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import { DatabaseService } from './database-service';
import { PantryRepository } from './pantry-repository';
import { ProductCatalogRepository } from './product-catalog-repository';
import {
  areEquivalentBarcodes,
  computeEanUpcCheckDigit,
  expandUpcEToUpcA,
  mapOpenFoodFactsV3Response,
  OPEN_FOOD_FACTS_ATTRIBUTION,
  parseAndValidateBarcode,
  parseNetQuantityText,
  parsePackagingOcrText,
  verifyEanUpcChecksum,
} from './product-recognition-parser';
import { fetchOpenFoodFactsProductOnline } from './product-scanner-plugin';
import { SyncConflictResolver, type IncomingSyncEvent } from './sync-conflict-resolver';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { makeUuid } from './uuid';

function createInMemoryMediaBridge(): BackupMediaBridge {
  const store = new Map<string, { mimeType: string; base64Data: string; byteSize: number }>();
  return {
    async readMedia(mediaId) {
      return store.get(mediaId) ?? null;
    },
    async storeNewMedia(mimeType, base64Data) {
      const id = makeUuid();
      const raw = Buffer.from(base64Data, 'base64');
      store.set(id, { mimeType, base64Data, byteSize: raw.byteLength });
      return {
        mediaId: id,
        relativePath: `media/${id}.fkm`,
        mimeType,
        byteSize: raw.byteLength,
        sha256: 'd'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
  };
}

describe('Barcode-, QR- und Produkterkennung (PROMPT 18 / DB v20)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  async function initFreshDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    return db;
  }

  async function readOutboxEvents(db: TestSqlJsConnection): Promise<IncomingSyncEvent[]> {
    const res = await db.query(
      `SELECT event_id, origin_device_id, origin_seq, hlc_ts,
              entity_type, entity_id, operation, version, payload_json
       FROM sync_outbox
       ORDER BY seq ASC`,
    );
    return ((res.values ?? []) as Array<Record<string, unknown>>).map(row => ({
      event_id: String(row.event_id),
      origin_device_id: String(row.origin_device_id),
      origin_seq: Number(row.origin_seq),
      hlc_ts: String(row.hlc_ts),
      entity_type: row.entity_type as IncomingSyncEvent['entity_type'],
      entity_id: String(row.entity_id),
      operation: row.operation as IncomingSyncEvent['operation'],
      version: Number(row.version),
      payload_json: String(row.payload_json),
    }));
  }

  it('1. validiert EAN-13, EAN-8, UPC-A, UPC-E, Produkt-QR und lehnt Gerätekopplungs-QR strikt ab', () => {
    const ean13Body = '400840040222';
    const ean13Check = computeEanUpcCheckDigit(ean13Body);
    const ean13 = `${ean13Body}${ean13Check}`;
    const res13 = parseAndValidateBarcode(ean13, 'EAN_13');
    expect(res13.format).toBe('EAN_13');
    expect(res13.checksumValid).toBe(true);
    expect(res13.isPairingQrCode).toBe(false);
    expect(res13.warning).toBeNull();

    const ean8Body = '4250123';
    const ean8 = `${ean8Body}${computeEanUpcCheckDigit(ean8Body)}`;
    const res8 = parseAndValidateBarcode(ean8, 'EAN_8');
    expect(res8.format).toBe('EAN_8');
    expect(res8.checksumValid).toBe(true);

    // UPC-A (12 Ziffern) <-> EAN-13 (0 + 12 Ziffern) Äquivalenz
    const upcA = '036000291452';
    expect(verifyEanUpcChecksum(upcA)).toBe(true);
    expect(areEquivalentBarcodes(upcA, `0${upcA}`)).toBe(true);

    // UPC-E Expansion
    const upcE = '04252614';
    expect(expandUpcEToUpcA(upcE)).toBe('042100005264');
    expect(parseAndValidateBarcode(upcE, 'UPC_E').checksumValid).toBe(true);
    expect(areEquivalentBarcodes(upcE, '042100005264')).toBe(true);

    // Produkt-QR mit GS1 Digital Link
    const gs1Qr = parseAndValidateBarcode(`https://id.gs1.org/01/0${ean13}`, 'QR_CODE');
    expect(gs1Qr.isGtin).toBe(true);
    expect(gs1Qr.extractedGtin).toBe(ean13);
    expect(gs1Qr.isPairingQrCode).toBe(false);

    // Gerätekopplungs-QR (LAN-Sync) wird explizit blockiert/gewarnt
    const pairingQr = parseAndValidateBarcode('fkpair://v1/abc?host=192.168.1.10', 'QR_CODE');
    expect(pairingQr.isPairingQrCode).toBe(true);
    expect(pairingQr.extractedGtin).toBe('');
    expect(pairingQr.warning).toContain('Koppeln eines Familiengeräts');

    // Ungültige Prüfziffer liefert klare Warnung
    const badEan = parseAndValidateBarcode(`${ean13Body}${(ean13Check! + 1) % 10}`, 'EAN_13');
    expect(badEan.checksumValid).toBe(false);
    expect(badEan.warning).toContain('Prüfziffer');
  });

  it('2. parst Nettofüllmenge, Multipacks, Verpackungs-OCR und kennzeichnet allgemeine Begriffe ohne Übertreibung', () => {
    expect(parseNetQuantityText('500 g')).toMatchObject({
      quantity: 500,
      unit: 'g',
      packCount: 1,
      unitQuantity: 500,
    });
    expect(parseNetQuantityText('1,5 kg')).toMatchObject({
      quantity: 1.5,
      unit: 'kg',
    });
    expect(parseNetQuantityText('6 x 250 ml')).toMatchObject({
      quantity: 1500,
      unit: 'ml',
      packCount: 6,
      unitQuantity: 250,
    });
    expect(parseNetQuantityText('20 cl')).toMatchObject({
      quantity: 200,
      unit: 'ml',
    });

    const fullOcr = parsePackagingOcrText(
      [
        'Bio Haferdrink Natur',
        '6 x 1 l',
        'Hersteller: Alnatura Produktions- und Handels GmbH',
        'Mindestens haltbar bis: 15.08.2027',
        'Zutaten: Wasser, Vollkorn-Hafer (11%), Sonnenblumenöl, Meersalz.',
        'Kann Spuren von Schalenfrüchten enthalten.',
      ].join('\n'),
    );
    expect(fullOcr.name).toBe('Bio Haferdrink Natur');
    expect(fullOcr.brand).toContain('Alnatura');
    expect(fullOcr.packCount).toBe(6);
    expect(fullOcr.unitQuantity).toBe(1);
    expect(fullOcr.unit).toBe('l');
    expect(fullOcr.bestBeforeDate).toBe('2027-08-15');
    expect(fullOcr.ingredientsText).toContain('Vollkorn-Hafer');
    expect(fullOcr.nameConfidence).toBe('high');

    // Allgemeiner Begriff ohne Marke darf nicht als verifiziertes Markenprodukt gelten
    const genericOcr = parsePackagingOcrText('Vollmilch\n1 Liter\n05/2027');
    expect(genericOcr.name).toBe('Vollmilch');
    expect(genericOcr.nameConfidence).toBe('low');
    expect(genericOcr.bestBeforeDate).toBe('2027-05-31');
    expect(genericOcr.warnings.some(w => w.includes('allgemeiner Begriff'))).toBe(true);
  });

  it('3. mappt Open Food Facts API v3 inkl. ODbL/CC-BY-SA-Lizenzangabe und ruft nur auf explizite Aktion ab', async () => {
    const sampleResponse = {
      status: 1,
      product: {
        code: '4001234567893',
        product_name_de: 'Bio Dinkelmehl Type 630',
        brands: 'Alnatura, Alnatura Bio',
        categories: 'de:Mehl, de:Getreideprodukte',
        quantity: '1 kg',
        ingredients_text_de: 'Dinkelweizenmehl Type 630* (*aus biologischer Landwirtschaft).',
        allergens_tags: ['en:gluten'],
        nutrition_grades: 'a',
        nutriments: {
          'energy-kcal_100g': 348,
          fat_100g: 1.5,
          carbohydrates_100g: 69,
          proteins_100g: 12,
          salt_100g: 0.01,
        },
        image_front_small_url: 'https://images.openfoodfacts.org/images/products/400/123/456/7893/front_de.1.200.jpg',
      },
    };

    const mapped = mapOpenFoodFactsV3Response(sampleResponse, '4001234567893');
    expect(mapped.found).toBe(true);
    expect(mapped.name).toBe('Bio Dinkelmehl Type 630');
    expect(mapped.brand).toBe('Alnatura');
    expect(mapped.quantity).toBe(1);
    expect(mapped.unit).toBe('kg');
    expect(mapped.allergens).toEqual(['Glutenhaltiges Getreide']);
    expect(mapped.nutriments.nutrition_grade).toBe('A');
    expect(mapped.nutriments.energy_kcal_100g).toBe(348);
    expect(mapped.sourceAttribution).toBe(OPEN_FOOD_FACTS_ATTRIBUTION);
    expect(mapped.sourceLicense).toContain('ODbL');
    expect(mapped.sourceLicense).toContain('CC BY-SA');

    // Expliziter Web-Fetch-Test: sendet ausschließlich GET ohne Nutzerfoto
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(sampleResponse), { status: 200 }));

    const onlineResult = await fetchOpenFoodFactsProductOnline('4001234567893');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('https://world.openfoodfacts.org/api/v3/product/4001234567893');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(onlineResult.name).toBe('Bio Dinkelmehl Type 630');
  });

  it('4. migriert v19-Datenbanken zerstörungsfrei auf v20 (product_catalog & pantry_items-Spalten)', async () => {
    const legacyDb = await createRawSqlJsConnection();
    openDbs.push(legacyDb);

    await legacyDb.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE storage_locations (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0, photo_id TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE pantry_items (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', storage_location_id TEXT,
        product_photo_id TEXT, best_before_date TEXT,
        brand TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '',
        purchase_price REAL, last_purchased_at TEXT,
        applied_movement_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 19;
    `);

    const existingId = makeUuid();
    const now = '2026-12-12T10:00:00.000Z';
    await legacyDb.run(
      `INSERT INTO pantry_items (id, name, normalized_name, quantity, unit, brand, barcode, created_at, updated_at)
       VALUES (?, 'Alter Vorrat', 'alter vorrat', 500, 'g', 'Hausmarke', '4008400402222', ?, ?)`,
      [existingId, now, now],
    );

    await DatabaseService.getInstance().runSchemaMigration(legacyDb);
    expect((await legacyDb.getVersion()).version).toBe(20);

    const catalogTableRes = await legacyDb.query(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'product_catalog'`,
    );
    expect(catalogTableRes.values?.length).toBe(1);

    const rowRes = await legacyDb.query(
      `SELECT id, name, barcode, product_id, category, allergens_json, nutriments_json, source_attribution
       FROM pantry_items WHERE id = ?`,
      [existingId],
    );
    expect(rowRes.values?.[0]).toEqual({
      id: existingId,
      name: 'Alter Vorrat',
      barcode: '4008400402222',
      product_id: null,
      category: '',
      allergens_json: '[]',
      nutriments_json: '{}',
      source_attribution: '',
    });
  });

  it('5. unterstützt Offline-Cache, Dublettenprüfung, Packungs-Aufstockung, Verlauf, LAN-Sync & Backup', async () => {
    const dbA = await initFreshDb();
    const dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);

    const catalogRepo = new ProductCatalogRepository();
    const pantryRepo = new PantryRepository();
    const locationId = await pantryRepo.createLocation({ name: 'Speisekammer', parent_id: null });

    const upcA = '036000291452';
    const ean13Equiv = `0${upcA}`;

    // 1. Erstes Einbuchen: 3 × 250 g = 750 g
    const created = await catalogRepo.confirmProductIntoPantry({
      barcode: ean13Equiv,
      name: 'Passierte Tomaten',
      brand: 'BioGarten',
      category: 'Konserven',
      packCount: 3,
      unitQuantity: 250,
      unit: 'g',
      storageLocationId: locationId,
      bestBeforeDate: '2027-06-30',
      purchasePrice: 2.97,
      allergens: [],
      nutriments: { energy_kcal_100g: 32, nutrition_grade: 'A' },
      source: 'openfoodfacts',
      sourceAttribution: OPEN_FOOD_FACTS_ATTRIBUTION,
      mode: 'create_new',
    });

    expect(created.action).toBe('created');
    expect(created.finalQuantity).toBe(750);
    expect(created.finalUnit).toBe('g');
    expect(created.catalogItem.use_count).toBe(1);

    // 2. Offline-Suche über äquivalenten 12-stelligen UPC-A-Code findet Katalog + Vorratsdublette
    const offlineLookup = await catalogRepo.lookupOfflineByBarcodeOrId({ barcode: upcA });
    expect(offlineLookup.catalogItem?.id).toBe(created.catalogItem.id);
    expect(offlineLookup.duplicateCandidates.length).toBe(1);
    expect(offlineLookup.duplicateCandidates[0].matchReason).toBe('product_id');

    // 3. Nachbuchen von 2 Packungen (+500 g -> 1250 g) erhöht bestehenden Bestand + Bewegungseintrag
    const restocked = await catalogRepo.confirmProductIntoPantry({
      productId: created.catalogItem.id,
      barcode: upcA,
      name: 'Passierte Tomaten',
      packCount: 2,
      unitQuantity: 250,
      unit: 'g',
      mode: 'restock',
      targetPantryItemId: created.pantryItemId,
    });

    expect(restocked.action).toBe('restocked');
    expect(restocked.pantryItemId).toBe(created.pantryItemId);
    expect(restocked.finalQuantity).toBe(1.25);
    expect(restocked.finalUnit).toBe('kg');
    expect(restocked.catalogItem.use_count).toBe(2);

    const history = await catalogRepo.getProductHistory({ search: 'Tomaten' });
    expect(history).toHaveLength(1);
    expect(history[0].totalPantryQuantity).toBe(1.25);
    expect(history[0].pantryUnit).toBe('kg');
    expect(history[0].catalogItem.use_count).toBe(2);

    const movementsRes = await dbA.query(
      `SELECT delta_quantity, movement_type FROM pantry_stock_movements WHERE pantry_item_id = ? ORDER BY created_at ASC`,
      [created.pantryItemId],
    );
    expect(movementsRes.values).toHaveLength(2);
    expect(movementsRes.values?.map(r => Number(r.delta_quantity))).toEqual([750, 500]);

    // 4. LAN-Sync überträgt product_catalog und erweiterte pantry_items-Felder auf Gerät B
    const dbB = await initFreshDb();
    const eventsA = await readOutboxEvents(dbA);
    const resolver = SyncConflictResolver.getInstance();
    await resolver.applyIncomingBatch(eventsA, 'peer-a', dbB);
    await resolver.applyIncomingBatch(eventsA, 'peer-a', dbB);

    const syncedCatalog = await dbB.query(
      `SELECT name, barcode, source_attribution, use_count FROM product_catalog WHERE id = ?`,
      [created.catalogItem.id],
    );
    expect(syncedCatalog.values?.[0]).toEqual({
      name: 'Passierte Tomaten',
      barcode: ean13Equiv,
      source_attribution: OPEN_FOOD_FACTS_ATTRIBUTION,
      use_count: 2,
    });

    const syncedPantry = await dbB.query(
      `SELECT quantity, unit, product_id, category, source_attribution FROM pantry_items WHERE id = ?`,
      [created.pantryItemId],
    );
    expect(syncedPantry.values?.[0]).toEqual({
      quantity: 1.25,
      unit: 'kg',
      product_id: created.catalogItem.id,
      category: 'Konserven',
      source_attribution: OPEN_FOOD_FACTS_ATTRIBUTION,
    });

    // 5. Verschlüsseltes Backup erhält product_catalog + v20-Vorratsmetadaten vollständig
    const backupService = new BackupService(createInMemoryMediaBridge());
    const { bytes, payload } = await backupService.exportFullBackup('Familie2026!', {
      iterations: 100_000,
    });
    expect(payload.manifest.counts.productCatalog).toBe(1);

    const dbC = await initFreshDb();
    dbSpy.mockResolvedValue(dbC);
    const analyzed = await backupService.analyzeBackup(bytes, 'Familie2026!');
    await backupService.applyBackupImport(analyzed, { mode: 'full-restore' });

    const restoredCatalog = await dbC.query(
      `SELECT name, category, barcode FROM product_catalog WHERE id = ?`,
      [created.catalogItem.id],
    );
    expect(restoredCatalog.values?.[0]).toEqual({
      name: 'Passierte Tomaten',
      category: 'Konserven',
      barcode: ean13Equiv,
    });
  });
});
