import { registerPlugin } from '@capacitor/core';

export interface StoreEncryptedPhotoOptions {
  sourceUri: string;
  mediaId: string;
}

export interface StoredMediaAsset {
  mediaId: string;
  relativePath: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  encryptionVersion: number;
}

export interface ReadEncryptedPhotoResult {
  mediaId: string;
  data: string;
  mimeType: string;
}

export interface MediaVaultPlugin {
  storeEncryptedPhoto(
    options: StoreEncryptedPhotoOptions
  ): Promise<StoredMediaAsset>;

  readEncryptedPhoto(
    options: { mediaId: string }
  ): Promise<ReadEncryptedPhotoResult>;

  deleteEncryptedPhoto(
    options: { mediaId: string }
  ): Promise<void>;
}

export const MediaVault =
  registerPlugin<MediaVaultPlugin>('MediaVault');
