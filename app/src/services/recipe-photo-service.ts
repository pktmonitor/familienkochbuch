import {
  Camera,
  EncodingType,
  MediaTypeSelection,
} from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import {
  MediaVault,
  type StoredMediaAsset,
} from './media-vault';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function createMediaId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  // RFC 4122 UUID v4.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, value =>
    value.toString(16).padStart(2, '0')
  );

  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}


function normalizeNativePhotoUri(value: string | undefined): string | null {
  if (!value || !value.trim()) return null;

  const uri = value.trim();

  if (uri.startsWith('content://') || uri.startsWith('file://')) {
    return uri;
  }

  if (uri.startsWith('/')) {
    return `file://${uri}`;
  }

  return null;
}

function extractNativePhotoUri(result: unknown): string {
  const record =
    result && typeof result === 'object'
      ? result as Record<string, unknown>
      : {};

  for (const field of ['uri', 'path']) {
    const value = record[field];

    if (typeof value === 'string') {
      const normalized = normalizeNativePhotoUri(value);
      if (normalized) return normalized;
    }
  }

  const fields = Object.keys(record);
  const fieldDescription = fields.length ? fields.join(', ') : 'keine';

  const webPathNote =
    typeof record.webPath === 'string'
      ? ' webPath war vorhanden, ist aber keine native Datei-URI.'
      : '';

  throw new Error(
    'Die Kamera oder Galerie hat keine gültige Foto-URI geliefert. ' +
    'Rückgabefelder: ' + fieldDescription + '.' + webPathNote
  );
}

export class RecipePhotoService {
  private ensureAndroid(): void {
    if (Capacitor.getPlatform() !== 'android') {
      throw new Error(
        'Die verschlüsselte Fotofunktion ist derzeit nur auf Android verfügbar.'
      );
    }
  }

  private async storeSource(
    sourceUri: string | undefined
  ): Promise<StoredMediaAsset> {
    const normalizedUri = normalizeNativePhotoUri(sourceUri);

    if (!normalizedUri) {
      throw new Error('Die Kamera oder Galerie hat keine gültige Foto-URI geliefert.');
    }

    return MediaVault.storeEncryptedPhoto({
      sourceUri: normalizedUri,
      mediaId: createMediaId(),
    });
  }

  public async capturePhoto(): Promise<StoredMediaAsset> {
    this.ensureAndroid();

    const photo = await Camera.takePhoto({
      quality: 90,
      correctOrientation: true,
      encodingType: EncodingType.JPEG,
      editable: 'no',
    });

    return this.storeSource(extractNativePhotoUri(photo));
  }

  public async selectPhoto(): Promise<StoredMediaAsset | null> {
    this.ensureAndroid();

    const selection = await Camera.chooseFromGallery({
      mediaType: MediaTypeSelection.Photo,
      allowMultipleSelection: false,
    });

    const photo = selection.results[0];

    // Nutzer hat die Auswahl ohne Foto beendet.
    if (!photo) {
      return null;
    }

    return this.storeSource(extractNativePhotoUri(photo));
  }

  /**
   * Speichert eine von Android wiederhergestellte Kamera- oder Galerie-URI.
   */
  public async storeRestoredPhoto(
    sourceUri: string
  ): Promise<StoredMediaAsset> {
    this.ensureAndroid();
    return this.storeSource(sourceUri);
  }

  /**
   * Liefert eine kurzlebige Data-URL für die Anzeige.
   * Es wird keine entschlüsselte Bilddatei dauerhaft gespeichert.
   */
  public async loadPhotoAsDataUrl(mediaId: string): Promise<string> {
    this.ensureAndroid();

    const result = await MediaVault.readEncryptedPhoto({ mediaId });

    if (!ALLOWED_IMAGE_TYPES.has(result.mimeType)) {
      throw new Error('Das gespeicherte Bildformat wird nicht unterstützt.');
    }

    if (!result.data) {
      throw new Error('Das entschlüsselte Foto enthält keine Bilddaten.');
    }

    return `data:${result.mimeType};base64,${result.data}`;
  }

  public async deletePhoto(mediaId: string): Promise<void> {
    this.ensureAndroid();
    await MediaVault.deleteEncryptedPhoto({ mediaId });
  }
}
