import {
  FEATURED_DEMO_RECIPES,
  getCookbookRecipeById,
  INTERNAL_COOKBOOK_RECIPES,
  type CookbookRecipeDefinition,
} from './cookbook';
import { DatabaseService } from './database-service';
import { SyncTrackingService } from './sync-tracking-service';

export const ONBOARDING_SETTINGS_KEY = 'onboarding_state_v1';

export type OnboardingStartMode = 'own' | 'demo' | 'import' | 'later';

export type DemoRecipeDefinition = CookbookRecipeDefinition;

export interface LoadDemoRecipesResult {
  insertedCount: number;
  skippedExistingCount: number;
  recipeIds: string[];
}

export interface RemoveDemoRecipesResult {
  deletedCount: number;
  archivedWithHistoryCount: number;
  protectedUserRecipeCount: number;
}

export interface OnboardingState {
  completed: boolean;
  skipped: boolean;
  mode: OnboardingStartMode | null;
  householdName: string;
  demoLoaded: boolean;
  updatedAt: string;
}

/**
 * Die 6 kuratierten Start-Beispielrezepte (eine pro Küche), direkt aus dem
 * internen 60-Rezepte-Kochbuch referenziert (Single Source of Truth).
 */
export const DEMO_RECIPES: ReadonlyArray<CookbookRecipeDefinition> =
  FEATURED_DEMO_RECIPES;

export { INTERNAL_COOKBOOK_RECIPES };

function deterministicChildUuid(recipeId: string, kind: '1' | '2', index: number): string {
  const prefix = recipeId.slice(0, 24);
  const recipeSuffix = recipeId.slice(-2);
  const tail = `${kind}${recipeSuffix}${String(index).padStart(9, '0')}`;
  return `${prefix}${tail}`;
}

const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  completed: false,
  skipped: false,
  mode: null,
  householdName: '',
  demoLoaded: false,
  updatedAt: '',
};

export class DemoOnboardingService {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  public async getOnboardingState(): Promise<OnboardingState> {
    const db = await this.connection();
    const res = await db.query(
      'SELECT value_json FROM app_settings WHERE key = ? LIMIT 1',
      [ONBOARDING_SETTINGS_KEY],
    );
    const raw = (res.values ?? [])[0] as { value_json?: string } | undefined;
    if (!raw?.value_json) {
      return { ...DEFAULT_ONBOARDING_STATE };
    }
    try {
      const parsed = JSON.parse(raw.value_json) as Partial<OnboardingState>;
      const mode: OnboardingStartMode | null =
        parsed.mode === 'own' ||
        parsed.mode === 'demo' ||
        parsed.mode === 'import' ||
        parsed.mode === 'later'
          ? parsed.mode
          : null;
      return {
        completed: Boolean(parsed.completed),
        skipped: Boolean(parsed.skipped),
        mode,
        householdName: typeof parsed.householdName === 'string' ? parsed.householdName.trim() : '',
        demoLoaded: Boolean(parsed.demoLoaded),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    } catch {
      return { ...DEFAULT_ONBOARDING_STATE };
    }
  }

  public async saveOnboardingState(
    patch: Partial<Omit<OnboardingState, 'updatedAt'>>,
  ): Promise<OnboardingState> {
    const db = await this.connection();
    const current = await this.getOnboardingState();
    const next: OnboardingState = {
      ...current,
      ...patch,
      householdName: (patch.householdName ?? current.householdName).trim(),
      updatedAt: new Date().toISOString(),
    };
    await db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
      [ONBOARDING_SETTINGS_KEY, JSON.stringify(next), next.updatedAt],
    );
    return next;
  }

  public async updateHouseholdName(name: string): Promise<string> {
    const trimmed = name.trim();
    await this.saveOnboardingState({ householdName: trimmed });
    if (trimmed) {
      const db = await this.connection();
      // Falls lokal bereits eine WLAN-Familiengruppe existiert, den Namen direkt angleichen
      // (ohne eine neue Cloud- oder Netzwerkverbindung zu erzwingen).
      await db.run(
        `UPDATE sync_groups SET name = ?, updated_at = ?`,
        [trimmed, new Date().toISOString()],
      );
    }
    return trimmed;
  }

  /**
   * Zeigt den Start-Assistenten nur bei echter Erstinstallation ohne vorhandene Rezepte,
   * sofern er weder abgeschlossen noch bewusst übersprungen wurde.
   */
  public async shouldShowOnboardingOnStart(existingRecipeCount: number): Promise<boolean> {
    if (existingRecipeCount > 0) return false;
    const state = await this.getOnboardingState();
    if (state.completed || state.skipped) return false;
    return true;
  }

  public async countDemoRecipes(): Promise<number> {
    const db = await this.connection();
    const res = await db.query(
      'SELECT COUNT(*) AS cnt FROM recipes WHERE is_demo = 1 AND archived_at IS NULL',
    );
    const row = (res.values ?? [])[0] as { cnt?: number | string } | undefined;
    return Number(row?.cnt ?? 0);
  }

  /**
   * Liefert alle deterministischen IDs aus dem internen Kochbuch, die bereits
   * in der Hauptsammlung (aktiv oder archiviert) vorhanden sind.
   */
  public async getExistingCookbookRecipeIds(): Promise<Set<string>> {
    const db = await this.connection();
    const res = await db.query(
      `SELECT id FROM recipes WHERE id LIKE '25000000-0000-4000-8000-%'`,
    );
    const set = new Set<string>();
    for (const row of (res.values ?? []) as Array<{ id?: string }>) {
      if (row.id) set.add(String(row.id));
    }
    return set;
  }

  /**
   * Übernimmt eine Auswahl an Rezepten aus dem internen Kochbuch idempotent in die Hauptsammlung.
   * Mit `markAsDemo: false` (Standard für manuelles Übernehmen) gelten sie sofort als eigene,
   * frei anpassbare Rezepte und werden beim „Beispieldaten entfernen“ nicht gelöscht.
   */
  public async addCookbookRecipesToCollection(
    recipeIds: ReadonlyArray<string>,
    options: { markAsDemo?: boolean } = {},
  ): Promise<LoadDemoRecipesResult> {
    const markAsDemo = Boolean(options.markAsDemo);
    const definitions: CookbookRecipeDefinition[] = [];
    for (const id of recipeIds) {
      const found = getCookbookRecipeById(id);
      if (found) definitions.push(found);
    }

    const db = await this.connection();
    const now = new Date().toISOString();
    let insertedCount = 0;
    let skippedExistingCount = 0;
    const processedIds: string[] = [];

    await db.beginTransaction();
    try {
      for (const def of definitions) {
        processedIds.push(def.id);
        const existingRes = await db.query(
          'SELECT id FROM recipes WHERE id = ? LIMIT 1',
          [def.id],
        );
        const existing = (existingRes.values ?? [])[0] as { id?: string } | undefined;

        if (existing?.id) {
          skippedExistingCount += 1;
          continue;
        }

        await db.run(
          `INSERT INTO recipes (
            id, name, description, category, category_id, category_ids_json,
            suitable_meal_type_ids_json, default_servings, preparation_minutes,
            cooking_minutes, is_favorite, is_demo, created_at, updated_at, archived_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          [
            def.id,
            def.name,
            def.description,
            def.category,
            def.category_id,
            JSON.stringify(def.category_ids),
            JSON.stringify(def.suitable_meal_type_ids),
            def.default_servings,
            def.preparation_minutes,
            def.cooking_minutes,
            0,
            markAsDemo ? 1 : 0,
            now,
            now,
          ],
          false,
        );

        for (const [idx, ing] of def.ingredients.entries()) {
          await db.run(
            `INSERT INTO recipe_ingredients (
              id, recipe_id, name, quantity, unit, position, pantry_item_id, pantry_link_mode
            ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'auto')`,
            [
              deterministicChildUuid(def.id, '1', idx),
              def.id,
              ing.name,
              ing.quantity,
              ing.unit,
              idx,
            ],
            false,
          );
        }

        for (const [idx, instruction] of def.steps.entries()) {
          await db.run(
            `INSERT INTO recipe_steps (id, recipe_id, instruction, position)
             VALUES (?, ?, ?, ?)`,
            [deterministicChildUuid(def.id, '2', idx), def.id, instruction, idx],
            false,
          );
        }

        await this.syncTracking.recordRecipeSnapshot(db, def.id);
        insertedCount += 1;
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    if (markAsDemo && insertedCount > 0) {
      await this.saveOnboardingState({ demoLoaded: true });
    }
    return { insertedCount, skippedExistingCount, recipeIds: processedIds };
  }

  public async addCookbookRecipeToCollection(
    recipeId: string,
    options: { markAsDemo?: boolean } = {},
  ): Promise<'inserted' | 'already_exists'> {
    const res = await this.addCookbookRecipesToCollection([recipeId], options);
    return res.insertedCount > 0 ? 'inserted' : 'already_exists';
  }

  /**
   * Lädt die 6 lokalen Beispielrezepte idempotent mit festen deterministischen IDs (`is_demo = 1`).
   * Auf zwei Familiengeräten entstehen dadurch beim späteren WLAN-Sync keine Duplikate.
   */
  public async loadDemoRecipes(): Promise<LoadDemoRecipesResult> {
    const result = await this.addCookbookRecipesToCollection(
      DEMO_RECIPES.map(r => r.id),
      { markAsDemo: true },
    );
    await this.saveOnboardingState({ demoLoaded: true });
    return result;
  }

  /**
   * Entfernt ausschließlich als Demo gekennzeichnete Rezepte (`is_demo = 1`).
   * Eigene Rezepte (`is_demo = 0`), Vorratsbestände und bereits gekochte Ereignisse/Notizen
   * werden strikt geschützt. Demo-Rezepte mit Kochhistorie werden nur archiviert.
   */
  public async removeDemoRecipes(): Promise<RemoveDemoRecipesResult> {
    const db = await this.connection();
    const now = new Date().toISOString();

    const userCountRes = await db.query(
      'SELECT COUNT(*) AS cnt FROM recipes WHERE (is_demo IS NULL OR is_demo = 0)',
    );
    const protectedUserRecipeCount = Number(
      ((userCountRes.values ?? [])[0] as { cnt?: number | string } | undefined)?.cnt ?? 0,
    );

    const demoRowsRes = await db.query(
      'SELECT id, archived_at FROM recipes WHERE is_demo = 1',
    );
    const demoRows = (demoRowsRes.values ?? []) as Array<{ id: string; archived_at?: string | null }>;

    let deletedCount = 0;
    let archivedWithHistoryCount = 0;

    await db.beginTransaction();
    try {
      for (const row of demoRows) {
        const recipeId = String(row.id ?? '').trim();
        if (!recipeId) continue;

        const eventCountRes = await db.query(
          'SELECT COUNT(*) AS cnt FROM cooking_events WHERE recipe_id = ?',
          [recipeId],
        );
        const eventCount = Number(
          ((eventCountRes.values ?? [])[0] as { cnt?: number | string } | undefined)?.cnt ?? 0,
        );

        if (eventCount > 0) {
          // Kochhistorie, Fotos und Bemerkungen niemals stillschweigend löschen.
          if (!row.archived_at) {
            await db.run(
              'UPDATE recipes SET archived_at = ?, updated_at = ? WHERE id = ? AND is_demo = 1',
              [now, now, recipeId],
              false,
            );
            await this.syncTracking.recordRecipeSnapshot(db, recipeId);
            archivedWithHistoryCount += 1;
          }
          continue;
        }

        await db.run(
          'DELETE FROM member_recipe_preferences WHERE recipe_id = ?',
          [recipeId],
          false,
        );
        await db.run(
          'DELETE FROM planned_items WHERE recipe_id = ?',
          [recipeId],
          false,
        );
        await db.run(
          'DELETE FROM week_template_items WHERE recipe_id = ?',
          [recipeId],
          false,
        );
        await db.run(
          'DELETE FROM recipe_ingredients WHERE recipe_id = ?',
          [recipeId],
          false,
        );
        await db.run(
          'DELETE FROM recipe_steps WHERE recipe_id = ?',
          [recipeId],
          false,
        );
        await db.run(
          'DELETE FROM recipes WHERE id = ? AND is_demo = 1',
          [recipeId],
          false,
        );
        await this.syncTracking.recordDelete(db, 'recipe', recipeId, {
          id: recipeId,
          is_demo: 1,
        });
        deletedCount += 1;
      }

      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }

    await this.saveOnboardingState({ demoLoaded: false });
    return { deletedCount, archivedWithHistoryCount, protectedUserRecipeCount };
  }
}
