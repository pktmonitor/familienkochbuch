import type { Recipe } from './recipe-repository';
import { formatIngredientQuantity, scaleIngredientQuantity } from './recipe-scaling';
import type { PdfNextTimeNoteItem } from './pdf-export-service';
import { exportBinaryFileOffline, sanitizeExportFilename } from './file-transfer';
import { nativeShareFile, nativeShareText } from './share-target-plugin';

export interface FormatRecipeShareOptions {
  servings: number;
  categoryLabel?: string | null;
  photoDataUrl?: string | null;
  nextTimeNotes?: ReadonlyArray<PdfNextTimeNoteItem>;
}

export interface RecipeShareResult {
  method: 'android-share' | 'web-share' | 'clipboard' | 'download';
  message: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

/**
 * Formatiert ein Rezept vollständig lokal als gut lesbaren Klartext.
 */
export function formatRecipeAsText(
  recipe: Recipe,
  options: FormatRecipeShareOptions,
): string {
  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 1;
  const targetServings =
    Number.isFinite(options.servings) && options.servings > 0
      ? options.servings
      : baseServings;

  const lines: string[] = [];
  lines.push(recipe.name.trim());
  if (options.categoryLabel?.trim()) {
    lines.push(`Kategorie: ${options.categoryLabel.trim()}`);
  }

  const meta: string[] = [`Portionen: ${targetServings}`];
  if (recipe.preparation_minutes > 0) {
    meta.push(`Vorbereitung: ${recipe.preparation_minutes} Min.`);
  }
  if (recipe.cooking_minutes > 0) {
    meta.push(`Kochzeit: ${recipe.cooking_minutes} Min.`);
  }
  lines.push(meta.join(' · '));

  if (recipe.description?.trim()) {
    lines.push('', recipe.description.trim());
  }

  lines.push('', 'Zutaten:');
  if (recipe.ingredients.length === 0) {
    lines.push('– Keine Zutaten angegeben.');
  } else {
    for (const ing of recipe.ingredients) {
      const scaled = scaleIngredientQuantity(ing.quantity, baseServings, targetServings);
      const qty = formatIngredientQuantity(scaled);
      const amount = [qty, ing.unit?.trim()].filter(Boolean).join(' ');
      lines.push(amount ? `• ${amount} ${ing.name}` : `• ${ing.name}`);
    }
  }

  lines.push('', 'Zubereitung:');
  if (recipe.steps.length === 0) {
    lines.push('– Keine Zubereitungsschritte angegeben.');
  } else {
    for (const [idx, step] of recipe.steps.entries()) {
      lines.push(`${idx + 1}. ${step}`);
    }
  }

  const notes = (options.nextTimeNotes ?? []).filter(n => n.text.trim().length > 0);
  if (notes.length > 0) {
    lines.push('', 'Beim nächsten Mal beachten:');
    for (const note of notes) {
      lines.push(note.label.trim() ? `• ${note.label.trim()}: ${note.text.trim()}` : `• ${note.text.trim()}`);
    }
  }

  lines.push('', '— Gesendet mit dem Familienkochbuch');
  return lines.join('\n');
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines) {
        const last = lines[lines.length - 1];
        lines[lines.length - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : `${last}…`;
        return lines;
      }
      current = word;
    }
  }
  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else {
      lines[lines.length - 1] = `${lines[lines.length - 1]}…`;
    }
  }
  return lines;
}

/**
 * Erzeugt vollständig lokal eine druck- und teilbare Bild-/Textkarte als PNG (1080×1350).
 */
export async function generateRecipeShareCardPng(
  recipe: Recipe,
  options: FormatRecipeShareOptions,
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    throw new Error('Bildkarte kann nur in einer Browser- oder App-Umgebung erzeugt werden.');
  }

  const width = 1080;
  const height = 1350;
  const pad = 72;
  const contentW = width - pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Zeichenfläche für die Bildkarte ist nicht verfügbar.');
  }

  const baseServings =
    Number.isFinite(recipe.default_servings) && recipe.default_servings > 0
      ? recipe.default_servings
      : 1;
  const targetServings =
    Number.isFinite(options.servings) && options.servings > 0
      ? options.servings
      : baseServings;

  // Hintergrund & Akzentrahmen
  ctx.fillStyle = '#FAF7F2';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#3D6B59';
  ctx.fillRect(0, 0, width, 18);

  let y = 84;

  // Kategorie
  if (options.categoryLabel?.trim()) {
    ctx.fillStyle = '#B86A4D';
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(options.categoryLabel.trim().toUpperCase(), pad, y);
    y += 44;
  }

  // Titel
  ctx.fillStyle = '#1D1B18';
  ctx.font = 'bold 54px system-ui, -apple-system, sans-serif';
  for (const line of wrapCanvasText(ctx, recipe.name, contentW, 2)) {
    ctx.fillText(line, pad, y);
    y += 64;
  }

  // Meta
  const meta: string[] = [`${targetServings} Portionen`];
  if (recipe.preparation_minutes > 0) meta.push(`Vorb.: ${recipe.preparation_minutes} Min.`);
  if (recipe.cooking_minutes > 0) meta.push(`Kochen: ${recipe.cooking_minutes} Min.`);
  ctx.fillStyle = '#5B554E';
  ctx.font = '28px system-ui, -apple-system, sans-serif';
  ctx.fillText(meta.join('   ·   '), pad, y + 6);
  y += 46;

  // Optionales Foto
  if (options.photoDataUrl) {
    try {
      const img = new Image();
      img.src = options.photoDataUrl;
      await img.decode();
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const boxH = 380;
        const imgAspect = img.naturalWidth / img.naturalHeight;
        const boxAspect = contentW / boxH;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;
        if (imgAspect > boxAspect) {
          sw = img.naturalHeight * boxAspect;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / boxAspect;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(pad, y, contentW, boxH);
        ctx.clip();
        ctx.drawImage(img, sx, sy, sw, sh, pad, y, contentW, boxH);
        ctx.restore();
        y += boxH + 40;
      }
    } catch {
      // Karte wird auch ohne Foto sauber erzeugt
    }
  } else {
    y += 16;
  }

  // Trennlinie
  ctx.strokeStyle = '#DDD6CC';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();
  y += 42;

  // Zutaten-Vorschau
  ctx.fillStyle = '#2E5445';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('Zutaten', pad, y);
  y += 44;

  ctx.fillStyle = '#23201D';
  ctx.font = '27px system-ui, -apple-system, sans-serif';
  const maxIng = options.photoDataUrl ? 9 : 14;
  const shownIngredients = recipe.ingredients.slice(0, maxIng);
  for (const ing of shownIngredients) {
    const scaled = scaleIngredientQuantity(ing.quantity, baseServings, targetServings);
    const qty = formatIngredientQuantity(scaled);
    const amount = [qty, ing.unit?.trim()].filter(Boolean).join(' ');
    const label = amount ? `• ${amount} ${ing.name}` : `• ${ing.name}`;
    for (const line of wrapCanvasText(ctx, label, contentW, 1)) {
      ctx.fillText(line, pad, y);
      y += 38;
    }
  }
  if (recipe.ingredients.length > maxIng) {
    ctx.fillStyle = '#6D655C';
    ctx.fillText(`… und ${recipe.ingredients.length - maxIng} weitere Zutaten`, pad, y);
    y += 42;
  } else {
    y += 14;
  }

  // Kurze Zubereitungs-Vorschau falls Platz
  if (y < height - 180 && recipe.steps.length > 0) {
    ctx.fillStyle = '#2E5445';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText('Zubereitung', pad, y);
    y += 42;

    ctx.fillStyle = '#23201D';
    ctx.font = '26px system-ui, -apple-system, sans-serif';
    for (const [idx, step] of recipe.steps.entries()) {
      if (y > height - 120) break;
      const lines = wrapCanvasText(ctx, `${idx + 1}. ${step}`, contentW, 2);
      for (const line of lines) {
        if (y > height - 110) break;
        ctx.fillText(line, pad, y);
        y += 35;
      }
      y += 8;
    }
  }

  // Fußzeile
  ctx.fillStyle = '#6D655C';
  ctx.font = '24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Familienkochbuch · Lokal geteilt', pad, height - 48);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => {
      if (b) resolve(b);
      else reject(new Error('PNG-Bildkarte konnte nicht erstellt werden.'));
    }, 'image/png');
  });
  const arrayBuffer = await blob.arrayBuffer();
  canvas.width = 0;
  canvas.height = 0;
  return new Uint8Array(arrayBuffer);
}

export async function shareTextLocally(
  title: string,
  text: string,
): Promise<RecipeShareResult> {
  if (await nativeShareText(title, text)) {
    return {
      method: 'android-share',
      message: 'Android-Teilen-Menü wurde geöffnet.',
    };
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return {
        method: 'web-share',
        message: 'Rezepttext wurde über das System geteilt.',
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'web-share', message: 'Teilen abgebrochen.' };
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return {
      method: 'clipboard',
      message: 'Rezepttext wurde in die Zwischenablage kopiert.',
    };
  }

  const bytes = new TextEncoder().encode(text);
  const filename = sanitizeExportFilename(title, '.txt');
  const res = await exportBinaryFileOffline(bytes, filename, 'text/plain;charset=utf-8');
  return {
    method: 'download',
    message: `Rezepttext gespeichert (${res.locationLabel}).`,
  };
}

export async function shareBinaryFileLocally(options: {
  title: string;
  text?: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<RecipeShareResult> {
  const base64Data = uint8ToBase64(options.bytes);
  const usedNative = await nativeShareFile({
    title: options.title,
    text: options.text,
    filename: options.filename,
    mimeType: options.mimeType,
    base64Data,
  });
  if (usedNative) {
    return {
      method: 'android-share',
      message: 'Android-Teilen-Menü wurde geöffnet.',
    };
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const copy = new Uint8Array(options.bytes.byteLength);
      copy.set(options.bytes);
      const file = new File([copy.buffer], options.filename, { type: options.mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: options.title,
          text: options.text,
          files: [file],
        });
        return {
          method: 'web-share',
          message: 'Datei wurde über das System geteilt.',
        };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'web-share', message: 'Teilen abgebrochen.' };
      }
    }
  }

  const res = await exportBinaryFileOffline(options.bytes, options.filename, options.mimeType);
  return {
    method: 'download',
    message: `Datei gespeichert (${res.locationLabel}).`,
  };
}
