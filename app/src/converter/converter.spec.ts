import { gunzipSync, gzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../services/database-service';
import type { BackupMediaBridge } from '../services/backup-service';
import { RecipeConverterAppService } from '../services/recipe-converter-integration';
import { RecipeRepository } from '../services/recipe-repository';
import { createRawSqlJsConnection, type TestSqlJsConnection } from '../services/test-sqljs-helper';
import {
  bytesToBase64,
  decodeUtf8,
  defaultConverterRegistry,
  encodeUtf8,
  safeUnzip,
  type ConverterInputFile,
} from './index';

// Minimales gültiges 1x1 PNG-Bild (Magic Bytes + korrekte PNG-Struktur)
const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function makeFile(path: string, content: string | Uint8Array): ConverterInputFile {
  const name = path.split('/').pop() ?? path;
  return {
    path,
    name,
    bytes: typeof content === 'string' ? encodeUtf8(content) : content,
  };
}

function createMemoryMediaBridge(): {
  bridge: BackupMediaBridge;
  stored: Map<string, { mimeType: string; base64Data: string; byteSize: number }>;
} {
  const stored = new Map<string, { mimeType: string; base64Data: string; byteSize: number }>();
  let counter = 1;
  return {
    stored,
    bridge: {
      async readMedia(mediaId) {
        return stored.get(mediaId) ?? null;
      },
      async storeNewMedia(mimeType, base64Data) {
        const mediaId = `00000000-0000-4000-8000-${String(counter++).padStart(12, '0')}`;
        const byteSize = Math.floor((base64Data.length * 3) / 4);
        stored.set(mediaId, { mimeType, base64Data, byteSize });
        return {
          mediaId,
          relativePath: `vault/${mediaId}.png`,
          mimeType,
          byteSize,
          sha256: 'a'.repeat(64),
          encryptionVersion: 1,
        };
      },
      async deleteMedia(mediaId) {
        stored.delete(mediaId);
      },
    },
  };
}

describe('Universal Recipe Converter Core', () => {
  it('importiert und exportiert Schema.org JSON-LD inkl. HTML-Einbettung, HowToSection und unbekannter Felder', async () => {
    const html = `<!doctype html><html><head>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org/",
        "@type": "Recipe",
        "name": "Omas Kartoffelauflauf",
        "description": "Cremig und einfach.",
        "author": { "@type": "Person", "name": "Oma Gerda" },
        "prepTime": "PT20M",
        "cookTime": "PT40M",
        "recipeYield": "4 Portionen",
        "recipeCategory": "Hauptgericht",
        "recipeCuisine": "Deutsch",
        "keywords": "Kartoffel, Ofen, vegetarisch",
        "url": "https://example.org/kartoffelauflauf",
        "image": "https://example.org/kartoffelauflauf.jpg",
        "recipeIngredient": ["1 kg Kartoffeln", "200 ml Sahne", "1½ TL Salz"],
        "recipeInstructions": [
          {
            "@type": "HowToSection",
            "name": "Vorbereitung",
            "itemListElement": [{ "@type": "HowToStep", "text": "Kartoffeln schälen und in Scheiben schneiden." }]
          },
          {
            "@type": "HowToSection",
            "name": "Backen",
            "itemListElement": [{ "@type": "HowToStep", "text": "Bei 190 Grad 40 Minuten backen." }]
          }
        ],
        "nutrition": { "@type": "NutritionInformation", "calories": "480 kcal" },
        "customVendorFlag": "keep-me-123"
      }
      </script>
    </head><body>Rezept</body></html>`;

    const result = await defaultConverterRegistry.convert([makeFile('auflauf.html', html)], 'schema-org');
    expect(result.sourceFormat).toBe('schema-org');
    expect(result.bundle.recipes).toHaveLength(1);
    const r = result.bundle.recipes[0];
    expect(r.title).toBe('Omas Kartoffelauflauf');
    expect(r.times?.prep?.minutes).toBe(20);
    expect(r.times?.cook?.minutes).toBe(40);
    expect(r.yield?.servings).toBe(4);
    expect(r.ingredients[2].quantity).toBe(1.5);
    expect(r.ingredients[2].unit).toBe('TL');
    expect(r.steps[0].sectionTitle).toBe('Vorbereitung');
    expect(r.cuisine).toEqual(['Deutsch']);
    expect(r.nutrition?.calories).toBe('480 kcal');
    expect(r.extensions?.['schema-org']?.customVendorFlag).toBe('keep-me-123');
    expect(result.preview.externalImageCount).toBe(1);
    expect(result.preview.unknownMetadataFields).toContain('schema-org.customVendorFlag');

    // Round-Trip: unbekanntes Feld bleibt im exportierten JSON-LD erhalten!
    const exportedJson = JSON.parse(decodeUtf8(result.output.bytes)) as Record<string, unknown>;
    expect(exportedJson.customVendorFlag).toBe('keep-me-123');
  });

  it('verarbeitet Cooklang (.cook) mit YAML-Frontmatter, Inline-Zutaten, Timern und Begleitbild', async () => {
    const cookText = `---
title: Spaghetti Aglio e Olio
author: Lukas
servings: 2
prep time: 10 minutes
cook time: 15 minutes
tags:
  - pasta
  - schnell
custom_heat_level: medium
---

Koche @Spaghetti{250%g} in einem großen #Topf{} für ~{10%min}.

Erhitze @Olivenöl{4%EL} in einer #Pfanne{} mit @Knoblauch{3%Zehe}.
`;

    const converted = await defaultConverterRegistry.convert(
      [
        makeFile('pasta/aglio.cook', cookText),
        makeFile('pasta/aglio.png', SAMPLE_PNG_BYTES),
      ],
      'cooklang',
    );

    expect(converted.sourceFormat).toBe('cooklang');
    const r = converted.bundle.recipes[0];
    expect(r.title).toBe('Spaghetti Aglio e Olio');
    expect(r.ingredients).toHaveLength(3);
    expect(r.tools).toEqual(['Topf', 'Pfanne']);
    expect(r.steps[0].durationSeconds).toBe(600);
    expect(r.extensions?.cooklang?.custom_heat_level).toBe('medium');
    expect(converted.preview.embeddedImageCount).toBe(1);
    expect(converted.output.isArchive).toBe(true);

    const unzipped = safeUnzip(converted.output.bytes);
    expect(unzipped.files.some(f => f.name.endsWith('.cook'))).toBe(true);
    expect(unzipped.files.some(f => f.name.endsWith('.png'))).toBe(true);
    const reText = decodeUtf8(unzipped.files.find(f => f.name.endsWith('.cook'))!.bytes);
    expect(reText).toContain('custom_heat_level: medium');
  });

  it('verarbeitet Paprika .paprikarecipes (ZIP + gzip + Base64 photo_data) inkl. Round-Trip', async () => {
    const paprikaObj = {
      uid: 'PAP-1001',
      name: 'Tomatensuppe',
      description: 'Schnell gemacht',
      ingredients: '# Basis\n500 g Tomaten\n1 EL Olivenöl\n# Garnitur\n1 Prise Basilikum',
      directions: 'Tomaten rösten.\nPürieren und würzen.',
      prep_time: '15 min',
      cook_time: '25 min',
      servings: '4 Portionen',
      categories: ['Suppe / Vorspeise'],
      notes: 'Tipp: mit geröstetem Brot servieren',
      source: 'Familienheft',
      source_url: 'https://example.org/tomatensuppe',
      on_favorites: true,
      difficulty: 'Leicht',
      photo_data: bytesToBase64(SAMPLE_PNG_BYTES),
      vendor_extra: 'paprika-keep',
    };

    const archive = zipSync({
      'Tomatensuppe.paprikarecipe': gzipSync(encodeUtf8(JSON.stringify(paprikaObj))),
    });

    const converted = await defaultConverterRegistry.convert(
      [makeFile('export.paprikarecipes', archive)],
      'paprika',
    );

    expect(converted.sourceFormat).toBe('paprika');
    const r = converted.bundle.recipes[0];
    expect(r.title).toBe('Tomatensuppe');
    expect(r.isFavorite).toBe(true);
    expect(r.ingredients[0].group).toBe('Basis');
    expect(r.ingredients[2].group).toBe('Garnitur');
    expect(r.notes).toContain('geröstetem Brot');
    expect(r.extensions?.paprika?.vendor_extra).toBe('paprika-keep');
    expect(converted.preview.embeddedImageCount).toBe(1);

    // Export prüfen (wieder ZIP mit gzipped .paprikarecipe)
    const outEntries = safeUnzip(converted.output.bytes).files;
    expect(outEntries).toHaveLength(1);
    const reObj = JSON.parse(decodeUtf8(gunzipSync(outEntries[0].bytes))) as Record<string, unknown>;
    expect(reObj.vendor_extra).toBe('paprika-keep');
    expect(reObj.photo_data).toBeTruthy();
  });

  it('verarbeitet Mealie-Sammlung (ZIP), Tandoor (ZIP-in-ZIP), Nextcloud Cookbook (ZIP) und RecipeSage', async () => {
    // 1) Mealie ZIP
    const mealieRecipe = {
      id: 'mealie-id-1',
      slug: 'linsencurry',
      name: 'Rotes Linsencurry',
      description: 'Würzig und schnell',
      recipeServings: 4,
      prepTime: 'PT10M',
      performTime: 'PT25M',
      recipeCategory: [{ name: 'Hauptgericht' }],
      tags: [{ name: 'vegan' }],
      tools: [{ name: 'Wok' }],
      orgURL: 'https://example.org/curry',
      notes: [{ title: 'Tipp', text: 'Mit Limette abschmecken.' }],
      recipeIngredient: [
        { quantity: 250, unit: { name: 'g' }, food: { name: 'rote Linsen' }, note: '', title: 'Basis' },
      ],
      recipeInstructions: [{ id: 's1', title: 'Kochen', text: 'Linsen 20 Minuten köcheln lassen.' }],
      image: 'linsencurry.png',
      mealieCustom: 'preserve-mealie',
    };
    const mealieZip = zipSync({
      'recipes/linsencurry/linsencurry.json': encodeUtf8(JSON.stringify(mealieRecipe)),
      'recipes/linsencurry/linsencurry.png': SAMPLE_PNG_BYTES,
    });

    const mealieToNextcloud = await defaultConverterRegistry.convert(
      [makeFile('mealie.zip', mealieZip)],
      'nextcloud',
    );
    expect(mealieToNextcloud.sourceFormat).toBe('mealie');
    expect(mealieToNextcloud.bundle.recipes[0].extensions?.mealie?.mealieCustom).toBe('preserve-mealie');
    expect(mealieToNextcloud.preview.embeddedImageCount).toBe(1);

    // 2) Nextcloud Re-Import
    const ncImported = await defaultConverterRegistry.parseInputs([
      makeFile('nextcloud-cookbook.zip', mealieToNextcloud.output.bytes),
    ]);
    expect(ncImported.preview.sourceFormat).toBe('nextcloud');
    expect(ncImported.bundle.recipes[0].title).toBe('Rotes Linsencurry');
    expect(ncImported.preview.embeddedImageCount).toBe(1);

    // 3) Tandoor ZIP-in-ZIP
    const tandoorInner = zipSync({
      'recipe.json': encodeUtf8(
        JSON.stringify({
          id: 42,
          name: 'Kürbissuppe',
          description: 'Herbstklassiker',
          servings: 4,
          working_time: 15,
          waiting_time: 30,
          keywords: [{ name: 'Suppe / Vorspeise' }],
          image: 'image.png',
          steps: [
            {
              name: 'Suppe',
              instruction: 'Kürbis kochen und fein pürieren.',
              time: 30,
              ingredients: [{ amount: 800, unit: { name: 'g' }, food: { name: 'Hokkaido-Kürbis' }, note: '' }],
            },
          ],
          tandoorExtra: true,
        }),
      ),
      'image.png': SAMPLE_PNG_BYTES,
    });
    const tandoorOuter = zipSync({ 'kuerbissuppe.zip': tandoorInner });

    const tandoorResult = await defaultConverterRegistry.convert(
      [makeFile('tandoor.zip', tandoorOuter)],
      'familienkochbuch',
    );
    expect(tandoorResult.sourceFormat).toBe('tandoor');
    expect(tandoorResult.bundle.recipes[0].title).toBe('Kürbissuppe');
    expect(tandoorResult.bundle.recipes[0].extensions?.tandoor?.tandoorExtra).toBe(true);
    expect(tandoorResult.preview.embeddedImageCount).toBe(1);

    // 4) RecipeSage JSON-LD
    const rsJson = JSON.stringify({
      generator: 'RecipeSage',
      recipes: [
        {
          '@context': 'https://schema.org/',
          '@type': 'Recipe',
          name: 'Pfannkuchen',
          recipeYield: '4 Portionen',
          recipeIngredient: ['250 g Mehl', '2 Eier', '500 ml Milch'],
          recipeInstructions: [{ '@type': 'HowToStep', text: 'Alles verrühren und goldbraun ausbacken.' }],
          comment: [{ '@type': 'Comment', text: 'Sehr fluffig mit Sprudel.' }],
        },
      ],
    });
    const rsResult = await defaultConverterRegistry.parseInputs([makeFile('recipesage.json', rsJson)]);
    expect(rsResult.preview.sourceFormat).toBe('recipesage');
    expect(rsResult.bundle.recipes[0].notes).toBe('Sehr fluffig mit Sprudel.');
  });

  it('erkennt Datenqualitätsprobleme, unbekannte Einheiten, Duplikate, defekte Bilder und blockiert Zip-Slip', async () => {
    const zipWithTraversal = zipSync({
      '../evil.json': encodeUtf8('{"evil":true}'),
      'recipes/bad.json': encodeUtf8(
        JSON.stringify([
          {
            '@context': 'https://schema.org/',
            '@type': 'Recipe',
            name: 'Testgericht',
            recipeIngredient: ['-50 g Zucker', '2 Pröbchen Safran'],
            recipeInstructions: [],
            image: 'missing.jpg',
          },
          {
            '@context': 'https://schema.org/',
            '@type': 'Recipe',
            name: 'Testgericht',
            recipeIngredient: ['100 g Mehl'],
            recipeInstructions: ['Mischen.'],
          },
        ]),
      ),
      'recipes/fake.png': encodeUtf8('NOT_A_REAL_PNG'),
    });

    const parsed = await defaultConverterRegistry.parseInputs([
      makeFile('collection.zip', zipWithTraversal),
    ]);

    expect(parsed.preview.detectedRecipeCount).toBe(2);
    expect(parsed.preview.missingImageCount).toBe(1);
    expect(parsed.preview.duplicates.some(d => d.scope === 'within-bundle' && d.kind === 'exact')).toBe(true);
    expect(parsed.preview.issues.some(i => i.code === 'archive-limit' && i.message.includes('Unsicherer Archivpfad'))).toBe(true);
    expect(parsed.preview.issues.some(i => i.code === 'invalid-quantity')).toBe(true);
    expect(parsed.preview.issues.some(i => i.code === 'missing-field' && i.fieldPath === 'steps')).toBe(true);

    // Strukturierte unbekannte Einheit über Cooklang prüfen (kein Fehlalarm bei "2 große Zwiebeln")
    const unknownUnitCook = await defaultConverterRegistry.parseInputs([
      makeFile('safran.cook', '---\ntitle: Safranreis\n---\nGib @Safran{2%Pröbchen} dazu.'),
    ]);
    expect(unknownUnitCook.preview.issues.some(i => i.code === 'unknown-unit' && i.message.includes('Pröbchen'))).toBe(true);
  });
});

describe('RecipeConverterAppService SQLite Integration', () => {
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

  it('analysiert Vorschau ohne Vorab-Speicherung, erkennt vorhandene Duplikate, importiert inkl. Foto und exportiert wieder', async () => {
    await initFreshDb();
    const repo = new RecipeRepository();
    await repo.create({
      name: 'Spaghetti Bolognese',
      description: 'Hausrezept',
      category: 'Hauptgericht',
      default_servings: 4,
      preparation_minutes: 15,
      cooking_minutes: 30,
      ingredients: [{ name: 'Spaghetti', quantity: 400, unit: 'g' }],
      steps: ['Sauce kochen.'],
    });

    const { bridge, stored } = createMemoryMediaBridge();
    const service = new RecipeConverterAppService(bridge);

    const ncZip = zipSync({
      'Recipes/Spaghetti Bolognese/recipe.json': encodeUtf8(
        JSON.stringify({
          '@context': 'https://schema.org/',
          '@type': 'Recipe',
          name: 'Spaghetti Bolognese',
          recipeIngredient: ['500 g Spaghetti'],
          recipeInstructions: ['Kochen'],
        }),
      ),
      'Recipes/Gulasch/recipe.json': encodeUtf8(
        JSON.stringify({
          '@context': 'https://schema.org/',
          '@type': 'Recipe',
          name: 'Rindergulasch',
          description: 'Klassisch geschmort',
          recipeCategory: 'Hauptgericht',
          recipeYield: '4 Portionen',
          prepTime: 'PT20M',
          cookTime: 'PT90M',
          image: 'full.png',
          recipeIngredient: ['800 g Rindfleisch', '2 Zwiebeln'],
          recipeInstructions: ['Anbraten und schmoren.'],
        }),
      ),
      'Recipes/Gulasch/full.png': SAMPLE_PNG_BYTES,
    });

    const preview = await service.analyzeFiles([makeFile('nextcloud.zip', ncZip)]);
    expect(preview.preview.detectedRecipeCount).toBe(2);
    expect(preview.preview.embeddedImageCount).toBe(1);
    expect(preview.preview.duplicates).toHaveLength(1);
    expect(preview.preview.duplicates[0].scope).toBe('existing-library');

    // Vor Bestätigung darf nichts in SQLite gespeichert worden sein!
    expect(await repo.getAll()).toHaveLength(1);

    const applied = await service.applyImport(preview, {
      duplicateChoices: preview.duplicateChoices, // Duplikat wird übersprungen
      appendUnsupportedMetaToDescription: true,
    });
    expect(applied.importedCount).toBe(1);
    expect(applied.skippedCount).toBe(1);
    expect(applied.importedPhotosCount).toBe(1);
    expect(stored.size).toBe(1);

    const allAfter = await repo.getAll();
    expect(allAfter).toHaveLength(2);
    const gulasch = allAfter.find(r => r.name === 'Rindergulasch');
    expect(gulasch?.main_photo_id).toBeTruthy();

    // Export zurück in Familienkochbuch-JSON prüfen
    const exported = await service.exportFromApp([gulasch!.id], 'familienkochbuch');
    expect(exported.output.format).toBe('familienkochbuch');
    expect(exported.preview.embeddedImageCount).toBe(1);
  });

  it('trennt Kommas innerhalb von Klammern nicht ab und bewahrt Zutaten-Notizen beim SQLite-Import', async () => {
    await initFreshDb();
    const repo = new RecipeRepository();
    const { bridge } = createMemoryMediaBridge();
    const service = new RecipeConverterAppService(bridge);

    const html = `<!doctype html><html><head>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org/",
        "@type": "Recipe",
        "name": "Käsespätzle Test",
        "recipeYield": ["4", "4 Personen"],
        "prepTime": "PT20M",
        "cookTime": "PT10M",
        "recipeIngredient": [
          "250 g würziger Hartkäse (z.B. Greyerzer, Appenzeller, Emmentaler)",
          "300 g Zwiebeln, in feine Ringe geschnitten"
        ],
        "recipeInstructions": [
          { "@type": "HowToStep", "text": "Zwiebeln anbraten und unterheben." }
        ]
      }
      </script>
    </head><body></body></html>`;

    const preview = await service.analyzeFiles([makeFile('kaesespaetzle.html', html)]);
    expect(preview.bundle.recipes[0].ingredients[0].name).toBe(
      'würziger Hartkäse (z.B. Greyerzer, Appenzeller, Emmentaler)',
    );
    expect(preview.bundle.recipes[0].ingredients[0].note).toBeUndefined();
    expect(preview.bundle.recipes[0].ingredients[1].name).toBe('Zwiebeln');
    expect(preview.bundle.recipes[0].ingredients[1].note).toBe('in feine Ringe geschnitten');

    const applied = await service.applyImport(preview, {
      duplicateChoices: preview.duplicateChoices,
      appendUnsupportedMetaToDescription: true,
    });
    expect(applied.importedCount).toBe(1);

    const saved = (await repo.getAll()).find(r => r.name === 'Käsespätzle Test');
    expect(saved).toBeTruthy();
    const full = await repo.getById(saved!.id);
    expect(full?.ingredients[0].name).toBe(
      'würziger Hartkäse (z.B. Greyerzer, Appenzeller, Emmentaler)',
    );
    expect(full?.ingredients[1].name).toBe('Zwiebeln, in feine Ringe geschnitten');
  });
});
