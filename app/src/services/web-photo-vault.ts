import type { StoredMediaAsset } from './media-vault';
import { openWebStorageIdb } from './web-sqlite-connection';

const IDB_MEDIA_STORE = 'media_assets';
const LOCAL_STORAGE_MEDIA_PREFIX = 'familienkochbuch.web-media.';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface StoredWebMediaRecord {
  mediaId: string;
  mimeType: string;
  data: string;
  byteSize: number;
  sha256: string;
}

function createMediaId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, value =>
    value.toString(16).padStart(2, '0'),
  );

  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest), byte =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  }

  return '0'.repeat(64);
}

async function saveMediaRecord(record: StoredWebMediaRecord): Promise<void> {
  try {
    const idb = await openWebStorageIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(IDB_MEDIA_STORE, 'readwrite');
        const store = tx.objectStore(IDB_MEDIA_STORE);
        store.put(record, record.mediaId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } finally {
      idb.close();
    }
  } catch {
    // Rückfall auf localStorage.
  }

  window.localStorage.setItem(
    `${LOCAL_STORAGE_MEDIA_PREFIX}${record.mediaId}`,
    JSON.stringify(record),
  );
}

async function loadMediaRecord(
  mediaId: string,
): Promise<StoredWebMediaRecord | null> {
  try {
    const idb = await openWebStorageIdb();
    try {
      const record = await new Promise<StoredWebMediaRecord | null>(
        (resolve, reject) => {
          const tx = idb.transaction(IDB_MEDIA_STORE, 'readonly');
          const store = tx.objectStore(IDB_MEDIA_STORE);
          const req = store.get(mediaId);
          req.onsuccess = () =>
            resolve((req.result as StoredWebMediaRecord | undefined) ?? null);
          req.onerror = () => reject(req.error);
        },
      );
      if (record) {
        return record;
      }
    } finally {
      idb.close();
    }
  } catch {
    // Rückfall auf localStorage.
  }

  try {
    const raw = window.localStorage.getItem(
      `${LOCAL_STORAGE_MEDIA_PREFIX}${mediaId}`,
    );
    return raw ? (JSON.parse(raw) as StoredWebMediaRecord) : null;
  } catch {
    return null;
  }
}

async function deleteMediaRecord(mediaId: string): Promise<void> {
  try {
    const idb = await openWebStorageIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(IDB_MEDIA_STORE, 'readwrite');
        const store = tx.objectStore(IDB_MEDIA_STORE);
        store.delete(mediaId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      idb.close();
    }
  } catch {
    // Ignorieren und localStorage ebenfalls bereinigen.
  }

  try {
    window.localStorage.removeItem(`${LOCAL_STORAGE_MEDIA_PREFIX}${mediaId}`);
  } catch {
    // Ignorieren.
  }
}

function promptFileSelection(capture: boolean): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/*';
    if (capture) {
      input.setAttribute('capture', 'environment');
    }
    input.style.display = 'none';

    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onWindowFocus);
      input.remove();
      resolve(file);
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled) {
          finish(input.files?.[0] ?? null);
        }
      }, 300);
    };

    input.addEventListener('change', () => {
      finish(input.files?.[0] ?? null);
    });

    input.addEventListener('cancel', () => {
      finish(null);
    });

    window.addEventListener('focus', onWindowFocus, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

async function convertUnsupportedImageToJpeg(file: File): Promise<{
  buffer: ArrayBuffer;
  mimeType: string;
}> {
  if (ALLOWED_IMAGE_TYPES.has(file.type)) {
    return {
      buffer: await file.arrayBuffer(),
      mimeType: file.type,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error('Das ausgewählte Bildformat wird nicht unterstützt.'));
      img.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Das Bild konnte nicht verarbeitet werden.');
    }
    context.drawImage(image, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        result =>
          result
            ? resolve(result)
            : reject(new Error('Das Bild konnte nicht konvertiert werden.')),
        'image/jpeg',
        0.9,
      );
    });

    return {
      buffer: await blob.arrayBuffer(),
      mimeType: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export class WebPhotoVaultService {
  public async capturePhoto(): Promise<StoredMediaAsset | null> {
    return this.pickAndStore(true);
  }

  public async selectPhoto(): Promise<StoredMediaAsset | null> {
    return this.pickAndStore(false);
  }

  private async pickAndStore(
    capture: boolean,
  ): Promise<StoredMediaAsset | null> {
    const file = await promptFileSelection(capture);
    if (!file) {
      return null;
    }

    const { buffer, mimeType } = await convertUnsupportedImageToJpeg(file);
    const mediaId = createMediaId();
    const sha256 = await computeSha256Hex(buffer);
    const data = arrayBufferToBase64(buffer);

    await saveMediaRecord({
      mediaId,
      mimeType,
      data,
      byteSize: buffer.byteLength,
      sha256,
    });

    return {
      mediaId,
      relativePath: `recipe_media/${mediaId}.web`,
      mimeType,
      byteSize: buffer.byteLength,
      sha256,
      plainSha256: sha256,
      encryptionVersion: 0,
    };
  }

  public async storeRestoredPhoto(
    _sourceUri: string,
  ): Promise<StoredMediaAsset> {
    throw new Error(
      'Die Android-Fotowiederherstellung ist im Web nicht verfügbar.',
    );
  }

  public async loadPhotoAsDataUrl(mediaId: string): Promise<string> {
    const record = await loadMediaRecord(mediaId);
    if (!record) {
      throw new Error('Das gespeicherte Foto wurde nicht gefunden.');
    }

    if (!ALLOWED_IMAGE_TYPES.has(record.mimeType)) {
      throw new Error('Das gespeicherte Bildformat wird nicht unterstützt.');
    }

    return `data:${record.mimeType};base64,${record.data}`;
  }

  public async readRawPhoto(mediaId: string): Promise<{
    mimeType: string;
    data: string;
    byteSize: number;
    plainSha256?: string;
  } | null> {
    const record = await loadMediaRecord(mediaId);
    if (!record || !ALLOWED_IMAGE_TYPES.has(record.mimeType)) {
      return null;
    }
    return {
      mimeType: record.mimeType,
      data: record.data,
      byteSize: record.byteSize,
      plainSha256: record.sha256,
    };
  }

  public async storeRawPhoto(
    mimeType: string,
    base64Data: string,
  ): Promise<StoredMediaAsset> {
    const mediaId = createMediaId();
    return this.storeSyncedPhoto(mediaId, mimeType, base64Data);
  }

  public async storeSyncedPhoto(
    mediaId: string,
    mimeType: string,
    base64Data: string,
    expectedPlainSha256?: string,
  ): Promise<StoredMediaAsset> {
    if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
      throw new Error('Das Bildformat wird nicht unterstützt.');
    }

    const binary = atob(base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    if (!isValidImageHeader(bytes, mimeType)) {
      throw new Error('Die empfangene Bilddatei ist beschädigt oder hat ein ungültiges Format.');
    }

    const sha256 = await computeSha256Hex(bytes.buffer);
    if (
      expectedPlainSha256 &&
      expectedPlainSha256.toLowerCase() !== sha256.toLowerCase()
    ) {
      throw new Error('Die SHA-256-Prüfsumme der Mediendatei stimmt nicht überein.');
    }

    await saveMediaRecord({
      mediaId,
      mimeType,
      data: base64Data,
      byteSize: bytes.byteLength,
      sha256,
    });

    return {
      mediaId,
      relativePath: `recipe_media/${mediaId}.web`,
      mimeType,
      byteSize: bytes.byteLength,
      sha256,
      plainSha256: sha256,
      encryptionVersion: 0,
    };
  }

  private readonly stagingBuffers = new Map<
    string,
    { mimeType: string; totalBytes: number; expectedPlainSha256: string; buffer: Uint8Array; written: number }
  >();

  public async getEncryptedMediaInfo(mediaId: string): Promise<{
    exists: boolean;
    mediaId: string;
    mimeType?: string;
    byteSize?: number;
    plainSize?: number;
    sha256?: string;
    plainSha256?: string;
  }> {
    const record = await loadMediaRecord(mediaId);
    if (!record) {
      return { exists: false, mediaId };
    }
    return {
      exists: true,
      mediaId,
      mimeType: record.mimeType,
      byteSize: record.byteSize,
      plainSize: record.byteSize,
      sha256: record.sha256,
      plainSha256: record.sha256,
    };
  }

  public async readDecryptedChunk(
    mediaId: string,
    offset: number,
    length: number,
  ): Promise<{
    mediaId: string;
    offset: number;
    totalBytes: number;
    mimeType: string;
    plainSha256: string;
    chunkB64: string;
    eof: boolean;
  }> {
    const raw = await this.readRawPhoto(mediaId);
    if (!raw) {
      throw new Error('Foto nicht vorhanden.');
    }
    const bin = atob(raw.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    if (offset < 0 || offset > bytes.length || length <= 0) {
      throw new Error('Ungültige Chunk-Parameter.');
    }
    const end = Math.min(bytes.length, offset + length);
    const slice = bytes.subarray(offset, end);
    const sliceCopy = new Uint8Array(new ArrayBuffer(slice.byteLength));
    sliceCopy.set(slice);
    return {
      mediaId,
      offset,
      totalBytes: bytes.length,
      mimeType: raw.mimeType,
      plainSha256: raw.plainSha256 ?? '',
      chunkB64: arrayBufferToBase64(sliceCopy.buffer),
      eof: end >= bytes.length,
    };
  }

  public async beginMediaReceive(options: {
    mediaId: string;
    mimeType: string;
    totalBytes: number;
    expectedPlainSha256: string;
    reset?: boolean;
  }): Promise<{
    alreadyPresent: boolean;
    existingBytes: number;
    asset?: StoredMediaAsset;
  }> {
    const existing = await loadMediaRecord(options.mediaId);
    if (
      existing &&
      existing.sha256.toLowerCase() === options.expectedPlainSha256.toLowerCase()
    ) {
      return {
        alreadyPresent: true,
        existingBytes: existing.byteSize,
        asset: {
          mediaId: options.mediaId,
          relativePath: `recipe_media/${options.mediaId}.web`,
          mimeType: existing.mimeType,
          byteSize: existing.byteSize,
          sha256: existing.sha256,
          plainSha256: existing.sha256,
          encryptionVersion: 0,
        },
      };
    }

    const prev = this.stagingBuffers.get(options.mediaId);
    if (
      !options.reset &&
      prev &&
      prev.totalBytes === options.totalBytes &&
      prev.expectedPlainSha256.toLowerCase() === options.expectedPlainSha256.toLowerCase()
    ) {
      return { alreadyPresent: false, existingBytes: prev.written };
    }

    this.stagingBuffers.set(options.mediaId, {
      mimeType: options.mimeType,
      totalBytes: options.totalBytes,
      expectedPlainSha256: options.expectedPlainSha256.toLowerCase(),
      buffer: new Uint8Array(options.totalBytes),
      written: 0,
    });
    return { alreadyPresent: false, existingBytes: 0 };
  }

  public async appendMediaChunk(options: {
    mediaId: string;
    offset: number;
    dataB64: string;
  }): Promise<void> {
    const session = this.stagingBuffers.get(options.mediaId);
    if (!session) {
      throw new Error('Keine aktive Medien-Empfangssitzung.');
    }
    const bin = atob(options.dataB64);
    if (options.offset < 0 || options.offset + bin.length > session.totalBytes) {
      throw new Error('Chunk-Offset außerhalb der Dateigröße.');
    }
    for (let i = 0; i < bin.length; i += 1) {
      session.buffer[options.offset + i] = bin.charCodeAt(i);
    }
    session.written = Math.max(session.written, options.offset + bin.length);
  }

  public async finalizeMediaReceive(mediaId: string): Promise<StoredMediaAsset> {
    const session = this.stagingBuffers.get(mediaId);
    if (!session) {
      throw new Error('Keine aktive Medien-Empfangssitzung.');
    }
    try {
      const sliceCopy = new Uint8Array(new ArrayBuffer(session.buffer.byteLength));
      sliceCopy.set(session.buffer);
      const b64 = arrayBufferToBase64(sliceCopy.buffer);
      return await this.storeSyncedPhoto(
        mediaId,
        session.mimeType,
        b64,
        session.expectedPlainSha256,
      );
    } finally {
      this.stagingBuffers.delete(mediaId);
    }
  }

  public abortMediaReceive(mediaId: string): void {
    this.stagingBuffers.delete(mediaId);
  }

  public async deletePhoto(mediaId: string): Promise<void> {
    await deleteMediaRecord(mediaId);
  }
}

function isValidImageHeader(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}
