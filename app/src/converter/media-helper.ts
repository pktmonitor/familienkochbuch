import type {
  ConverterInputFile,
  QualityIssue,
  UniversalMediaAsset,
  UniversalMediaRef,
} from './types';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  base64ToBytes,
  createStableId,
  detectImageMimeFromBytes,
  extensionToMimeType,
  isImageExtension,
  isSafeHttpUrl,
  sha256Hex,
} from './utils';

export class MediaCollector {
  public readonly assets: UniversalMediaAsset[] = [];
  public readonly issues: QualityIssue[] = [];
  private readonly byHash = new Map<string, UniversalMediaAsset>();

  public async addBinary(
    bytes: Uint8Array,
    options: {
      filenameHint?: string;
      declaredMimeType?: string;
      recipeId?: string;
      recipeTitle?: string;
      role?: 'main' | 'step' | 'gallery';
      stepPosition?: number;
      preferredId?: string;
    } = {},
  ): Promise<UniversalMediaRef | null> {
    if (bytes.byteLength === 0) {
      this.issues.push({
        code: 'invalid-image',
        severity: 'warning',
        status: 'unsupported',
        recipeId: options.recipeId,
        recipeTitle: options.recipeTitle,
        fieldPath: `media:${options.filenameHint ?? 'empty'}`,
        message: `Leere Bilddatei wurde übersprungen (${options.filenameHint ?? 'unbenannt'}).`,
      });
      return null;
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      this.issues.push({
        code: 'invalid-image',
        severity: 'warning',
        status: 'unsupported',
        recipeId: options.recipeId,
        recipeTitle: options.recipeTitle,
        fieldPath: `media:${options.filenameHint ?? 'large'}`,
        message: `Bild überschreitet das Limit von ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
      });
      return null;
    }

    const detectedMime = detectImageMimeFromBytes(bytes);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
      this.issues.push({
        code: 'invalid-image',
        severity: 'warning',
        status: 'unsupported',
        recipeId: options.recipeId,
        recipeTitle: options.recipeTitle,
        fieldPath: `media:${options.filenameHint ?? 'unknown'}`,
        message: `Nicht unterstütztes oder beschädigtes Bildformat (${options.declaredMimeType ?? options.filenameHint ?? 'unbekannt'}).`,
      });
      return null;
    }

    const sha256 = await sha256Hex(bytes);
    const existing = this.byHash.get(sha256);
    if (existing) {
      return {
        mediaId: existing.id,
        role: options.role ?? 'main',
        stepPosition: options.stepPosition,
      };
    }

    const asset: UniversalMediaAsset = {
      id: options.preferredId?.trim() || createStableId('med'),
      sha256,
      mimeType: detectedMime,
      byteSize: bytes.byteLength,
      filenameHint: options.filenameHint,
      storage: {
        kind: 'binary',
        bytes,
        filenameHint: options.filenameHint,
      },
    };
    this.assets.push(asset);
    this.byHash.set(sha256, asset);
    return {
      mediaId: asset.id,
      role: options.role ?? 'main',
      stepPosition: options.stepPosition,
    };
  }

  public async addBase64(
    base64: string,
    options: {
      filenameHint?: string;
      declaredMimeType?: string;
      recipeId?: string;
      recipeTitle?: string;
      role?: 'main' | 'step' | 'gallery';
      preferredId?: string;
    } = {},
  ): Promise<UniversalMediaRef | null> {
    try {
      const bytes = base64ToBytes(base64);
      return await this.addBinary(bytes, options);
    } catch {
      this.issues.push({
        code: 'invalid-image',
        severity: 'warning',
        status: 'unsupported',
        recipeId: options.recipeId,
        recipeTitle: options.recipeTitle,
        fieldPath: `media:${options.filenameHint ?? 'base64'}`,
        message: 'Base64-kodiertes Bild konnte nicht dekodiert werden.',
      });
      return null;
    }
  }

  public addExternalUrl(
    rawUrl: string,
    options: {
      recipeId?: string;
      recipeTitle?: string;
      role?: 'main' | 'step' | 'gallery';
      stepPosition?: number;
    } = {},
  ): UniversalMediaRef | null {
    const safeUrl = isSafeHttpUrl(rawUrl);
    if (!safeUrl) {
      return this.addMissing(rawUrl, options);
    }
    const asset: UniversalMediaAsset = {
      id: createStableId('med'),
      mimeType: extensionToMimeType(safeUrl) ?? 'image/jpeg',
      storage: { kind: 'external-url', url: safeUrl },
    };
    this.assets.push(asset);
    this.issues.push({
      code: 'external-image',
      severity: 'info',
      status: 'partial',
      recipeId: options.recipeId,
      recipeTitle: options.recipeTitle,
      fieldPath: 'media.externalUrl',
      message: `Externes Bild wird offline nicht automatisch heruntergeladen: ${safeUrl}`,
    });
    return {
      mediaId: asset.id,
      role: options.role ?? 'main',
      stepPosition: options.stepPosition,
    };
  }

  public addMissing(
    originalRef: string,
    options: {
      recipeId?: string;
      recipeTitle?: string;
      role?: 'main' | 'step' | 'gallery';
      stepPosition?: number;
    } = {},
  ): UniversalMediaRef {
    const asset: UniversalMediaAsset = {
      id: createStableId('med'),
      mimeType: extensionToMimeType(originalRef) ?? 'application/octet-stream',
      filenameHint: originalRef,
      storage: { kind: 'missing', originalRef },
    };
    this.assets.push(asset);
    this.issues.push({
      code: 'missing-image',
      severity: 'warning',
      status: 'partial',
      recipeId: options.recipeId,
      recipeTitle: options.recipeTitle,
      fieldPath: 'media.missing',
      message: `Referenziertes Bild wurde nicht gefunden: "${originalRef}".`,
    });
    return {
      mediaId: asset.id,
      role: options.role ?? 'main',
      stepPosition: options.stepPosition,
    };
  }
}

export function findImageFileByRef(
  files: ConverterInputFile[],
  ref: string,
  preferredDir = '',
): ConverterInputFile | undefined {
  const cleanRef = ref.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
  if (!cleanRef) return undefined;
  const refBasename = cleanRef.split('/').pop() ?? cleanRef;

  const imageFiles = files.filter(f => isImageExtension(f.path));
  const cleanDir = preferredDir.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();

  // 1) Exakter Pfad relativ zum Rezeptordner
  if (cleanDir) {
    const relTarget = `${cleanDir}/${cleanRef}`;
    const exactRel = imageFiles.find(f => f.path.toLowerCase() === relTarget);
    if (exactRel) return exactRel;
    const baseRel = imageFiles.find(
      f => f.path.toLowerCase() === `${cleanDir}/${refBasename}`,
    );
    if (baseRel) return baseRel;
  }

  // 2) Exakter Gesamtpfad
  const exact = imageFiles.find(f => f.path.toLowerCase() === cleanRef);
  if (exact) return exact;

  // 3) Suffix-/Dateinamen-Übereinstimmung
  const bySuffix = imageFiles.find(f => f.path.toLowerCase().endsWith(`/${cleanRef}`));
  if (bySuffix) return bySuffix;

  return imageFiles.find(f => f.name.toLowerCase() === refBasename);
}

export function getMainBinaryMedia(
  recipeMediaRefs: UniversalMediaRef[],
  assets: UniversalMediaAsset[],
): UniversalMediaAsset | undefined {
  const byId = new Map(assets.map(a => [a.id, a]));
  const mainRef = recipeMediaRefs.find(r => r.role === 'main') ?? recipeMediaRefs[0];
  if (!mainRef) return undefined;
  const asset = byId.get(mainRef.mediaId);
  if (!asset || asset.storage.kind !== 'binary') return undefined;
  return asset;
}

export function getAllBinaryMediaForRecipe(
  recipeMediaRefs: UniversalMediaRef[],
  assets: UniversalMediaAsset[],
): Array<{ ref: UniversalMediaRef; asset: UniversalMediaAsset & { storage: { kind: 'binary'; bytes: Uint8Array; filenameHint?: string } } }> {
  const byId = new Map(assets.map(a => [a.id, a]));
  const out: Array<{ ref: UniversalMediaRef; asset: UniversalMediaAsset & { storage: { kind: 'binary'; bytes: Uint8Array; filenameHint?: string } } }> = [];
  for (const ref of recipeMediaRefs) {
    const asset = byId.get(ref.mediaId);
    if (asset && asset.storage.kind === 'binary') {
      out.push({
        ref,
        asset: asset as UniversalMediaAsset & { storage: { kind: 'binary'; bytes: Uint8Array; filenameHint?: string } },
      });
    }
  }
  return out;
}
