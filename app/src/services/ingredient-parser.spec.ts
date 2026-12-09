import { describe, expect, it } from 'vitest';
import { parseIngredientLines, parseSingleIngredientLine } from './ingredient-parser';

describe('ingredient-parser', () => {
  it('erkennt Standardzeilen mit Menge, deutscher Einheit und Zutat', () => {
    const parsed = parseIngredientLines(
      '400 g Mehl\n250 ml Milch\n1,5 EL Olivenöl\n2 Eier\n1 Prise Salz',
    );

    expect(parsed).toHaveLength(5);
    expect(parsed[0]).toMatchObject({ recognized: true, quantity: 400, unit: 'g', name: 'Mehl' });
    expect(parsed[1]).toMatchObject({ recognized: true, quantity: 250, unit: 'ml', name: 'Milch' });
    expect(parsed[2]).toMatchObject({ recognized: true, quantity: 1.5, unit: 'EL', name: 'Olivenöl' });
    expect(parsed[3]).toMatchObject({ recognized: true, quantity: 2, unit: '', name: 'Eier' });
    expect(parsed[4]).toMatchObject({ recognized: true, quantity: 1, unit: 'Prise', name: 'Salz' });
  });

  it('verarbeitet Aufzählungszeichen, Brüche und Unicode-Brüche', () => {
    expect(parseSingleIngredientLine('- ½ TL Zimt')).toMatchObject({
      recognized: true,
      quantity: 0.5,
      unit: 'TL',
      name: 'Zimt',
    });

    expect(parseSingleIngredientLine('• 1 1/2 l Gemüsebrühe')).toMatchObject({
      recognized: true,
      quantity: 1.5,
      unit: 'l',
      name: 'Gemüsebrühe',
    });
  });

  it('markiert reine Textzeilen oder Bereiche als zu prüfen ohne Datenverlust', () => {
    const range = parseSingleIngredientLine('2-3 Prisen Muskat');
    expect(range).toMatchObject({
      recognized: false,
      quantity: null,
      unit: '',
      name: '2-3 Prisen Muskat',
    });

    const freeText = parseSingleIngredientLine('Etwas frische Petersilie');
    expect(freeText).toMatchObject({
      recognized: false,
      quantity: null,
      unit: '',
      name: 'Etwas frische Petersilie',
    });
  });
});
