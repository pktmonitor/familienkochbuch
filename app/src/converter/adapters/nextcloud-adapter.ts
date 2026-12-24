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
import { safeZip } from '../archive';
import { MediaCollector, getMainBinaryMedia } from '../media-helper';
import {
  decodeUtf8,
  encodeUtf8,
  getDirectoryPath,
  mimeTypeToExtension,
  safeJsonParse,
  slugifyFilename,
} from '../utils';
import {
  extractRecipeNodesFromJsonLd,
  mapSchemaOrgNodeToUniversalRecipe,
  mapUniversalRecipeToSchemaOrg,
} from './schema-org-adapter';

export const nextcloudAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'nextcloud',
    label: 'Nextcloud Cookbook',
    description:
      'Ordnerbasiertes Schema.org-JSON-LD-Archiv (Recipes/<Rezept>/recipe.json + full.jpg) oder einzelne recipe.json.',
    canImport: true,
    canExport: true,
    fileExtensions: ['.zip', '.json'],
    supportedFields: [
      'title',
      'description',
      'image (full.jpg)',
      'servings',
      'prepTime',
      'cookTime',
      'totalTime',
      'ingredients',
      'steps',
      'categories',
      'tags',
      'cuisine',
      'nutrition',
      'author',
      'url',
    ],
    unsupportedFields: ['notes (kein Standardfeld)', 'isFavorite'],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(f => f.name.toLowerCase() === 'recipe.json');
  },

  async importFiles(files: ConverterInputFile[]): Promise<ParseResult> {
    const collector = new MediaCollector();
    const issues: QualityIssue[] = [];
    const recipes: UniversalRecipe[] = [];

    for (const file of files) {
      if (file.name.toLowerCase() !== 'recipe.json') continue;
      let parsed: unknown;
      try {
        parsed = safeJsonParse(decodeUtf8(file.bytes));
      } catch {
        issues.push({
          code: 'parse-warning',
          severity: 'error',
          status: 'unsupported',
          fieldPath: file.path,
          message: `Nextcloud recipe.json konnte nicht gelesen werden: "${file.path}".`,
        });
        continue;
      }

      const nodes = extractRecipeNodesFromJsonLd(parsed);
      const dir = getDirectoryPath(file.path);

      for (const node of nodes) {
        // Nextcloud speichert Hauptbild standardmäßig als full.jpg im selben Ordner
        const nodeWithFallback = { ...node };
        if (!nodeWithFallback.image) {
          const siblingFull = files.find(
            f =>
              getDirectoryPath(f.path).toLowerCase() === dir.toLowerCase() &&
              /^full\.(jpe?g|png|webp)$/i.test(f.name),
          );
          if (siblingFull) {
            nodeWithFallback.image = siblingFull.name;
          }
        }
        recipes.push(
          await mapSchemaOrgNodeToUniversalRecipe(nodeWithFallback, {
            sourceFormat: 'nextcloud',
            allFiles: files,
            recipeDir: dir,
            collector,
          }),
        );
      }
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'nextcloud',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const entries: Record<string, Uint8Array> = {};
    const usedFolders = new Set<string>();
    const issues: QualityIssue[] = [];

    for (const recipe of bundle.recipes) {
      let folder = slugifyFilename(recipe.title);
      let n = 2;
      while (usedFolders.has(folder)) {
        folder = `${slugifyFilename(recipe.title)}-${n++}`;
      }
      usedFolders.add(folder);

      const mainImg = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      let imageName: string | undefined;
      if (mainImg && mainImg.storage.kind === 'binary') {
        const ext = mimeTypeToExtension(mainImg.mimeType);
        imageName = `full${ext}`;
        entries[`Recipes/${folder}/${imageName}`] = mainImg.storage.bytes;
      }

      const jsonLd = mapUniversalRecipeToSchemaOrg(recipe, imageName);
      entries[`Recipes/${folder}/recipe.json`] = encodeUtf8(JSON.stringify(jsonLd, null, 2));
    }

    return {
      output: {
        format: 'nextcloud',
        filename: 'nextcloud-cookbook.zip',
        mimeType: 'application/zip',
        bytes: safeZip(entries),
        isArchive: true,
      },
      issues,
    };
  },
};
