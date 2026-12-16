import { DatabaseService } from './database-service';
import { SyncTrackingService } from './sync-tracking-service';

export class MediaRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  public async isReferenced(mediaId: string): Promise<boolean> {
    if (!mediaId.trim()) {
      throw new Error('Die Medien-ID darf nicht leer sein.');
    }

    const db = await this.connection();

    const result = await db.query(
      `SELECT 1 AS referenced
       WHERE EXISTS (
         SELECT 1 FROM recipes WHERE main_photo_id = ?
       )
       OR EXISTS (
         SELECT 1 FROM cooking_events WHERE photo_id = ?
       )
       OR EXISTS (
         SELECT 1 FROM storage_locations WHERE photo_id = ?
       )
       OR EXISTS (
         SELECT 1 FROM pantry_items WHERE product_photo_id = ?
       )
       OR EXISTS (
         SELECT 1 FROM product_catalog WHERE product_photo_id = ?
       )
       LIMIT 1`,
      [mediaId, mediaId, mediaId, mediaId, mediaId],
    );

    return (result.values ?? []).length > 0;
  }

  /**
   * Löscht Metadaten nur, wenn weder Rezept, Kochereignis, Lagerort, Vorrat noch Produktkatalog
   * auf das Medium verweist.
   * Die verschlüsselte Datei muss vorher erfolgreich entfernt worden sein.
   */
  public async deleteIfUnreferenced(mediaId: string): Promise<void> {
    if (!mediaId.trim()) {
      throw new Error('Die Medien-ID darf nicht leer sein.');
    }

    const db = await this.connection();

    const res = await db.run(
      `DELETE FROM media_assets
       WHERE id = ?
         AND NOT EXISTS (
           SELECT 1
           FROM recipes
           WHERE main_photo_id = ?
         )
         AND NOT EXISTS (
           SELECT 1
           FROM cooking_events
           WHERE photo_id = ?
         )
         AND NOT EXISTS (
           SELECT 1
           FROM storage_locations
           WHERE photo_id = ?
         )
         AND NOT EXISTS (
           SELECT 1
           FROM pantry_items
           WHERE product_photo_id = ?
         )
         AND NOT EXISTS (
           SELECT 1
           FROM product_catalog
           WHERE product_photo_id = ?
         )`,
      [mediaId, mediaId, mediaId, mediaId, mediaId, mediaId],
    );

    if (Number(res.changes?.changes ?? 0) > 0) {
      await this.syncTracking.recordDelete(db, 'media_asset', mediaId, { id: mediaId });
    }
  }
}
