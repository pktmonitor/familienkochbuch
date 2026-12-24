import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import {
  createRepositoryVoiceShoppingAdapter,
  DisabledLocalLlmBackend,
  LocalVoiceAiService,
} from './local-voice-service';
import { PantryRepository } from './pantry-repository';
import { RecipeRepository } from './recipe-repository';
import { SharedTimerService } from './shared-timer-service';
import { ShoppingRepository } from './shopping-repository';
import { createRawSqlJsConnection, type TestSqlJsConnection } from './test-sqljs-helper';
import {
  matchLocalRecipes,
  parseVoiceCommand,
  sanitizeVoiceInputText,
} from './voice-command-parser';

describe('Lokale Sprachsteuerung und lokale KI (PROMPT 19)', () => {
  const openDbs: TestSqlJsConnection[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    LocalVoiceAiService.getInstance().setLocalLlmBackend(new DisabledLocalLlmBackend());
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

  it('erkennt Vorratsbefehle mit deutschen Zahlwörtern und mehreren Artikeln', () => {
    const parsed = parseVoiceCommand('Füge zwei Liter Milch und sechs Eier zum Vorrat hinzu.');
    expect(parsed.kind).toBe('pantry_add');
    if (parsed.kind !== 'pantry_add') return;

    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({ name: 'Milch', quantity: 2, unit: 'l' });
    expect(parsed.items[1]).toMatchObject({ name: 'Eier', quantity: 6, unit: 'Stück' });
  });

  it('erkennt Einkaufslistenbefehle für mehrere Artikel inklusive Kategorievorschlag', () => {
    const parsed = parseVoiceCommand('Setze Milch, Butter und Eier auf meine Einkaufsliste.');
    expect(parsed.kind).toBe('shopping_add');
    if (parsed.kind !== 'shopping_add') return;

    expect(parsed.items.map(i => i.name)).toEqual(['Milch', 'Butter', 'Eier']);
    expect(parsed.items[0].categorySuggestion).toBe('Milchprodukte');
  });

  it('erkennt Timer-, Kochmodus-, Rezeptentwurf- und Erklärbefehle', () => {
    const timer = parseVoiceCommand('Stelle einen Timer auf 15 Minuten.');
    expect(timer.kind).toBe('timer_start');
    if (timer.kind === 'timer_start') {
      expect(timer.durationMs).toBe(15 * 60 * 1000);
    }

    const next = parseVoiceCommand('Gehe zum nächsten Kochschritt.');
    expect(next.kind).toBe('cooking_next_step');

    const prev = parseVoiceCommand('Vorheriger Schritt.');
    expect(prev.kind).toBe('cooking_prev_step');

    const start = parseVoiceCommand('Starte den Kochmodus für das Hähnchengericht.');
    expect(start.kind).toBe('cooking_start');

    const explain = parseVoiceCommand('Erkläre mir, wie ich Lasagne zubereite.');
    expect(explain.kind).toBe('recipe_explain');
    if (explain.kind === 'recipe_explain') {
      expect(explain.query.toLowerCase()).toContain('lasagne');
    }

    const draft = parseVoiceCommand(
      'Ich möchte einen einfachen Kartoffelauflauf mit Käse und Sahne für vier Personen.',
    );
    expect(draft.kind).toBe('recipe_create_draft');
    if (draft.kind === 'recipe_create_draft') {
      expect(draft.draft.isDraft).toBe(true);
      expect(draft.draft.name).toBe('Kartoffelauflauf');
      expect(draft.draft.default_servings).toBe(4);
      expect(draft.draft.preparation_minutes).toBe(0);
      expect(draft.draft.cooking_minutes).toBe(0);
      expect(draft.draft.ingredients.map(i => i.name)).toEqual(
        expect.arrayContaining(['Kartoffeln', 'Käse', 'Sahne']),
      );
      expect(draft.draft.aiGeneratedNotice).toContain('nicht erfunden');
    }
  });

  it('weist ungültige Timer-Dauern, leere Texte und Steuerzeichen sauber ab', () => {
    expect(parseVoiceCommand('').kind).toBe('unknown');
    expect(parseVoiceCommand('Stelle einen Timer auf 30 Stunden.').kind).toBe('unknown');

    const sanitized = sanitizeVoiceInputText(`  Hallo\u0000Welt\t\n${'a'.repeat(1200)}`);
    expect(sanitized.includes('\u0000')).toBe(false);
    expect(sanitized.length).toBe(1000);
  });

  it('speichert Einstellungen in app_settings und bleibt standardmäßig deaktiviert', async () => {
    await initFreshDb();
    const service = LocalVoiceAiService.getInstance();

    const defaults = await service.loadSettings();
    expect(defaults.enabled).toBe(false);
    expect(defaults.preferredSpeechEngine).toBe('android-on-device');

    await service.saveSettings({
      enabled: true,
      showMicShortcut: true,
      preferredSpeechEngine: 'text-only',
      locale: 'de-DE',
    });

    const reloaded = await service.loadSettings();
    expect(reloaded.enabled).toBe(true);
    expect(reloaded.preferredSpeechEngine).toBe('text-only');
  });

  it('arbeitet über bestehende PantryRepository-, ShoppingRepository- und Timer-Schnittstellen ohne parallele Datenbank', async () => {
    await initFreshDb();
    const service = LocalVoiceAiService.getInstance();
    const pantryRepo = new PantryRepository();
    const shoppingRepo = new ShoppingRepository();
    const recipeRepo = new RecipeRepository();
    const timerService = SharedTimerService.getInstance();

    await pantryRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });
    const recipeId = await recipeRepo.create({
      name: 'Cremiges Hähnchencurry',
      description: 'Schnelles Hähnchengericht',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 25,
      ingredients: [{ name: 'Hähnchenbrust', quantity: 500, unit: 'g' }],
      steps: ['Hähnchen schneiden.', 'In der Pfanne anbraten.'],
    });

    const pantryItems = await pantryRepo.getAllItems();
    const recipes = await recipeRepo.getAll();

    // Vorschau erkennt vorhandene Milch zum Aufstocken (noch keine DB-Änderung!)
    const pantryProposal = await service.analyzeCommand(
      'Füge zwei Liter Milch und sechs Eier zum Vorrat hinzu.',
      { recipes, pantryItems },
    );
    expect(pantryProposal.requiresConfirmation).toBe(true);
    expect(pantryProposal.warnings.length).toBeGreaterThan(0);
    expect((await pantryRepo.getAllItems()).length).toBe(1);

    if (pantryProposal.intent.kind === 'pantry_add') {
      const result = await service.applyApprovedPantryAdditions(
        pantryProposal.intent.items,
        pantryRepo,
      );
      expect(result).toEqual({ createdCount: 1, updatedCount: 1 });
    }
    const updatedPantry = await pantryRepo.getAllItems();
    const milk = updatedPantry.find(i => i.name === 'Milch');
    const eggs = updatedPantry.find(i => i.name === 'Eier');
    expect(milk?.quantity).toBe(3);
    expect(eggs?.quantity).toBe(6);

    // Einkaufsliste nutzt direkt bestehendes ShoppingRepository
    const adapter = createRepositoryVoiceShoppingAdapter(shoppingRepo);
    await adapter.addApprovedItems([
      { name: 'Milch', quantity: 1, unit: 'l', category: 'Milchprodukte' },
      { name: 'Butter', quantity: 1, unit: 'Stück', category: 'Milchprodukte' },
    ]);
    await adapter.addApprovedItems([
      { name: 'Milch', quantity: 2, unit: 'l', category: 'Milchprodukte' },
    ]);
    const shoppingList = (await shoppingRepo.listItems({ includeArchived: false })).filter(
      item => item.status === 'open',
    );
    expect(shoppingList).toHaveLength(2);
    expect(shoppingList.find(i => i.name === 'Milch')?.quantity).toBe(3);

    // Timer startet über bestehenden SharedTimerService
    await service.applyApprovedTimer('Nudeln', 10 * 60 * 1000, timerService);
    const timers = await timerService.listTimers({ includeFinished: true });
    expect(timers).toHaveLength(1);
    expect(timers[0].title).toBe('Nudeln');
    expect(timers[0].duration_ms).toBe(10 * 60 * 1000);

    // Fuzzy-Suche findet Hähnchengericht lokal
    const matches = matchLocalRecipes('das Hähnchengericht', recipes);
    expect(matches[0]?.id).toBe(recipeId);

    // Nicht vorhandenes Rezept wird ehrlich als fehlend gemeldet
    const missing = await service.analyzeCommand('Erkläre mir, wie ich Lasagne zubereite.', {
      recipes,
      pantryItems: updatedPantry,
    });
    expect(missing.selectedRecipe).toBeNull();
    expect(missing.warnings[0]).toContain('kein Rezept');
  });
});
