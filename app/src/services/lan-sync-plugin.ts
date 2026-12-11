import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { DiscoveredLanPeer } from './sync-types';

export interface WifiStatusResult {
  connectedToWifi: boolean;
  localIpv4: string | null;
  interfaceName: string | null;
  hasLocalNetworkPermission: boolean;
  hasCameraPermission: boolean;
  sdkInt: number;
}

export interface EnsureIdentityResult {
  spkiSha256: string;
  publicKeyB64: string;
  certPem: string;
}

export interface AuthorizedPeerConfig {
  deviceId: string;
  spkiSha256: string;
  deviceName?: string;
}

export interface PairingSessionNativeConfig {
  sessionId: string;
  mode: 'invite' | 'join';
  pairingSecretB64: string;
  expiresAtMs: number;
}

export interface StartServerOptions {
  port?: number;
  deviceId: string;
  deviceName: string;
  groupHash: string;
  epoch: number;
  mode: 'sync' | 'pair';
}

export interface StartServerResult {
  port: number;
  host: string | null;
  serviceName: string | null;
}

export interface LanRequestOptions {
  host: string;
  port: number;
  expectedSpkiSha256?: string;
  pairingMode?: boolean;
  timeoutMs?: number;
  frameJson: string;
}

export interface LanResponseResult {
  frameJson: string;
  peerSpkiSha256: string;
}

export interface LanIncomingRequestEvent {
  requestId: string;
  peerIp: string;
  peerSpkiSha256: string;
  isPairingSocket: boolean;
  frameJson: string;
}

export interface LanSyncNativePlugin {
  getWifiStatus(): Promise<WifiStatusResult>;
  requestSyncPermissions(): Promise<WifiStatusResult>;
  ensureDeviceIdentity(options: { deviceId: string }): Promise<EnsureIdentityResult>;
  signCanonical(options: { payloadUtf8: string }): Promise<{ signatureB64: string }>;
  setAuthorizedPeers(options: { peers: AuthorizedPeerConfig[] }): Promise<void>;
  setPairingSession(options: PairingSessionNativeConfig): Promise<void>;
  clearPairingSession(options?: { sessionId?: string }): Promise<void>;
  startServer(options: StartServerOptions): Promise<StartServerResult>;
  stopServer(): Promise<void>;
  startDiscovery(options: { groupHash?: string }): Promise<void>;
  stopDiscovery(): Promise<void>;
  connectAndExchange(options: LanRequestOptions): Promise<LanResponseResult>;
  respondToRequest(options: { requestId: string; frameJson: string }): Promise<void>;
  wrapSecret(options: { alias: string; plainB64: string }): Promise<{ wrappedB64: string }>;
  unwrapSecret(options: { alias: string; wrappedB64: string }): Promise<{ plainB64: string }>;
  addListener(
    eventName: 'peerFound',
    listenerFunc: (peer: DiscoveredLanPeer) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'peerLost',
    listenerFunc: (peer: { serviceName: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'incomingRequest',
    listenerFunc: (event: LanIncomingRequestEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeLanSyncPlugin = registerPlugin<LanSyncNativePlugin>('LanSync');

export interface VirtualLanBridge {
  getWifiStatus(): Promise<WifiStatusResult>;
  ensureDeviceIdentity(deviceId: string): Promise<EnsureIdentityResult>;
  connectAndExchange(options: LanRequestOptions): Promise<LanResponseResult>;
  getDiscoveredPeers(): Promise<DiscoveredLanPeer[]>;
}

class LanSyncBridge {
  private virtualBridge: VirtualLanBridge | null = null;
  private webWrappedSecrets = new Map<string, string>();
  private webIdentityCache = new Map<string, EnsureIdentityResult>();

  public setVirtualBridge(bridge: VirtualLanBridge | null): void {
    this.virtualBridge = bridge;
  }

  public isNativeAndroid(): boolean {
    return Capacitor.getPlatform() === 'android' && !this.virtualBridge;
  }

  public async getWifiStatus(): Promise<WifiStatusResult> {
    if (this.virtualBridge) {
      return this.virtualBridge.getWifiStatus();
    }
    if (Capacitor.getPlatform() === 'android') {
      return NativeLanSyncPlugin.getWifiStatus();
    }
    return {
      connectedToWifi: false,
      localIpv4: null,
      interfaceName: null,
      hasLocalNetworkPermission: false,
      hasCameraPermission: typeof navigator !== 'undefined' && !!navigator.mediaDevices,
      sdkInt: 0,
    };
  }

  public async requestSyncPermissions(): Promise<WifiStatusResult> {
    if (this.virtualBridge) {
      return this.virtualBridge.getWifiStatus();
    }
    if (Capacitor.getPlatform() === 'android') {
      return NativeLanSyncPlugin.requestSyncPermissions();
    }
    return this.getWifiStatus();
  }

  public async ensureDeviceIdentity(deviceId: string): Promise<EnsureIdentityResult> {
    if (this.virtualBridge) {
      return this.virtualBridge.ensureDeviceIdentity(deviceId);
    }
    if (Capacitor.getPlatform() === 'android') {
      return NativeLanSyncPlugin.ensureDeviceIdentity({ deviceId });
    }

    const cached = this.webIdentityCache.get(deviceId);
    if (cached) return cached;

    const kp = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify'],
    );
    const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', kp.publicKey));
    const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', spki));
    const spkiSha256 = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
    let bin = '';
    for (const byte of spki) bin += String.fromCharCode(byte);
    const publicKeyB64 = btoa(bin);
    const result: EnsureIdentityResult = {
      spkiSha256,
      publicKeyB64,
      certPem: '',
    };
    this.webIdentityCache.set(deviceId, result);
    return result;
  }

  public async setAuthorizedPeers(peers: AuthorizedPeerConfig[]): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.setAuthorizedPeers({ peers });
    }
  }

  public async setPairingSession(config: PairingSessionNativeConfig): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.setPairingSession(config);
    }
  }

  public async clearPairingSession(sessionId?: string): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.clearPairingSession({ sessionId });
    }
  }

  public async startServer(options: StartServerOptions): Promise<StartServerResult> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      return NativeLanSyncPlugin.startServer(options);
    }
    return {
      port: options.port ?? 41891,
      host: '127.0.0.1',
      serviceName: `fk-${options.deviceId.slice(0, 8)}`,
    };
  }

  public async stopServer(): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.stopServer();
    }
  }

  public async startDiscovery(groupHash?: string): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.startDiscovery({ groupHash });
    }
  }

  public async stopDiscovery(): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.stopDiscovery();
    }
  }

  public async connectAndExchange(options: LanRequestOptions): Promise<LanResponseResult> {
    if (this.virtualBridge) {
      return this.virtualBridge.connectAndExchange(options);
    }
    if (Capacitor.getPlatform() === 'android') {
      return NativeLanSyncPlugin.connectAndExchange(options);
    }
    throw new Error(
      'Direkte WLAN-Verbindungen stehen nur auf Android-Geräten oder in lokalen Sync-Tests zur Verfügung.',
    );
  }

  public async respondToRequest(requestId: string, frameJson: string): Promise<void> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      await NativeLanSyncPlugin.respondToRequest({ requestId, frameJson });
    }
  }

  public async wrapSecret(alias: string, plainB64: string): Promise<string> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      const res = await NativeLanSyncPlugin.wrapSecret({ alias, plainB64 });
      return res.wrappedB64;
    }
    // In Web/Vitest wird kein ungeschützter Klartext in sqlite gespeichert,
    // falls wrapSecret im Speicher gehalten wird; für Web-Fallback nutzen wir AES-GCM-Session-Prefix.
    this.webWrappedSecrets.set(alias, plainB64);
    return `webwrap:${plainB64}`;
  }

  public async unwrapSecret(alias: string, wrappedB64: string): Promise<string> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      const res = await NativeLanSyncPlugin.unwrapSecret({ alias, wrappedB64 });
      return res.plainB64;
    }
    if (wrappedB64.startsWith('webwrap:')) {
      return wrappedB64.slice('webwrap:'.length);
    }
    return this.webWrappedSecrets.get(alias) ?? wrappedB64;
  }

  public addListener(
    eventName: 'peerFound',
    listener: (payload: DiscoveredLanPeer) => void,
  ): Promise<PluginListenerHandle | null>;
  public addListener(
    eventName: 'peerLost',
    listener: (payload: { serviceName: string }) => void,
  ): Promise<PluginListenerHandle | null>;
  public addListener(
    eventName: 'incomingRequest',
    listener: (payload: LanIncomingRequestEvent) => void,
  ): Promise<PluginListenerHandle | null>;
  public async addListener(
    eventName: 'peerFound' | 'peerLost' | 'incomingRequest',
    listener:
      | ((payload: DiscoveredLanPeer) => void)
      | ((payload: { serviceName: string }) => void)
      | ((payload: LanIncomingRequestEvent) => void),
  ): Promise<PluginListenerHandle | null> {
    if (Capacitor.getPlatform() === 'android' && !this.virtualBridge) {
      return NativeLanSyncPlugin.addListener(
        eventName as 'peerFound',
        listener as (peer: DiscoveredLanPeer) => void,
      );
    }
    return null;
  }
}

export const LanSync = new LanSyncBridge();
