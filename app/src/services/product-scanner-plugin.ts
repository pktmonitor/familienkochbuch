import { Capacitor, registerPlugin } from '@capacitor/core';
import jsQR from 'jsqr';
import { MediaVault, type StoredMediaAsset } from './media-vault';
import {
  mapOpenFoodFactsV3Response,
  normalizeBarcodeDigits,
} from './product-recognition-parser';
import type {
  OpenFoodFactsProductResult,
  SupportedBarcodeFormat,
} from './product-recognition-types';
import { makeUuid } from './uuid';
import { WebPhotoVaultService } from './web-photo-vault';

export interface NativeLiveBarcodeResult {
  cancelled: boolean;
  rawValue?: string;
  format?: SupportedBarcodeFormat;
  unsupportedInWeb?: boolean;
}

export interface DetectedImageBarcode {
  rawValue: string;
  format: SupportedBarcodeFormat;
}

export interface ImageTextRecognitionResult {
  text: string;
  lines: string[];
  blocks: Array<{ text: string; lines: string[] }>;
  unsupportedInWeb?: boolean;
}

export interface ProductScannerNativePlugin {
  scanLiveBarcode(): Promise<{
    cancelled: boolean;
    rawValue?: string;
    format?: SupportedBarcodeFormat;
  }>;
  scanBarcodeFromImage(options: { sourceUri: string }): Promise<{
    barcodes: DetectedImageBarcode[];
  }>;
  recognizeTextFromImage(options: { sourceUri: string }): Promise<{
    text: string;
    lines: string[];
    blocks: Array<{ text: string; lines: string[] }>;
  }>;
  fetchOpenFoodFactsProduct(options: { barcode: string }): Promise<{
    ok: boolean;
    httpStatus: number;
    bodyJson: string;
  }>;
  downloadOpenFoodFactsImageToCache(options: { imageUrl: string }): Promise<{
    fileUri: string;
    mimeType: string;
  }>;
  deleteTempCacheFile(options: { fileUri: string }): Promise<void>;
}

export const ProductScannerNative =
  registerPlugin<ProductScannerNativePlugin>('ProductScanner');

function hasNativeProductScanner(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ProductScanner');
}

function mapBrowserBarcodeFormat(rawFormat: string | undefined): SupportedBarcodeFormat {
  const lower = String(rawFormat ?? '').toLowerCase();
  if (lower === 'ean_13') return 'EAN_13';
  if (lower === 'ean_8') return 'EAN_8';
  if (lower === 'upc_a') return 'UPC_A';
  if (lower === 'upc_e') return 'UPC_E';
  if (lower === 'qr_code') return 'QR_CODE';
  return 'UNKNOWN';
}

interface BrowserBarcodeDetectorInstance {
  detect(source: CanvasImageSource | ImageBitmapSource): Promise<
    Array<{ rawValue?: string; format?: string }>
  >;
}

interface BrowserBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BrowserBarcodeDetectorInstance;
}

export function getBrowserBarcodeDetector(): BrowserBarcodeDetectorInstance | null {
  if (typeof globalThis === 'undefined') return null;
  const ctor = (
    globalThis as unknown as {
      BarcodeDetector?: BrowserBarcodeDetectorConstructor;
    }
  ).BarcodeDetector;
  if (typeof ctor !== 'function') return null;
  try {
    return new ctor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code'],
    });
  } catch {
    try {
      return new ctor();
    } catch {
      return null;
    }
  }
}

export async function detectBarcodeFromImageData(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): Promise<DetectedImageBarcode[]> {
  const found: DetectedImageBarcode[] = [];
  const seen = new Set<string>();
  const pushUnique = (rawValue: string, format: SupportedBarcodeFormat) => {
    const clean = rawValue.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    found.push({ rawValue: clean, format });
  };

  const detector = getBrowserBarcodeDetector();
  if (detector) {
    try {
      const detected = await detector.detect(canvas);
      for (const item of detected) {
        if (item.rawValue) {
          pushUnique(item.rawValue, mapBrowserBarcodeFormat(item.format));
        }
      }
    } catch {
      // Fallback auf jsQR unten
    }
  }

  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(imgData.data, imgData.width, imgData.height);
    if (qr?.data) {
      pushUnique(qr.data, 'QR_CODE');
    }
  } catch {
    // Canvas evtl. leer
  }

  return found;
}

async function scanBarcodeFromImageInBrowser(
  sourceUri: string,
): Promise<DetectedImageBarcode[]> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return [];
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Bild konnte im Browser nicht geladen werden.'));
    el.src = sourceUri;
  });

  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || 480) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, width, height);

  return detectBarcodeFromImageData(canvas, ctx);
}

export async function scanLiveBarcode(): Promise<NativeLiveBarcodeResult> {
  if (hasNativeProductScanner()) {
    const res = await ProductScannerNative.scanLiveBarcode();
    return {
      cancelled: Boolean(res.cancelled),
      rawValue: res.rawValue,
      format: res.format ?? 'UNKNOWN',
    };
  }
  return {
    cancelled: false,
    unsupportedInWeb: true,
  };
}

export async function scanBarcodeFromImage(
  sourceUri: string,
): Promise<DetectedImageBarcode[]> {
  const clean = sourceUri.trim();
  if (!clean) return [];
  if (hasNativeProductScanner()) {
    const res = await ProductScannerNative.scanBarcodeFromImage({ sourceUri: clean });
    return Array.isArray(res.barcodes) ? res.barcodes : [];
  }
  return scanBarcodeFromImageInBrowser(clean);
}

export async function recognizeTextFromImage(
  sourceUri: string,
): Promise<ImageTextRecognitionResult> {
  const clean = sourceUri.trim();
  if (!clean) {
    return { text: '', lines: [], blocks: [] };
  }
  if (hasNativeProductScanner()) {
    const res = await ProductScannerNative.recognizeTextFromImage({ sourceUri: clean });
    return {
      text: res.text ?? '',
      lines: Array.isArray(res.lines) ? res.lines : [],
      blocks: Array.isArray(res.blocks) ? res.blocks : [],
    };
  }
  return {
    text: '',
    lines: [],
    blocks: [],
    unsupportedInWeb: true,
  };
}

/**
 * Führt ausschließlich auf ausdrückliche Benutzeraktion einen Produktabruf
 * gegen Open Food Facts API v3 aus. Keine automatischen Aufrufe beim App-Start.
 */
export async function fetchOpenFoodFactsProductOnline(
  barcode: string,
): Promise<OpenFoodFactsProductResult> {
  const cleanBarcode = normalizeBarcodeDigits(barcode);
  if (!/^\d{8,14}$/.test(cleanBarcode)) {
    throw new Error('Für den Online-Abruf wird eine 8- bis 14-stellige Produktnummer benötigt.');
  }

  if (hasNativeProductScanner()) {
    const res = await ProductScannerNative.fetchOpenFoodFactsProduct({
      barcode: cleanBarcode,
    });
    if (!res.ok && res.httpStatus !== 404) {
      throw new Error(`Open Food Facts antwortete mit Status ${res.httpStatus}.`);
    }
    return mapOpenFoodFactsV3Response(res.bodyJson || '{}', cleanBarcode);
  }

  const fields = [
    'code',
    'product_name',
    'product_name_de',
    'generic_name',
    'generic_name_de',
    'brands',
    'quantity',
    'categories',
    'categories_tags',
    'ingredients_text',
    'ingredients_text_de',
    'allergens',
    'allergens_tags',
    'nutriments',
    'nutrition_grades',
    'image_front_url',
    'image_front_small_url',
  ].join(',');

  const response = await fetch(
    `https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(cleanBarcode)}?fields=${fields}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    },
  );

  if (!response.ok && response.status !== 404) {
    throw new Error(`Open Food Facts antwortete mit Status ${response.status}.`);
  }

  const text = await response.text();
  return mapOpenFoodFactsV3Response(text || '{}', cleanBarcode);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function isAllowedOpenFoodFactsImageUrl(imageUrl: string): boolean {
  try {
    const parsed = new URL(imageUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'images.openfoodfacts.org' ||
        parsed.hostname === 'world.openfoodfacts.org')
    );
  } catch {
    return false;
  }
}

/**
 * Lädt ein ausgewähltes Produktfoto von Open Food Facts einmalig herunter
 * und speichert es verschlüsselt im lokalen MediaVault.
 */
export async function downloadAndEncryptOpenFoodFactsPhoto(
  imageUrl: string,
): Promise<StoredMediaAsset | null> {
  const cleanUrl = imageUrl.trim();
  if (!cleanUrl || !isAllowedOpenFoodFactsImageUrl(cleanUrl)) {
    return null;
  }

  if (hasNativeProductScanner()) {
    const downloaded = await ProductScannerNative.downloadOpenFoodFactsImageToCache({
      imageUrl: cleanUrl,
    });
    try {
      const asset = await MediaVault.storeEncryptedPhoto({
        sourceUri: downloaded.fileUri,
        mediaId: makeUuid(),
      });
      return asset;
    } finally {
      await ProductScannerNative.deleteTempCacheFile({
        fileUri: downloaded.fileUri,
      }).catch(() => {});
    }
  }

  if (Capacitor.getPlatform() === 'web' && typeof fetch === 'function') {
    const resp = await fetch(cleanUrl);
    if (!resp.ok) return null;
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    const mimeType =
      contentType.includes('png')
        ? 'image/png'
        : contentType.includes('webp')
          ? 'image/webp'
          : 'image/jpeg';
    const buf = await resp.arrayBuffer();
    if (buf.byteLength < 12) return null;
    const base64 = arrayBufferToBase64(buf);
    const webVault = new WebPhotoVaultService();
    return webVault.storeRawPhoto(mimeType, base64);
  }

  return null;
}
