import type {
  ConverterInputFile,
  ExportResult,
  FormatCapabilities,
  ParseResult,
  QualityIssue,
  RecipeFormatAdapter,
  UniversalNutrition,
  UniversalRecipe,
  UniversalRecipeBundle,
  UniversalStep,
} from '../types';
import {
  UNIVERSAL_RECIPE_FORMAT,
  UNIVERSAL_RECIPE_SCHEMA_VERSION,
} from '../types';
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
  nonEmptyString,
  safeJsonParse,
  stripHtmlTags,
} from '../utils';

const KNOWN_SCHEMA_KEYS = new Set([
  '@context',
  '@type',
  '@id',
  'name',
  'description',
  'image',
  'author',
  'datePublished',
  'dateModified',
  'prepTime',
  'cookTime',
  'totalTime',
  'performTime',
  'recipeYield',
  'recipeCategory',
  'recipeCuisine',
  'keywords',
  'suitableForDiet',
  'recipeIngredient',
  'recipeInstructions',
  'nutrition',
  'tool',
  'url',
  'mainEntityOfPage',
]);

function isRecipeType(value: unknown): boolean {
  if (typeof value === 'string') return value.toLowerCase() === 'recipe';
  if (Array.isArray(value)) return value.some(v => typeof v === 'string' && v.toLowerCase() === 'recipe');
  return false;
}

export function extractRecipeNodesFromJsonLd(input: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isPlainObject(value)) return;
    if (isRecipeType(value['@type'])) {
      nodes.push(value);
      return;
    }
    if (Array.isArray(value['@graph'])) {
      visit(value['@graph']);
    }
  };
  visit(input);
  return nodes;
}

export function extractJsonLdFromHtml(html: string): unknown[] {
  const results: unknown[] = [];
  const scriptRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptRe)) {
    const raw = (match[1] ?? '').trim();
    if (!raw) continue;
    try {
      results.push(safeJsonParse(raw));
    } catch {
      // Unvollständiges oder defektes JSON-LD-Snippet überspringen
    }
  }
  return results;
}

function toStringList(value: unknown): string[] {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map(s => stripHtmlTags(s).trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value
      .flatMap(item => (typeof item === 'string' ? item.split(',') : []))
      .map(s => stripHtmlTags(s).trim())
      .filter(Boolean);
  }
  return [];
}

function parseAuthor(value: unknown): string | undefined {
  if (typeof value === 'string') return nonEmptyString(stripHtmlTags(value));
  if (isPlainObject(value)) return nonEmptyString(typeof value.name === 'string' ? stripHtmlTags(value.name) : undefined);
  if (Array.isArray(value) && value.length > 0) return parseAuthor(value[0]);
  return undefined;
}

function parseNutrition(value: unknown): UniversalNutrition | undefined {
  if (!isPlainObject(value)) return undefined;
  const known = new Set([
    '@type',
    'calories',
    'proteinContent',
    'fatContent',
    'saturatedFatContent',
    'carbohydrateContent',
    'fiberContent',
    'sugarContent',
    'sodiumContent',
    'cholesterolContent',
  ]);
  const extras = extractUnknownFields(value, known);
  const nutrition: UniversalNutrition = {
    calories: nonEmptyString(value.calories),
    protein: nonEmptyString(value.proteinContent),
    fat: nonEmptyString(value.fatContent),
    saturatedFat: nonEmptyString(value.saturatedFatContent),
    carbohydrates: nonEmptyString(value.carbohydrateContent),
    fiber: nonEmptyString(value.fiberContent),
    sugar: nonEmptyString(value.sugarContent),
    sodium: nonEmptyString(value.sodiumContent),
    cholesterol: nonEmptyString(value.cholesterolContent),
    extras,
  };
  return Object.values(nutrition).some(Boolean) ? nutrition : undefined;
}

function parseInstructions(value: unknown): UniversalStep[] {
  const steps: UniversalStep[] = [];
  const pushStep = (text: string, sectionTitle?: string, imageUrl?: string) => {
    const clean = stripHtmlTags(text);
    if (!clean) return;
    steps.push({
      id: createStableId('stp'),
      position: steps.length,
      sectionTitle,
      text: clean,
      rawMarkup: imageUrl ? `image:${imageUrl}` : undefined,
    });
  };

  if (typeof value === 'string') {
    for (const line of stripHtmlTags(value).split(/\r?\n+/)) {
      pushStep(line);
    }
    return steps;
  }

  if (!Array.isArray(value)) return steps;

  for (const item of value) {
    if (typeof item === 'string') {
      pushStep(item);
      continue;
    }
    if (!isPlainObject(item)) continue;
    const itemType = String(item['@type'] ?? '').toLowerCase();
    if (itemType === 'howtosection' || Array.isArray(item.itemListElement)) {
      const sectionName = nonEmptyString(typeof item.name === 'string' ? stripHtmlTags(item.name) : undefined);
      const subItems = Array.isArray(item.itemListElement) ? item.itemListElement : [];
      for (const sub of subItems) {
        if (typeof sub === 'string') {
          pushStep(sub, sectionName);
        } else if (isPlainObject(sub)) {
          const text = String(sub.text ?? sub.description ?? sub.name ?? '');
          const img = typeof sub.image === 'string' ? sub.image : undefined;
          pushStep(text, sectionName, img);
        }
      }
      continue;
    }
    const text = String(item.text ?? item.description ?? item.name ?? '');
    const img = typeof item.image === 'string' ? item.image : undefined;
    pushStep(text, undefined, img);
  }
  return steps;
}

export async function mapSchemaOrgNodeToUniversalRecipe(
  node: Record<string, unknown>,
  options: {
    sourceFormat: 'schema-org' | 'nextcloud' | 'recipesage';
    allFiles: ConverterInputFile[];
    recipeDir: string;
    collector: MediaCollector;
  },
): Promise<UniversalRecipe> {
  const title = nonEmptyString(typeof node.name === 'string' ? stripHtmlTags(node.name) : undefined) ?? 'Unbenanntes Rezept';
  const rawId = nonEmptyString(node['@id']) ?? nonEmptyString(node.url) ?? title;
  const id = await deriveDeterministicId(options.sourceFormat, rawId);

  const rawUrl =
    nonEmptyString(node.url) ??
    (isPlainObject(node.mainEntityOfPage) ? nonEmptyString(node.mainEntityOfPage['@id']) : nonEmptyString(node.mainEntityOfPage));

  const ingredientsRaw = Array.isArray(node.recipeIngredient) ? node.recipeIngredient : [];
  const ingredients = ingredientsRaw
    .map((line, idx) => (typeof line === 'string' ? parseUniversalIngredientLine(stripHtmlTags(line), idx) : null))
    .filter((i): i is NonNullable<typeof i> => Boolean(i))
    .map((i, idx) => ({ ...i, position: idx }));

  const steps = parseInstructions(node.recipeInstructions);

  const mediaRefs: UniversalRecipe['mediaRefs'] = [];
  const imageCandidates: string[] = [];
  const collectImage = (val: unknown) => {
    if (typeof val === 'string' && val.trim()) imageCandidates.push(val.trim());
    else if (Array.isArray(val)) val.forEach(collectImage);
    else if (isPlainObject(val) && typeof val.url === 'string') imageCandidates.push(val.url.trim());
  };
  collectImage(node.image);

  for (const [idx, imgRef] of imageCandidates.entries()) {
    const role: 'main' | 'gallery' = idx === 0 ? 'main' : 'gallery';
    const localFile = findImageFileByRef(options.allFiles, imgRef, options.recipeDir);
    if (localFile) {
      const ref = await options.collector.addBinary(localFile.bytes, {
        filenameHint: localFile.name,
        recipeId: id,
        recipeTitle: title,
        role,
      });
      if (ref) mediaRefs.push(ref);
    } else if (isSafeHttpUrl(imgRef)) {
      const ref = options.collector.addExternalUrl(imgRef, {
        recipeId: id,
        recipeTitle: title,
        role,
      });
      if (ref) mediaRefs.push(ref);
    } else {
      mediaRefs.push(
        options.collector.addMissing(imgRef, {
          recipeId: id,
          recipeTitle: title,
          role,
        }),
      );
    }
  }

  const tools = Array.isArray(node.tool)
    ? node.tool
        .map(t => (typeof t === 'string' ? stripHtmlTags(t).trim() : isPlainObject(t) && typeof t.name === 'string' ? t.name.trim() : ''))
        .filter(Boolean)
    : undefined;

  const extras = extractUnknownFields(node, KNOWN_SCHEMA_KEYS);
  const author = parseAuthor(node.author);

  return {
    id,
    externalIds: { [options.sourceFormat]: rawId },
    title,
    description: typeof node.description === 'string' ? stripHtmlTags(node.description) : '',
    author,
    source:
      rawUrl || author
        ? {
            author,
            url: isSafeHttpUrl(rawUrl),
          }
        : undefined,
    yield: parseServingsValue(node.recipeYield),
    times: {
      prep: parseDurationValue(node.prepTime),
      cook: parseDurationValue(node.cookTime),
      total: parseDurationValue(node.totalTime ?? node.performTime),
    },
    categories: toStringList(node.recipeCategory),
    tags: toStringList(node.keywords),
    cuisine: toStringList(node.recipeCuisine),
    diets: toStringList(node.suitableForDiet),
    ingredients,
    steps,
    tools: tools && tools.length > 0 ? tools : undefined,
    nutrition: parseNutrition(node.nutrition),
    mediaRefs,
    timestamps: {
      publishedAt: nonEmptyString(node.datePublished),
      updatedAt: nonEmptyString(node.dateModified),
    },
    extensions: extras ? { [options.sourceFormat]: extras } : undefined,
  };
}

export function mapUniversalRecipeToSchemaOrg(
  recipe: UniversalRecipe,
  imageValue?: string,
): Record<string, unknown> {
  const sections = new Map<string, UniversalStep[]>();
  const hasSections = recipe.steps.some(s => Boolean(s.sectionTitle?.trim()));

  let recipeInstructions: unknown;
  if (hasSections) {
    for (const step of recipe.steps) {
      const key = step.sectionTitle?.trim() || 'Zubereitung';
      const list = sections.get(key) ?? [];
      list.push(step);
      sections.set(key, list);
    }
    recipeInstructions = Array.from(sections.entries()).map(([name, sectionSteps]) => ({
      '@type': 'HowToSection',
      name,
      itemListElement: sectionSteps.map(s => ({
        '@type': 'HowToStep',
        text: s.text,
      })),
    }));
  } else {
    recipeInstructions = recipe.steps.map(s => ({
      '@type': 'HowToStep',
      text: s.text,
    }));
  }

  const out: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'Recipe',
    '@id': recipe.externalIds?.['schema-org'] ?? recipe.id,
    name: recipe.title,
    description: recipe.description || '',
  };

  if (imageValue) out.image = imageValue;
  if (recipe.author || recipe.source?.author) {
    out.author = { '@type': 'Person', name: recipe.author ?? recipe.source?.author };
  }
  if (recipe.source?.url) out.url = recipe.source.url;
  if (recipe.timestamps?.publishedAt) out.datePublished = recipe.timestamps.publishedAt;
  if (recipe.timestamps?.updatedAt) out.dateModified = recipe.timestamps.updatedAt;
  if (formatIsoDuration(recipe.times?.prep)) out.prepTime = formatIsoDuration(recipe.times?.prep);
  if (formatIsoDuration(recipe.times?.cook)) out.cookTime = formatIsoDuration(recipe.times?.cook);
  if (formatIsoDuration(recipe.times?.total)) out.totalTime = formatIsoDuration(recipe.times?.total);
  if (recipe.yield?.text || recipe.yield?.servings) {
    out.recipeYield = recipe.yield.text || `${recipe.yield.servings} Portionen`;
  }
  if (recipe.categories.length > 0) {
    out.recipeCategory = recipe.categories.length === 1 ? recipe.categories[0] : recipe.categories;
  }
  if (recipe.cuisine.length > 0) {
    out.recipeCuisine = recipe.cuisine.length === 1 ? recipe.cuisine[0] : recipe.cuisine;
  }
  if (recipe.tags.length > 0) {
    out.keywords = recipe.tags.join(', ');
  }
  if (recipe.diets && recipe.diets.length > 0) {
    out.suitableForDiet = recipe.diets;
  }
  if (recipe.tools && recipe.tools.length > 0) {
    out.tool = recipe.tools;
  }

  out.recipeIngredient = recipe.ingredients.map(ing => ing.rawText || formatIngredientLine(ing));
  out.recipeInstructions = recipeInstructions;

  if (recipe.nutrition) {
    const n: Record<string, unknown> = { '@type': 'NutritionInformation' };
    if (recipe.nutrition.calories) n.calories = recipe.nutrition.calories;
    if (recipe.nutrition.protein) n.proteinContent = recipe.nutrition.protein;
    if (recipe.nutrition.fat) n.fatContent = recipe.nutrition.fat;
    if (recipe.nutrition.saturatedFat) n.saturatedFatContent = recipe.nutrition.saturatedFat;
    if (recipe.nutrition.carbohydrates) n.carbohydrateContent = recipe.nutrition.carbohydrates;
    if (recipe.nutrition.fiber) n.fiberContent = recipe.nutrition.fiber;
    if (recipe.nutrition.sugar) n.sugarContent = recipe.nutrition.sugar;
    if (recipe.nutrition.sodium) n.sodiumContent = recipe.nutrition.sodium;
    if (recipe.nutrition.cholesterol) n.cholesterolContent = recipe.nutrition.cholesterol;
    if (Object.keys(n).length > 1) out.nutrition = n;
  }

  const extra = recipe.extensions?.['schema-org'];
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (!(key in out)) out[key] = value;
    }
  }

  return out;
}

export const schemaOrgAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'schema-org',
    label: 'Schema.org Recipe / JSON-LD',
    description:
      'Standard-JSON-LD (.json / .jsonld) sowie lokal gespeicherte HTML-Seiten mit eingebettetem <script type="application/ld+json"> (z. B. für private Webseiten-Kopien).',
    canImport: true,
    canExport: true,
    fileExtensions: ['.json', '.jsonld', '.html', '.htm'],
    supportedFields: [
      'title',
      'description',
      'image (URL/lokal)',
      'servings',
      'prepTime',
      'cookTime',
      'totalTime',
      'ingredients',
      'steps (HowToStep/HowToSection)',
      'categories',
      'tags (keywords)',
      'cuisine',
      'nutrition',
      'author',
      'url',
    ],
    unsupportedFields: ['notes (kein Standardfeld)', 'isFavorite'],
    supportsEmbeddedImages: false,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(file => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.jsonld') || lower.endsWith('.html') || lower.endsWith('.htm')) {
        const text = decodeUtf8(file.bytes);
        return text.includes('"@type"') && /recipe/i.test(text);
      }
      if (lower.endsWith('.json')) {
        try {
          return extractRecipeNodesFromJsonLd(safeJsonParse(decodeUtf8(file.bytes))).length > 0;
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
      let nodes: Record<string, unknown>[] = [];
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const blocks = extractJsonLdFromHtml(decodeUtf8(file.bytes));
        for (const block of blocks) {
          nodes.push(...extractRecipeNodesFromJsonLd(block));
        }
      } else if (lower.endsWith('.json') || lower.endsWith('.jsonld')) {
        try {
          nodes = extractRecipeNodesFromJsonLd(safeJsonParse(decodeUtf8(file.bytes)));
        } catch {
          issues.push({
            code: 'parse-warning',
            severity: 'error',
            status: 'unsupported',
            fieldPath: file.path,
            message: `JSON-LD-Datei konnte nicht geparst werden: "${file.name}".`,
          });
        }
      } else {
        continue;
      }

      const dir = getDirectoryPath(file.path);
      for (const node of nodes) {
        recipes.push(
          await mapSchemaOrgNodeToUniversalRecipe(node, {
            sourceFormat: 'schema-org',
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
        sourceFormat: 'schema-org',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const issues: QualityIssue[] = [];
    const items = bundle.recipes.map(recipe => {
      const mainBinary = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      const externalMedia = recipe.mediaRefs
        .map(r => bundle.media.find(m => m.id === r.mediaId))
        .find(m => m?.storage.kind === 'external-url');
      let imageValue: string | undefined;
      if (externalMedia && externalMedia.storage.kind === 'external-url') {
        imageValue = externalMedia.storage.url;
      } else if (mainBinary) {
        issues.push({
          code: 'unsupported-field',
          severity: 'warning',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'media',
          message:
            'Reines JSON-LD bettet keine Binärbilder ein. Für Bilder bitte Nextcloud-Cookbook-ZIP oder Familienkochbuch-Format verwenden.',
        });
      }
      return mapUniversalRecipeToSchemaOrg(recipe, imageValue);
    });

    const json = items.length === 1 ? items[0] : items;
    return {
      output: {
        format: 'schema-org',
        filename: items.length === 1 ? 'recipe.jsonld' : 'recipes.jsonld',
        mimeType: 'application/ld+json',
        bytes: encodeUtf8(JSON.stringify(json, null, 2)),
        isArchive: false,
      },
      issues,
    };
  },
};
