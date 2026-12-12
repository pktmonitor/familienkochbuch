import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { DatabaseService } from './database-service';
import { MediaVault, type StoredMediaAsset } from './media-vault';
import { WebPhotoVaultService } from './web-photo-vault';
import { findSimilarRecipes } from './recipe-similarity';
import type { FamilyMember, MemberRecipePreference } from './family-repository';
import type { Recipe, RecipeIngredient } from './recipe-repository';
import type { PantryItem, StorageLocation } from './pantry-repository';
import type { CookingEvent } from './cooking-history-repository';
import type {
  PantryStockMovementRecord,
  ShoppingItem,
  ShoppingPurchaseRecord,
} from './shopping-types';
import {
  DEFAULT_SEEDED_MEAL_SLOTS,
  DEFAULT_SEEDED_MEAL_TYPES,
  MEAL_TYPE_IDS,
  resolveLegacyDinnerSlotId,
  type MealDaySkipRecord,
  type MealSlotRecord,
  type MealTypeRecord,
} from './meal-config-types';

export const BACKUP_FORMAT = 'familienkochbuch-archive';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_PBKDF2_ITERATIONS = 600_000;
export const MAX_BACKUP_ARCHIVE_BYTES = 200 * 1024 * 1024;
export const MAX_BACKUP_IMAGE_BYTES = 25 * 1024 * 1024;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export type BackupExportType = 'recipe-share' | 'full-backup';

export interface EncryptedBackupEnvelope {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    saltBase64: string;
  };
  cipher: {
    name: 'AES-256-GCM';
    ivBase64: string;
  };
  ciphertextBase64: string;
}

export interface BackupRecipeIngredientRow extends RecipeIngredient {
  recipe_id: string;
}

export interface BackupRecipeStepRow {
  id: string;
  recipe_id: string;
  instruction: string;
  position: number;
}

export interface BackupIngredientCatalogRow {
  id: string;
  name: string;
}

export interface BackupWeeklyPlanRow {
  id: string;
  week_start_date: string;
  created_at: string;
  updated_at: string;
}

export interface BackupWeeklyPlanDayRow {
  id: string;
  plan_id: string;
  plan_date: string;
}

export interface BackupWeeklyPlanAttendeeRow {
  id: string;
  plan_day_id: string;
  member_id: string;
}

export interface BackupPlannedItemRow {
  id: string;
  plan_id: string;
  plan_date: string;
  meal_type_id?: string;
  meal_slot_id?: string;
  slot: string;
  recipe_id: string;
  servings: number;
  status: 'planned' | 'cooked';
  created_at: string;
  updated_at: string;
}

export interface BackupPlannedItemAttendeeRow {
  id: string;
  planned_item_id: string;
  member_id: string;
}

export interface BackupWeeklyShuffleConfirmationRow {
  plan_day_id: string;
  proposal_key: 'A' | 'B' | 'C';
  confirmed_at: string;
}

export interface BackupWeekTemplateRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface BackupWeekTemplateItemRow {
  id: string;
  template_id: string;
  day_offset: number;
  meal_type_id?: string;
  meal_slot_id?: string;
  slot: string;
  recipe_id: string;
  servings: number;
}

export interface BackupMediaAssetMeta {
  id: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  created_at: string;
}

export interface BackupMediaPayload {
  id: string;
  mimeType: string;
  dataBase64: string;
  sha256: string;
}

export interface BackupDataBundle {
  recipes: Recipe[];
  recipeIngredients: BackupRecipeIngredientRow[];
  recipeSteps: BackupRecipeStepRow[];
  ingredientCatalog: BackupIngredientCatalogRow[];
  familyMembers: FamilyMember[];
  memberRecipePreferences: MemberRecipePreference[];
  mealTypes?: MealTypeRecord[];
  mealSlots?: MealSlotRecord[];
  mealDaySkips?: MealDaySkipRecord[];
  weeklyPlans: BackupWeeklyPlanRow[];
  weeklyPlanDays: BackupWeeklyPlanDayRow[];
  weeklyPlanAttendees: BackupWeeklyPlanAttendeeRow[];
  plannedItems: BackupPlannedItemRow[];
  plannedItemAttendees: BackupPlannedItemAttendeeRow[];
  weeklyShuffleConfirmations: BackupWeeklyShuffleConfirmationRow[];
  weekTemplates?: BackupWeekTemplateRow[];
  weekTemplateItems?: BackupWeekTemplateItemRow[];
  cookingEvents: CookingEvent[];
  storageLocations: StorageLocation[];
  pantryItems: PantryItem[];
  shoppingItems?: ShoppingItem[];
  shoppingCategoryOrder?: string[];
  shoppingPurchases?: ShoppingPurchaseRecord[];
  pantryStockMovements?: PantryStockMovementRecord[];
  mediaAssets: BackupMediaAssetMeta[];
}

export interface BackupCounts {
  recipes: number;
  recipeIngredients: number;
  recipeSteps: number;
  familyMembers: number;
  memberRecipePreferences: number;
  weeklyPlans: number;
  plannedItems: number;
  cookingEvents: number;
  storageLocations: number;
  pantryItems: number;
  shoppingItems?: number;
  shoppingPurchases?: number;
  pantryStockMovements?: number;
  mediaFiles: number;
}

export interface BackupManifest {
  formatVersion: number;
  exportType: BackupExportType;
  createdAt: string;
  appVersion: string;
  includedSections: {
    recipes: boolean;
    family: boolean;
    weeklyPlans: boolean;
    cookingHistory: boolean;
    pantry: boolean;
    shoppingList?: boolean;
    media: boolean;
  };
  counts: BackupCounts;
  dataSha256: string;
  mediaChecksums: Record<string, string>;
}

export interface KochbuchBackupPayload {
  manifest: BackupManifest;
  data: BackupDataBundle;
  mediaFiles: BackupMediaPayload[];
}

export type RecipeImportStatus =
  | 'new'
  | 'unchanged'
  | 'conflict'
  | 'possible-duplicate';

export type ConflictResolutionChoice = 'keep' | 'overwrite';

export interface AnalyzedImportRecipe {
  importedRecipe: Recipe;
  status: RecipeImportStatus;
  existingRecipeId?: string;
  existingRecipeName?: string;
  similarMatches: Array<{ id: string; name: string; archived: boolean }>;
}

export interface AnalyzedBackup {
  manifest: BackupManifest;
  payload: KochbuchBackupPayload;
  recipeAnalyses: AnalyzedImportRecipe[];
  hasConflicts: boolean;
  hasPossibleDuplicates: boolean;
}

export interface ApplyImportOptions {
  mode: 'merge' | 'full-restore';
  conflictResolutions?: Record<string, ConflictResolutionChoice>;
  selectedRecipeIds?: string[];
  includeSections?: {
    recipes?: boolean;
    family?: boolean;
    weeklyPlans?: boolean;
    cookingHistory?: boolean;
    pantry?: boolean;
    shoppingList?: boolean;
  };
  safetyBackupPassword?: string;
}

export interface ImportResultReport {
  mode: 'merge' | 'full-restore';
  importedRecipes: number;
  updatedRecipes: number;
  skippedRecipes: number;
  importedFamilyMembers: number;
  importedPreferences: number;
  importedWeeklyPlans: number;
  importedCookingEvents: number;
  importedStorageLocations: number;
  importedPantryItems: number;
  importedShoppingItems?: number;
  importedShoppingPurchases?: number;
  importedPantryStockMovements?: number;
  restoredMedia: number;
  preRestoreSnapshotBytes?: Uint8Array;
}

export interface BackupMediaBridge {
  readMedia(mediaId: string): Promise<{
    mimeType: string;
    base64Data: string;
    byteSize: number;
  } | null>;
  storeNewMedia(
    mimeType: string,
    base64Data: string,
  ): Promise<StoredMediaAsset>;
  deleteMedia(mediaId: string): Promise<void>;
}

function getCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Kryptografie-Funktionen (WebCrypto) stehen auf diesem Gerät nicht zur Verfügung.');
  }
  return globalThis.crypto;
}

function makeUuid(): string {
  const bytes = new Uint8Array(16);
  getCrypto().getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await getCrypto().subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function isValidImageBinary(bytes: Uint8Array, declaredMimeType: string): boolean {
  if (bytes.length < 12 || bytes.length > MAX_BACKUP_IMAGE_BYTES) {
    return false;
  }
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  if (declaredMimeType === 'image/jpeg') return isJpeg;
  if (declaredMimeType === 'image/png') return isPng;
  if (declaredMimeType === 'image/webp') return isWebp;
  return false;
}

function buildAadBytes(saltBase64: string, iterations: number): Uint8Array {
  return new TextEncoder().encode(
    `${BACKUP_FORMAT}:v${BACKUP_FORMAT_VERSION}:${saltBase64}:${iterations}`,
  );
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const crypto = getCrypto();
  const passwordKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    passwordKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function encryptBackupPayload(
  payload: KochbuchBackupPayload,
  password: string,
  iterations = BACKUP_PBKDF2_ITERATIONS,
): Promise<Uint8Array> {
  if (!password || password.length < 6) {
    throw new Error('Bitte vergib ein Passwort mit mindestens 6 Zeichen.');
  }

  const crypto = getCrypto();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const saltBase64 = bytesToBase64(salt);
  const ivBase64 = bytesToBase64(iv);
  const key = await deriveAesKey(password, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const aad = buildAadBytes(saltBase64, iterations);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    key,
    toArrayBuffer(plaintext),
  );

  const envelope: EncryptedBackupEnvelope = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      saltBase64,
    },
    cipher: {
      name: 'AES-256-GCM',
      ivBase64,
    },
    ciphertextBase64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };

  return new TextEncoder().encode(JSON.stringify(envelope));
}

export async function decryptBackupEnvelope(
  archiveBytes: Uint8Array,
  password: string,
): Promise<KochbuchBackupPayload> {
  if (archiveBytes.byteLength === 0) {
    throw new Error('Die ausgewählte Backup-Datei ist leer.');
  }
  if (archiveBytes.byteLength > MAX_BACKUP_ARCHIVE_BYTES) {
    throw new Error('Die Backup-Datei überschreitet die zulässige Maximalgröße.');
  }
  if (!password) {
    throw new Error('Bitte gib das Passwort für die Backup-Datei ein.');
  }

  let envelope: EncryptedBackupEnvelope;
  try {
    const rawText = new TextDecoder().decode(archiveBytes);
    envelope = JSON.parse(rawText) as EncryptedBackupEnvelope;
  } catch {
    throw new Error('Die Datei hat kein gültiges .kochbuch-Format.');
  }

  if (
    !envelope ||
    envelope.format !== BACKUP_FORMAT ||
    envelope.formatVersion !== BACKUP_FORMAT_VERSION ||
    envelope.kdf?.name !== 'PBKDF2' ||
    envelope.kdf?.hash !== 'SHA-256' ||
    envelope.cipher?.name !== 'AES-256-GCM' ||
    typeof envelope.kdf?.saltBase64 !== 'string' ||
    typeof envelope.cipher?.ivBase64 !== 'string' ||
    typeof envelope.ciphertextBase64 !== 'string'
  ) {
    throw new Error('Die Backup-Version oder das Dateiformat wird nicht unterstützt.');
  }

  const iterations = Number(envelope.kdf.iterations);
  if (
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 2_000_000
  ) {
    throw new Error('Die Schlüsselableitung dieser Backup-Datei ist ungültig.');
  }

  const salt = base64ToBytes(envelope.kdf.saltBase64);
  const iv = base64ToBytes(envelope.cipher.ivBase64);
  const ciphertext = base64ToBytes(envelope.ciphertextBase64);

  if (salt.length < 16 || iv.length !== 12 || ciphertext.length < 16) {
    throw new Error('Die Verschlüsselungsdaten der Backup-Datei sind beschädigt.');
  }

  const key = await deriveAesKey(password, salt, iterations, ['decrypt']);
  const aad = buildAadBytes(envelope.kdf.saltBase64, iterations);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await getCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
      },
      key,
      toArrayBuffer(ciphertext),
    );
  } catch {
    throw new Error(
      'Das Passwort ist falsch oder die Backup-Datei wurde verändert oder beschädigt.',
    );
  }

  let payload: KochbuchBackupPayload;
  try {
    payload = JSON.parse(
      new TextDecoder().decode(new Uint8Array(decryptedBuffer)),
    ) as KochbuchBackupPayload;
  } catch {
    throw new Error('Der entschlüsselte Backup-Inhalt ist beschädigt.');
  }

  await validateDecryptedPayload(payload);
  return payload;
}

async function validateDecryptedPayload(
  payload: KochbuchBackupPayload,
): Promise<void> {
  if (!payload || !payload.manifest || !payload.data || !Array.isArray(payload.mediaFiles)) {
    throw new Error('Das Backup enthält keine vollständigen Strukturdaten.');
  }
  if (payload.manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new Error('Die Manifest-Version dieses Backups wird nicht unterstützt.');
  }

  const expectedDataHash = await sha256Hex(
    new TextEncoder().encode(JSON.stringify(payload.data)),
  );
  if (expectedDataHash !== payload.manifest.dataSha256) {
    throw new Error('Die Integritätsprüfung der Backup-Daten ist fehlgeschlagen.');
  }

  const seenMediaIds = new Set<string>();
  for (const media of payload.mediaFiles) {
    if (!media.id || seenMediaIds.has(media.id)) {
      throw new Error('Doppelte oder ungültige Medien-ID im Backup.');
    }
    seenMediaIds.add(media.id);

    if (!ALLOWED_IMAGE_MIME_TYPES.has(media.mimeType)) {
      throw new Error('Das Backup enthält ein nicht unterstütztes Bildformat.');
    }

    const bytes = base64ToBytes(media.dataBase64);
    if (!isValidImageBinary(bytes, media.mimeType)) {
      throw new Error('Eine Mediendatei im Backup ist beschädigt oder ungültig.');
    }

    const actualSha = await sha256Hex(bytes);
    const expectedManifestSha = payload.manifest.mediaChecksums?.[media.id];
    if (actualSha !== media.sha256 || (expectedManifestSha && actualSha !== expectedManifestSha)) {
      throw new Error('Die Prüfsumme einer Mediendatei im Backup stimmt nicht überein.');
    }
  }
}

export function createPlatformMediaBridge(): BackupMediaBridge {
  const isWeb =
    Capacitor.getPlatform() === 'web' &&
    typeof window !== 'undefined' &&
    !import.meta.env.VITEST;

  if (isWeb) {
    const webVault = new WebPhotoVaultService();
    return {
      async readMedia(mediaId) {
        const res = await webVault.readRawPhoto(mediaId);
        if (!res) return null;
        return {
          mimeType: res.mimeType,
          base64Data: res.data,
          byteSize: res.byteSize,
        };
      },
      async storeNewMedia(mimeType, base64Data) {
        return webVault.storeRawPhoto(mimeType, base64Data);
      },
      async deleteMedia(mediaId) {
        await webVault.deletePhoto(mediaId);
      },
    };
  }

  return {
    async readMedia(mediaId) {
      const res = await MediaVault.readEncryptedPhoto({ mediaId });
      const bytes = base64ToBytes(res.data);
      return {
        mimeType: res.mimeType,
        base64Data: res.data,
        byteSize: bytes.byteLength,
      };
    },
    async storeNewMedia(mimeType, base64Data) {
      const mediaId = makeUuid();
      const ext =
        mimeType === 'image/png'
          ? 'png'
          : mimeType === 'image/webp'
            ? 'webp'
            : 'jpg';
      const tempPath = `backup_restore_${mediaId}.${ext}`;

      await Filesystem.writeFile({
        path: tempPath,
        data: base64Data,
        directory: Directory.Cache,
      });

      try {
        const uriResult = await Filesystem.getUri({
          path: tempPath,
          directory: Directory.Cache,
        });
        return await MediaVault.storeEncryptedPhoto({
          sourceUri: uriResult.uri,
          mediaId,
        });
      } finally {
        await Filesystem.deleteFile({
          path: tempPath,
          directory: Directory.Cache,
        }).catch(() => {});
      }
    },
    async deleteMedia(mediaId) {
      await MediaVault.deleteEncryptedPhoto({ mediaId });
    },
  };
}

function buildRecipeFingerprint(
  recipe: {
    name: string;
    description: string;
    category: string;
    suitable_meal_type_ids?: string[];
    default_servings: number;
    preparation_minutes: number;
    cooking_minutes: number;
    is_favorite: boolean;
    archived_at?: string | null;
  },
  ingredients: Array<{ name: string; quantity: number | null; unit: string; position: number }>,
  steps: Array<{ instruction: string; position: number }>,
): string {
  const sortedIngredients = [...ingredients]
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map(ing => ({
      name: ing.name.trim(),
      quantity: ing.quantity === null || ing.quantity === undefined ? null : Number(ing.quantity),
      unit: (ing.unit ?? '').trim(),
    }));
  const sortedSteps = [...steps]
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map(s => s.instruction.trim());

  return JSON.stringify({
    name: recipe.name.trim(),
    description: (recipe.description ?? '').trim(),
    category: (recipe.category ?? '').trim(),
    suitable_meal_type_ids: [...(recipe.suitable_meal_type_ids ?? [])].sort(),
    default_servings: Number(recipe.default_servings ?? 4),
    preparation_minutes: Number(recipe.preparation_minutes ?? 0),
    cooking_minutes: Number(recipe.cooking_minutes ?? 0),
    is_favorite: Boolean(recipe.is_favorite),
    archived_at: recipe.archived_at ?? null,
    ingredients: sortedIngredients,
    steps: sortedSteps,
  });
}

function sortStorageLocationsTopologically(
  locations: StorageLocation[],
): StorageLocation[] {
  const byId = new Map(locations.map(l => [l.id, l]));
  const result: StorageLocation[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  const visit = (loc: StorageLocation) => {
    if (visited.has(loc.id)) return;
    if (visiting.has(loc.id)) {
      // Zyklus im importierten Datenbestand abfangen.
      return;
    }
    visiting.add(loc.id);
    if (loc.parent_id && byId.has(loc.parent_id)) {
      visit(byId.get(loc.parent_id)!);
    }
    visiting.delete(loc.id);
    visited.add(loc.id);
    result.push(loc);
  };

  for (const loc of locations) {
    visit(loc);
  }
  return result;
}

export class BackupService {
  private readonly database = DatabaseService.getInstance();
  private readonly mediaBridge: BackupMediaBridge;

  constructor(mediaBridge?: BackupMediaBridge) {
    this.mediaBridge = mediaBridge ?? createPlatformMediaBridge();
  }

  private async connection() {
    return this.database.getDatabase();
  }

  private async verifyIntegrityBeforeExport(
    db: Awaited<ReturnType<DatabaseService['getDatabase']>>,
  ): Promise<void> {
    try {
      const check = await db.query('PRAGMA integrity_check;');
      const rows = (check.values ?? []) as Array<Record<string, unknown>>;
      const firstVal = rows[0] ? Object.values(rows[0])[0] : 'ok';
      if (typeof firstVal === 'string' && firstVal.toLowerCase() !== 'ok') {
        throw new Error(`Datenbankprüfung meldet Fehler: ${firstVal}`);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Datenbankprüfung')) {
        throw err;
      }
      // Einige Mock-Verbindungen liefern leeres Array für PRAGMA integrity_check.
    }
  }

  private async collectMediaFiles(
    mediaIds: Iterable<string | null | undefined>,
  ): Promise<{
    mediaAssets: BackupMediaAssetMeta[];
    mediaFiles: BackupMediaPayload[];
    mediaChecksums: Record<string, string>;
  }> {
    const uniqueIds = [...new Set(
      Array.from(mediaIds).filter((id): id is string => Boolean(id && id.trim())),
    )];
    const mediaAssets: BackupMediaAssetMeta[] = [];
    const mediaFiles: BackupMediaPayload[] = [];
    const mediaChecksums: Record<string, string> = {};
    const now = new Date().toISOString();

    for (const mediaId of uniqueIds) {
      try {
        const read = await this.mediaBridge.readMedia(mediaId);
        if (!read || !ALLOWED_IMAGE_MIME_TYPES.has(read.mimeType)) continue;
        const bytes = base64ToBytes(read.base64Data);
        if (!isValidImageBinary(bytes, read.mimeType)) continue;
        const sha256 = await sha256Hex(bytes);

        mediaAssets.push({
          id: mediaId,
          mime_type: read.mimeType,
          byte_size: bytes.byteLength,
          sha256,
          created_at: now,
        });
        mediaFiles.push({
          id: mediaId,
          mimeType: read.mimeType,
          dataBase64: read.base64Data,
          sha256,
        });
        mediaChecksums[mediaId] = sha256;
      } catch {
        // Fehlendes oder unlesbares Foto überspringen, damit der Rest sicher exportiert wird.
      }
    }

    return { mediaAssets, mediaFiles, mediaChecksums };
  }

  private parseSuitableMealTypeIds(row: Record<string, unknown>): string[] {
    if (Array.isArray(row.suitable_meal_type_ids)) {
      return [...new Set(row.suitable_meal_type_ids.map(v => String(v).trim()).filter(Boolean))];
    }
    const raw = row.suitable_meal_type_ids_json;
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return [...new Set(parsed.map(v => String(v).trim()).filter(Boolean))];
    } catch {
      return [];
    }
  }

  private mapRecipeRows(rows: Record<string, unknown>[]): Recipe[] {
    return rows.map(row => ({
      id: String(row.id),
      main_photo_id: (row.main_photo_id as string | null) ?? null,
      name: String(row.name ?? ''),
      description: String(row.description ?? ''),
      category: String(row.category ?? ''),
      suitable_meal_type_ids: this.parseSuitableMealTypeIds(row),
      default_servings: Number(row.default_servings ?? 4),
      preparation_minutes: Number(row.preparation_minutes ?? 0),
      cooking_minutes: Number(row.cooking_minutes ?? 0),
      is_favorite: Number(row.is_favorite ?? 0) === 1 || row.is_favorite === true,
      archived_at: (row.archived_at as string | null) ?? null,
      ingredients: [],
      steps: [],
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }));
  }

  /**
   * Exportiert ein einzelnes Rezept oder ausgewählte Rezepte zum Teilen (.kochbuch).
   */
  public async exportRecipes(
    recipeIds: string[],
    password: string,
    options: { includePreferences?: boolean; appVersion?: string } = {},
  ): Promise<{ bytes: Uint8Array; payload: KochbuchBackupPayload }> {
    const uniqueIds = [...new Set(recipeIds.map(id => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw new Error('Bitte wähle mindestens ein Rezept für den Export aus.');
    }
    if (!password || password.length < 6) {
      throw new Error('Bitte vergib ein Passwort mit mindestens 6 Zeichen.');
    }

    const db = await this.connection();
    const placeholders = uniqueIds.map(() => '?').join(', ');

    const recipesRes = await db.query(
      `SELECT * FROM recipes WHERE id IN (${placeholders}) ORDER BY name COLLATE NOCASE ASC`,
      uniqueIds,
    );
    const recipes = this.mapRecipeRows((recipesRes.values ?? []) as Record<string, unknown>[]);
    if (recipes.length === 0) {
      throw new Error('Keines der ausgewählten Rezepte wurde gefunden.');
    }

    const foundIds = recipes.map(r => r.id);
    const foundPlaceholders = foundIds.map(() => '?').join(', ');

    const ingRes = await db.query(
      `SELECT * FROM recipe_ingredients WHERE recipe_id IN (${foundPlaceholders}) ORDER BY position ASC`,
      foundIds,
    );
    const recipeIngredients = (ingRes.values ?? []) as BackupRecipeIngredientRow[];

    const stepRes = await db.query(
      `SELECT * FROM recipe_steps WHERE recipe_id IN (${foundPlaceholders}) ORDER BY position ASC`,
      foundIds,
    );
    const recipeSteps = (stepRes.values ?? []) as BackupRecipeStepRow[];

    let familyMembers: FamilyMember[] = [];
    let memberRecipePreferences: MemberRecipePreference[] = [];

    if (options.includePreferences) {
      const prefRes = await db.query(
        `SELECT * FROM member_recipe_preferences WHERE recipe_id IN (${foundPlaceholders})`,
        foundIds,
      );
      memberRecipePreferences = (prefRes.values ?? []) as MemberRecipePreference[];

      const memberIds = [...new Set(memberRecipePreferences.map(p => p.member_id))];
      if (memberIds.length > 0) {
        const memPlaceholders = memberIds.map(() => '?').join(', ');
        const memRes = await db.query(
          `SELECT * FROM family_members WHERE id IN (${memPlaceholders})`,
          memberIds,
        );
        familyMembers = (memRes.values ?? []) as FamilyMember[];
      }
    }

    const { mediaAssets, mediaFiles, mediaChecksums } = await this.collectMediaFiles(
      recipes.map(r => r.main_photo_id),
    );

    const data: BackupDataBundle = {
      recipes,
      recipeIngredients,
      recipeSteps,
      ingredientCatalog: [],
      familyMembers,
      memberRecipePreferences,
      weeklyPlans: [],
      weeklyPlanDays: [],
      weeklyPlanAttendees: [],
      plannedItems: [],
      plannedItemAttendees: [],
      weeklyShuffleConfirmations: [],
      cookingEvents: [],
      storageLocations: [],
      pantryItems: [],
      shoppingItems: [],
      mediaAssets,
    };

    const payload = await this.buildPayload(
      'recipe-share',
      data,
      mediaFiles,
      mediaChecksums,
      {
        recipes: true,
        family: Boolean(options.includePreferences),
        weeklyPlans: false,
        cookingHistory: false,
        pantry: false,
        shoppingList: false,
        media: mediaFiles.length > 0,
      },
      options.appVersion ?? '1.1.0-beta.1',
    );

    const bytes = await encryptBackupPayload(payload, password);
    return { bytes, payload };
  }

  /**
   * Erstellt ein vollständiges verschlüsseltes Backup aller Kochbuchdaten inkl. Medien.
   */
  public async exportFullBackup(
    password: string,
    options: { appVersion?: string; iterations?: number } = {},
  ): Promise<{ bytes: Uint8Array; payload: KochbuchBackupPayload }> {
    if (!password || password.length < 6) {
      throw new Error('Bitte vergib ein Passwort mit mindestens 6 Zeichen.');
    }

    const db = await this.connection();
    await this.verifyIntegrityBeforeExport(db);

    const [
      recipesRes,
      ingRes,
      stepRes,
      catalogRes,
      familyRes,
      prefRes,
      mealTypesRes,
      mealSlotsRes,
      mealDaySkipsRes,
      weeklyPlansRes,
      weeklyDaysRes,
      weeklyAttendeesRes,
      plannedItemsRes,
      plannedItemAttendeesRes,
      shuffleConfRes,
      cookingEventsRes,
      locationsRes,
      pantryRes,
      weekTemplatesRes,
      weekTemplateItemsRes,
      shoppingItemsRes,
      shoppingCategoryOrderRes,
      shoppingPurchasesRes,
      pantryStockMovementsRes,
    ] = await Promise.all([
      db.query('SELECT * FROM recipes ORDER BY created_at ASC, id ASC'),
      db.query('SELECT * FROM recipe_ingredients ORDER BY recipe_id ASC, position ASC'),
      db.query('SELECT * FROM recipe_steps ORDER BY recipe_id ASC, position ASC'),
      db.query('SELECT * FROM ingredient_catalog ORDER BY name ASC'),
      db.query('SELECT * FROM family_members ORDER BY created_at ASC, id ASC'),
      db.query('SELECT * FROM member_recipe_preferences ORDER BY id ASC'),
      Promise.resolve(db.query('SELECT * FROM meal_types ORDER BY sort_order ASC, id ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM meal_slots ORDER BY meal_type_id ASC, sort_order ASC, id ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM meal_day_skips ORDER BY plan_date ASC, meal_type_id ASC')).catch(() => ({ values: [] })),
      db.query('SELECT * FROM weekly_plans ORDER BY week_start_date ASC'),
      db.query('SELECT * FROM weekly_plan_days ORDER BY plan_date ASC'),
      db.query('SELECT * FROM weekly_plan_attendees ORDER BY id ASC'),
      db.query('SELECT * FROM planned_items ORDER BY plan_date ASC, id ASC'),
      db.query('SELECT * FROM planned_item_attendees ORDER BY id ASC'),
      db.query('SELECT * FROM weekly_shuffle_confirmations ORDER BY plan_day_id ASC'),
      db.query('SELECT * FROM cooking_events ORDER BY cooked_at ASC, id ASC'),
      db.query('SELECT * FROM storage_locations ORDER BY sort_order ASC, created_at ASC'),
      db.query('SELECT * FROM pantry_items ORDER BY created_at ASC, id ASC'),
      Promise.resolve(db.query('SELECT * FROM week_templates ORDER BY created_at ASC, id ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM week_template_items ORDER BY template_id ASC, day_offset ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM shopping_items ORDER BY created_at ASC, id ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query("SELECT order_json FROM shopping_category_orders WHERE id = 'default'")).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM shopping_purchases ORDER BY purchased_at ASC, id ASC')).catch(() => ({ values: [] })),
      Promise.resolve(db.query('SELECT * FROM pantry_stock_movements ORDER BY occurred_at ASC, id ASC')).catch(() => ({ values: [] })),
    ]);

    const recipes = this.mapRecipeRows((recipesRes.values ?? []) as Record<string, unknown>[]);
    const mealTypes: MealTypeRecord[] = ((mealTypesRes?.values ?? []) as Array<Record<string, unknown>>).map(row => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      sort_order: Number(row.sort_order ?? 0),
      is_active: Number(row.is_active ?? 1) === 1 || row.is_active === true,
      is_system: Number(row.is_system ?? 0) === 1 || row.is_system === true,
      archived_at: (row.archived_at as string | null) ?? null,
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }));
    const mealSlots: MealSlotRecord[] = ((mealSlotsRes?.values ?? []) as Array<Record<string, unknown>>).map(row => ({
      id: String(row.id),
      meal_type_id: String(row.meal_type_id),
      name: String(row.name ?? ''),
      slot_key: String(row.slot_key ?? 'custom'),
      preferred_category_key:
        row.preferred_category_key === 'soup' ||
        row.preferred_category_key === 'main' ||
        row.preferred_category_key === 'side' ||
        row.preferred_category_key === 'any'
          ? row.preferred_category_key
          : 'any',
      sort_order: Number(row.sort_order ?? 0),
      is_active: Number(row.is_active ?? 1) === 1 || row.is_active === true,
      is_system: Number(row.is_system ?? 0) === 1 || row.is_system === true,
      archived_at: (row.archived_at as string | null) ?? null,
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }));
    const mealDaySkips: MealDaySkipRecord[] = ((mealDaySkipsRes?.values ?? []) as Array<Record<string, unknown>>).map(row => ({
      id: String(row.id),
      plan_date: String(row.plan_date),
      meal_type_id: String(row.meal_type_id),
      is_skipped: Number(row.is_skipped ?? 1) === 1 || row.is_skipped === true,
      updated_by_device_id: String(row.updated_by_device_id ?? ''),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }));
    const cookingEvents = (cookingEventsRes.values ?? []) as CookingEvent[];
    const storageLocations = (locationsRes.values ?? []) as StorageLocation[];
    const pantryItems: PantryItem[] = ((pantryRes.values ?? []) as Array<Record<string, unknown>>).map(row => {
      let appliedMovementIds: string[] = [];
      if (Array.isArray(row.applied_movement_ids)) {
        appliedMovementIds = row.applied_movement_ids.map(String).filter(Boolean);
      } else if (typeof row.applied_movement_ids_json === 'string' && row.applied_movement_ids_json.trim()) {
        try {
          const parsed = JSON.parse(row.applied_movement_ids_json) as unknown;
          if (Array.isArray(parsed)) {
            appliedMovementIds = parsed.map(String).filter(Boolean);
          }
        } catch {
          appliedMovementIds = [];
        }
      }
      return {
        id: String(row.id),
        name: String(row.name ?? ''),
        normalized_name: String(row.normalized_name ?? ''),
        quantity:
          row.quantity === null || row.quantity === undefined
            ? null
            : Number(row.quantity),
        unit: String(row.unit ?? ''),
        storage_location_id: row.storage_location_id ? String(row.storage_location_id) : null,
        product_photo_id: row.product_photo_id ? String(row.product_photo_id) : null,
        best_before_date: row.best_before_date ? String(row.best_before_date) : null,
        brand: String(row.brand ?? ''),
        barcode: String(row.barcode ?? ''),
        purchase_price:
          row.purchase_price === null || row.purchase_price === undefined
            ? null
            : Number(row.purchase_price),
        last_purchased_at: row.last_purchased_at ? String(row.last_purchased_at) : null,
        applied_movement_ids: appliedMovementIds,
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      };
    });
    const shoppingItems = (shoppingItemsRes?.values ?? []) as ShoppingItem[];
    const shoppingPurchases = (shoppingPurchasesRes?.values ?? []) as ShoppingPurchaseRecord[];
    const pantryStockMovements = (pantryStockMovementsRes?.values ?? []) as PantryStockMovementRecord[];
    const rawOrderRow = ((shoppingCategoryOrderRes?.values ?? [])[0] as { order_json?: string } | undefined)?.order_json;
    let shoppingCategoryOrder: string[] | undefined;
    if (rawOrderRow) {
      try {
        const parsedOrder = JSON.parse(rawOrderRow) as unknown;
        if (Array.isArray(parsedOrder)) {
          shoppingCategoryOrder = parsedOrder.map(String);
        }
      } catch {
        shoppingCategoryOrder = undefined;
      }
    }

    const referencedMediaIds = [
      ...recipes.map(r => r.main_photo_id),
      ...cookingEvents.map(e => e.photo_id),
      ...storageLocations.map(l => l.photo_id),
      ...pantryItems.map(p => p.product_photo_id),
      ...shoppingItems.map(s => s.product_photo_id),
      ...shoppingPurchases.map(p => p.product_photo_id),
    ];

    const { mediaAssets, mediaFiles, mediaChecksums } =
      await this.collectMediaFiles(referencedMediaIds);

    const data: BackupDataBundle = {
      recipes,
      recipeIngredients: (ingRes.values ?? []) as BackupRecipeIngredientRow[],
      recipeSteps: (stepRes.values ?? []) as BackupRecipeStepRow[],
      ingredientCatalog: (catalogRes.values ?? []) as BackupIngredientCatalogRow[],
      familyMembers: (familyRes.values ?? []) as FamilyMember[],
      memberRecipePreferences: (prefRes.values ?? []) as MemberRecipePreference[],
      mealTypes,
      mealSlots,
      mealDaySkips,
      weeklyPlans: (weeklyPlansRes.values ?? []) as BackupWeeklyPlanRow[],
      weeklyPlanDays: (weeklyDaysRes.values ?? []) as BackupWeeklyPlanDayRow[],
      weeklyPlanAttendees: (weeklyAttendeesRes.values ?? []) as BackupWeeklyPlanAttendeeRow[],
      plannedItems: (plannedItemsRes.values ?? []) as BackupPlannedItemRow[],
      plannedItemAttendees: (plannedItemAttendeesRes.values ?? []) as BackupPlannedItemAttendeeRow[],
      weeklyShuffleConfirmations: (shuffleConfRes.values ?? []) as BackupWeeklyShuffleConfirmationRow[],
      weekTemplates: (weekTemplatesRes.values ?? []) as BackupWeekTemplateRow[],
      weekTemplateItems: (weekTemplateItemsRes.values ?? []) as BackupWeekTemplateItemRow[],
      cookingEvents,
      storageLocations,
      pantryItems,
      shoppingItems,
      shoppingCategoryOrder,
      shoppingPurchases,
      pantryStockMovements,
      mediaAssets,
    };

    const payload = await this.buildPayload(
      'full-backup',
      data,
      mediaFiles,
      mediaChecksums,
      {
        recipes: true,
        family: true,
        weeklyPlans: true,
        cookingHistory: true,
        pantry: true,
        shoppingList: true,
        media: true,
      },
      options.appVersion ?? '1.1.0-beta.1',
    );

    const bytes = await encryptBackupPayload(
      payload,
      password,
      options.iterations ?? BACKUP_PBKDF2_ITERATIONS,
    );
    return { bytes, payload };
  }

  private async buildPayload(
    exportType: BackupExportType,
    data: BackupDataBundle,
    mediaFiles: BackupMediaPayload[],
    mediaChecksums: Record<string, string>,
    includedSections: BackupManifest['includedSections'],
    appVersion: string,
  ): Promise<KochbuchBackupPayload> {
    const dataSha256 = await sha256Hex(
      new TextEncoder().encode(JSON.stringify(data)),
    );

    const manifest: BackupManifest = {
      formatVersion: BACKUP_FORMAT_VERSION,
      exportType,
      createdAt: new Date().toISOString(),
      appVersion,
      includedSections,
      counts: {
        recipes: data.recipes.length,
        recipeIngredients: data.recipeIngredients.length,
        recipeSteps: data.recipeSteps.length,
        familyMembers: data.familyMembers.length,
        memberRecipePreferences: data.memberRecipePreferences.length,
        weeklyPlans: data.weeklyPlans.length,
        plannedItems: data.plannedItems.length,
        cookingEvents: data.cookingEvents.length,
        storageLocations: data.storageLocations.length,
        pantryItems: data.pantryItems.length,
        shoppingItems: (data.shoppingItems ?? []).length,
        shoppingPurchases: (data.shoppingPurchases ?? []).length,
        pantryStockMovements: (data.pantryStockMovements ?? []).length,
        mediaFiles: mediaFiles.length,
      },
      dataSha256,
      mediaChecksums,
    };

    return { manifest, data, mediaFiles };
  }

  /**
   * Entschlüsselt und prüft eine .kochbuch-Datei in einer isolierten Vorschau,
   * ohne die lokale Datenbank oder lokale Mediendateien zu verändern.
   */
  public async analyzeBackup(
    archiveBytes: Uint8Array,
    password: string,
  ): Promise<AnalyzedBackup> {
    const payload = await decryptBackupEnvelope(archiveBytes, password);
    const db = await this.connection();

    const [existingRecipesRes, existingIngRes, existingStepsRes] = await Promise.all([
      db.query('SELECT * FROM recipes'),
      db.query('SELECT * FROM recipe_ingredients ORDER BY position ASC'),
      db.query('SELECT * FROM recipe_steps ORDER BY position ASC'),
    ]);

    const existingRecipes = this.mapRecipeRows(
      (existingRecipesRes.values ?? []) as Record<string, unknown>[],
    );
    const existingIngredients = (existingIngRes.values ?? []) as BackupRecipeIngredientRow[];
    const existingSteps = (existingStepsRes.values ?? []) as BackupRecipeStepRow[];

    const existingById = new Map(existingRecipes.map(r => [r.id, r]));
    const existingIngByRecipe = new Map<string, BackupRecipeIngredientRow[]>();
    const existingStepsByRecipe = new Map<string, BackupRecipeStepRow[]>();

    for (const ing of existingIngredients) {
      const list = existingIngByRecipe.get(ing.recipe_id) ?? [];
      list.push(ing);
      existingIngByRecipe.set(ing.recipe_id, list);
    }
    for (const step of existingSteps) {
      const list = existingStepsByRecipe.get(step.recipe_id) ?? [];
      list.push(step);
      existingStepsByRecipe.set(step.recipe_id, list);
    }

    const importedIngByRecipe = new Map<string, BackupRecipeIngredientRow[]>();
    const importedStepsByRecipe = new Map<string, BackupRecipeStepRow[]>();
    for (const ing of payload.data.recipeIngredients) {
      const list = importedIngByRecipe.get(ing.recipe_id) ?? [];
      list.push(ing);
      importedIngByRecipe.set(ing.recipe_id, list);
    }
    for (const step of payload.data.recipeSteps) {
      const list = importedStepsByRecipe.get(step.recipe_id) ?? [];
      list.push(step);
      importedStepsByRecipe.set(step.recipe_id, list);
    }

    const recipeAnalyses: AnalyzedImportRecipe[] = payload.data.recipes.map(
      importedRecipe => {
        const sameIdExisting = existingById.get(importedRecipe.id);
        if (sameIdExisting) {
          const importedFp = buildRecipeFingerprint(
            importedRecipe,
            importedIngByRecipe.get(importedRecipe.id) ?? [],
            importedStepsByRecipe.get(importedRecipe.id) ?? [],
          );
          const existingFp = buildRecipeFingerprint(
            sameIdExisting,
            existingIngByRecipe.get(sameIdExisting.id) ?? [],
            existingStepsByRecipe.get(sameIdExisting.id) ?? [],
          );

          if (importedFp === existingFp) {
            return {
              importedRecipe,
              status: 'unchanged',
              existingRecipeId: sameIdExisting.id,
              existingRecipeName: sameIdExisting.name,
              similarMatches: [],
            };
          }

          return {
            importedRecipe,
            status: 'conflict',
            existingRecipeId: sameIdExisting.id,
            existingRecipeName: sameIdExisting.name,
            similarMatches: [],
          };
        }

        const similar = findSimilarRecipes(
          importedRecipe.name,
          existingRecipes,
        );
        if (similar.length > 0) {
          return {
            importedRecipe,
            status: 'possible-duplicate',
            similarMatches: similar.map(s => ({
              id: s.id,
              name: s.name,
              archived: s.archived,
            })),
          };
        }

        return {
          importedRecipe,
          status: 'new',
          similarMatches: [],
        };
      },
    );

    return {
      manifest: payload.manifest,
      payload,
      recipeAnalyses,
      hasConflicts: recipeAnalyses.some(item => item.status === 'conflict'),
      hasPossibleDuplicates: recipeAnalyses.some(
        item => item.status === 'possible-duplicate',
      ),
    };
  }

  /**
   * Übernimmt einen geprüften Import oder führt eine kontrollierte
   * vollständige Wiederherstellung durch.
   * Bei Fehlern bleiben alle bestehenden Daten und Medien unangetastet.
   */
  public async applyBackupImport(
    analyzed: AnalyzedBackup,
    options: ApplyImportOptions,
  ): Promise<ImportResultReport> {
    if (options.mode === 'full-restore') {
      return this.applyFullRestore(analyzed, options.safetyBackupPassword);
    }
    return this.applySelectiveMerge(analyzed, options);
  }

  private async stageMediaForImport(
    mediaFiles: BackupMediaPayload[],
    neededMediaIds: Set<string>,
  ): Promise<{
    mappedAssets: Map<string, StoredMediaAsset>;
    newlyCreatedMediaIds: string[];
  }> {
    const mappedAssets = new Map<string, StoredMediaAsset>();
    const newlyCreatedMediaIds: string[] = [];

    try {
      for (const media of mediaFiles) {
        if (!neededMediaIds.has(media.id)) continue;
        const stored = await this.mediaBridge.storeNewMedia(
          media.mimeType,
          media.dataBase64,
        );
        mappedAssets.set(media.id, stored);
        newlyCreatedMediaIds.push(stored.mediaId);
      }
      return { mappedAssets, newlyCreatedMediaIds };
    } catch (error) {
      for (const createdId of newlyCreatedMediaIds) {
        await this.mediaBridge.deleteMedia(createdId).catch(() => {});
      }
      throw error;
    }
  }

  private async cleanupStagedMedia(mediaIds: string[]): Promise<void> {
    for (const id of mediaIds) {
      await this.mediaBridge.deleteMedia(id).catch(() => {});
    }
  }

  private async applyFullRestore(
    analyzed: AnalyzedBackup,
    safetyBackupPassword?: string,
  ): Promise<ImportResultReport> {
    const { payload } = analyzed;
    const db = await this.connection();

    // Vor vollständiger Ersetzung automatische Sicherheitskopie der aktuellen Daten erstellen.
    let preRestoreSnapshotBytes: Uint8Array | undefined;
    if (safetyBackupPassword && safetyBackupPassword.length >= 6) {
      const snapshot = await this.exportFullBackup(safetyBackupPassword, {
        appVersion: payload.manifest.appVersion,
      });
      preRestoreSnapshotBytes = snapshot.bytes;
    }

    const oldMediaRes = await db.query('SELECT id FROM media_assets');
    const oldMediaIds = ((oldMediaRes.values ?? []) as Array<{ id: string }>).map(
      row => row.id,
    );

    const neededMediaIds = new Set(payload.mediaFiles.map(m => m.id));
    const { mappedAssets, newlyCreatedMediaIds } = await this.stageMediaForImport(
      payload.mediaFiles,
      neededMediaIds,
    );

    const mapMediaId = (oldId: string | null | undefined): string | null => {
      if (!oldId) return null;
      return mappedAssets.get(oldId)?.mediaId ?? null;
    };

    const now = new Date().toISOString();

    await db.execute('PRAGMA foreign_keys = ON;');
    await db.beginTransaction();
    try {

      // Bestehende Daten in korrekter Fremdschlüssel-Reihenfolge leeren.
      await db.run('DELETE FROM pantry_stock_movements', [], false).catch(() => {});
      await db.run('DELETE FROM shopping_purchases', [], false).catch(() => {});
      await db.run('DELETE FROM shopping_items', [], false).catch(() => {});
      await db.run('DELETE FROM shopping_category_orders', [], false).catch(() => {});
      await db.run('DELETE FROM meal_day_skips', [], false).catch(() => {});
      await db.run('DELETE FROM week_template_items', [], false).catch(() => {});
      await db.run('DELETE FROM week_templates', [], false).catch(() => {});
      await db.run('DELETE FROM weekly_shuffle_confirmations', [], false);
      await db.run('DELETE FROM planned_item_attendees', [], false);
      await db.run('DELETE FROM cooking_events', [], false);
      await db.run('DELETE FROM planned_items', [], false);
      await db.run('DELETE FROM weekly_plan_attendees', [], false);
      await db.run('DELETE FROM weekly_plan_days', [], false);
      await db.run('DELETE FROM weekly_plans', [], false);
      await db.run('DELETE FROM meal_slots', [], false).catch(() => {});
      await db.run('DELETE FROM meal_types', [], false).catch(() => {});
      await db.run('DELETE FROM member_recipe_preferences', [], false);
      await db.run('DELETE FROM family_members', [], false);
      await db.run('DELETE FROM pantry_items', [], false);
      await db.run('DELETE FROM storage_locations', [], false);
      await db.run('DELETE FROM recipe_steps', [], false);
      await db.run('DELETE FROM recipe_ingredients', [], false);
      await db.run('DELETE FROM recipes', [], false);
      await db.run('DELETE FROM ingredient_catalog', [], false);
      await db.run('DELETE FROM media_assets', [], false);

      const mealTypesToRestore =
        Array.isArray(payload.data.mealTypes) && payload.data.mealTypes.length > 0
          ? payload.data.mealTypes
          : DEFAULT_SEEDED_MEAL_TYPES.map(mt => ({
              id: mt.id,
              name: mt.name,
              sort_order: mt.sort_order,
              is_active: mt.is_active,
              is_system: mt.is_system,
              archived_at: null,
              created_at: now,
              updated_at: now,
            }));

      for (const mt of mealTypesToRestore) {
        await db.run(
          `INSERT INTO meal_types
           (id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            mt.id,
            mt.name,
            mt.sort_order ?? 0,
            mt.is_active ? 1 : 0,
            mt.is_system ? 1 : 0,
            mt.archived_at ?? null,
            mt.created_at || now,
            mt.updated_at || now,
          ],
          false,
        );
      }

      const mealSlotsToRestore =
        Array.isArray(payload.data.mealSlots) && payload.data.mealSlots.length > 0
          ? payload.data.mealSlots
          : DEFAULT_SEEDED_MEAL_SLOTS.map(ms => ({
              id: ms.id,
              meal_type_id: ms.meal_type_id,
              name: ms.name,
              slot_key: ms.slot_key,
              preferred_category_key: ms.preferred_category_key,
              sort_order: ms.sort_order,
              is_active: ms.is_active,
              is_system: ms.is_system,
              archived_at: null,
              created_at: now,
              updated_at: now,
            }));

      for (const ms of mealSlotsToRestore) {
        await db.run(
          `INSERT INTO meal_slots
           (id, meal_type_id, name, slot_key, preferred_category_key, sort_order, is_active, is_system, archived_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ms.id,
            ms.meal_type_id,
            ms.name,
            ms.slot_key || 'custom',
            ms.preferred_category_key || 'any',
            ms.sort_order ?? 0,
            ms.is_active ? 1 : 0,
            ms.is_system ? 1 : 0,
            ms.archived_at ?? null,
            ms.created_at || now,
            ms.updated_at || now,
          ],
          false,
        );
      }

      for (const asset of mappedAssets.values()) {
        await db.run(
          `INSERT INTO media_assets
           (id, relative_path, mime_type, byte_size, sha256, encryption_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            asset.mediaId,
            asset.relativePath,
            asset.mimeType,
            asset.byteSize,
            asset.sha256,
            asset.encryptionVersion,
            now,
          ],
          false,
        );
      }

      for (const catalog of payload.data.ingredientCatalog) {
        await db.run(
          'INSERT OR IGNORE INTO ingredient_catalog (id, name) VALUES (?, ?)',
          [catalog.id, catalog.name],
          false,
        );
      }

      for (const recipe of payload.data.recipes) {
        const suitableIds = Array.isArray(recipe.suitable_meal_type_ids)
          ? recipe.suitable_meal_type_ids
          : [];
        await db.run(
          `INSERT INTO recipes
           (id, name, description, category, suitable_meal_type_ids_json, main_photo_id,
            default_servings, preparation_minutes, cooking_minutes,
            is_favorite, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            recipe.id,
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? '',
            JSON.stringify(suitableIds),
            mapMediaId(recipe.main_photo_id),
            recipe.default_servings,
            recipe.preparation_minutes,
            recipe.cooking_minutes,
            recipe.is_favorite ? 1 : 0,
            recipe.created_at || now,
            recipe.updated_at || now,
            recipe.archived_at ?? null,
          ],
          false,
        );
      }

      for (const ing of payload.data.recipeIngredients) {
        await db.run(
          `INSERT INTO recipe_ingredients
           (id, recipe_id, name, quantity, unit, position)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            ing.id,
            ing.recipe_id,
            ing.name,
            ing.quantity ?? null,
            ing.unit ?? '',
            ing.position ?? 0,
          ],
          false,
        );
      }

      for (const step of payload.data.recipeSteps) {
        await db.run(
          `INSERT INTO recipe_steps
           (id, recipe_id, instruction, position)
           VALUES (?, ?, ?, ?)`,
          [step.id, step.recipe_id, step.instruction, step.position ?? 0],
          false,
        );
      }

      for (const member of payload.data.familyMembers) {
        await db.run(
          `INSERT INTO family_members (id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?)`,
          [member.id, member.name, member.created_at || now, member.updated_at || now],
          false,
        );
      }

      for (const pref of payload.data.memberRecipePreferences) {
        await db.run(
          `INSERT INTO member_recipe_preferences (id, member_id, recipe_id, preference)
           VALUES (?, ?, ?, ?)`,
          [pref.id, pref.member_id, pref.recipe_id, pref.preference],
          false,
        );
      }

      for (const plan of payload.data.weeklyPlans) {
        await db.run(
          `INSERT INTO weekly_plans (id, week_start_date, created_at, updated_at)
           VALUES (?, ?, ?, ?)`,
          [plan.id, plan.week_start_date, plan.created_at || now, plan.updated_at || now],
          false,
        );
      }

      for (const day of payload.data.weeklyPlanDays) {
        await db.run(
          `INSERT INTO weekly_plan_days (id, plan_id, plan_date)
           VALUES (?, ?, ?)`,
          [day.id, day.plan_id, day.plan_date],
          false,
        );
      }

      for (const attendee of payload.data.weeklyPlanAttendees) {
        await db.run(
          `INSERT INTO weekly_plan_attendees (id, plan_day_id, member_id)
           VALUES (?, ?, ?)`,
          [attendee.id, attendee.plan_day_id, attendee.member_id],
          false,
        );
      }

      for (const skip of payload.data.mealDaySkips ?? []) {
        await db.run(
          `INSERT OR IGNORE INTO meal_day_skips
           (id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            skip.id,
            skip.plan_date,
            skip.meal_type_id,
            skip.is_skipped ? 1 : 0,
            skip.updated_by_device_id ?? '',
            skip.created_at || now,
            skip.updated_at || now,
          ],
          false,
        );
      }

      for (const item of payload.data.plannedItems) {
        await db.run(
          `INSERT INTO planned_items
           (id, plan_id, plan_date, meal_type_id, meal_slot_id, slot, recipe_id, servings, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.plan_id,
            item.plan_date,
            item.meal_type_id || MEAL_TYPE_IDS.dinner,
            item.meal_slot_id || resolveLegacyDinnerSlotId(item.slot),
            item.slot,
            item.recipe_id,
            item.servings,
            item.status,
            item.created_at || now,
            item.updated_at || now,
          ],
          false,
        );
      }

      for (const itemAtt of payload.data.plannedItemAttendees) {
        await db.run(
          `INSERT INTO planned_item_attendees (id, planned_item_id, member_id)
           VALUES (?, ?, ?)`,
          [itemAtt.id, itemAtt.planned_item_id, itemAtt.member_id],
          false,
        );
      }

      for (const conf of payload.data.weeklyShuffleConfirmations) {
        await db.run(
          `INSERT INTO weekly_shuffle_confirmations (plan_day_id, proposal_key, confirmed_at)
           VALUES (?, ?, ?)`,
          [conf.plan_day_id, conf.proposal_key, conf.confirmed_at],
          false,
        );
      }

      for (const tpl of payload.data.weekTemplates ?? []) {
        await db.run(
          `INSERT INTO week_templates (id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?)`,
          [tpl.id, tpl.name, tpl.created_at || now, tpl.updated_at || now],
          false,
        );
      }

      for (const tplItem of payload.data.weekTemplateItems ?? []) {
        await db.run(
          `INSERT INTO week_template_items
           (id, template_id, day_offset, meal_type_id, meal_slot_id, slot, recipe_id, servings)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tplItem.id,
            tplItem.template_id,
            tplItem.day_offset,
            tplItem.meal_type_id || MEAL_TYPE_IDS.dinner,
            tplItem.meal_slot_id || resolveLegacyDinnerSlotId(tplItem.slot),
            tplItem.slot,
            tplItem.recipe_id,
            tplItem.servings,
          ],
          false,
        );
      }

      for (const event of payload.data.cookingEvents) {
        await db.run(
          `INSERT INTO cooking_events
           (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
            meal_type_name, meal_slot_name, cooked_at, servings,
            cooked_by_member_id, photo_id, completion_type, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            event.id,
            event.recipe_id,
            event.planned_item_id ?? null,
            event.meal_type_id ?? null,
            event.meal_slot_id ?? null,
            event.meal_type_name ?? '',
            event.meal_slot_name ?? '',
            event.cooked_at,
            event.servings ?? null,
            event.cooked_by_member_id ?? null,
            mapMediaId(event.photo_id),
            event.completion_type || 'cooked',
            event.created_at || now,
            event.updated_at || now,
          ],
          false,
        );
      }

      const sortedLocations = sortStorageLocationsTopologically(
        payload.data.storageLocations,
      );
      for (const loc of sortedLocations) {
        await db.run(
          `INSERT INTO storage_locations
           (id, name, parent_id, sort_order, photo_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            loc.id,
            loc.name,
            loc.parent_id ?? null,
            loc.sort_order ?? 0,
            mapMediaId(loc.photo_id),
            loc.created_at || now,
            loc.updated_at || now,
          ],
          false,
        );
      }

      for (const pantry of payload.data.pantryItems) {
        const rawPantry = pantry as unknown as Record<string, unknown>;
        const appliedMovementIdsJson =
          typeof rawPantry.applied_movement_ids_json === 'string'
            ? rawPantry.applied_movement_ids_json
            : JSON.stringify(
                Array.isArray(pantry.applied_movement_ids)
                  ? pantry.applied_movement_ids
                  : [],
              );
        await db.run(
          `INSERT INTO pantry_items
           (id, name, normalized_name, quantity, unit, storage_location_id,
            product_photo_id, best_before_date, brand, barcode, purchase_price,
            last_purchased_at, applied_movement_ids_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            pantry.id,
            pantry.name,
            pantry.normalized_name || pantry.name.trim().toLowerCase(),
            pantry.quantity ?? null,
            pantry.unit ?? '',
            pantry.storage_location_id ?? null,
            mapMediaId(pantry.product_photo_id),
            pantry.best_before_date ?? null,
            pantry.brand ?? '',
            pantry.barcode ?? '',
            pantry.purchase_price ?? null,
            pantry.last_purchased_at ?? null,
            appliedMovementIdsJson,
            pantry.created_at || now,
            pantry.updated_at || now,
          ],
          false,
        );
      }

      for (const sItem of payload.data.shoppingItems ?? []) {
        await db.run(
          `INSERT INTO shopping_items
           (id, name, normalized_name, quantity, unit, category, note,
            preferred_store, recipe_id, recipe_name, status, checked_at,
            archived_at, bought_quantity, bought_at, bought_by_device_id,
            purchase_id, pantry_item_id, brand, barcode, purchase_price,
            best_before_date, storage_location_id, product_photo_id,
            created_by_device_id, updated_by_device_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sItem.id,
            sItem.name,
            sItem.normalized_name || sItem.name.trim().toLowerCase(),
            sItem.quantity ?? null,
            sItem.unit ?? '',
            sItem.category || 'Sonstiges',
            sItem.note ?? '',
            sItem.preferred_store ?? '',
            sItem.recipe_id ?? null,
            sItem.recipe_name ?? '',
            sItem.status || 'open',
            sItem.checked_at ?? null,
            sItem.archived_at ?? null,
            sItem.bought_quantity ?? null,
            sItem.bought_at ?? null,
            sItem.bought_by_device_id ?? '',
            sItem.purchase_id ?? null,
            sItem.pantry_item_id ?? null,
            sItem.brand ?? '',
            sItem.barcode ?? '',
            sItem.purchase_price ?? null,
            sItem.best_before_date ?? null,
            sItem.storage_location_id ?? null,
            mapMediaId(sItem.product_photo_id),
            sItem.created_by_device_id ?? '',
            sItem.updated_by_device_id ?? '',
            sItem.created_at || now,
            sItem.updated_at || now,
          ],
          false,
        );
      }

      if (
        Array.isArray(payload.data.shoppingCategoryOrder) &&
        payload.data.shoppingCategoryOrder.length > 0
      ) {
        await db.run(
          `INSERT INTO shopping_category_orders
           (id, order_json, updated_by_device_id, created_at, updated_at)
           VALUES ('default', ?, '', ?, ?)`,
          [JSON.stringify(payload.data.shoppingCategoryOrder), now, now],
          false,
        );
      }

      for (const purchase of payload.data.shoppingPurchases ?? []) {
        await db.run(
          `INSERT INTO shopping_purchases
           (id, shopping_item_id, pantry_item_id, item_name, bought_quantity,
            unit, purchased_at, device_id, stock_movement_id, status,
            reverted_at, reverted_by_device_id, correction_note,
            best_before_date, purchase_price, brand, barcode,
            storage_location_id, product_photo_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            purchase.id,
            purchase.shopping_item_id ?? null,
            purchase.pantry_item_id ?? null,
            purchase.item_name,
            purchase.bought_quantity,
            purchase.unit ?? '',
            purchase.purchased_at,
            purchase.device_id ?? '',
            purchase.stock_movement_id ?? '',
            purchase.status === 'reverted' ? 'reverted' : 'active',
            purchase.reverted_at ?? null,
            purchase.reverted_by_device_id ?? '',
            purchase.correction_note ?? '',
            purchase.best_before_date ?? null,
            purchase.purchase_price ?? null,
            purchase.brand ?? '',
            purchase.barcode ?? '',
            purchase.storage_location_id ?? null,
            mapMediaId(purchase.product_photo_id),
            purchase.created_at || now,
            purchase.updated_at || now,
          ],
          false,
        );
      }

      for (const movement of payload.data.pantryStockMovements ?? []) {
        await db.run(
          `INSERT INTO pantry_stock_movements
           (id, pantry_item_id, purchase_id, movement_type, delta_quantity,
            applied_delta, unit, occurred_at, device_id, note,
            created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            movement.id,
            movement.pantry_item_id,
            movement.purchase_id ?? null,
            movement.movement_type,
            movement.delta_quantity,
            movement.applied_delta,
            movement.unit ?? '',
            movement.occurred_at,
            movement.device_id ?? '',
            movement.note ?? '',
            movement.created_at || now,
            movement.updated_at || now,
          ],
          false,
        );
      }

      // Nachprüfung gegen Manifest vor Commit
      const countCheck = await db.query('SELECT COUNT(*) AS cnt FROM recipes');
      const restoredRecipeCount = Number(
        ((countCheck.values ?? [])[0] as { cnt?: number } | undefined)?.cnt ?? 0,
      );
      if (restoredRecipeCount !== payload.manifest.counts.recipes) {
        throw new Error(
          `Wiederherstellungsprüfung fehlgeschlagen: erwartet ${payload.manifest.counts.recipes} Rezepte, vorhanden ${restoredRecipeCount}.`,
        );
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      await this.cleanupStagedMedia(newlyCreatedMediaIds);
      throw error;
    }

    // Nach erfolgreichem Commit alte Mediendateien bereinigen.
    for (const oldId of oldMediaIds) {
      if (!newlyCreatedMediaIds.includes(oldId)) {
        await this.mediaBridge.deleteMedia(oldId).catch(() => {});
      }
    }

    return {
      mode: 'full-restore',
      importedRecipes: payload.data.recipes.length,
      updatedRecipes: 0,
      skippedRecipes: 0,
      importedFamilyMembers: payload.data.familyMembers.length,
      importedPreferences: payload.data.memberRecipePreferences.length,
      importedWeeklyPlans: payload.data.weeklyPlans.length,
      importedCookingEvents: payload.data.cookingEvents.length,
      importedStorageLocations: payload.data.storageLocations.length,
      importedPantryItems: payload.data.pantryItems.length,
      importedShoppingItems: (payload.data.shoppingItems ?? []).length,
      importedShoppingPurchases: (payload.data.shoppingPurchases ?? []).length,
      importedPantryStockMovements: (payload.data.pantryStockMovements ?? []).length,
      restoredMedia: mappedAssets.size,
      preRestoreSnapshotBytes,
    };
  }

  private async applySelectiveMerge(
    analyzed: AnalyzedBackup,
    options: ApplyImportOptions,
  ): Promise<ImportResultReport> {
    const { payload, recipeAnalyses } = analyzed;
    const includeSections = {
      recipes: options.includeSections?.recipes ?? true,
      family: options.includeSections?.family ?? payload.manifest.includedSections.family,
      weeklyPlans:
        options.includeSections?.weeklyPlans ??
        payload.manifest.includedSections.weeklyPlans,
      cookingHistory:
        options.includeSections?.cookingHistory ??
        payload.manifest.includedSections.cookingHistory,
      pantry:
        options.includeSections?.pantry ??
        payload.manifest.includedSections.pantry,
      shoppingList:
        options.includeSections?.shoppingList ??
        Boolean(payload.manifest.includedSections.shoppingList),
    };
    const conflictResolutions = options.conflictResolutions ?? {};
    const selectedSet = options.selectedRecipeIds
      ? new Set(options.selectedRecipeIds)
      : null;

    const recipesToInsert: Recipe[] = [];
    const recipesToUpdate: Recipe[] = [];
    let skippedRecipes = 0;

    if (includeSections.recipes) {
      for (const analysis of recipeAnalyses) {
        if (selectedSet && !selectedSet.has(analysis.importedRecipe.id)) {
          skippedRecipes += 1;
          continue;
        }
        if (analysis.status === 'unchanged') {
          skippedRecipes += 1;
        } else if (analysis.status === 'conflict') {
          const choice = conflictResolutions[analysis.importedRecipe.id] ?? 'keep';
          if (choice === 'overwrite') {
            recipesToUpdate.push(analysis.importedRecipe);
          } else {
            skippedRecipes += 1;
          }
        } else {
          recipesToInsert.push(analysis.importedRecipe);
        }
      }
    }

    const neededMediaIds = new Set<string>();
    for (const r of [...recipesToInsert, ...recipesToUpdate]) {
      if (r.main_photo_id) neededMediaIds.add(r.main_photo_id);
    }
    if (includeSections.cookingHistory) {
      for (const ev of payload.data.cookingEvents) {
        if (ev.photo_id) neededMediaIds.add(ev.photo_id);
      }
    }
    if (includeSections.pantry) {
      for (const loc of payload.data.storageLocations) {
        if (loc.photo_id) neededMediaIds.add(loc.photo_id);
      }
      for (const item of payload.data.pantryItems) {
        if (item.product_photo_id) neededMediaIds.add(item.product_photo_id);
      }
      for (const purchase of payload.data.shoppingPurchases ?? []) {
        if (purchase.product_photo_id) neededMediaIds.add(purchase.product_photo_id);
      }
    }
    if (includeSections.shoppingList) {
      for (const sItem of payload.data.shoppingItems ?? []) {
        if (sItem.product_photo_id) neededMediaIds.add(sItem.product_photo_id);
      }
      for (const purchase of payload.data.shoppingPurchases ?? []) {
        if (purchase.product_photo_id) neededMediaIds.add(purchase.product_photo_id);
      }
    }

    const { mappedAssets, newlyCreatedMediaIds } = await this.stageMediaForImport(
      payload.mediaFiles,
      neededMediaIds,
    );

    const mapMediaId = (oldId: string | null | undefined): string | null => {
      if (!oldId) return null;
      return mappedAssets.get(oldId)?.mediaId ?? null;
    };

    const db = await this.connection();
    const now = new Date().toISOString();
    let importedFamilyMembers = 0;
    let importedPreferences = 0;
    let importedWeeklyPlans = 0;
    let importedCookingEvents = 0;
    let importedStorageLocations = 0;
    let importedPantryItems = 0;
    let importedShoppingItems = 0;
    let importedShoppingPurchases = 0;
    let importedPantryStockMovements = 0;

    await db.execute('PRAGMA foreign_keys = ON;');
    await db.beginTransaction();
    try {

      for (const asset of mappedAssets.values()) {
        await db.run(
          `INSERT INTO media_assets
           (id, relative_path, mime_type, byte_size, sha256, encryption_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            asset.mediaId,
            asset.relativePath,
            asset.mimeType,
            asset.byteSize,
            asset.sha256,
            asset.encryptionVersion,
            now,
          ],
          false,
        );
      }

      const ingByRecipe = new Map<string, BackupRecipeIngredientRow[]>();
      const stepsByRecipe = new Map<string, BackupRecipeStepRow[]>();
      for (const ing of payload.data.recipeIngredients) {
        const list = ingByRecipe.get(ing.recipe_id) ?? [];
        list.push(ing);
        ingByRecipe.set(ing.recipe_id, list);
      }
      for (const step of payload.data.recipeSteps) {
        const list = stepsByRecipe.get(step.recipe_id) ?? [];
        list.push(step);
        stepsByRecipe.set(step.recipe_id, list);
      }

      for (const recipe of recipesToInsert) {
        const suitableIds = Array.isArray(recipe.suitable_meal_type_ids)
          ? recipe.suitable_meal_type_ids
          : [];
        await db.run(
          `INSERT INTO recipes
           (id, name, description, category, suitable_meal_type_ids_json, main_photo_id,
            default_servings, preparation_minutes, cooking_minutes,
            is_favorite, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            recipe.id,
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? '',
            JSON.stringify(suitableIds),
            mapMediaId(recipe.main_photo_id),
            recipe.default_servings,
            recipe.preparation_minutes,
            recipe.cooking_minutes,
            recipe.is_favorite ? 1 : 0,
            recipe.created_at || now,
            recipe.updated_at || now,
            recipe.archived_at ?? null,
          ],
          false,
        );

        for (const ing of ingByRecipe.get(recipe.id) ?? []) {
          await db.run(
            `INSERT INTO recipe_ingredients
             (id, recipe_id, name, quantity, unit, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              makeUuid(),
              recipe.id,
              ing.name,
              ing.quantity ?? null,
              ing.unit ?? '',
              ing.position ?? 0,
            ],
            false,
          );
        }

        for (const step of stepsByRecipe.get(recipe.id) ?? []) {
          await db.run(
            `INSERT INTO recipe_steps
             (id, recipe_id, instruction, position)
             VALUES (?, ?, ?, ?)`,
            [makeUuid(), recipe.id, step.instruction, step.position ?? 0],
            false,
          );
        }
      }

      for (const recipe of recipesToUpdate) {
        const mappedPhoto = mapMediaId(recipe.main_photo_id);
        const suitableIds = Array.isArray(recipe.suitable_meal_type_ids)
          ? recipe.suitable_meal_type_ids
          : [];
        await db.run(
          `UPDATE recipes
           SET name = ?, description = ?, category = ?,
               suitable_meal_type_ids_json = ?,
               main_photo_id = COALESCE(?, main_photo_id),
               default_servings = ?, preparation_minutes = ?,
               cooking_minutes = ?, is_favorite = ?,
               updated_at = ?, archived_at = ?
           WHERE id = ?`,
          [
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? '',
            JSON.stringify(suitableIds),
            mappedPhoto,
            recipe.default_servings,
            recipe.preparation_minutes,
            recipe.cooking_minutes,
            recipe.is_favorite ? 1 : 0,
            now,
            recipe.archived_at ?? null,
            recipe.id,
          ],
          false,
        );

        await db.run(
          'DELETE FROM recipe_ingredients WHERE recipe_id = ?',
          [recipe.id],
          false,
        );
        await db.run(
          'DELETE FROM recipe_steps WHERE recipe_id = ?',
          [recipe.id],
          false,
        );

        for (const ing of ingByRecipe.get(recipe.id) ?? []) {
          await db.run(
            `INSERT INTO recipe_ingredients
             (id, recipe_id, name, quantity, unit, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              makeUuid(),
              recipe.id,
              ing.name,
              ing.quantity ?? null,
              ing.unit ?? '',
              ing.position ?? 0,
            ],
            false,
          );
        }

        for (const step of stepsByRecipe.get(recipe.id) ?? []) {
          await db.run(
            `INSERT INTO recipe_steps
             (id, recipe_id, instruction, position)
             VALUES (?, ?, ?, ?)`,
            [makeUuid(), recipe.id, step.instruction, step.position ?? 0],
            false,
          );
        }
      }

      if (includeSections.family) {
        for (const member of payload.data.familyMembers) {
          const res = await db.run(
            `INSERT OR IGNORE INTO family_members (id, name, created_at, updated_at)
             VALUES (?, ?, ?, ?)`,
            [member.id, member.name, member.created_at || now, member.updated_at || now],
            false,
          );
          importedFamilyMembers += res.changes?.changes ?? 0;
        }

        const knownRecipeIdsRes = await db.query('SELECT id FROM recipes');
        const knownRecipeIds = new Set(
          ((knownRecipeIdsRes.values ?? []) as Array<{ id: string }>).map(r => r.id),
        );
        const knownMemberIdsRes = await db.query('SELECT id FROM family_members');
        const knownMemberIds = new Set(
          ((knownMemberIdsRes.values ?? []) as Array<{ id: string }>).map(m => m.id),
        );

        for (const pref of payload.data.memberRecipePreferences) {
          if (!knownRecipeIds.has(pref.recipe_id) || !knownMemberIds.has(pref.member_id)) {
            continue;
          }
          const res = await db.run(
            `INSERT OR IGNORE INTO member_recipe_preferences (id, member_id, recipe_id, preference)
             VALUES (?, ?, ?, ?)`,
            [pref.id, pref.member_id, pref.recipe_id, pref.preference],
            false,
          );
          importedPreferences += res.changes?.changes ?? 0;
        }
      }

      if (includeSections.weeklyPlans) {
        for (const mt of payload.data.mealTypes ?? []) {
          await db.run(
            `INSERT OR IGNORE INTO meal_types
             (id, name, sort_order, is_active, is_system, archived_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              mt.id,
              mt.name,
              mt.sort_order ?? 0,
              mt.is_active ? 1 : 0,
              mt.is_system ? 1 : 0,
              mt.archived_at ?? null,
              mt.created_at || now,
              mt.updated_at || now,
            ],
            false,
          );
        }

        for (const ms of payload.data.mealSlots ?? []) {
          await db.run(
            `INSERT OR IGNORE INTO meal_slots
             (id, meal_type_id, name, slot_key, preferred_category_key, sort_order, is_active, is_system, archived_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              ms.id,
              ms.meal_type_id,
              ms.name,
              ms.slot_key || 'custom',
              ms.preferred_category_key || 'any',
              ms.sort_order ?? 0,
              ms.is_active ? 1 : 0,
              ms.is_system ? 1 : 0,
              ms.archived_at ?? null,
              ms.created_at || now,
              ms.updated_at || now,
            ],
            false,
          );
        }

        for (const skip of payload.data.mealDaySkips ?? []) {
          await db.run(
            `INSERT OR IGNORE INTO meal_day_skips
             (id, plan_date, meal_type_id, is_skipped, updated_by_device_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              skip.id,
              skip.plan_date,
              skip.meal_type_id,
              skip.is_skipped ? 1 : 0,
              skip.updated_by_device_id ?? '',
              skip.created_at || now,
              skip.updated_at || now,
            ],
            false,
          );
        }

        const knownRecipeIdsRes = await db.query('SELECT id FROM recipes');
        const knownRecipeIds = new Set(
          ((knownRecipeIdsRes.values ?? []) as Array<{ id: string }>).map(r => r.id),
        );

        for (const plan of payload.data.weeklyPlans) {
          const res = await db.run(
            `INSERT OR IGNORE INTO weekly_plans (id, week_start_date, created_at, updated_at)
             VALUES (?, ?, ?, ?)`,
            [plan.id, plan.week_start_date, plan.created_at || now, plan.updated_at || now],
            false,
          );
          importedWeeklyPlans += res.changes?.changes ?? 0;
        }

        const existingPlansRes = await db.query('SELECT id, week_start_date FROM weekly_plans');
        const planIdByWeekStart = new Map(
          ((existingPlansRes.values ?? []) as Array<{ id: string; week_start_date: string }>).map(
            p => [p.week_start_date, p.id],
          ),
        );
        const importedPlanById = new Map(
          payload.data.weeklyPlans.map(p => [p.id, p]),
        );

        for (const day of payload.data.weeklyPlanDays) {
          const importedPlan = importedPlanById.get(day.plan_id);
          const targetPlanId = importedPlan
            ? planIdByWeekStart.get(importedPlan.week_start_date) ?? day.plan_id
            : day.plan_id;
          await db.run(
            `INSERT OR IGNORE INTO weekly_plan_days (id, plan_id, plan_date)
             VALUES (?, ?, ?)`,
            [day.id, targetPlanId, day.plan_date],
            false,
          );
        }

        for (const item of payload.data.plannedItems) {
          if (!knownRecipeIds.has(item.recipe_id)) continue;
          const importedPlan = importedPlanById.get(item.plan_id);
          const targetPlanId = importedPlan
            ? planIdByWeekStart.get(importedPlan.week_start_date) ?? item.plan_id
            : item.plan_id;
          await db.run(
            `INSERT OR IGNORE INTO planned_items
             (id, plan_id, plan_date, meal_type_id, meal_slot_id, slot, recipe_id, servings, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              item.id,
              targetPlanId,
              item.plan_date,
              item.meal_type_id || MEAL_TYPE_IDS.dinner,
              item.meal_slot_id || resolveLegacyDinnerSlotId(item.slot),
              item.slot,
              item.recipe_id,
              item.servings,
              item.status,
              item.created_at || now,
              item.updated_at || now,
            ],
            false,
          );
        }
      }

      if (includeSections.cookingHistory) {
        const knownRecipeIdsRes = await db.query('SELECT id FROM recipes');
        const knownRecipeIds = new Set(
          ((knownRecipeIdsRes.values ?? []) as Array<{ id: string }>).map(r => r.id),
        );
        const knownMemberIdsRes = await db.query('SELECT id FROM family_members');
        const knownMemberIds = new Set(
          ((knownMemberIdsRes.values ?? []) as Array<{ id: string }>).map(m => m.id),
        );
        const knownPlannedIdsRes = await db.query('SELECT id FROM planned_items');
        const knownPlannedIds = new Set(
          ((knownPlannedIdsRes.values ?? []) as Array<{ id: string }>).map(p => p.id),
        );

        for (const event of payload.data.cookingEvents) {
          if (!knownRecipeIds.has(event.recipe_id)) continue;
          const res = await db.run(
            `INSERT OR IGNORE INTO cooking_events
             (id, recipe_id, planned_item_id, meal_type_id, meal_slot_id,
              meal_type_name, meal_slot_name, cooked_at, servings,
              cooked_by_member_id, photo_id, completion_type, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              event.id,
              event.recipe_id,
              event.planned_item_id && knownPlannedIds.has(event.planned_item_id)
                ? event.planned_item_id
                : null,
              event.meal_type_id ?? null,
              event.meal_slot_id ?? null,
              event.meal_type_name ?? '',
              event.meal_slot_name ?? '',
              event.cooked_at,
              event.servings ?? null,
              event.cooked_by_member_id && knownMemberIds.has(event.cooked_by_member_id)
                ? event.cooked_by_member_id
                : null,
              mapMediaId(event.photo_id),
              event.completion_type || 'cooked',
              event.created_at || now,
              event.updated_at || now,
            ],
            false,
          );
          importedCookingEvents += res.changes?.changes ?? 0;
        }
      }

      if (includeSections.pantry) {
        const sortedLocations = sortStorageLocationsTopologically(
          payload.data.storageLocations,
        );
        for (const loc of sortedLocations) {
          const res = await db.run(
            `INSERT OR IGNORE INTO storage_locations
             (id, name, parent_id, sort_order, photo_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              loc.id,
              loc.name,
              loc.parent_id ?? null,
              loc.sort_order ?? 0,
              mapMediaId(loc.photo_id),
              loc.created_at || now,
              loc.updated_at || now,
            ],
            false,
          );
          importedStorageLocations += res.changes?.changes ?? 0;
        }

        const knownLocIdsRes = await db.query('SELECT id FROM storage_locations');
        const knownLocIds = new Set(
          ((knownLocIdsRes.values ?? []) as Array<{ id: string }>).map(l => l.id),
        );

        for (const pantry of payload.data.pantryItems) {
          const rawPantry = pantry as unknown as Record<string, unknown>;
          const appliedMovementIdsJson =
            typeof rawPantry.applied_movement_ids_json === 'string'
              ? rawPantry.applied_movement_ids_json
              : JSON.stringify(
                  Array.isArray(pantry.applied_movement_ids)
                    ? pantry.applied_movement_ids
                    : [],
                );
          const res = await db.run(
            `INSERT OR IGNORE INTO pantry_items
             (id, name, normalized_name, quantity, unit, storage_location_id,
              product_photo_id, best_before_date, brand, barcode, purchase_price,
              last_purchased_at, applied_movement_ids_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              pantry.id,
              pantry.name,
              pantry.normalized_name || pantry.name.trim().toLowerCase(),
              pantry.quantity ?? null,
              pantry.unit ?? '',
              pantry.storage_location_id && knownLocIds.has(pantry.storage_location_id)
                ? pantry.storage_location_id
                : null,
              mapMediaId(pantry.product_photo_id),
              pantry.best_before_date ?? null,
              pantry.brand ?? '',
              pantry.barcode ?? '',
              pantry.purchase_price ?? null,
              pantry.last_purchased_at ?? null,
              appliedMovementIdsJson,
              pantry.created_at || now,
              pantry.updated_at || now,
            ],
            false,
          );
          importedPantryItems += res.changes?.changes ?? 0;
        }

        const knownPantryIdsRes = await db.query('SELECT id FROM pantry_items');
        const knownPantryIds = new Set(
          ((knownPantryIdsRes.values ?? []) as Array<{ id: string }>).map(p => p.id),
        );

        for (const movement of payload.data.pantryStockMovements ?? []) {
          if (!knownPantryIds.has(movement.pantry_item_id)) continue;
          const res = await db.run(
            `INSERT OR IGNORE INTO pantry_stock_movements
             (id, pantry_item_id, purchase_id, movement_type, delta_quantity,
              applied_delta, unit, occurred_at, device_id, note,
              created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              movement.id,
              movement.pantry_item_id,
              movement.purchase_id ?? null,
              movement.movement_type,
              movement.delta_quantity,
              movement.applied_delta,
              movement.unit ?? '',
              movement.occurred_at,
              movement.device_id ?? '',
              movement.note ?? '',
              movement.created_at || now,
              movement.updated_at || now,
            ],
            false,
          );
          importedPantryStockMovements += res.changes?.changes ?? 0;
        }
      }

      if (includeSections.shoppingList) {
        const knownLocIdsRes = await db.query('SELECT id FROM storage_locations');
        const knownLocIds = new Set(
          ((knownLocIdsRes.values ?? []) as Array<{ id: string }>).map(l => l.id),
        );

        for (const sItem of payload.data.shoppingItems ?? []) {
          const res = await db.run(
            `INSERT OR IGNORE INTO shopping_items
             (id, name, normalized_name, quantity, unit, category, note,
              preferred_store, recipe_id, recipe_name, status, checked_at,
              archived_at, bought_quantity, bought_at, bought_by_device_id,
              purchase_id, pantry_item_id, brand, barcode, purchase_price,
              best_before_date, storage_location_id, product_photo_id,
              created_by_device_id, updated_by_device_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              sItem.id,
              sItem.name,
              sItem.normalized_name || sItem.name.trim().toLowerCase(),
              sItem.quantity ?? null,
              sItem.unit ?? '',
              sItem.category || 'Sonstiges',
              sItem.note ?? '',
              sItem.preferred_store ?? '',
              sItem.recipe_id ?? null,
              sItem.recipe_name ?? '',
              sItem.status || 'open',
              sItem.checked_at ?? null,
              sItem.archived_at ?? null,
              sItem.bought_quantity ?? null,
              sItem.bought_at ?? null,
              sItem.bought_by_device_id ?? '',
              sItem.purchase_id ?? null,
              sItem.pantry_item_id ?? null,
              sItem.brand ?? '',
              sItem.barcode ?? '',
              sItem.purchase_price ?? null,
              sItem.best_before_date ?? null,
              sItem.storage_location_id && knownLocIds.has(sItem.storage_location_id)
                ? sItem.storage_location_id
                : null,
              mapMediaId(sItem.product_photo_id),
              sItem.created_by_device_id ?? '',
              sItem.updated_by_device_id ?? '',
              sItem.created_at || now,
              sItem.updated_at || now,
            ],
            false,
          );
          importedShoppingItems += res.changes?.changes ?? 0;
        }

        for (const purchase of payload.data.shoppingPurchases ?? []) {
          const res = await db.run(
            `INSERT OR IGNORE INTO shopping_purchases
             (id, shopping_item_id, pantry_item_id, item_name, bought_quantity,
              unit, purchased_at, device_id, stock_movement_id, status,
              reverted_at, reverted_by_device_id, correction_note,
              best_before_date, purchase_price, brand, barcode,
              storage_location_id, product_photo_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              purchase.id,
              purchase.shopping_item_id ?? null,
              purchase.pantry_item_id ?? null,
              purchase.item_name,
              purchase.bought_quantity,
              purchase.unit ?? '',
              purchase.purchased_at,
              purchase.device_id ?? '',
              purchase.stock_movement_id ?? '',
              purchase.status === 'reverted' ? 'reverted' : 'active',
              purchase.reverted_at ?? null,
              purchase.reverted_by_device_id ?? '',
              purchase.correction_note ?? '',
              purchase.best_before_date ?? null,
              purchase.purchase_price ?? null,
              purchase.brand ?? '',
              purchase.barcode ?? '',
              purchase.storage_location_id && knownLocIds.has(purchase.storage_location_id)
                ? purchase.storage_location_id
                : null,
              mapMediaId(purchase.product_photo_id),
              purchase.created_at || now,
              purchase.updated_at || now,
            ],
            false,
          );
          importedShoppingPurchases += res.changes?.changes ?? 0;
        }

        if (
          Array.isArray(payload.data.shoppingCategoryOrder) &&
          payload.data.shoppingCategoryOrder.length > 0
        ) {
          await db.run(
            `INSERT OR IGNORE INTO shopping_category_orders
             (id, order_json, updated_by_device_id, created_at, updated_at)
             VALUES ('default', ?, '', ?, ?)`,
            [JSON.stringify(payload.data.shoppingCategoryOrder), now, now],
            false,
          );
        }
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      await this.cleanupStagedMedia(newlyCreatedMediaIds);
      throw error;
    }

    return {
      mode: 'merge',
      importedRecipes: recipesToInsert.length,
      updatedRecipes: recipesToUpdate.length,
      skippedRecipes,
      importedFamilyMembers,
      importedPreferences,
      importedWeeklyPlans,
      importedCookingEvents,
      importedStorageLocations,
      importedPantryItems,
      importedShoppingItems,
      importedShoppingPurchases,
      importedPantryStockMovements,
      restoredMedia: mappedAssets.size,
    };
  }
}
