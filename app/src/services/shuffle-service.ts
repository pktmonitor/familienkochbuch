import {
  getFamilyPreferenceMatchCounts,
  type FamilyRecipePreferenceRow,
} from './recipe-filtering';

import { getShuffleCategory } from './recipe-categories';
export { getShuffleCategory } from './recipe-categories';

export type ShuffleCategory = 'soup' | 'main' | 'side';
export type ShuffleProposalKey = 'A' | 'B' | 'C';

export interface ShuffleRecipe {
  id: string;
  category: string | null | undefined;
}

export type ShuffleUnavailableReason =
  | 'no-recipes-in-category'
  | 'excluded-by-family-preferences'
  | 'excluded-recently-cooked'
  | 'no-distinct-recipe-available'
  | 'no-alternative-recipe';

export interface ShuffleProposal<T extends ShuffleRecipe> {
  key: ShuffleProposalKey;
  slots: Record<ShuffleCategory, T | null>;
  unavailableReasons: Partial<
    Record<ShuffleCategory, ShuffleUnavailableReason>
  >;
}

export interface ShuffleOptions {
  /** Wird kein Seed angegeben, wird Math.random() verwendet. */
  seed?: number;
  /** Rezepte, die wegen eines kürzlichen Kochereignisses ausgeschlossen werden. */
  recentlyCookedRecipeIds?: readonly string[];
  /** Ignoriert Likes und Dislikes vollständig. */
  ignoreFamilyPreferences?: boolean;
}

interface Candidate<T extends ShuffleRecipe> {
  recipe: T;
  likes: number;
  dislikes: number;
}

interface CandidatePool<T extends ShuffleRecipe> {
  recipes: T[];
  eligible: Candidate<T>[];
  emptyReason?: ShuffleUnavailableReason;
}

interface Selection<T extends ShuffleRecipe> {
  recipe: T | null;
  reason?: ShuffleUnavailableReason;
}

const CATEGORY_ORDER: readonly ShuffleCategory[] = [
  'soup',
  'main',
  'side',
];

const PROPOSAL_KEYS: readonly ShuffleProposalKey[] = [
  'A',
  'B',
  'C',
];

/**
 * Mulberry32: einfacher reproduzierbarer Pseudozufallsgenerator
 * für Tests und reproduzierbare Vorschläge.
 */
export function createSeededRandom(seed: number): () => number {
  if (!Number.isSafeInteger(seed)) {
    throw new Error('Der Shuffle-Seed muss eine sichere Ganzzahl sein.');
  }

  let state = seed >>> 0;

  return () => {
    state = (state + 0x6D2B79F5) | 0;

    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(
      value ^ (value >>> 7),
      value | 61,
    );

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function getRandomSource(seed?: number): () => number {
  return seed === undefined ? Math.random : createSeededRandom(seed);
}

function createEmptyPools<T extends ShuffleRecipe>():
Record<ShuffleCategory, CandidatePool<T>> {
  return {
    soup: { recipes: [], eligible: [] },
    main: { recipes: [], eligible: [] },
    side: { recipes: [], eligible: [] },
  };
}

/**
 * Erstellt die Kandidatenpools.
 *
 * familyMemberIds enthält die berücksichtigten Familienmitglieder
 * (im Standardfall alle vorhandenen Mitglieder, bei leerer Liste neutral).
 * Jedes Rezept mit mindestens einer Ablehnung ("Mag ich nicht") bei einer
 * berücksichtigten Person wird strikt ausgeschlossen. Nur gemochte oder
 * neutrale Rezepte bleiben wählbar; Likes erhöhen die Ziehungsgewichtung.
 */
function prepareCandidatePools<T extends ShuffleRecipe>(
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  recentlyCookedRecipeIds: readonly string[] = [],
  ignoreFamilyPreferences = false,
): Record<ShuffleCategory, CandidatePool<T>> {
  const pools = createEmptyPools<T>();
  const uniqueRecipes: T[] = [];
  const seenIds = new Set<string>();

  for (const recipe of recipes) {
    if (!recipe.id || seenIds.has(recipe.id)) continue;

    seenIds.add(recipe.id);
    uniqueRecipes.push(recipe);

    const category = getShuffleCategory(recipe.category);

    if (category) {
      pools[category].recipes.push(recipe);
    }
  }

  const preferenceCounts = getFamilyPreferenceMatchCounts(
    uniqueRecipes,
    ignoreFamilyPreferences ? [] : familyMemberIds,
    ignoreFamilyPreferences ? [] : preferences,
  );

  const recentlyCookedIds = new Set(recentlyCookedRecipeIds);

  for (const category of CATEGORY_ORDER) {
    const pool = pools[category];
    const familyCandidates: Candidate<T>[] = pool.recipes
      .map(recipe => {
        const counts = preferenceCounts.get(recipe.id);

        return {
          recipe,
          likes: counts?.likes ?? 0,
          dislikes: counts?.dislikes ?? 0,
        };
      })
      .filter(candidate => candidate.dislikes === 0);

    pool.eligible = familyCandidates.filter(
      candidate => !recentlyCookedIds.has(candidate.recipe.id),
    );

    if (pool.eligible.length === 0) {
      if (pool.recipes.length === 0) {
        pool.emptyReason = 'no-recipes-in-category';
      } else if (familyCandidates.length === 0) {
        pool.emptyReason = 'excluded-by-family-preferences';
      } else {
        pool.emptyReason = 'excluded-recently-cooked';
      }
    }
  }

  return pools;
}

/**
 * Berechnet das Ziehungsgewicht eines wählbaren Kandidaten:
 * - Neutral (0 Likes, 0 Dislikes): Gewicht 1
 * - Jedes Like erhöht das Gewicht um 1 (1 + likes)
 */
function getCandidateWeight(candidate: { likes: number; dislikes: number }): number {
  return 1 + candidate.likes;
}

/**
 * Zieht ein Rezept gewichtet und ohne Wiederholung aus den
 * übergebenen Kandidaten.
 */
function selectCandidate<T extends ShuffleRecipe>(
  pool: CandidatePool<T>,
  random: () => number,
  excludedIds: ReadonlySet<string>,
): Selection<T> {
  const available = pool.eligible.filter(
    candidate => !excludedIds.has(candidate.recipe.id),
  );

  if (available.length === 0) {
    if (pool.eligible.length === 0) {
      return {
        recipe: null,
        reason: pool.emptyReason ?? 'no-recipes-in-category',
      };
    }

    return {
      recipe: null,
      reason: 'no-distinct-recipe-available',
    };
  }

  const totalWeight = available.reduce(
    (total, candidate) => total + getCandidateWeight(candidate),
    0,
  );

  let position = random() * totalWeight;

  for (const candidate of available) {
    position -= getCandidateWeight(candidate);

    if (position < 0) {
      return { recipe: candidate.recipe };
    }
  }

  // Absicherung gegen Rundungsabweichungen.
  return { recipe: available[available.length - 1].recipe };
}

function createProposal<T extends ShuffleRecipe>(
  key: ShuffleProposalKey,
  pools: Record<ShuffleCategory, CandidatePool<T>>,
  random: () => number,
): ShuffleProposal<T> {
  const slots: Record<ShuffleCategory, T | null> = {
    soup: null,
    main: null,
    side: null,
  };

  const unavailableReasons: Partial<
    Record<ShuffleCategory, ShuffleUnavailableReason>
  > = {};

  const usedIds = new Set<string>();

  for (const category of CATEGORY_ORDER) {
    const selection = selectCandidate(
      pools[category],
      random,
      usedIds,
    );

    slots[category] = selection.recipe;

    if (selection.recipe) {
      usedIds.add(selection.recipe.id);
    } else if (selection.reason) {
      unavailableReasons[category] = selection.reason;
    }
  }

  return { key, slots, unavailableReasons };
}

/**
 * Erzeugt die drei temporären Vorschläge A/B/C.
 * Zwischen den Karten sind Wiederholungen erlaubt.
 * Innerhalb einer Karte wird kein Rezept doppelt verwendet.
 */
export function createShuffleProposals<T extends ShuffleRecipe>(
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  options: ShuffleOptions = {},
): ShuffleProposal<T>[] {
  const pools = prepareCandidatePools(
    recipes,
    familyMemberIds,
    preferences,
    options.recentlyCookedRecipeIds ?? [],
    options.ignoreFamilyPreferences ?? false,
  );

  const random = getRandomSource(options.seed);

  return PROPOSAL_KEYS.map(key =>
    createProposal(key, pools, random),
  );
}

/**
 * Mischt nur eine Kategorie eines bestehenden Vorschlags neu.
 * Die beiden anderen Kategorien und der ursprüngliche Vorschlag
 * bleiben unverändert.
 */
export function reshuffleProposalCategory<T extends ShuffleRecipe>(
  proposal: ShuffleProposal<T>,
  category: ShuffleCategory,
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  options: ShuffleOptions = {},
): ShuffleProposal<T> {
  const pools = prepareCandidatePools(
    recipes,
    familyMemberIds,
    preferences,
    options.recentlyCookedRecipeIds ?? [],
    options.ignoreFamilyPreferences ?? false,
  );

  const currentRecipe = proposal.slots[category];
  const excludedIds = new Set<string>();

  for (const otherCategory of CATEGORY_ORDER) {
    if (otherCategory === category) continue;

    const otherRecipe = proposal.slots[otherCategory];

    if (otherRecipe) {
      excludedIds.add(otherRecipe.id);
    }
  }

  if (currentRecipe) {
    excludedIds.add(currentRecipe.id);
  }

  const selection = selectCandidate(
    pools[category],
    getRandomSource(options.seed),
    excludedIds,
  );

  // Ist nur das bisherige Rezept verfügbar, behalten wir es bei
  // und melden ausdrücklich, dass keine Alternative existiert.
  if (
    !selection.recipe &&
    selection.reason === 'no-distinct-recipe-available' &&
    currentRecipe &&
    pools[category].eligible.some(
      candidate => candidate.recipe.id === currentRecipe.id,
    )
  ) {
    return {
      ...proposal,
      slots: { ...proposal.slots },
      unavailableReasons: {
        ...proposal.unavailableReasons,
        [category]: 'no-alternative-recipe',
      },
    };
  }

  const unavailableReasons = {
    ...proposal.unavailableReasons,
  };

  if (selection.reason) {
    unavailableReasons[category] = selection.reason;
  } else {
    delete unavailableReasons[category];
  }

  return {
    ...proposal,
    slots: {
      ...proposal.slots,
      [category]: selection.recipe,
    },
    unavailableReasons,
  };
}

export function getShuffleUnavailableMessage(
  reason: ShuffleUnavailableReason,
): string {
  switch (reason) {
    case 'no-recipes-in-category':
      return 'Für diese Kategorie sind noch keine Rezepte vorhanden.';

    case 'excluded-by-family-preferences':
      return 'Alle Rezepte dieser Kategorie werden wegen der Familienvorlieben ausgeschlossen.';

    case 'excluded-recently-cooked':
      return 'Alle passenden Rezepte dieser Kategorie wurden im gewählten Zeitraum kürzlich gekocht.';

    case 'no-distinct-recipe-available':
      return 'In diesem Vorschlag ist kein weiteres unterschiedliches Rezept verfügbar.';

    case 'no-alternative-recipe':
      return 'Es gibt kein anderes passendes Rezept für diese Kategorie.';
  }
}
