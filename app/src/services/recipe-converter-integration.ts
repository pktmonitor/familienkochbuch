import {
  UNIVERSAL_RECIPE_FORMAT,
  UNIVERSAL_RECIPE_SCHEMA_VERSION,
  bytesToBase64,
  defaultConverterRegistry,
  getMainBinaryMedia,
  type ConversionPreviewReport,
  type ConverterExportOutput,
  type ConverterFormatId,
  type ConverterInputFile,
  type FormatCapabilities,
  type UniversalMediaAsset,
  type UniversalRecipe,
  type UniversalRecipeBundle,
} from '../converter';
import { createPlatformMediaBridge, type BackupMediaBridge } from './backup-service';
import { DatabaseService } from './database-service';
import { RecipeRepository } from './recipe-repository';
import { makeUuid } from './uuid';

export type UniversalDuplicateChoice = 'skip' | 'import-as-new';

export interface UniversalImportPreview {
  bundle: UniversalRecipeBundle;
  preview: ConversionPreviewReport;
  duplicateChoices: Record<string, UniversalDuplicateChoice>;
}

export interface UniversalImportApplyResult {
  importedCount: number;
  skippedCount: number;
  importedPhotosCount: number;
  failedPhotosCount: number;
}

export interface UniversalExportAppResult {
  output: ConverterExportOutput;
  preview: ConversionPreviewReport;
}

export class RecipeConverterAppService {
  private readonly database = DatabaseService.getInstance();
  private readonly recipeRepository = new RecipeRepository();
  private readonly mediaBridge: BackupMediaBridge;

  constructor(mediaBridge?: BackupMediaBridge) {
    this.mediaBridge = mediaBridge ?? createPlatformMediaBridge();
  }

  public getSupportedFormats(): FormatCapabilities[] {
    return defaultConverterRegistry.listCapabilities();
  }

  public async analyzeFiles(
    files: ConverterInputFile[],
    sourceFormat?: ConverterFormatId,
  ): Promise<UniversalImportPreview> {
    const existingRecipes = await this.recipeRepository.getAll();
    const candidates = existingRecipes.map(r => ({ id: r.id, title: r.name }));

    const { bundle, preview } = await defaultConverterRegistry.parseInputs(files, {
      sourceFormat,
      targetFormat: 'familienkochbuch',
      existingRecipes: candidates,
    });

    const duplicateChoices: Record<string, UniversalDuplicateChoice> = {};
    for (const dup of preview.duplicates) {
      if (dup.scope === 'existing-library') {
        duplicateChoices[dup.recipeId] = 'skip';
      }
    }

    return {
      bundle,
      preview,
      duplicateChoices,
    };
  }

  /**
   * Übernimmt nur nach ausdrücklicher Bestätigung des Nutzers Rezepte und Fotos
   * in die vorhandene SQLite-Datenbank und Medienverwaltung (keine parallele DB).
   */
  public async applyImport(
    importPreview: UniversalImportPreview,
    options: {
      duplicateChoices: Record<string, UniversalDuplicateChoice>;
      appendUnsupportedMetaToDescription?: boolean;
      selectedRecipeIds?: string[];
    },
  ): Promise<UniversalImportApplyResult> {
    const selectedSet = options.selectedRecipeIds
      ? new Set(options.selectedRecipeIds)
      : null;

    let importedCount = 0;
    let skippedCount = 0;
    let importedPhotosCount = 0;
    let failedPhotosCount = 0;

    for (const recipe of importPreview.bundle.recipes) {
      if (selectedSet && !selectedSet.has(recipe.id)) {
        skippedCount += 1;
        continue;
      }

      const dupChoice = options.duplicateChoices[recipe.id];
      if (dupChoice === 'skip') {
        skippedCount += 1;
        continue;
      }

      let description = recipe.description.trim();
      if (options.appendUnsupportedMetaToDescription) {
        const extraLines: string[] = [];
        if (recipe.notes?.trim()) extraLines.push(`Notizen:\n${recipe.notes.trim()}`);
        if (recipe.source?.name?.trim()) extraLines.push(`Quelle: ${recipe.source.name.trim()}`);
        if (recipe.author?.trim()) extraLines.push(`Autor: ${recipe.author.trim()}`);
        if (recipe.source?.url?.trim()) extraLines.push(`Original-URL: ${recipe.source.url.trim()}`);
        if (recipe.cuisine.length > 0) extraLines.push(`Küche: ${recipe.cuisine.join(', ')}`);
        if (recipe.tags.length > 0) extraLines.push(`Tags: ${recipe.tags.join(', ')}`);
        if (recipe.nutrition?.raw?.trim()) {
          extraLines.push(`Nährwerte:\n${recipe.nutrition.raw.trim()}`);
        } else if (recipe.nutrition?.calories) {
          extraLines.push(`Nährwerte: ${recipe.nutrition.calories}`);
        }
        if (extraLines.length > 0) {
          description = [description, extraLines.join('\n\n')].filter(Boolean).join('\n\n');
        }
      }

      let storedPhoto = null;
      const mainBinary = getMainBinaryMedia(recipe.mediaRefs, importPreview.bundle.media);
      if (mainBinary && mainBinary.storage.kind === 'binary') {
        try {
          const base64 = bytesToBase64(mainBinary.storage.bytes);
          storedPhoto = await this.mediaBridge.storeNewMedia(mainBinary.mimeType, base64);
          importedPhotosCount += 1;
        } catch {
          failedPhotosCount += 1;
        }
      }

      const createdId = await this.recipeRepository.create(
        {
          name: recipe.title.trim() || 'Importiertes Rezept',
          description,
          category: recipe.categories.join(', '),
          default_servings: Math.max(1, Math.round(recipe.yield?.servings ?? 4)),
          preparation_minutes: Math.max(0, Math.round(recipe.times?.prep?.minutes ?? 0)),
          cooking_minutes: Math.max(0, Math.round(recipe.times?.cook?.minutes ?? 0)),
          ingredients: recipe.ingredients.map(ing => {
            const baseName = (ing.name || ing.rawText).trim();
            const note = ing.note?.trim();
            return {
              id: makeUuid(),
              name: note && !baseName.includes(note) ? `${baseName}, ${note}` : baseName,
              quantity:
                ing.quantity !== null && Number.isFinite(ing.quantity) && ing.quantity > 0
                  ? ing.quantity
                  : null,
              unit: ing.unit.trim(),
            };
          }),
          steps: recipe.steps
            .map(s => (s.sectionTitle ? `${s.sectionTitle}: ${s.text}` : s.text).trim())
            .filter(Boolean),
        },
        storedPhoto,
      );

      if (recipe.isFavorite) {
        await this.recipeRepository.setFavorite(createdId, true);
      }

      importedCount += 1;
    }

    return {
      importedCount,
      skippedCount,
      importedPhotosCount,
      failedPhotosCount,
    };
  }

  /**
   * Lädt ausgewählte (oder alle) Rezepte inkl. Fotos aus der bestehenden
   * Datenbank & Medienverwaltung und exportiert sie im gewählten Zielformat.
   */
  public async exportFromApp(
    recipeIds: string[],
    targetFormat: ConverterFormatId,
  ): Promise<UniversalExportAppResult> {
    const db = await this.database.getDatabase();
    const allIds =
      recipeIds.length > 0
        ? [...new Set(recipeIds)]
        : (await this.recipeRepository.getAll()).map(r => r.id);

    if (allIds.length === 0) {
      throw new Error('Keine Rezepte für den Export ausgewählt.');
    }

    const catRes = await db.query('SELECT id, name FROM recipe_categories;');
    const categoryNames = new Map<string, string>(
      ((catRes.values ?? []) as Array<{ id: string; name: string }>).map(row => [row.id, row.name]),
    );

    const recipes: UniversalRecipe[] = [];
    const media: UniversalMediaAsset[] = [];

    for (const id of allIds) {
      const full = await this.recipeRepository.getById(id);
      if (!full) continue;

      const categories: string[] = [];
      for (const cid of full.category_ids ?? []) {
        const name = categoryNames.get(cid);
        if (name && !categories.includes(name)) categories.push(name);
      }
      if (categories.length === 0 && full.category.trim()) {
        for (const part of full.category.split(',')) {
          const clean = part.trim();
          if (clean && !categories.includes(clean)) categories.push(clean);
        }
      }

      const mediaRefs: UniversalRecipe['mediaRefs'] = [];
      if (full.main_photo_id) {
        try {
          const rawMedia = await this.mediaBridge.readMedia(full.main_photo_id);
          if (rawMedia) {
            const binary = base64ToUint8(rawMedia.base64Data);
            media.push({
              id: full.main_photo_id,
              mimeType: rawMedia.mimeType,
              byteSize: binary.byteLength,
              filenameHint: `${full.main_photo_id}.${rawMedia.mimeType === 'image/png' ? 'png' : rawMedia.mimeType === 'image/webp' ? 'webp' : 'jpg'}`,
              storage: {
                kind: 'binary',
                bytes: binary,
              },
            });
            mediaRefs.push({ mediaId: full.main_photo_id, role: 'main' });
          }
        } catch {
          media.push({
            id: full.main_photo_id,
            mimeType: 'application/octet-stream',
            storage: { kind: 'missing', originalRef: full.main_photo_id },
          });
          mediaRefs.push({ mediaId: full.main_photo_id, role: 'main' });
        }
      }

      recipes.push({
        id: full.id,
        externalIds: { familienkochbuch: full.id },
        title: full.name,
        description: full.description,
        yield: { servings: full.default_servings, text: `${full.default_servings} Portionen` },
        times: {
          prep: full.preparation_minutes > 0 ? { minutes: full.preparation_minutes, raw: `${full.preparation_minutes} min` } : undefined,
          cook: full.cooking_minutes > 0 ? { minutes: full.cooking_minutes, raw: `${full.cooking_minutes} min` } : undefined,
        },
        categories,
        tags: [],
        cuisine: [],
        isFavorite: full.is_favorite,
        ingredients: full.ingredients.map((ing, idx) => ({
          id: ing.id ?? makeUuid(),
          position: idx,
          rawText: [ing.quantity ?? '', ing.unit, ing.name].filter(v => String(v).trim() !== '').join(' '),
          name: ing.name,
          quantity: ing.quantity,
          unit: ing.unit,
        })),
        steps: full.steps.map((s, idx) => ({
          id: makeUuid(),
          position: idx,
          text: String(s),
        })),
        mediaRefs,
        timestamps: {
          createdAt: full.created_at,
          updatedAt: full.updated_at,
          archivedAt: full.archived_at ?? undefined,
        },
        extensions: {
          familienkochbuch: {
            category_id: full.category_id ?? null,
            category_ids: full.category_ids ?? [],
            suitable_meal_type_ids: full.suitable_meal_type_ids ?? [],
          },
        },
      });
    }

    const bundle: UniversalRecipeBundle = {
      format: UNIVERSAL_RECIPE_FORMAT,
      schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      sourceFormat: 'familienkochbuch',
      recipes,
      media,
    };

    const { output, preview } = await defaultConverterRegistry.exportBundle(bundle, targetFormat);
    return { output, preview };
  }
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
