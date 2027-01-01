import type { Recipe } from './recipe-repository';
import { formatIngredientQuantity, scaleIngredientQuantity } from './recipe-scaling';

import type { MealTypeWithSlots } from './meal-config-types';
import type { PantryCheckItem } from './pantry-check-service';
import type { ShoppingItem } from './shopping-types';
import type { WeeklyPlan } from './weekly-plan-repository';

export interface PdfNextTimeNoteItem {
  label: string;
  text: string;
}

export interface PdfExportOptions {
  servings: number;
  categoryLabel?: string | null;
  photoDataUrl?: string | null;
  exportedAt?: Date;
  nextTimeNotes?: ReadonlyArray<PdfNextTimeNoteItem>;
  largePrint?: boolean;
}

export interface WeeklyPlanPdfOptions {
  weeklyPlan: WeeklyPlan;
  weekRangeLabel: string;
  calendarWeekNumber: number;
  mealTypes: ReadonlyArray<MealTypeWithSlots>;
  recipesById: ReadonlyMap<string, Recipe> | Record<string, Recipe>;
  missingIngredients?: ReadonlyArray<PantryCheckItem>;
  shoppingItems?: ReadonlyArray<ShoppingItem>;
  includeMissingIngredients?: boolean;
  includeShoppingList?: boolean;
  largePrint?: boolean;
  exportedAt?: Date;
}

interface EmbeddedJpegImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 48;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const WIN_ANSI_SPECIAL: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function toWinAnsiBytes(text: string): number[] {
  const bytes: number[] = [];
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/→/g, '->')
    .replace(/✓/g, '*')
    .replace(/★/g, '*')
    .replace(/☆/g, '-')
    .replace(/♥/g, '*')
    .replace(/½/g, '1/2')
    .replace(/¼/g, '1/4')
    .replace(/¾/g, '3/4');

  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0x20;
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WIN_ANSI_SPECIAL[code] !== undefined) {
      bytes.push(WIN_ANSI_SPECIAL[code]);
    } else if (code === 0x09) {
      bytes.push(0x20);
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return bytes;
}

function pdfStringHex(text: string): string {
  const bytes = toWinAnsiBytes(text);
  return `<${bytes.map(b => b.toString(16).padStart(2, '0')).join('')}>`;
}

function estimateTextWidth(text: string, fontSize: number, bold: boolean): number {
  let units = 0;
  for (const ch of text) {
    if ('ijlItf1.,:;!\'| '.includes(ch)) {
      units += 0.34;
    } else if ('mwMWÄÖÜ@#%&'.includes(ch)) {
      units += 0.78;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.65;
    } else {
      units += 0.53;
    }
  }
  return units * fontSize * (bold ? 1.05 : 1);
}

export function wrapPdfLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  bold = false,
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = '';
        }
        if (estimateTextWidth(word, fontSize, bold) <= maxWidth) {
          currentLine = word;
        } else {
          // Sehr langes Wort umbrechen.
          let chunk = '';
          for (const char of word) {
            if (
              chunk &&
              estimateTextWidth(chunk + char, fontSize, bold) > maxWidth
            ) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          currentLine = chunk;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [''];
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    offset += 2;

    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && offset + 7 < bytes.length) {
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }

    offset += segmentLength;
  }

  return null;
}

async function prepareEmbeddedJpeg(
  photoDataUrl: string | null | undefined,
): Promise<EmbeddedJpegImage | null> {
  if (!photoDataUrl) return null;
  const match = photoDataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;

  const mimeType = match[1].toLowerCase();
  const base64Data = match[2];

  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    const bytes = base64ToUint8Array(base64Data);
    const dims = parseJpegDimensions(bytes);
    if (dims) {
      return { bytes, width: dims.width, height: dims.height };
    }
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  try {
    const img = new Image();
    img.src = photoDataUrl;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) return null;

    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.86);
    canvas.width = 0;
    canvas.height = 0;

    const jpegMatch = jpegUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!jpegMatch) return null;

    return {
      bytes: base64ToUint8Array(jpegMatch[1]),
      width,
      height,
    };
  } catch {
    return null;
  }
}

export async function generateRecipePdf(
  recipe: Recipe,
  options: PdfExportOptions,
): Promise<Uint8Array> {
  const targetServings =
    Number.isFinite(options.servings) && options.servings > 0
      ? options.servings
      : recipe.default_servings || 1;
  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 1;

  const isLarge = Boolean(options.largePrint);
  const titleSize = isLarge ? 25 : 20;
  const titleStep = isLarge ? 30 : 25;
  const headingSize = isLarge ? 16.5 : 13.5;
  const bodySize = isLarge ? 13 : 10.5;
  const lineStep = isLarge ? 19 : 15;
  const metaSize = isLarge ? 12 : 10.5;

  const embeddedPhoto = await prepareEmbeddedJpeg(options.photoDataUrl);
  const exportedDateLabel = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(options.exportedAt ?? new Date());

  const pages: string[][] = [[]];
  let cursorY = A4_HEIGHT - MARGIN_TOP;

  const pushCommand = (cmd: string) => {
    pages[pages.length - 1].push(cmd);
  };

  const addNewPage = () => {
    pages.push([]);
    cursorY = A4_HEIGHT - MARGIN_TOP;
    pushCommand('0.45 0.43 0.39 rg');
    pushCommand(
      `BT /F2 9 Tf ${MARGIN_X} ${(A4_HEIGHT - 32).toFixed(2)} Td ${pdfStringHex(recipe.name)} Tj ET`,
    );
    pushCommand('0.88 0.85 0.80 RG 0.6 w');
    pushCommand(
      `${MARGIN_X} ${(A4_HEIGHT - 39).toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${(A4_HEIGHT - 39).toFixed(2)} l S`,
    );
    cursorY = A4_HEIGHT - 60;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      addNewPage();
    }
  };

  const drawTextLine = (
    text: string,
    x: number,
    y: number,
    font: 'F1' | 'F2',
    size: number,
    rgb: [number, number, number] = [0.12, 0.12, 0.12],
  ) => {
    pushCommand(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`);
    pushCommand(`BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfStringHex(text)} Tj ET`);
  };

  // Salbeigrüner Akzentbalken oben auf Seite 1
  pushCommand('0.24 0.42 0.35 rg');
  pushCommand(`${MARGIN_X} ${(A4_HEIGHT - 34).toFixed(2)} ${CONTENT_WIDTH.toFixed(2)} 4 re f`);
  cursorY = A4_HEIGHT - 56;

  if (options.categoryLabel?.trim()) {
    drawTextLine(
      options.categoryLabel.trim().toUpperCase(),
      MARGIN_X,
      cursorY,
      'F2',
      isLarge ? 10.5 : 9.5,
      [0.77, 0.43, 0.31],
    );
    cursorY -= isLarge ? 20 : 18;
  }

  // Titel
  const titleLines = wrapPdfLines(recipe.name, CONTENT_WIDTH, titleSize, true);
  for (const line of titleLines) {
    ensureSpace(titleStep + 2);
    drawTextLine(line, MARGIN_X, cursorY, 'F2', titleSize);
    cursorY -= titleStep;
  }

  cursorY -= 4;

  // Meta-Informationen
  const metaParts: string[] = [`Portionen: ${targetServings}`];
  if (recipe.preparation_minutes > 0) {
    metaParts.push(`Vorbereitung: ${recipe.preparation_minutes} Min.`);
  }
  if (recipe.cooking_minutes > 0) {
    metaParts.push(`Kochzeit: ${recipe.cooking_minutes} Min.`);
  }
  const metaLines = wrapPdfLines(metaParts.join('   ·   '), CONTENT_WIDTH, metaSize, false);
  for (const line of metaLines) {
    ensureSpace(lineStep + 2);
    drawTextLine(line, MARGIN_X, cursorY, 'F1', metaSize, [0.35, 0.33, 0.3]);
    cursorY -= lineStep;
  }

  // Trennlinie
  cursorY -= 4;
  pushCommand('0.86 0.83 0.78 RG 0.8 w');
  pushCommand(`${MARGIN_X} ${cursorY.toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${cursorY.toFixed(2)} l S`);
  cursorY -= 18;

  // Foto einbetten (falls vorhanden)
  if (embeddedPhoto) {
    const maxImgWidth = CONTENT_WIDTH;
    const maxImgHeight = isLarge ? 190 : 215;
    const scale = Math.min(
      maxImgWidth / embeddedPhoto.width,
      maxImgHeight / embeddedPhoto.height,
    );
    const drawW = embeddedPhoto.width * scale;
    const drawH = embeddedPhoto.height * scale;

    ensureSpace(drawH + 16);
    const imgX = MARGIN_X + (CONTENT_WIDTH - drawW) / 2;
    const imgY = cursorY - drawH;
    pushCommand(
      `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${imgX.toFixed(2)} ${imgY.toFixed(2)} cm /Im1 Do Q`,
    );
    cursorY = imgY - 18;
  }

  // Beschreibung
  if (recipe.description?.trim()) {
    const descLines = wrapPdfLines(recipe.description.trim(), CONTENT_WIDTH, bodySize);
    for (const line of descLines) {
      ensureSpace(lineStep + 2);
      if (line) {
        drawTextLine(line, MARGIN_X, cursorY, 'F1', bodySize, [0.22, 0.2, 0.19]);
      }
      cursorY -= lineStep;
    }
    cursorY -= 8;
  }

  // Zutaten-Überschrift
  ensureSpace(headingSize + lineStep + 14);
  drawTextLine('Zutaten', MARGIN_X, cursorY, 'F2', headingSize, [0.16, 0.34, 0.27]);
  cursorY -= headingSize + 8;

  if (recipe.ingredients.length === 0) {
    ensureSpace(lineStep + 4);
    drawTextLine('Keine Zutaten angegeben.', MARGIN_X, cursorY, 'F1', bodySize, [0.45, 0.42, 0.39]);
    cursorY -= lineStep + 4;
  } else {
    for (const ingredient of recipe.ingredients) {
      const scaledQty = scaleIngredientQuantity(
        ingredient.quantity,
        baseServings,
        targetServings,
      );
      const formattedQty = formatIngredientQuantity(scaledQty);
      const amountText = [formattedQty, ingredient.unit?.trim()]
        .filter(Boolean)
        .join(' ');
      const itemText = amountText
        ? `• ${amountText}  ${ingredient.name}`
        : `• ${ingredient.name}`;

      const lines = wrapPdfLines(itemText, CONTENT_WIDTH - 10, bodySize);
      // Normale 1-3-zeilige Zutaten zusammenhalten, überlange zeilenweise umbrechen
      if (lines.length <= 4) {
        ensureSpace(lines.length * lineStep + 2);
      } else {
        ensureSpace(lineStep + 2);
      }
      for (const [lineIndex, line] of lines.entries()) {
        ensureSpace(lineStep + 2);
        drawTextLine(
          line,
          lineIndex === 0 ? MARGIN_X + 4 : MARGIN_X + 16,
          cursorY,
          'F1',
          bodySize,
        );
        cursorY -= lineStep;
      }
    }
  }

  cursorY -= 12;

  // Zubereitung-Überschrift
  ensureSpace(headingSize + lineStep + 16);
  drawTextLine('Zubereitung', MARGIN_X, cursorY, 'F2', headingSize, [0.16, 0.34, 0.27]);
  cursorY -= headingSize + 8;

  if (recipe.steps.length === 0) {
    ensureSpace(lineStep + 4);
    drawTextLine('Keine Zubereitungsschritte angegeben.', MARGIN_X, cursorY, 'F1', bodySize, [0.45, 0.42, 0.39]);
    cursorY -= lineStep + 4;
  } else {
    const stepIndent = isLarge ? 28 : 22;
    for (const [idx, step] of recipe.steps.entries()) {
      const prefix = `${idx + 1}.`;
      const stepLines = wrapPdfLines(step, CONTENT_WIDTH - stepIndent - 4, bodySize);
      const maxBlockHeight = A4_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM - 40;
      const estimatedBlock = stepLines.length * lineStep + 8;
      if (estimatedBlock <= maxBlockHeight) {
        ensureSpace(estimatedBlock);
      } else {
        // Sehr langer Schritt darf sinnvoll über mehrere Seiten laufen
        ensureSpace(lineStep * 2 + 8);
      }

      for (const [lineIdx, line] of stepLines.entries()) {
        ensureSpace(lineStep + 2);
        if (lineIdx === 0) {
          drawTextLine(prefix, MARGIN_X, cursorY, 'F2', bodySize, [0.16, 0.34, 0.27]);
        }
        if (line) {
          drawTextLine(line, MARGIN_X + stepIndent, cursorY, 'F1', bodySize);
        }
        cursorY -= lineStep;
      }
      cursorY -= isLarge ? 9 : 6;
    }
  }

  // Optionale „Beim nächsten Mal“-Notizen
  const notes = (options.nextTimeNotes ?? []).filter(n => n.text.trim().length > 0);
  if (notes.length > 0) {
    cursorY -= 8;
    ensureSpace(headingSize + lineStep + 20);
    pushCommand('0.86 0.83 0.78 RG 0.8 w');
    pushCommand(`${MARGIN_X} ${cursorY.toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${cursorY.toFixed(2)} l S`);
    cursorY -= 18;

    drawTextLine('Beim nächsten Mal beachten', MARGIN_X, cursorY, 'F2', headingSize, [0.16, 0.34, 0.27]);
    cursorY -= headingSize + 8;

    for (const note of notes) {
      const formatted = note.label.trim()
        ? `${note.label.trim()}: ${note.text.trim()}`
        : note.text.trim();
      const noteLines = wrapPdfLines(`• ${formatted}`, CONTENT_WIDTH - 10, bodySize);
      for (const [lineIdx, line] of noteLines.entries()) {
        ensureSpace(lineStep + 2);
        drawTextLine(line, lineIdx === 0 ? MARGIN_X + 4 : MARGIN_X + 14, cursorY, 'F1', bodySize, [0.24, 0.22, 0.2]);
        cursorY -= lineStep;
      }
      cursorY -= 4;
    }
  }

  // Fußzeile auf jeder Seite ergänzen
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i += 1) {
    const modeLabel = isLarge ? ' · Großdruck' : '';
    const footerText = `Familienkochbuch${modeLabel} · Exportiert am ${exportedDateLabel} · Seite ${i + 1} von ${totalPages}`;
    pages[i].push('0.52 0.49 0.45 rg');
    pages[i].push(
      `BT /F1 8.5 Tf ${MARGIN_X} 26 Td ${pdfStringHex(footerText)} Tj ET`,
    );
  }

  return assemblePdfBytes(pages, embeddedPhoto);
}

function lookupRecipe(
  recipesById: ReadonlyMap<string, Recipe> | Record<string, Recipe>,
  id: string,
): Recipe | undefined {
  if (recipesById instanceof Map) {
    return recipesById.get(id);
  }
  return (recipesById as Record<string, Recipe>)[id];
}

function formatPrintableDayLabel(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

/**
 * Erstellt einen druckbaren A4-Wochenplan als PDF.
 * Berücksichtigt ausschließlich aktivierte Mahlzeiten und Gerichtsfelder –
 * deaktivierte Mahlzeiten erzeugen keine leeren Bereiche.
 */
export async function generateWeeklyPlanPdf(
  options: WeeklyPlanPdfOptions,
): Promise<Uint8Array> {
  const isLarge = Boolean(options.largePrint);
  const titleSize = isLarge ? 23 : 19;
  const daySize = isLarge ? 14.5 : 12.5;
  const bodySize = isLarge ? 12 : 10;
  const lineStep = isLarge ? 17.5 : 14;

  const exportedDateLabel = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(options.exportedAt ?? new Date());

  const activeMealTypes = [...options.mealTypes]
    .filter(mt => mt.is_active && mt.archived_at === null)
    .sort((a, b) => a.sort_order - b.sort_order);
  const activeMealTypeIds = new Set(activeMealTypes.map(mt => mt.id));

  const pages: string[][] = [[]];
  let cursorY = A4_HEIGHT - MARGIN_TOP;

  const pushCommand = (cmd: string) => {
    pages[pages.length - 1].push(cmd);
  };

  const addNewPage = () => {
    pages.push([]);
    cursorY = A4_HEIGHT - MARGIN_TOP;
    pushCommand('0.45 0.43 0.39 rg');
    pushCommand(
      `BT /F2 9 Tf ${MARGIN_X} ${(A4_HEIGHT - 32).toFixed(2)} Td ${pdfStringHex(`Wochenplan KW ${options.calendarWeekNumber} · ${options.weekRangeLabel}`)} Tj ET`,
    );
    pushCommand('0.88 0.85 0.80 RG 0.6 w');
    pushCommand(
      `${MARGIN_X} ${(A4_HEIGHT - 39).toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${(A4_HEIGHT - 39).toFixed(2)} l S`,
    );
    cursorY = A4_HEIGHT - 60;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      addNewPage();
    }
  };

  const drawTextLine = (
    text: string,
    x: number,
    y: number,
    font: 'F1' | 'F2',
    size: number,
    rgb: [number, number, number] = [0.12, 0.12, 0.12],
  ) => {
    pushCommand(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`);
    pushCommand(`BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfStringHex(text)} Tj ET`);
  };

  // Kopfbalken
  pushCommand('0.24 0.42 0.35 rg');
  pushCommand(`${MARGIN_X} ${(A4_HEIGHT - 34).toFixed(2)} ${CONTENT_WIDTH.toFixed(2)} 4 re f`);
  cursorY = A4_HEIGHT - 56;

  drawTextLine('FAMILIENKOCHBUCH · WOCHENPLAN', MARGIN_X, cursorY, 'F2', 9.5, [0.77, 0.43, 0.31]);
  cursorY -= 20;

  const titleText = `Kalenderwoche ${options.calendarWeekNumber}: ${options.weekRangeLabel}`;
  for (const line of wrapPdfLines(titleText, CONTENT_WIDTH, titleSize, true)) {
    ensureSpace(titleSize + 6);
    drawTextLine(line, MARGIN_X, cursorY, 'F2', titleSize);
    cursorY -= titleSize + 5;
  }

  cursorY -= 4;
  pushCommand('0.86 0.83 0.78 RG 0.8 w');
  pushCommand(`${MARGIN_X} ${cursorY.toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${cursorY.toFixed(2)} l S`);
  cursorY -= 16;

  const sortedDays = [...options.weeklyPlan.days].sort((a, b) =>
    a.plan_date.localeCompare(b.plan_date),
  );

  for (const day of sortedDays) {
    ensureSpace(daySize + lineStep * 2 + 12);
    drawTextLine(formatPrintableDayLabel(day.plan_date), MARGIN_X, cursorY, 'F2', daySize, [0.16, 0.34, 0.27]);
    cursorY -= daySize + 4;
    pushCommand('0.88 0.85 0.80 RG 0.5 w');
    pushCommand(`${MARGIN_X} ${(cursorY + 3).toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${(cursorY + 3).toFixed(2)} l S`);
    cursorY -= 6;

    // Nur aktive Mahlzeiten darstellen – deaktivierte erzeugen keine leeren Zeilen
    const activeItemsForDay = day.planned_items.filter(item =>
      activeMealTypeIds.has(item.meal_type_id),
    );
    let printedAnyForDay = false;

    for (const mealType of activeMealTypes) {
      const mealItems = activeItemsForDay.filter(item => item.meal_type_id === mealType.id);
      if (mealItems.length === 0) continue;
      printedAnyForDay = true;

      const activeSlots = [...mealType.slots]
        .filter(slot => slot.is_active && slot.archived_at === null)
        .sort((a, b) => a.sort_order - b.sort_order);
      const slotNameById = new Map(activeSlots.map(s => [s.id, s.name]));

      ensureSpace(lineStep + 4);
      drawTextLine(mealType.name, MARGIN_X + 6, cursorY, 'F2', bodySize, [0.3, 0.28, 0.26]);
      cursorY -= lineStep;

      for (const item of mealItems) {
        const slotLabel = slotNameById.get(item.meal_slot_id);
        const recipe = lookupRecipe(options.recipesById, item.recipe_id);
        const recipeTitle = recipe?.name ?? 'Rezept';
        const statusLabel = item.status === 'cooked' ? ' [gekocht]' : '';
        const servingsLabel = item.servings > 0 ? ` (${item.servings} Port.)` : '';
        const rowText = slotLabel
          ? `• ${slotLabel}: ${recipeTitle}${servingsLabel}${statusLabel}`
          : `• ${recipeTitle}${servingsLabel}${statusLabel}`;

        for (const [idx, line] of wrapPdfLines(rowText, CONTENT_WIDTH - 24, bodySize).entries()) {
          ensureSpace(lineStep + 2);
          drawTextLine(line, idx === 0 ? MARGIN_X + 16 : MARGIN_X + 26, cursorY, 'F1', bodySize);
          cursorY -= lineStep;
        }
      }
      cursorY -= 2;
    }

    if (!printedAnyForDay) {
      ensureSpace(lineStep + 2);
      drawTextLine('Noch keine Gerichte geplant.', MARGIN_X + 10, cursorY, 'F1', bodySize, [0.5, 0.47, 0.44]);
      cursorY -= lineStep;
    }

    cursorY -= 10;
  }

  // Optionale fehlende Zutaten
  const missing = options.includeMissingIngredients
    ? (options.missingIngredients ?? [])
    : [];
  if (missing.length > 0) {
    ensureSpace(daySize + lineStep * 2 + 20);
    pushCommand('0.86 0.83 0.78 RG 0.8 w');
    pushCommand(`${MARGIN_X} ${cursorY.toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${cursorY.toFixed(2)} l S`);
    cursorY -= 18;

    drawTextLine('Fehlende Zutaten für diese Woche', MARGIN_X, cursorY, 'F2', daySize, [0.16, 0.34, 0.27]);
    cursorY -= daySize + 8;

    for (const item of missing) {
      const amount = item.shortfallDisplay || item.requiredDisplay || '';
      const lineText = amount ? `[ ] ${amount}  ${item.name}` : `[ ] ${item.name}`;
      for (const [idx, line] of wrapPdfLines(lineText, CONTENT_WIDTH - 12, bodySize).entries()) {
        ensureSpace(lineStep + 2);
        drawTextLine(line, idx === 0 ? MARGIN_X + 6 : MARGIN_X + 20, cursorY, 'F1', bodySize);
        cursorY -= lineStep;
      }
    }
    cursorY -= 10;
  }

  // Optionale Einkaufsliste (gruppiert nach Kategorie)
  const shopping = options.includeShoppingList
    ? (options.shoppingItems ?? []).filter(item => item.status === 'open')
    : [];
  if (shopping.length > 0) {
    ensureSpace(daySize + lineStep * 2 + 20);
    pushCommand('0.86 0.83 0.78 RG 0.8 w');
    pushCommand(`${MARGIN_X} ${cursorY.toFixed(2)} m ${(A4_WIDTH - MARGIN_X).toFixed(2)} ${cursorY.toFixed(2)} l S`);
    cursorY -= 18;

    drawTextLine('Einkaufsliste', MARGIN_X, cursorY, 'F2', daySize, [0.16, 0.34, 0.27]);
    cursorY -= daySize + 8;

    const byCategory = new Map<string, ShoppingItem[]>();
    for (const item of shopping) {
      const cat = item.category?.trim() || 'Sonstiges';
      const list = byCategory.get(cat) ?? [];
      list.push(item);
      byCategory.set(cat, list);
    }

    for (const [cat, items] of byCategory.entries()) {
      ensureSpace(lineStep * 2 + 4);
      drawTextLine(cat, MARGIN_X + 4, cursorY, 'F2', bodySize, [0.3, 0.28, 0.26]);
      cursorY -= lineStep;

      for (const item of items) {
        const qtyStr = item.quantity !== null && Number.isFinite(item.quantity)
          ? formatIngredientQuantity(item.quantity)
          : '';
        const amount = [qtyStr, item.unit?.trim()].filter(Boolean).join(' ');
        const text = amount ? `[ ] ${amount}  ${item.name}` : `[ ] ${item.name}`;
        for (const [idx, line] of wrapPdfLines(text, CONTENT_WIDTH - 20, bodySize).entries()) {
          ensureSpace(lineStep + 2);
          drawTextLine(line, idx === 0 ? MARGIN_X + 12 : MARGIN_X + 26, cursorY, 'F1', bodySize);
          cursorY -= lineStep;
        }
      }
      cursorY -= 4;
    }
  }

  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i += 1) {
    const modeLabel = isLarge ? ' · Großdruck' : '';
    const footerText = `Familienkochbuch${modeLabel} · Wochenplan KW ${options.calendarWeekNumber} · Exportiert am ${exportedDateLabel} · Seite ${i + 1} von ${totalPages}`;
    pages[i].push('0.52 0.49 0.45 rg');
    pages[i].push(
      `BT /F1 8.5 Tf ${MARGIN_X} 26 Td ${pdfStringHex(footerText)} Tj ET`,
    );
  }

  return assemblePdfBytes(pages, null);
}

function assemblePdfBytes(
  pages: string[][],
  embeddedPhoto: EmbeddedJpegImage | null,
): Uint8Array {
  const totalPages = pages.length;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const appendBytes = (data: Uint8Array) => {
    chunks.push(data);
    byteOffset += data.length;
  };
  const appendText = (text: string) => {
    appendBytes(encoder.encode(text));
  };

  appendText('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets: number[] = [0];
  const nextObjNum = () => offsets.length;

  const catalogObj = nextObjNum();
  offsets.push(0);
  const pagesObj = nextObjNum();
  offsets.push(0);
  const fontRegularObj = nextObjNum();
  offsets.push(0);
  const fontBoldObj = nextObjNum();
  offsets.push(0);

  let imageObj: number | null = null;
  if (embeddedPhoto) {
    imageObj = nextObjNum();
    offsets.push(0);
  }

  const pageObjNums: number[] = [];
  const contentObjNums: number[] = [];
  for (let i = 0; i < totalPages; i += 1) {
    pageObjNums.push(nextObjNum());
    offsets.push(0);
    contentObjNums.push(nextObjNum());
    offsets.push(0);
  }

  const writeObj = (objNum: number, body: string) => {
    offsets[objNum] = byteOffset;
    appendText(`${objNum} 0 obj\n${body}\nendobj\n`);
  };

  writeObj(
    catalogObj,
    `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`,
  );
  writeObj(
    pagesObj,
    `<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${totalPages} >>`,
  );
  writeObj(
    fontRegularObj,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  );
  writeObj(
    fontBoldObj,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );

  if (imageObj !== null && embeddedPhoto) {
    offsets[imageObj] = byteOffset;
    appendText(
      `${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${embeddedPhoto.width} /Height ${embeddedPhoto.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${embeddedPhoto.bytes.length} >>\nstream\n`,
    );
    appendBytes(embeddedPhoto.bytes);
    appendText('\nendstream\nendobj\n');
  }

  const xObjectDict = imageObj !== null ? ` /XObject << /Im1 ${imageObj} 0 R >>` : '';

  for (let i = 0; i < totalPages; i += 1) {
    const pageNum = pageObjNums[i];
    const contentNum = contentObjNums[i];
    const streamStr = pages[i].join('\n');
    const streamBytes = encoder.encode(streamStr);

    writeObj(
      pageNum,
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${A4_WIDTH} ${A4_HEIGHT}] /Resources << /Font << /F1 ${fontRegularObj} 0 R /F2 ${fontBoldObj} 0 R >>${xObjectDict} >> /Contents ${contentNum} 0 R >>`,
    );

    offsets[contentNum] = byteOffset;
    appendText(
      `${contentNum} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`,
    );
    appendBytes(streamBytes);
    appendText('\nendstream\nendobj\n');
  }

  const xrefOffset = byteOffset;
  appendText(`xref\n0 ${offsets.length}\n`);
  appendText('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    appendText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  appendText(
    `trailer\n<< /Size ${offsets.length} /Root ${catalogObj} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const output = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return output;
}
