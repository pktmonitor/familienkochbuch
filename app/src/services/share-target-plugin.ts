import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { MediaVault, type StoredMediaAsset } from './media-vault';
import { makeUuid } from './uuid';
import { WebPhotoVaultService } from './web-photo-vault';

export interface IncomingSharePayload {
  id: string;
  text: string;
  url: string;
  source: 'action_send' | 'action_view' | string;
  receivedAt: number;
}

export interface NativeFetchRecipeUrlResult {
  ok: boolean;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  body: string;
}

export interface ShareTargetNativePlugin {
  getPendingShare(): Promise<{ share: IncomingSharePayload | null }>;
  consumePendingShare(): Promise<{ share: IncomingSharePayload | null }>;
  clearPendingShare(): Promise<void>;
  cancelFetch(options: { requestId: string }): Promise<void>;
  fetchRecipeUrl(options: {
    url: string;
    requestId: string;
  }): Promise<NativeFetchRecipeUrlResult>;
  fetchRecipeImageToCache(options: {
    imageUrl: string;
    requestId: string;
  }): Promise<{ fileUri: string; mimeType: string; finalUrl: string }>;
  deleteTempCacheFile(options: { fileUri: string }): Promise<void>;
  shareText(options: { title: string; text: string }): Promise<void>;
  shareFile(options: {
    title: string;
    text?: string;
    filename: string;
    mimeType: string;
    base64Data: string;
  }): Promise<void>;
  addListener(
    eventName: 'sharedIntentReceived',
    listenerFunc: (payload: IncomingSharePayload) => void,
  ): Promise<PluginListenerHandle>;
}

export const ShareTargetNative = registerPlugin<ShareTargetNativePlugin>('ShareTarget');

export const MAX_RECIPE_HTML_BYTES = 2 * 1024 * 1024;
export const MAX_RECIPE_IMAGE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
export const MAX_FETCH_REDIRECTS = 5;

export function hasNativeShareTarget(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ShareTarget');
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
}

function parseSingleIpv4Octet(part: string): number | null {
  if (!part) return null;
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const val = parseInt(part, 16);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (/^0[0-7]+$/.test(part) && part.length > 1) {
    const val = parseInt(part, 8);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (/^\d+$/.test(part)) {
    const val = parseInt(part, 10);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  return null;
}

/**
 * Erkennt IPv4-Literale inklusive dezimaler/oktaler/hexadezimaler Kurzschreibweisen.
 */
function parseIpv4Literal(hostname: string): [number, number, number, number] | null {
  const parts = hostname.split('.');
  if (parts.length === 1) {
    const single = parseSingleIpv4Octet(parts[0]);
    if (single === null || single > 0xffffffff) return null;
    return [
      (single >>> 24) & 0xff,
      (single >>> 16) & 0xff,
      (single >>> 8) & 0xff,
      single & 0xff,
    ];
  }
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    const val = parseSingleIpv4Octet(part);
    if (val === null || val > 255) return null;
    octets.push(val);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isBlockedIpv4Octets(octets: [number, number, number, number]): boolean {
  const [b0, b1] = octets;
  if (b0 === 0 || b0 === 10 || b0 === 127) return true;
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true; // CGNAT
  if (b0 === 169 && b1 === 254) return true; // Link-local / Metadata
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // Private
  if (b0 === 192 && b1 === 168) return true; // Private
  if (b0 >= 224) return true; // Multicast & Reserved
  return false;
}

function isBlockedIpv6Literal(host: string): boolean {
  const lower = host.toLowerCase();
  const clean = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  if (!clean.includes(':')) return false;

  if (clean === '::' || clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '0:0:0:0:0:0:0:0') {
    return true;
  }

  // IPv4-mapped IPv6 (z. B. ::ffff:127.0.0.1 oder ::ffff:7f00:1)
  const v4MappedDotted = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4MappedDotted) {
    const octets = parseIpv4Literal(v4MappedDotted[1]);
    return octets ? isBlockedIpv4Octets(octets) : true;
  }
  const v4MappedHex = clean.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (v4MappedHex) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    return isBlockedIpv4Octets([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
  }

  // Unique Local fc00::/7, Link-local fe80::/10, Multicast ff00::/8
  const firstGroup = clean.split(':')[0];
  if (firstGroup) {
    const val = parseInt(firstGroup, 16);
    if (Number.isFinite(val)) {
      if ((val & 0xfe00) === 0xfc00) return true;
      if ((val & 0xffc0) === 0xfe80) return true;
      if ((val & 0xff00) === 0xff00) return true;
    }
  }
  return false;
}

/**
 * Validiert benutzergelieferte Rezept-URLs vor jedem Netzwerkabruf.
 * Erlaubt ausschließlich öffentliche HTTP-/HTTPS-Ziele ohne Zugangsdaten.
 */
export function validateExternalRecipeUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Bitte gib eine Rezept-URL ein.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Die eingegebene URL ist ungültig.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Nur HTTP- und HTTPS-Rezept-URLs sind erlaubt.' };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: 'URLs mit eingebetteten Zugangsdaten werden aus Sicherheitsgründen blockiert.',
    };
  }

  const rawHost = parsed.hostname.toLowerCase();
  const bareHost = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  if (!bareHost) {
    return { valid: false, reason: 'Die URL enthält keinen gültigen Hostnamen.' };
  }

  if (
    bareHost === 'localhost' ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal')
  ) {
    return {
      valid: false,
      reason: 'Lokale und interne Adressen werden aus Sicherheitsgründen blockiert.',
    };
  }

  const ipv4 = parseIpv4Literal(bareHost);
  if (ipv4 && isBlockedIpv4Octets(ipv4)) {
    return {
      valid: false,
      reason: 'Lokale oder private IP-Adressen werden aus Sicherheitsgründen blockiert.',
    };
  }

  if (isBlockedIpv6Literal(bareHost)) {
    return {
      valid: false,
      reason: 'Lokale oder private IPv6-Adressen werden aus Sicherheitsgründen blockiert.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    hostname: bareHost,
  };
}

/**
 * Extrahiert die erste gültige HTTP-/HTTPS-URL aus geteiltem Browser-Text (ACTION_SEND EXTRA_TEXT).
 */
export function extractFirstHttpUrl(rawText: string): string | null {
  const text = rawText.trim();
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"'\])]+/i);
  if (!match) return null;
  let candidate = match[0];
  while (/[.,;:)\]]$/.test(candidate)) {
    candidate = candidate.slice(0, -1);
  }
  const checked = validateExternalRecipeUrl(candidate);
  if (checked.valid && checked.normalizedUrl) {
    return checked.normalizedUrl;
  }
  // Blockierte http/https-URLs (z. B. localhost) werden zur Anzeige und klaren Fehlermeldung
  // im Importdialog zurückgegeben; der Abruf selbst prüft erneut strikt mit validateExternalRecipeUrl.
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function consumePendingShare(): Promise<IncomingSharePayload | null> {
  if (!hasNativeShareTarget()) return null;
  try {
    const res = await ShareTargetNative.consumePendingShare();
    return res.share ?? null;
  } catch {
    return null;
  }
}

export async function clearPendingShare(): Promise<void> {
  if (!hasNativeShareTarget()) return;
  await ShareTargetNative.clearPendingShare().catch(() => {});
}

export async function addSharedIntentListener(
  callback: (payload: IncomingSharePayload) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeShareTarget()) return null;
  try {
    return await ShareTargetNative.addListener('sharedIntentReceived', callback);
  } catch {
    return null;
  }
}

export async function cancelRecipeFetch(requestId: string): Promise<void> {
  if (!requestId) return;
  if (hasNativeShareTarget()) {
    await ShareTargetNative.cancelFetch({ requestId }).catch(() => {});
  }
}

export async function nativeShareText(title: string, text: string): Promise<boolean> {
  if (!hasNativeShareTarget()) return false;
  await ShareTargetNative.shareText({ title, text });
  return true;
}

export async function nativeShareFile(options: {
  title: string;
  text?: string;
  filename: string;
  mimeType: string;
  base64Data: string;
}): Promise<boolean> {
  if (!hasNativeShareTarget()) return false;
  await ShareTargetNative.shareFile(options);
  return true;
}

export interface FetchRecipePageOptions {
  requestId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface FetchRecipePageResult {
  ok: boolean;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  body: string;
  redirected: boolean;
}

async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<string> {
  const declaredLen = response.headers.get('content-length');
  if (declaredLen) {
    const parsedLen = Number.parseInt(declaredLen, 10);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new Error('Die Antwort der Webseite überschreitet das Größenlimit (max. 2 MB).');
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength > maxBytes) {
      throw new Error('Die Antwort der Webseite überschreitet das Größenlimit (max. 2 MB).');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      if (signal.aborted) {
        await reader.cancel().catch(() => {});
        throw new Error('Der Download wurde abgebrochen.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Die Antwort der Webseite überschreitet das Größenlimit (max. 2 MB).');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Lädt eine einzelne, vom Benutzer bestätigte Rezeptseite direkt ohne Cookies oder Zugangsdaten.
 * Auf Android wird das native ShareTarget-Plugin mit DNS-/IP-Prüfung genutzt.
 */
export async function fetchRecipePageSafely(
  rawUrl: string,
  options: FetchRecipePageOptions = {},
): Promise<FetchRecipePageResult> {
  const initialCheck = validateExternalRecipeUrl(rawUrl);
  if (!initialCheck.valid || !initialCheck.normalizedUrl) {
    throw new Error(initialCheck.reason || 'Die URL ist ungültig.');
  }

  const requestId = options.requestId || makeUuid();
  if (hasNativeShareTarget()) {
    const res = await ShareTargetNative.fetchRecipeUrl({
      url: initialCheck.normalizedUrl,
      requestId,
    });
    return {
      ok: res.ok,
      finalUrl: res.finalUrl || initialCheck.normalizedUrl,
      httpStatus: res.httpStatus,
      contentType: res.contentType || '',
      body: res.body || '',
      redirected: Boolean(res.finalUrl && res.finalUrl !== initialCheck.normalizedUrl),
    };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_RECIPE_HTML_BYTES;
  const maxRedirects = options.maxRedirects ?? MAX_FETCH_REDIRECTS;

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new Error('Der Download wurde abgebrochen.');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let currentUrl = initialCheck.normalizedUrl;
    let redirected = false;

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const check = validateExternalRecipeUrl(currentUrl);
      if (!check.valid || !check.normalizedUrl) {
        throw new Error(check.reason || 'Weiterleitung auf unzulässige URL wurde blockiert.');
      }

      let response: Response;
      try {
        response = await fetch(check.normalizedUrl, {
          method: 'GET',
          credentials: 'omit',
          redirect: 'manual',
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/ld+json,application/json,text/plain;q=0.8',
          },
        });
      } catch (err) {
        if (timedOut) {
          throw new Error('Zeitüberschreitung beim Laden der Rezeptseite.');
        }
        if (options.signal?.aborted) {
          throw new Error('Der Download wurde abgebrochen.');
        }
        throw new Error(
          err instanceof Error && err.message
            ? `Die Rezeptseite konnte nicht direkt geladen werden (${err.message}). In der Web-Vorschau verhindern Browser-Sicherheitsregeln (CORS) oft den Direktabruf – du kannst die Seite auf Android teilen oder den Rezepttext manuell einfügen.`
            : 'Die Rezeptseite konnte nicht geladen werden.',
        );
      }

      if (response.type === 'opaqueredirect') {
        throw new Error(
          'Die Webseite hat eine Weiterleitung ausgelöst, die in der Web-Vorschau nicht sicher geprüft werden kann. Bitte teile die Ziel-URL direkt oder füge den Rezepttext ein.',
        );
      }

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (hop >= maxRedirects) {
          throw new Error(`Zu viele Weiterleitungen (max. ${maxRedirects}).`);
        }
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('Weiterleitung ohne gültige Ziel-URL wurde blockiert.');
        }
        currentUrl = new URL(location, check.normalizedUrl).toString();
        redirected = true;
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      const lowerType = contentType.toLowerCase();
      if (response.ok && lowerType) {
        const allowed =
          lowerType.includes('text/html') ||
          lowerType.includes('application/xhtml+xml') ||
          lowerType.includes('application/ld+json') ||
          lowerType.includes('application/json') ||
          lowerType.includes('text/plain');
        if (!allowed) {
          throw new Error(`Nicht unterstützter Inhaltstyp: ${contentType}`);
        }
      }

      const body = await readResponseTextBounded(response, maxBytes, controller.signal);
      return {
        ok: response.ok,
        finalUrl: check.normalizedUrl,
        httpStatus: response.status,
        contentType,
        body,
        redirected,
      };
    }

    throw new Error('Zu viele Weiterleitungen.');
  } catch (err) {
    if (timedOut) {
      throw new Error('Zeitüberschreitung beim Laden der Rezeptseite.');
    }
    if (options.signal?.aborted) {
      throw new Error('Der Download wurde abgebrochen.');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

/**
 * Lädt ein optionales Rezeptbild ausschließlich auf bewusste Benutzeraktion herunter
 * und speichert es verschlüsselt im lokalen MediaVault.
 */
export async function downloadAndEncryptRecipeImage(
  imageUrl: string,
  requestId?: string,
): Promise<StoredMediaAsset | null> {
  const checked = validateExternalRecipeUrl(imageUrl);
  if (!checked.valid || !checked.normalizedUrl) {
    throw new Error(checked.reason || 'Ungültige Bild-URL.');
  }

  const reqId = requestId || makeUuid();
  if (hasNativeShareTarget()) {
    const downloaded = await ShareTargetNative.fetchRecipeImageToCache({
      imageUrl: checked.normalizedUrl,
      requestId: reqId,
    });
    try {
      return await MediaVault.storeEncryptedPhoto({
        sourceUri: downloaded.fileUri,
        mediaId: makeUuid(),
      });
    } finally {
      await ShareTargetNative.deleteTempCacheFile({
        fileUri: downloaded.fileUri,
      }).catch(() => {});
    }
  }

  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), DEFAULT_FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(checked.normalizedUrl, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Rezeptbild konnte nicht geladen werden (HTTP ${resp.status}).`);
    }
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const mimeType = contentType.includes('png')
      ? 'image/png'
      : contentType.includes('webp')
        ? 'image/webp'
        : 'image/jpeg';
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength < 12 || buf.byteLength > MAX_RECIPE_IMAGE_BYTES) {
      throw new Error('Ungültige oder zu große Bilddatei.');
    }
    const webVault = new WebPhotoVaultService();
    return await webVault.storeRawPhoto(mimeType, arrayBufferToBase64(buf));
  } finally {
    globalThis.clearTimeout(timer);
  }
}
