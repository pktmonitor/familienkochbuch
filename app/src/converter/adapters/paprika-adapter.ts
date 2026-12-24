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
import { safeGunzip, safeGzip, safeZip } from '../archive';
import { parseDurationValue, parseServingsValue } from '../duration';
import { formatIngredientLine, parseIngredientBlock } from '../ingredient-helper';
import { MediaCollector, getMainBinaryMedia } from '../media-helper';
import {
  bytesToBase64,
  createStableId,
  decodeUtf8,
  deriveDeterministicId,
  encodeUtf8,
  extractUnknownFields,
  isGzipMagic,
  isPlainObject,
  isSafeHttpUrl,
  nonEmptyString,
  safeJsonParse,
  slugifyFilename,
} from '../utils';

const KNOWN_PAPRIKA_KEYS = new Set([
  'uid',
  'name',
  'description',
  'ingredients',
  'directions',
  'prep_time',
  'cook_time',
  'total_time',
  'servings',
  'source',
  'source_url',
  'categories',
  'difficulty',
  'notes',
  'nutritional_info',
  'on_favorites',
  'image_url',
  'photo_data',
  'photo',
  'created',
]);

async function parseSinglePaprikaJson(
  obj: Record<string, unknown>,
  collector: MediaCollector,
): Promise<UniversalRecipe> {
  const title = nonEmptyString(obj.name) ?? 'Unbenanntes Rezept';
  const rawUid = nonEmptyString(obj.uid) ?? title;
  const id = await deriveDeterministicId('paprika', rawUid);

  const ingredients =
    typeof obj.ingredients === 'string' ? parseIngredientBlock(obj.ingredients) : [];

  const steps: UniversalRecipe['steps'] = [];
  if (typeof obj.directions === 'string') {
    let currentSection: string | undefined;
    for (const rawLine of obj.directions.split(/\r?\n+/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^#{1,4}\s+/.test(trimmed)) {
        currentSection = trimmed.replace(/^#{1,4}\s+/, '').trim();
        continue;
      }
      steps.push({
        id: createStableId('stp'),
        position: steps.length,
        sectionTitle: currentSection,
        text: trimmed,
      });
    }
  }

  const mediaRefs: UniversalRecipe['mediaRefs'] = [];
  if (typeof obj.photo_data === 'string' && obj.photo_data.trim()) {
    const ref = await collector.addBase64(obj.photo_data, {
      recipeId: id,
      recipeTitle: title,
      filenameHint: nonEmptyString(obj.photo) ?? `${slugifyFilename(title)}.jpg`,
      role: 'main',
    });
    if (ref) mediaRefs.push(ref);
  } else if (typeof obj.image_url === 'string' && isSafeHttpUrl(obj.image_url)) {
    const ref = collector.addExternalUrl(obj.image_url, {
      recipeId: id,
      recipeTitle: title,
      role: 'main',
    });
    if (ref) mediaRefs.push(ref);
  }

  const categories = Array.isArray(obj.categories)
    ? obj.categories.map(c => String(c).trim()).filter(Boolean)
    : [];

  const extras = extractUnknownFields(obj, KNOWN_PAPRIKA_KEYS);

  return {
    id,
    externalIds: { paprika: rawUid },
    title,
    description: nonEmptyString(obj.description) ?? '',
    notes: nonEmptyString(obj.notes),
    source:
      nonEmptyString(obj.source) || nonEmptyString(obj.source_url)
        ? {
            name: nonEmptyString(obj.source),
            url: isSafeHttpUrl(nonEmptyString(obj.source_url)),
          }
        : undefined,
    yield: parseServingsValue(obj.servings),
    times: {
      prep: parseDurationValue(obj.prep_time),
      cook: parseDurationValue(obj.cook_time),
      total: parseDurationValue(obj.total_time),
    },
    categories,
    tags: [],
    cuisine: [],
    difficulty: nonEmptyString(obj.difficulty),
    isFavorite: Boolean(obj.on_favorites),
    ingredients,
    steps,
    nutrition: nonEmptyString(obj.nutritional_info)
      ? { raw: nonEmptyString(obj.nutritional_info) }
      : undefined,
    mediaRefs,
    timestamps: {
      createdAt: nonEmptyString(obj.created),
    },
    extensions: extras ? { paprika: extras } : undefined,
  };
}

export const paprikaAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'paprika',
    label: 'Paprika (.paprikarecipes)',
    description:
      'Paprika-Archive (.paprikarecipes = ZIP mit gzip-komprimierten .paprikarecipe-JSON-Dateien) sowie einzelne .paprikarecipe-Dateien inkl. photo_data.',
    canImport: true,
    canExport: true,
    fileExtensions: ['.paprikarecipes', '.paprikarecipe', '.zip', '.json'],
    supportedFields: [
      'title',
      'description',
      'photo_data (Base64)',
      'servings',
      'prepTime',
      'cookTime',
      'totalTime',
      'ingredients (Freitext)',
      'directions (Freitext)',
      'categories',
      'notes',
      'nutrition (Freitext)',
      'source',
      'source_url',
      'difficulty',
      'isFavorite',
      'unknown fields',
    ],
    unsupportedFields: ['tags (getrennt)', 'cuisine (getrennt)', 'structured steps'],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(f => {
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.paprikarecipes') || lower.endsWith('.paprikarecipe')) return true;
      if (lower.endsWith('.json')) {
        try {
          const parsed = safeJsonParse(decodeUtf8(f.bytes));
          return (
            isPlainObject(parsed) &&
            typeof parsed.name === 'string' &&
            typeof parsed.ingredients === 'string' &&
            typeof parsed.directions === 'string' &&
            ('prep_time' in parsed || 'cook_time' in parsed || 'photo_data' in parsed || 'source_url' in parsed)
          );
        } catch {
          return false;
        }
      }
      return false;
    });
  },

  async importFiles(files: ConverterInputFile[]): Promise<ParseResult> {
    const collector = new MediaCollector();
    const issues: QualityIssue[] = [];
    const recipes: UniversalRecipe[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      let rawJsonText: string | null = null;

      if (lower.endsWith('.paprikarecipe')) {
        try {
          const bytes = isGzipMagic(file.bytes) ? safeGunzip(file.bytes, file.name) : file.bytes;
          rawJsonText = decodeUtf8(bytes);
        } catch {
          issues.push({
            code: 'parse-warning',
            severity: 'error',
            status: 'unsupported',
            fieldPath: file.path,
            message: `Paprika-Eintrag konnte nicht entpackt werden: "${file.name}".`,
          });
          continue;
        }
      } else if (lower.endsWith('.json')) {
        rawJsonText = decodeUtf8(file.bytes);
      } else {
        continue;
      }

      try {
        const parsed = safeJsonParse(rawJsonText);
        if (isPlainObject(parsed)) {
          recipes.push(await parseSinglePaprikaJson(parsed, collector));
        }
      } catch {
        issues.push({
          code: 'parse-warning',
          severity: 'error',
          status: 'unsupported',
          fieldPath: file.path,
          message: `Paprika-JSON konnte nicht gelesen werden: "${file.name}".`,
        });
      }
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'paprika',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const entries: Record<string, Uint8Array> = {};
    const usedNames = new Set<string>();
    const issues: QualityIssue[] = [];

    for (const recipe of bundle.recipes) {
      const mainImg = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      const externalImg = recipe.mediaRefs
        .map(r => bundle.media.find(m => m.id === r.mediaId))
        .find(m => m?.storage.kind === 'external-url');

      let lastGroup: string | undefined;
      const ingredientLines: string[] = [];
      for (const ing of recipe.ingredients) {
        if (ing.group && ing.group !== lastGroup) {
          ingredientLines.push(`# ${ing.group}`);
          lastGroup = ing.group;
        }
        ingredientLines.push(ing.rawText || formatIngredientLine(ing));
      }

      let lastSection: string | undefined;
      const directionLines: string[] = [];
      for (const step of recipe.steps) {
        if (step.sectionTitle && step.sectionTitle !== lastSection) {
          directionLines.push(`# ${step.sectionTitle}`);
          lastSection = step.sectionTitle;
        }
        directionLines.push(step.text);
      }

      const paprikaObj: Record<string, unknown> = {
        uid: recipe.externalIds?.paprika ?? recipe.id.toUpperCase(),
        name: recipe.title,
        description: recipe.description,
        ingredients: ingredientLines.join('\n'),
        directions: directionLines.join('\n\n'),
        prep_time: recipe.times?.prep?.raw ?? (recipe.times?.prep?.minutes ? `${recipe.times.prep.minutes} min` : ''),
        cook_time: recipe.times?.cook?.raw ?? (recipe.times?.cook?.minutes ? `${recipe.times.cook.minutes} min` : ''),
        total_time: recipe.times?.total?.raw ?? (recipe.times?.total?.minutes ? `${recipe.times.total.minutes} min` : ''),
        servings: recipe.yield?.text ?? (recipe.yield?.servings ? `${recipe.yield.servings}` : ''),
        source: recipe.source?.name ?? recipe.author ?? '',
        source_url: recipe.source?.url ?? '',
        categories: [...new Set([...recipe.categories, ...recipe.tags])],
        difficulty: recipe.difficulty ?? '',
        notes: recipe.notes ?? '',
        nutritional_info:
          recipe.nutrition?.raw ??
          [
            recipe.nutrition?.calories ? `Kalorien: ${recipe.nutrition.calories}` : '',
            recipe.nutrition?.protein ? `Protein: ${recipe.nutrition.protein}` : '',
            recipe.nutrition?.fat ? `Fett: ${recipe.nutrition.fat}` : '',
            recipe.nutrition?.carbohydrates ? `Kohlenhydrate: ${recipe.nutrition.carbohydrates}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        on_favorites: Boolean(recipe.isFavorite),
        image_url:
          externalImg && externalImg.storage.kind === 'external-url' ? externalImg.storage.url : null,
        photo_data:
          mainImg && mainImg.storage.kind === 'binary' ? bytesToBase64(mainImg.storage.bytes) : null,
        created: recipe.timestamps?.createdAt ?? new Date().toISOString(),
      };

      const extras = recipe.extensions?.paprika;
      if (extras) {
        for (const [k, v] of Object.entries(extras)) {
          if (!(k in paprikaObj)) paprikaObj[k] = v;
        }
      }

      if (recipe.cuisine.length > 0) {
        issues.push({
          code: 'unsupported-field',
          severity: 'info',
          status: 'unsupported',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'cuisine',
          message: 'Paprika besitzt kein separates Küchenfeld; Küche wurde nicht separat exportiert.',
        });
      }

      let base = slugifyFilename(recipe.title);
      let n = 2;
      while (usedNames.has(base)) {
        base = `${slugifyFilename(recipe.title)}-${n++}`;
      }
      usedNames.add(base);
      entries[`${base}.paprikarecipe`] = safeGzip(encodeUtf8(JSON.stringify(paprikaObj)));
    }

    return {
      output: {
        format: 'paprika',
        filename: 'recipes.paprikarecipes',
        mimeType: 'application/zip',
        bytes: safeZip(entries),
        isArchive: true,
      },
      issues,
    };
  },
};
