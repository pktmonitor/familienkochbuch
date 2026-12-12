import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge } from './backup-service';
import { DatabaseService } from './database-service';
import { PantryRepository, UNASSIGNED_STORAGE_LOCATION_LABEL } from './pantry-repository';
import { ShoppingPurchaseService } from './shopping-purchase-service';
import { ShoppingRepository } from './shopping-repository';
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
        sha256: 'a'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
  };
}

describe('Einkaufsstatus, automatische Vorratsübernahme, Storno, Sync & Backup (PROMPT 12B / DB v16)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  async function initMigratedDb(): Promise<TestSqlJsConnection> {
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

  it('1. migriert eine bestehende v14/v15-Datenbank verlustfrei auf v16 inkl. Einkaufs- und Vorratsspalten', async () => {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);

    await db.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT
      );
      CREATE TABLE storage_locations (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0, photo_id TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE pantry_items (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', storage_location_id TEXT,
        product_photo_id TEXT, best_before_date TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE shopping_items (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Sonstiges',
        note TEXT NOT NULL DEFAULT '', preferred_store TEXT NOT NULL DEFAULT '',
        recipe_id TEXT, recipe_name TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'archived')),
        checked_at TEXT, archived_at TEXT,
        created_by_device_id TEXT NOT NULL DEFAULT '', updated_by_device_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 15;
    `);

    const existingPantryId = makeUuid();
    const existingShoppingId = makeUuid();
    await db.run(
      `INSERT INTO pantry_items (id, name, normalized_name, quantity, unit, created_at, updated_at)
       VALUES (?, 'Mehl', 'mehl', 500, 'g', '2026-02-01T10:00:00.000Z', '2026-02-01T10:00:00.000Z')`,
      [existingPantryId],
    );
    await db.run(
      `INSERT INTO shopping_items (id, name, normalized_name, quantity, unit, status, created_at, updated_at)
       VALUES (?, 'Haferflocken', 'haferflocken', 1, 'kg', 'open', '2026-02-01T10:00:00.000Z', '2026-02-01T10:00:00.000Z')`,
      [existingShoppingId],
    );

    await DatabaseService.getInstance().runSchemaMigration(db);

    const ver = await db.getVersion();
    expect(ver.version).toBe(16);

    const pantryRes = await db.query(
      'SELECT name, quantity, unit, brand, barcode, applied_movement_ids_json FROM pantry_items WHERE id = ?',
      [existingPantryId],
    );
    expect(pantryRes.values?.[0]).toMatchObject({
      name: 'Mehl',
      quantity: 500,
      unit: 'g',
      brand: '',
      barcode: '',
      applied_movement_ids_json: '[]',
    });

    const shopRes = await db.query(
      'SELECT name, status, bought_quantity, purchase_id FROM shopping_items WHERE id = ?',
      [existingShoppingId],
    );
    expect(shopRes.values?.[0]).toMatchObject({
      name: 'Haferflocken',
      status: 'open',
      bought_quantity: null,
      purchase_id: null,
    });

    const tablesRes = await db.query(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('shopping_purchases', 'pantry_stock_movements')`,
    );
    expect((tablesRes.values ?? []).length).toBe(2);
  });

  it('2. unterscheidet Erledigt (done) von Gekauft (bought): Abhaken überträgt niemals in den Vorrat', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const item = await shoppingRepo.createItem({
      name: 'Butter',
      quantity: 250,
      unit: 'g',
    });

    const doneItem = await shoppingRepo.markDone(item.id);
    expect(doneItem.status).toBe('done');
    expect(doneItem.purchase_id).toBeNull();
    expect(doneItem.pantry_item_id).toBeNull();
    expect(await pantryRepo.getAllItems()).toHaveLength(0);
    expect(await purchaseService.listPurchases()).toHaveLength(0);

    // Auch Status „Doch gekauft“ aus dem Zustand done heraus überträgt korrekt in den Vorrat
    const result = await purchaseService.completePurchase({
      shoppingItemId: item.id,
      boughtQuantity: 250,
      unit: 'g',
    });
    expect(result.shoppingItem.status).toBe('bought');
    expect(result.pantryCreated).toBe(true);
    expect(result.newQuantity).toBe(250);
    expect(result.newUnit).toBe('g');

    const pantryItems = await pantryRepo.getAllItems();
    expect(pantryItems).toHaveLength(1);
    expect(pantryItems[0].name).toBe('Butter');
  });

  it('3. übernimmt ein neues Produkt ohne Lagerort (Noch einzuräumen) und unterstützt Einzel- sowie Sammelzuweisung', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const shopMilk = await shoppingRepo.createItem({
      name: 'Vollmilch',
      quantity: 2,
      unit: 'Liter',
    });
    const shopEggs = await shoppingRepo.createItem({
      name: 'Eier',
      quantity: 10,
      unit: 'Stück',
    });

    const purchasedAt = '2026-04-05T11:30:00.000Z';
    const milkRes = await purchaseService.completePurchase({
      shoppingItemId: shopMilk.id,
      boughtQuantity: 2,
      unit: 'Liter',
      storageLocationId: null,
      brand: 'Landliebe',
      barcode: '4001234567890',
      purchasePrice: 2.78,
      purchasedAt,
    });
    const eggsRes = await purchaseService.completePurchase({
      shoppingItemId: shopEggs.id,
      boughtQuantity: 10,
      unit: 'Stück',
      storageLocationId: null,
      purchasedAt,
    });

    expect(milkRes.pantryCreated).toBe(true);
    expect(milkRes.shoppingItem.status).toBe('bought');
    expect(milkRes.shoppingItem.storage_location_id).toBeNull();
    expect(UNASSIGNED_STORAGE_LOCATION_LABEL).toBe('Noch keinem Lagerort zugeordnet');

    const unassigned = await pantryRepo.getUnassignedItems();
    expect(unassigned).toHaveLength(2);
    const savedMilk = unassigned.find(i => i.id === milkRes.pantryItemId)!;
    expect(savedMilk.storage_location_id).toBeNull();
    expect(savedMilk.quantity).toBe(2);
    expect(savedMilk.unit).toBe('Liter');
    expect(savedMilk.best_before_date).toBeNull();
    expect(savedMilk.last_purchased_at).toBe(purchasedAt);
    expect(savedMilk.brand).toBe('Landliebe');
    expect(savedMilk.barcode).toBe('4001234567890');
    expect(savedMilk.purchase_price).toBe(2.78);

    const fridgeId = await pantryRepo.createLocation({ name: 'Kühlschrank', parent_id: null });
    const updatedCount = await pantryRepo.assignStorageLocation(
      [milkRes.pantryItemId, eggsRes.pantryItemId],
      fridgeId,
    );
    expect(updatedCount).toBe(2);
    expect(await pantryRepo.getUnassignedItems()).toHaveLength(0);

    // Auch explizites Beibehalten ohne Lagerort bleibt möglich
    await pantryRepo.assignStorageLocation([eggsRes.pantryItemId], null);
    const stillUnassigned = await pantryRepo.getUnassignedItems();
    expect(stillUnassigned.map(i => i.id)).toEqual([eggsRes.pantryItemId]);
  });

  it('4. erhöht einen vorhandenen eindeutigen Vorratsbestand inkl. metrischer Einheitenumrechnung (ml + l)', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const milkPantryId = await pantryRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });

    const shopMilk = await shoppingRepo.createItem({
      name: 'Milch',
      quantity: 500,
      unit: 'ml',
    });

    const analysis = await purchaseService.analyzePurchaseCandidates(shopMilk.id);
    expect(analysis.status).toBe('unique-match');
    expect(analysis.recommendedPantryItemId).toBe(milkPantryId);
    expect(analysis.candidates[0].previewAfterQuantity).toBe(1.5);
    expect(analysis.candidates[0].previewAfterUnit).toBe('l');

    const res = await purchaseService.completePurchase({
      shoppingItemId: shopMilk.id,
      boughtQuantity: 500,
      unit: 'ml',
    });

    expect(res.pantryCreated).toBe(false);
    expect(res.pantryItemId).toBe(milkPantryId);
    expect(res.previousQuantity).toBe(1);
    expect(res.newQuantity).toBe(1.5);
    expect(res.newUnit).toBe('l');
    expect(res.purchase.shopping_item_id).toBe(shopMilk.id);
    expect(res.purchase.pantry_item_id).toBe(milkPantryId);
    expect(res.movement.applied_delta).toBe(500);
    expect(res.movement.unit).toBe('ml');

    const allPantry = await pantryRepo.getAllItems();
    expect(allPantry).toHaveLength(1);
    expect(allPantry[0].quantity).toBe(1.5);
    expect(allPantry[0].last_purchased_at).toBe(res.purchase.purchased_at);
  });

  it('5. verlangt bei mehreren Treffern oder abweichendem MHD/Marke eine Bestätigung und erfindet niemals ein MHD', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const p1 = await pantryRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'Liter',
      storage_location_id: null,
      best_before_date: '2026-04-20',
      brand: 'Alpenmilch',
    });
    const p2 = await pantryRepo.createItem({
      name: 'Milch',
      quantity: 2,
      unit: 'Liter',
      storage_location_id: null,
      best_before_date: '2026-04-30',
      brand: 'Hofmilch',
    });

    const shopMilk = await shoppingRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'Liter',
    });

    const analysis = await purchaseService.analyzePurchaseCandidates(shopMilk.id);
    expect(analysis.status).toBe('ambiguous');
    expect(analysis.candidates.map(c => c.pantryItem.id)).toEqual(
      expect.arrayContaining([p1, p2]),
    );

    // Ohne Auswahl darf 'auto' mehrdeutige Treffer nicht blind zusammenführen
    await expect(
      purchaseService.completePurchase({
        shoppingItemId: shopMilk.id,
        boughtQuantity: 1,
        unit: 'Liter',
        resolution: 'auto',
      }),
    ).rejects.toThrow(/mögliche Vorratseinträge/i);

    // Mit bewusster Wahl von p2 wird genau dieser Eintrag erhöht; kein MHD wird erfunden
    const mergedRes = await purchaseService.completePurchase({
      shoppingItemId: shopMilk.id,
      boughtQuantity: 1,
      unit: 'Liter',
      resolution: 'merge-pantry',
      targetPantryItemId: p2,
      bestBeforeDate: null,
    });
    expect(mergedRes.pantryItemId).toBe(p2);
    expect(mergedRes.newQuantity).toBe(3);

    const allPantry = await pantryRepo.getAllItems();
    expect(allPantry.find(i => i.id === p2)?.best_before_date).toBe('2026-04-30');

    // Abweichendes MHD bei sonst einzelnem Treffer -> 'ambiguous' und Neuanlage ohne erfundenes MHD möglich
    const singleYogurt = await pantryRepo.createItem({
      name: 'Naturjoghurt',
      quantity: 1,
      unit: 'Becher',
      storage_location_id: null,
      best_before_date: '2026-04-12',
    });
    const shopYogurt = await shoppingRepo.createItem({
      name: 'Naturjoghurt',
      quantity: 2,
      unit: 'Becher',
    });
    const yogurtAnalysis = await purchaseService.analyzePurchaseCandidates(shopYogurt.id, {
      bestBeforeDate: '2026-04-28',
    });
    expect(yogurtAnalysis.status).toBe('ambiguous');
    expect(yogurtAnalysis.recommendedPantryItemId).toBe(singleYogurt);

    const yogurtNew = await purchaseService.completePurchase({
      shoppingItemId: shopYogurt.id,
      boughtQuantity: 2,
      unit: 'Becher',
      resolution: 'create-new',
    });
    expect(yogurtNew.pantryCreated).toBe(true);
    const createdYogurt = (await pantryRepo.getAllItems()).find(
      i => i.id === yogurtNew.pantryItemId,
    )!;
    expect(createdYogurt.best_before_date).toBeNull();
  });

  it('6. unterstützt Teilkäufe wahlweise mit offener Restmenge oder vollständigem Abschluss', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const potatoes = await shoppingRepo.createItem({
      name: 'Kartoffeln',
      quantity: 2,
      unit: 'kg',
      category: 'Obst & Gemüse',
    });

    const partial = await purchaseService.completePurchase({
      shoppingItemId: potatoes.id,
      boughtQuantity: 1,
      unit: 'kg',
      remainingMode: 'keep-remaining-open',
    });

    expect(partial.shoppingItem.status).toBe('bought');
    expect(partial.shoppingItem.bought_quantity).toBe(1);
    expect(partial.remainingOpenItem).not.toBeNull();
    expect(partial.remainingOpenItem?.status).toBe('open');
    expect(partial.remainingOpenItem?.quantity).toBe(1);
    expect(partial.remainingOpenItem?.unit).toBe('kg');

    const pantryList = await pantryRepo.getAllItems();
    expect(pantryList).toHaveLength(1);
    expect(pantryList[0].quantity).toBe(1);

    // Restmenge ebenfalls als abgeschlossen (nur 0.5 kg statt 1 kg gekauft, Rest verwerfen)
    const remainderDone = await purchaseService.completePurchase({
      shoppingItemId: partial.remainingOpenItem!.id,
      boughtQuantity: 0.5,
      unit: 'kg',
      remainingMode: 'complete',
    });
    expect(remainderDone.remainingOpenItem).toBeNull();
    expect(remainderDone.newQuantity).toBe(1.5);
    expect(await shoppingRepo.getOpenCount()).toBe(0);
  });

  it('7. macht Käufe sicher rückgängig: löscht reinen Neuzugang, subtrahiert Zukauf und begrenzt nach Verbrauch auf 0 ohne Negativbestand', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    // Fall A: Neu angelegter unveränderter Artikel wird beim Storno sauber entfernt
    const itemA = await shoppingRepo.createItem({ name: 'Tomaten', quantity: 5, unit: 'Stück' });
    const resA = await purchaseService.completePurchase({
      shoppingItemId: itemA.id,
      boughtQuantity: 5,
      unit: 'Stück',
    });
    expect(resA.pantryCreated).toBe(true);
    expect(await pantryRepo.getAllItems()).toHaveLength(1);

    const undoA = await purchaseService.undoPurchase({ shoppingItemId: itemA.id });
    expect(undoA.pantryRemoved).toBe(true);
    expect(undoA.purchase.status).toBe('reverted');
    expect(undoA.shoppingItem?.status).toBe('open');
    expect(undoA.shoppingItem?.purchase_id).toBeNull();
    expect(await pantryRepo.getAllItems()).toHaveLength(0);

    // Fall B: Teilweiser Verbrauch vor Storno -> Bestand wird auf 0 begrenzt (nie negativ) + Korrekturvermerk
    const itemB = await shoppingRepo.createItem({ name: 'Äpfel', quantity: 6, unit: 'Stück' });
    const resB = await purchaseService.completePurchase({
      shoppingItemId: itemB.id,
      boughtQuantity: 6,
      unit: 'Stück',
    });
    const createdB = (await pantryRepo.getAllItems()).find(i => i.id === resB.pantryItemId)!;
    await pantryRepo.updateItem(createdB.id, {
      name: createdB.name,
      quantity: 2,
      unit: createdB.unit,
      storage_location_id: createdB.storage_location_id,
      best_before_date: createdB.best_before_date,
    });

    const undoB = await purchaseService.undoPurchase({ purchaseId: resB.purchase.id });
    expect(undoB.pantryRemoved).toBe(false);
    expect(undoB.clampedToZero).toBe(true);
    expect(undoB.newQuantity).toBe(0);
    expect(undoB.correctionNote).toMatch(/0 begrenzt/);
    expect(undoB.purchase.status).toBe('reverted');

    const applesAfterUndo = (await pantryRepo.getAllItems()).find(
      i => i.id === resB.pantryItemId,
    )!;
    expect(applesAfterUndo.quantity).toBe(0);

    const movesB = await purchaseService.listStockMovements(resB.pantryItemId);
    expect(movesB.map(m => m.movement_type)).toEqual(
      expect.arrayContaining(['purchase', 'purchase_undo', 'correction']),
    );
  });

  it('8. verhindert automatische Zusammenführung bei inkompatiblen Einheiten (g vs Stück / l)', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const existingId = await pantryRepo.createItem({
      name: 'Mozzarella',
      quantity: 250,
      unit: 'g',
      storage_location_id: null,
      best_before_date: null,
    });
    const shopMoz = await shoppingRepo.createItem({
      name: 'Mozzarella',
      quantity: 2,
      unit: 'Stück',
    });

    const analysis = await purchaseService.analyzePurchaseCandidates(shopMoz.id);
    expect(analysis.status).toBe('ambiguous');
    expect(analysis.incompatibilityWarning).toContain('lässt sich nicht automatisch');

    await expect(
      purchaseService.completePurchase({
        shoppingItemId: shopMoz.id,
        boughtQuantity: 2,
        unit: 'Stück',
        resolution: 'merge-pantry',
        targetPantryItemId: existingId,
      }),
    ).rejects.toThrow(/nicht kompatibel/);

    const createdNew = await purchaseService.completePurchase({
      shoppingItemId: shopMoz.id,
      boughtQuantity: 2,
      unit: 'Stück',
      resolution: 'create-new',
    });
    expect(createdNew.pantryCreated).toBe(true);
    expect(createdNew.pantryItemId).not.toBe(existingId);
    expect(await pantryRepo.getAllItems()).toHaveLength(2);
  });

  it('9. verarbeitet doppelte Kauf-IDs vollständig idempotent ohne doppelten Bestandszugang', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const shoppingRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const milkId = await pantryRepo.createItem({
      name: 'Hafermilch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });
    const shopItem = await shoppingRepo.createItem({
      name: 'Hafermilch',
      quantity: 2,
      unit: 'l',
    });

    const fixedPurchaseId = makeUuid();
    const first = await purchaseService.completePurchase({
      shoppingItemId: shopItem.id,
      purchaseId: fixedPurchaseId,
      boughtQuantity: 2,
      unit: 'l',
    });
    const second = await purchaseService.completePurchase({
      shoppingItemId: shopItem.id,
      purchaseId: fixedPurchaseId,
      boughtQuantity: 2,
      unit: 'l',
    });

    expect(first.purchase.id).toBe(fixedPurchaseId);
    expect(second.purchase.id).toBe(fixedPurchaseId);
    expect(second.newQuantity).toBe(3);

    const pantry = (await pantryRepo.getAllItems()).find(i => i.id === milkId)!;
    expect(pantry.quantity).toBe(3);
    expect(await purchaseService.listStockMovements(milkId)).toHaveLength(1);
  });

  it('10. führt gleichzeitige Offline-Käufe zweier Geräte über LAN-Sync kommutativ zusammen (1 + 2 + 1 = 4 Liter)', async () => {
    const dbA = await initMigratedDb();
    const dbB = await initMigratedDb();
    const dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase');

    const groupId = makeUuid();
    const devA = 'device-a-alpha';
    const devB = 'device-b-beta';
    const sharedPantryId = makeUuid();
    const now = '2026-04-05T08:00:00.000Z';

    for (const [db, devId] of [
      [dbA, devA],
      [dbB, devB],
    ] as const) {
      await db.run(
        `INSERT INTO sync_device_identity (
          id, device_id, device_name, is_primary, group_id, sync_enabled, created_at, updated_at
        ) VALUES ('local', ?, ?, 1, ?, 1, ?, ?)`,
        [devId, devId, groupId, now, now],
      );
      await db.run(
        `INSERT INTO pantry_items (
          id, name, normalized_name, quantity, unit, storage_location_id,
          applied_movement_ids_json, created_at, updated_at
        ) VALUES (?, 'Milch', 'milch', 1, 'l', NULL, '[]', ?, ?)`,
        [sharedPantryId, now, now],
      );
    }

    // Offline-Kauf auf Gerät A (+2 l)
    dbSpy.mockResolvedValue(dbA);
    const shopA = new ShoppingRepository();
    const purchaseA = new ShoppingPurchaseService();
    const itemA = await shopA.createItem({ name: 'Milch', quantity: 2, unit: 'l' });
    const resA = await purchaseA.completePurchase({
      shoppingItemId: itemA.id,
      boughtQuantity: 2,
      unit: 'l',
      resolution: 'merge-pantry',
      targetPantryItemId: sharedPantryId,
      purchasedAt: '2026-04-05T09:00:00.000Z',
    });
    expect(resA.newQuantity).toBe(3);
    const eventsFromA = await readOutboxEvents(dbA);

    // Gleichzeitiger Offline-Kauf auf Gerät B (+1 l)
    dbSpy.mockResolvedValue(dbB);
    const shopB = new ShoppingRepository();
    const purchaseB = new ShoppingPurchaseService();
    const itemB = await shopB.createItem({ name: 'Milch', quantity: 1, unit: 'l' });
    const resB = await purchaseB.completePurchase({
      shoppingItemId: itemB.id,
      boughtQuantity: 1,
      unit: 'l',
      resolution: 'merge-pantry',
      targetPantryItemId: sharedPantryId,
      purchasedAt: '2026-04-05T09:05:00.000Z',
    });
    expect(resB.newQuantity).toBe(2);
    const eventsFromB = await readOutboxEvents(dbB);

    const resolver = SyncConflictResolver.getInstance();

    // Sync in beide Richtungen + wiederholte Zustellung
    await resolver.applyIncomingBatch(eventsFromA, devA, dbB);
    await resolver.applyIncomingBatch(eventsFromB, devB, dbA);
    const replay = await resolver.applyIncomingBatch(eventsFromA, devA, dbB);
    expect(replay.duplicateCount).toBe(eventsFromA.length);

    dbSpy.mockResolvedValue(dbA);
    const pantryA = (await new PantryRepository().getAllItems()).find(
      i => i.id === sharedPantryId,
    )!;
    expect(pantryA.quantity).toBe(4);
    expect(pantryA.applied_movement_ids).toHaveLength(2);

    dbSpy.mockResolvedValue(dbB);
    const pantryB = (await new PantryRepository().getAllItems()).find(
      i => i.id === sharedPantryId,
    )!;
    expect(pantryB.quantity).toBe(4);
    expect(pantryB.applied_movement_ids).toHaveLength(2);
  });

  it('11. sichert und rekonstruiert Kaufhistorie, Lagerbewegungen, Produktdetails und Fotos im verschlüsselten .kochbuch-Backup', async () => {
    const dbSource = await initMigratedDb();
    const dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase');
    dbSpy.mockResolvedValue(dbSource);

    const mediaBridge = createInMemoryMediaBridge();
    const photoAsset = await mediaBridge.storeNewMedia(
      'image/jpeg',
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString(
        'base64',
      ),
    );

    const shopRepo = new ShoppingRepository();
    const pantryRepo = new PantryRepository();
    const purchaseService = new ShoppingPurchaseService();

    const shopCoffee = await shopRepo.createItem({
      name: 'Kaffeebohnen',
      quantity: 1,
      unit: 'kg',
    });
    await purchaseService.completePurchase({
      shoppingItemId: shopCoffee.id,
      boughtQuantity: 1,
      unit: 'kg',
      brand: 'Rösterei Nord',
      barcode: '4260000111222',
      purchasePrice: 14.9,
      bestBeforeDate: '2026-12-31',
      photo: photoAsset,
    });

    const sourceBackup = new BackupService(mediaBridge);
    const exported = await sourceBackup.exportFullBackup('FamilienGeheim123!');
    expect(exported.payload.manifest.counts.shoppingItems).toBe(1);
    expect(exported.payload.manifest.counts.shoppingPurchases).toBe(1);
    expect(exported.payload.manifest.counts.pantryStockMovements).toBe(1);
    expect(exported.payload.manifest.counts.mediaFiles).toBe(1);

    const dbTarget = await initMigratedDb();
    dbSpy.mockResolvedValue(dbTarget);
    const targetBackup = new BackupService(mediaBridge);
    const analyzed = await targetBackup.analyzeBackup(exported.bytes, 'FamilienGeheim123!');
    const report = await targetBackup.applyBackupImport(analyzed, {
      mode: 'full-restore',
    });

    expect(report.importedShoppingItems).toBe(1);
    expect(report.importedShoppingPurchases).toBe(1);
    expect(report.importedPantryStockMovements).toBe(1);

    const restoredPantry = await pantryRepo.getAllItems();
    expect(restoredPantry).toHaveLength(1);
    expect(restoredPantry[0].name).toBe('Kaffeebohnen');
    expect(restoredPantry[0].brand).toBe('Rösterei Nord');
    expect(restoredPantry[0].barcode).toBe('4260000111222');
    expect(restoredPantry[0].purchase_price).toBe(14.9);
    expect(restoredPantry[0].last_purchased_at).not.toBeNull();
    expect(restoredPantry[0].product_photo_id).not.toBeNull();
    expect(restoredPantry[0].applied_movement_ids).toHaveLength(1);

    const restoredPurchases = await purchaseService.listPurchases();
    expect(restoredPurchases).toHaveLength(1);
    expect(restoredPurchases[0].item_name).toBe('Kaffeebohnen');

    const restoredMoves = await purchaseService.listStockMovements(restoredPantry[0].id);
    expect(restoredMoves).toHaveLength(1);
    expect(restoredMoves[0].applied_delta).toBe(1);

    const restoredItems = await shopRepo.listItems();
    expect(restoredItems[0].status).toBe('bought');
    expect(restoredItems[0].pantry_item_id).toBe(restoredPantry[0].id);
  });
});
