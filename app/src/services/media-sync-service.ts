import type { ISQLiteDBConnection } from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';
import { DatabaseService } from './database-service';
import { MediaVault, type StoredMediaAsset } from './media-vault';
import { SyncTrackingService } from './sync-tracking-service';
import { WebPhotoVaultService } from './web-photo-vault';

export const MEDIA_CHUNK_SIZE_BYTES = 131_072; // 128 KB

export interface MediaTransferAdapter {
  getEncryptedMediaInfo(mediaId: string): Promise<{
    exists: boolean;
    mediaId: string;
    mimeType?: string;
    byteSize?: number;
    plainSize?: number;
    sha256?: string;
    plainSha256?: string;
  }>;
  readDecryptedChunk(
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
  }>;
  beginMediaReceive(options: {
    mediaId: string;
    mimeType: string;
    totalBytes: number;
    expectedPlainSha256: string;
    reset?: boolean;
  }): Promise<{
    alreadyPresent: boolean;
    existingBytes?: number;
    mediaId?: string;
    relativePath?: string;
    mimeType?: string;
    byteSize?: number;
    sha256?: string;
    plainSha256?: string;
    encryptionVersion?: number;
  }>;
  appendMediaChunk(options: {
    mediaId: string;
    offset: number;
    dataB64: string;
  }): Promise<void>;
  finalizeMediaReceive(mediaId: string): Promise<StoredMediaAsset>;
  abortMediaReceive(mediaId: string): Promise<void> | void;
}

export function createDefaultMediaTransferAdapter(
  webVault = new WebPhotoVaultService(),
): MediaTransferAdapter {
  if (Capacitor.getPlatform() === 'android') {
    return {
      getEncryptedMediaInfo: mediaId => MediaVault.getEncryptedMediaInfo({ mediaId }),
      readDecryptedChunk: (mediaId, offset, length) =>
        MediaVault.readDecryptedChunk({ mediaId, offset, length }),
      beginMediaReceive: options => MediaVault.beginMediaReceive(options),
      appendMediaChunk: async options => {
        await MediaVault.appendMediaChunk(options);
      },
      finalizeMediaReceive: mediaId => MediaVault.finalizeMediaReceive({ mediaId }),
      abortMediaReceive: mediaId => MediaVault.abortMediaReceive({ mediaId }),
    };
  }

  return {
    getEncryptedMediaInfo: mediaId => webVault.getEncryptedMediaInfo(mediaId),
    readDecryptedChunk: (mediaId, offset, length) =>
      webVault.readDecryptedChunk(mediaId, offset, length),
    beginMediaReceive: options => webVault.beginMediaReceive(options),
    appendMediaChunk: options => webVault.appendMediaChunk(options),
    finalizeMediaReceive: mediaId => webVault.finalizeMediaReceive(mediaId),
    abortMediaReceive: mediaId => webVault.abortMediaReceive(mediaId),
  };
}

export interface MediaChunkFetcher {
  fetchInfo(mediaId: string): Promise<{
    exists: boolean;
    mimeType?: string;
    plainSize?: number;
    plainSha256?: string;
  }>;
  fetchChunk(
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
  }>;
}

export interface MediaSyncSummary {
  completed: number;
  deduplicated: number;
  failed: number;
  skippedMissingOnPeer: number;
}

function decodeBase64Length(b64: string): number {
  return atob(b64).length;
}

export class MediaSyncService {
  private static instance: MediaSyncService;
  private readonly database = DatabaseService.getInstance();
  private readonly tracking = SyncTrackingService.getInstance();

  private constructor() {}

  public static getInstance(): MediaSyncService {
    if (!MediaSyncService.instance) {
      MediaSyncService.instance = new MediaSyncService();
    }
    return MediaSyncService.instance;
  }

  public async fillMissingLocalPlainSha256(
    adapter: MediaTransferAdapter,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.query(
      `SELECT id FROM media_assets WHERE plain_sha256 IS NULL OR plain_sha256 = ''`,
    );
    for (const row of (res.values ?? []) as Array<{ id: string }>) {
      try {
        const info = await adapter.getEncryptedMediaInfo(row.id);
        if (info.exists && info.plainSha256) {
          await db.run(
            `UPDATE media_assets SET plain_sha256 = ? WHERE id = ?`,
            [info.plainSha256, row.id],
            false,
          );
        }
      } catch {
        // Ignorieren, falls Mediendatei noch aussteht.
      }
    }
  }

  public async queueMissingReferencedMedia(
    adapter: MediaTransferAdapter,
    dbArg?: ISQLiteDBConnection,
  ): Promise<void> {
    const db = dbArg ?? (await this.database.getDatabase());
    const res = await db.query(
      `SELECT m.id, m.mime_type, m.byte_size, m.sha256, m.plain_sha256
       FROM media_assets m
       WHERE (
         EXISTS (SELECT 1 FROM recipes r WHERE r.main_photo_id = m.id)
         OR EXISTS (SELECT 1 FROM cooking_events ce WHERE ce.photo_id = m.id)
         OR EXISTS (SELECT 1 FROM storage_locations sl WHERE sl.photo_id = m.id)
         OR EXISTS (SELECT 1 FROM pantry_items pi WHERE pi.product_photo_id = m.id)
       )
       AND NOT EXISTS (
         SELECT 1 FROM sync_media_transfers t
         WHERE t.media_id = m.id AND t.status = 'completed'
       )`,
    );
    const now = new Date().toISOString();
    for (const row of (res.values ?? []) as Array<{
      id: string;
      mime_type: string;
      byte_size: number;
      sha256: string;
      plain_sha256: string | null;
    }>) {
      const info = await adapter.getEncryptedMediaInfo(row.id).catch(() => ({ exists: false }));
      if (!info.exists) {
        await db.run(
          `INSERT INTO sync_media_transfers (
            media_id, peer_device_id, sha256, mime_type, total_bytes,
            received_bytes, chunk_size, chunks_received_json, temp_file_token, status, updated_at
          ) VALUES (?, '', ?, ?, ?, 0, ?, '[]', NULL, 'pending', ?)
          ON CONFLICT(media_id) DO NOTHING`,
          [
            row.id,
            row.plain_sha256 ?? row.sha256 ?? '',
            row.mime_type || 'image/jpeg',
            Number(row.byte_size ?? 0),
            MEDIA_CHUNK_SIZE_BYTES,
            now,
          ],
          false,
        );
      }
    }
  }

  public async syncPendingMediaWithFetcher(
    fetcher: MediaChunkFetcher,
    sourceDeviceId: string,
    options: {
      db?: ISQLiteDBConnection;
      adapter?: MediaTransferAdapter;
      chunkSizeBytes?: number;
      maxChunksPerRun?: number;
    } = {},
  ): Promise<MediaSyncSummary> {
    const db = options.db ?? (await this.database.getDatabase());
    const adapter = options.adapter ?? createDefaultMediaTransferAdapter();
    const chunkSize = options.chunkSizeBytes ?? MEDIA_CHUNK_SIZE_BYTES;
    const summary: MediaSyncSummary = {
      completed: 0,
      deduplicated: 0,
      failed: 0,
      skippedMissingOnPeer: 0,
    };

    await this.queueMissingReferencedMedia(adapter, db);

    const pendingRes = await db.query(
      `SELECT media_id, status, total_bytes, received_bytes, chunks_received_json
       FROM sync_media_transfers
       WHERE status IN ('pending', 'in_progress', 'failed')
       ORDER BY updated_at ASC`,
    );

    const pending = (pendingRes.values ?? []) as Array<{
      media_id: string;
      status: string;
      total_bytes: number;
      received_bytes: number;
      chunks_received_json: string;
    }>;

    let chunksFetchedThisRun = 0;

    for (const job of pending) {
      const mediaId = job.media_id;
      const assetRes = await db.query(
        `SELECT id, mime_type, byte_size, sha256, plain_sha256
         FROM media_assets WHERE id = ?`,
        [mediaId],
      );
      const asset = (assetRes.values ?? [])[0] as
        | {
            id: string;
            mime_type: string;
            byte_size: number;
            sha256: string;
            plain_sha256: string | null;
          }
        | undefined;

      if (!asset) {
        await db.run(
          `DELETE FROM sync_media_transfers WHERE media_id = ?`,
          [mediaId],
          false,
        );
        continue;
      }

      try {
        const remoteInfo = await fetcher.fetchInfo(mediaId);
        if (!remoteInfo.exists || !remoteInfo.plainSize || !remoteInfo.plainSha256) {
          summary.skippedMissingOnPeer += 1;
          continue;
        }

        const expectedPlainSha256 = (
          asset.plain_sha256 && asset.plain_sha256.trim()
            ? asset.plain_sha256
            : remoteInfo.plainSha256
        ).toLowerCase();

        if (
          remoteInfo.plainSha256.toLowerCase() !== expectedPlainSha256
        ) {
          throw new Error('Die Prüfsumme der entfernten Mediendatei weicht vom erwarteten Hash ab.');
        }

        const mimeType = remoteInfo.mimeType || asset.mime_type || 'image/jpeg';
        const totalBytes = Number(remoteInfo.plainSize);

        const begin = await adapter.beginMediaReceive({
          mediaId,
          mimeType,
          totalBytes,
          expectedPlainSha256,
        });

        if (begin.alreadyPresent) {
          await this.markMediaCompleted(db, {
            mediaId,
            relativePath: begin.relativePath ?? `recipe_media/${mediaId}.fkm`,
            mimeType: begin.mimeType ?? mimeType,
            byteSize: begin.byteSize ?? totalBytes,
            sha256: begin.sha256 ?? asset.sha256,
            plainSha256: expectedPlainSha256,
            encryptionVersion: begin.encryptionVersion ?? 1,
            sourceDeviceId,
            totalBytes,
          });
          summary.deduplicated += 1;
          continue;
        }

        let offset = Math.min(Number(begin.existingBytes ?? 0), totalBytes);
        await db.run(
          `UPDATE sync_media_transfers
           SET status = 'in_progress',
               total_bytes = ?,
               received_bytes = ?,
               peer_device_id = ?,
               mime_type = ?,
               sha256 = ?,
               chunk_size = ?,
               updated_at = ?
           WHERE media_id = ?`,
          [
            totalBytes,
            offset,
            sourceDeviceId,
            mimeType,
            expectedPlainSha256,
            chunkSize,
            new Date().toISOString(),
            mediaId,
          ],
          false,
        );

        let interruptedByLimit = false;
        while (offset < totalBytes) {
          if (
            options.maxChunksPerRun !== undefined &&
            chunksFetchedThisRun >= options.maxChunksPerRun
          ) {
            interruptedByLimit = true;
            break;
          }

          const chunk = await fetcher.fetchChunk(mediaId, offset, chunkSize);
          chunksFetchedThisRun += 1;

          if (
            chunk.plainSha256.toLowerCase() !== expectedPlainSha256 ||
            chunk.totalBytes !== totalBytes
          ) {
            throw new Error('Medien-Chunk-Metadaten stimmen nicht überein.');
          }

          await adapter.appendMediaChunk({
            mediaId,
            offset: chunk.offset,
            dataB64: chunk.chunkB64,
          });

          const chunkLen = decodeBase64Length(chunk.chunkB64);
          if (chunkLen <= 0) {
            throw new Error('Leerer Medien-Chunk empfangen.');
          }
          offset = chunk.offset + chunkLen;

          await db.run(
            `UPDATE sync_media_transfers
             SET received_bytes = ?,
                 chunks_received_json = ?,
                 updated_at = ?
             WHERE media_id = ?`,
            [
              offset,
              JSON.stringify({ nextOffset: offset, totalBytes }),
              new Date().toISOString(),
              mediaId,
            ],
            false,
          );
        }

        if (interruptedByLimit) {
          return summary;
        }

        const stored = await adapter.finalizeMediaReceive(mediaId);
        await this.markMediaCompleted(db, {
          mediaId,
          relativePath: stored.relativePath,
          mimeType: stored.mimeType,
          byteSize: stored.byteSize,
          sha256: stored.sha256,
          plainSha256: stored.plainSha256 ?? expectedPlainSha256,
          encryptionVersion: stored.encryptionVersion,
          sourceDeviceId,
          totalBytes,
        });
        summary.completed += 1;
      } catch {
        await Promise.resolve(adapter.abortMediaReceive(mediaId)).catch(() => {});
        await db.run(
          `UPDATE sync_media_transfers
           SET status = 'failed',
               temp_file_token = NULL,
               updated_at = ?
           WHERE media_id = ?`,
          [new Date().toISOString(), mediaId],
          false,
        );
        summary.failed += 1;
      }
    }

    return summary;
  }

  private async markMediaCompleted(
    db: ISQLiteDBConnection,
    params: {
      mediaId: string;
      relativePath: string;
      mimeType: string;
      byteSize: number;
      sha256: string;
      plainSha256: string;
      encryptionVersion: number;
      sourceDeviceId: string;
      totalBytes: number;
    },
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.tracking.runWithoutTracking(async () => {
      await db.run(
        `UPDATE media_assets
         SET relative_path = ?,
             mime_type = ?,
             byte_size = ?,
             sha256 = ?,
             plain_sha256 = ?,
             encryption_version = ?
         WHERE id = ?`,
        [
          params.relativePath,
          params.mimeType,
          params.byteSize,
          params.sha256,
          params.plainSha256,
          params.encryptionVersion,
          params.mediaId,
        ],
        false,
      );

      await db.run(
        `UPDATE sync_media_transfers
         SET status = 'completed',
             total_bytes = ?,
             received_bytes = ?,
             peer_device_id = ?,
             sha256 = ?,
             mime_type = ?,
             temp_file_token = NULL,
             updated_at = ?
         WHERE media_id = ?`,
        [
          params.totalBytes,
          params.totalBytes,
          params.sourceDeviceId,
          params.plainSha256,
          params.mimeType,
          now,
          params.mediaId,
        ],
        false,
      );
    });
  }
}
