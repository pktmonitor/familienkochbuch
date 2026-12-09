import { describe, expect, it } from 'vitest';

import {
  createSeededRandom,
  createShuffleProposals,
  getShuffleCategory,
  getShuffleUnavailableMessage,
  reshuffleProposalCategory,
  type ShuffleRecipe,
} from './shuffle-service';

interface TestRecipe extends ShuffleRecipe {
  name: string;
}

const recipes: TestRecipe[] = [
  { id: 's1', name: 'Linsensuppe', category: 'Çorba / Başlangıç' },
  { id: 's2', name: 'Tomatensuppe', category: 'Suppe' },
  { id: 'm1', name: 'Ofengemüse mit Reis', category: 'Ana Yemek' },
  { id: 'm2', name: 'Gemüseauflauf', category: 'Hauptgericht' },
  { id: 'd1', name: 'Bulgur', category: 'Yan Yemek' },
  { id: 'd2', name: 'Kartoffeln', category: 'Beilage' },
];

describe('Shuffle-Service', () => {
  it('ordnet türkische und ältere deutsche Kategorien korrekt zu', () => {
    expect(getShuffleCategory('Ana Yemek')).toBe('main');
    expect(getShuffleCategory('Hauptgerichte')).toBe('main');
    expect(getShuffleCategory('Çorba / Başlangıç')).toBe('soup');
    expect(getShuffleCategory('Corba / Baslangic')).toBe('soup');
    expect(getShuffleCategory('Vorspeise')).toBe('soup');
    expect(getShuffleCategory('Yan Yemek')).toBe('side');
    expect(getShuffleCategory('Garnitür')).toBe('side');
    expect(getShuffleCategory('Beilagen')).toBe('side');
    expect(getShuffleCategory('soup')).toBe('soup');
    expect(getShuffleCategory('main')).toBe('main');
    expect(getShuffleCategory('side')).toBe('side');
    expect(getShuffleCategory('side_dish')).toBe('side');
    expect(getShuffleCategory('main course')).toBe('main');
  });

  it('ordnet unbekannte und kategorielose Rezepte keinem Slot zu', () => {
    expect(getShuffleCategory('Dessert')).toBeNull();
    expect(getShuffleCategory('Sonstiges')).toBeNull();
    expect(getShuffleCategory('Kategorisiz')).toBeNull();
    expect(getShuffleCategory('')).toBeNull();
    expect(getShuffleCategory(null)).toBeNull();
  });

  it('erzeugt drei Vorschläge mit Suppe, Hauptgericht und Beilage', () => {
    const proposals = createShuffleProposals(
      recipes,
      [],
      [],
      { seed: 123 },
    );

    expect(proposals.map(proposal => proposal.key)).toEqual([
      'A',
      'B',
      'C',
    ]);

    for (const proposal of proposals) {
      expect(proposal.slots.soup).not.toBeNull();
      expect(proposal.slots.main).not.toBeNull();
      expect(proposal.slots.side).not.toBeNull();

      const ids = [
        proposal.slots.soup?.id,
        proposal.slots.main?.id,
        proposal.slots.side?.id,
      ].filter((id): id is string => Boolean(id));

      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('erlaubt Wiederholungen zwischen verschiedenen Vorschlagskarten', () => {
    const oneRecipePerCategory: TestRecipe[] = [
      { id: 's1', name: 'Suppe', category: 'Çorba / Başlangıç' },
      { id: 'm1', name: 'Hauptgericht', category: 'Ana Yemek' },
      { id: 'd1', name: 'Beilage', category: 'Yan Yemek' },
    ];

    const proposals = createShuffleProposals(
      oneRecipePerCategory,
      [],
      [],
      { seed: 7 },
    );

    expect(proposals).toHaveLength(3);

    for (const proposal of proposals) {
      expect(proposal.slots.soup?.id).toBe('s1');
      expect(proposal.slots.main?.id).toBe('m1');
      expect(proposal.slots.side?.id).toBe('d1');
    }
  });

  it('schließt jedes Rezept aus, das eine berücksichtigte Person nicht mag, und lässt gemochte sowie neutrale zu', () => {
    const threeMains: TestRecipe[] = [
      { id: 'liked-main', name: 'Beliebtes Gericht', category: 'Hauptgericht' },
      { id: 'neutral-main', name: 'Neutrales Gericht', category: 'Hauptgericht' },
      { id: 'disliked-main', name: 'Nicht gemochtes Gericht', category: 'Hauptgericht' },
    ];

    const preferences = [
      {
        member_id: 'member-1',
        recipe_id: 'liked-main',
        preference: 'likes' as const,
      },
      {
        member_id: 'member-2',
        recipe_id: 'disliked-main',
        preference: 'dislikes' as const,
      },
    ];

    let likedHits = 0;
    let neutralHits = 0;

    for (let seed = 1; seed <= 40; seed += 1) {
      const proposal = createShuffleProposals(
        threeMains,
        ['member-1', 'member-2'],
        preferences,
        { seed },
      )[0];

      expect(proposal.slots.main?.id).not.toBe('disliked-main');
      if (proposal.slots.main?.id === 'liked-main') likedHits += 1;
      if (proposal.slots.main?.id === 'neutral-main') neutralHits += 1;
    }

    expect(likedHits).toBeGreaterThan(0);
    expect(neutralHits).toBeGreaterThan(0);
  });

  it('berücksichtigt nur ausgewählte Familienmitglieder und ignoriert Dislikes nicht ausgewählter Personen', () => {
    const twoMains: TestRecipe[] = [
      { id: 'm1', name: 'Gemüseauflauf', category: 'Hauptgericht' },
      { id: 'm2', name: 'Linsenpfanne', category: 'Hauptgericht' },
    ];

    const preferences = [
      // Nicht ausgewählte Person mag m1 nicht:
      {
        member_id: 'member-unselected',
        recipe_id: 'm1',
        preference: 'dislikes' as const,
      },
      // Ausgewählte Person mag m2 nicht:
      {
        member_id: 'member-selected',
        recipe_id: 'm2',
        preference: 'dislikes' as const,
      },
    ];

    for (let seed = 1; seed <= 10; seed += 1) {
      const proposal = createShuffleProposals(
        twoMains,
        ['member-selected'],
        preferences,
        { seed },
      )[0];

      expect(proposal.slots.main?.id).toBe('m1');
      expect(proposal.unavailableReasons.main).toBeUndefined();
    }
  });

  it('ignoriert Likes und Dislikes im Zufallsmodus vollständig', () => {
    const onlyMain: TestRecipe[] = [
      { id: 'm1', name: 'Abgelehntes Hauptgericht', category: 'Ana Yemek' },
    ];

    const proposal = createShuffleProposals(
      onlyMain,
      ['member-1', 'member-2'],
      [{
        member_id: 'member-1',
        recipe_id: 'm1',
        preference: 'dislikes',
      }],
      {
        seed: 12,
        ignoreFamilyPreferences: true,
      },
    )[0];

    expect(proposal.slots.main?.id).toBe('m1');
    expect(proposal.unavailableReasons.main).toBeUndefined();
  });

  it('meldet excluded-by-family-preferences, wenn alle Rezepte einer Kategorie abgelehnt wurden', () => {
    const mainRecipes = recipes.filter(
      recipe => recipe.category === 'Ana Yemek' ||
        recipe.category === 'Hauptgericht',
    );

    const preferences = mainRecipes.map(recipe => ({
      member_id: 'member-1',
      recipe_id: recipe.id,
      preference: 'dislikes' as const,
    }));

    const proposal = createShuffleProposals(
      recipes,
      ['member-1'],
      preferences,
      { seed: 12 },
    )[0];

    expect(proposal.slots.main).toBeNull();
    expect(proposal.unavailableReasons.main).toBe(
      'excluded-by-family-preferences',
    );
  });

  it('meldet eine Kategorie ohne gespeicherte Rezepte', () => {
    const proposal = createShuffleProposals(
      recipes.filter(recipe => recipe.id !== 'd1' && recipe.id !== 'd2'),
      [],
      [],
      { seed: 15 },
    )[0];

    expect(proposal.slots.side).toBeNull();
    expect(proposal.unavailableReasons.side).toBe(
      'no-recipes-in-category',
    );
  });

  it('schließt kürzlich gekochte Rezepte aus allen Vorschlägen aus', () => {
    const proposals = createShuffleProposals(
      recipes,
      [],
      [],
      {
        seed: 10,
        recentlyCookedRecipeIds: ['m1'],
      },
    );

    for (const proposal of proposals) {
      expect(proposal.slots.main?.id).not.toBe('m1');
    }
  });

  it('meldet, wenn alle passenden Rezepte kürzlich gekocht wurden', () => {
    const proposals = createShuffleProposals(
      recipes,
      [],
      [],
      {
        seed: 11,
        recentlyCookedRecipeIds: ['s1', 's2'],
      },
    );

    expect(proposals[0].slots.soup).toBeNull();
    expect(proposals[0].unavailableReasons.soup).toBe(
      'excluded-recently-cooked',
    );
  });

  it('beachtet den Ausschluss kürzlich gekochter Rezepte beim Neumischen', () => {
    const proposal = createShuffleProposals(
      recipes,
      [],
      [],
      { seed: 12 },
    )[0];

    const remixed = reshuffleProposalCategory(
      proposal,
      'main',
      recipes,
      [],
      [],
      {
        seed: 13,
        recentlyCookedRecipeIds: ['m1', 'm2'],
      },
    );

    expect(remixed.slots.main).toBeNull();
    expect(remixed.unavailableReasons.main).toBe(
      'excluded-recently-cooked',
    );
  });

  it('gewichtet positive Familienvorlieben stärker als neutrale Rezepte', () => {
    const mainRecipes: TestRecipe[] = [
      { id: 'neutral', name: 'Neutrales Gericht', category: 'Ana Yemek' },
      { id: 'liked', name: 'Lieblingsgericht', category: 'Ana Yemek' },
    ];

    const proposal = createShuffleProposals(
      mainRecipes,
      ['member-1'],
      [{
        member_id: 'member-1',
        recipe_id: 'liked',
        preference: 'likes',
      }],
      { seed: 1 },
    )[0];

    // Seed 1 liefert beim ersten Zufallswert einen Wert im
    // zusätzlichen Gewichtsbereich des Lieblingsgerichts.
    expect(proposal.slots.main?.id).toBe('liked');
  });

  it('erzeugt bei gleichem Seed identische Vorschläge', () => {
    const first = createShuffleProposals(
      recipes,
      [],
      [],
      { seed: 98765 },
    );

    const second = createShuffleProposals(
      recipes,
      [],
      [],
      { seed: 98765 },
    );

    const ids = (proposalSet: typeof first) =>
      proposalSet.map(proposal => ({
        key: proposal.key,
        soup: proposal.slots.soup?.id ?? null,
        main: proposal.slots.main?.id ?? null,
        side: proposal.slots.side?.id ?? null,
      }));

    expect(ids(first)).toEqual(ids(second));
  });

  it('erzeugt mit einem Seed eine reproduzierbare Zufallsfolge', () => {
    const first = createSeededRandom(42);
    const second = createSeededRandom(42);

    expect([first(), first(), first()]).toEqual([
      second(),
      second(),
      second(),
    ]);
  });

  it('mischt nur die ausgewählte Kategorie neu', () => {
    const proposal = createShuffleProposals(
      recipes,
      [],
      [],
      { seed: 24 },
    )[0];

    const originalSoup = proposal.slots.soup;
    const originalMain = proposal.slots.main;
    const originalSide = proposal.slots.side;

    const remixed = reshuffleProposalCategory(
      proposal,
      'main',
      recipes,
      [],
      [],
      { seed: 25 },
    );

    expect(remixed.key).toBe(proposal.key);
    expect(remixed.slots.soup).toBe(originalSoup);
    expect(remixed.slots.side).toBe(originalSide);
    expect(remixed.slots.main?.id).not.toBe(originalMain?.id);

    // Der ursprüngliche Vorschlag wird nicht verändert.
    expect(proposal.slots.main).toBe(originalMain);
  });

  it('behält das bisherige Gericht, wenn es keine Alternative gibt', () => {
    const onlyMain: TestRecipe[] = [
      { id: 'only', name: 'Einziges Hauptgericht', category: 'Ana Yemek' },
    ];

    const proposal = createShuffleProposals(
      onlyMain,
      [],
      [],
      { seed: 30 },
    )[0];

    const remixed = reshuffleProposalCategory(
      proposal,
      'main',
      onlyMain,
      [],
      [],
      { seed: 31 },
    );

    expect(remixed.slots.main?.id).toBe('only');
    expect(remixed.unavailableReasons.main).toBe(
      'no-alternative-recipe',
    );
    expect(proposal.unavailableReasons.main).toBeUndefined();
  });

  it('liefert verständliche Meldungen für fehlende Kandidaten', () => {
    expect(
      getShuffleUnavailableMessage('no-recipes-in-category'),
    ).toContain('keine Rezepte');

    expect(
      getShuffleUnavailableMessage('excluded-by-family-preferences'),
    ).toContain('Familienvorlieben');

    expect(
      getShuffleUnavailableMessage('no-alternative-recipe'),
    ).toContain('kein anderes passendes Rezept');
  });
});
