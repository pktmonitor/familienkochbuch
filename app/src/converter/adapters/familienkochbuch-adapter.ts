import type {
  ConverterInputFile,
  ExportResult,
  FormatCapabilities,
  ParseResult,
  QualityIssue,
  RecipeFormatAdapter,
  UniversalRecipe,
  UniversalRecipeBundle,
} from '../types';
import {
  UNIVERSAL_RECIPE_FORMAT,
  UNIVERSAL_RECIPE_SCHEMA_VERSION,
} from '../types';
import { MediaCollector, getMainBinaryMedia } from '../media-helper';
import {
  bytesToBase64,
  createStableId,
  decodeUtf8,
  encodeUtf8,
  extractUnknownFields,
  isPlainObject,
  mimeTypeToExtension,
  nonEmptyString,
  safeJsonParse,
} from '../utils';

const KNOWN_RECIPE_KEYS = new Set([
  'id',
  'name',
  'description',
  'category',
  'category_id',
  'category_ids',
  'suitable_meal_type_ids',
  'main_photo_id',
  'default_servings',
  'preparation_minutes',
  'cooking_minutes',
  'is_favorite',
  'created_at',
  'updated_at',
  'archived_at',
  'ingredients',
  'steps',
  'extensions',
]);

export const FAMILIENKOCHBUCH_JSON_FORMAT = 'familienkochbuch-universal-export';

export const familienkochbuchAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'familienkochbuch',
    label: 'Familienkochbuch (JSON)',
    description:
      'Verlustfreies, unverschlüsseltes Familienkochbuch-Rezeptpaket (JSON inkl. Base64-Fotos und Erweiterungsfeldern) für direkte Konvertierung. Verschlüsselte .kochbuch-Archive werden über den bestehenden Backup-Service gelesen.',
    canImport: true,
    canExport: true,
    fileExtensions: ['.json', '.kochbuch'],
    supportedFields: [
      'title',
      'description',
      'media (main)',
      'servings',
      'prepTime',
      'cookTime',
      'ingredients (structured)',
      'steps',
      'categories',
      'isFavorite',
      'timestamps',
      'extensions',
    ],
    unsupportedFields: [
      'nutrition (nativ)',
      'cuisine (nativ)',
      'stepImages',
      'ratings (ausgeschlossen)',
      'allergies (ausgeschlossen)',
    ],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(file => {
      if (!file.name.toLowerCase().endsWith('.json')) return false;
      try {
        const parsed = safeJsonParse(decodeUtf8(file.bytes));
        if (!isPlainObject(parsed)) return false;
        return (
          parsed.format === FAMILIENKOCHBUCH_JSON_FORMAT ||
          parsed.format === UNIVERSAL_RECIPE_FORMAT ||
          (isPlainObject(parsed.data) && Array.isArray(parsed.data.recipes) && Array.isArray(parsed.data.recipeIngredients))
        );
      } catch {
        return false;
      }
    });
  },

  async importFiles(files: ConverterInputFile[]): Promise<ParseResult> {
    const collector = new MediaCollector();
    const issues: QualityIssue[] = [];
    const recipes: UniversalRecipe[] = [];

    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.json')) continue;
      let parsed: unknown;
      try {
        parsed = safeJsonParse(decodeUtf8(file.bytes));
      } catch {
        issues.push({
          code: 'parse-warning',
          severity: 'error',
          status: 'unsupported',
          fieldPath: file.path,
          message: `JSON-Datei konnte nicht gelesen werden: "${file.name}".`,
        });
        continue;
      }

      if (!isPlainObject(parsed)) continue;

      // 1) Direktes UniversalRecipeBundle-JSON (reine Rückkonvertierung!)
      if (parsed.format === UNIVERSAL_RECIPE_FORMAT && Array.isArray(parsed.recipes)) {
        const mediaList = Array.isArray(parsed.media) ? parsed.media : [];
        const mediaMap = new Map<string, string>();
        for (const rawMedia of mediaList) {
          if (!isPlainObject(rawMedia)) continue;
          const oldId = nonEmptyString(rawMedia.id) ?? createStableId('med');
          const mimeType = nonEmptyString(rawMedia.mimeType) ?? 'image/jpeg';
          const filenameHint = nonEmptyString(rawMedia.filenameHint);
          const dataBase64 = nonEmptyString(rawMedia.dataBase64);
          if (dataBase64) {
            const ref = await collector.addBase64(dataBase64, {
              filenameHint,
              declaredMimeType: mimeType,
              preferredId: oldId,
            });
            if (ref) mediaMap.set(oldId, ref.mediaId);
          } else if (isPlainObject(rawMedia.storage)) {
            if (rawMedia.storage.kind === 'external-url' && typeof rawMedia.storage.url === 'string') {
              const ref = collector.addExternalUrl(rawMedia.storage.url);
              if (ref) mediaMap.set(oldId, ref.mediaId);
            } else if (rawMedia.storage.kind === 'missing' && typeof rawMedia.storage.originalRef === 'string') {
              const ref = collector.addMissing(rawMedia.storage.originalRef);
              mediaMap.set(oldId, ref.mediaId);
            }
          }
        }

        for (const item of parsed.recipes) {
          if (!isPlainObject(item)) continue;
          const cloned = structuredClone(item) as unknown as UniversalRecipe;
          cloned.id = nonEmptyString(item.id) ?? createStableId('rec');
          cloned.mediaRefs = (cloned.mediaRefs ?? []).map(ref => ({
            ...ref,
            mediaId: mediaMap.get(ref.mediaId) ?? ref.mediaId,
          }));
          recipes.push(cloned);
        }
        continue;
      }

      // 2) Familienkochbuch-JSON-Export oder entschlüsseltes Backup-Payload
      const isPayload = isPlainObject(parsed.data) && Array.isArray(parsed.data.recipes);
      const dataObj = isPayload ? (parsed.data as Record<string, unknown>) : parsed;
      const rawRecipes = Array.isArray(dataObj.recipes) ? dataObj.recipes : [];
      const rawIngredients = Array.isArray(dataObj.recipeIngredients) ? dataObj.recipeIngredients : [];
      const rawSteps = Array.isArray(dataObj.recipeSteps) ? dataObj.recipeSteps : [];
      const rawCategories = Array.isArray(dataObj.recipeCategories) ? dataObj.recipeCategories : [];
      const rawMediaFiles = Array.isArray(parsed.mediaFiles)
        ? parsed.mediaFiles
        : Array.isArray(dataObj.mediaFiles)
          ? dataObj.mediaFiles
          : [];

      const categoryNameById = new Map<string, string>();
      for (const cat of rawCategories) {
        if (!isPlainObject(cat)) continue;
        const id = nonEmptyString(cat.id);
        const name = nonEmptyString(cat.name);
        if (id && name) categoryNameById.set(id, name);
      }

      const ingByRecipe = new Map<string, Record<string, unknown>[]>();
      for (const ing of rawIngredients) {
        if (!isPlainObject(ing) || typeof ing.recipe_id !== 'string') continue;
        const list = ingByRecipe.get(ing.recipe_id) ?? [];
        list.push(ing);
        ingByRecipe.set(ing.recipe_id, list);
      }

      const stepByRecipe = new Map<string, Record<string, unknown>[]>();
      for (const step of rawSteps) {
        if (!isPlainObject(step) || typeof step.recipe_id !== 'string') continue;
        const list = stepByRecipe.get(step.recipe_id) ?? [];
        list.push(step);
        stepByRecipe.set(step.recipe_id, list);
      }

      const mediaIdMap = new Map<string, string>();
      for (const m of rawMediaFiles) {
        if (!isPlainObject(m)) continue;
        const id = nonEmptyString(m.id);
        const b64 = nonEmptyString(m.dataBase64);
        const mimeType = nonEmptyString(m.mimeType) ?? 'image/jpeg';
        if (id && b64) {
          const ref = await collector.addBase64(b64, {
            declaredMimeType: mimeType,
            filenameHint: `${id}${mimeTypeToExtension(mimeType)}`,
            preferredId: id,
          });
          if (ref) mediaIdMap.set(id, ref.mediaId);
        }
      }

      for (const raw of rawRecipes) {
        if (!isPlainObject(raw)) continue;
        const id = nonEmptyString(raw.id) ?? createStableId('rec');
        const title = nonEmptyString(raw.name) ?? 'Unbenanntes Rezept';
        const description = typeof raw.description === 'string' ? raw.description : '';

        // Kategorien zusammenführen (IDs auflösen + Textfeld berücksichtigen)
        const categories: string[] = [];
        const addCat = (name: string | undefined) => {
          const clean = name?.trim();
          if (clean && !categories.includes(clean)) categories.push(clean);
        };
        if (Array.isArray(raw.category_ids)) {
          for (const cid of raw.category_ids) {
            if (typeof cid === 'string') addCat(categoryNameById.get(cid));
          }
        }
        if (typeof raw.category_id === 'string') {
          addCat(categoryNameById.get(raw.category_id));
        }
        if (typeof raw.category === 'string' && raw.category.trim()) {
          for (const part of raw.category.split(',')) addCat(part);
        }

        const recipeIngs = (ingByRecipe.get(id) ?? (Array.isArray(raw.ingredients) ? raw.ingredients.filter(isPlainObject) : []))
          .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
          .map((ing, idx) => {
            const qty =
              ing.quantity === null || ing.quantity === undefined || ing.quantity === ''
                ? null
                : Number(ing.quantity);
            const unit = typeof ing.unit === 'string' ? ing.unit.trim() : '';
            const name = typeof ing.name === 'string' ? ing.name.trim() : '';
            const rawParts = [qty !== null && Number.isFinite(qty) ? String(qty) : '', unit, name].filter(Boolean);
            return {
              id: nonEmptyString(ing.id) ?? createStableId('ing'),
              position: idx,
              rawText: rawParts.join(' '),
              name,
              quantity: qty !== null && Number.isFinite(qty) ? qty : null,
              unit,
            };
          });

        const rawRecipeSteps = stepByRecipe.get(id) ?? (Array.isArray(raw.steps) ? raw.steps : []);
        const recipeSteps = rawRecipeSteps
          .map((s, idx) => {
            if (typeof s === 'string') {
              return { id: createStableId('stp'), position: idx, text: s.trim() };
            }
            if (isPlainObject(s)) {
              return {
                id: nonEmptyString(s.id) ?? createStableId('stp'),
                position: Number(s.position ?? idx),
                text: String(s.instruction ?? s.text ?? '').trim(),
              };
            }
            return null;
          })
          .filter((s): s is NonNullable<typeof s> => Boolean(s && s.text))
          .sort((a, b) => a.position - b.position)
          .map((s, idx) => ({ ...s, position: idx }));

        const mediaRefs: UniversalRecipe['mediaRefs'] = [];
        const mainPhotoId = nonEmptyString(raw.main_photo_id);
        if (mainPhotoId) {
          const mappedId = mediaIdMap.get(mainPhotoId);
          if (mappedId) {
            mediaRefs.push({ mediaId: mappedId, role: 'main' });
          } else {
            mediaRefs.push(collector.addMissing(mainPhotoId, { recipeId: id, recipeTitle: title }));
          }
        }

        const existingExtensions = isPlainObject(raw.extensions)
          ? (structuredClone(raw.extensions) as Record<string, Record<string, unknown>>)
          : {};
        const unknown = extractUnknownFields(raw, KNOWN_RECIPE_KEYS);
        if (unknown) {
          existingExtensions.familienkochbuch_extra = unknown;
        }
        const kochbuchMeta: Record<string, unknown> = {};
        if (nonEmptyString(raw.category_id)) kochbuchMeta.category_id = raw.category_id;
        if (Array.isArray(raw.category_ids) && raw.category_ids.length > 0) {
          kochbuchMeta.category_ids = raw.category_ids;
        }
        if (Array.isArray(raw.suitable_meal_type_ids) && raw.suitable_meal_type_ids.length > 0) {
          kochbuchMeta.suitable_meal_type_ids = raw.suitable_meal_type_ids;
        }
        if (Object.keys(kochbuchMeta).length > 0) {
          existingExtensions.familienkochbuch = {
            ...(existingExtensions.familienkochbuch ?? {}),
            ...kochbuchMeta,
          };
        }

        const prepMins = Number(raw.preparation_minutes ?? 0);
        const cookMins = Number(raw.cooking_minutes ?? 0);

        recipes.push({
          id,
          externalIds: { familienkochbuch: id },
          title,
          description,
          yield: {
            servings: Number(raw.default_servings ?? 4) || 4,
            text: `${Number(raw.default_servings ?? 4) || 4} Portionen`,
          },
          times: {
            prep: prepMins > 0 ? { minutes: prepMins, raw: `${prepMins} min` } : undefined,
            cook: cookMins > 0 ? { minutes: cookMins, raw: `${cookMins} min` } : undefined,
          },
          categories,
          tags: [],
          cuisine: [],
          isFavorite: Number(raw.is_favorite ?? 0) === 1 || raw.is_favorite === true,
          ingredients: recipeIngs,
          steps: recipeSteps,
          mediaRefs,
          timestamps: {
            createdAt: nonEmptyString(raw.created_at),
            updatedAt: nonEmptyString(raw.updated_at),
            archivedAt: nonEmptyString(raw.archived_at),
          },
          extensions: Object.keys(existingExtensions).length > 0 ? existingExtensions : undefined,
        });
      }
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'familienkochbuch',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const now = new Date().toISOString();
    const mediaFiles: Array<{
      id: string;
      mimeType: string;
      dataBase64: string;
      filenameHint?: string;
    }> = [];
    const seenMedia = new Set<string>();
    const recipeIngredients: Array<Record<string, unknown>> = [];
    const recipeSteps: Array<Record<string, unknown>> = [];
    const recipesOut: Array<Record<string, unknown>> = [];
    const issues: QualityIssue[] = [];

    for (const recipe of bundle.recipes) {
      const mainMedia = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      let mainPhotoId: string | null = null;
      if (mainMedia && mainMedia.storage.kind === 'binary') {
        mainPhotoId = mainMedia.id;
        if (!seenMedia.has(mainMedia.id)) {
          seenMedia.add(mainMedia.id);
          mediaFiles.push({
            id: mainMedia.id,
            mimeType: mainMedia.mimeType,
            dataBase64: bytesToBase64(mainMedia.storage.bytes),
            filenameHint: mainMedia.filenameHint,
          });
        }
      }

      if (recipe.notes || recipe.source?.url || recipe.nutrition || recipe.cuisine.length > 0) {
        issues.push({
          code: 'unsupported-field',
          severity: 'info',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'extensions',
          message:
            'Zusatzfelder (z. B. Notizen, Quelle, Nährwerte, Küche) werden im JSON-Export unter "extensions" für spätere Rückkonvertierung bewahrt.',
        });
      }

      for (const [idx, ing] of recipe.ingredients.entries()) {
        recipeIngredients.push({
          id: ing.id,
          recipe_id: recipe.id,
          name: ing.name || ing.rawText,
          quantity: ing.quantity,
          unit: ing.unit,
          position: idx,
          pantry_link_mode: 'auto',
        });
      }

      for (const [idx, step] of recipe.steps.entries()) {
        recipeSteps.push({
          id: step.id,
          recipe_id: recipe.id,
          instruction: step.sectionTitle ? `${step.sectionTitle}: ${step.text}` : step.text,
          position: idx,
        });
      }

      const fkExt = recipe.extensions?.familienkochbuch ?? {};
      recipesOut.push({
        id: recipe.id,
        name: recipe.title,
        description: recipe.description,
        category: recipe.categories.join(', '),
        category_id: fkExt.category_id ?? null,
        category_ids: Array.isArray(fkExt.category_ids) ? fkExt.category_ids : [],
        suitable_meal_type_ids: Array.isArray(fkExt.suitable_meal_type_ids)
          ? fkExt.suitable_meal_type_ids
          : [],
        main_photo_id: mainPhotoId,
        default_servings: Math.max(1, Math.round(recipe.yield?.servings ?? 4)),
        preparation_minutes: Math.max(0, Math.round(recipe.times?.prep?.minutes ?? 0)),
        cooking_minutes: Math.max(0, Math.round(recipe.times?.cook?.minutes ?? 0)),
        is_favorite: Boolean(recipe.isFavorite),
        created_at: recipe.timestamps?.createdAt ?? now,
        updated_at: recipe.timestamps?.updatedAt ?? now,
        archived_at: recipe.timestamps?.archivedAt ?? null,
        extensions: recipe.extensions,
      });
    }

    const payload = {
      format: FAMILIENKOCHBUCH_JSON_FORMAT,
      formatVersion: 1,
      createdAt: now,
      sourceFormat: bundle.sourceFormat,
      data: {
        recipes: recipesOut,
        recipeIngredients,
        recipeSteps,
      },
      mediaFiles,
      universalExtensions: {
        tags: bundle.recipes.map(r => ({ recipeId: r.id, tags: r.tags, cuisine: r.cuisine, notes: r.notes, author: r.author, source: r.source, nutrition: r.nutrition, difficulty: r.difficulty, tools: r.tools })),
      },
    };

    return {
      output: {
        format: 'familienkochbuch',
        filename: 'familienkochbuch-rezepte.json',
        mimeType: 'application/json',
        bytes: encodeUtf8(JSON.stringify(payload, null, 2)),
        isArchive: false,
      },
      issues,
    };
  },
};
