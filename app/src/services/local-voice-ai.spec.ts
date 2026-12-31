import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database-service';
import {
  createWebFallbackCapabilities,
  getOfflineTtsStatus,
  speakLocalOffline,
  startLocalOnDeviceListening,
} from './local-voice-plugin';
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
    expect(defaults.ttsEnabled).toBe(false);
    expect(defaults.preferredSpeechEngine).toBe('android-on-device');

    await service.saveSettings({
      enabled: true,
      showMicShortcut: true,
      ttsEnabled: true,
      preferredSpeechEngine: 'text-only',
      locale: 'de-DE',
    });

    const reloaded = await service.loadSettings();
    expect(reloaded.enabled).toBe(true);
    expect(reloaded.ttsEnabled).toBe(true);
    expect(reloaded.preferredSpeechEngine).toBe('text-only');
  });

  it('routet komplexe natürliche Sprache über interpretCommand an das lokale LLM und behält den Regel-Parser für einfache Befehle', async () => {
    const service = LocalVoiceAiService.getInstance();
    const interpretSpy = vi.fn(async () => ({
      kind: 'shopping_add' as const,
      rawText: 'Wir haben kaum noch Nudeln daheim, kannst du bitte zwei Packungen besorgen?',
      items: [{ name: 'Nudeln', quantity: 2, unit: 'Packung' }],
      source: 'local-llm' as const,
    }));

    service.setLocalLlmBackend({
      id: 'fake-local-llm',
      displayName: 'Fake Local LLM',
      isLocalOnly: true,
      isAvailable: () => true,
      generateRecipeDraft: vi.fn(async () => null),
      explainRecipe: vi.fn(async () => null),
      interpretCommand: interpretSpy,
    });

    // Einfacher Befehl → schneller deterministischer Parser, LLM wird nicht unnötig aufgerufen
    const simple = await service.analyzeCommand('Stelle einen Timer auf 10 Minuten.', {
      recipes: [],
      pantryItems: [],
    });
    expect(simple.intent.kind).toBe('timer_start');
    expect(interpretSpy).not.toHaveBeenCalled();

    // Komplexe natürliche Sprache → lokales LLM liefert strukturierten Vorschlag zur Bestätigung
    const complex = await service.analyzeCommand(
      'Wir haben kaum noch Nudeln daheim, kannst du bitte zwei Packungen besorgen?',
      { recipes: [], pantryItems: [] },
    );
    expect(interpretSpy).toHaveBeenCalledTimes(1);
    expect(complex.intent.kind).toBe('shopping_add');
    expect(complex.requiresConfirmation).toBe(true);
    if (complex.intent.kind === 'shopping_add') {
      expect(complex.intent.source).toBe('local-llm');
      expect(complex.intent.items[0]).toMatchObject({ name: 'Nudeln', quantity: 2, unit: 'Packung' });
    }
  });

  it('blockiert Cloud-Spracherkennung und Online-Sprachsynthese konsequent im Web-Fallback', async () => {
    const caps = createWebFallbackCapabilities();
    expect(caps.cloudFallbackForbidden).toBe(true);
    expect(caps.onDeviceSpeechAvailable).toBe(false);
    expect(caps.germanOfflinePackStatus).toBe('missing');
    expect(caps.offlineTtsAvailable).toBe(false);

    const listenRes = await startLocalOnDeviceListening('de-DE');
    expect(listenRes.engine).toBe('none');
    expect(listenRes.errorCode).toBe('ON_DEVICE_UNAVAILABLE');

    const ttsStatus = await getOfflineTtsStatus();
    expect(ttsStatus.available).toBe(false);
    expect(ttsStatus.cloudVoicesBlocked).toBe(true);

    const speakRes = await speakLocalOffline('Hallo Test');
    expect(speakRes.ok).toBe(false);
    expect(speakRes.errorCode).toBe('OFFLINE_TTS_UNAVAILABLE');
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

  it('erkennt Phase-24E-Befehle für Vorratsabfrage, fehlende Zutaten, Wochenplan, Timer und Kontext-Erklärungen', () => {
    const eggsQuery = parseVoiceCommand('Wie viele Eier haben wir noch?');
    expect(eggsQuery).toMatchObject({ kind: 'pantry_query', mode: 'item_lookup', query: 'Eier' });

    const expiringQuery = parseVoiceCommand('Welche Lebensmittel laufen bald ab?');
    expect(expiringQuery).toMatchObject({ kind: 'pantry_query', mode: 'expiring_soon' });

    const missingTomorrow = parseVoiceCommand('Füge die fehlenden Zutaten für morgen hinzu.');
    expect(missingTomorrow).toMatchObject({ kind: 'shopping_missing', scope: 'tomorrow' });

    const missingRecipe = parseVoiceCommand('Was fehlt für den Kartoffelauflauf?');
    expect(missingRecipe).toMatchObject({ kind: 'shopping_missing', scope: 'recipe' });
    if (missingRecipe.kind === 'shopping_missing') {
      expect(missingRecipe.recipeQuery.toLowerCase()).toContain('kartoffelauflauf');
    }

    const weekly = parseVoiceCommand('Schlage mir fünf Abendessen für nächste Woche vor.');
    expect(weekly).toMatchObject({
      kind: 'weekly_plan_suggest',
      count: 5,
      nextWeek: true,
      vegetarianOnly: false,
    });

    const weeklyVeg = parseVoiceCommand('Plane vegetarische Gerichte mit meinem aktuellen Vorrat.');
    expect(weeklyVeg).toMatchObject({
      kind: 'weekly_plan_suggest',
      vegetarianOnly: true,
      preferPantry: true,
    });

    const timerStatus = parseVoiceCommand('Wie lange läuft der Timer noch?');
    expect(timerStatus.kind).toBe('timer_status');

    const timerPause = parseVoiceCommand('Pausiere den Timer für die Lasagne.');
    expect(timerPause).toMatchObject({ kind: 'timer_control', action: 'pause' });
    if (timerPause.kind === 'timer_control') {
      expect(timerPause.query.toLowerCase()).toContain('lasagne');
    }

    expect(parseVoiceCommand('Erkläre mir Schritt 3.').kind).toBe('recipe_explain');
    expect(parseVoiceCommand('Warum muss der Teig ruhen?').kind).toBe('recipe_explain');
    expect(parseVoiceCommand('Wie kann ich das Rezept weniger scharf machen?').kind).toBe('recipe_explain');
    expect(parseVoiceCommand('Welche Zutaten kann ich ersetzen?').kind).toBe('recipe_explain');

    const bakeDraft = parseVoiceCommand(
      'Erstelle mir einen Kartoffelauflauf für vier Personen mit Käse und Sahne.',
    );
    expect(bakeDraft.kind).toBe('recipe_create_draft');
  });

  it('berechnet Vorratsabfragen, fehlende Einkaufslistenartikel, Wochenplanvorschläge und Timer-Steuerung über bestehende Dienste', async () => {
    await initFreshDb();
    const service = LocalVoiceAiService.getInstance();
    const pantryRepo = new PantryRepository();
    const shoppingRepo = new ShoppingRepository();
    const recipeRepo = new RecipeRepository();
    const timerService = SharedTimerService.getInstance();

    const soonDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const laterDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    await pantryRepo.createItem({
      name: 'Kartoffeln',
      quantity: 500,
      unit: 'g',
      storage_location_id: null,
      best_before_date: laterDate,
    });
    await pantryRepo.createItem({
      name: 'Sahne',
      quantity: 200,
      unit: 'ml',
      storage_location_id: null,
      best_before_date: soonDate,
    });
    await pantryRepo.createItem({
      name: 'Käse',
      quantity: 200,
      unit: 'g',
      storage_location_id: null,
      best_before_date: soonDate,
    });

    const gratinId = await recipeRepo.create({
      name: 'Kartoffelauflauf',
      description: 'Cremig',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 35,
      ingredients: [
        { name: 'Kartoffeln', quantity: 1000, unit: 'g' },
        { name: 'Sahne', quantity: 200, unit: 'ml' },
        { name: 'Käse', quantity: 200, unit: 'g' },
      ],
      steps: ['Kartoffeln schneiden.', 'Mit Sahne übergießen.', 'Überbacken.'],
    });
    const dislikedId = await recipeRepo.create({
      name: 'Rosenkohlpfanne',
      description: 'Mit Rosenkohl',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [{ name: 'Rosenkohl', quantity: 500, unit: 'g' }],
      steps: ['Rosenkohl anbraten.'],
    });
    const meatId = await recipeRepo.create({
      name: 'Hähnchengeschnetzeltes',
      description: 'Mit Hähnchen',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 20,
      ingredients: [{ name: 'Hähnchenbrust', quantity: 500, unit: 'g' }],
      steps: ['Hähnchen braten.'],
    });

    const fullRecipes = (
      await Promise.all([
        recipeRepo.getById(gratinId),
        recipeRepo.getById(dislikedId),
        recipeRepo.getById(meatId),
      ])
    ).filter((r): r is NonNullable<typeof r> => r !== null);
    const recipes = fullRecipes;
    const pantryItems = await pantryRepo.getAllItems();

    // 1. Vorratsabfrage: Artikel & bald ablaufende Lebensmittel
    const lookup = service.queryPantryItems('item_lookup', 'Kartoffeln', pantryItems);
    expect(lookup).toHaveLength(1);
    expect(lookup[0].quantityDisplay).toBe('500 g');

    const expiring = service.queryPantryItems('expiring_soon', '', pantryItems);
    expect(expiring.map(e => e.name)).toEqual(expect.arrayContaining(['Sahne', 'Käse']));
    expect(expiring.map(e => e.name)).not.toContain('Kartoffeln');

    // 2. Fehlende Zutaten: zieht Vorrat (500 g) und offene Einkaufsliste (200 g) sauber ab
    await shoppingRepo.applyApprovedAdditions([
      {
        mode: 'create',
        name: 'Kartoffeln',
        quantity: 200,
        unit: 'g',
        category: 'Obst & Gemüse',
        note: 'Test',
      },
    ]);
    const openShopping = (await shoppingRepo.listItems({ includeArchived: false })).filter(
      i => i.status === 'open',
    );
    const missing = service.buildMissingShoppingPreview({
      scope: 'recipe',
      recipeQuery: 'Kartoffelauflauf',
      recipes,
      pantryItems,
      openShoppingItems: openShopping,
      plannedMealsToday: [],
      plannedMealsTomorrow: [],
    });
    expect(missing.items).toHaveLength(1);
    expect(missing.items[0].name).toBe('Kartoffeln');
    expect(missing.items[0].additionalQuantity).toBe(300);
    expect(missing.items[0].additionalUnit).toBe('g');

    // 3. Wochenplanvorschläge: schließt dislikes aus, filtert vegetarisch, bewertet kürzlich gekocht ab
    const suggestions = service.buildWeeklyPlanSuggestions({
      count: 5,
      vegetarianOnly: true,
      preferPantry: true,
      nextWeek: true,
      recipes,
      pantryItems,
      familyMembers: [
        {
          id: 'm1',
          name: 'Kind',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
      familyPreferences: [
        { id: 'p1', member_id: 'm1', recipe_id: dislikedId, preference: 'dislikes' },
        { id: 'p2', member_id: 'm1', recipe_id: gratinId, preference: 'likes' },
      ],
      latestCookedAtByRecipe: new Map(),
    });
    expect(suggestions.map(s => s.recipeId)).toEqual([gratinId]);
    expect(suggestions.map(s => s.recipeId)).not.toContain(dislikedId);
    expect(suggestions.map(s => s.recipeId)).not.toContain(meatId);

    // 4. Timer abfragen & steuern über bestehenden SharedTimerService
    const createdTimer = await timerService.createTimer({
      title: 'Lasagne',
      durationMinutes: 30,
      durationSeconds: 0,
    });
    const activeTimers = await timerService.listTimers({ includeFinished: false });
    const summary = service.summarizeTimers('lasagne', activeTimers);
    expect(summary).toHaveLength(1);
    expect(summary[0].title).toBe('Lasagne');

    await service.applyApprovedTimerControl(createdTimer.id, 'pause', timerService);
    const paused = (await timerService.listTimers({ includeFinished: false })).find(
      t => t.id === createdTimer.id,
    );
    expect(paused?.state).toBe('paused');

    await service.applyApprovedTimerControl(createdTimer.id, 'resume', timerService);
    const resumed = (await timerService.listTimers({ includeFinished: false })).find(
      t => t.id === createdTimer.id,
    );
    expect(resumed?.state).toBe('running');

    await service.applyApprovedTimerControl(createdTimer.id, 'cancel', timerService);
    const remaining = await timerService.listTimers({ includeFinished: false });
    expect(remaining.find(t => t.id === createdTimer.id)).toBeUndefined();

    // 5. Kontext-Erklärung leitet das aktuell geöffnete activeRecipe direkt an das LLM weiter
    const explainSpy = vi.fn(async () => 'Schritt 3 überbackt den Auflauf goldbraun.');
    service.setLocalLlmBackend({
      id: 'fake-llm',
      displayName: 'Fake LLM',
      isLocalOnly: true,
      isAvailable: () => true,
      generateRecipeDraft: vi.fn(async () => null),
      explainRecipe: explainSpy,
    });
    const gratin = recipes.find(r => r.id === gratinId)!;
    const explainProposal = await service.analyzeCommand('Erkläre mir Schritt 3.', {
      recipes,
      pantryItems,
      activeRecipe: gratin,
    });
    expect(explainSpy).toHaveBeenCalledWith('Erkläre mir Schritt 3.', gratin, undefined);
    expect(explainProposal.selectedRecipe?.id).toBe(gratinId);
    expect(explainProposal.llmExplanation).toContain('goldbraun');
  });

  it('meldet echte Verarbeitungsphasen, ergänzt Alt-/Neubestände und speichert bestätigte Rezeptentwürfe (Phase 24F)', async () => {
    await initFreshDb();
    const service = LocalVoiceAiService.getInstance();
    const pantryRepo = new PantryRepository();
    const shoppingRepo = new ShoppingRepository();
    const recipeRepo = new RecipeRepository();

    await pantryRepo.createItem({
      name: 'Milch',
      quantity: 1,
      unit: 'l',
      storage_location_id: null,
      best_before_date: null,
    });
    await shoppingRepo.applyApprovedAdditions([
      {
        mode: 'create',
        name: 'Milch',
        quantity: 2,
        unit: 'l',
        category: 'Milchprodukte',
        note: 'Bereits geplant',
      },
    ]);

    const pantryItems = await pantryRepo.getAllItems();
    const openShoppingItems = (await shoppingRepo.listItems({ includeArchived: false })).filter(
      item => item.status === 'open',
    );

    // Vorratsvorschau enthält Alter Bestand (1 l)
    const pantryStages: string[] = [];
    const pantryProposal = await service.analyzeCommand('Füge 2 Liter Milch zum Vorrat hinzu.', {
      recipes: [],
      pantryItems,
      openShoppingItems,
      onStageChange: stage => pantryStages.push(stage),
    });
    expect(pantryStages).toEqual(['analyzing', 'validating', 'idle']);
    expect(pantryProposal.intent.kind).toBe('pantry_add');
    if (pantryProposal.intent.kind === 'pantry_add') {
      expect(pantryProposal.intent.items[0].existingQuantity).toBe(1);
      expect(pantryProposal.intent.items[0].existingUnit).toBe('l');
      expect(pantryProposal.intent.items[0].addToExisting).toBe(true);
    }

    // Einkaufslistenvorschau zeigt Vorrat + bereits offene Listenmenge
    const shopProposal = await service.analyzeCommand('Setze 1 Liter Milch auf die Einkaufsliste.', {
      recipes: [],
      pantryItems,
      openShoppingItems,
    });
    expect(shopProposal.intent.kind).toBe('shopping_add');
    if (shopProposal.intent.kind === 'shopping_add') {
      expect(shopProposal.intent.items[0].existingShoppingLabel).toBe('2 l');
      expect(shopProposal.intent.items[0].existingPantryLabel).toBe('1 l');
    }

    // Rezeptentwurf über LLM meldet generating-Phase und unterstützt Direkt-Speichern nach Bestätigung
    const draftSpy = vi.fn(async () => ({
      name: 'Pfannkuchen',
      description: 'Klassisch und locker',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 10,
      cooking_minutes: 15,
      ingredients: [
        { name: 'Mehl', quantity: 250, unit: 'g' },
        { name: 'Milch', quantity: 400, unit: 'ml' },
      ],
      steps: ['Teig glatt rühren.', 'Goldbraun ausbacken.'],
      isDraft: true as const,
      aiGeneratedNotice: 'Hinweis',
      mentionedKeywords: ['Pfannkuchen'],
    }));
    service.setLocalLlmBackend({
      id: 'fake-llm-24f',
      displayName: 'Fake LLM',
      isLocalOnly: true,
      isAvailable: () => true,
      generateRecipeDraft: draftSpy,
      explainRecipe: vi.fn(async () => null),
    });

    const llmStages: string[] = [];
    const draftProposal = await service.analyzeCommand(
      'Erstelle mir ein Rezept für Pfannkuchen für vier Personen.',
      {
        recipes: [],
        pantryItems,
        onStageChange: stage => llmStages.push(stage),
      },
    );
    expect(llmStages).toEqual(['analyzing', 'generating', 'validating', 'idle']);
    expect(draftProposal.intent.kind).toBe('recipe_create_draft');
    if (draftProposal.intent.kind === 'recipe_create_draft') {
      const savedId = await service.saveApprovedRecipeDraft(draftProposal.intent.draft, recipeRepo);
      const saved = await recipeRepo.getById(savedId);
      expect(saved?.name).toBe('Pfannkuchen');
      expect(saved?.ingredients).toHaveLength(2);
      expect(saved?.steps).toHaveLength(2);
    }
  });
});
