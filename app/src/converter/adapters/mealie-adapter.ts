import type {
  ConverterInputFile,
  ExportResult,
  FormatCapabilities,
  ParseResult,
  QualityIssue,
  RecipeFormatAdapter,
  UniversalIngredient,
  UniversalRecipe,
  UniversalRecipeBundle,
  UniversalStep,
} from '../types';
import {
  UNIVERSAL_RECIPE_FORMAT,
  UNIVERSAL_RECIPE_SCHEMA_VERSION,
} from '../types';
import { safeZip } from '../archive';
import { formatIsoDuration, parseDurationValue, parseServingsValue } from '../duration';
import { formatIngredientLine, parseUniversalIngredientLine } from '../ingredient-helper';
import { MediaCollector, findImageFileByRef, getMainBinaryMedia } from '../media-helper';
import {
  createStableId,
  decodeUtf8,
  deriveDeterministicId,
  encodeUtf8,
  extractUnknownFields,
  getDirectoryPath,
  isPlainObject,
  isSafeHttpUrl,
  mimeTypeToExtension,
  nonEmptyString,
  safeJsonParse,
  slugifyFilename,
} from '../utils';

const KNOWN_MEALIE_KEYS = new Set([
  'id',
  'slug',
  'name',
  'description',
  'image',
  'recipeServings',
  'recipeYield',
  'prepTime',
  'cookTime',
  'performTime',
  'totalTime',
  'recipeCategory',
  'tags',
  'tools',
  'recipeIngredient',
  'recipeInstructions',
  'nutrition',
  'notes',
  'orgURL',
  'dateAdded',
  'dateUpdated',
]);

function extractNameList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  for (const item of val) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim());
    else if (isPlainObject(item) && typeof item.name === 'string' && item.name.trim()) {
      out.push(item.name.trim());
    }
  }
  return out;
}

async function mapMealieRecipe(
  raw: Record<string, unknown>,
  options: { allFiles: ConverterInputFile[]; recipeDir: string; collector: MediaCollector },
): Promise<UniversalRecipe> {
  const title = nonEmptyString(raw.name) ?? 'Unbenanntes Rezept';
  const rawKey = nonEmptyString(raw.id) ?? nonEmptyString(raw.slug) ?? title;
  const id = await deriveDeterministicId('mealie', rawKey);

  const ingredients: UniversalIngredient[] = [];
  if (Array.isArray(raw.recipeIngredient)) {
    for (const item of raw.recipeIngredient) {
      if (typeof item === 'string') {
        const parsed = parseUniversalIngredientLine(item, ingredients.length);
        if (parsed) ingredients.push(parsed);
        continue;
      }
      if (!isPlainObject(item)) continue;
      const qty =
        item.quantity === null || item.quantity === undefined || item.quantity === ''
          ? null
          : Number(item.quantity);
      const unit = isPlainObject(item.unit)
        ? nonEmptyString(item.unit.name) ?? ''
        : nonEmptyString(item.unit) ?? '';
      const food = isPlainObject(item.food)
        ? nonEmptyString(item.food.name) ?? ''
        : nonEmptyString(item.food) ?? '';
      const note = nonEmptyString(item.note);
      const display = nonEmptyString(item.display) ?? nonEmptyString(item.originalText);
      const group = nonEmptyString(item.title);
      const name = food || note || display || '';
      if (!name) continue;
      ingredients.push({
        id: nonEmptyString(item.referenceId) ?? createStableId('ing'),
        position: ingredients.length,
        rawText:
          display ??
          [qty !== null && Number.isFinite(qty) ? String(qty) : '', unit, food, note]
            .filter(Boolean)
            .join(' '),
        name,
        quantity: qty !== null && Number.isFinite(qty) ? qty : null,
        unit,
        note: food && note ? note : undefined,
        group,
      });
    }
  }

  const steps: UniversalStep[] = [];
  if (Array.isArray(raw.recipeInstructions)) {
    for (const item of raw.recipeInstructions) {
      if (typeof item === 'string' && item.trim()) {
        steps.push({ id: createStableId('stp'), position: steps.length, text: item.trim() });
        continue;
      }
      if (!isPlainObject(item)) continue;
      const text = nonEmptyString(item.text);
      if (!text) continue;
      steps.push({
        id: nonEmptyString(item.id) ?? createStableId('stp'),
        position: steps.length,
        sectionTitle: nonEmptyString(item.title),
        text,
      });
    }
  }

  const notesArr: string[] = [];
  if (Array.isArray(raw.notes)) {
    for (const n of raw.notes) {
      if (isPlainObject(n)) {
        const titlePart = nonEmptyString(n.title);
        const textPart = nonEmptyString(n.text);
        if (titlePart && textPart) notesArr.push(`${titlePart}: ${textPart}`);
        else if (textPart) notesArr.push(textPart);
      } else if (typeof n === 'string' && n.trim()) {
        notesArr.push(n.trim());
      }
    }
  }

  const mediaRefs: UniversalRecipe['mediaRefs'] = [];
  const slug = nonEmptyString(raw.slug) ?? slugifyFilename(title);
  const rawId = nonEmptyString(raw.id);
  const imageCandidates = [
    ...(typeof raw.image === 'string' && raw.image.trim() ? [raw.image.trim()] : []),
    `${slug}.webp`,
    `${slug}.jpg`,
    `${slug}.png`,
    'original.webp',
    'original.jpg',
    'min-original.webp',
    ...(rawId ? [`data/recipes/${rawId}/images/original.webp`, `data/recipes/${rawId}/images/original.jpg`] : []),
  ];
  for (const candidate of imageCandidates) {
    const found = findImageFileByRef(options.allFiles, candidate, options.recipeDir);
    if (found) {
      const ref = await options.collector.addBinary(found.bytes, {
        filenameHint: found.name,
        recipeId: id,
        recipeTitle: title,
        role: 'main',
      });
      if (ref) mediaRefs.push(ref);
      break;
    }
  }

  const nutritionRaw = isPlainObject(raw.nutrition) ? raw.nutrition : undefined;
  const extras = extractUnknownFields(raw, KNOWN_MEALIE_KEYS);

  return {
    id,
    externalIds: { mealie: rawKey },
    title,
    description: nonEmptyString(raw.description) ?? '',
    notes: notesArr.length > 0 ? notesArr.join('\n\n') : undefined,
    source: nonEmptyString(raw.orgURL) ? { url: isSafeHttpUrl(nonEmptyString(raw.orgURL)) } : undefined,
    yield: parseServingsValue(raw.recipeServings ?? raw.recipeYield),
    times: {
      prep: parseDurationValue(raw.prepTime),
      cook: parseDurationValue(raw.performTime ?? raw.cookTime),
      total: parseDurationValue(raw.totalTime),
    },
    categories: extractNameList(raw.recipeCategory),
    tags: extractNameList(raw.tags),
    cuisine: [],
    tools: extractNameList(raw.tools),
    ingredients,
    steps,
    nutrition: nutritionRaw
      ? {
          calories: nonEmptyString(nutritionRaw.calories),
          protein: nonEmptyString(nutritionRaw.proteinContent),
          fat: nonEmptyString(nutritionRaw.fatContent),
          saturatedFat: nonEmptyString(nutritionRaw.saturatedFatContent),
          carbohydrates: nonEmptyString(nutritionRaw.carbohydrateContent),
          fiber: nonEmptyString(nutritionRaw.fiberContent),
          sugar: nonEmptyString(nutritionRaw.sugarContent),
          sodium: nonEmptyString(nutritionRaw.sodiumContent),
        }
      : undefined,
    mediaRefs,
    timestamps: {
      createdAt: nonEmptyString(raw.dateAdded),
      updatedAt: nonEmptyString(raw.dateUpdated),
    },
    extensions: extras ? { mealie: extras } : undefined,
  };
}

function isMealieRecipeObject(obj: unknown): obj is Record<string, unknown> {
  if (!isPlainObject(obj)) return false;
  return (
    typeof obj.name === 'string' &&
    ('orgURL' in obj || 'recipeServings' in obj || 'performTime' in obj || 'recipeCategory' in obj) &&
    (Array.isArray(obj.recipeIngredient) || Array.isArray(obj.recipeInstructions))
  );
}

export const mealieAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'mealie',
    label: 'Mealie (ZIP / JSON)',
    description:
      'Mealie-Backups (database.json + data/) sowie Rezeptexporte (recipes/<slug>/<slug>.json + Bilder) und einzelne Mealie-Rezept-JSON-Dateien.',
    canImport: true,
    canExport: true,
    fileExtensions: ['.zip', '.json'],
    supportedFields: [
      'title',
      'description',
      'images',
      'servings',
      'prepTime',
      'cookTime',
      'totalTime',
      'ingredients (structured + groups)',
      'steps (with section titles)',
      'categories',
      'tags',
      'tools',
      'nutrition',
      'notes',
      'orgURL',
      'unknown fields',
    ],
    unsupportedFields: ['cuisine (nativ)', 'isFavorite'],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(file => {
      const lower = file.path.toLowerCase();
      if (lower.endsWith('database.json')) {
        try {
          const parsed = safeJsonParse(decodeUtf8(file.bytes));
          return isPlainObject(parsed) && Array.isArray(parsed.recipes);
        } catch {
          return false;
        }
      }
      if (!lower.endsWith('.json')) return false;
      try {
        const parsed = safeJsonParse(decodeUtf8(file.bytes));
        return isMealieRecipeObject(parsed);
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
          message: `Mealie-JSON konnte nicht gelesen werden: "${file.path}".`,
        });
        continue;
      }

      if (isPlainObject(parsed) && Array.isArray(parsed.recipes)) {
        for (const item of parsed.recipes) {
          if (isPlainObject(item)) {
            recipes.push(
              await mapMealieRecipe(item, {
                allFiles: files,
                recipeDir: getDirectoryPath(file.path),
                collector,
              }),
            );
          }
        }
        continue;
      }

      if (isMealieRecipeObject(parsed)) {
        recipes.push(
          await mapMealieRecipe(parsed, {
            allFiles: files,
            recipeDir: getDirectoryPath(file.path),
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
        sourceFormat: 'mealie',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const entries: Record<string, Uint8Array> = {};
    const usedSlugs = new Set<string>();
    const issues: QualityIssue[] = [];

    for (const recipe of bundle.recipes) {
      let slug = slugifyFilename(recipe.title);
      let n = 2;
      while (usedSlugs.has(slug)) {
        slug = `${slugifyFilename(recipe.title)}-${n++}`;
      }
      usedSlugs.add(slug);

      const mainImg = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      let imageField = '';
      if (mainImg && mainImg.storage.kind === 'binary') {
        const ext = mimeTypeToExtension(mainImg.mimeType);
        imageField = `${slug}${ext}`;
        entries[`recipes/${slug}/${imageField}`] = mainImg.storage.bytes;
      }

      const mealieObj: Record<string, unknown> = {
        id: recipe.externalIds?.mealie ?? recipe.id,
        slug,
        name: recipe.title,
        description: recipe.description,
        image: imageField,
        recipeServings: recipe.yield?.servings ?? 4,
        recipeYield: recipe.yield?.text ?? `${recipe.yield?.servings ?? 4} Portionen`,
        prepTime: formatIsoDuration(recipe.times?.prep) ?? null,
        performTime: formatIsoDuration(recipe.times?.cook) ?? null,
        totalTime: formatIsoDuration(recipe.times?.total) ?? null,
        recipeCategory: recipe.categories.map(name => ({ name, slug: slugifyFilename(name) })),
        tags: recipe.tags.map(name => ({ name, slug: slugifyFilename(name) })),
        tools: (recipe.tools ?? []).map(name => ({ name, slug: slugifyFilename(name) })),
        orgURL: recipe.source?.url ?? null,
        notes: recipe.notes ? [{ title: 'Notizen', text: recipe.notes }] : [],
        recipeIngredient: recipe.ingredients.map(ing => ({
          quantity: ing.quantity,
          unit: ing.unit ? { name: ing.unit } : null,
          food: ing.name ? { name: ing.name } : null,
          note: ing.note ?? '',
          display: ing.rawText || formatIngredientLine(ing),
          title: ing.group ?? null,
          referenceId: ing.id,
        })),
        recipeInstructions: recipe.steps.map(step => ({
          id: step.id,
          title: step.sectionTitle ?? '',
          text: step.text,
        })),
        nutrition: recipe.nutrition
          ? {
              calories: recipe.nutrition.calories ?? null,
              proteinContent: recipe.nutrition.protein ?? null,
              fatContent: recipe.nutrition.fat ?? null,
              saturatedFatContent: recipe.nutrition.saturatedFat ?? null,
              carbohydrateContent: recipe.nutrition.carbohydrates ?? null,
              fiberContent: recipe.nutrition.fiber ?? null,
              sugarContent: recipe.nutrition.sugar ?? null,
              sodiumContent: recipe.nutrition.sodium ?? null,
            }
          : {},
        dateAdded: recipe.timestamps?.createdAt ?? new Date().toISOString(),
        dateUpdated: recipe.timestamps?.updatedAt ?? new Date().toISOString(),
      };

      const extras = recipe.extensions?.mealie;
      if (extras) {
        for (const [k, v] of Object.entries(extras)) {
          if (!(k in mealieObj)) mealieObj[k] = v;
        }
      }

      entries[`recipes/${slug}/${slug}.json`] = encodeUtf8(JSON.stringify(mealieObj, null, 2));
    }

    return {
      output: {
        format: 'mealie',
        filename: 'mealie-recipes.zip',
        mimeType: 'application/zip',
        bytes: safeZip(entries),
        isArchive: true,
      },
      issues,
    };
  },
};
