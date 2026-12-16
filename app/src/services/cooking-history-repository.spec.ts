import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    query: vi.fn(),
    run: vi.fn(),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  },
  getDatabase: vi.fn(),
}));

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({
      getDatabase: mocks.getDatabase,
    }),
  },
}));

vi.mock('./sync-tracking-service', () => ({
  SyncTrackingService: {
    getInstance: () => ({
      recordMediaAssetSnapshot: vi.fn().mockResolvedValue(undefined),
      recordCookingEventSnapshot: vi.fn().mockResolvedValue(undefined),
      recordCookingEventDelete: vi.fn().mockResolvedValue(undefined),
      recordPlannedItemSnapshot: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { CookingHistoryRepository } from './cooking-history-repository';

describe('CookingHistoryRepository', () => {
  let repository: CookingHistoryRepository;

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.query.mockResolvedValue({ values: [] });
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });
    mocks.db.beginTransaction.mockResolvedValue(undefined);
    mocks.db.commitTransaction.mockResolvedValue(undefined);
    mocks.db.rollbackTransaction.mockResolvedValue(undefined);

    repository = new CookingHistoryRepository();
  });

  it('markiert einen Planeintrag und legt ein Kochereignis an', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{
        id: 'item-1',
        recipe_id: 'recipe-1',
        servings: 3,
        status: 'planned',
      }],
    });

    const eventId = await repository.markPlannedItemCooked('item-1', {
      cookedAt: '2026-12-04T10:00:00Z',
      cookedByMemberId: 'member-1',
    });

    expect(eventId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    expect(mocks.db.beginTransaction).toHaveBeenCalledTimes(1);

    const insert = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes('INSERT INTO cooking_events'),
    );
    expect(insert).toBeDefined();
    expect(insert?.[1]).toEqual([
      eventId,
      'recipe-1',
      'item-1',
      null,
      null,
      '',
      '',
      '2026-12-04T10:00:00.000Z',
      3,
      'member-1',
      null,
      '',
      expect.any(String),
      expect.any(String),
    ]);
    expect(insert?.[2]).toBe(false);

    const update = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes("SET status = 'cooked'"),
    );
    expect(update).toBeDefined();
    expect(update?.[2]).toBe(false);

    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('archiviert Suppe, Hauptgericht und Beilage und vermeidet Duplikate', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [
          {
            id: 'item-1',
            recipe_id: 'recipe-1',
            plan_date: '2026-12-02',
            servings: 3,
            slot: 'soup',
            status: 'planned',
          },
          {
            id: 'item-2',
            recipe_id: 'recipe-2',
            plan_date: '2026-12-03',
            servings: 4,
            slot: 'main',
            status: 'planned',
          },
          {
            id: 'item-3',
            recipe_id: 'recipe-3',
            plan_date: '2026-12-03',
            servings: 2,
            slot: 'side',
            status: 'planned',
          },
        ],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'event-1', recipe_id: 'recipe-1' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'event-2', recipe_id: 'recipe-2' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'event-3', recipe_id: 'recipe-3' }],
      });

    const count = await repository.archivePastPlannedItems('2026-12-04');

    expect(count).toBe(3);
    expect(mocks.db.beginTransaction).toHaveBeenCalledTimes(1);

    const archiveQuery = String(mocks.db.query.mock.calls[0][0]);

    expect(archiveQuery).toContain("status = 'planned'");
    expect(archiveQuery).toContain("status = 'cooked'");
    expect(archiveQuery).toContain('NOT EXISTS');
    expect(archiveQuery).toContain('slot');
    expect(archiveQuery).toContain('plan_date < ?');

    const inserts = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO cooking_events'),
    );

    expect(inserts).toHaveLength(3);

    expect(String(inserts[0][0])).toContain('auto_archived');
    expect(String(inserts[0][0])).toContain(
      'ON CONFLICT(planned_item_id)',
    );
    expect(String(inserts[0][0])).not.toContain('INSERT OR IGNORE');

    expect(inserts[0][1]).toEqual([
      expect.any(String),
      'recipe-1',
      'item-1',
      null,
      null,
      '',
      'Suppe',
      new Date('2026-12-02T23:59:59.999').toISOString(),
      3,
      expect.any(String),
      expect.any(String),
    ]);

    expect(inserts[1][1]).toEqual([
      expect.any(String),
      'recipe-2',
      'item-2',
      null,
      null,
      '',
      'Hauptgericht',
      new Date('2026-12-03T23:59:59.999').toISOString(),
      4,
      expect.any(String),
      expect.any(String),
    ]);

    expect(inserts[2][1]).toEqual([
      expect.any(String),
      'recipe-3',
      'item-3',
      null,
      null,
      '',
      'Beilage',
      new Date('2026-12-03T23:59:59.999').toISOString(),
      2,
      expect.any(String),
      expect.any(String),
    ]);

    const updates = mocks.db.run.mock.calls.filter(
      ([sql]) =>
        String(sql).includes('UPDATE planned_items') &&
        String(sql).includes("status = 'cooked'"),
    );

    expect(updates).toHaveLength(3);
    expect(updates.map(call => call[1]?.[1])).toEqual([
      'item-1',
      'item-2',
      'item-3',
    ]);

    const eventChecks = mocks.db.query.mock.calls.filter(
      ([sql]) => String(sql).includes('WHERE planned_item_id = ?'),
    );

    expect(eventChecks).toHaveLength(3);

    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('repariert einen bereits abgeschlossenen Beilagen-Eintrag ohne Historie', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{
          id: 'side-item',
          recipe_id: 'side-recipe',
          plan_date: '2026-12-03',
          servings: 3,
          slot: 'side',
          status: 'cooked',
        }],
      })
      .mockResolvedValueOnce({
        values: [{
          id: 'repaired-event',
          recipe_id: 'side-recipe',
        }],
      });

    const count = await repository.archivePastPlannedItems('2026-12-04');

    expect(count).toBe(1);

    const insert = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes('INSERT INTO cooking_events'),
    );

    expect(insert).toBeDefined();
    expect(insert?.[1]).toEqual([
      expect.any(String),
      'side-recipe',
      'side-item',
      null,
      null,
      '',
      'Beilage',
      new Date('2026-12-03T23:59:59.999').toISOString(),
      3,
      expect.any(String),
      expect.any(String),
    ]);

    // Der Eintrag ist bereits abgeschlossen. Sein Status muss
    // für die Reparatur nicht erneut geändert werden.
    const statusUpdates = mocks.db.run.mock.calls.filter(
      ([sql]) =>
        String(sql).includes('UPDATE planned_items') &&
        String(sql).includes("status = 'cooked'"),
    );

    expect(statusUpdates).toHaveLength(0);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('rollt zurück, wenn ein Historienereignis nach dem Einfügen nicht bestätigt werden kann', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{
          id: 'side-item',
          recipe_id: 'side-recipe',
          plan_date: '2026-12-03',
          servings: 2,
          slot: 'side',
          status: 'planned',
        }],
      })
      .mockResolvedValueOnce({
        values: [],
      });

    await expect(
      repository.archivePastPlannedItems('2026-12-04'),
    ).rejects.toThrow('kein passender Historieneintrag bestätigt');

    const statusUpdates = mocks.db.run.mock.calls.filter(
      ([sql]) =>
        String(sql).includes('UPDATE planned_items') &&
        String(sql).includes("status = 'cooked'"),
    );

    expect(statusUpdates).toHaveLength(0);
    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('legt keine Ereignisse an, wenn keine vergangenen Planeinträge offen sind', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.archivePastPlannedItems('2026-12-04'),
    ).resolves.toBe(0);

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('weist ein ungültiges Tagesabschlussdatum vor einer Datenbankänderung zurück', async () => {
    await expect(
      repository.archivePastPlannedItems('2026-02-30'),
    ).rejects.toThrow('Tagesabschlussdatum ist ungültig');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('rollt den gesamten Tagesabschluss bei einem Schreibfehler zurück', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{
        id: 'item-1',
        recipe_id: 'recipe-1',
        plan_date: '2026-12-03',
        servings: 2,
      }],
    });
    mocks.db.run.mockRejectedValueOnce(new Error('Schreibfehler'));

    await expect(
      repository.archivePastPlannedItems('2026-12-04'),
    ).rejects.toThrow('Schreibfehler');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rollt zurück, wenn der Planeintrag nicht existiert', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.markPlannedItemCooked('missing'),
    ).rejects.toThrow('nicht gefunden');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('markiert einen bereits gekochten Eintrag nicht erneut', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{
        id: 'item-1',
        recipe_id: 'recipe-1',
        servings: 2,
        status: 'cooked',
      }],
    });

    await expect(
      repository.markPlannedItemCooked('item-1'),
    ).rejects.toThrow('bereits als gekocht');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('macht nur das mit dem Planeintrag verknüpfte Ereignis rückgängig', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ id: 'item-1', status: 'cooked' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'event-1' }],
      });

    await expect(
      repository.undoPlannedItemCooked('item-1'),
    ).resolves.toBe('restored');

    expect(mocks.db.run).toHaveBeenCalledTimes(2);
    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'DELETE FROM cooking_events',
    );
    expect(mocks.db.run.mock.calls[0][1]).toEqual([
      'event-1',
      'item-1',
    ]);
    expect(mocks.db.run.mock.calls[1][0]).toContain(
      "SET status = 'planned'",
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('erhält das Historienereignis, wenn der Planeintrag bereits gelöscht ist', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.undoPlannedItemCooked('deleted-item'),
    ).resolves.toBe('plan-not-found');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('legt manuelle Kochereignisse ohne Planeintrag an', async () => {
    const id = await repository.createManualEvent('recipe-1', {
      cookedAt: '2026-12-03T18:30:00Z',
      servings: 2,
      cookedByMemberId: 'member-1',
    });

    const insert = mocks.db.run.mock.calls[0];

    expect(String(insert[0])).toContain('INSERT INTO cooking_events');
    expect(insert[1]).toEqual([
      id,
      'recipe-1',
      null,
      null,
      '',
      '',
      '2026-12-03T18:30:00.000Z',
      2,
      'member-1',
      null,
      '',
      expect.any(String),
      expect.any(String),
    ]);
  });

  it('bearbeitet Datum, Portionen und Person ohne die Planverknüpfung zu ändern', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ id: 'event-1' }],
    });

    await expect(
      repository.updateEvent('event-1', {
        cookedAt: '2026-12-03T18:30:00Z',
        servings: 4,
        cookedByMemberId: 'member-2',
      }),
    ).resolves.toBe(true);

    expect(mocks.db.run).toHaveBeenCalledTimes(1);
    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'SET cooked_at = ?, servings = ?, cooked_by_member_id = ?',
    );
    expect(mocks.db.run.mock.calls[0][0]).not.toContain('recipe_id =');
    expect(mocks.db.run.mock.calls[0][0]).not.toContain('planned_item_id =');
    expect(mocks.db.run.mock.calls[0][1]).toEqual([
      '2026-12-03T18:30:00.000Z',
      4,
      'member-2',
      expect.any(String),
      'event-1',
    ]);
    expect(mocks.db.run.mock.calls[0][2]).toBe(false);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('meldet einen nicht mehr vorhandenen Historieneintrag beim Bearbeiten', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.updateEvent('missing', {
        cookedAt: '2026-12-03T18:30:00Z',
        servings: null,
        cookedByMemberId: null,
      }),
    ).resolves.toBe(false);

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('weist ein ungültiges Bearbeitungsdatum vor einer Datenbankänderung zurück', async () => {
    await expect(
      repository.updateEvent('event-1', {
        cookedAt: 'kein-datum',
        servings: 2,
        cookedByMemberId: null,
      }),
    ).rejects.toThrow('Kochzeitpunkt ist ungültig');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('löscht keine Historie, die noch mit einem Planeintrag verknüpft ist', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ planned_item_id: 'item-1' }],
    });

    await expect(
      repository.deleteUnlinkedEvent('event-1'),
    ).rejects.toThrow('noch mit einem Planeintrag verknüpft');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('löscht ein manuelles oder abgetrenntes Historienereignis', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ planned_item_id: null }],
    });

    await expect(
      repository.deleteUnlinkedEvent('event-1'),
    ).resolves.toBe(true);

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM cooking_events'),
      ['event-1'],
      false,
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('begrenzt die Historienabfrage und lädt Rezept- sowie Personennamen', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{
        id: 'event-1',
        recipe_id: 'recipe-1',
        planned_item_id: null,
        cooked_at: '2026-12-04T10:00:00.000Z',
        servings: 3,
        cooked_by_member_id: 'member-1',
        photo_id: null,
        completion_type: 'cooked',
        created_at: 'created',
        updated_at: 'updated',
        recipe_name: 'Linsensuppe',
        cooked_by_member_name: 'Anna',
      }],
    });

    const history = await repository.getRecentHistory(25);

    expect(history).toHaveLength(1);
    expect(history[0].recipe_name).toBe('Linsensuppe');
    expect(history[0].completion_type).toBe('cooked');
    expect(history[0].cooked_by_member_name).toBe('Anna');
    expect(mocks.db.query.mock.calls[0][1]).toEqual([25]);
  });

  it('liefert das letzte Kochdatum je Rezept', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [
        { recipe_id: 'r1', cooked_at: '2026-12-04T10:00:00.000Z' },
        { recipe_id: 'r2', cooked_at: '2026-12-02T10:00:00.000Z' },
      ],
    });

    const result = await repository.getLatestCookedAtByRecipe([
      'r1',
      'r2',
      'r1',
    ]);

    expect(result.get('r1')).toBe('2026-12-04T10:00:00.000Z');
    expect(result.get('r2')).toBe('2026-12-02T10:00:00.000Z');
    expect(String(mocks.db.query.mock.calls[0][0]))
      .toContain("completion_type = 'cooked'");
    expect(mocks.db.query.mock.calls[0][1]).toEqual(['r1', 'r2']);
  });

  it('fragt keine Datenbank ab, wenn keine Rezept-IDs übergeben werden', async () => {
    await expect(
      repository.getLatestCookedAtByRecipe([]),
    ).resolves.toEqual(new Map());

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('weist ein ungültiges Historienlimit zurück', async () => {
    await expect(
      repository.getRecentHistory(0),
    ).rejects.toThrow('größer als 0');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('erlaubt unbegrenzte Abfragen sowie Limits über 500 Einträge', async () => {
    mocks.db.query
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] });

    await repository.getRecentHistory();
    expect(String(mocks.db.query.mock.calls[0][0])).not.toContain('LIMIT ?');

    await repository.getRecentHistory(1200);
    expect(String(mocks.db.query.mock.calls[1][0])).toContain('LIMIT ?');
    expect(mocks.db.query.mock.calls[1][1]).toEqual([1200]);
  });

  it('lädt Ereignisse für einen Datumsbereich und unterstützt Rezeptsuche', async () => {
    mocks.db.query
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] });

    await repository.getHistoryByDateRange(
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    expect(String(mocks.db.query.mock.calls[0][0])).toContain('e.cooked_at >= ? AND e.cooked_at < ?');
    expect(mocks.db.query.mock.calls[0][1]).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    ]);

    await repository.searchHistory(' Linsensuppe ');
    expect(String(mocks.db.query.mock.calls[1][0])).toContain('r.name LIKE ? COLLATE NOCASE');
    expect(mocks.db.query.mock.calls[1][1]).toEqual(['%Linsensuppe%']);
  });

  it('liefert Kochhäufigkeiten je Rezept ohne auto_archived-Einträge', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [
        {
          recipe_id: 'r1',
          recipe_name: 'Kässpätzle',
          cooked_count: '4',
          last_cooked_at: '2026-12-05T18:00:00.000Z',
        },
      ],
    });

    const stats = await repository.getRecipeCookingStats();
    expect(stats).toEqual([
      {
        recipe_id: 'r1',
        recipe_name: 'Kässpätzle',
        cooked_count: 4,
        last_cooked_at: '2026-12-05T18:00:00.000Z',
      },
    ]);
    expect(String(mocks.db.query.mock.calls[0][0])).toContain("e.completion_type = 'cooked'");
  });

  it('speichert optionales Kochfoto als Media-Asset bei markPlannedItemCooked', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ id: 'plan-1', recipe_id: 'recipe-1', servings: 4, status: 'planned' }],
    });

    await repository.markPlannedItemCooked('plan-1', {
      cookedByMemberId: 'member-1',
      photoAsset: {
        mediaId: 'cook-photo-1',
        relativePath: 'media/cook-photo-1.fkm',
        mimeType: 'image/jpeg',
        byteSize: 2048,
        sha256: 'abc',
        encryptionVersion: 1,
      },
    });

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO media_assets'),
      expect.arrayContaining(['cook-photo-1', 'media/cook-photo-1.fkm']),
      false,
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO cooking_events'),
      expect.arrayContaining(['recipe-1', 'plan-1', 'member-1', 'cook-photo-1']),
      false,
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('speichert und aktualisiert optionale Kochbemerkungen', async () => {
    const manualId = await repository.createManualEvent('recipe-1', {
      cookedAt: '2026-12-10T18:00:00Z',
      servings: 4,
      note: '  Knusprige Kruste  ',
    });

    expect(mocks.db.run.mock.calls[0][1]).toContain('Knusprige Kruste');

    mocks.db.query.mockResolvedValueOnce({
      values: [{ id: manualId }],
    });

    await repository.updateEvent(manualId, {
      cookedAt: '2026-12-10T18:00:00Z',
      servings: 4,
      cookedByMemberId: null,
      note: 'Beim nächsten Mal 5 Min. kürzer',
    });

    const updateSql = String(mocks.db.run.mock.calls[1][0]);
    expect(updateSql).toContain('note = ?');
    expect(mocks.db.run.mock.calls[1][1]).toContain('Beim nächsten Mal 5 Min. kürzer');
  });
});
