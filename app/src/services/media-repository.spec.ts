import { beforeEach, describe, expect, it, vi } from 'vitest';

const { database, getDatabase } = vi.hoisted(() => {
  const database = {
    run: vi.fn(),
    query: vi.fn(),
  };
  const getDatabase = vi.fn();
  return { database, getDatabase };
});

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({ getDatabase }),
  },
}));

import { MediaRepository } from './media-repository';

describe('MediaRepository', () => {
  let repository: MediaRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    getDatabase.mockResolvedValue(database);
    database.run.mockResolvedValue({});
    database.query.mockResolvedValue({ values: [] });
    repository = new MediaRepository();
  });

  it('löscht Metadaten nur, wenn kein Rezept mehr darauf verweist', async () => {
    await repository.deleteIfUnreferenced('media-1');

    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('NOT EXISTS'),
      ['media-1', 'media-1']
    );
  });

  it('lehnt eine leere Medien-ID ab', async () => {
    await expect(
      repository.deleteIfUnreferenced(' ')
    ).rejects.toThrow('Medien-ID darf nicht leer sein');

    expect(database.run).not.toHaveBeenCalled();
  });

  it('gibt Datenbankfehler weiter', async () => {
    database.run.mockRejectedValueOnce(new Error('DB-Fehler'));

    await expect(
      repository.deleteIfUnreferenced('media-1')
    ).rejects.toThrow('DB-Fehler');
  });

  it('erkennt eine vorhandene Rezeptreferenz', async () => {
    database.query.mockResolvedValueOnce({
      values: [{ referenced: 1 }],
    });

    await expect(
      repository.isReferenced('media-1')
    ).resolves.toBe(true);

    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('main_photo_id = ?'),
      ['media-1']
    );
  });

  it('erkennt ein nicht mehr referenziertes Medium', async () => {
    database.query.mockResolvedValueOnce({
      values: [],
    });

    await expect(
      repository.isReferenced('media-1')
    ).resolves.toBe(false);
  });

});
