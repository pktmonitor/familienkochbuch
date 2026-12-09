export interface SimilarityCandidateRecipe {
  id: string;
  name: string;
  archived_at?: string | null;
}

export type DuplicateMatchKind = 'exact' | 'similar';

export interface SimilarRecipeMatch {
  id: string;
  name: string;
  archived: boolean;
  kind: DuplicateMatchKind;
  score: number;
}

export function normalizeRecipeName(value: string): string {
  return value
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

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  const current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      previous[j] = current[j];
    }
  }

  return previous[b.length];
}

export function computeNameSimilarity(a: string, b: string): number {
  const normA = normalizeRecipeName(a);
  const normB = normalizeRecipeName(b);

  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const maxLen = Math.max(normA.length, normB.length);
  const editSimilarity = 1 - levenshteinDistance(normA, normB) / maxLen;

  const tokensA = new Set(normA.split(' ').filter(Boolean));
  const tokensB = new Set(normB.split(' ').filter(Boolean));
  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      intersection += 1;
    }
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const tokenSimilarity = union > 0 ? intersection / union : 0;

  let containmentBonus = 0;
  if (
    Math.min(normA.length, normB.length) >= 5 &&
    (normA.includes(normB) || normB.includes(normA))
  ) {
    containmentBonus = 0.82;
  }

  return Math.max(editSimilarity, tokenSimilarity, containmentBonus);
}

export function findSimilarRecipes(
  candidateName: string,
  existingRecipes: SimilarityCandidateRecipe[],
  excludeRecipeId?: string,
): SimilarRecipeMatch[] {
  const normalizedCandidate = normalizeRecipeName(candidateName);
  if (normalizedCandidate.length < 2) {
    return [];
  }

  const matches: SimilarRecipeMatch[] = [];

  for (const recipe of existingRecipes) {
    if (excludeRecipeId && recipe.id === excludeRecipeId) {
      continue;
    }

    const normalizedExisting = normalizeRecipeName(recipe.name);
    if (!normalizedExisting) continue;

    if (normalizedCandidate === normalizedExisting) {
      matches.push({
        id: recipe.id,
        name: recipe.name,
        archived: Boolean(recipe.archived_at),
        kind: 'exact',
        score: 1,
      });
      continue;
    }

    const score = computeNameSimilarity(normalizedCandidate, normalizedExisting);
    if (score >= 0.72) {
      matches.push({
        id: recipe.id,
        name: recipe.name,
        archived: Boolean(recipe.archived_at),
        kind: 'similar',
        score,
      });
    }
  }

  return matches.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'exact' ? -1 : 1;
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.name.localeCompare(b.name, 'de-DE');
  });
}
