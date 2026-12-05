import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const mocks = vi.hoisted(() => ({
  camera: {
    takePhoto: vi.fn(),
    chooseFromGallery: vi.fn(),
  },
  mediaVault: {
    storeEncryptedPhoto: vi.fn(),
    readEncryptedPhoto: vi.fn(),
    deleteEncryptedPhoto: vi.fn(),
  },
  getPlatform: vi.fn(),
}));

vi.mock('@capacitor/camera', () => ({
  Camera: mocks.camera,
  EncodingType: { JPEG: 0 },
  MediaTypeSelection: { Photo: 0 },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: mocks.getPlatform,
  },
}));

vi.mock('./media-vault', () => ({
  MediaVault: mocks.mediaVault,
}));

import { RecipePhotoService } from './recipe-photo-service';

describe('RecipePhotoService', () => {
  let service: RecipePhotoService;

  const storedAsset = {
    mediaId: '123e4567-e89b-42d3-a456-426614174000',
    relativePath: 'recipe_media/123e4567-e89b-42d3-a456-426614174000.fkm',
    mimeType: 'image/jpeg',
    byteSize: 2048,
    sha256: 'a'.repeat(64),
    encryptionVersion: 1,
  };

  beforeEach(() => {
    vi.clearAllMocks();

    service = new RecipePhotoService();

    mocks.getPlatform.mockReturnValue('android');

    mocks.camera.takePhoto.mockResolvedValue({
      uri: 'content://camera/photo-1',
      format: 'jpg',
    });

    mocks.camera.chooseFromGallery.mockResolvedValue({
      results: [
        {
          uri: 'content://gallery/photo-1',
          format: 'jpg',
        },
      ],
    });

    mocks.mediaVault.storeEncryptedPhoto.mockResolvedValue(storedAsset);

    mocks.mediaVault.readEncryptedPhoto.mockResolvedValue({
      mediaId: storedAsset.mediaId,
      data: 'aGVsbG8=',
      mimeType: 'image/jpeg',
    });

    mocks.mediaVault.deleteEncryptedPhoto.mockResolvedValue(undefined);
  });

  it('nimmt ein Foto auf und übergibt es verschlüsselt an MediaVault', async () => {
    const result = await service.capturePhoto();

    expect(mocks.camera.takePhoto).toHaveBeenCalledWith({
      quality: 90,
      correctOrientation: true,
      encodingType: 0,
      editable: 'no',
    });

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'content://camera/photo-1',
      mediaId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      ),
    });

    expect(result).toEqual(storedAsset);
  });

  it('verwendet path als Rückfall, wenn Android keine uri liefert', async () => {
    mocks.camera.takePhoto.mockResolvedValueOnce({
      path: 'content://camera/photo-path-1',
    });

    await service.capturePhoto();

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'content://camera/photo-path-1',
      mediaId: expect.any(String),
    });
  });

  it('normalisiert einen absoluten Android-Dateipfad', async () => {
    mocks.camera.takePhoto.mockResolvedValueOnce({
      path: '/data/user/0/de.familienkochbuch.app/cache/photo.jpg',
    });

    await service.capturePhoto();

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'file:///data/user/0/de.familienkochbuch.app/cache/photo.jpg',
      mediaId: expect.any(String),
    });
  });

  it('speichert ein ausgewähltes Galeriefoto', async () => {
    const result = await service.selectPhoto();

    expect(mocks.camera.chooseFromGallery).toHaveBeenCalledWith({
      mediaType: 0,
      allowMultipleSelection: false,
    });

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'content://gallery/photo-1',
      mediaId: expect.any(String),
    });

    expect(result).toEqual(storedAsset);
  });

  it('verwendet path auch bei einem Galeriefoto als Rückfall', async () => {
    mocks.camera.chooseFromGallery.mockResolvedValueOnce({
      results: [{ path: 'content://gallery/photo-path-1' }],
    });

    await service.selectPhoto();

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'content://gallery/photo-path-1',
      mediaId: expect.any(String),
    });
  });

  it('liefert null, wenn kein Galeriefoto ausgewählt wurde', async () => {
    mocks.camera.chooseFromGallery.mockResolvedValueOnce({
      results: [],
    });

    const result = await service.selectPhoto();

    expect(result).toBeNull();
    expect(mocks.mediaVault.storeEncryptedPhoto).not.toHaveBeenCalled();
  });

  it('lehnt eine fehlende Kamera-URI ab', async () => {
    mocks.camera.takePhoto.mockResolvedValueOnce({
      format: 'jpg',
    });

    await expect(service.capturePhoto()).rejects.toThrow(
      'keine gültige Foto-URI'
    );

    expect(mocks.mediaVault.storeEncryptedPhoto).not.toHaveBeenCalled();
  });

  it('speichert eine von Android wiederhergestellte Foto-URI verschlüsselt', async () => {
    const result = await service.storeRestoredPhoto(
      'content://camera/restored-1'
    );

    expect(mocks.mediaVault.storeEncryptedPhoto).toHaveBeenCalledWith({
      sourceUri: 'content://camera/restored-1',
      mediaId: expect.any(String),
    });
    expect(result).toEqual(storedAsset);
  });

  it('lädt ein Foto als Data-URL für die Anzeige', async () => {
    const result = await service.loadPhotoAsDataUrl(storedAsset.mediaId);

    expect(result).toBe('data:image/jpeg;base64,aGVsbG8=');

    expect(mocks.mediaVault.readEncryptedPhoto).toHaveBeenCalledWith({
      mediaId: storedAsset.mediaId,
    });
  });

  it('lehnt nicht unterstützte Bildformate bei der Anzeige ab', async () => {
    mocks.mediaVault.readEncryptedPhoto.mockResolvedValueOnce({
      mediaId: storedAsset.mediaId,
      data: 'aGVsbG8=',
      mimeType: 'image/gif',
    });

    await expect(
      service.loadPhotoAsDataUrl(storedAsset.mediaId)
    ).rejects.toThrow('Bildformat wird nicht unterstützt');
  });

  it('löscht ein Foto über MediaVault', async () => {
    await service.deletePhoto(storedAsset.mediaId);

    expect(mocks.mediaVault.deleteEncryptedPhoto).toHaveBeenCalledWith({
      mediaId: storedAsset.mediaId,
    });
  });

  it('blockiert die Fotofunktion außerhalb von Android', async () => {
    mocks.getPlatform.mockReturnValue('web');

    await expect(service.capturePhoto()).rejects.toThrow(
      'nur auf Android verfügbar'
    );

    expect(mocks.camera.takePhoto).not.toHaveBeenCalled();
  });
});
