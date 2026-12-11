import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const db = {
    query: vi.fn(),
    run: vi.fn(),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  };
  return {
    db,
    getDatabase: vi.fn(),
  };
});

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({ getDatabase: mocks.getDatabase }),
  },
}));

vi.mock('./sync-tracking-service', () => ({
  SyncTrackingService: {
    getInstance: () => ({
      recordMediaAssetSnapshot: vi.fn().mockResolvedValue(undefined),
      recordStorageLocationSnapshot: vi.fn().mockResolvedValue(undefined),
      recordStorageLocationDelete: vi.fn().mockResolvedValue(undefined),
      findMovedPantryAndLocationIds: vi.fn().mockResolvedValue({
        pantryItemIds: [],
        childLocationIds: [],
      }),
      recordPantryItemSnapshot: vi.fn().mockResolvedValue(undefined),
      recordPantryItemDelete: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import {
  PantryRepository,
  buildLocationPath,
  getDaysUntilExpiry,
  getDescendantLocationIds,
  getExpiryStatus,
  normalizePantryName,
  wouldCreateLocationCycle,
  type StorageLocation,
} from './pantry-repository';

const SAMPLE_LOCATIONS: StorageLocation[] = [
  {
    id: 'loc-kitchen',
    name: 'Küche',
    parent_id: null,
    sort_order: 0,
    photo_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'loc-cupboard',
    name: 'Schrank 2',
    parent_id: 'loc-kitchen',
    sort_order: 1,
    photo_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'loc-shelf',
    name: 'Fach 3',
    parent_id: 'loc-cupboard',
    sort_order: 2,
    photo_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
];

describe('Pantry-Hilfsfunktionen', () => {
  it('normalisiert Produktnamen umlaut- und leerzeichenbereinigt', () => {
    expect(normalizePantryName('  Dinkel-Mehl  Typ 630 ')).toBe('dinkel-mehl typ 630');
    expect(normalizePantryName('Äpfel Süß')).toBe('aepfel suess');
  });

  it('bildet vollständige hierarchische Lagerort-Pfade', () => {
    expect(buildLocationPath('loc-shelf', SAMPLE_LOCATIONS)).toBe('Küche › Schrank 2 › Fach 3');
    expect(buildLocationPath('loc-kitchen', SAMPLE_LOCATIONS)).toBe('Küche');
    expect(buildLocationPath(null, SAMPLE_LOCATIONS)).toBe('');
  });

  it('ermittelt alle untergeordneten Lagerort-IDs rekursiv', () => {
    const ids = getDescendantLocationIds('loc-kitchen', SAMPLE_LOCATIONS);
    expect([...ids].sort()).toEqual(['loc-cupboard', 'loc-kitchen', 'loc-shelf']);
  });

  it('erkennt Zyklen beim Verschieben von Lagerorten', () => {
    expect(wouldCreateLocationCycle('loc-kitchen', 'loc-kitchen', SAMPLE_LOCATIONS)).toBe(true);
    expect(wouldCreateLocationCycle('loc-kitchen', 'loc-shelf', SAMPLE_LOCATIONS)).toBe(true);
    expect(wouldCreateLocationCycle('loc-shelf', 'loc-kitchen', SAMPLE_LOCATIONS)).toBe(false);
    expect(wouldCreateLocationCycle('loc-shelf', null, SAMPLE_LOCATIONS)).toBe(false);
  });

  it('berechnet MHD-Status korrekt für abgelaufen, bald fällig und haltbar', () => {
    expect(getDaysUntilExpiry('2026-12-01', '2026-12-05')).toBe(-4);
    expect(getExpiryStatus('2026-12-01', '2026-12-05')).toBe('expired');
    expect(getExpiryStatus('2026-12-10', '2026-12-05')).toBe('soon');
    expect(getExpiryStatus('2026-12-20', '2026-12-05')).toBe('ok');
    expect(getExpiryStatus(null, '2026-12-05')).toBe('none');
  });
});

describe('PantryRepository', () => {
  let repository: PantryRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.beginTransaction.mockResolvedValue(undefined);
    mocks.db.commitTransaction.mockResolvedValue(undefined);
    mocks.db.rollbackTransaction.mockResolvedValue(undefined);
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });
    mocks.db.query.mockResolvedValue({ values: [] });
    repository = new PantryRepository();
  });

  it('verhindert Zyklen beim Verschieben eines Lagerorts in einen Unterort', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: SAMPLE_LOCATIONS });

    await expect(
      repository.updateLocation('loc-kitchen', {
        name: 'Küche',
        parent_id: 'loc-shelf',
      }),
    ).rejects.toThrow('Unterort verschoben');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('schützt nicht-leere Lagerorte beim Löschen im abort-Modus', async () => {
    mocks.db.query
      .mockResolvedValueOnce({ values: SAMPLE_LOCATIONS })
      .mockResolvedValueOnce({ values: [{ cnt: 2 }] });

    await expect(
      repository.deleteLocation('loc-cupboard', { mode: 'abort' }),
    ).rejects.toThrow('enthält noch Unterorte oder Vorräte');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.run).not.toHaveBeenCalled();
  });

  it('verschiebt Vorräte und Unterorte beim Löschen im move-Modus sicher', async () => {
    mocks.db.query
      .mockResolvedValueOnce({ values: SAMPLE_LOCATIONS })
      .mockResolvedValueOnce({ values: [{ cnt: 1 }] });

    await repository.deleteLocation('loc-cupboard', {
      mode: 'move',
      targetLocationId: 'loc-kitchen',
    });

    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE pantry_items'),
      ['loc-kitchen', expect.any(String), 'loc-cupboard'],
      false,
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE storage_locations'),
      ['loc-kitchen', expect.any(String), 'loc-cupboard'],
      false,
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      'DELETE FROM storage_locations WHERE id = ?',
      ['loc-cupboard'],
      false,
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('speichert Vorratseinträge mit normalisiertem Namen und getrenntem Produktfoto', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [{ id: 'loc-shelf' }] });

    const id = await repository.createItem(
      {
        name: 'Vollkorn-Nudeln',
        quantity: 500,
        unit: 'g',
        storage_location_id: 'loc-shelf',
        best_before_date: '2027-04-01',
      },
      {
        mediaId: 'prod-photo-1',
        relativePath: 'media/prod-photo-1.fkm',
        mimeType: 'image/jpeg',
        byteSize: 4096,
        sha256: 'hash-1',
        encryptionVersion: 1,
      },
    );

    expect(id).toBeTruthy();
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR IGNORE INTO media_assets'),
      expect.arrayContaining(['prod-photo-1']),
      false,
    );
    expect(mocks.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO pantry_items'),
      expect.arrayContaining(['Vollkorn-Nudeln', 'vollkorn-nudeln', 500, 'g', 'loc-shelf', 'prod-photo-1', '2027-04-01']),
      false,
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });
});
