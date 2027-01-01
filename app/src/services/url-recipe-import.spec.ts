import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractFirstHttpUrl,
  fetchRecipePageSafely,
  validateExternalRecipeUrl,
} from './share-target-plugin';
import {
  fetchAndAnalyzeRecipeUrl,
  parseManualRecipeTextToDraft,
  parseRecipeContentToDraft,
  saveUrlRecipeDraft,
} from './url-recipe-import-service';
import { DatabaseService } from './database-service';
import { RecipeRepository } from './recipe-repository';
import {
  createRawSqlJsConnection,
  type TestSqlJsConnection,
} from './test-sqljs-helper';

describe('PROMPT 25D – Android Teilen & sicherer URL-Rezeptimport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('extrahiert URLs zuverlässig aus Android ACTION_SEND EXTRA_TEXT', () => {
    expect(extractFirstHttpUrl('https://rezepte.example.org/spaghetti-bolognese')).toBe(
      'https://rezepte.example.org/spaghetti-bolognese',
    );
    expect(
      extractFirstHttpUrl(
        'Leckere Käsespätzle (Omas Art) – https://kochseite.example.org/kaesespaetzle).',
      ),
    ).toBe('https://kochseite.example.org/kaesespaetzle');
    expect(extractFirstHttpUrl('Nur ein geteilter Rezepttext ohne Link')).toBeNull();
    expect(extractFirstHttpUrl('javascript:alert(1)')).toBeNull();
    expect(extractFirstHttpUrl('content://media/external/images/42')).toBeNull();
  });

  it('blockiert lokale, private, obfuskierte IP-Adressen und unsichere URL-Schemata', () => {
    const blockedUrls = [
      '',
      'not-a-url',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.org/rezept.html',
      'https://user:pass@example.org/rezept',
      'http://localhost/rezept',
      'http://sub.localhost/rezept',
      'http://fritz.local/rezept',
      'http://api.internal/rezept',
      'http://127.0.0.1/rezept',
      'http://0.0.0.0/rezept',
      'http://10.0.0.5/rezept',
      'http://172.16.0.1/rezept',
      'http://172.31.255.254/rezept',
      'http://192.168.1.20/rezept',
      'http://169.254.169.254/latest/meta-data',
      'http://100.64.0.1/rezept',
      'http://2130706433/rezept',
      'http://0x7f000001/rezept',
      'http://0177.0.0.1/rezept',
      'http://[::1]/rezept',
      'http://[fe80::1]/rezept',
      'http://[fc00::1]/rezept',
      'http://[::ffff:127.0.0.1]/rezept',
    ];

    for (const url of blockedUrls) {
      expect(validateExternalRecipeUrl(url).valid, `muss blockieren: ${url}`).toBe(false);
    }

    const valid = validateExternalRecipeUrl('https://www.beispiel-kochbuch.de/rezepte/lasagne?p=1');
    expect(valid.valid).toBe(true);
    expect(valid.hostname).toBe('www.beispiel-kochbuch.de');
  });

  it('parst Schema.org JSON-LD (@graph & HowToSection) über den bestehenden Adapter', async () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Fallback Titel</title>
          <meta property="og:site_name" content="Omas Küche" />
          <script type="application/ld+json">{ kaputtes json</script>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                { "@type": "WebSite", "name": "Omas Küche" },
                {
                  "@type": "Recipe",
                  "name": "Hausgemachte Lasagne",
                  "description": "Klassisch überbacken.",
                  "author": { "@type": "Person", "name": "Anna" },
                  "recipeYield": "4 Portionen",
                  "prepTime": "PT25M",
                  "cookTime": "PT45M",
                  "recipeCategory": "Hauptgericht",
                  "image": "https://images.example.org/lasagne.jpg",
                  "recipeIngredient": [
                    "500 g Hackfleisch",
                    "250 g Lasagneplatten",
                    "1 Dose Tomaten"
                  ],
                  "recipeInstructions": [
                    {
                      "@type": "HowToSection",
                      "name": "Soße",
                      "itemListElement": [
                        { "@type": "HowToStep", "text": "Hackfleisch anbraten und Tomaten zugeben." }
                      ]
                    },
                    {
                      "@type": "HowToStep",
                      "text": "Schichten und 45 Minuten bei 180 °C backen."
                    }
                  ]
                }
              ]
            }
          </script>
        </head>
        <body><script>window.evil = true;</script></body>
      </html>
    `;

    const draft = await parseRecipeContentToDraft(html, {
      sourceUrl: 'https://omas-kueche.example.org/lasagne',
      finalUrl: 'https://omas-kueche.example.org/lasagne',
    });

    expect(draft.hasStructuredData).toBe(true);
    expect(draft.parseSource).toBe('json-ld');
    expect(draft.siteName).toBe('Omas Küche');
    expect(draft.title).toBe('Hausgemachte Lasagne');
    expect(draft.author).toBe('Anna');
    expect(draft.servings).toBe(4);
    expect(draft.prepMinutes).toBe(25);
    expect(draft.cookMinutes).toBe(45);
    expect(draft.imageUrl).toBe('https://images.example.org/lasagne.jpg');
    expect(draft.ingredients).toHaveLength(3);
    expect(draft.ingredients[0].quantity).toBe(500);
    expect(draft.ingredients[0].unit).toBe('g');
    expect(draft.steps).toEqual([
      'Soße: Hackfleisch anbraten und Tomaten zugeben.',
      'Schichten und 45 Minuten bei 180 °C backen.',
    ]);
  });

  it('erfindet keine Zutaten oder Schritte auf Seiten ohne JSON-LD', async () => {
    const html = `
      <html>
        <head>
          <title>Sommerlicher Gurkensalat – Blog</title>
          <meta property="og:description" content="Erfrischend und schnell." />
          <meta property="og:image" content="javascript:alert(1)" />
        </head>
        <body><p>Fließtext ohne Strukturdaten</p></body>
      </html>
    `;

    const draft = await parseRecipeContentToDraft(html, {
      sourceUrl: 'https://blog.example.org/gurkensalat',
    });

    expect(draft.hasStructuredData).toBe(false);
    expect(draft.parseSource).toBe('html-metadata');
    expect(draft.title).toBe('Sommerlicher Gurkensalat – Blog');
    expect(draft.description).toBe('Erfrischend und schnell.');
    expect(draft.imageUrl).toBe('');
    expect(draft.ingredients).toHaveLength(0);
    expect(draft.steps).toHaveLength(0);
    expect(draft.warnings.length).toBeGreaterThan(0);
  });

  it('parst manuell eingefügten Rezepttext konservativ', () => {
    const draft = parseManualRecipeTextToDraft(
      [
        'Schnelle Tomatensuppe',
        'Perfekt für kalte Tage.',
        '',
        'Zutaten:',
        '- 800 g Tomaten',
        '- 1 Zwiebel',
        '',
        'Zubereitung:',
        '1. Zwiebel würfeln und anschwitzen.',
        '2. Tomaten zugeben und pürieren.',
      ].join('\n'),
      'https://example.org/tomatensuppe',
    );

    expect(draft.parseSource).toBe('manual-text');
    expect(draft.title).toBe('Schnelle Tomatensuppe');
    expect(draft.ingredients).toHaveLength(2);
    expect(draft.steps).toHaveLength(2);
  });

  it('prüft Weiterleitungen, Größenlimit, Abbruch und Zugriffsverweigerung beim Abruf', async () => {
    // 1) Öffentliche Weiterleitung erlauben
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: 'https://ziel.example.org/rezept' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('<html><title>Zielrezept</title></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const okRes = await fetchRecipePageSafely('https://start.example.org/r');
    expect(okRes.redirected).toBe(true);
    expect(okRes.finalUrl).toBe('https://ziel.example.org/rezept');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');

    // 2) Weiterleitung auf lokale IP blockieren
    fetchMock.mockReset().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1/internal' },
      }),
    );
    await expect(fetchRecipePageSafely('https://start.example.org/redir')).rejects.toThrow(
      /blockiert/i,
    );

    // 3) Größenlimit durchsetzen
    fetchMock.mockReset().mockResolvedValueOnce(
      new Response('x'.repeat(200), {
        status: 200,
        headers: { 'content-type': 'text/html', 'content-length': '200' },
      }),
    );
    await expect(
      fetchRecipePageSafely('https://start.example.org/big', { maxBytes: 50 }),
    ).rejects.toThrow(/Größenlimit/i);

    // 4) Benutzerabbruch
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchRecipePageSafely('https://start.example.org/abort', { signal: controller.signal }),
    ).rejects.toThrow(/abgebrochen/i);

    // 5) Paywall / HTTP 403 ohne Umgehung melden
    fetchMock.mockReset().mockResolvedValueOnce(
      new Response('Forbidden', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    );
    await expect(fetchAndAnalyzeRecipeUrl('https://paywall.example.org/rezept')).rejects.toThrow(
      /Bezahlschranke|Zugriff verweigert/i,
    );
  });

  it('speichert einen bestätigten Importentwurf verlustfrei in SQLite', async () => {
    const db: TestSqlJsConnection = await createRawSqlJsConnection();
    try {
      const dbService = DatabaseService.getInstance();
      await dbService.runSchemaMigration(db);
      vi.spyOn(dbService, 'getDatabase').mockResolvedValue(db);

      const repo = new RecipeRepository();
      const draft = await parseRecipeContentToDraft(
        `<script type="application/ld+json">${JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Recipe',
          name: 'Kartoffel-Lauch-Suppe',
          description: 'Cremig und einfach.',
          recipeYield: '4 Portionen',
          prepTime: 'PT15M',
          cookTime: 'PT25M',
          recipeIngredient: ['600 g Kartoffeln', '2 Stangen Lauch'],
          recipeInstructions: ['Gemüse schneiden.', 'In Brühe kochen und pürieren.'],
        })}</script>`,
        {
          sourceUrl: 'https://suppen.example.org/kartoffel-lauch',
          finalUrl: 'https://suppen.example.org/kartoffel-lauch',
        },
      );

      const saved = await saveUrlRecipeDraft(draft, {
        downloadImage: false,
        repository: repo,
      });
      const stored = await repo.getById(saved.recipeId);

      expect(stored).not.toBeNull();
      expect(stored?.name).toBe('Kartoffel-Lauch-Suppe');
      expect(stored?.description).toContain('Quelle: https://suppen.example.org/kartoffel-lauch');
      expect(stored?.ingredients).toHaveLength(2);
      expect(stored?.steps).toHaveLength(2);
    } finally {
      await db.close();
    }
  });
});
