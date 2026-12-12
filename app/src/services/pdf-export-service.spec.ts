import { describe, expect, it } from 'vitest';
import { generateRecipePdf, wrapPdfLines } from './pdf-export-service';
import type { Recipe } from './recipe-repository';

const SAMPLE_RECIPE: Recipe = {
  id: 'rec-1',
  main_photo_id: null,
  name: 'Schwäbische Käsespätzle mit Röstzwiebeln',
  description: 'Cremig, herzhaft und schnell zubereitet für die ganze Familie.',
  category: 'Hauptgericht',
  suitable_meal_type_ids: [],
  default_servings: 4,
  preparation_minutes: 15,
  cooking_minutes: 25,
  is_favorite: true,
  archived_at: null,
  ingredients: [
    { name: 'Mehl', quantity: 400, unit: 'g' },
    { name: 'Eier', quantity: 4, unit: 'Stück' },
    { name: 'Bergkäse', quantity: 250, unit: 'g' },
  ],
  steps: [
    'Mehl, Eier und etwas Wasser zu einem zähen Spätzleteig schlagen.',
    'Den Teig ins kochende Salzwasser hobeln und abschöpfen.',
    'Schichtweise mit geriebenem Bergkäse vermengen und mit Röstzwiebeln servieren.',
  ],
  created_at: '2026-01-01T10:00:00.000Z',
  updated_at: '2026-01-01T10:00:00.000Z',
};

describe('pdf-export-service', () => {
  it('bricht lange Zeilen passend zur A4-Breite um', () => {
    const lines = wrapPdfLines(
      'Dies ist ein sehr langer Zubereitungsschritt mit mehreren Wörtern für das Familienkochbuch.',
      160,
      10.5,
    );
    expect(lines.length).toBeGreaterThan(2);
  });

  it('erzeugt ein gültiges A4-PDF-1.4 mit skalierten Portionsmengen und WinAnsi-Umlauten', async () => {
    const bytes = await generateRecipePdf(SAMPLE_RECIPE, {
      servings: 6,
      categoryLabel: 'Hauptgericht',
      exportedAt: new Date('2026-12-08T12:00:00.000Z'),
    });

    const ascii = new TextDecoder('latin1').decode(bytes);
    expect(ascii.startsWith('%PDF-1.4')).toBe(true);
    expect(ascii.includes('/MediaBox [0 0 595.28 841.89]')).toBe(true);
    expect(ascii.includes('/Encoding /WinAnsiEncoding')).toBe(true);
    expect(ascii.trimEnd().endsWith('%%EOF')).toBe(true);

    // 400 g Mehl bei 4 Portionen -> 600 g bei 6 Portionen (Hex-encoded WinAnsi in Content-Stream)
    // "600 g" -> hex 36 30 30 20 67
    expect(ascii).toContain('3630302067');
    // "Portionen: 6" -> "506f7274696f6e656e3a2036"
    expect(ascii).toContain('506f7274696f6e656e3a2036');
  });

  it('bricht lange Rezepte sauber auf mehrere A4-Seiten um', async () => {
    const longRecipe: Recipe = {
      ...SAMPLE_RECIPE,
      steps: Array.from({ length: 40 }, (_, i) =>
        `Schritt ${i + 1}: Ausführliche Beschreibung des Kochvorgangs mit vielen Details für das Familienessen.`,
      ),
    };

    const bytes = await generateRecipePdf(longRecipe, { servings: 4 });
    const ascii = new TextDecoder('latin1').decode(bytes);
    expect(ascii).toContain('/Count 3');
  });

  it('bettet ein gültiges JPEG-Foto als PDF-XObject ein', async () => {
    // Minimaler gültiger JPEG-Header mit SOF0-Segment (10x8 Pixel)
    const minimalJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x08, 0x00, 0x0a, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    const base64 = btoa(String.fromCharCode(...minimalJpeg));

    const bytes = await generateRecipePdf(SAMPLE_RECIPE, {
      servings: 4,
      photoDataUrl: `data:image/jpeg;base64,${base64}`,
    });

    const ascii = new TextDecoder('latin1').decode(bytes);
    expect(ascii).toContain('/Subtype /Image /Width 10 /Height 8');
    expect(ascii).toContain('/Filter /DCTDecode');
    expect(ascii).toContain('/Im1 Do');
  });
});
