import {
  getFamilyPreferenceMatchCounts,
  type FamilyRecipePreferenceRow,
} from './recipe-filtering';

import type { MealSlotCategoryKey, MealTypeWithSlots } from './meal-config-types';
import type { RecipeCategoryRecord } from './recipe-category-types';
import { recipeMatchesShuffleSlot } from './recipe-categories';
export { getShuffleCategory } from './recipe-categories';

export type ShuffleCategory = 'soup' | 'main' | 'side';
export type ShuffleProposalKey = 'A' | 'B' | 'C';

export interface ShuffleRecipe {
  id: string;
  category: string | null | undefined;
  category_id?: string | null;
  category_ids?: readonly string[];
  suitable_meal_type_ids?: readonly string[];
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
  /** Optionale Kategorien-Zuordnungstabelle für benutzerdefinierte Kategorien. */
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>;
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
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): Record<ShuffleCategory, CandidatePool<T>> {
  const pools = createEmptyPools<T>();
  const uniqueRecipes: T[] = [];
  const seenIds = new Set<string>();

  for (const recipe of recipes) {
    if (!recipe.id || seenIds.has(recipe.id)) continue;

    seenIds.add(recipe.id);
    uniqueRecipes.push(recipe);

    for (const category of CATEGORY_ORDER) {
      if (
        recipeMatchesShuffleSlot(
          recipe,
          { preferred_category_key: category },
          categoriesById,
        )
      ) {
        pools[category].recipes.push(recipe);
      }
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
    options.categoriesById,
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
    options.categoriesById,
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

export interface FlexibleShuffleSlotSpec {
  mealTypeId: string;
  mealTypeName: string;
  mealSlotId: string;
  slotKey: string;
  slotName: string;
  preferredCategoryKey: MealSlotCategoryKey;
  preferredCategoryId?: string | null;
}

export interface FlexibleShuffleProposal<T extends ShuffleRecipe> {
  key: ShuffleProposalKey;
  slots: FlexibleShuffleSlotSpec[];
  recipesBySlotId: Record<string, T | null>;
  unavailableReasons: Record<string, ShuffleUnavailableReason | undefined>;
}

/**
 * Prüft, ob ein Rezept zur gewünschten Mahlzeit passt.
 * Eine leere Zuordnung (`[]`) bedeutet universell passend für jede Mahlzeit.
 */
export function isRecipeSuitableForMealType(
  recipe: Pick<ShuffleRecipe, 'suitable_meal_type_ids'>,
  mealTypeId: string,
): boolean {
  const assigned = recipe.suitable_meal_type_ids ?? [];
  if (assigned.length === 0) return true;
  return assigned.includes(mealTypeId);
}

/**
 * Ermittelt ausschließlich aktive, nicht tagesweise ausgelassene Mahlzeiten-Gerichtsfelder.
 */
export function buildActiveShuffleSlotsForDate(
  activeMealStructure: readonly MealTypeWithSlots[],
  skippedMealTypeIds: ReadonlySet<string> = new Set(),
): FlexibleShuffleSlotSpec[] {
  const specs: FlexibleShuffleSlotSpec[] = [];

  for (const meal of activeMealStructure) {
    if (!meal.is_active || meal.archived_at !== null) continue;
    if (skippedMealTypeIds.has(meal.id)) continue;

    for (const slot of meal.slots) {
      if (!slot.is_active || slot.archived_at !== null) continue;
      specs.push({
        mealTypeId: meal.id,
        mealTypeName: meal.name,
        mealSlotId: slot.id,
        slotKey: slot.slot_key,
        slotName: slot.name,
        preferredCategoryKey: slot.preferred_category_key,
        preferredCategoryId: slot.preferred_category_id ?? null,
      });
    }
  }

  return specs;
}

function buildFlexibleSlotPool<T extends ShuffleRecipe>(
  spec: FlexibleShuffleSlotSpec,
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  recentlyCookedIds: ReadonlySet<string>,
  ignoreFamilyPreferences: boolean,
  categoriesById?: ReadonlyMap<string, RecipeCategoryRecord>,
): CandidatePool<T> {
  const uniqueRecipes: T[] = [];
  const seenIds = new Set<string>();

  for (const recipe of recipes) {
    if (!recipe.id || seenIds.has(recipe.id)) continue;
    seenIds.add(recipe.id);

    if (!isRecipeSuitableForMealType(recipe, spec.mealTypeId)) {
      continue;
    }

    if (
      !recipeMatchesShuffleSlot(
        recipe,
        {
          preferred_category_key: spec.preferredCategoryKey,
          preferred_category_id: spec.preferredCategoryId,
        },
        categoriesById,
      )
    ) {
      continue;
    }

    uniqueRecipes.push(recipe);
  }

  const preferenceCounts = getFamilyPreferenceMatchCounts(
    uniqueRecipes,
    ignoreFamilyPreferences ? [] : familyMemberIds,
    ignoreFamilyPreferences ? [] : preferences,
  );

  const familyCandidates: Candidate<T>[] = uniqueRecipes
    .map(recipe => {
      const counts = preferenceCounts.get(recipe.id);
      return {
        recipe,
        likes: counts?.likes ?? 0,
        dislikes: counts?.dislikes ?? 0,
      };
    })
    .filter(c => c.dislikes === 0);

  const eligible = familyCandidates.filter(
    c => !recentlyCookedIds.has(c.recipe.id),
  );

  let emptyReason: ShuffleUnavailableReason | undefined;
  if (eligible.length === 0) {
    if (uniqueRecipes.length === 0) {
      emptyReason = 'no-recipes-in-category';
    } else if (familyCandidates.length === 0) {
      emptyReason = 'excluded-by-family-preferences';
    } else {
      emptyReason = 'excluded-recently-cooked';
    }
  }

  return { recipes: uniqueRecipes, eligible, emptyReason };
}

export function createFlexibleShuffleProposals<T extends ShuffleRecipe>(
  slotSpecs: readonly FlexibleShuffleSlotSpec[],
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  options: ShuffleOptions = {},
): FlexibleShuffleProposal<T>[] {
  const recentlyCookedIds = new Set(options.recentlyCookedRecipeIds ?? []);
  const ignoreFamily = options.ignoreFamilyPreferences ?? false;
  const poolsBySlotId = new Map<string, CandidatePool<T>>();

  for (const spec of slotSpecs) {
    poolsBySlotId.set(
      spec.mealSlotId,
      buildFlexibleSlotPool(
        spec,
        recipes,
        familyMemberIds,
        preferences,
        recentlyCookedIds,
        ignoreFamily,
        options.categoriesById,
      ),
    );
  }

  const random = getRandomSource(options.seed);

  return PROPOSAL_KEYS.map(key => {
    const recipesBySlotId: Record<string, T | null> = {};
    const unavailableReasons: Record<string, ShuffleUnavailableReason | undefined> = {};
    const usedIds = new Set<string>();

    for (const spec of slotSpecs) {
      const pool = poolsBySlotId.get(spec.mealSlotId)!;
      const selection = selectCandidate(pool, random, usedIds);
      recipesBySlotId[spec.mealSlotId] = selection.recipe;
      if (selection.recipe) {
        usedIds.add(selection.recipe.id);
      } else if (selection.reason) {
        unavailableReasons[spec.mealSlotId] = selection.reason;
      }
    }

    return {
      key,
      slots: [...slotSpecs],
      recipesBySlotId,
      unavailableReasons,
    };
  });
}

export function reshuffleFlexibleProposalSlot<T extends ShuffleRecipe>(
  proposal: FlexibleShuffleProposal<T>,
  mealSlotId: string,
  recipes: readonly T[],
  familyMemberIds: readonly string[],
  preferences: readonly FamilyRecipePreferenceRow[],
  options: ShuffleOptions = {},
): FlexibleShuffleProposal<T> {
  const spec = proposal.slots.find(s => s.mealSlotId === mealSlotId);
  if (!spec) return proposal;

  const recentlyCookedIds = new Set(options.recentlyCookedRecipeIds ?? []);
  const ignoreFamily = options.ignoreFamilyPreferences ?? false;
  const pool = buildFlexibleSlotPool(
    spec,
    recipes,
    familyMemberIds,
    preferences,
    recentlyCookedIds,
    ignoreFamily,
    options.categoriesById,
  );

  const currentRecipe = proposal.recipesBySlotId[mealSlotId] ?? null;
  const excludedIds = new Set<string>();

  for (const otherSpec of proposal.slots) {
    if (otherSpec.mealSlotId === mealSlotId) continue;
    const otherRecipe = proposal.recipesBySlotId[otherSpec.mealSlotId];
    if (otherRecipe) excludedIds.add(otherRecipe.id);
  }
  if (currentRecipe) excludedIds.add(currentRecipe.id);

  const selection = selectCandidate(pool, getRandomSource(options.seed), excludedIds);

  if (
    !selection.recipe &&
    selection.reason === 'no-distinct-recipe-available' &&
    currentRecipe &&
    pool.eligible.some(c => c.recipe.id === currentRecipe.id)
  ) {
    return {
      ...proposal,
      recipesBySlotId: { ...proposal.recipesBySlotId },
      unavailableReasons: {
        ...proposal.unavailableReasons,
        [mealSlotId]: 'no-alternative-recipe',
      },
    };
  }

  const nextReasons = { ...proposal.unavailableReasons };
  if (selection.reason) {
    nextReasons[mealSlotId] = selection.reason;
  } else {
    delete nextReasons[mealSlotId];
  }

  return {
    ...proposal,
    recipesBySlotId: {
      ...proposal.recipesBySlotId,
      [mealSlotId]: selection.recipe,
    },
    unavailableReasons: nextReasons,
  };
}

