import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const db = {
    query: vi.fn(),
    run: vi.fn(),
    execute: vi.fn(),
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

import {
  BackupService,
  decryptBackupEnvelope,
  encryptBackupPayload,
  type BackupMediaBridge,
  type KochbuchBackupPayload,
} from './backup-service';

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);
const VALID_JPEG_BASE64 = toBase64(VALID_JPEG_BYTES);

function createMockBridge(initialPhotos: Record<string, { mimeType: string; base64Data: string }> = {}): BackupMediaBridge {
  const store = new Map(Object.entries(initialPhotos));
  let counter = 0;

  return {
    async readMedia(mediaId) {
      const entry = store.get(mediaId);
      if (!entry) return null;
      return {
        mimeType: entry.mimeType,
        base64Data: entry.base64Data,
        byteSize: fromBase64(entry.base64Data).byteLength,
      };
    },
    async storeNewMedia(mimeType, base64Data) {
      counter += 1;
      const newId = `restored-media-${counter}`;
      store.set(newId, { mimeType, base64Data });
      return {
        mediaId: newId,
        relativePath: `media/${newId}.fkm`,
        mimeType,
        byteSize: fromBase64(base64Data).byteLength,
        sha256: 'mock-sha256',
        encryptionVersion: 1,
      };
    },
    async deleteMedia(mediaId) {
      store.delete(mediaId);
    },
  };
}

describe('Backup-Verschlüsselung & Integrität', () => {
  it('verschlüsselt und entschlüsselt mit PBKDF2 + AES-256-GCM und lehnt falsches Passwort oder Manipulation ab', async () => {
    const emptyBundle: KochbuchBackupPayload['data'] = {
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
    const dataJson = JSON.stringify(emptyBundle);
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(dataJson),
    );
    const dataSha256 = Array.from(new Uint8Array(digest), b =>
      b.toString(16).padStart(2, '0'),
    ).join('');

    const payload: KochbuchBackupPayload = {
      manifest: {
        formatVersion: 1,
        exportType: 'full-backup',
        createdAt: '2026-12-08T10:00:00.000Z',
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
        dataSha256,
        mediaChecksums: {},
      },
      data: emptyBundle,
      mediaFiles: [],
    };

    const encrypted = await encryptBackupPayload(payload, 'Familie2026!', 100_000);
    const decrypted = await decryptBackupEnvelope(encrypted, 'Familie2026!');
    expect(decrypted.manifest.dataSha256).toBe(dataSha256);

    await expect(
      decryptBackupEnvelope(encrypted, 'FalschesPasswort'),
    ).rejects.toThrow('Passwort ist falsch');

    const tamperedObj = JSON.parse(new TextDecoder().decode(encrypted)) as {
      ciphertextBase64: string;
    };
    const ctBytes = fromBase64(tamperedObj.ciphertextBase64);
    ctBytes[0] ^= 0xff;
    tamperedObj.ciphertextBase64 = toBase64(ctBytes);
    const tamperedBytes = new TextEncoder().encode(JSON.stringify(tamperedObj));

    await expect(
      decryptBackupEnvelope(tamperedBytes, 'Familie2026!'),
    ).rejects.toThrow('verändert oder beschädigt');
  });

  it('lehnt zu kurze Passwörter beim Export ab', async () => {
    const service = new BackupService(createMockBridge());
    await expect(service.exportRecipes(['r1'], '123')).rejects.toThrow('mindestens 6 Zeichen');
  });
});

describe('BackupService – Export, Konfliktvorschau & Wiederherstellung', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.execute.mockResolvedValue({ changes: { changes: 0 } });
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });
    mocks.db.beginTransaction.mockResolvedValue(undefined);
    mocks.db.commitTransaction.mockResolvedValue(undefined);
    mocks.db.rollbackTransaction.mockResolvedValue(undefined);
  });

  it('exportiert vollständiges Backup inkl. Medien und analysiert Konflikte sowie mögliche Duplikate', async () => {
    const bridge = createMockBridge({
      'photo-1': { mimeType: 'image/jpeg', base64Data: VALID_JPEG_BASE64 },
    });
    const service = new BackupService(bridge);

    // exportFullBackup queries (1 integrity_check + 17 tables)
    mocks.db.query
      .mockResolvedValueOnce({ values: [{ integrity_check: 'ok' }] })
      .mockResolvedValueOnce({
        values: [
          {
            id: 'rec-1',
            name: 'Kartoffelsuppe',
            description: 'Sämig',
            category: 'Suppe',
            main_photo_id: 'photo-1',
            default_servings: 4,
            preparation_minutes: 15,
            cooking_minutes: 25,
            is_favorite: 1,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
            archived_at: null,
          },
          {
            id: 'rec-2',
            name: 'Kässpätzle',
            description: '',
            category: 'Hauptgericht',
            main_photo_id: null,
            default_servings: 4,
            preparation_minutes: 10,
            cooking_minutes: 20,
            is_favorite: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
            archived_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({
        values: [
          { id: 'ing-1', recipe_id: 'rec-1', name: 'Kartoffeln', quantity: 500, unit: 'g', position: 0 },
        ],
      })
      .mockResolvedValueOnce({
        values: [
          { id: 'step-1', recipe_id: 'rec-1', instruction: 'Kochen', position: 0 },
        ],
      })
      .mockResolvedValueOnce({ values: [] }) // ingredient_catalog
      .mockResolvedValueOnce({ values: [{ id: 'm1', name: 'Oma', created_at: '2026', updated_at: '2026' }] }) // family
      .mockResolvedValueOnce({ values: [] }) // preferences
      .mockResolvedValueOnce({ values: [] }) // meal_types
      .mockResolvedValueOnce({ values: [] }) // meal_slots
      .mockResolvedValueOnce({ values: [] }) // meal_day_skips
      .mockResolvedValueOnce({ values: [] }) // weekly_plans
      .mockResolvedValueOnce({ values: [] }) // weekly_plan_days
      .mockResolvedValueOnce({ values: [] }) // weekly_plan_attendees
      .mockResolvedValueOnce({ values: [] }) // planned_items
      .mockResolvedValueOnce({ values: [] }) // planned_item_attendees
      .mockResolvedValueOnce({ values: [] }) // shuffle_confirmations
      .mockResolvedValueOnce({ values: [] }) // cooking_events
      .mockResolvedValueOnce({ values: [{ id: 'loc-1', name: 'Küche', parent_id: null, sort_order: 0, photo_id: null, created_at: '2026', updated_at: '2026' }] })
      .mockResolvedValueOnce({ values: [{ id: 'pan-1', name: 'Mehl', normalized_name: 'mehl', quantity: 1, unit: 'kg', storage_location_id: 'loc-1', product_photo_id: null, best_before_date: null, created_at: '2026', updated_at: '2026' }] })
      .mockResolvedValueOnce({ values: [] }) // week_templates
      .mockResolvedValueOnce({ values: [] }) // week_template_items
      .mockResolvedValueOnce({
        values: [
          {
            id: 'shop-1',
            name: 'Milch',
            normalized_name: 'milch',
            quantity: 2,
            unit: 'l',
            category: 'Milchprodukte',
            note: '',
            preferred_store: '',
            recipe_id: null,
            recipe_name: '',
            status: 'open',
            checked_at: null,
            archived_at: null,
            created_by_device_id: 'dev-1',
            updated_by_device_id: 'dev-1',
            created_at: '2026',
            updated_at: '2026',
          },
        ],
      }) // shopping_items
      .mockResolvedValueOnce({ values: [] }) // shopping_category_orders
      .mockResolvedValueOnce({ values: [] }) // shopping_purchases
      .mockResolvedValueOnce({ values: [] }) // pantry_stock_movements
      .mockResolvedValueOnce({ values: [] }) // recipe_categories
      .mockResolvedValueOnce({ values: [] }) // recipe_category_merges
      .mockResolvedValueOnce({ values: [] }) // cooking_pantry_consumptions
      .mockResolvedValueOnce({ values: [] }); // app_settings (pantry_cooking_deduction_settings)

    const { bytes, payload } = await service.exportFullBackup('Sicher123!', {
      iterations: 100_000,
    });

    expect(payload.manifest.counts.recipes).toBe(2);
    expect(payload.manifest.counts.mediaFiles).toBe(1);
    expect(payload.manifest.counts.pantryItems).toBe(1);
    expect(payload.manifest.counts.shoppingItems).toBe(1);

    // analyzeBackup gegen veränderte lokale Datenbank:
    // rec-1 hat gleichen Inhalt -> unchanged? Machen wir lokale Beschreibung anders -> conflict!
    // rec-2 hat neue ID vs lokal 'rec-other' mit ähnlichem Namen 'Kaesspaetzle' -> possible-duplicate!
    mocks.db.query
      .mockResolvedValueOnce({
        values: [
          {
            id: 'rec-1',
            name: 'Kartoffelsuppe',
            description: 'Lokal geändert',
            category: 'Suppe',
            main_photo_id: null,
            default_servings: 4,
            preparation_minutes: 15,
            cooking_minutes: 25,
            is_favorite: 1,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-02T00:00:00.000Z',
            archived_at: null,
          },
          {
            id: 'rec-other',
            name: 'Kässpätzle',
            description: '',
            category: 'Hauptgericht',
            main_photo_id: null,
            default_servings: 4,
            preparation_minutes: 10,
            cooking_minutes: 20,
            is_favorite: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
            archived_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] });

    const analyzed = await service.analyzeBackup(bytes, 'Sicher123!');
    expect(analyzed.hasConflicts).toBe(true);
    expect(analyzed.hasPossibleDuplicates).toBe(true);
    expect(analyzed.recipeAnalyses.find(r => r.importedRecipe.id === 'rec-1')?.status).toBe('conflict');
    expect(analyzed.recipeAnalyses.find(r => r.importedRecipe.id === 'rec-2')?.status).toBe('possible-duplicate');
  });

  it('bereinigt neu angelegte Mediendateien und rollt Transaktion bei Fehler im Full-Restore zurück', async () => {
    const deleteSpy = vi.fn().mockResolvedValue(undefined);
    const bridge: BackupMediaBridge = {
      ...createMockBridge(),
      deleteMedia: deleteSpy,
    };
    const service = new BackupService(bridge);

    const payload: KochbuchBackupPayload = {
      manifest: {
        formatVersion: 1,
        exportType: 'full-backup',
        createdAt: '2026-12-08T10:00:00.000Z',
        appVersion: '1.0.0',
        includedSections: {
          recipes: true,
          family: true,
          weeklyPlans: true,
          cookingHistory: true,
          pantry: true,
          media: true,
        },
        counts: {
          recipes: 1,
          recipeIngredients: 0,
          recipeSteps: 0,
          familyMembers: 0,
          memberRecipePreferences: 0,
          weeklyPlans: 0,
          plannedItems: 0,
          cookingEvents: 0,
          storageLocations: 0,
          pantryItems: 0,
          mediaFiles: 1,
        },
        dataSha256: 'unused-in-apply',
        mediaChecksums: {},
      },
      data: {
        recipes: [
          {
            id: 'r1',
            main_photo_id: 'old-m1',
            name: 'Testrezept',
            description: '',
            category: 'Hauptgericht',
            suitable_meal_type_ids: [],
            default_servings: 4,
            preparation_minutes: 10,
            cooking_minutes: 20,
            is_favorite: false,
            archived_at: null,
            ingredients: [],
            steps: [],
            created_at: '2026-01-01',
            updated_at: '2026-01-01',
          },
        ],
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
      },
      mediaFiles: [
        {
          id: 'old-m1',
          mimeType: 'image/jpeg',
          dataBase64: VALID_JPEG_BASE64,
          sha256: 'abc',
        },
      ],
    };

    // oldMediaIds query + countCheck returns wrong count (0 instead of 1) to force rollback
    mocks.db.query
      .mockResolvedValueOnce({ values: [{ id: 'existing-local-media' }] })
      .mockResolvedValueOnce({ values: [{ cnt: 0 }] });

    await expect(
      service.applyBackupImport(
        {
          manifest: payload.manifest,
          payload,
          recipeAnalyses: [],
          hasConflicts: false,
          hasPossibleDuplicates: false,
        },
        { mode: 'full-restore' },
      ),
    ).rejects.toThrow('Wiederherstellungsprüfung fehlgeschlagen');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledWith('restored-media-1');
    expect(deleteSpy).not.toHaveBeenCalledWith('existing-local-media');
  });
});
