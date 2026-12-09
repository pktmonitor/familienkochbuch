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
  } | null> {
    const record = await loadMediaRecord(mediaId);
    if (!record || !ALLOWED_IMAGE_TYPES.has(record.mimeType)) {
      return null;
    }
    return {
      mimeType: record.mimeType,
      data: record.data,
      byteSize: record.byteSize,
    };
  }

  public async storeRawPhoto(
    mimeType: string,
    base64Data: string,
  ): Promise<StoredMediaAsset> {
    if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
      throw new Error('Das Bildformat wird nicht unterstützt.');
    }

    const binary = atob(base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    const mediaId = createMediaId();
    const sha256 = await computeSha256Hex(bytes.buffer);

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
      encryptionVersion: 0,
    };
  }

  public async deletePhoto(mediaId: string): Promise<void> {
    await deleteMediaRecord(mediaId);
  }
}
