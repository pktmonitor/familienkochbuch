import { type IngredientPantryLinkMode } from './cooking-consumption-types';
import { DatabaseService } from './database-service';
import type { StoredMediaAsset } from './media-vault';
import {
  getRecipeCategoryGroupKey,
  getStandardCategoryIdForText,
  normalizeCategoryNameForMatch,
  parseCategoryIdsJson,
} from './recipe-categories';
import {
  RECIPE_CATEGORY_COLORS,
  deriveLegacyCategoryUuid,
} from './recipe-category-types';
import { SyncTrackingService } from './sync-tracking-service';
import { makeUuid } from './uuid';

export interface IngredientDraft {
  id?: string;
  name: string;
  quantity: number | null;
  unit: string;
  pantry_item_id?: string | null;
  pantry_link_mode?: IngredientPantryLinkMode;
}

export interface RecipeDraft {
  name: string;
  description: string;
  category: string;
  category_id?: string | null;
  category_ids?: string[];
  suitable_meal_type_ids?: string[];
  default_servings: number;
  preparation_minutes: number;
  cooking_minutes: number;
  is_demo?: boolean;
  ingredients: IngredientDraft[];
  steps: string[];
}

export interface RecipeIngredient extends IngredientDraft {
  id: string;
  position: number;
}

export interface RecipeStep {
  id: string;
  instruction: string;
  position: number;
}

export interface Recipe extends RecipeDraft {
  id: string;
  category_id?: string | null;
  category_ids?: string[];
  suitable_meal_type_ids: string[];
  main_photo_id: string | null;
  is_favorite: boolean;
  is_demo?: boolean;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
}

interface RecipeRow {
  id: string;
  name: string;
  description: string;
  category: string;
  category_id?: string | null;
  category_ids_json?: string | null;
  suitable_meal_type_ids_json?: string | null;
  default_servings: number;
  preparation_minutes: number;
  cooking_minutes: number;
  main_photo_id?: string | null;
  is_favorite: number;
  is_demo?: number;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
}

function parseSuitableMealTypeIds(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(v => String(v).trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

function normalizeExplicitCategoryIds(
  categoryId: string | null | undefined,
  categoryIds: ReadonlyArray<string> | undefined,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const push = (val: string | null | undefined) => {
    const trimmed = (val ?? '').trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };
  if (categoryId) {
    push(categoryId);
  }
  if (Array.isArray(categoryIds)) {
    for (const id of categoryIds) {
      push(id);
    }
  }
  return result;
}

export class RecipeRepository {
  private readonly database = DatabaseService.getInstance();
  private readonly syncTracking = SyncTrackingService.getInstance();

  private async connection() {
    return this.database.getDatabase();
  }

  private mapRow(row: RecipeRow): Recipe {
    let categoryIds = parseCategoryIdsJson(row.category_ids_json);
    const primaryId = row.category_id?.trim() || null;
    if (primaryId && !categoryIds.includes(primaryId)) {
      categoryIds = [primaryId, ...categoryIds];
    } else if (primaryId && categoryIds[0] !== primaryId) {
      categoryIds = [primaryId, ...categoryIds.filter(id => id !== primaryId)];
    }

    if (categoryIds.length === 0 && row.category?.trim()) {
      const stdId = getStandardCategoryIdForText(row.category);
      if (stdId) {
        categoryIds = [stdId];
      }
    }

    return {
      id: row.id,
      main_photo_id: row.main_photo_id ?? null,
      name: row.name,
      description: row.description ?? '',
      category: row.category ?? '',
      category_id: primaryId ?? categoryIds[0] ?? null,
      category_ids: categoryIds,
      suitable_meal_type_ids: parseSuitableMealTypeIds(row.suitable_meal_type_ids_json),
      default_servings: Number(row.default_servings ?? 4),
      preparation_minutes: Number(row.preparation_minutes ?? 0),
      cooking_minutes: Number(row.cooking_minutes ?? 0),
      is_favorite: Number(row.is_favorite) === 1,
      is_demo: Number(row.is_demo ?? 0) === 1,
      archived_at: row.archived_at ?? null,
      ingredients: [],
      steps: [],
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private async resolveCategoryPayload(
    db: Awaited<ReturnType<DatabaseService['getDatabase']>>,
    recipe: RecipeDraft,
  ): Promise<{
    categoryText: string;
    primaryCategoryId: string | null;
    categoryIds: string[];
  }> {
    if (recipe.category_ids !== undefined || recipe.category_id !== undefined) {
      const ids = normalizeExplicitCategoryIds(recipe.category_id, recipe.category_ids);
      let categoryText = (recipe.category ?? '').trim();
      if (!categoryText && ids.length > 0) {
        const catsRes = await db.query('SELECT id, name FROM recipe_categories;');
        const namesById = new Map<string, string>(
          ((catsRes.values ?? []) as { id: string; name: string }[]).map(row => [
            row.id,
            row.name,
          ]),
        );
        categoryText = ids
          .map(id => namesById.get(id) ?? '')
          .filter(Boolean)
          .join(', ');
      }
      return {
        categoryText,
        primaryCategoryId: ids[0] ?? null,
        categoryIds: ids,
      };
    }

    const rawCategory = (recipe.category ?? '').trim();
    if (!rawCategory || getRecipeCategoryGroupKey(rawCategory) === 'none') {
      return {
        categoryText: recipe.category,
        primaryCategoryId: null,
        categoryIds: [],
      };
    }

    const stdId = getStandardCategoryIdForText(rawCategory);
    if (stdId) {
      return {
        categoryText: recipe.category,
        primaryCategoryId: stdId,
        categoryIds: [stdId],
      };
    }

    // Benutzerdefinierte Textkategorie bei Altaufrufen auflösen oder bei Bedarf anlegen
    const tokens = rawCategory
      .split(',')
      .map(part => part.trim())
      .filter(Boolean);
    const resolvedIds: string[] = [];

    const existingCatsRes = await db.query(
      'SELECT id, normalized_name, sort_order FROM recipe_categories;',
    );
    const byNormalized = new Map<string, string>();
    let maxSort = 30;
    for (const row of (existingCatsRes.values ?? []) as {
      id: string;
      normalized_name: string;
      sort_order?: number;
    }[]) {
      byNormalized.set(row.normalized_name, row.id);
      maxSort = Math.max(maxSort, Number(row.sort_order ?? 0));
    }

    const now = new Date().toISOString();
    for (const token of tokens) {
      const tokenStd = getStandardCategoryIdForText(token);
      if (tokenStd) {
        if (!resolvedIds.includes(tokenStd)) resolvedIds.push(tokenStd);
        continue;
      }
      const norm = normalizeCategoryNameForMatch(token);
      if (!norm) continue;
      let catId = byNormalized.get(norm);
      if (!catId) {
        catId = deriveLegacyCategoryUuid(norm);
        maxSort += 10;
        const tone =
          RECIPE_CATEGORY_COLORS[byNormalized.size % RECIPE_CATEGORY_COLORS.length].key;
        await db.run(
          `INSERT OR IGNORE INTO recipe_categories (
            id, name, normalized_name, color, icon, sort_order,
            is_system, system_key, archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', ?, 0, NULL, NULL, ?, ?);`,
          [catId, token, norm, tone, maxSort, now, now],
          false,
        );
        await this.syncTracking.recordRecipeCategorySnapshot(db, catId);
        byNormalized.set(norm, catId);
      }
      if (!resolvedIds.includes(catId)) {
        resolvedIds.push(catId);
      }
    }

    return {
      categoryText: recipe.category,
      primaryCategoryId: resolvedIds[0] ?? null,
      categoryIds: resolvedIds,
    };
  }

  public async getAll(): Promise<Recipe[]> {
    const db = await this.connection();

    const result = await db.query(`
      SELECT * FROM recipes
      WHERE archived_at IS NULL
      ORDER BY updated_at DESC, name ASC
    `);

    return ((result.values ?? []) as RecipeRow[]).map(
      row => this.mapRow(row)
    );
  }

  /**
   * Lädt alle Rezept-Zutaten für die rezeptübergreifende Filterung.
   * Eine Abfrage statt einzelner Abfragen für jedes Rezept.
   */
  public async getIngredientFilterRows(): Promise<
    { recipeId: string; name: string }[]
  > {
    const db = await this.connection();

    const result = await db.query(`
      SELECT i.recipe_id, i.name
      FROM recipe_ingredients i
      INNER JOIN recipes r ON r.id = i.recipe_id
      WHERE TRIM(i.name) <> ''
        AND r.archived_at IS NULL
      ORDER BY i.name COLLATE NOCASE ASC
    `);

    const rows = (result.values ?? []) as {
      recipe_id: string;
      name: string;
    }[];

    return rows
      .filter(row => row.recipe_id && row.name?.trim())
      .map(row => ({
        recipeId: String(row.recipe_id),
        name: String(row.name).trim()
      }));
  }

  public async search(searchText: string): Promise<Recipe[]> {
    const query = searchText.trim();

    if (!query) {
      return this.getAll();
    }

    const db = await this.connection();
    const pattern = `%${query}%`;

    const result = await db.query(
      `SELECT * FROM recipes
       WHERE archived_at IS NULL
         AND (
           name LIKE ?
           OR description LIKE ?
           OR category LIKE ?
         )
       ORDER BY name ASC`,
      [pattern, pattern, pattern]
    );

    return ((result.values ?? []) as RecipeRow[]).map(
      row => this.mapRow(row)
    );
  }

  public async getById(id: string): Promise<Recipe | null> {
    const db = await this.connection();

    const result = await db.query(
      'SELECT * FROM recipes WHERE id = ?',
      [id]
    );

    const row = (result.values ?? [])[0] as RecipeRow | undefined;

    if (!row) {
      return null;
    }

    const ingredientResult = await db.query(
      `SELECT id, name, quantity, unit, position, pantry_item_id, pantry_link_mode
       FROM recipe_ingredients
       WHERE recipe_id = ?
       ORDER BY position ASC`,
      [id]
    );

    const stepResult = await db.query(
      `SELECT id, instruction, position
       FROM recipe_steps
       WHERE recipe_id = ?
       ORDER BY position ASC`,
      [id]
    );

    const ingredients: RecipeIngredient[] = ((ingredientResult.values ?? []) as Array<
      Record<string, unknown>
    >).map(ing => {
      const linkMode: IngredientPantryLinkMode =
        ing.pantry_link_mode === 'linked' || ing.pantry_link_mode === 'none'
          ? ing.pantry_link_mode
          : 'auto';
      const pantryItemId = ing.pantry_item_id ? String(ing.pantry_item_id) : null;
      return {
        id: String(ing.id ?? ''),
        name: String(ing.name ?? ''),
        quantity:
          ing.quantity === null || ing.quantity === undefined
            ? null
            : Number(ing.quantity),
        unit: String(ing.unit ?? ''),
        position: Number(ing.position ?? 0),
        pantry_item_id: pantryItemId,
        pantry_link_mode: linkMode === 'auto' && pantryItemId ? 'linked' : linkMode,
      };
    });
    const stepRows = (stepResult.values ?? []) as RecipeStep[];

    return {
      ...this.mapRow(row),
      ingredients,
      steps: stepRows.map(step => step.instruction),
    };
  }

  public async create(
    recipe: RecipeDraft,
    photo: StoredMediaAsset | null = null
  ): Promise<string> {
    const db = await this.connection();
    const id = makeUuid();
    const now = new Date().toISOString();

    const suitableMealIds = [...new Set(
      (recipe.suitable_meal_type_ids ?? []).map(v => v.trim()).filter(Boolean),
    )];

    await db.beginTransaction();

    try {
      const resolvedCategories = await this.resolveCategoryPayload(db, recipe);
      await db.run(
        `INSERT INTO recipes (
          id, name, description, category, category_id, category_ids_json,
          suitable_meal_type_ids_json, default_servings, preparation_minutes,
          cooking_minutes, is_favorite, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          recipe.name.trim(),
          recipe.description,
          resolvedCategories.categoryText,
          resolvedCategories.primaryCategoryId,
          JSON.stringify(resolvedCategories.categoryIds),
          JSON.stringify(suitableMealIds),
          recipe.default_servings,
          recipe.preparation_minutes,
          recipe.cooking_minutes,
          0,
          recipe.is_demo ? 1 : 0,
          now,
          now,
        ], false
      );

      if (photo) {
        await this.saveMediaAsset(db, photo);
        await db.run(
          'UPDATE recipes SET main_photo_id = ? WHERE id = ?',
          [photo.mediaId, id],
          false
        );
      }

      await this.saveRelatedData(db, id, recipe);
      await this.syncTracking.recordRecipeSnapshot(db, id);
      await db.commitTransaction();

      return id;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  public async update(
    id: string,
    recipe: RecipeDraft,
    photoChange?: StoredMediaAsset | null
  ): Promise<string | null> {
    const db = await this.connection();

    await db.beginTransaction();

    let previousPhotoId: string | null = null;

    try {
      // undefined = unverändert, null = entfernen, Asset = ersetzen.
      if (photoChange !== undefined) {
        const previousResult = await db.query(
          'SELECT main_photo_id FROM recipes WHERE id = ?',
          [id]
        );

        const previousRow = (previousResult.values ?? [])[0] as
          { main_photo_id?: string | null } | undefined;

        previousPhotoId = previousRow?.main_photo_id ?? null;

        if (
          photoChange &&
          photoChange.mediaId !== previousPhotoId
        ) {
          await this.saveMediaAsset(db, photoChange);
        }

        await db.run(
          'UPDATE recipes SET main_photo_id = ? WHERE id = ?',
          [photoChange?.mediaId ?? null, id],
          false
        );
      }

      const suitableMealIds = recipe.suitable_meal_type_ids !== undefined
        ? [...new Set(recipe.suitable_meal_type_ids.map(v => v.trim()).filter(Boolean))]
        : undefined;
      const resolvedCategories = await this.resolveCategoryPayload(db, recipe);

      if (suitableMealIds !== undefined) {
        await db.run(
          `UPDATE recipes SET
            name = ?, description = ?, category = ?, category_id = ?, category_ids_json = ?,
            suitable_meal_type_ids_json = ?,
            default_servings = ?, preparation_minutes = ?,
            cooking_minutes = ?, updated_at = ?
           WHERE id = ?`,
          [
            recipe.name.trim(),
            recipe.description,
            resolvedCategories.categoryText,
            resolvedCategories.primaryCategoryId,
            JSON.stringify(resolvedCategories.categoryIds),
            JSON.stringify(suitableMealIds),
            recipe.default_servings,
            recipe.preparation_minutes,
            recipe.cooking_minutes,
            new Date().toISOString(),
            id,
          ], false
        );
      } else {
        await db.run(
          `UPDATE recipes SET
            name = ?, description = ?, category = ?, category_id = ?, category_ids_json = ?,
            default_servings = ?, preparation_minutes = ?,
            cooking_minutes = ?, updated_at = ?
           WHERE id = ?`,
          [
            recipe.name.trim(),
            recipe.description,
            resolvedCategories.categoryText,
            resolvedCategories.primaryCategoryId,
            JSON.stringify(resolvedCategories.categoryIds),
            recipe.default_servings,
            recipe.preparation_minutes,
            recipe.cooking_minutes,
            new Date().toISOString(),
            id,
          ], false
        );
      }

      await db.run(
        'DELETE FROM recipe_ingredients WHERE recipe_id = ?',
        [id], false
      );

      await db.run(
        'DELETE FROM recipe_steps WHERE recipe_id = ?',
        [id], false
      );

      await this.saveRelatedData(db, id, recipe);
      await this.syncTracking.recordRecipeSnapshot(db, id);
      await db.commitTransaction();

      if (
        photoChange !== undefined &&
        previousPhotoId !== (photoChange?.mediaId ?? null)
      ) {
        return previousPhotoId;
      }

      return null;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  private async saveMediaAsset(
    db: Awaited<ReturnType<DatabaseService['getDatabase']>>,
    asset: StoredMediaAsset
  ): Promise<void> {
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO media_assets (
        id, relative_path, mime_type, byte_size,
        sha256, encryption_version, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        asset.mediaId,
        asset.relativePath,
        asset.mimeType,
        asset.byteSize,
        asset.sha256,
        asset.encryptionVersion,
        now,
      ],
      false
    );
    if (asset.plainSha256) {
      await db.run(
        `UPDATE media_assets SET plain_sha256 = ? WHERE id = ?`,
        [asset.plainSha256, asset.mediaId],
        false,
      );
    }
    await this.syncTracking.recordMediaAssetSnapshot(db, {
      ...asset,
      createdAt: now,
    });
  }

  private async saveRelatedData(
    db: Awaited<ReturnType<DatabaseService['getDatabase']>>,
    recipeId: string,
    recipe: RecipeDraft
  ): Promise<void> {
    for (const [index, ingredient] of recipe.ingredients.entries()) {
      if (!ingredient.name.trim()) continue;

      const rawPantryId = ingredient.pantry_item_id?.trim() || null;
      let linkMode: IngredientPantryLinkMode =
        ingredient.pantry_link_mode === 'none'
          ? 'none'
          : ingredient.pantry_link_mode === 'linked' || rawPantryId
            ? (rawPantryId ? 'linked' : 'auto')
            : 'auto';
      let pantryItemId: string | null = linkMode === 'linked' ? rawPantryId : null;

      if (pantryItemId) {
        const pantryCheck = await db.query(
          'SELECT id FROM pantry_items WHERE id = ? LIMIT 1',
          [pantryItemId],
        );
        if ((pantryCheck.values ?? []).length === 0) {
          pantryItemId = null;
          linkMode = 'auto';
        }
      }

      await db.run(
        `INSERT INTO recipe_ingredients
         (id, recipe_id, name, quantity, unit, position, pantry_item_id, pantry_link_mode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ingredient.id?.trim() || makeUuid(),
          recipeId,
          ingredient.name.trim(),
          ingredient.quantity,
          ingredient.unit.trim(),
          index,
          pantryItemId,
          linkMode,
        ], false
      );
    }

    for (const [index, instruction] of recipe.steps.entries()) {
      if (!instruction.trim()) continue;

      await db.run(
        `INSERT INTO recipe_steps
         (id, recipe_id, instruction, position)
         VALUES (?, ?, ?, ?)`,
        [makeUuid(), recipeId, instruction.trim(), index], false
      );
    }
  }

  public async setFavorite(
    id: string,
    isFavorite: boolean
  ): Promise<void> {
    const db = await this.connection();

    await db.run(
      `UPDATE recipes
       SET is_favorite = ?, updated_at = ?
       WHERE id = ?`,
      [isFavorite ? 1 : 0, new Date().toISOString(), id]
    );
    await this.syncTracking.recordRecipeSnapshot(db, id);
  }

  public async getFavorites(): Promise<Recipe[]> {
    const db = await this.connection();

    const result = await db.query(`
      SELECT * FROM recipes
      WHERE is_favorite = 1
        AND archived_at IS NULL
      ORDER BY updated_at DESC, name ASC
    `);

    return ((result.values ?? []) as RecipeRow[]).map(
      row => this.mapRow(row)
    );
  }

  /**
   * Lädt archivierte Rezepte für alte Wochenplaneinträge.
   * Sie bleiben vollständig in der Datenbank erhalten.
   */
  public async getArchived(): Promise<Recipe[]> {
    const db = await this.connection();

    const result = await db.query(`
      SELECT * FROM recipes
      WHERE archived_at IS NOT NULL
      ORDER BY archived_at DESC, name ASC
    `);

    return ((result.values ?? []) as RecipeRow[]).map(
      row => this.mapRow(row)
    );
  }

  /**
   * Archiviert ein Rezept, ohne abhängige Daten zu löschen.
   */
  public async archive(id: string): Promise<void> {
    if (!id.trim()) {
      throw new Error('Die Rezept-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    const archivedAt = new Date().toISOString();

    await db.run(
      `UPDATE recipes
       SET archived_at = ?, updated_at = ?
       WHERE id = ? AND archived_at IS NULL`,
      [archivedAt, archivedAt, id]
    );
    await this.syncTracking.recordRecipeSnapshot(db, id);
  }

  /**
   * Stellt ein archiviertes Rezept wieder in die aktive Sammlung her.
   */
  public async unarchive(id: string): Promise<void> {
    if (!id.trim()) {
      throw new Error('Die Rezept-ID darf nicht leer sein.');
    }

    const db = await this.connection();
    const updatedAt = new Date().toISOString();

    await db.run(
      `UPDATE recipes
       SET archived_at = NULL, updated_at = ?
       WHERE id = ? AND archived_at IS NOT NULL`,
      [updatedAt, id]
    );
    await this.syncTracking.recordRecipeSnapshot(db, id);
  }
}
