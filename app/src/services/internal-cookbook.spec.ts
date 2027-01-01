import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COOKBOOK_CUISINES,
  FEATURED_DEMO_RECIPES,
  filterCookbookRecipes,
  INTERNAL_COOKBOOK_RECIPES,
} from './cookbook';
import { DatabaseService } from './database-service';
import { DemoOnboardingService } from './demo-onboarding-service';
import { RecipeRepository } from './recipe-repository';
import { RECIPE_CATEGORY_IDS } from './recipe-category-types';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';

describe('Internes Kochbuch (60 Rezepte) & logische Kochreihenfolge', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      await db.close();
    }
  });

  async function initFreshDb(): Promise<TestSqlJsConnection> {
    const db = await createRawSqlJsConnection();
    openDbs.push(db);
    await DatabaseService.getInstance().runSchemaMigration(db);
    vi.spyOn(DatabaseService.getInstance(), 'getDatabase').mockResolvedValue(db);
    return db;
  }

  it('enthält 60 eindeutige, urheberrechtsfreie Rezepte (je 10 pro Küche) mit vollständigen Angaben', () => {
    expect(INTERNAL_COOKBOOK_RECIPES).toHaveLength(60);
    expect(FEATURED_DEMO_RECIPES).toHaveLength(6);

    const validCategories = new Set<string>(Object.values(RECIPE_CATEGORY_IDS));
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const cuisine of COOKBOOK_CUISINES) {
      const ofCuisine = INTERNAL_COOKBOOK_RECIPES.filter(r => r.cuisine === cuisine);
      expect(ofCuisine).toHaveLength(10);
    }

    for (const recipe of INTERNAL_COOKBOOK_RECIPES) {
      expect(seenIds.has(recipe.id)).toBe(false);
      seenIds.add(recipe.id);

      const nameKey = recipe.name.trim().toLowerCase();
      expect(seenNames.has(nameKey)).toBe(false);
      seenNames.add(nameKey);

      expect(validCategories.has(recipe.category_id)).toBe(true);
      expect(recipe.default_servings).toBeGreaterThan(0);
      expect(recipe.preparation_minutes).toBeGreaterThan(0);
      expect(recipe.cooking_minutes).toBeGreaterThanOrEqual(0);
      expect(recipe.ingredients.length).toBeGreaterThanOrEqual(4);
      expect(recipe.steps.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('hält bei allen 60 Rezepten eine logische Kochreihenfolge ein (Ofen niemals in Schritt 1 vorheizen)', () => {
    for (const recipe of INTERNAL_COOKBOOK_RECIPES) {
      expect(recipe.steps[0].toLowerCase()).not.toContain('vorheizen');

      const preheatIndex = recipe.steps.findIndex(step =>
        step.toLowerCase().includes('vorheizen'),
      );
      if (preheatIndex !== -1) {
        // Erst Zutaten vorbereiten & in die Form geben, dann Ofen einschalten
        expect(preheatIndex).toBeGreaterThanOrEqual(2);
      }
    }

    const auflauf = INTERNAL_COOKBOOK_RECIPES.find(r =>
      r.name.toLowerCase().includes('kartoffelauflauf'),
    );
    expect(auflauf).toBeDefined();
    if (!auflauf) return;

    const preheatIdx = auflauf.steps.findIndex(s => s.toLowerCase().includes('vorheizen'));
    const peelIdx = auflauf.steps.findIndex(s => s.toLowerCase().includes('kartoffeln schälen'));
    const layerIdx = auflauf.steps.findIndex(s => s.toLowerCase().includes('schichten'));
    expect(peelIdx).toBe(0);
    expect(layerIdx).toBeLessThan(preheatIdx);
  });

  it('filtert zuverlässig nach Küche, Tag und Zutat', () => {
    const turkishSoups = filterCookbookRecipes(INTERNAL_COOKBOOK_RECIPES, {
      cuisine: 'Türkisch',
      tag: 'Eintopf/Suppe',
    });
    expect(turkishSoups.length).toBeGreaterThanOrEqual(3);
    expect(turkishSoups.every(r => r.cuisine === 'Türkisch')).toBe(true);

    const byIngredient = filterCookbookRecipes(INTERNAL_COOKBOOK_RECIPES, {
      query: 'Kichererbsen',
    });
    expect(byIngredient.length).toBeGreaterThanOrEqual(1);
    expect(
      byIngredient.some(r => r.name.toLowerCase().includes('kichererbsen')),
    ).toBe(true);
  });

  it('übernimmt Rezepte selektiv idempotent als eigene, frei anpassbare Rezepte und schützt sie beim Demo-Entfernen', async () => {
    await initFreshDb();
    const service = new DemoOnboardingService();
    const recipeRepo = new RecipeRepository();

    // Ein einzelnes Rezept (Kartoffelauflauf) als eigenes Rezept übernehmen
    const auflauf = INTERNAL_COOKBOOK_RECIPES.find(r =>
      r.id === '25000000-0000-4000-8000-000000000003',
    )!;
    const first = await service.addCookbookRecipeToCollection(auflauf.id, { markAsDemo: false });
    expect(first).toBe('inserted');

    const duplicate = await service.addCookbookRecipeToCollection(auflauf.id, { markAsDemo: false });
    expect(duplicate).toBe('already_exists');

    // Frei anpassen (wie im RecipeFormModal)
    const loaded = await recipeRepo.getById(auflauf.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.is_demo).toBe(false);

    await recipeRepo.update(auflauf.id, {
      name: 'Unser Familien-Kartoffelauflauf mit Lauch',
      description: 'Angepasst aus dem internen Kochbuch',
      category: loaded!.category,
      category_id: loaded!.category_id,
      category_ids: loaded!.category_ids,
      suitable_meal_type_ids: loaded!.suitable_meal_type_ids,
      default_servings: 6,
      preparation_minutes: loaded!.preparation_minutes,
      cooking_minutes: loaded!.cooking_minutes,
      ingredients: [
        ...loaded!.ingredients.map(i => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
        })),
        { name: 'Lauch', quantity: 1, unit: 'Stange' },
      ],
      steps: [...loaded!.steps],
    });

    const updated = await recipeRepo.getById(auflauf.id);
    expect(updated?.name).toBe('Unser Familien-Kartoffelauflauf mit Lauch');
    expect(updated?.default_servings).toBe(6);
    expect(updated?.ingredients.some(i => i.name === 'Lauch')).toBe(true);

    // Demo-Batch laden (Auflauf wird nicht überschrieben!) und danach Demo entfernen
    const demoLoad = await service.loadDemoRecipes();
    expect(demoLoad.insertedCount).toBe(5);
    expect(demoLoad.skippedExistingCount).toBe(1);

    const removeResult = await service.removeDemoRecipes();
    expect(removeResult.deletedCount).toBe(5);

    // Angepasster Kartoffelauflauf bleibt unberührt erhalten!
    const stillThere = await recipeRepo.getById(auflauf.id);
    expect(stillThere?.name).toBe('Unser Familien-Kartoffelauflauf mit Lauch');
    expect(stillThere?.is_demo).toBe(false);

    // Ganze Küche (alle 10 türkischen Rezepte) übernehmen
    const turkishIds = INTERNAL_COOKBOOK_RECIPES.filter(r => r.cuisine === 'Türkisch').map(r => r.id);
    const batchResult = await service.addCookbookRecipesToCollection(turkishIds, {
      markAsDemo: false,
    });
    expect(batchResult.insertedCount).toBe(10);

    const existing = await service.getExistingCookbookRecipeIds();
    expect(existing.size).toBe(11);
  });
});
