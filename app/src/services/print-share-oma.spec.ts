import { afterEach, describe, expect, it, vi } from 'vitest';

const nativeMocks = vi.hoisted(() => ({
  shareText: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  shareFile: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock('@capacitor/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    registerPlugin: (name: string) => {
      if (name === 'ShareTarget') {
        return {
          shareText: nativeMocks.shareText,
          shareFile: nativeMocks.shareFile,
        };
      }
      return actual.registerPlugin(name);
    },
  };
});

import { Capacitor } from '@capacitor/core';
import { generateRecipePdf, generateWeeklyPlanPdf } from './pdf-export-service';
import type { Recipe } from './recipe-repository';
import {
  formatRecipeAsText,
  shareBinaryFileLocally,
  shareTextLocally,
} from './recipe-share-service';
import type { MealTypeWithSlots } from './meal-config-types';
import type { WeeklyPlan } from './weekly-plan-repository';
import type { PantryCheckItem } from './pantry-check-service';
import type { ShoppingItem } from './shopping-types';

const NOW_ISO = '2026-06-15T10:00:00.000Z';

function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: 'rec-oma-1',
    name: 'Omas Kartoffelauflauf',
    description: 'Cremig, goldbraun überbacken und leicht vorzubereiten.',
    category: 'Hauptgericht',
    suitable_meal_type_ids: [],
    default_servings: 4,
    preparation_minutes: 25,
    cooking_minutes: 40,
    main_photo_id: null,
    is_favorite: true,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ingredients: [
      { id: 'ing-1', name: 'Kartoffeln', quantity: 1000, unit: 'g' },
      { id: 'ing-2', name: 'Sahne', quantity: 200, unit: 'ml' },
      { id: 'ing-3', name: 'Bergkäse', quantity: 200, unit: 'g' },
      { id: 'ing-4', name: 'Muskatnuss', quantity: 1, unit: 'Prise' },
    ],
    steps: [
      'Kartoffeln schälen, waschen und in gleichmäßige dünne Scheiben schneiden.',
      'Erst jetzt den Backofen auf 180 °C Umluft vorheizen.',
      'Auflaufform buttern, Kartoffeln einschichten, gewürzte Sahne darübergießen und 40 Minuten backen.',
    ],
    ...overrides,
  };
}

function pdfBytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function extractPdfPageCount(pdfText: string): number {
  const match = pdfText.match(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function decodeWinAnsiHex(hex: string): string {
  const special: Record<number, string> = {
    0x80: '€',
    0x84: '„',
    0x85: '…',
    0x93: '“',
    0x94: '”',
    0x95: '•',
    0x96: '–',
    0x97: '—',
  };
  let out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const code = Number.parseInt(hex.slice(i, i + 2), 16);
    if (special[code]) {
      out += special[code];
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function extractAllDecodedPdfText(pdfText: string): string {
  const parts: string[] = [];
  const regex = /<([0-9a-fA-F]+)>\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pdfText)) !== null) {
    parts.push(decodeWinAnsiHex(match[1]));
  }
  return parts.join('\n');
}

function makeMealType(
  id: string,
  name: string,
  sortOrder: number,
  isActive: boolean,
  slots: Array<{ id: string; name: string; key: string; isActive?: boolean; archivedAt?: string | null }>,
): MealTypeWithSlots {
  return {
    id,
    name,
    sort_order: sortOrder,
    is_active: isActive,
    is_system: false,
    archived_at: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    slots: slots.map((s, idx) => ({
      id: s.id,
      meal_type_id: id,
      name: s.name,
      slot_key: s.key,
      preferred_category_key: 'any',
      sort_order: idx,
      is_active: s.isActive ?? true,
      is_system: false,
      archived_at: s.archivedAt ?? null,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
  };
}

function makeMissingItem(name: string, shortfallDisplay: string, reason = 'Nicht im Vorrat'): PantryCheckItem {
  return {
    key: `miss-${name.toLowerCase()}`,
    name,
    normalizedName: name.toLowerCase(),
    status: 'missing',
    linkMode: 'auto',
    requiredQuantity: 1,
    requiredUnit: 'Stück',
    requiredDisplay: shortfallDisplay,
    availableQuantity: 0,
    availableUnit: 'Stück',
    availableDisplay: '0',
    shortfallQuantity: 1,
    shortfallUnit: 'Stück',
    shortfallDisplay,
    matchedPantryItemId: null,
    matchedPantryItemName: null,
    matchedLocationLabel: '',
    similarPantryNames: [],
    reason,
    sourceMeals: [],
    onShoppingList: null,
  };
}

function makeShoppingItem(
  id: string,
  name: string,
  category: string,
  quantity: number | null,
  unit: string,
  status: ShoppingItem['status'] = 'open',
): ShoppingItem {
  return {
    id,
    name,
    normalized_name: name.toLowerCase(),
    quantity,
    unit,
    category,
    note: '',
    preferred_store: '',
    recipe_id: null,
    recipe_name: '',
    status,
    checked_at: null,
    archived_at: null,
    bought_quantity: null,
    bought_at: null,
    bought_by_device_id: '',
    purchase_id: null,
    pantry_item_id: null,
    brand: '',
    barcode: '',
    purchase_price: null,
    best_before_date: null,
    storage_location_id: null,
    product_photo_id: null,
    created_by_device_id: 'dev-1',
    updated_by_device_id: 'dev-1',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PROMPT 25E – PDF-Export (A4, Großdruck, Mehrseitig)', () => {
  it('erzeugt eine gültige A4-Rezept-PDF mit Grundstruktur und optionalen Notizen', async () => {
    const recipe = makeRecipe();
    const bytes = await generateRecipePdf(recipe, {
      servings: 6,
      categoryLabel: 'Hauptgericht',
      exportedAt: new Date(NOW_ISO),
      nextTimeNotes: [
        { label: 'Familiennotiz', text: 'Käse erst in den letzten 10 Minuten darüberstreuen.' },
        { label: 'Persönliche Notiz', text: 'Nur eine Prise Muskat verwenden.' },
      ],
    });

    const pdfText = pdfBytesToLatin1(bytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(pdfText).toContain('xref');
    expect(pdfText.trim().endsWith('%%EOF')).toBe(true);
    expect(extractPdfPageCount(pdfText)).toBe(1);

    const decoded = extractAllDecodedPdfText(pdfText);
    expect(decoded).toContain('Omas Kartoffelauflauf');
    expect(decoded).toContain('Beim nächsten Mal beachten');
    expect(decoded).toContain('Familiennotiz');
    expect(decoded).toContain('Käse erst in den letzten 10 Minuten');
    expect(decoded).toContain('Persönliche Notiz');
    expect(decoded).toContain('Nur eine Prise Muskat');
    expect(decoded).toContain('1.500 g Kartoffeln');
  });

  it('verteilt sehr lange Zutatenlisten sauber auf mehrere A4-Seiten', async () => {
    const ingredients = Array.from({ length: 65 }, (_, i) => ({
      id: `ing-${i + 1}`,
      name: `Zutat Nummer ${i + 1} mit ausführlicher Beschreibung für den Ausdruck`,
      quantity: (i + 1) * 10,
      unit: 'g',
    }));
    const bytes = await generateRecipePdf(makeRecipe({ ingredients }), {
      servings: 4,
      exportedAt: new Date(NOW_ISO),
    });

    const pdfText = pdfBytesToLatin1(bytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(extractPdfPageCount(pdfText)).toBeGreaterThan(1);

    const decoded = extractAllDecodedPdfText(pdfText);
    expect(decoded).toContain('Zutat Nummer 1 ');
    expect(decoded).toContain('Zutat Nummer 65 ');
  });

  it('bricht extrem lange Zubereitungsschritte zeilenweise über mehrere Seiten ohne Abschneiden um', async () => {
    const longStep = Array.from(
      { length: 95 },
      (_, idx) =>
        `Absatz ${idx + 1}: Die Soße langsam rühren, abschmecken und behutsam weiterköcheln lassen, damit nichts anbrennt.`,
    ).join(' ');

    const bytes = await generateRecipePdf(makeRecipe({ steps: [longStep] }), {
      servings: 4,
      exportedAt: new Date(NOW_ISO),
    });

    const pdfText = pdfBytesToLatin1(bytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(extractPdfPageCount(pdfText)).toBeGreaterThan(1);

    const decoded = extractAllDecodedPdfText(pdfText);
    expect(decoded).toContain('Absatz 1:');
    expect(decoded).toContain('Absatz 95:');
  });

  it('skaliert im Großdruck-Modus Schriftgröße und Zeilenabstand merklich nach oben', async () => {
    const recipe = makeRecipe({
      ingredients: Array.from({ length: 24 }, (_, i) => ({
        id: `lp-${i}`,
        name: `Große Zutat ${i + 1}`,
        quantity: 50,
        unit: 'g',
      })),
      steps: Array.from(
        { length: 8 },
        (_, i) => `Schritt ${i + 1}: Alles in großer, leicht lesbarer Schrift sorgfältig vermengen und garen.`,
      ),
    });

    const normalBytes = await generateRecipePdf(recipe, {
      servings: 4,
      largePrint: false,
      exportedAt: new Date(NOW_ISO),
    });
    const largeBytes = await generateRecipePdf(recipe, {
      servings: 4,
      largePrint: true,
      exportedAt: new Date(NOW_ISO),
    });

    const normalText = pdfBytesToLatin1(normalBytes);
    const largeText = pdfBytesToLatin1(largeBytes);

    expect(extractPdfPageCount(largeText)).toBeGreaterThan(extractPdfPageCount(normalText));
    const decodedLarge = extractAllDecodedPdfText(largeText);
    expect(decodedLarge).toContain('Großdruck');
  });
});

describe('PROMPT 25E – Wochenplan drucken (A4-PDF)', () => {
  it('druckt nur aktivierte Mahlzeiten und berücksichtigt fehlende Zutaten sowie Einkaufsliste', async () => {
    const activeBreakfast = makeMealType('mt-breakfast', 'Frühstück', 0, true, [
      { id: 'sl-bf-main', name: 'Morgengericht', key: 'main', isActive: true },
      { id: 'sl-bf-off', name: 'Deaktivierter Zusatz', key: 'extra', isActive: false },
    ]);
    const disabledLunch = makeMealType('mt-lunch', 'Mittagessen AUS', 1, false, [
      { id: 'sl-lu-main', name: 'Mittagsgericht', key: 'main', isActive: true },
    ]);
    const activeDinner = makeMealType('mt-dinner', 'Abendessen', 2, true, [
      { id: 'sl-di-main', name: 'Hauptgericht', key: 'main', isActive: true },
    ]);

    const recipeBreakfast = makeRecipe({ id: 'r-bf', name: 'Haferbrei mit Apfel' });
    const recipeDinner = makeRecipe({ id: 'r-di', name: 'Kartoffelauflauf' });

    const weeklyPlan: WeeklyPlan = {
      id: 'wp-1',
      week_start_date: '2026-06-15',
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
      days: [
        {
          id: 'day-1',
          plan_date: '2026-06-15',
          attendees: [],
          shuffleConfirmedProposalKey: null,
          planned_items: [
            {
              id: 'pi-1',
              plan_id: 'wp-1',
              plan_date: '2026-06-15',
              meal_type_id: 'mt-breakfast',
              meal_slot_id: 'sl-bf-main',
              slot: 'main',
              recipe_id: 'r-bf',
              servings: 2,
              status: 'planned',
              completion_type: null,
              attendees: [],
              created_at: NOW_ISO,
              updated_at: NOW_ISO,
            },
            {
              id: 'pi-2',
              plan_id: 'wp-1',
              plan_date: '2026-06-15',
              meal_type_id: 'mt-dinner',
              meal_slot_id: 'sl-di-main',
              slot: 'main',
              recipe_id: 'r-di',
              servings: 4,
              status: 'planned',
              completion_type: null,
              attendees: [],
              created_at: NOW_ISO,
              updated_at: NOW_ISO,
            },
            {
              id: 'pi-disabled',
              plan_id: 'wp-1',
              plan_date: '2026-06-15',
              meal_type_id: 'mt-lunch',
              meal_slot_id: 'sl-lu-main',
              slot: 'main',
              recipe_id: 'r-di',
              servings: 4,
              status: 'planned',
              completion_type: null,
              attendees: [],
              created_at: NOW_ISO,
              updated_at: NOW_ISO,
            },
          ],
        },
      ],
    };

    const bytes = await generateWeeklyPlanPdf({
      weeklyPlan,
      weekRangeLabel: '15.06. – 21.06.2026',
      calendarWeekNumber: 25,
      mealTypes: [activeBreakfast, disabledLunch, activeDinner],
      recipesById: {
        'r-bf': recipeBreakfast,
        'r-di': recipeDinner,
      },
      missingIngredients: [makeMissingItem('Sahne', '200 ml')],
      shoppingItems: [
        makeShoppingItem('sh-1', 'Äpfel', 'Obst und Gemüse', 6, 'Stück', 'open'),
        makeShoppingItem('sh-2', 'Bergkäse', 'Milchprodukte', 250, 'g', 'open'),
        makeShoppingItem('sh-done', 'Schon erledigt', 'Sonstiges', 1, 'Stück', 'done'),
      ],
      includeMissingIngredients: true,
      includeShoppingList: true,
      exportedAt: new Date(NOW_ISO),
    });

    const pdfText = pdfBytesToLatin1(bytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('/MediaBox [0 0 595.28 841.89]');

    const decoded = extractAllDecodedPdfText(pdfText);
    expect(decoded).toContain('Wochenplan KW 25');
    expect(decoded).toContain('Frühstück');
    expect(decoded).toContain('Haferbrei mit Apfel');
    expect(decoded).toContain('Abendessen');
    expect(decoded).toContain('Kartoffelauflauf');

    // Deaktivierte Mahlzeiten und Felder dürfen nicht erscheinen
    expect(decoded).not.toContain('Mittagessen AUS');
    expect(decoded).not.toContain('Deaktivierter Zusatz');

    // Fehlende Zutaten & offene Einkaufsliste nach Kategorie
    expect(decoded).toContain('Fehlende Zutaten');
    expect(decoded).toContain('Sahne');
    expect(decoded).toContain('Einkaufsliste');
    expect(decoded).toContain('Obst und Gemüse');
    expect(decoded).toContain('Äpfel');
    expect(decoded).toContain('Milchprodukte');
    expect(decoded).toContain('Bergkäse');
    expect(decoded).not.toContain('Schon erledigt');
  });
});

describe('PROMPT 25E – Rezept lokal teilen (Text & Dateien)', () => {
  it('formatiert Rezepttext mit skalierten Mengen und optionalen Notizen', () => {
    const text = formatRecipeAsText(makeRecipe(), {
      servings: 8,
      categoryLabel: 'Auflauf',
      nextTimeNotes: [{ label: 'Familiennotiz', text: 'Etwas länger überbacken.' }],
    });

    expect(text).toContain('Omas Kartoffelauflauf');
    expect(text).toContain('Kategorie: Auflauf');
    expect(text).toContain('Portionen: 8');
    expect(text).toContain('2.000 g Kartoffeln');
    expect(text).toContain('400 ml Sahne');
    expect(text).toContain('Beim nächsten Mal beachten:');
    expect(text).toContain('Familiennotiz: Etwas länger überbacken.');
    expect(text).toContain('1. Kartoffeln schälen');
  });

  it('nutzt auf nativem Android ShareTarget.shareText und ShareTarget.shareFile', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'isPluginAvailable').mockImplementation(name => name === 'ShareTarget');
    nativeMocks.shareText.mockClear();
    nativeMocks.shareFile.mockClear();

    const textResult = await shareTextLocally('Omas Kartoffelauflauf', 'Rezeptinhalt');
    expect(textResult.method).toBe('android-share');
    expect(nativeMocks.shareText).toHaveBeenCalledWith({
      title: 'Omas Kartoffelauflauf',
      text: 'Rezeptinhalt',
    });

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    const fileResult = await shareBinaryFileLocally({
      title: 'Omas Kartoffelauflauf (PDF)',
      text: 'A4-Rezept',
      filename: 'omas-kartoffelauflauf.pdf',
      mimeType: 'application/pdf',
      bytes: pdfBytes,
    });
    expect(fileResult.method).toBe('android-share');
    expect(nativeMocks.shareFile).toHaveBeenCalledWith({
      title: 'Omas Kartoffelauflauf (PDF)',
      text: 'A4-Rezept',
      filename: 'omas-kartoffelauflauf.pdf',
      mimeType: 'application/pdf',
      base64Data: btoa('%PDF'),
    });
  });

  it('fällt im Browser ohne Web Share auf die Zwischenablage zurück', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      clipboard: { writeText },
    });

    const res = await shareTextLocally('Testrezept', 'Hallo Welt');
    expect(res.method).toBe('clipboard');
    expect(writeText).toHaveBeenCalledWith('Hallo Welt');
  });
});
