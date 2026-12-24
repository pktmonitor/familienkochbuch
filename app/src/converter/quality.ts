import { isKnownUnit } from './ingredient-helper';
import type {
  ConversionPreviewReport,
  ConverterFormatId,
  DuplicatePair,
  QualityIssue,
  UniversalRecipe,
  UniversalRecipeBundle,
} from './types';

export interface ExistingRecipeCandidate {
  id: string;
  title: string;
}

function normalizeTitle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function titleSimilarity(a: string, b: string): number {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const edit = 1 - levenshtein(na, nb) / maxLen;
  const ta = new Set(na.split(' ').filter(Boolean));
  const tb = new Set(nb.split(' ').filter(Boolean));
  let inter = 0;
  for (const token of ta) {
    if (tb.has(token)) inter += 1;
  }
  const union = new Set([...ta, ...tb]).size;
  const jaccard = union > 0 ? inter / union : 0;
  const contained =
    Math.min(na.length, nb.length) >= 5 && (na.includes(nb) || nb.includes(na))
      ? 0.82
      : 0;
  return Math.max(edit, jaccard, contained);
}

function detectPresentFields(recipes: UniversalRecipe[]): string[] {
  const present = new Set<string>();
  for (const r of recipes) {
    if (r.title?.trim()) present.add('title');
    if (r.description?.trim()) present.add('description');
    if (r.mediaRefs.length > 0) present.add('media');
    if (r.yield?.servings) present.add('servings');
    if (r.times?.prep?.minutes || r.times?.prep?.raw) present.add('prepTime');
    if (r.times?.cook?.minutes || r.times?.cook?.raw) present.add('cookTime');
    if (r.ingredients.length > 0) present.add('ingredients');
    if (r.ingredients.some(i => Boolean(i.group?.trim()))) present.add('ingredientGroups');
    if (r.steps.length > 0) present.add('steps');
    if (r.steps.some(s => Boolean(s.sectionTitle?.trim()))) present.add('stepSections');
    if (r.categories.length > 0) present.add('categories');
    if (r.tags.length > 0) present.add('tags');
    if (r.cuisine.length > 0) present.add('cuisine');
    if (r.nutrition) present.add('nutrition');
    if (r.notes?.trim()) present.add('notes');
    if (r.author?.trim()) present.add('author');
    if (r.source?.name?.trim()) present.add('source');
    if (r.source?.url?.trim()) present.add('sourceUrl');
    if (r.tools && r.tools.length > 0) present.add('tools');
    if (r.difficulty?.trim()) present.add('difficulty');
    if (r.isFavorite) present.add('isFavorite');
  }
  return [...present];
}

function getUnsupportedFieldsForTarget(
  targetFormat: ConverterFormatId | undefined,
  presentFields: string[],
): string[] {
  if (!targetFormat) return [];
  const unsupportedByTarget: Record<ConverterFormatId, ReadonlySet<string>> = {
    familienkochbuch: new Set(['nutrition', 'cuisine', 'author', 'source', 'sourceUrl', 'notes', 'tags', 'tools', 'difficulty']),
    'schema-org': new Set(['notes', 'isFavorite', 'difficulty']),
    cooklang: new Set(['nutrition', 'isFavorite', 'difficulty']),
    mealie: new Set(['cuisine', 'isFavorite', 'difficulty']),
    tandoor: new Set(['categories', 'cuisine', 'notes', 'isFavorite', 'difficulty', 'tools']),
    paprika: new Set(['cuisine', 'tags', 'tools']),
    nextcloud: new Set(['notes', 'isFavorite', 'difficulty']),
    recipesage: new Set(['cuisine', 'isFavorite', 'difficulty', 'tools']),
  };
  const set = unsupportedByTarget[targetFormat];
  return presentFields.filter(f => set.has(f));
}

export function analyzeBundleQuality(
  bundle: UniversalRecipeBundle,
  options: {
    targetFormat?: ConverterFormatId;
    existingRecipes?: ExistingRecipeCandidate[];
    initialIssues?: QualityIssue[];
  } = {},
): ConversionPreviewReport {
  const issues: QualityIssue[] = [...(options.initialIssues ?? [])];
  const categories = new Set<string>();
  const tags = new Set<string>();
  const missingFields = new Set<string>();
  const unknownMetadataFields = new Set<string>();
  const duplicates: DuplicatePair[] = [];

  for (const [idx, recipe] of bundle.recipes.entries()) {
    for (const c of recipe.categories) categories.add(c);
    for (const t of recipe.tags) tags.add(t);

    // Fehlende Kernfelder prüfen
    if (!recipe.title.trim() || recipe.title === 'Unbenanntes Rezept') {
      missingFields.add('title');
      issues.push({
        code: 'missing-field',
        severity: 'warning',
        status: 'partial',
        recipeId: recipe.id,
        recipeTitle: recipe.title,
        fieldPath: 'title',
        message: 'Rezept hat keinen eindeutigen Namen.',
      });
    }
    if (recipe.ingredients.length === 0) {
      missingFields.add('ingredients');
      issues.push({
        code: 'missing-field',
        severity: 'warning',
        status: 'partial',
        recipeId: recipe.id,
        recipeTitle: recipe.title,
        fieldPath: 'ingredients',
        message: `Keine Zutaten erkannt für "${recipe.title}".`,
      });
    }
    if (recipe.steps.length === 0) {
      missingFields.add('steps');
      issues.push({
        code: 'missing-field',
        severity: 'warning',
        status: 'partial',
        recipeId: recipe.id,
        recipeTitle: recipe.title,
        fieldPath: 'steps',
        message: `Keine Zubereitungsschritte erkannt für "${recipe.title}".`,
      });
    }
    if (!recipe.yield?.servings) {
      missingFields.add('servings');
    }
    if (!recipe.times?.prep?.minutes && !recipe.times?.cook?.minutes && !recipe.times?.total?.minutes) {
      missingFields.add('times');
    }
    if (recipe.mediaRefs.length === 0) {
      missingFields.add('media');
    }

    // Zutatenmengen und Einheiten prüfen
    for (const ing of recipe.ingredients) {
      if (ing.quantity !== null && ing.quantity !== undefined) {
        if (!Number.isFinite(ing.quantity) || ing.quantity <= 0) {
          issues.push({
            code: 'invalid-quantity',
            severity: 'warning',
            status: 'partial',
            recipeId: recipe.id,
            recipeTitle: recipe.title,
            fieldPath: `ingredients[${ing.position}].quantity`,
            message: `Ungültige Menge (${String(ing.quantity)}) bei Zutat "${ing.name}".`,
          });
        }
      }
      if (ing.unit.trim() && !isKnownUnit(ing.unit)) {
        issues.push({
          code: 'unknown-unit',
          severity: 'info',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: `ingredients[${ing.position}].unit`,
          message: `Unbekannte Einheit "${ing.unit}" bei Zutat "${ing.name}" (wird unverändert beibehalten).`,
        });
      }
    }

    // Unbekannte Metadaten sichtbar machen (niemals stillschweigend verwerfen!)
    if (recipe.extensions) {
      for (const [namespace, obj] of Object.entries(recipe.extensions)) {
        if (!obj || typeof obj !== 'object') continue;
        for (const key of Object.keys(obj)) {
          const fullKey = `${namespace}.${key}`;
          unknownMetadataFields.add(fullKey);
        }
      }
      if (Object.keys(recipe.extensions).length > 0) {
        issues.push({
          code: 'unknown-metadata',
          severity: 'info',
          status: 'unknown',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'extensions',
          message: `Zusätzliche Metadaten erkannt und für Rückkonvertierung bewahrt: ${Object.keys(recipe.extensions).join(', ')}.`,
        });
      }
    }

    // Duplikate innerhalb des importierten Archivs erkennen
    for (let j = 0; j < idx; j += 1) {
      const prev = bundle.recipes[j];
      const score = titleSimilarity(recipe.title, prev.title);
      if (score >= 0.78) {
        const kind = score >= 0.99 ? 'exact' : 'similar';
        duplicates.push({
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          duplicateOfId: prev.id,
          duplicateOfTitle: prev.title,
          scope: 'within-bundle',
          kind,
          score,
        });
        issues.push({
          code: 'duplicate-recipe',
          severity: 'warning',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'title',
          message: `Mögliches Duplikat im Archiv: "${recipe.title}" ähnelt "${prev.title}".`,
        });
        break;
      }
    }

    // Duplikate gegen bestehende Rezeptsammlung erkennen
    if (options.existingRecipes && options.existingRecipes.length > 0) {
      let bestMatch: { existing: ExistingRecipeCandidate; score: number } | null = null;
      for (const existing of options.existingRecipes) {
        const score = titleSimilarity(recipe.title, existing.title);
        if (score >= 0.72 && (!bestMatch || score > bestMatch.score)) {
          bestMatch = { existing, score };
        }
      }
      if (bestMatch) {
        const kind = bestMatch.score >= 0.99 ? 'exact' : 'similar';
        duplicates.push({
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          duplicateOfId: bestMatch.existing.id,
          duplicateOfTitle: bestMatch.existing.title,
          scope: 'existing-library',
          kind,
          score: bestMatch.score,
        });
        issues.push({
          code: 'duplicate-recipe',
          severity: 'warning',
          status: 'partial',
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          fieldPath: 'title',
          message: `Vorhandenes Rezept erkannt: "${recipe.title}" ähnelt "${bestMatch.existing.title}".`,
        });
      }
    }
  }

  const presentFields = detectPresentFields(bundle.recipes);
  const unsupportedFields = getUnsupportedFieldsForTarget(options.targetFormat, presentFields);
  const transferableFields = presentFields.filter(f => !unsupportedFields.includes(f));

  const embeddedImageCount = bundle.media.filter(m => m.storage.kind === 'binary').length;
  const externalImageCount = bundle.media.filter(m => m.storage.kind === 'external-url').length;
  const missingImageCount = bundle.media.filter(m => m.storage.kind === 'missing').length;

  return {
    sourceFormat: bundle.sourceFormat,
    targetFormat: options.targetFormat,
    detectedRecipeCount: bundle.recipes.length,
    imageCount: bundle.media.length,
    embeddedImageCount,
    externalImageCount,
    missingImageCount,
    categories: [...categories].sort((a, b) => a.localeCompare(b, 'de-DE')),
    tags: [...tags].sort((a, b) => a.localeCompare(b, 'de-DE')),
    transferableFields,
    missingFields: [...missingFields],
    unsupportedFields,
    unknownMetadataFields: [...unknownMetadataFields].sort(),
    duplicates,
    issues,
  };
}
