import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService, type BackupMediaBridge, type KochbuchBackupPayload } from './backup-service';
import { DatabaseService } from './database-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import {
  buildRecipeShoppingPreview,
  buildShoppingImportMergePreview,
  buildWeeklyShoppingPreview,
  createShoppingListExportPayload,
  extractWeeklyPlanMeals,
  formatShoppingListAsText,
  parseShoppingListExportPayload,
  previewRowsToApprovedAdditions,
  suggestShoppingCategory,
} from './shopping-planner-service';
import { ShoppingRepository } from './shopping-repository';
import { DEFAULT_SHOPPING_CATEGORIES } from './shopping-types';
import { SyncConflictResolver } from './sync-conflict-resolver';
import { SyncDeviceService } from './sync-device-service';
import { SyncTrackingService } from './sync-tracking-service';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { isUuid, makeUuid } from './uuid';
import { WeeklyPlanRepository } from './weekly-plan-repository';

function createNoopMediaBridge(): BackupMediaBridge {
  return {
    async readMedia() {
      return null;
    },
    async storeNewMedia(mimeType) {
      const id = makeUuid();
      return {
        mediaId: id,
        relativePath: `media/${id}.fkm`,
        mimeType,
        byteSize: 0,
        sha256: '0'.repeat(64),
        encryptionVersion: 1,
      };
    },
    async deleteMedia() {
      // no-op
    },
  };
}

describe('Einkaufsliste (Datenbank v14, CRUD, Vorratsabgleich, Wochenplan, Sync & Backup)', () => {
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

  it('migriert eine bestehende v13-Datenbank verlustfrei auf v14', async () => {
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
      PRAGMA user_version = 13;
    `);
    const existingRecipeId = makeUuid();
    await db.run(
      `INSERT INTO recipes (id, name, description, category, default_servings, preparation_minutes, cooking_minutes, is_favorite, created_at, updated_at)
       VALUES (?, 'Spaghetti Bolognese', 'Familienklassiker', 'Hauptgericht', 4, 15, 30, 1, '2026-01-01T10:00:00.000Z', '2026-01-01T10:00:00.000Z')`,
      [existingRecipeId],
    );

    await DatabaseService.getInstance().runSchemaMigration(db);

    const ver = await db.getVersion();
    expect(ver.version).toBe(16);

    const recipeRes = await db.query('SELECT name FROM recipes WHERE id = ?', [existingRecipeId]);
    expect(recipeRes.values?.[0]?.name).toBe('Spaghetti Bolognese');

    const tablesRes = await db.query(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('shopping_items', 'shopping_category_orders')`,
    );
    expect((tablesRes.values ?? []).length).toBe(2);
  });

  it('unterstützt schnelle Eingabe nur mit Namen, vollständige Felder, Abhaken, Reaktivieren, Archivieren, Löschen mit Undo und Kategorien-Reihenfolge', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const repo = new ShoppingRepository();
    const recipeRepo = new RecipeRepository();
    const recipeId = await recipeRepo.create({
      name: 'Kartoffelgratin',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 45,
      ingredients: [{ name: 'Kartoffeln', quantity: 1, unit: 'kg' }],
      steps: ['Backen'],
    });

    // Nur Name reicht aus
    const minimal = await repo.createItem({ name: 'Salz' });
    expect(isUuid(minimal.id)).toBe(true);
    expect(minimal.status).toBe('open');
    expect(minimal.quantity).toBeNull();
    expect(minimal.category).toBe('Sonstiges');

    // Vollständiger Eintrag inkl. Rezeptverknüpfung
    const full = await repo.createItem({
      name: 'Milch',
      quantity: 2,
      unit: 'l',
      category: 'Milchprodukte',
      note: 'Bio 3,5 %',
      preferred_store: 'Hofladen',
      recipe_id: recipeId,
      recipe_name: 'Kartoffelgratin',
    });
    expect(full.quantity).toBe(2);
    expect(full.unit).toBe('l');
    expect(full.preferred_store).toBe('Hofladen');
    expect(full.recipe_id).toBe(recipeId);
    expect(await repo.getOpenCount()).toBe(2);

    // Menge direkt ändern & bearbeiten
    const adjusted = await repo.adjustQuantity(full.id, 1);
    expect(adjusted.quantity).toBe(3);

    const edited = await repo.updateItem(full.id, {
      quantity: 1.5,
      preferred_store: 'REWE',
      note: 'Laktosefrei',
    });
    expect(edited.quantity).toBe(1.5);
    expect(edited.preferred_store).toBe('REWE');
    expect(edited.note).toBe('Laktosefrei');

    // Abhaken & Reaktivieren
    const done = await repo.markDone(full.id);
    expect(done.status).toBe('done');
    expect(done.checked_at).toBeTruthy();
    expect(await repo.getOpenCount()).toBe(1);

    const reopened = await repo.reactivateItem(full.id);
    expect(reopened.status).toBe('open');
    expect(reopened.checked_at).toBeNull();
    expect(await repo.getOpenCount()).toBe(2);

    // Erledigte gesammelt archivieren (verschwinden nicht still)
    await repo.markDone(full.id);
    const archivedCount = await repo.archiveCompletedItems();
    expect(archivedCount).toBe(1);
    const allItems = await repo.listItems({ includeArchived: true });
    expect(allItems.find(i => i.id === full.id)?.status).toBe('archived');
    const activeOnly = await repo.listItems({ includeArchived: false });
    expect(activeOnly.map(i => i.id)).toEqual([minimal.id]);

    // Löschen mit Undo-Wiederherstellung
    const deletedSnapshot = await repo.deleteItem(minimal.id);
    expect(deletedSnapshot?.id).toBe(minimal.id);
    expect(await repo.getOpenCount()).toBe(0);

    await repo.restoreDeletedItem(deletedSnapshot!);
    expect(await repo.getOpenCount()).toBe(1);

    // Kategorien-Reihenfolge konfigurierbar & zurücksetzbar
    const customOrder = [
      'Backwaren',
      'Obst und Gemüse',
      ...DEFAULT_SHOPPING_CATEGORIES.filter(
        c => c !== 'Backwaren' && c !== 'Obst und Gemüse',
      ),
    ];
    const savedOrder = await repo.saveCategoryOrder(customOrder);
    expect(savedOrder[0]).toBe('Backwaren');
    expect(await repo.getCategoryOrder()).toEqual(customOrder);

    const resetOrder = await repo.resetCategoryOrder();
    expect(resetOrder).toEqual([...DEFAULT_SHOPPING_CATEGORIES]);
  });

  it('skaliert Rezeptzutaten, zieht nur kompatible Vorräte sicher ab und schützt mehrdeutige Einheiten', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const pantryRepo = new PantryRepository();
    const shoppingRepo = new ShoppingRepository();

    const recipeId = await recipeRepo.create({
      name: 'Pfannkuchen',
      description: '',
      category: 'Süßes',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [
        { name: 'Milch', quantity: 500, unit: 'ml' },
        { name: 'Eier', quantity: 4, unit: 'Stück' },
        { name: 'Mehl', quantity: 300, unit: 'g' },
        { name: 'Zucker', quantity: 100, unit: 'g' },
      ],
      steps: ['Verrühren'],
    });
    const recipe = (await recipeRepo.getById(recipeId))!;

    // Vorräte:
    // - 1 l Milch (kompatibel mit ml -> für 8 Portionen braucht man 1000 ml = 1 l -> komplett gedeckt)
    // - 2 Stück Eier (kompatibel -> 8 Stück Bedarf - 2 Stück Vorrat = 6 Stück)
    // - 1 Packung Mehl (NICHT eindeutig in g umrechenbar -> vollständige 600 g beibehalten!)
    // - Zucker ohne Mengenangabe im Vorrat -> mehrdeutig -> vollständige 200 g beibehalten!
    await pantryRepo.createItem({ name: 'Milch', quantity: 1, unit: 'l', storage_location_id: null, best_before_date: null });
    await pantryRepo.createItem({ name: 'Eier', quantity: 2, unit: 'Stück', storage_location_id: null, best_before_date: null });
    await pantryRepo.createItem({ name: 'Mehl', quantity: 1, unit: 'Packung', storage_location_id: null, best_before_date: null });
    await pantryRepo.createItem({ name: 'Zucker', quantity: null, unit: '', storage_location_id: null, best_before_date: null });

    // Auf Einkaufsliste liegt bereits 4 Stück Eier
    await shoppingRepo.createItem({
      name: 'Eier',
      quantity: 4,
      unit: 'Stück',
      category: 'Milchprodukte',
    });

    const preview = buildRecipeShoppingPreview({
      recipe,
      targetServings: 8,
      pantryItems: await pantryRepo.getAllItems(),
      openShoppingItems: await shoppingRepo.listItems({ includeArchived: false }),
      deductPantry: true,
    });

    const milkRow = preview.find(r => r.name === 'Milch')!;
    expect(milkRow.coveredByPantry).toBe(true);
    expect(milkRow.toBuyQuantity).toBe(0);
    expect(milkRow.selected).toBe(false);

    const eggsRow = preview.find(r => r.name === 'Eier')!;
    expect(eggsRow.requiredQuantity).toBe(8);
    expect(eggsRow.toBuyQuantity).toBe(6);
    expect(eggsRow.selected).toBe(true);
    expect(eggsRow.existingOpenItem?.quantity).toBe(4);
    expect(eggsRow.mergeWithExisting).toBe(true);

    const flourRow = preview.find(r => r.name === 'Mehl')!;
    expect(flourRow.ambiguousPantry).toBe(true);
    expect(flourRow.toBuyQuantity).toBe(600);
    expect(flourRow.unit).toBe('g');

    const sugarRow = preview.find(r => r.name === 'Zucker')!;
    expect(sugarRow.ambiguousPantry).toBe(true);
    expect(sugarRow.toBuyQuantity).toBe(200);

    // Vorratsabzug deaktivieren stellt ursprüngliche Mengen wieder her
    const withoutPantry = buildRecipeShoppingPreview({
      recipe,
      targetServings: 8,
      pantryItems: await pantryRepo.getAllItems(),
      openShoppingItems: await shoppingRepo.listItems({ includeArchived: false }),
      deductPantry: false,
    });
    expect(withoutPantry.find(r => r.name === 'Milch')?.toBuyQuantity).toBe(1000);

    // Erst nach expliziter Übernahme landet es in der Einkaufsliste (inkl. Merge mit offenen Eiern)
    const ops = previewRowsToApprovedAdditions(preview);
    const applied = await shoppingRepo.applyApprovedAdditions(ops);
    expect(applied.updatedCount).toBe(1);
    expect(applied.addedCount).toBe(2);

    const finalItems = await shoppingRepo.listItems({ includeArchived: false });
    const mergedEggs = finalItems.find(i => i.name === 'Eier')!;
    expect(mergedEggs.quantity).toBe(10);
    expect(mergedEggs.unit).toBe('Stück');
  });

  it('fasst kompatible Zutaten aus ausgewählten Wochenplan-Mahlzeiten zusammen und trennt inkompatible Einheiten', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const weeklyRepo = new WeeklyPlanRepository();

    const r1Id = await recipeRepo.create({
      name: 'Tomatensuppe',
      description: '',
      category: 'Suppe',
      default_servings: 2,
      preparation_minutes: 10,
      cooking_minutes: 20,
      ingredients: [
        { name: 'Tomaten', quantity: 400, unit: 'g' },
        { name: 'Zwiebeln', quantity: 1, unit: 'Stück' },
      ],
      steps: ['Kochen'],
    });
    const r2Id = await recipeRepo.create({
      name: 'Tomaten-Mozzarella',
      description: '',
      category: 'Beilage',
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 0,
      ingredients: [
        { name: 'Tomaten', quantity: 0.6, unit: 'kg' },
        { name: 'Tomaten', quantity: 2, unit: 'Stück' },
      ],
      steps: ['Schneiden'],
    });

    const recipes = [
      (await recipeRepo.getById(r1Id))!,
      (await recipeRepo.getById(r2Id))!,
    ];
    const planId = await weeklyRepo.getOrCreateWeek('2026-06-01');
    await weeklyRepo.savePlannedItem(planId, '2026-06-01', 'soup', r1Id, 4); // 800 g Tomaten + 2 Stück Zwiebeln
    await weeklyRepo.savePlannedItem(planId, '2026-06-02', 'side', r2Id, 2); // 0.6 kg Tomaten + 2 Stück Tomaten
    const weekPlan = (await weeklyRepo.getWeek('2026-06-01'))!;

    const meals = extractWeeklyPlanMeals(weekPlan, recipes);
    expect(meals.length).toBe(2);

    const preview = buildWeeklyShoppingPreview({
      meals,
      selectedPlannedItemIds: meals.map(m => m.plannedItemId),
      pantryItems: [],
      openShoppingItems: [],
      deductPantry: true,
    });

    const tomatoWeight = preview.find(r => r.name === 'Tomaten' && r.unit === 'kg');
    const tomatoCount = preview.find(r => r.name === 'Tomaten' && r.unit === 'Stück');
    const onionRow = preview.find(r => r.name === 'Zwiebeln');

    expect(tomatoWeight?.toBuyQuantity).toBe(1.4); // 800 g + 600 g = 1.4 kg
    expect(tomatoCount?.toBuyQuantity).toBe(2);
    expect(onionRow?.toBuyQuantity).toBe(2);
    expect(suggestShoppingCategory('Tomaten')).toBe('Obst und Gemüse');
  });

  it('synchronisiert Einkaufsartikel, Abhaken, Kategorien-Reihenfolge, Lösch-Tombstones und Offline-Konflikte zwischen zwei Geräten', async () => {
    const dbA = await initMigratedDb();
    const dbB = await initMigratedDb();

    const tracking = SyncTrackingService.getInstance();
    const deviceService = SyncDeviceService.getInstance();
    const resolver = SyncConflictResolver.getInstance();

    await deviceService.createFamilyGroup('Familie Test', 'Gerät A', dbA);
    const idA = await deviceService.getLocalIdentity(dbA);
    const idB = await deviceService.getLocalIdentity(dbB);

    await deviceService.completeJoinedGroupSetup({
      groupId: idA.group_id!,
      groupName: 'Familie Test',
      epoch: 1,
      epochKeyB64: btoa('0123456789abcdef0123456789abcdef'),
      localDeviceName: 'Gerät B',
      inviterDeviceId: idA.device_id,
      peers: [
        {
          device_id: idA.device_id,
          device_name: 'Gerät A',
          role: 'primary',
          spki_sha256: 'a'.repeat(64),
          public_key_b64: 'pkA',
        },
      ],
      db: dbB,
    });

    await deviceService.registerPairedPeer({
      groupId: idA.group_id!,
      peerDeviceId: idB.device_id,
      peerDeviceName: 'Gerät B',
      peerSpkiSha256: 'b'.repeat(64),
      peerPublicKeyB64: 'pkB',
      db: dbA,
    });

    // Gerät A legt Artikel an und speichert Kategorien-Reihenfolge
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);
    const repoA = new ShoppingRepository();
    const butter = await repoA.createItem({
      name: 'Butter',
      quantity: 2,
      unit: 'Packung',
      category: 'Milchprodukte',
    });
    await repoA.saveCategoryOrder([
      'Getränke',
      ...DEFAULT_SHOPPING_CATEGORIES.filter(c => c !== 'Getränke'),
    ]);

    const eventsFromA = await tracking.getMissingEventsForVector(dbA, {});
    const shoppingEventsFromA = eventsFromA.filter(
      e => e.entity_type === 'shopping_item' || e.entity_type === 'shopping_category_order',
    );
    expect(shoppingEventsFromA.length).toBe(2);

    // Nach Gerät B übertragen + idempotentes Replay prüfen
    const applyRes = await resolver.applyIncomingBatch(shoppingEventsFromA, idA.device_id, dbB);
    expect(applyRes.applied).toBe(2);

    const replayRes = await resolver.applyIncomingBatch(shoppingEventsFromA, idA.device_id, dbB);
    expect(replayRes.applied).toBe(0);

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const repoB = new ShoppingRepository();
    const itemsOnB = await repoB.listItems();
    expect(itemsOnB.map(i => i.name)).toEqual(['Butter']);
    expect((await repoB.getCategoryOrder())[0]).toBe('Getränke');

    // Gleichzeitige Offline-Änderung: B hakt ab, A aktualisiert später (höherer HLC) -> LWW + Konfliktprotokoll
    await repoB.markDone(butter.id);

    await new Promise(resolve => setTimeout(resolve, 10));
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);
    await repoA.updateItem(butter.id, { quantity: 4 });
    const updateEvents = (await tracking.getMissingEventsForVector(dbA, {})).filter(
      e => e.entity_type === 'shopping_item' && e.entity_id === butter.id && e.operation === 'upsert',
    );
    const latestUpdateEvent = updateEvents[updateEvents.length - 1];

    const conflictRes = await resolver.applyIncomingBatch(
      [latestUpdateEvent],
      idA.device_id,
      dbB,
    );
    expect(conflictRes.conflicts.length).toBe(1);
    expect(conflictRes.conflicts[0].winner).toBe('remote');

    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    const butterOnB = (await repoB.listItems())[0];
    expect(butterOnB.quantity).toBe(4);
    expect(butterOnB.status).toBe('open');

    // Löschen auf Gerät A -> Tombstone synchronisiert zu B
    await new Promise(resolve => setTimeout(resolve, 10));
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbA);
    await repoA.deleteItem(butter.id);
    const delEvents = (await tracking.getMissingEventsForVector(dbA, {})).filter(
      e => e.entity_type === 'shopping_item' && e.operation === 'delete',
    );
    expect(delEvents.length).toBe(1);

    await resolver.applyIncomingBatch(delEvents, idA.device_id, dbB);
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(dbB);
    expect(await repoB.listItems()).toEqual([]);
  });

  it('sichert Einkaufsliste im verschlüsselten Backup und bleibt abwärtskompatibel zu Backups ohne Einkaufsliste', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const repo = new ShoppingRepository();
    await repo.createItem({
      name: 'Haferflocken',
      quantity: 2,
      unit: 'Packung',
      category: 'Konserven und Trockenprodukte',
    });
    await repo.saveCategoryOrder([
      'Haushaltsartikel',
      ...DEFAULT_SHOPPING_CATEGORIES.filter(c => c !== 'Haushaltsartikel'),
    ]);

    const backupService = new BackupService(createNoopMediaBridge());
    const exported = await backupService.exportFullBackup('sicheres-passwort-123', {
      appVersion: '1.0.0',
    });

    // Neue leere DB analysieren & wiederherstellen
    const db2 = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db2);
    const analysis = await backupService.analyzeBackup(exported.bytes, 'sicheres-passwort-123');
    expect(analysis.manifest.counts.shoppingItems).toBe(1);
    expect(analysis.manifest.includedSections.shoppingList).toBe(true);

    const restoreSummary = await backupService.applyBackupImport(analysis, {
      mode: 'full-restore',
    });
    expect(restoreSummary.importedShoppingItems).toBe(1);

    const repo2 = new ShoppingRepository();
    const restoredItems = await repo2.listItems();
    expect(restoredItems.map(i => i.name)).toEqual(['Haferflocken']);
    expect((await repo2.getCategoryOrder())[0]).toBe('Haushaltsartikel');

    // Abwärtskompatibilität: Altes Backup ohne shoppingItems & shoppingCategoryOrder
    const legacyBundle: KochbuchBackupPayload['data'] = {
      recipes: [],
      recipeIngredients: [],
      recipeSteps: [],
      ingredientCatalog: [],
      familyMembers: [],
      memberRecipePreferences: [],
      weeklyPlans: [],
      weeklyPlanDays: [],
      weeklyPlanAttendees: [],
      plannedItems: [],
      plannedItemAttendees: [],
      weeklyShuffleConfirmations: [],
      cookingEvents: [],
      storageLocations: [],
      pantryItems: [],
      mediaAssets: [],
    };
    const legacyPayload: KochbuchBackupPayload = {
      manifest: {
        formatVersion: 1,
        exportType: 'full-backup',
        createdAt: '2026-01-01T00:00:00.000Z',
        appVersion: '1.0.0',
        includedSections: {
          recipes: true,
          family: true,
          weeklyPlans: true,
          cookingHistory: true,
          pantry: true,
          media: false,
        },
        counts: {
          recipes: 0,
          recipeIngredients: 0,
          recipeSteps: 0,
          familyMembers: 0,
          memberRecipePreferences: 0,
          weeklyPlans: 0,
          plannedItems: 0,
          cookingEvents: 0,
          storageLocations: 0,
          pantryItems: 0,
          mediaFiles: 0,
        },
        dataSha256: '',
        mediaChecksums: {},
      },
      data: legacyBundle,
      mediaFiles: [],
    };
    const legacySummary = await backupService.applyBackupImport(
      {
        manifest: legacyPayload.manifest,
        payload: legacyPayload,
        recipeAnalyses: [],
        hasConflicts: false,
        hasPossibleDuplicates: false,
      },
      { mode: 'full-restore' },
    );
    expect(legacySummary.importedShoppingItems).toBe(0);
  });

  it('bereitet formatierten Text-Export sowie strukturierten JSON-Export inkl. Änderungs-Vorschau für externes Teilen vor', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const repo = new ShoppingRepository();
    const apples = await repo.createItem({
      name: 'Äpfel',
      quantity: 1,
      unit: 'kg',
      category: 'Obst und Gemüse',
      preferred_store: 'Wochenmarkt',
    });
    const bread = await repo.createItem({
      name: 'Bauernbrot',
      quantity: 1,
      unit: 'Stück',
      category: 'Backwaren',
    });
    await repo.markDone(bread.id);

    const items = await repo.listItems({ includeArchived: false });
    const textOpenOnly = formatShoppingListAsText(items, DEFAULT_SHOPPING_CATEGORIES);
    expect(textOpenOnly).toContain('Obst und Gemüse:');
    expect(textOpenOnly).toContain('[ ] Äpfel – 1 kg (Wochenmarkt)');
    expect(textOpenOnly).not.toContain('Bauernbrot');

    const textWithDone = formatShoppingListAsText(items, DEFAULT_SHOPPING_CATEGORIES, {
      includeDone: true,
    });
    expect(textWithDone).toContain('[x] Bauernbrot – 1 Stück');

    const payload = createShoppingListExportPayload(items, DEFAULT_SHOPPING_CATEGORIES, {
      [apples.id]: 2,
    });
    const parsed = parseShoppingListExportPayload(JSON.stringify(payload));
    expect(parsed.items.find(i => i.id === apples.id)?.version).toBe(2);

    // Simuliere extern geänderte Datei (Menge geändert + neuer Artikel)
    parsed.items[0].quantity = 2;
    parsed.items.push({
      id: makeUuid(),
      version: 1,
      name: 'Mineralwasser',
      quantity: 6,
      unit: 'Flasche',
      category: 'Getränke',
      note: 'Medium',
      preferred_store: '',
      recipe_id: null,
      recipe_name: '',
      status: 'open',
      checked_at: null,
      archived_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const mergePreview = buildShoppingImportMergePreview(parsed, items);
    expect(mergePreview.find(d => d.item.id === apples.id)?.changeType).toBe('updated');
    expect(mergePreview.find(d => d.item.name === 'Mineralwasser')?.changeType).toBe('new');
    expect(mergePreview.find(d => d.item.id === bread.id)?.changeType).toBe('unchanged');
  });
});
