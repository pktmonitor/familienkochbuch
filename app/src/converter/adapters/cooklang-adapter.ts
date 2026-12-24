import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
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
import { parseDurationValue, parseServingsValue } from '../duration';
import { normalizeUnit } from '../ingredient-helper';
import { MediaCollector, findImageFileByRef, getMainBinaryMedia } from '../media-helper';
import {
  createStableId,
  decodeUtf8,
  deriveDeterministicId,
  encodeUtf8,
  extractUnknownFields,
  getBasenameWithoutExt,
  getDirectoryPath,
  isPlainObject,
  isSafeHttpUrl,
  mimeTypeToExtension,
  nonEmptyString,
  slugifyFilename,
} from '../utils';

const KNOWN_META_KEYS = new Set([
  'title',
  'description',
  'author',
  'source',
  'servings',
  'yield',
  'time',
  'prep time',
  'prep_time',
  'prepTime',
  'cook time',
  'cook_time',
  'cookTime',
  'total time',
  'total_time',
  'tags',
  'categories',
  'category',
  'cuisine',
  'image',
  'notes',
]);

function splitFrontmatter(raw: string): {
  meta: Record<string, unknown>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (normalized.startsWith('---\n')) {
    const endIdx = normalized.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      const yamlText = normalized.slice(4, endIdx);
      const body = normalized.slice(endIdx + 5);
      try {
        const parsed = parseYaml(yamlText);
        if (isPlainObject(parsed)) {
          return { meta: parsed, body };
        }
      } catch {
        // YAML-Fehler wird weiter unten toleriert
      }
    }
  }

  // Legacy >> key: value Zeilen parsen
  const meta: Record<string, unknown> = {};
  const bodyLines: string[] = [];
  for (const line of normalized.split('\n')) {
    const m = line.match(/^>>\s*([^:]+):\s*(.*)$/);
    if (m) {
      const key = m[1].trim();
      const val = m[2].trim();
      meta[key] = val;
    } else {
      bodyLines.push(line);
    }
  }
  return { meta, body: bodyLines.join('\n') };
}

function parseTimerSeconds(amountStr: string, unitStr: string): number | undefined {
  const num = Number(amountStr.trim().replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const u = unitStr.trim().toLowerCase();
  if (/^(h|hr|hrs|hour|hours|std|stunde|stunden)\.?$/.test(u)) return Math.round(num * 3600);
  if (/^(m|min|mins|minute|minutes|minuten)\.?$/.test(u)) return Math.round(num * 60);
  if (/^(s|sec|secs|second|seconds|sek|sekunde|sekunden)\.?$/.test(u)) return Math.round(num);
  return undefined;
}

function parseCooklangBody(body: string): {
  ingredients: UniversalIngredient[];
  tools: string[];
  steps: UniversalStep[];
} {
  const ingredients: UniversalIngredient[] = [];
  const toolsSet = new Set<string>();
  const steps: UniversalStep[] = [];

  // Blockkommentare [- ... -] entfernen
  const withoutBlockComments = body.replace(/\[-[\s\S]*?-\]/g, '');
  const paragraphs = withoutBlockComments
    .split(/\n{2,}/)
    .map(p =>
      p
        .split('\n')
        .filter(line => !line.trim().startsWith('--'))
        .join(' ')
        .trim(),
    )
    .filter(Boolean);

  for (const rawPara of paragraphs) {
    let durationSeconds: number | undefined;

    // @Zutat{Menge%Einheit} oder @Einzelwort
    const cleanText = rawPara
      .replace(/@([^{}@#~]+)\{([^}]*)\}/g, (_, rawName: string, rawAmount: string) => {
        const name = rawName.trim();
        const [qtyRaw = '', unitRaw = ''] = rawAmount.split('%');
        const qtyTrim = qtyRaw.trim().replace(',', '.');
        let qty: number | null = null;
        if (qtyTrim) {
          const frac = qtyTrim.match(/^(\d+)\s*\/\s*(\d+)$/);
          if (frac && Number(frac[2]) > 0) {
            qty = Math.round((Number(frac[1]) / Number(frac[2])) * 1000) / 1000;
          } else {
            const parsed = Number(qtyTrim);
            qty = Number.isFinite(parsed) ? parsed : null;
          }
        }
        const unit = unitRaw.trim() ? normalizeUnit(unitRaw.trim()) : '';
        ingredients.push({
          id: createStableId('ing'),
          position: ingredients.length,
          rawText: [qtyTrim, unitRaw.trim(), name].filter(Boolean).join(' '),
          name,
          quantity: qty,
          unit,
        });
        return name;
      })
      .replace(/@([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+)/g, (_, rawName: string) => {
        const name = rawName.trim();
        ingredients.push({
          id: createStableId('ing'),
          position: ingredients.length,
          rawText: name,
          name,
          quantity: null,
          unit: '',
        });
        return name;
      })
      .replace(/#([^{}@#~]+)\{[^}]*\}/g, (_, rawTool: string) => {
        const tool = rawTool.trim();
        if (tool) toolsSet.add(tool);
        return tool;
      })
      .replace(/#([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+)/g, (_, rawTool: string) => {
        const tool = rawTool.trim();
        if (tool) toolsSet.add(tool);
        return tool;
      })
      .replace(/~(?:[^{}]*)\{([^}]*)\}/g, (_, rawTimer: string) => {
        const [amount = '', unit = ''] = rawTimer.split('%');
        const secs = parseTimerSeconds(amount, unit);
        if (secs && !durationSeconds) durationSeconds = secs;
        return [amount.trim(), unit.trim()].filter(Boolean).join(' ');
      })
      .trim();

    if (cleanText) {
      steps.push({
        id: createStableId('stp'),
        position: steps.length,
        text: cleanText,
        rawMarkup: rawPara,
        durationSeconds,
      });
    }
  }

  return {
    ingredients,
    tools: [...toolsSet],
    steps,
  };
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(v => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map(v => v.trim()).filter(Boolean);
  }
  return [];
}

export const cooklangAdapter: RecipeFormatAdapter = {
  capabilities: {
    id: 'cooklang',
    label: 'Cooklang (.cook)',
    description:
      'Offenes Klartext-Format (MIT-Spezifikation) mit YAML-Frontmatter, Inline-Zutaten (@Zutat{Menge%Einheit}), Kochgeschirr (#Topf{}) und Timern (~{15%min}).',
    canImport: true,
    canExport: true,
    fileExtensions: ['.cook', '.zip'],
    supportedFields: [
      'title',
      'description',
      'servings',
      'prepTime',
      'cookTime',
      'ingredients (inline)',
      'steps',
      'timers',
      'tools',
      'tags',
      'author',
      'source',
      'images (Namenskonvention)',
      'unknown YAML frontmatter',
    ],
    unsupportedFields: ['nutrition (standardmäßig)'],
    supportsEmbeddedImages: true,
    supportsMultipleRecipes: true,
  } satisfies FormatCapabilities,

  canHandle(files: ConverterInputFile[]): boolean {
    return files.some(f => f.name.toLowerCase().endsWith('.cook'));
  },

  async importFiles(files: ConverterInputFile[]): Promise<ParseResult> {
    const collector = new MediaCollector();
    const issues: QualityIssue[] = [];
    const recipes: UniversalRecipe[] = [];

    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.cook')) continue;
      const raw = decodeUtf8(file.bytes);
      const { meta, body } = splitFrontmatter(raw);
      const parsedBody = parseCooklangBody(body);

      const fallbackTitle = getBasenameWithoutExt(file.name).replace(/[-_]+/g, ' ').trim();
      const title = nonEmptyString(meta.title) ?? fallbackTitle;
      const id = await deriveDeterministicId('cooklang', file.path || title);
      const dir = getDirectoryPath(file.path);
      const base = getBasenameWithoutExt(file.name);

      const mediaRefs: UniversalRecipe['mediaRefs'] = [];
      const imageCandidates = [
        ...(typeof meta.image === 'string' ? [meta.image] : []),
        `${base}.jpg`,
        `${base}.jpeg`,
        `${base}.png`,
        `${base}.webp`,
      ];
      for (const candidate of imageCandidates) {
        const local = findImageFileByRef(files, candidate, dir);
        if (local) {
          const ref = await collector.addBinary(local.bytes, {
            filenameHint: local.name,
            recipeId: id,
            recipeTitle: title,
            role: 'main',
          });
          if (ref) mediaRefs.push(ref);
          break;
        }
        if (candidate === meta.image && isSafeHttpUrl(candidate)) {
          const ref = collector.addExternalUrl(candidate, { recipeId: id, recipeTitle: title, role: 'main' });
          if (ref) mediaRefs.push(ref);
          break;
        }
      }

      const sourceVal = nonEmptyString(meta.source);
      const authorVal = nonEmptyString(meta.author);
      const extras = extractUnknownFields(meta, KNOWN_META_KEYS);

      recipes.push({
        id,
        externalIds: { cooklang: file.path },
        title,
        description: nonEmptyString(meta.description) ?? '',
        notes: nonEmptyString(meta.notes),
        author: authorVal,
        source:
          sourceVal || authorVal
            ? {
                name: sourceVal && !isSafeHttpUrl(sourceVal) ? sourceVal : undefined,
                url: isSafeHttpUrl(sourceVal),
                author: authorVal,
              }
            : undefined,
        yield: parseServingsValue(meta.servings ?? meta.yield),
        times: {
          prep: parseDurationValue(meta['prep time'] ?? meta.prep_time ?? meta.prepTime),
          cook: parseDurationValue(meta['cook time'] ?? meta.cook_time ?? meta.cookTime),
          total: parseDurationValue(meta.time ?? meta['total time'] ?? meta.total_time),
        },
        categories: toStringArray(meta.categories ?? meta.category),
        tags: toStringArray(meta.tags),
        cuisine: toStringArray(meta.cuisine),
        ingredients: parsedBody.ingredients,
        steps: parsedBody.steps,
        tools: parsedBody.tools.length > 0 ? parsedBody.tools : undefined,
        mediaRefs,
        extensions: extras ? { cooklang: extras } : undefined,
      });
    }

    return {
      bundle: {
        format: UNIVERSAL_RECIPE_FORMAT,
        schemaVersion: UNIVERSAL_RECIPE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        sourceFormat: 'cooklang',
        recipes,
        media: collector.assets,
      },
      issues: [...issues, ...collector.issues],
    };
  },

  async exportBundle(bundle: UniversalRecipeBundle): Promise<ExportResult> {
    const issues: QualityIssue[] = [];
    const buildCookText = (recipe: UniversalRecipe): string => {
      const meta: Record<string, unknown> = {
        title: recipe.title,
      };
      if (recipe.description) meta.description = recipe.description;
      if (recipe.author) meta.author = recipe.author;
      if (recipe.source?.url ?? recipe.source?.name) {
        meta.source = recipe.source?.url ?? recipe.source?.name;
      }
      if (recipe.yield?.servings) meta.servings = recipe.yield.servings;
      if (recipe.times?.prep?.minutes) meta['prep time'] = `${recipe.times.prep.minutes} minutes`;
      if (recipe.times?.cook?.minutes) meta['cook time'] = `${recipe.times.cook.minutes} minutes`;
      if (recipe.times?.total?.minutes) meta.time = `${recipe.times.total.minutes} minutes`;
      if (recipe.categories.length > 0) meta.categories = recipe.categories;
      if (recipe.tags.length > 0) meta.tags = recipe.tags;
      if (recipe.cuisine.length > 0) meta.cuisine = recipe.cuisine;
      if (recipe.notes) meta.notes = recipe.notes;

      const cookExtras = recipe.extensions?.cooklang;
      if (cookExtras) {
        for (const [key, val] of Object.entries(cookExtras)) {
          if (!(key in meta)) meta[key] = val;
        }
      }

      const frontmatter = `---\n${stringifyYaml(meta).trim()}\n---\n\n`;
      const parts: string[] = [];

      // Zutaten als strukturierter Kopfkommentar/Zeile, falls kein Inline-Markup vorhanden
      const hasInlineMarkup = recipe.steps.some(s => Boolean(s.rawMarkup?.includes('@')));
      if (recipe.ingredients.length > 0 && !hasInlineMarkup) {
        const ingLines = recipe.ingredients.map(ing => {
          const amount =
            ing.quantity !== null && ing.quantity !== undefined
              ? `${ing.quantity}${ing.unit ? `%${ing.unit}` : ''}`
              : '';
          return `@${ing.name}{${amount}}`;
        });
        parts.push(`-- Zutaten: ${ingLines.join(', ')}`);
      }

      for (const step of recipe.steps) {
        parts.push(step.rawMarkup && step.rawMarkup.includes('@') ? step.rawMarkup : step.text);
      }

      return frontmatter + parts.join('\n\n') + '\n';
    };

    const hasMedia = bundle.media.some(m => m.storage.kind === 'binary');
    if (bundle.recipes.length === 1 && !hasMedia) {
      const r = bundle.recipes[0];
      return {
        output: {
          format: 'cooklang',
          filename: `${slugifyFilename(r.title)}.cook`,
          mimeType: 'text/plain;charset=utf-8',
          bytes: encodeUtf8(buildCookText(r)),
          isArchive: false,
        },
        issues,
      };
    }

    const entries: Record<string, Uint8Array> = {};
    const usedSlugs = new Set<string>();
    for (const recipe of bundle.recipes) {
      let slug = slugifyFilename(recipe.title);
      let n = 2;
      while (usedSlugs.has(slug)) {
        slug = `${slugifyFilename(recipe.title)}-${n++}`;
      }
      usedSlugs.add(slug);

      entries[`${slug}.cook`] = encodeUtf8(buildCookText(recipe));
      const mainImg = getMainBinaryMedia(recipe.mediaRefs, bundle.media);
      if (mainImg && mainImg.storage.kind === 'binary') {
        entries[`${slug}${mimeTypeToExtension(mainImg.mimeType)}`] = mainImg.storage.bytes;
      }
    }

    return {
      output: {
        format: 'cooklang',
        filename: 'cooklang-recipes.zip',
        mimeType: 'application/zip',
        bytes: safeZip(entries),
        isArchive: true,
      },
      issues,
    };
  },
};
