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
  plainSha256?: string;
  encryptionVersion: number;
}

export interface ReadEncryptedPhotoResult {
  mediaId: string;
  data: string;
  mimeType: string;
}

export interface EncryptedMediaInfoResult {
  exists: boolean;
  mediaId: string;
  mimeType?: string;
  byteSize?: number;
  plainSize?: number;
  sha256?: string;
  plainSha256?: string;
}

export interface ReadDecryptedChunkResult {
  mediaId: string;
  offset: number;
  totalBytes: number;
  mimeType: string;
  plainSha256: string;
  chunkB64: string;
  eof: boolean;
}

export interface BeginMediaReceiveResult {
  alreadyPresent: boolean;
  existingBytes?: number;
  mediaId?: string;
  relativePath?: string;
  mimeType?: string;
  byteSize?: number;
  sha256?: string;
  plainSha256?: string;
  encryptionVersion?: number;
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

  getEncryptedMediaInfo(
    options: { mediaId: string }
  ): Promise<EncryptedMediaInfoResult>;

  readDecryptedChunk(options: {
    mediaId: string;
    offset: number;
    length: number;
  }): Promise<ReadDecryptedChunkResult>;

  beginMediaReceive(options: {
    mediaId: string;
    mimeType: string;
    totalBytes: number;
    expectedPlainSha256: string;
    reset?: boolean;
  }): Promise<BeginMediaReceiveResult>;

  appendMediaChunk(options: {
    mediaId: string;
    offset: number;
    dataB64: string;
  }): Promise<{ mediaId: string; offset: number; writtenBytes: number }>;

  finalizeMediaReceive(
    options: { mediaId: string }
  ): Promise<StoredMediaAsset>;

  abortMediaReceive(
    options: { mediaId: string }
  ): Promise<void>;
}

export const MediaVault =
  registerPlugin<MediaVaultPlugin>('MediaVault');
