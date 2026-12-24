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
import { MediaCollector } from '../media-helper';
import {
  decodeUtf8,
  encodeUtf8,
  getDirectoryPath,
  isPlainObject,
  safeJsonParse,
} from '../utils';
import {
  extractRecipeNodesFromJsonLd,
  mapSchemaOrgNodeToUniversalRecipe,
  mapUniversalRecipeToSchemaOrg,
} from './schema-org-adapter';

export const recipesageAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'recipesage',
    label: 'RecipeSage (JSON-LD)',
    description:
      'RecipeSage JSON-LD-Export ({ recipes: [...] } oder Array von Schema.org-Rezeptobjekten inkl. Labels/Notizen/URLs).',
    canImport: true,
    canExport: true,
    fileExtensions: ['.json', '.jsonld'],
    supportedFields: [
      'title',
      'description',
      'image (URL)',
      'servings',
      'prepTime',
      'cookTime',
      'totalTime',
      'ingredients',
      'steps',
      'categories',
      'tags (keywords / labels)',
      'notes (comment)',
      'url',
    ],
    unsupportedFields: ['embedded binary images (Standardexport nutzt URLs)'],
    supportsEmbeddedImages: false,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(f => {
      if (!f.name.toLowerCase().endsWith('.json') && !f.name.toLowerCase().endsWith('.jsonld')) {
        return false;
      }
      try {
        const parsed = safeJsonParse(decodeUtf8(f.bytes));
        return isPlainObject(parsed) && Array.isArray(parsed.recipes) && (
          parsed.recipes.some(r => isPlainObject(r) && String(r['@type'] ?? '').toLowerCase() === 'recipe') ||
          String(parsed.generator ?? '').toLowerCase().includes('recipesage')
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
      if (!file.name.toLowerCase().endsWith('.json') && !file.name.toLowerCase().endsWith('.jsonld')) {
        continue;
      }
      let parsed: unknown;
      try {
        parsed = safeJsonParse(decodeUtf8(file.bytes));
      } catch {
        issues.push({
          code: 'parse-warning',
          severity: 'error',
          status: 'unsupported',
          fieldPath: file.path,
          message: `RecipeSage-JSON konnte nicht gelesen werden: "${file.name}".`,
        });
        continue;
      }

      const rawNodes =
        isPlainObject(parsed) && Array.isArray(parsed.recipes)
          ? parsed.recipes.flatMap(r => extractRecipeNodesFromJsonLd(r))
          : extractRecipeNodesFromJsonLd(parsed);

      const dir = getDirectoryPath(file.path);
      for (const node of rawNodes) {
        const mapped = await mapSchemaOrgNodeToUniversalRecipe(node, {
          sourceFormat: 'recipesage',
          allFiles: files,
          recipeDir: dir,
          collector,
        });
        // RecipeSage speichert Notizen oft in "comment"
        if (Array.isArray(node.comment)) {
          const noteTexts = node.comment
            .map(c => (typeof c === 'string' ? c.trim() : isPlainObject(c) && typeof c.text === 'string' ? c.text.trim() : ''))
            .filter(Boolean);
          if (noteTexts.length > 0) mapped.notes = noteTexts.join('\n\n');
        }
        recipes.push(mapped);
      }
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'recipesage',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const issues: QualityIssue[] = [];
    const recipesOut = bundle.recipes.map(recipe => {
      const externalImg = recipe.mediaRefs
        .map(r => bundle.media.find(m => m.id === r.mediaId))
        .find(m => m?.storage.kind === 'external-url');
      const imageUrl =
        externalImg && externalImg.storage.kind === 'external-url'
          ? externalImg.storage.url
          : undefined;
      if (!imageUrl && recipe.mediaRefs.length > 0) {
        issues.push({
          code: 'unsupported-field',
          severity: 'warning',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'media',
          message: 'RecipeSage-JSON-LD speichert keine eingebetteten Binärbilder.',
        });
      }
      const node = mapUniversalRecipeToSchemaOrg(recipe, imageUrl);
      if (recipe.notes) {
        node.comment = [{ '@type': 'Comment', text: recipe.notes }];
      }
      return node;
    });

    const payload = {
      generator: 'Universal Recipe Converter (RecipeSage JSON-LD compatible)',
      recipes: recipesOut,
    };

    return {
      output: {
        format: 'recipesage',
        filename: 'recipesage-export.json',
        mimeType: 'application/json',
        bytes: encodeUtf8(JSON.stringify(payload, null, 2)),
        isArchive: false,
      },
      issues,
    };
  },
};
