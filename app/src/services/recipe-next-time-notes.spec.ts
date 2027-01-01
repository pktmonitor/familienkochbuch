import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService } from './backup-service';
import { CookingHistoryRepository } from './cooking-history-repository';
import { DatabaseService } from './database-service';
import { FamilyRepository } from './family-repository';
import { RecipeNextTimeNotesRepository } from './recipe-next-time-notes-repository';
import { RecipeRepository } from './recipe-repository';
import {
  SyncConflictResolver,
  type IncomingSyncEvent,
} from './sync-conflict-resolver';
import {
  createRawSqlJsConnection,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

describe('Persönliche „Beim nächsten Mal“-Notizen (PROMPT 25C)', () => {
  const openDbs: TestSqlJsConnection[] = [];
  let dbSpy: ReturnType<typeof vi.spyOn> | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    dbSpy = null;
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  function bindDb(db: TestSqlJsConnection): void {
    if (dbSpy) {
      dbSpy.mockResolvedValue(db);
    } else {
      dbSpy = vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);
    }
  }

  async function initDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    bindDb(db);
    return db;
  }

  it('legt neue Notizen an, bearbeitet, archiviert und stellt sie wieder her ohne das Rezept zu verändern', async () => {
    await initDb();
    const recipeRepo = new RecipeRepository();
    const notesRepo = new RecipeNextTimeNotesRepository();

    const recipeId = await recipeRepo.create({
      name: 'Apfelkuchen',
      description: 'Originalbeschreibung',
      category: 'Dessert',
      default_servings: 8,
      preparation_minutes: 20,
      cooking_minutes: 45,
      ingredients: [{ name: 'Zucker', quantity: 120, unit: 'g' }],
      steps: ['Teig rühren.', 'Ofen auf 180 °C vorheizen und 45 Min. backen.'],
    });

    const noteId = await notesRepo.create({
      recipe_id: recipeId,
      scope: 'family',
      note_text: 'Nur 80 g Zucker verwenden.',
    });

    // Bearbeiten
    await notesRepo.update(noteId, {
      note_text: 'Nur 80 g Zucker verwenden und 5 Min. kürzer backen.',
    });
    const updated = await notesRepo.getById(noteId);
    expect(updated?.note_text).toBe('Nur 80 g Zucker verwenden und 5 Min. kürzer backen.');
    expect(updated?.status).toBe('active');

    // Übernehmen (acknowledge)
    await notesRepo.acknowledge(noteId);
    expect((await notesRepo.getById(noteId))?.acknowledged_at).toBeTruthy();

    // Archivieren & wiederherstellen
    await notesRepo.archive(noteId);
    expect(await notesRepo.listByRecipe(recipeId)).toHaveLength(0);
    expect(await notesRepo.listByRecipe(recipeId, { includeArchived: true })).toHaveLength(1);

    await notesRepo.restore(noteId);
    expect(await notesRepo.listByRecipe(recipeId)).toHaveLength(1);

    // Offizielle Rezeptdaten blieben unverändert
    const recipeAfter = await recipeRepo.getById(recipeId);
    expect(recipeAfter?.description).toBe('Originalbeschreibung');
    expect(recipeAfter?.ingredients[0].quantity).toBe(120);
    expect(recipeAfter?.steps[1]).toBe('Ofen auf 180 °C vorheizen und 45 Min. backen.');
  });

  it('trennt persönliche Notizen nach Familienmitglied-ID und zeigt beim Kochstart nur passende Hinweise', async () => {
    await initDb();
    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();
    const notesRepo = new RecipeNextTimeNotesRepository();

    const annaId = await familyRepo.create('Anna');
    const benId = await familyRepo.create('Ben');
    const recipeId = await recipeRepo.create({
      name: 'Bolognese',
      description: '',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 40,
      ingredients: [{ name: 'Knoblauch', quantity: 2, unit: 'Zehe' }],
      steps: ['Kochen.'],
    });

    await notesRepo.create({
      recipe_id: recipeId,
      scope: 'family',
      note_text: 'Doppelte Soßenmenge kochen.',
    });
    await notesRepo.create({
      recipe_id: recipeId,
      scope: 'personal',
      member_id: annaId,
      note_text: 'Mehr Knoblauch hinzufügen.',
    });
    await notesRepo.create({
      recipe_id: recipeId,
      scope: 'personal',
      member_id: benId,
      note_text: 'Weniger Chili für mich.',
    });

    // Anna sieht Familiennotiz + ihre persönliche Notiz, nicht Bens
    const annaStart = await notesRepo.listActiveForCookingStart(recipeId, annaId);
    expect(annaStart.map(n => n.note_text).sort()).toEqual([
      'Doppelte Soßenmenge kochen.',
      'Mehr Knoblauch hinzufügen.',
    ]);

    // Ben sieht Familiennotiz + seine persönliche Notiz, nicht Annas
    const benStart = await notesRepo.listActiveForCookingStart(recipeId, benId);
    expect(benStart.map(n => n.note_text).sort()).toEqual([
      'Doppelte Soßenmenge kochen.',
      'Weniger Chili für mich.',
    ]);

    // Persönliche Notiz ohne member_id wird abgelehnt
    await expect(
      notesRepo.create({
        recipe_id: recipeId,
        scope: 'personal',
        member_id: null,
        note_text: 'Ohne Person',
      }),
    ).rejects.toThrow();
  });

  it('verknüpft mehrere Notizen sauber mit Kochhistorien-Einträgen', async () => {
    await initDb();
    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();
    const historyRepo = new CookingHistoryRepository();
    const notesRepo = new RecipeNextTimeNotesRepository();

    const memberId = await familyRepo.create('Lukas');
    const recipeId = await recipeRepo.create({
      name: 'Kartoffelgratin',
      description: '',
      category: 'Auflauf',
      default_servings: 4,
      preparation_minutes: 20,
      cooking_minutes: 45,
      ingredients: [{ name: 'Käse', quantity: 200, unit: 'g' }],
      steps: ['Backen.'],
    });

    const event1Id = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-05-01T18:00:00.000Z',
      servings: 4,
      cookedByMemberId: memberId,
      note: 'Sehr lecker',
    });
    const event2Id = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-05-08T18:00:00.000Z',
      servings: 4,
      cookedByMemberId: memberId,
      note: 'Wieder gekocht',
    });

    await notesRepo.create({
      recipe_id: recipeId,
      cooking_event_id: event1Id,
      scope: 'family',
      note_text: 'Käse erst in den letzten 10 Minuten hinzufügen.',
    });
    await notesRepo.create({
      recipe_id: recipeId,
      cooking_event_id: event1Id,
      scope: 'personal',
      member_id: memberId,
      note_text: 'Etwas Muskat ergänzen.',
    });
    await notesRepo.create({
      recipe_id: recipeId,
      cooking_event_id: event2Id,
      scope: 'family',
      note_text: 'Im Umluftofen 5 Minuten kürzer backen.',
    });

    const grouped = await notesRepo.listByCookingEventIds([event1Id, event2Id]);
    expect(grouped[event1Id]).toHaveLength(2);
    expect(grouped[event2Id]).toHaveLength(1);
    expect(grouped[event2Id][0].note_text).toBe('Im Umluftofen 5 Minuten kürzer backen.');
    expect(await notesRepo.listByRecipe(recipeId)).toHaveLength(3);
  });

  it('synchronisiert Familien- und persönliche Notizen über LAN-Sync ohne Identitätsverlust', async () => {
    const dbA = await initDb();
    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();
    const notesRepo = new RecipeNextTimeNotesRepository();

    const memberId = await familyRepo.create('Mila');
    const recipeId = await recipeRepo.create({
      name: 'Pfannkuchen',
      description: '',
      category: 'Süßspeise',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Mehl', quantity: 250, unit: 'g' }],
      steps: ['Ausbacken.'],
    });
    const familyNoteId = await notesRepo.create({
      recipe_id: recipeId,
      scope: 'family',
      note_text: 'Mit Mineralwasser noch fluffiger.',
    });
    const personalNoteId = await notesRepo.create({
      recipe_id: recipeId,
      scope: 'personal',
      member_id: memberId,
      note_text: 'Etwas Zimt in meinen Teig.',
    });

    const eventsRes = await dbA.query(
      `SELECT event_id, origin_device_id, origin_seq, hlc_ts,
              entity_type, entity_id, operation, version, payload_json
       FROM sync_outbox
       WHERE entity_type IN ('family_member', 'recipe', 'recipe_next_time_note')
       ORDER BY origin_seq ASC`,
    );
    const events: IncomingSyncEvent[] = (
      (eventsRes.values ?? []) as Array<Record<string, unknown>>
    ).map(row => ({
      event_id: String(row.event_id),
      origin_device_id: String(row.origin_device_id),
      origin_seq: Number(row.origin_seq),
      hlc_ts: String(row.hlc_ts),
      entity_type: String(row.entity_type) as IncomingSyncEvent['entity_type'],
      entity_id: String(row.entity_id),
      operation: String(row.operation) as IncomingSyncEvent['operation'],
      version: Number(row.version),
      payload_json: String(row.payload_json),
    }));

    const dbB = await initDb();
    await SyncConflictResolver.getInstance().applyIncomingBatch(
      events,
      events[0].origin_device_id,
      dbB,
    );

    const syncedFamily = await notesRepo.getById(familyNoteId);
    const syncedPersonal = await notesRepo.getById(personalNoteId);
    expect(syncedFamily?.scope).toBe('family');
    expect(syncedFamily?.member_id).toBeNull();
    expect(syncedPersonal?.scope).toBe('personal');
    expect(syncedPersonal?.member_id).toBe(memberId);
  });

  it('sichert und rekonstruiert alle Notizen im verschlüsselten .kochbuch-Backup', async () => {
    await initDb();
    const recipeRepo = new RecipeRepository();
    const familyRepo = new FamilyRepository();
    const historyRepo = new CookingHistoryRepository();
    const notesRepo = new RecipeNextTimeNotesRepository();
    const backupService = new BackupService();

    const memberId = await familyRepo.create('Tom');
    const recipeId = await recipeRepo.create({
      name: 'Chili sin Carne',
      description: '',
      category: 'Eintopf',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 35,
      ingredients: [{ name: 'Bohnen', quantity: 400, unit: 'g' }],
      steps: ['Köcheln lassen.'],
    });
    const eventId = await historyRepo.createManualEvent(recipeId, {
      cookedAt: '2026-05-05T19:00:00.000Z',
      servings: 4,
      cookedByMemberId: memberId,
      note: 'Top',
    });

    const activeNoteId = await notesRepo.create({
      recipe_id: recipeId,
      cooking_event_id: eventId,
      scope: 'personal',
      member_id: memberId,
      note_text: 'Mehr Kreuzkümmel verwenden.',
    });
    const archivedNoteId = await notesRepo.create({
      recipe_id: recipeId,
      scope: 'family',
      note_text: 'Alter Hinweis.',
    });
    await notesRepo.archive(archivedNoteId);

    const { bytes, payload } = await backupService.exportFullBackup('sicheres-passwort-123');
    expect(payload.manifest.counts.recipeNextTimeNotes).toBe(2);

    // Neue leere Datenbank & Vollwiederherstellung
    await initDb();
    const analyzed = await backupService.analyzeBackup(bytes, 'sicheres-passwort-123');
    await backupService.applyBackupImport(analyzed, { mode: 'full-restore' });

    const restoredActive = await notesRepo.getById(activeNoteId);
    const restoredArchived = await notesRepo.getById(archivedNoteId);
    expect(restoredActive?.note_text).toBe('Mehr Kreuzkümmel verwenden.');
    expect(restoredActive?.scope).toBe('personal');
    expect(restoredActive?.member_id).toBe(memberId);
    expect(restoredActive?.cooking_event_id).toBe(eventId);
    expect(restoredArchived?.status).toBe('archived');
  });
});
