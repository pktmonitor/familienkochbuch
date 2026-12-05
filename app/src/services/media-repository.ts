import { DatabaseService } from './database-service';

export class MediaRepository {
  private readonly database = DatabaseService.getInstance();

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
       FROM recipes
       WHERE main_photo_id = ?
       LIMIT 1`,
      [mediaId]
    );

    return (result.values ?? []).length > 0;
  }

  /**
   * Löscht Metadaten nur, wenn kein Rezept mehr auf das Medium verweist.
   * Die verschlüsselte Datei muss vorher erfolgreich entfernt worden sein.
   */
  public async deleteIfUnreferenced(mediaId: string): Promise<void> {
    if (!mediaId.trim()) {
      throw new Error('Die Medien-ID darf nicht leer sein.');
    }

    const db = await this.connection();

    await db.run(
      `DELETE FROM media_assets
       WHERE id = ?
         AND NOT EXISTS (
           SELECT 1
           FROM recipes
           WHERE main_photo_id = ?
         )`,
      [mediaId, mediaId]
    );
  }
}
