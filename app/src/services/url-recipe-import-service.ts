import {
  extractJsonLdFromHtml,
  extractRecipeNodesFromJsonLd,
  mapSchemaOrgNodeToUniversalRecipe,
} from '../converter/adapters/schema-org-adapter';
import { parseUniversalIngredientLine } from '../converter/ingredient-helper';
import { MediaCollector } from '../converter/media-helper';
import { isSafeHttpUrl, safeJsonParse, stripHtmlTags } from '../converter/utils';
import { RecipeRepository } from './recipe-repository';
import {
  downloadAndEncryptRecipeImage,
  fetchRecipePageSafely,
  validateExternalRecipeUrl,
  type FetchRecipePageOptions,
} from './share-target-plugin';
import { makeUuid } from './uuid';

export type UrlImportParseSource = 'json-ld' | 'html-metadata' | 'manual-text' | 'none';

export interface UrlImportIngredientDraft {
  id: string;
  quantity: number | null;
  unit: string;
  name: string;
}

export interface UrlRecipeImportDraft {
  sourceUrl: string;
  finalUrl: string;
  siteName: string;
  hasStructuredData: boolean;
  parseSource: UrlImportParseSource;
  title: string;
  description: string;
  category: string;
  author: string;
  imageUrl: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: UrlImportIngredientDraft[];
  steps: string[];
  warnings: string[];
}

interface ExtractedHtmlMeta {
  title: string;
  description: string;
  imageUrl: string;
  siteName: string;
  canonicalUrl: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .trim();
}

function getMetaAttrValue(tag: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`]+))', 'i');
  const match = tag.match(re);
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? '');
}

/**
 * Extrahiert Metadaten rein textbasiert aus HTML ohne JavaScript-Ausführung oder DOM-Injection.
 */
function extractHtmlMetadataSafely(html: string, baseUrl: string): ExtractedHtmlMeta {
  const meta: ExtractedHtmlMeta = {
    title: '',
    description: '',
    imageUrl: '',
    siteName: '',
    canonicalUrl: '',
  };

  // Alle meta-Tags prüfen (ohne script-Inhalte zu verändern oder auszuführen)
  const metaTagRe = /<meta\b[^>]*>/gi;
  for (const match of html.matchAll(metaTagRe)) {
    const tag = match[0];
    const key = (getMetaAttrValue(tag, 'property') || getMetaAttrValue(tag, 'name')).toLowerCase();
    const content = getMetaAttrValue(tag, 'content');
    if (!key || !content) continue;

    if (!meta.title && (key === 'og:title' || key === 'twitter:title')) {
      meta.title = stripHtmlTags(content);
    } else if (
      !meta.description &&
      (key === 'og:description' || key === 'twitter:description' || key === 'description')
    ) {
      meta.description = stripHtmlTags(content);
    } else if (!meta.imageUrl && (key === 'og:image' || key === 'twitter:image')) {
      meta.imageUrl = resolveSafeUrl(content, baseUrl);
    } else if (!meta.siteName && key === 'og:site_name') {
      meta.siteName = stripHtmlTags(content);
    }
  }

  if (!meta.title) {
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      meta.title = decodeHtmlEntities(stripHtmlTags(titleMatch[1]));
    }
  }

  const canonicalRe = /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/gi;
  for (const match of html.matchAll(canonicalRe)) {
    const href = getMetaAttrValue(match[0], 'href');
    const resolved = resolveSafeUrl(href, baseUrl);
    if (resolved) {
      meta.canonicalUrl = resolved;
      break;
    }
  }

  return meta;
}

function resolveSafeUrl(candidate: string, baseUrl: string): string {
  const clean = candidate.trim();
  if (!clean) return '';
  try {
    const resolved = baseUrl ? new URL(clean, baseUrl).toString() : clean;
    const safe = isSafeHttpUrl(resolved);
    if (!safe) return '';
    const check = validateExternalRecipeUrl(safe);
    return check.valid && check.normalizedUrl ? check.normalizedUrl : '';
  } catch {
    return '';
  }
}

function extractHostLabel(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Parst HTML oder JSON-LD über den bestehenden Schema.org-Adapter des Konverters.
 * Erstellt ausdrücklich keine parallele Import-Architektur und erfindet keine fehlenden Inhalte.
 */
export async function parseRecipeContentToDraft(
  rawContent: string,
  options: {
    sourceUrl?: string;
    finalUrl?: string;
    contentType?: string;
    redirected?: boolean;
  } = {},
): Promise<UrlRecipeImportDraft> {
  const sourceUrl = options.sourceUrl?.trim() || '';
  const finalUrl = options.finalUrl?.trim() || sourceUrl;
  const hostLabel = extractHostLabel(finalUrl);
  const warnings: string[] = [];

  if (options.redirected && sourceUrl && finalUrl && sourceUrl !== finalUrl) {
    warnings.push(`Weiterleitung geprüft: Seite wurde von ${extractHostLabel(sourceUrl) || sourceUrl} auf ${hostLabel || finalUrl} geladen.`);
  }

  const trimmed = rawContent.trim();
  if (!trimmed) {
    return {
      sourceUrl,
      finalUrl,
      siteName: hostLabel,
      hasStructuredData: false,
      parseSource: 'none',
      title: '',
      description: '',
      category: '',
      author: '',
      imageUrl: '',
      servings: 4,
      prepMinutes: 0,
      cookMinutes: 0,
      ingredients: [],
      steps: [],
      warnings: ['Die übergebene Seite enthält keinen lesbaren Inhalt.'],
    };
  }

  // 1) JSON-LD direkt (z. B. application/ld+json) oder aus HTML-Script-Tags über bestehenden Adapter extrahieren
  const nodes: Record<string, unknown>[] = [];
  const looksLikeJson =
    options.contentType?.toLowerCase().includes('json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (looksLikeJson) {
    try {
      nodes.push(...extractRecipeNodesFromJsonLd(safeJsonParse(trimmed)));
    } catch {
      // Falls kein reines JSON, unten weiter als HTML prüfen
    }
  }

  if (nodes.length === 0) {
    const blocks = extractJsonLdFromHtml(trimmed);
    for (const block of blocks) {
      nodes.push(...extractRecipeNodesFromJsonLd(block));
    }
  }

  const htmlMeta = extractHtmlMetadataSafely(trimmed, finalUrl);
  const siteName = htmlMeta.siteName || hostLabel;

  if (nodes.length > 0) {
    const collector = new MediaCollector();
    const universal = await mapSchemaOrgNodeToUniversalRecipe(nodes[0], {
      sourceFormat: 'schema-org',
      allFiles: [],
      recipeDir: '',
      collector,
    });

    const firstExternalImage = collector.assets.find(
      asset => asset.storage.kind === 'external-url',
    );
    const rawImage =
      (firstExternalImage && firstExternalImage.storage.kind === 'external-url'
        ? firstExternalImage.storage.url
        : '') || htmlMeta.imageUrl;
    const safeImageUrl = resolveSafeUrl(rawImage, finalUrl);

    const ingredients: UrlImportIngredientDraft[] = universal.ingredients.map(ing => ({
      id: makeUuid(),
      quantity:
        ing.quantity !== null && Number.isFinite(ing.quantity) && ing.quantity > 0
          ? ing.quantity
          : null,
      unit: ing.unit.trim(),
      name: (ing.name || ing.rawText).trim() + (ing.note?.trim() && !(ing.name || '').includes(ing.note.trim()) ? `, ${ing.note.trim()}` : ''),
    }));

    const steps = universal.steps
      .map(step => (step.sectionTitle ? `${step.sectionTitle}: ${step.text}` : step.text).trim())
      .filter(Boolean);

    if (nodes.length > 1) {
      warnings.push(
        `Auf der Seite wurden ${nodes.length} Rezept-Einträge gefunden. Der erste Eintrag wurde für die Vorschau übernommen.`,
      );
    }
    if (ingredients.length === 0) {
      warnings.push('Es wurden keine strukturierten Zutaten gefunden. Bitte ergänze sie vor dem Speichern.');
    }
    if (steps.length === 0) {
      warnings.push('Es wurden keine Zubereitungsschritte gefunden. Bitte ergänze sie vor dem Speichern.');
    }

    return {
      sourceUrl,
      finalUrl: resolveSafeUrl(universal.source?.url || '', finalUrl) || finalUrl,
      siteName,
      hasStructuredData: true,
      parseSource: 'json-ld',
      title: universal.title === 'Unbenanntes Rezept' ? htmlMeta.title || '' : universal.title,
      description: universal.description || htmlMeta.description || '',
      category: universal.categories.join(', '),
      author: universal.author || universal.source?.author || '',
      imageUrl: safeImageUrl,
      servings: Math.max(1, Math.round(universal.yield?.servings ?? 4)),
      prepMinutes: Math.max(0, Math.round(universal.times?.prep?.minutes ?? 0)),
      cookMinutes: Math.max(0, Math.round(universal.times?.cook?.minutes ?? 0)),
      ingredients,
      steps,
      warnings,
    };
  }

  // 2) Fallback: Nur vorhandene HTML-Metadaten übernehmen – keine Zutaten/Schritte erfinden!
  const hasAnyMeta = Boolean(htmlMeta.title || htmlMeta.description || htmlMeta.imageUrl);
  warnings.push(
    'Diese Webseite stellt keine strukturierten Rezeptdaten (Schema.org / JSON-LD) bereit. Es wurden keine Zutaten oder Schritte erfunden – du kannst das Rezept manuell ergänzen oder kopierten Rezepttext einfügen.',
  );

  return {
    sourceUrl,
    finalUrl,
    siteName,
    hasStructuredData: false,
    parseSource: hasAnyMeta ? 'html-metadata' : 'none',
    title: htmlMeta.title,
    description: htmlMeta.description,
    category: '',
    author: '',
    imageUrl: htmlMeta.imageUrl,
    servings: 4,
    prepMinutes: 0,
    cookMinutes: 0,
    ingredients: [],
    steps: [],
    warnings,
  };
}

/**
 * Konservativer Offline-Parser für manuell eingefügten Rezepttext.
 * Trennt optionale Bereiche „Zutaten“ und „Zubereitung“, ohne Inhalte hinzuzuerfinden.
 */
export function parseManualRecipeTextToDraft(
  rawText: string,
  sourceUrl = '',
): UrlRecipeImportDraft {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(l => l.trim());
  const nonEmpty = lines.filter(Boolean);

  if (nonEmpty.length === 0) {
    return {
      sourceUrl,
      finalUrl: sourceUrl,
      siteName: extractHostLabel(sourceUrl),
      hasStructuredData: false,
      parseSource: 'manual-text',
      title: '',
      description: '',
      category: '',
      author: '',
      imageUrl: '',
      servings: 4,
      prepMinutes: 0,
      cookMinutes: 0,
      ingredients: [],
      steps: [],
      warnings: ['Bitte füge zuerst einen Rezepttext ein.'],
    };
  }

  let section: 'header' | 'ingredients' | 'steps' = 'header';
  const headerLines: string[] = [];
  const ingredientLines: string[] = [];
  const stepLines: string[] = [];

  for (const line of nonEmpty) {
    const cleanHeading = line.replace(/[:\s]+$/, '').toLowerCase();
    if (
      cleanHeading === 'zutaten' ||
      cleanHeading === 'zutatenliste' ||
      cleanHeading === 'ingredients'
    ) {
      section = 'ingredients';
      continue;
    }
    if (
      cleanHeading === 'zubereitung' ||
      cleanHeading === 'anleitung' ||
      cleanHeading === 'schritte' ||
      cleanHeading === 'preparation' ||
      cleanHeading === 'instructions'
    ) {
      section = 'steps';
      continue;
    }

    if (section === 'header') {
      headerLines.push(line);
    } else if (section === 'ingredients') {
      ingredientLines.push(line.replace(/^[-*•–]\s+/, '').trim());
    } else {
      stepLines.push(line.replace(/^\d+[.)]\s+/, '').trim());
    }
  }

  const title = headerLines[0] || '';
  const description = headerLines.slice(1).join('\n');
  const ingredients: UrlImportIngredientDraft[] = ingredientLines
    .filter(Boolean)
    .map((line, idx) => parseUniversalIngredientLine(line, idx))
    .filter((parsed): parsed is NonNullable<typeof parsed> => Boolean(parsed))
    .map(parsed => ({
      id: makeUuid(),
      quantity:
        parsed.quantity !== null && Number.isFinite(parsed.quantity) && parsed.quantity > 0
          ? parsed.quantity
          : null,
      unit: parsed.unit.trim(),
      name: (parsed.name || parsed.rawText).trim(),
    }));

  const warnings: string[] = [];
  if (ingredientLines.length === 0 && stepLines.length === 0) {
    warnings.push(
      'Keine Abschnitte „Zutaten:“ oder „Zubereitung:“ erkannt. Du kannst die Zeilen in der Vorschau oder im Vollformular anpassen.',
    );
  }

  return {
    sourceUrl,
    finalUrl: sourceUrl,
    siteName: extractHostLabel(sourceUrl),
    hasStructuredData: false,
    parseSource: 'manual-text',
    title,
    description,
    category: '',
    author: '',
    imageUrl: '',
    servings: 4,
    prepMinutes: 0,
    cookMinutes: 0,
    ingredients,
    steps: stepLines.filter(Boolean),
    warnings,
  };
}

/**
 * Lädt eine vom Nutzer freigegebene URL direkt vom Gerät und bereitet eine editierbare Vorschau auf.
 */
export async function fetchAndAnalyzeRecipeUrl(
  rawUrl: string,
  options: FetchRecipePageOptions = {},
): Promise<UrlRecipeImportDraft> {
  const checked = validateExternalRecipeUrl(rawUrl);
  if (!checked.valid || !checked.normalizedUrl) {
    throw new Error(checked.reason || 'Die URL ist ungültig.');
  }

  const response = await fetchRecipePageSafely(checked.normalizedUrl, options);

  if (response.httpStatus === 401 || response.httpStatus === 403) {
    throw new Error(
      `Zugriff verweigert (HTTP ${response.httpStatus}). Möglicherweise ist die Seite geschützt oder liegt hinter einer Bezahlschranke – die App umgeht keine Zugriffsbeschränkungen. Du kannst den Rezepttext stattdessen manuell einfügen.`,
    );
  }
  if (response.httpStatus === 404) {
    throw new Error('Die angegebene Rezeptseite wurde nicht gefunden (HTTP 404).');
  }
  if (!response.ok) {
    throw new Error(`Die Webseite antwortete mit HTTP ${response.httpStatus}.`);
  }

  return parseRecipeContentToDraft(response.body, {
    sourceUrl: checked.normalizedUrl,
    finalUrl: response.finalUrl,
    contentType: response.contentType,
    redirected: response.redirected,
  });
}

export interface SaveUrlDraftResult {
  recipeId: string;
  photoSaved: boolean;
  photoError?: string;
}

/**
 * Speichert den ausdrücklich bestätigten Entwurf in der bestehenden lokalen SQLite-Datenbank.
 */
export async function saveUrlRecipeDraft(
  draft: UrlRecipeImportDraft,
  options: {
    downloadImage: boolean;
    repository?: RecipeRepository;
  },
): Promise<SaveUrlDraftResult> {
  const cleanTitle = draft.title.trim();
  if (!cleanTitle) {
    throw new Error('Bitte gib einen Rezeptnamen an.');
  }

  const cleanIngredients = draft.ingredients
    .map(ing => ({
      id: ing.id || makeUuid(),
      name: ing.name.trim(),
      quantity:
        ing.quantity !== null && Number.isFinite(ing.quantity) && ing.quantity > 0
          ? ing.quantity
          : null,
      unit: ing.unit.trim(),
    }))
    .filter(ing => ing.name.length > 0);

  const cleanSteps = draft.steps.map(s => s.trim()).filter(Boolean);

  const descParts: string[] = [];
  if (draft.description.trim()) descParts.push(draft.description.trim());
  if (draft.author.trim()) descParts.push(`Autor: ${draft.author.trim()}`);
  if (draft.finalUrl.trim()) descParts.push(`Quelle: ${draft.finalUrl.trim()}`);

  let storedPhoto = null;
  let photoError: string | undefined;
  if (options.downloadImage && draft.imageUrl.trim()) {
    try {
      storedPhoto = await downloadAndEncryptRecipeImage(draft.imageUrl.trim());
    } catch (err) {
      photoError =
        err instanceof Error
          ? err.message
          : 'Das Rezeptbild konnte nicht lokal gespeichert werden.';
    }
  }

  const repo = options.repository ?? new RecipeRepository();
  const recipeId = await repo.create(
    {
      name: cleanTitle,
      description: descParts.join('\n\n'),
      category: draft.category.trim(),
      default_servings: Math.max(1, Math.round(draft.servings || 4)),
      preparation_minutes: Math.max(0, Math.round(draft.prepMinutes || 0)),
      cooking_minutes: Math.max(0, Math.round(draft.cookMinutes || 0)),
      ingredients: cleanIngredients,
      steps: cleanSteps,
    },
    storedPhoto,
  );

  return {
    recipeId,
    photoSaved: Boolean(storedPhoto),
    photoError,
  };
}
