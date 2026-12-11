import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    query: vi.fn(),
    run: vi.fn(),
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
      recordFamilyMemberSnapshot: vi.fn().mockResolvedValue(undefined),
      recordFamilyMemberDelete: vi.fn().mockResolvedValue(undefined),
      findMemberPreferenceId: vi.fn().mockResolvedValue(null),
      recordMemberPreferenceSnapshot: vi.fn().mockResolvedValue(undefined),
      recordMemberPreferenceDelete: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { FamilyRepository } from './family-repository';

describe('FamilyRepository', () => {
  let repository: FamilyRepository;

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.query.mockResolvedValue({ values: [] });
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });

    repository = new FamilyRepository();
  });

  it('listet Familienmitglieder alphabetisch auf', async () => {
    const members = [
      {
        id: 'm1',
        name: 'Anna',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ];
    mocks.db.query.mockResolvedValueOnce({ values: members });

    await expect(repository.getAll()).resolves.toEqual(members);

    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM family_members'),
    );
    expect(mocks.db.query.mock.calls[0][0]).toContain(
      'ORDER BY name COLLATE NOCASE ASC',
    );
  });

  it('findet ein Familienmitglied anhand seiner ID', async () => {
    const member = {
      id: 'm1',
      name: 'Anna',
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    };
    mocks.db.query.mockResolvedValueOnce({ values: [member] });

    await expect(repository.getById('m1')).resolves.toEqual(member);

    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE id = ?'),
      ['m1'],
    );
  });

  it('liefert null, wenn ein Familienmitglied nicht existiert', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(repository.getById('unbekannt')).resolves.toBeNull();
  });

  it('legt ein Familienmitglied mit bereinigtem Namen an', async () => {
    const id = await repository.create('  Anna  ');

    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(mocks.db.run).toHaveBeenCalledTimes(1);

    const [sql, values] = mocks.db.run.mock.calls[0];
    expect(sql).toContain('INSERT INTO family_members');
    expect(values[0]).toBe(id);
    expect(values[1]).toBe('Anna');
    expect(values[2]).toEqual(expect.any(String));
    expect(values[3]).toBe(values[2]);
  });

  it('legt kein Familienmitglied mit leerem Namen an', async () => {
    await expect(repository.create('   ')).rejects.toThrow(
      'Der Name des Familienmitglieds darf nicht leer sein.',
    );

    expect(mocks.db.run).not.toHaveBeenCalled();
  });

  it('benennt ein Familienmitglied um und aktualisiert den Zeitstempel', async () => {
    await repository.update('m1', '  Anna Beispiel  ');

    expect(mocks.db.run).toHaveBeenCalledTimes(1);

    const [sql, values] = mocks.db.run.mock.calls[0];
    expect(sql).toContain('UPDATE family_members');
    expect(values[0]).toBe('Anna Beispiel');
    expect(values[1]).toEqual(expect.any(String));
    expect(values[2]).toBe('m1');
  });

  it('akzeptiert beim Umbenennen keinen leeren Namen', async () => {
    await expect(repository.update('m1', '  ')).rejects.toThrow(
      'Der Name des Familienmitglieds darf nicht leer sein.',
    );

    expect(mocks.db.run).not.toHaveBeenCalled();
  });

  it('löscht ein Familienmitglied anhand seiner ID', async () => {
    await repository.delete('m1');

    expect(mocks.db.run).toHaveBeenCalledWith(
      'DELETE FROM family_members WHERE id = ?',
      ['m1'],
    );
  });

  it('fragt die Vorlieben eines Familienmitglieds ab', async () => {
    const preferences = [
      {
        id: 'p1',
        member_id: 'm1',
        recipe_id: 'r1',
        preference: 'likes',
      },
    ];
    mocks.db.query.mockResolvedValueOnce({ values: preferences });

    await expect(
      repository.getPreferencesForMember('m1'),
    ).resolves.toEqual(preferences);

    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE member_id = ?'),
      ['m1'],
    );
  });

  it('fragt die Vorlieben eines Rezepts ab', async () => {
    const preferences = [
      {
        id: 'p1',
        member_id: 'm1',
        recipe_id: 'r1',
        preference: 'dislikes',
      },
    ];
    mocks.db.query.mockResolvedValueOnce({ values: preferences });

    await expect(
      repository.getPreferencesForRecipe('r1'),
    ).resolves.toEqual(preferences);

    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE recipe_id = ?'),
      ['r1'],
    );
  });

  it('fragt Vorlieben mehrerer ausgewählter Personen gemeinsam ab', async () => {
    const preferences = [
      {
        id: 'p1',
        member_id: 'm1',
        recipe_id: 'r1',
        preference: 'likes',
      },
    ];
    mocks.db.query.mockResolvedValueOnce({ values: preferences });

    await expect(
      repository.getPreferencesForMembers(['m1', 'm2', 'm1']),
    ).resolves.toEqual(preferences);

    expect(mocks.db.query).toHaveBeenCalledWith(
      expect.stringContaining('member_id IN (?, ?)'),
      ['m1', 'm2'],
    );
  });

  it('fragt keine Datenbank ab, wenn keine Personen ausgewählt sind', async () => {
    await expect(
      repository.getPreferencesForMembers([]),
    ).resolves.toEqual([]);

    expect(mocks.getDatabase).not.toHaveBeenCalled();
    expect(mocks.db.query).not.toHaveBeenCalled();
  });

  it('setzt eine positive Rezeptvorliebe per Upsert', async () => {
    await repository.setPreference('m1', 'r1', 'likes');

    expect(mocks.db.run).toHaveBeenCalledTimes(1);

    const [sql, values] = mocks.db.run.mock.calls[0];
    expect(sql).toContain('INSERT INTO member_recipe_preferences');
    expect(sql).toContain('ON CONFLICT(member_id, recipe_id)');
    expect(values[1]).toBe('m1');
    expect(values[2]).toBe('r1');
    expect(values[3]).toBe('likes');
  });

  it('setzt eine negative Rezeptvorliebe per Upsert', async () => {
    await repository.setPreference('m1', 'r1', 'dislikes');

    const [sql, values] = mocks.db.run.mock.calls[0];
    expect(sql).toContain('ON CONFLICT(member_id, recipe_id)');
    expect(values[3]).toBe('dislikes');
  });

  it('setzt eine Rezeptvorliebe durch Löschen auf neutral zurück', async () => {
    await repository.setPreference('m1', 'r1', null);

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM member_recipe_preferences'),
      ['m1', 'r1'],
    );
  });
});
