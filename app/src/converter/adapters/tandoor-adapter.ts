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
import { safeUnzip, safeZip } from '../archive';
import { parseServingsValue } from '../duration';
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
  isZipMagic,
  mimeTypeToExtension,
  nonEmptyString,
  safeJsonParse,
  slugifyFilename,
} from '../utils';

const KNOWN_TANDOOR_KEYS = new Set([
  'id',
  'name',
  'description',
  'servings',
  'servings_text',
  'working_time',
  'waiting_time',
  'source_url',
  'keywords',
  'steps',
  'nutrition',
  'image',
  'created_at',
  'updated_at',
]);

async function mapTandoorRecipe(
  raw: Record<string, unknown>,
  options: { allFiles: ConverterInputFile[]; recipeDir: string; collector: MediaCollector },
): Promise<UniversalRecipe> {
  const title = nonEmptyString(raw.name) ?? 'Unbenanntes Rezept';
  const rawKey = raw.id !== undefined ? String(raw.id) : title;
  const id = await deriveDeterministicId('tandoor', rawKey);

  const ingredients: UniversalIngredient[] = [];
  const steps: UniversalStep[] = [];

  if (Array.isArray(raw.steps)) {
    for (const s of raw.steps) {
      if (!isPlainObject(s)) continue;
      const stepName = nonEmptyString(s.name);
      const instruction = nonEmptyString(s.instruction) ?? '';
      const stepIngredientPositions: number[] = [];

      if (Array.isArray(s.ingredients)) {
        for (const ing of s.ingredients) {
          if (!isPlainObject(ing)) continue;
          const amount =
            ing.amount === null || ing.amount === undefined || ing.amount === ''
              ? null
              : Number(ing.amount);
          const unit = isPlainObject(ing.unit) ? nonEmptyString(ing.unit.name) ?? '' : '';
          const food = isPlainObject(ing.food) ? nonEmptyString(ing.food.name) ?? '' : '';
          const note = nonEmptyString(ing.note);
          if (!food && !note) continue;
          const pos = ingredients.length;
          stepIngredientPositions.push(pos);
          ingredients.push({
            id: createStableId('ing'),
            position: pos,
            rawText: [amount !== null && Number.isFinite(amount) && amount > 0 ? String(amount) : '', unit, food, note]
              .filter(Boolean)
              .join(' '),
            name: food || note || '',
            quantity: amount !== null && Number.isFinite(amount) && amount > 0 ? amount : null,
            unit,
            note: food && note ? note : undefined,
            group: stepName,
          });
        }
      }

      if (instruction) {
        const timeVal = Number(s.time ?? 0);
        steps.push({
          id: createStableId('stp'),
          position: steps.length,
          sectionTitle: stepName,
          text: instruction,
          durationSeconds: Number.isFinite(timeVal) && timeVal > 0 ? Math.round(timeVal * 60) : undefined,
          ingredientPositions: stepIngredientPositions.length > 0 ? stepIngredientPositions : undefined,
        });
      }
    }
  }

  const keywords: string[] = [];
  if (Array.isArray(raw.keywords)) {
    for (const kw of raw.keywords) {
      if (isPlainObject(kw) && typeof kw.name === 'string' && kw.name.trim()) {
        keywords.push(kw.name.trim());
      } else if (typeof kw === 'string' && kw.trim()) {
        keywords.push(kw.trim());
      }
    }
  }

  const mediaRefs: UniversalRecipe['mediaRefs'] = [];
  const imageCandidates = [
    ...(typeof raw.image === 'string' && raw.image.trim() ? [raw.image.trim()] : []),
    'image.jpg',
    'image.png',
    'image.webp',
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

  const workingTime = Number(raw.working_time ?? 0);
  const waitingTime = Number(raw.waiting_time ?? 0);
  const nutritionObj = isPlainObject(raw.nutrition) ? raw.nutrition : undefined;
  const extras = extractUnknownFields(raw, KNOWN_TANDOOR_KEYS);

  return {
    id,
    externalIds: { tandoor: rawKey },
    title,
    description: nonEmptyString(raw.description) ?? '',
    source: nonEmptyString(raw.source_url) ? { url: isSafeHttpUrl(nonEmptyString(raw.source_url)) } : undefined,
    yield: parseServingsValue(raw.servings_text ?? raw.servings),
    times: {
      prep: Number.isFinite(workingTime) && workingTime > 0 ? { minutes: workingTime, raw: `${workingTime} min` } : undefined,
      cook: Number.isFinite(waitingTime) && waitingTime > 0 ? { minutes: waitingTime, raw: `${waitingTime} min` } : undefined,
    },
    categories: [],
    tags: keywords,
    cuisine: [],
    ingredients,
    steps,
    nutrition: nutritionObj
      ? {
          calories: nutritionObj.calories !== undefined ? `${nutritionObj.calories} kcal` : undefined,
          carbohydrates: nutritionObj.carbohydrates !== undefined ? `${nutritionObj.carbohydrates} g` : undefined,
          fat: nutritionObj.fats !== undefined ? `${nutritionObj.fats} g` : undefined,
          protein: nutritionObj.proteins !== undefined ? `${nutritionObj.proteins} g` : undefined,
        }
      : undefined,
    mediaRefs,
    timestamps: {
      createdAt: nonEmptyString(raw.created_at),
      updatedAt: nonEmptyString(raw.updated_at),
    },
    extensions: extras ? { tandoor: extras } : undefined,
  };
}

function isTandoorRecipeObject(obj: unknown): obj is Record<string, unknown> {
  if (!isPlainObject(obj)) return false;
  return (
    typeof obj.name === 'string' &&
    Array.isArray(obj.steps) &&
    ('working_time' in obj || 'waiting_time' in obj || 'servings_text' in obj || 'keywords' in obj)
  );
}

export const tandoorAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'tandoor',
    label: 'Tandoor Recipes (ZIP / JSON)',
    description:
      'Tandoor „Default“-Archive (verschachteltes ZIP-in-ZIP mit Tiefenlimit 2) sowie einzelne Tandoor-Rezept-JSON-Dateien.',
    canImport: true,
    canExport: true,
    fileExtensions: ['.zip', '.json'],
    supportedFields: [
      'title',
      'description',
      'images',
      'servings',
      'working_time',
      'waiting_time',
      'ingredients (per step)',
      'steps',
      'keywords (tags)',
      'source_url',
      'nutrition',
      'unknown fields',
    ],
    unsupportedFields: ['categories (Tandoor nutzt keywords)', 'cuisine'],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.zip') && isZipMagic(file.bytes)) {
        try {
          const inner = safeUnzip(file.bytes, { depth: 1, archiveLabel: file.name });
          if (inner.files.some(f => f.name.toLowerCase() === 'recipe.json' && isTandoorRecipeObject(safeJsonParse(decodeUtf8(f.bytes))))) {
            return true;
          }
        } catch {
          // Weiter prüfen
        }
      }
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          if (isTandoorRecipeObject(safeJsonParse(decodeUtf8(file.bytes)))) {
            return true;
          }
        } catch {
          // Ignorieren
        }
      }
    }
    return false;
  },

  async importFiles(files: ConverterInputFile[]): Promise<ParseResult> {
    const collector = new MediaCollector();
    const issues: QualityIssue[] = [];
    const recipes: UniversalRecipe[] = [];

    // Innere Rezept-ZIPs sicher bis Tiefe 2 entpacken
    const expanded: ConverterInputFile[] = [];
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.zip') && isZipMagic(file.bytes)) {
        try {
          const inner = safeUnzip(file.bytes, { depth: 1, archiveLabel: file.name });
          issues.push(...inner.issues);
          const prefix = file.path.replace(/\.zip$/i, '');
          for (const innerFile of inner.files) {
            expanded.push({
              ...innerFile,
              path: `${prefix}/${innerFile.path}`,
            });
          }
        } catch (err) {
          issues.push({
            code: 'archive-limit',
            severity: 'error',
            status: 'unsupported',
            fieldPath: file.path,
            message: err instanceof Error ? err.message : `Verschachteltes ZIP "${file.name}" konnte nicht geöffnet werden.`,
          });
        }
      } else {
        expanded.push(file);
      }
    }

    for (const file of expanded) {
      if (!file.name.toLowerCase().endsWith('.json')) continue;
      let parsed: unknown;
      try {
        parsed = safeJsonParse(decodeUtf8(file.bytes));
      } catch {
        continue;
      }
      if (!isTandoorRecipeObject(parsed)) continue;
      recipes.push(
        await mapTandoorRecipe(parsed, {
          allFiles: expanded,
          recipeDir: getDirectoryPath(file.path),
          collector,
        }),
      );
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'tandoor',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const outerEntries: Record<string, Uint8Array> = {};
    const usedSlugs = new Set<string>();
    const issues: QualityIssue[] = [];

    for (const recipe of bundle.recipes) {
      let slug = slugifyFilename(recipe.title);
      let n = 2;
      while (usedSlugs.has(slug)) {
        slug = `${slugifyFilename(recipe.title)}-${n++}`;
      }
      usedSlugs.add(slug);

      const innerEntries: Record<string, Uint8Array> = {};
      const mainImg = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      let imageName = '';
      if (mainImg && mainImg.storage.kind === 'binary') {
        imageName = `image${mimeTypeToExtension(mainImg.mimeType)}`;
        innerEntries[imageName] = mainImg.storage.bytes;
      }

      const stepsOut = recipe.steps.map((step, idx) => ({
        name: step.sectionTitle ?? '',
        instruction: step.text,
        time: step.durationSeconds ? Math.round(step.durationSeconds / 60) : 0,
        order: idx,
        ingredients:
          idx === 0
            ? recipe.ingredients.map(ing => ({
                amount: ing.quantity ?? 0,
                unit: ing.unit ? { name: ing.unit } : null,
                food: { name: ing.name },
                note: ing.note ?? '',
              }))
            : [],
      }));

      const tandoorObj: Record<string, unknown> = {
        id: recipe.externalIds?.tandoor ?? recipe.id,
        name: recipe.title,
        description: recipe.description,
        servings: recipe.yield?.servings ?? 4,
        servings_text: recipe.yield?.text ?? `${recipe.yield?.servings ?? 4} Portionen`,
        working_time: recipe.times?.prep?.minutes ?? 0,
        waiting_time: recipe.times?.cook?.minutes ?? 0,
        source_url: recipe.source?.url ?? '',
        keywords: [...new Set([...recipe.categories, ...recipe.tags])].map(name => ({ name })),
        steps: stepsOut,
        image: imageName || undefined,
      };

      const extras = recipe.extensions?.tandoor;
      if (extras) {
        for (const [k, v] of Object.entries(extras)) {
          if (!(k in tandoorObj)) tandoorObj[k] = v;
        }
      }

      innerEntries['recipe.json'] = encodeUtf8(JSON.stringify(tandoorObj, null, 2));
      outerEntries[`${slug}.zip`] = safeZip(innerEntries);
    }

    return {
      output: {
        format: 'tandoor',
        filename: 'tandoor-export.zip',
        mimeType: 'application/zip',
        bytes: safeZip(outerEntries),
        isArchive: true,
      },
      issues,
    };
  },
};
