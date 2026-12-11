import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { LanSync } from './lan-sync-plugin';
import { SyncDeviceService } from './sync-device-service';
import type { QrPairingPayload } from './sync-types';
import { isUuid, makeUuid } from './uuid';

export const QR_PAIRING_TTL_MS = 120_000;
const QR_URI_PREFIX = 'fkpair://v1/';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export interface ActivePairingSession {
  sessionId: string;
  mode: 'invite' | 'join';
  groupId: string | null;
  groupName?: string;
  pairingSecretB64: string;
  ephKeyPair: CryptoKeyPair;
  ephPubKeyB64: string;
  qrPayload: QrPairingPayload;
  qrUri: string;
  qrSvg: string;
  qrDataUrl: string;
  expiresAtMs: number;
  consumed: boolean;
}

export interface PairingSasPreview {
  sessionId: string;
  mode: 'invite' | 'join';
  sasCode: string;
  peerDeviceId: string;
  peerDeviceName: string;
  peerSpkiSha256: string;
  peerPublicKeyB64: string;
  peerEphPubKeyB64: string;
  hostHint: string | null;
  port: number;
  groupId: string | null;
  groupName?: string;
  expiresAtMs: number;
  sessionAesKey: CryptoKey;
}

export interface PairingExchangeEncryptedBundle {
  sessionId: string;
  responderDeviceId: string;
  responderName: string;
  responderSpkiSha256: string;
  responderPublicKeyB64: string;
  responderEphPubKeyB64: string;
  ivB64: string;
  cipherB64: string;
}

export interface PairingConfirmRequest {
  type: 'pair_confirm_v1';
  sessionId: string;
  initiatorDeviceId: string;
  initiatorName: string;
  initiatorSpkiSha256: string;
  initiatorPublicKeyB64: string;
  initiatorEphPubKeyB64: string;
}

export class PairingService {
  private static instance: PairingService;
  private readonly deviceService = SyncDeviceService.getInstance();
  private readonly activeSessions = new Map<string, ActivePairingSession>();
  private readonly consumedSessions = new Set<string>();

  private constructor() {}

  public static getInstance(): PairingService {
    if (!PairingService.instance) {
      PairingService.instance = new PairingService();
    }
    return PairingService.instance;
  }

  public purgeExpiredSessions(nowMs = Date.now()): void {
    for (const [id, session] of this.activeSessions.entries()) {
      if (nowMs > session.expiresAtMs || session.consumed) {
        this.activeSessions.delete(id);
      }
    }
  }

  public getActiveSession(sessionId: string, nowMs = Date.now()): ActivePairingSession | null {
    this.purgeExpiredSessions(nowMs);
    const found = this.activeSessions.get(sessionId);
    if (!found || found.consumed || nowMs > found.expiresAtMs) {
      return null;
    }
    return found;
  }

  public markSessionConsumed(sessionId: string): void {
    this.consumedSessions.add(sessionId);
    const active = this.activeSessions.get(sessionId);
    if (active) {
      active.consumed = true;
      this.activeSessions.delete(sessionId);
    }
    void LanSync.clearPairingSession(sessionId);
  }

  public async cancelSession(sessionId?: string): Promise<void> {
    if (sessionId) {
      this.activeSessions.delete(sessionId);
      await LanSync.clearPairingSession(sessionId);
    } else {
      this.activeSessions.clear();
      await LanSync.clearPairingSession();
    }
  }

  public isSessionConsumed(sessionId: string): boolean {
    return this.consumedSessions.has(sessionId);
  }

  /**
   * Erstellt einen zeitlich begrenzten (120s), einmaligen QR-Code ohne Langzeitschlüssel.
   * mode = 'invite': Bestehendes Mitglied lädt neues Gerät ein (Verfahren A).
   * mode = 'join': Neues Gerät zeigt Beitrittswunsch-QR (Verfahren B).
   */
  public async createPairingSession(options: {
    mode: 'invite' | 'join';
    port?: number;
    hostHint?: string | null;
    ttlMs?: number;
  }): Promise<ActivePairingSession> {
    this.purgeExpiredSessions();

    const identity = await this.deviceService.getLocalIdentity();
    const group = await this.deviceService.getCurrentGroup();

    if (options.mode === 'invite' && !group) {
      throw new Error(
        'Für Einladungen per QR-Code muss zuerst eine Familiengruppe erstellt werden.',
      );
    }

    const ephKeyPair = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
    const ephRaw = new Uint8Array(
      await globalThis.crypto.subtle.exportKey('raw', ephKeyPair.publicKey),
    );
    const ephPubKeyB64 = toBase64(ephRaw);

    const pairingSecret = new Uint8Array(new ArrayBuffer(32));
    globalThis.crypto.getRandomValues(pairingSecret);
    const pairingSecretB64 = toBase64(pairingSecret);

    const sessionId = makeUuid();
    const ttlMs = Math.min(QR_PAIRING_TTL_MS, Math.max(5_000, options.ttlMs ?? QR_PAIRING_TTL_MS));
    const expiresAtMs = Date.now() + ttlMs;
    const wifi = await LanSync.getWifiStatus();

    const qrPayload: QrPairingPayload = {
      v: 1,
      mode: options.mode,
      sessionId,
      groupId: options.mode === 'invite' ? (group?.id ?? null) : null,
      groupName: options.mode === 'invite' ? group?.name : undefined,
      senderDeviceId: identity.device_id,
      senderName: identity.device_name,
      senderSpkiSha256: identity.spki_sha256,
      senderPublicKeyB64: identity.public_key_b64,
      ephPubKeyB64,
      pairingSecretB64,
      hostHint: options.hostHint ?? wifi.localIpv4 ?? null,
      port: options.port ?? 41891,
      expiresAtMs,
    };

    const jsonBytes = new TextEncoder().encode(JSON.stringify(qrPayload));
    const copy = new Uint8Array(new ArrayBuffer(jsonBytes.byteLength));
    copy.set(jsonBytes);
    const qrUri = `${QR_URI_PREFIX}${toBase64Url(copy)}`;

    const qrSvg = await QRCode.toString(qrUri, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
    });

    const qrDataUrl = await QRCode.toDataURL(qrUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
    });

    const session: ActivePairingSession = {
      sessionId,
      mode: options.mode,
      groupId: qrPayload.groupId,
      groupName: qrPayload.groupName,
      pairingSecretB64,
      ephKeyPair,
      ephPubKeyB64,
      qrPayload,
      qrUri,
      qrSvg,
      qrDataUrl,
      expiresAtMs,
      consumed: false,
    };

    this.activeSessions.set(sessionId, session);
    await LanSync.setPairingSession({
      sessionId,
      mode: options.mode,
      pairingSecretB64,
      expiresAtMs,
    });

    return session;
  }

  private static isValidSha256Hex(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value.trim());
  }

  private static isValidBase64Bytes(value: unknown, minBytes = 1): value is string {
    if (typeof value !== 'string' || value.trim().length === 0) return false;
    try {
      const decoded = fromBase64(value.trim());
      return decoded.byteLength >= minBytes;
    } catch {
      return false;
    }
  }

  private static isPrivateLocalHostHint(host: string): boolean {
    const clean = host.trim();
    if (!clean) return false;
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
    if (ipv4Match) {
      const octets = ipv4Match.slice(1).map(Number);
      if (octets.some(o => Number.isNaN(o) || o < 0 || o > 255)) return false;
      const [b0, b1] = octets;
      if (b0 === 10) return true;
      if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;
      if (b0 === 192 && b1 === 168) return true;
      if (b0 === 169 && b1 === 254) return true;
      return false;
    }

    // IPv6 Link-Local (fe80::/10) oder Unique Local Address (fc00::/7)
    const stripped = clean.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
    if (stripped.includes(':')) {
      if (stripped === '::1' || stripped === '::') return false;
      if (/^fe[89ab][0-9a-f]:/i.test(stripped)) return true;
      if (/^f[cd][0-9a-f]{2}:/i.test(stripped)) return true;
    }
    return false;
  }

  public parseAndValidateQrUri(uri: string, nowMs = Date.now()): QrPairingPayload {
    const trimmed = uri.trim();
    if (!trimmed.startsWith(QR_URI_PREFIX)) {
      throw new Error('Ungültiger QR-Code: Kein Familienkochbuch-Kopplungscode.');
    }

    const encoded = trimmed.slice(QR_URI_PREFIX.length);
    if (!encoded) {
      throw new Error('Ungültiger QR-Code: Nutzdaten fehlen.');
    }

    let parsed: unknown;
    try {
      const rawBytes = fromBase64Url(encoded);
      parsed = JSON.parse(new TextDecoder().decode(rawBytes));
    } catch {
      throw new Error('Der QR-Code konnte nicht gelesen werden.');
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Ungültiges QR-Code-Format.');
    }

    const p = parsed as Record<string, unknown>;
    if (p.v !== 1) {
      throw new Error('Die QR-Code-Version wird nicht unterstützt.');
    }
    if (p.mode !== 'invite' && p.mode !== 'join') {
      throw new Error('Unbekannter Kopplungsmodus im QR-Code.');
    }
    if (typeof p.sessionId !== 'string' || !isUuid(p.sessionId)) {
      throw new Error('Ungültige Sitzungs-ID im QR-Code.');
    }
    if (this.consumedSessions.has(p.sessionId)) {
      throw new Error('Dieser QR-Code wurde bereits verwendet und ist nicht mehr gültig.');
    }
    if (typeof p.expiresAtMs !== 'number' || !Number.isFinite(p.expiresAtMs) || nowMs > p.expiresAtMs) {
      throw new Error('Der QR-Code ist abgelaufen (maximal 120 Sekunden gültig).');
    }
    if (p.expiresAtMs - nowMs > QR_PAIRING_TTL_MS + 10_000) {
      throw new Error('Die Gültigkeitsdauer des QR-Codes ist unplausibel.');
    }
    if (typeof p.senderDeviceId !== 'string' || !isUuid(p.senderDeviceId)) {
      throw new Error('Ungültige Geräte-ID im QR-Code.');
    }
    if (typeof p.senderName !== 'string' || p.senderName.trim().length === 0) {
      throw new Error('Gerätename fehlt im QR-Code.');
    }
    if (!PairingService.isValidSha256Hex(p.senderSpkiSha256)) {
      throw new Error('Ungültiger Geräte-Fingerabdruck im QR-Code.');
    }
    if (!PairingService.isValidBase64Bytes(p.senderPublicKeyB64, 32)) {
      throw new Error('Ungültiger öffentlicher Geräteschlüssel im QR-Code.');
    }
    if (
      !PairingService.isValidBase64Bytes(p.ephPubKeyB64, 32) ||
      !PairingService.isValidBase64Bytes(p.pairingSecretB64, 16)
    ) {
      throw new Error('Sitzungsschlüssel fehlt oder ist ungültig im QR-Code.');
    }
    if (
      p.hostHint !== null &&
      p.hostHint !== undefined &&
      (typeof p.hostHint !== 'string' || !PairingService.isPrivateLocalHostHint(p.hostHint))
    ) {
      throw new Error('Ungültige oder nicht-lokale Zieladresse im QR-Code abgelehnt.');
    }
    if (
      typeof p.port !== 'number' ||
      !Number.isInteger(p.port) ||
      p.port < 1024 ||
      p.port > 65535
    ) {
      throw new Error('Ungültiger lokaler Port im QR-Code.');
    }
    if (p.mode === 'invite' && (typeof p.groupId !== 'string' || !isUuid(p.groupId))) {
      throw new Error('Familiengruppen-ID fehlt im Einladungs-QR-Code.');
    }

    return parsed as QrPairingPayload;
  }

  public decodeQrFromImageData(imageData: ImageData): string | null {
    const code = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'dontInvert',
    });
    return code?.data ?? null;
  }

  public async computeSessionKeysAndSas(params: {
    localEphPrivateKey: CryptoKey;
    localEphPubKeyB64: string;
    remoteEphPubKeyB64: string;
    pairingSecretB64: string;
    sessionId: string;
  }): Promise<{ sasCode: string; sessionAesKey: CryptoKey }> {
    const remoteEphRaw = fromBase64(params.remoteEphPubKeyB64);
    const remotePubKey = await globalThis.crypto.subtle.importKey(
      'raw',
      remoteEphRaw,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );

    const sharedBits = new Uint8Array(
      await globalThis.crypto.subtle.deriveBits(
        { name: 'ECDH', public: remotePubKey },
        params.localEphPrivateKey,
        256,
      ),
    );

    const pairingSecret = fromBase64(params.pairingSecretB64);
    const combinedInput = new Uint8Array(
      new ArrayBuffer(sharedBits.length + pairingSecret.length),
    );
    combinedInput.set(sharedBits, 0);
    combinedInput.set(pairingSecret, sharedBits.length);

    const ikmKey = await globalThis.crypto.subtle.importKey(
      'raw',
      combinedInput,
      'HKDF',
      false,
      ['deriveBits', 'deriveKey'],
    );

    const sortedPubs = [params.localEphPubKeyB64, params.remoteEphPubKeyB64].sort().join('|');
    const saltRaw = new TextEncoder().encode(`fkpair-v1:${params.sessionId}`);
    const salt = new Uint8Array(new ArrayBuffer(saltRaw.byteLength));
    salt.set(saltRaw);

    const infoEncRaw = new TextEncoder().encode(`aes-key:${sortedPubs}`);
    const infoEnc = new Uint8Array(new ArrayBuffer(infoEncRaw.byteLength));
    infoEnc.set(infoEncRaw);

    const sessionAesKey = await globalThis.crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: infoEnc },
      ikmKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );

    const infoSasRaw = new TextEncoder().encode(`sas-code:${sortedPubs}`);
    const infoSas = new Uint8Array(new ArrayBuffer(infoSasRaw.byteLength));
    infoSas.set(infoSasRaw);

    const sasBits = new Uint8Array(
      await globalThis.crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: infoSas },
        ikmKey,
        32,
      ),
    );

    const num =
      (((sasBits[0] << 24) | (sasBits[1] << 16) | (sasBits[2] << 8) | sasBits[3]) >>> 0) %
      1_000_000;
    const digits = String(num).padStart(6, '0');
    const sasCode = `${digits.slice(0, 3)}-${digits.slice(3)}`;

    return { sasCode, sessionAesKey };
  }

  public async prepareScannedPairingPreview(
    qrUri: string,
    nowMs = Date.now(),
  ): Promise<{ preview: PairingSasPreview; localEphKeyPair: CryptoKeyPair; localEphPubKeyB64: string; payload: QrPairingPayload }> {
    const payload = this.parseAndValidateQrUri(qrUri, nowMs);
    const localIdentity = await this.deviceService.getLocalIdentity();

    if (payload.senderDeviceId === localIdentity.device_id) {
      throw new Error('Ein Gerät kann sich nicht selbst über einen QR-Code koppeln.');
    }

    const currentGroup = await this.deviceService.getCurrentGroup();
    if (payload.mode === 'invite' && currentGroup) {
      throw new Error(
        'Dieses Gerät gehört bereits zu einer Familiengruppe. Einladungs-QR können nur von ungebundenen Geräten gescannt werden.',
      );
    }
    if (payload.mode === 'join' && !currentGroup) {
      throw new Error(
        'Um einen Beitritts-QR anzunehmen, muss dieses Gerät bereits einer Familiengruppe angehören.',
      );
    }

    const localEphKeyPair = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
    const localEphRaw = new Uint8Array(
      await globalThis.crypto.subtle.exportKey('raw', localEphKeyPair.publicKey),
    );
    const localEphPubKeyB64 = toBase64(localEphRaw);

    const { sasCode, sessionAesKey } = await this.computeSessionKeysAndSas({
      localEphPrivateKey: localEphKeyPair.privateKey,
      localEphPubKeyB64,
      remoteEphPubKeyB64: payload.ephPubKeyB64,
      pairingSecretB64: payload.pairingSecretB64,
      sessionId: payload.sessionId,
    });

    return {
      preview: {
        sessionId: payload.sessionId,
        mode: payload.mode,
        sasCode,
        peerDeviceId: payload.senderDeviceId,
        peerDeviceName: payload.senderName,
        peerSpkiSha256: payload.senderSpkiSha256,
        peerPublicKeyB64: payload.senderPublicKeyB64,
        peerEphPubKeyB64: payload.ephPubKeyB64,
        hostHint: payload.hostHint,
        port: payload.port,
        groupId: payload.groupId ?? currentGroup?.id ?? null,
        groupName: payload.groupName ?? currentGroup?.name,
        expiresAtMs: payload.expiresAtMs,
        sessionAesKey,
      },
      localEphKeyPair,
      localEphPubKeyB64,
      payload,
    };
  }

  public async encryptPairingPayload(
    sessionAesKey: CryptoKey,
    sessionId: string,
    secretPayload: Record<string, unknown>,
  ): Promise<{ ivB64: string; cipherB64: string }> {
    const iv = new Uint8Array(new ArrayBuffer(12));
    globalThis.crypto.getRandomValues(iv);
    const ptRaw = new TextEncoder().encode(JSON.stringify(secretPayload));
    const pt = new Uint8Array(new ArrayBuffer(ptRaw.byteLength));
    pt.set(ptRaw);
    const aadRaw = new TextEncoder().encode(`fkpair-msg:${sessionId}`);
    const aad = new Uint8Array(new ArrayBuffer(aadRaw.byteLength));
    aad.set(aadRaw);

    const encrypted = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        sessionAesKey,
        pt,
      ),
    );
    return { ivB64: toBase64(iv), cipherB64: toBase64(encrypted) };
  }

  public async decryptPairingPayload<T = Record<string, unknown>>(
    sessionAesKey: CryptoKey,
    sessionId: string,
    ivB64: string,
    cipherB64: string,
  ): Promise<T> {
    const iv = fromBase64(ivB64);
    const cipher = fromBase64(cipherB64);
    const aadRaw = new TextEncoder().encode(`fkpair-msg:${sessionId}`);
    const aad = new Uint8Array(new ArrayBuffer(aadRaw.byteLength));
    aad.set(aadRaw);

    const plain = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        sessionAesKey,
        cipher,
      ),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  }
}
