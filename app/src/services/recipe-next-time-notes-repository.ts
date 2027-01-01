import { DatabaseService } from './database-service';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export type RecipeNextTimeNoteScope = 'personal' | 'family';
export type RecipeNextTimeNoteStatus = 'active' | 'archived';

export interface RecipeNextTimeNote {
  id: string;
  recipe_id: string;
  cooking_event_id: string | null;
  scope: RecipeNextTimeNoteScope;
  member_id: string | null;
  note_text: string;
  status: RecipeNextTimeNoteStatus;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateRecipeNextTimeNoteDraft {
  recipe_id: string;
  cooking_event_id?: string | null;
  scope: RecipeNextTimeNoteScope;
  member_id?: string | null;
  note_text: string;
}

export interface UpdateRecipeNextTimeNotePatch {
  note_text?: string;
  scope?: RecipeNextTimeNoteScope;
  member_id?: string | null;
}

function normalizeNoteText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Die Notiz darf nicht leer sein.');
  }
  return trimmed.slice(0, 600);
}

function mapNoteRow(row: Record<string, unknown>): RecipeNextTimeNote {
  const scope: RecipeNextTimeNoteScope = row.scope === 'personal' ? 'personal' : 'family';
  return {
    id: String(row.id),
    recipe_id: String(row.recipe_id),
    cooking_event_id: row.cooking_event_id ? String(row.cooking_event_id) : null,
    scope,
    member_id: scope === 'personal' && row.member_id ? String(row.member_id) : null,
    note_text: String(row.note_text ?? ''),
    status: row.status === 'archived' ? 'archived' : 'active',
    acknowledged_at: row.acknowledged_at ? String(row.acknowledged_at) : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export class RecipeNextTimeNotesRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  public async listByRecipe(
    recipeId: string,
    options?: { includeArchived?: boolean },
  ): Promise<RecipeNextTimeNote[]> {
    const db = await this.connection();
    const includeArchived = options?.includeArchived ?? false;
    const sql = includeArchived
      ? `SELECT id, recipe_id, cooking_event_id, scope, member_id,
                note_text, status, acknowledged_at, created_at, updated_at
         FROM recipe_next_time_notes
         WHERE recipe_id = ?
         ORDER BY
           CASE WHEN status = 'active' THEN 0 ELSE 1 END ASC,
           updated_at DESC,
           created_at DESC`
      : `SELECT id, recipe_id, cooking_event_id, scope, member_id,
                note_text, status, acknowledged_at, created_at, updated_at
         FROM recipe_next_time_notes
         WHERE recipe_id = ? AND status = 'active'
         ORDER BY updated_at DESC, created_at DESC`;
    const res = await db.query(sql, [recipeId]);
    return ((res.values ?? []) as Record<string, unknown>[]).map(mapNoteRow);
  }

  public async listActiveForCookingStart(
    recipeId: string,
    memberId?: string | null,
  ): Promise<RecipeNextTimeNote[]> {
    const notes = await this.listByRecipe(recipeId, { includeArchived: false });
    if (!memberId) {
      return notes;
    }
    return notes.filter(
      note => note.scope === 'family' || note.member_id === memberId,
    );
  }

  public async listByCookingEventIds(
    eventIds: ReadonlyArray<string>,
  ): Promise<Record<string, RecipeNextTimeNote[]>> {
    const uniqueIds = [...new Set(eventIds.map(id => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) return {};

    const db = await this.connection();
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const res = await db.query(
      `SELECT id, recipe_id, cooking_event_id, scope, member_id,
              note_text, status, acknowledged_at, created_at, updated_at
       FROM recipe_next_time_notes
       WHERE cooking_event_id IN (${placeholders})
       ORDER BY created_at DESC`,
      uniqueIds,
    );

    const grouped: Record<string, RecipeNextTimeNote[]> = {};
    for (const raw of (res.values ?? []) as Record<string, unknown>[]) {
      const note = mapNoteRow(raw);
      if (!note.cooking_event_id) continue;
      if (!grouped[note.cooking_event_id]) {
        grouped[note.cooking_event_id] = [];
      }
      grouped[note.cooking_event_id].push(note);
    }
    return grouped;
  }

  public async getAll(): Promise<RecipeNextTimeNote[]> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, recipe_id, cooking_event_id, scope, member_id,
              note_text, status, acknowledged_at, created_at, updated_at
       FROM recipe_next_time_notes
       ORDER BY created_at ASC, id ASC`,
    );
    return ((res.values ?? []) as Record<string, unknown>[]).map(mapNoteRow);
  }

  public async getById(id: string): Promise<RecipeNextTimeNote | null> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id, recipe_id, cooking_event_id, scope, member_id,
              note_text, status, acknowledged_at, created_at, updated_at
       FROM recipe_next_time_notes WHERE id = ?`,
      [id],
    );
    const row = (res.values ?? [])[0] as Record<string, unknown> | undefined;
    return row ? mapNoteRow(row) : null;
  }

  public async create(draft: CreateRecipeNextTimeNoteDraft): Promise<string> {
    const recipeId = draft.recipe_id.trim();
    if (!recipeId) {
      throw new Error('Es muss ein Rezept angegeben werden.');
    }
    const noteText = normalizeNoteText(draft.note_text);
    const scope: RecipeNextTimeNoteScope =
      draft.scope === 'personal' ? 'personal' : 'family';
    const memberId =
      scope === 'personal' ? draft.member_id?.trim() || null : null;
    if (scope === 'personal' && !memberId) {
      throw new Error('Bitte wähle ein Familienmitglied für deine persönliche Notiz.');
    }
    const cookingEventId = draft.cooking_event_id?.trim() || null;

    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO recipe_next_time_notes
         (id, recipe_id, cooking_event_id, scope, member_id,
          note_text, status, acknowledged_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?)`,
        [id, recipeId, cookingEventId, scope, memberId, noteText, now, now],
        false,
      );
      await this.syncTracking.recordRecipeNextTimeNoteSnapshot(db, id);
      await db.commitTransaction();
      return id;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async update(
    id: string,
    patch: UpdateRecipeNextTimeNotePatch,
  ): Promise<void> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      const existingRes = await db.query(
        `SELECT id, scope, member_id, note_text
         FROM recipe_next_time_notes WHERE id = ?`,
        [id],
      );
      const existing = (existingRes.values ?? [])[0] as
        | { id: string; scope: string; member_id: string | null; note_text: string }
        | undefined;
      if (!existing) {
        throw new Error('Die Notiz wurde nicht gefunden.');
      }

      const nextScope: RecipeNextTimeNoteScope =
        patch.scope !== undefined
          ? patch.scope === 'personal'
            ? 'personal'
            : 'family'
          : existing.scope === 'personal'
            ? 'personal'
            : 'family';
      const nextMemberId =
        nextScope === 'personal'
          ? patch.member_id !== undefined
            ? patch.member_id?.trim() || null
            : existing.member_id
          : null;
      if (nextScope === 'personal' && !nextMemberId) {
        throw new Error('Bitte wähle ein Familienmitglied für deine persönliche Notiz.');
      }
      const nextText =
        patch.note_text !== undefined
          ? normalizeNoteText(patch.note_text)
          : existing.note_text;

      await db.run(
        `UPDATE recipe_next_time_notes
         SET scope = ?, member_id = ?, note_text = ?, updated_at = ?
         WHERE id = ?`,
        [nextScope, nextMemberId, nextText, new Date().toISOString(), id],
        false,
      );
      await this.syncTracking.recordRecipeNextTimeNoteSnapshot(db, id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async archive(id: string): Promise<void> {
    await this.setStatus(id, 'archived');
  }

  public async restore(id: string): Promise<void> {
    await this.setStatus(id, 'active');
  }

  private async setStatus(
    id: string,
    status: RecipeNextTimeNoteStatus,
  ): Promise<void> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE recipe_next_time_notes
         SET status = ?, updated_at = ?
         WHERE id = ?`,
        [status, new Date().toISOString(), id],
        false,
      );
      await this.syncTracking.recordRecipeNextTimeNoteSnapshot(db, id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async acknowledge(id: string): Promise<void> {
    const db = await this.connection();
    const now = new Date().toISOString();
    await db.beginTransaction();
    try {
      await db.run(
        `UPDATE recipe_next_time_notes
         SET acknowledged_at = ?, updated_at = ?
         WHERE id = ?`,
        [now, now, id],
        false,
      );
      await this.syncTracking.recordRecipeNextTimeNoteSnapshot(db, id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async delete(id: string): Promise<void> {
    const db = await this.connection();
    await db.beginTransaction();
    try {
      await db.run(`DELETE FROM recipe_next_time_notes WHERE id = ?`, [id], false);
      await this.syncTracking.recordRecipeNextTimeNoteDelete(db, id);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }
}
