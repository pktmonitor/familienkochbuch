import { beforeEach, describe, expect, it, vi } from 'vitest';

const { database, getDatabase } = vi.hoisted(() => {
  const database = {
    query: vi.fn(),
    run: vi.fn(),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  };

  const getDatabase = vi.fn();

  return { database, getDatabase };
});

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({ getDatabase }),
  },
}));

vi.mock('./sync-tracking-service', () => ({
  SyncTrackingService: {
    getInstance: () => ({
      recordMediaAssetSnapshot: vi.fn().mockResolvedValue(undefined),
      recordRecipeSnapshot: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { RecipeRepository } from './recipe-repository';

const recipeRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'recipe-1',
  name: 'Kartoffelsuppe',
  description: 'Eine einfache Suppe',
  category: 'soup',
  default_servings: 4,
  preparation_minutes: 15,
  cooking_minutes: 25,
  is_favorite: 0,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

const draft = {
  name: 'Kartoffelsuppe',
  description: 'Eine einfache Suppe',
  category: 'soup',
  default_servings: 4,
  preparation_minutes: 15,
  cooking_minutes: 25,
  ingredients: [
    { name: 'Kartoffeln', quantity: 500, unit: 'g' },
  ],
  steps: ['Kartoffeln schälen.', 'Alles kochen.'],
};

describe('RecipeRepository', () => {
  let repository: RecipeRepository;

  beforeEach(() => {
    vi.clearAllMocks();

    getDatabase.mockResolvedValue(database);

    database.query.mockResolvedValue({ values: [] });
    database.run.mockResolvedValue({});
    database.beginTransaction.mockResolvedValue({});
    database.commitTransaction.mockResolvedValue({});
    database.rollbackTransaction.mockResolvedValue({});

    repository = new RecipeRepository();
  });

  it('lädt alle Rezepte und wandelt Favoriten korrekt um', async () => {
    database.query.mockResolvedValueOnce({
      values: [recipeRow({ is_favorite: 1 })],
    });

    const recipes = await repository.getAll();

    expect(recipes).toHaveLength(1);
    expect(recipes[0].name).toBe('Kartoffelsuppe');
    expect(recipes[0].is_favorite).toBe(true);
    expect(database.query).toHaveBeenCalledTimes(1);
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('archived_at IS NULL')
    );
  });

  it('lädt Zutaten samt Rezeptzuordnung für den Zutatenfilter', async () => {
    database.query.mockResolvedValueOnce({
      values: [
        { recipe_id: 'recipe-1', name: 'Kartoffeln' },
        { recipe_id: 'recipe-2', name: 'Mehl' },
        { recipe_id: 'recipe-1', name: 'Milch' },
      ],
    });

    const rows = await repository.getIngredientFilterRows();

    expect(rows).toEqual([
      { recipeId: 'recipe-1', name: 'Kartoffeln' },
      { recipeId: 'recipe-2', name: 'Mehl' },
      { recipeId: 'recipe-1', name: 'Milch' },
    ]);

    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM recipe_ingredients')
    );
  });

  it('sucht Rezepte mit bereinigtem Suchtext', async () => {
    database.query.mockResolvedValueOnce({
      values: [recipeRow()],
    });

    const recipes = await repository.search('  Kartoffel  ');

    expect(recipes).toHaveLength(1);
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('archived_at IS NULL'),
      ['%Kartoffel%', '%Kartoffel%', '%Kartoffel%']
    );
  });

  it('liefert bei leerer Suche alle Rezepte', async () => {
    database.query.mockResolvedValueOnce({
      values: [recipeRow()],
    });

    const recipes = await repository.search('  ');

    expect(recipes).toHaveLength(1);
    expect(database.query).toHaveBeenCalledTimes(1);
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('SELECT * FROM recipes')
    );
  });

  it('lädt ein Rezept einschließlich Zutaten und Arbeitsschritten', async () => {
    database.query
      .mockResolvedValueOnce({
        values: [recipeRow({ is_favorite: 1 })],
      })
      .mockResolvedValueOnce({
        values: [
          {
            id: 'ingredient-1',
            name: 'Kartoffeln',
            quantity: 500,
            unit: 'g',
            position: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        values: [
          {
            id: 'step-1',
            instruction: 'Kartoffeln schälen.',
            position: 0,
          },
        ],
      });

    const recipe = await repository.getById('recipe-1');

    expect(recipe).not.toBeNull();
    expect(recipe?.is_favorite).toBe(true);
    expect(recipe?.ingredients).toHaveLength(1);
    expect(recipe?.ingredients[0].name).toBe('Kartoffeln');
    expect(recipe?.steps).toEqual(['Kartoffeln schälen.']);
    expect(database.query).toHaveBeenCalledTimes(3);
  });

  it('liefert null, wenn ein Rezept nicht existiert', async () => {
    database.query.mockResolvedValueOnce({ values: [] });

    const recipe = await repository.getById('unknown');

    expect(recipe).toBeNull();
    expect(database.query).toHaveBeenCalledTimes(1);
  });

  it('legt ein Rezept mit Zutaten und Schritten transaktional an', async () => {
    const id = await repository.create(draft);

    expect(id).toEqual(expect.any(String));
    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    expect(database.run).toHaveBeenCalledTimes(4);
    expect(database.commitTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).not.toHaveBeenCalled();

    for (const call of database.run.mock.calls) {
      expect(call[2]).toBe(false);
    }
  });

  it('legt ein Rezept auch ohne Zutaten und Arbeitsschritte an', async () => {
    const id = await repository.create({
      ...draft,
      ingredients: [],
      steps: [],
    });

    expect(id).toEqual(expect.any(String));
    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    expect(database.run).toHaveBeenCalledTimes(1);
    expect(database.commitTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('bearbeitet ein Rezept auch ohne Zutaten und Arbeitsschritte', async () => {
    await repository.update('recipe-1', {
      ...draft,
      ingredients: [],
      steps: [],
    });

    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    // Rezept-Update und Löschen der bisherigen Zutaten und Schritte.
    expect(database.run).toHaveBeenCalledTimes(3);
    expect(database.commitTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('rollt eine fehlgeschlagene Rezeptanlage zurück', async () => {
    const error = new Error('Testfehler beim Zutaten speichern');

    database.run
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(error);

    await expect(repository.create(draft)).rejects.toThrow(
      'Testfehler beim Zutaten speichern'
    );

    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(database.commitTransaction).not.toHaveBeenCalled();
  });

  it('bearbeitet Rezept, Zutaten und Schritte innerhalb einer Transaktion', async () => {
    await repository.update('recipe-1', draft);

    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    // Rezept-Update + 2 Deletes + 1 Zutat + 2 Arbeitsschritte.
    expect(database.run).toHaveBeenCalledTimes(6);
    expect(database.commitTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('rollt eine fehlgeschlagene Bearbeitung zurück', async () => {
    database.run.mockRejectedValueOnce(
      new Error('Testfehler beim Bearbeiten')
    );

    await expect(
      repository.update('recipe-1', draft)
    ).rejects.toThrow('Testfehler beim Bearbeiten');

    expect(database.beginTransaction).toHaveBeenCalledTimes(1);
    expect(database.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(database.commitTransaction).not.toHaveBeenCalled();
  });

  it('archiviert ein Rezept ohne abhängige Daten zu löschen', async () => {
    await repository.archive('recipe-1');

    expect(database.run).toHaveBeenCalledTimes(1);
    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE recipes'),
      [
        expect.any(String),
        expect.any(String),
        'recipe-1',
      ]
    );

    expect(database.beginTransaction).not.toHaveBeenCalled();
    expect(database.commitTransaction).not.toHaveBeenCalled();
    expect(database.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('stellt ein archiviertes Rezept wieder her', async () => {
    await repository.unarchive('recipe-1');

    expect(database.run).toHaveBeenCalledTimes(1);
    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('SET archived_at = NULL'),
      [
        expect.any(String),
        'recipe-1',
      ]
    );
  });

  it('lehnt eine leere Rezept-ID beim Wiederherstellen ab', async () => {
    await expect(repository.unarchive('   ')).rejects.toThrow(
      'Die Rezept-ID darf nicht leer sein.'
    );
    expect(database.run).not.toHaveBeenCalled();
  });

  it('lädt archivierte Rezepte separat', async () => {
    database.query.mockResolvedValueOnce({
      values: [
        recipeRow({
          archived_at: '2026-12-04T10:00:00.000Z',
        }),
      ],
    });

    const archived = await repository.getArchived();

    expect(archived).toHaveLength(1);
    expect(archived[0].archived_at).toBe(
      '2026-12-04T10:00:00.000Z'
    );
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('archived_at IS NOT NULL')
    );
  });

  it('setzt ein Rezept als Favorit', async () => {
    await repository.setFavorite('recipe-1', true);

    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('SET is_favorite = ?'),
      [1, expect.any(String), 'recipe-1']
    );
  });

  it('entfernt den Favoritenstatus eines Rezepts', async () => {
    await repository.setFavorite('recipe-1', false);

    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('SET is_favorite = ?'),
      [0, expect.any(String), 'recipe-1']
    );
  });

  it('lädt Favoriten und bildet sie als Boolean ab', async () => {
    database.query.mockResolvedValueOnce({
      values: [
        recipeRow({ id: 'favorite-1', is_favorite: 1 }),
        recipeRow({ id: 'favorite-2', is_favorite: '1' }),
      ],
    });

    const favorites = await repository.getFavorites();

    expect(favorites).toHaveLength(2);
    expect(favorites.every(recipe => recipe.is_favorite)).toBe(true);
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE is_favorite = 1')
    );
  });

  it('speichert Medienmetadaten beim Anlegen eines Rezepts', async () => {
    const asset = {
      mediaId: 'media-new',
      relativePath: 'recipe_media/media-new.fkm',
      mimeType: 'image/jpeg',
      byteSize: 2048,
      sha256: 'a'.repeat(64),
      encryptionVersion: 1,
    };

    const id = await repository.create(draft, asset);

    const mediaInsert = database.run.mock.calls.find(
      call => String(call[0]).includes('INSERT INTO media_assets')
    );

    expect(mediaInsert).toBeDefined();
    expect(mediaInsert?.[1]).toEqual([
      asset.mediaId,
      asset.relativePath,
      asset.mimeType,
      asset.byteSize,
      asset.sha256,
      asset.encryptionVersion,
      expect.any(String),
    ]);

    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE recipes SET main_photo_id = ?'),
      [asset.mediaId, id],
      false
    );
  });

  it('ersetzt die Fotozuordnung innerhalb der Rezepttransaktion', async () => {
    const asset = {
      mediaId: 'media-new',
      relativePath: 'recipe_media/media-new.fkm',
      mimeType: 'image/jpeg',
      byteSize: 2048,
      sha256: 'b'.repeat(64),
      encryptionVersion: 1,
    };

    database.query.mockResolvedValueOnce({
      values: [{ main_photo_id: 'media-old' }],
    });

    const previousPhotoId = await repository.update(
      'recipe-1',
      draft,
      asset
    );

    expect(previousPhotoId).toBe('media-old');
    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO media_assets'),
      expect.any(Array),
      false
    );
    expect(database.commitTransaction).toHaveBeenCalledOnce();
  });

  it('entfernt die Fotozuordnung innerhalb der Rezepttransaktion', async () => {
    database.query.mockResolvedValueOnce({
      values: [{ main_photo_id: 'media-old' }],
    });

    const previousPhotoId = await repository.update(
      'recipe-1',
      draft,
      null
    );

    expect(previousPhotoId).toBe('media-old');
    expect(database.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE recipes SET main_photo_id = ?'),
      [null, 'recipe-1'],
      false
    );
    expect(database.commitTransaction).toHaveBeenCalledOnce();
  });

});
