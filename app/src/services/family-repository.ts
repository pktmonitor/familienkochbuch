import { DatabaseService } from './database-service';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export type RecipePreference = 'likes' | 'dislikes';

export interface FamilyMember {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface MemberRecipePreference {
  id: string;
  member_id: string;
  recipe_id: string;
  preference: RecipePreference;
}

function normalizeName(name: string): string {
  const normalized = name.trim();

  if (!normalized) {
    throw new Error('Der Name des Familienmitglieds darf nicht leer sein.');
  }

  return normalized;
}

export class FamilyRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  public async getAll(): Promise<FamilyMember[]> {
    const db = await this.connection();

    const result = await db.query(`
      SELECT id, name, created_at, updated_at
      FROM family_members
      ORDER BY name COLLATE NOCASE ASC
    `);

    return (result.values ?? []) as FamilyMember[];
  }

  public async getById(id: string): Promise<FamilyMember | null> {
    const db = await this.connection();

    const result = await db.query(
      `SELECT id, name, created_at, updated_at
       FROM family_members
       WHERE id = ?`,
      [id],
    );

    return ((result.values ?? []) as FamilyMember[])[0] ?? null;
  }

  public async create(name: string): Promise<string> {
    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO family_members
       (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      [id, normalizeName(name), now, now],
    );
    await this.syncTracking.recordFamilyMemberSnapshot(db, id);

    return id;
  }

  public async update(id: string, name: string): Promise<void> {
    const db = await this.connection();

    await db.run(
      `UPDATE family_members
       SET name = ?, updated_at = ?
       WHERE id = ?`,
      [normalizeName(name), new Date().toISOString(), id],
    );
    await this.syncTracking.recordFamilyMemberSnapshot(db, id);
  }

  public async delete(id: string): Promise<void> {
    const db = await this.connection();

    await db.run(
      'DELETE FROM family_members WHERE id = ?',
      [id],
    );
    await this.syncTracking.recordFamilyMemberDelete(db, id);
  }

  public async getPreferencesForMember(
    memberId: string,
  ): Promise<MemberRecipePreference[]> {
    const db = await this.connection();

    const result = await db.query(
      `SELECT id, member_id, recipe_id, preference
       FROM member_recipe_preferences
       WHERE member_id = ?
       ORDER BY recipe_id`,
      [memberId],
    );

    return (result.values ?? []) as MemberRecipePreference[];
  }

  public async getPreferencesForRecipe(
    recipeId: string,
  ): Promise<MemberRecipePreference[]> {
    const db = await this.connection();

    const result = await db.query(
      `SELECT id, member_id, recipe_id, preference
       FROM member_recipe_preferences
       WHERE recipe_id = ?
       ORDER BY member_id`,
      [recipeId],
    );

    return (result.values ?? []) as MemberRecipePreference[];
  }

  public async getPreferencesForMembers(
    memberIds: string[],
  ): Promise<MemberRecipePreference[]> {
    const uniqueIds = [...new Set(memberIds)];

    if (uniqueIds.length === 0) {
      return [];
    }

    const db = await this.connection();
    const placeholders = uniqueIds.map(() => '?').join(', ');

    const result = await db.query(
      `SELECT id, member_id, recipe_id, preference
       FROM member_recipe_preferences
       WHERE member_id IN (${placeholders})
       ORDER BY recipe_id, member_id`,
      uniqueIds,
    );

    return (result.values ?? []) as MemberRecipePreference[];
  }

  public async setPreference(
    memberId: string,
    recipeId: string,
    preference: RecipePreference | null,
  ): Promise<void> {
    const db = await this.connection();

    if (preference === null) {
      const existingPrefId = await this.syncTracking.findMemberPreferenceId(
        db,
        memberId,
        recipeId,
      );
      await db.run(
        `DELETE FROM member_recipe_preferences
         WHERE member_id = ? AND recipe_id = ?`,
        [memberId, recipeId],
      );
      await this.syncTracking.recordMemberPreferenceDelete(
        db,
        existingPrefId,
        memberId,
        recipeId,
      );
      return;
    }

    await db.run(
      `INSERT INTO member_recipe_preferences
       (id, member_id, recipe_id, preference)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(member_id, recipe_id)
       DO UPDATE SET preference = excluded.preference`,
      [makeUuid(), memberId, recipeId, preference],
    );
    await this.syncTracking.recordMemberPreferenceSnapshot(
      db,
      memberId,
      recipeId,
    );
  }
}
