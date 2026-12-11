import { afterEach, describe, expect, it, vi } from 'vitest';
import { CookingHistoryRepository } from './cooking-history-repository';
import { DatabaseService } from './database-service';
import { FamilyRepository } from './family-repository';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SyncConflictResolver } from './sync-conflict-resolver';
import { SyncDeviceService } from './sync-device-service';
import { formatHlc, SyncTrackingService } from './sync-tracking-service';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import { isUuid, makeUuid } from './uuid';
import { WeeklyPlanRepository } from './weekly-plan-repository';
import { WeeklyTemplateRepository } from './weekly-template-repository';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('Phase 4: Datenbankmigration v12, UUIDs, Outbox, Tombstones & Konfliktstrategie (echte SQLite)', () => {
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

  it('migriert eine bestehende v11-Datenbank verlustfrei auf v12 und erstellt den Baseline-Stand', async () => {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);

    // Bestehende v11-Daten vor Migration simulieren (inkl. media_assets ohne plain_sha256)
    await db.execute(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      CREATE TABLE recipes (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', main_photo_id TEXT, default_servings INTEGER NOT NULL DEFAULT 4,
        preparation_minutes INTEGER NOT NULL DEFAULT 0, cooking_minutes INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        archived_at TEXT
      );
      CREATE TABLE recipe_ingredients (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, name TEXT NOT NULL,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE recipe_steps (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, instruction TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE media_assets (
        id TEXT PRIMARY KEY NOT NULL, relative_path TEXT NOT NULL UNIQUE, mime_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL, sha256 TEXT NOT NULL, encryption_version INTEGER NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE family_members (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE cooking_events (
        id TEXT PRIMARY KEY NOT NULL, recipe_id TEXT NOT NULL, planned_item_id TEXT, cooked_at TEXT NOT NULL,
        servings REAL NOT NULL, cooked_by_member_id TEXT, photo_id TEXT,
        completion_type TEXT NOT NULL DEFAULT 'cooked', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      PRAGMA user_version = 11;
    `);

    const legacyMediaId = makeUuid();
    const legacyRecipeId = makeUuid();
    const legacyMemberId = makeUuid();
    await db.run(
      `INSERT INTO media_assets (id, relative_path, mime_type, byte_size, sha256, encryption_version, created_at)
       VALUES (?, ?, 'image/jpeg', 1200, 'abc', 1, '2026-01-01T10:00:00.000Z')`,
      [legacyMediaId, `recipe_media/${legacyMediaId}.fkm`],
    );
    await db.run(
      `INSERT INTO recipes (id, name, description, category, main_photo_id, default_servings, preparation_minutes, cooking_minutes, is_favorite, created_at, updated_at)
       VALUES (?, 'Omas Kartoffelsuppe', 'Cremig', 'Suppen', ?, 4, 15, 25, 1, '2026-01-01T10:00:00.000Z', '2026-01-01T10:00:00.000Z')`,
      [legacyRecipeId, legacyMediaId],
    );
    await db.run(
      `INSERT INTO family_members (id, name, created_at, updated_at)
       VALUES (?, 'Anna', '2026-01-01T10:00:00.000Z', '2026-01-01T10:00:00.000Z')`,
      [legacyMemberId],
    );

    await DatabaseService.getInstance().runSchemaMigration(db);

    const ver = await db.getVersion();
    expect(ver.version).toBe(13);

    const mediaCols = await db.query('PRAGMA table_info(media_assets);');
    expect((mediaCols.values ?? []).some(c => c.name === 'plain_sha256')).toBe(true);

    const recipeRes = await db.query('SELECT name FROM recipes WHERE id = ?', [legacyRecipeId]);
    expect(recipeRes.values?.[0]?.name).toBe('Omas Kartoffelsuppe');

    const tracking = SyncTrackingService.getInstance();
    const baselineCount = await tracking.ensurePreSyncBaseline(db);
    expect(baselineCount).toBeGreaterThanOrEqual(3);

    const outbox = await db.query('SELECT entity_type, entity_id, operation FROM sync_outbox');
    const types = (outbox.values ?? []).map(r => `${r.entity_type}:${r.entity_id}:${r.operation}`);
    expect(types).toContain(`recipe:${legacyRecipeId}:upsert`);
    expect(types).toContain(`family_member:${legacyMemberId}:upsert`);
    expect(types).toContain(`media_asset:${legacyMediaId}:upsert`);
  });

  it('erzeugt stabile UUIDv4, Outbox-Einträge und Tombstones über alle Kern-Repositories', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();
    const weeklyRepo = new WeeklyPlanRepository();
    const templateRepo = new WeeklyTemplateRepository();
    const historyRepo = new CookingHistoryRepository();
    const pantryRepo = new PantryRepository();

    const recipeId = await recipeRepo.create({
      name: 'Käsespätzle',
      description: 'Mit Röstzwiebeln',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 20,
      cooking_minutes: 15,
      ingredients: [{ name: 'Spätzle', quantity: 500, unit: 'g' }],
      steps: ['Alles anbraten'],
    });
    await recipeRepo.setFavorite(recipeId, true);
    expect(isUuid(recipeId)).toBe(true);
    expect(recipeId).toMatch(UUID_REGEX);

    const memberId = await familyRepo.create('Tom');
    expect(isUuid(memberId)).toBe(true);

    await familyRepo.setPreference(memberId, recipeId, 'likes');

    const locId = await pantryRepo.createLocation({
      name: 'Speisekammer',
      parent_id: null,
    });
    expect(isUuid(locId)).toBe(true);

    const pantryId = await pantryRepo.createItem({
      name: 'Bergkäse',
      quantity: 250,
      unit: 'g',
      storage_location_id: locId,
      best_before_date: null,
    });
    expect(isUuid(pantryId)).toBe(true);

    const planId = await weeklyRepo.getOrCreateWeek('2026-05-04');
    await weeklyRepo.savePlannedItem(planId, '2026-05-04', 'main', recipeId, 4);
    expect(isUuid(planId)).toBe(true);

    const tpl = await templateRepo.saveTemplateFromWeek('2026-05-04', 'Lieblingswoche');
    expect(isUuid(tpl.id)).toBe(true);

    const histId = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-05-03T18:00:00.000Z',
      servings: 4,
      cookedByMemberId: memberId,
    });
    expect(isUuid(histId)).toBe(true);

    // Löschen erzeugt Tombstone + Delete-Outbox-Eintrag
    await familyRepo.delete(memberId);
    const tombRes = await db.query(
      `SELECT entity_type, entity_id FROM sync_tombstones WHERE entity_type = 'family_member' AND entity_id = ?`,
      [memberId],
    );
    expect((tombRes.values ?? []).length).toBe(1);

    const outboxDel = await db.query(
      `SELECT operation FROM sync_outbox WHERE entity_type = 'family_member' AND entity_id = ? AND operation = 'delete'`,
      [memberId],
    );
    expect((outboxDel.values ?? []).length).toBe(1);
  });

  it('stellt unterbrochene in_flight-Übertragungen wieder her und verhindert doppelte Event-Wiedergabe', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const recipeRepo = new RecipeRepository();
    const tracking = SyncTrackingService.getInstance();
    const recipeId = await recipeRepo.create({
      name: 'Linseneintopf',
      description: '',
      category: 'Suppen',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 30,
      ingredients: [{ name: 'Linsen', quantity: 300, unit: 'g' }],
      steps: ['Kochen'],
    });

    const outboxRows = await tracking.getMissingEventsForVector(db, {});
    const recipeEv = outboxRows.find(e => e.entity_id === recipeId)!;
    await tracking.markOutboxInFlight(db, [recipeEv.event_id]);

    const recovered = await tracking.recoverInterruptedTransfers(db);
    expect(recovered).toBeGreaterThanOrEqual(1);

    const statusAfterRecover = await db.query(
      `SELECT sync_status, retry_count FROM sync_outbox WHERE event_id = ?`,
      [recipeEv.event_id],
    );
    expect(statusAfterRecover.values?.[0]?.sync_status).toBe('pending');
    expect(Number(statusAfterRecover.values?.[0]?.retry_count)).toBe(1);

    // Entferntes Duplikat-Replay wird idempotent abgefangen
    const resolver = SyncConflictResolver.getInstance();
    const dupApply = await resolver.applyIncomingBatch([recipeEv], 'peer-device', db);
    expect(dupApply.applied).toBe(0);
    expect(dupApply.conflicts.length).toBe(0);
  });

  it('löst Konflikte deterministisch auf, schützt gekochte Ereignisse vor auto_archived, verhindert Zyklen und protokolliert Konflikte', async () => {
    const db = await initMigratedDb();
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);

    const tracking = SyncTrackingService.getInstance();
    const deviceService = SyncDeviceService.getInstance();
    const resolver = SyncConflictResolver.getInstance();

    await deviceService.createFamilyGroup('Familie Test', 'Gerät A', db);
    const localIdentity = await deviceService.getLocalIdentity(db);

    // Autorisierten Peer B anlegen
    const peerBId = makeUuid();
    await deviceService.registerPairedPeer({
      groupId: localIdentity.group_id!,
      peerDeviceId: peerBId,
      peerDeviceName: 'Gerät B',
      peerSpkiSha256: 'b'.repeat(64),
      peerPublicKeyB64: 'pkB',
      db,
    });

    const recipeRepo = new RecipeRepository();
    const recipeId = await recipeRepo.create({
      name: 'Pfannkuchen Lokal',
      description: 'Alt',
      category: 'Süßes',
      default_servings: 2,
      preparation_minutes: 5,
      cooking_minutes: 10,
      ingredients: [{ name: 'Mehl', quantity: 200, unit: 'g' }],
      steps: ['Braten'],
    });
    const createdRecipe = (await recipeRepo.getById(recipeId))!;

    // 1) Entfernte Rezept-Änderung ist neuer -> gewinnt, aber Konflikt wird nicht-still protokolliert
    const futureHlc = formatHlc(Date.now() + 60_000, 1, peerBId);
    const remoteRecipeRes = await resolver.applyIncomingBatch(
      [
        {
          event_id: makeUuid(),
          origin_device_id: peerBId,
          origin_seq: 1,
          hlc_ts: futureHlc,
          entity_type: 'recipe',
          entity_id: recipeId,
          operation: 'upsert',
          version: 2,
          payload_json: JSON.stringify({
            id: recipeId,
            name: 'Pfannkuchen Remote Neu',
            description: 'Mit Vanille',
            category: 'Süßes',
            main_photo_id: null,
            default_servings: 4,
            preparation_minutes: 5,
            cooking_minutes: 10,
            is_favorite: 1,
            created_at: createdRecipe.created_at,
            updated_at: new Date(Date.now() + 60_000).toISOString(),
            archived_at: null,
            ingredients: [{ id: makeUuid(), name: 'Mehl', quantity: 250, unit: 'g', position: 0 }],
            steps: [{ id: makeUuid(), instruction: 'Goldgelb backen', position: 0 }],
          }),
        },
      ],
      peerBId,
      db,
    );
    expect(remoteRecipeRes.conflicts.length).toBe(1);
    expect(remoteRecipeRes.conflicts[0].winner).toBe('remote');
    const updatedRecipe = await recipeRepo.getById(recipeId);
    expect(updatedRecipe?.name).toBe('Pfannkuchen Remote Neu');

    // 2) Lokal ausdrücklich 'cooked' bleibt gegenüber neuerem 'auto_archived' geschützt!
    const historyRepo = new CookingHistoryRepository();
    const cookedEventId = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-05-10T18:00:00.000Z',
      servings: 4,
    });
    const evenLaterHlc = formatHlc(Date.now() + 120_000, 2, peerBId);
    const protectRes = await resolver.applyIncomingBatch(
      [
        {
          event_id: makeUuid(),
          origin_device_id: peerBId,
          origin_seq: 2,
          hlc_ts: evenLaterHlc,
          entity_type: 'cooking_event',
          entity_id: cookedEventId,
          operation: 'upsert',
          version: 2,
          payload_json: JSON.stringify({
            id: cookedEventId,
            recipe_id: recipeId,
            planned_item_id: null,
            cooked_at: '2026-05-10T18:00:00.000Z',
            servings: 4,
            cooked_by_member_id: null,
            photo_id: null,
            completion_type: 'auto_archived',
            created_at: new Date().toISOString(),
            updated_at: new Date(Date.now() + 120_000).toISOString(),
          }),
        },
      ],
      peerBId,
      db,
    );
    expect(protectRes.conflicts.length).toBe(1);
    expect(protectRes.conflicts[0].winner).toBe('local');

    const storedHist = await db.query(
      `SELECT completion_type FROM cooking_events WHERE id = ?`,
      [cookedEventId],
    );
    expect(storedHist.values?.[0]?.completion_type).toBe('cooked');

    // 3) Zwei konkurrierende planned_items am selben (plan_date, slot) ohne UNIQUE-Constraint-Absturz
    const weeklyRepo = new WeeklyPlanRepository();
    const localPlanId = await weeklyRepo.getOrCreateWeek('2026-05-18');
    await weeklyRepo.savePlannedItem(localPlanId, '2026-05-18', 'main', recipeId, 2);

    const remotePlanId = makeUuid();
    const remotePlannedItemId = makeUuid();
    const planConflictHlc = formatHlc(Date.now() + 180_000, 1, peerBId);
    await resolver.applyIncomingBatch(
      [
        {
          event_id: makeUuid(),
          origin_device_id: peerBId,
          origin_seq: 3,
          hlc_ts: planConflictHlc,
          entity_type: 'planned_item',
          entity_id: remotePlannedItemId,
          operation: 'upsert',
          version: 1,
          payload_json: JSON.stringify({
            id: remotePlannedItemId,
            plan_id: remotePlanId,
            week_start_date: '2026-05-18',
            plan_date: '2026-05-18',
            slot: 'main',
            recipe_id: recipeId,
            servings: 6,
            status: 'planned',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            attendees: [],
          }),
        },
      ],
      peerBId,
      db,
    );

    const activeSlotRows = await db.query(
      `SELECT id, servings FROM planned_items WHERE plan_date = '2026-05-18' AND slot = 'main' AND status = 'planned'`,
    );
    expect((activeSlotRows.values ?? []).length).toBe(1);
    expect(activeSlotRows.values?.[0]?.id).toBe(remotePlannedItemId);
    expect(Number(activeSlotRows.values?.[0]?.servings)).toBe(6);

    const allConflicts = await tracking.getConflicts(false);
    expect(allConflicts.length).toBeGreaterThanOrEqual(3);
  });
});
