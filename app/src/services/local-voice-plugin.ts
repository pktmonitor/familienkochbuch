import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  LocalListeningStateEvent,
  LocalVoiceCapabilities,
  OnDeviceListenResult,
} from './local-voice-types';

interface LocalVoiceAiNativePlugin {
  getCapabilities(): Promise<LocalVoiceCapabilities>;
  requestMicrophonePermission(): Promise<{ granted: boolean; status: 'granted' | 'denied' }>;
  startOnDeviceListening(options: { locale: string }): Promise<OnDeviceListenResult>;
  stopListening(): Promise<void>;
  cancelListening(): Promise<void>;
  addListener(
    eventName: 'listeningState',
    listenerFunc: (event: LocalListeningStateEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeLocalVoiceAi = registerPlugin<LocalVoiceAiNativePlugin>('LocalVoiceAi');

function hasNativeLocalVoiceAi(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalVoiceAi');
}

export function createWebFallbackCapabilities(): LocalVoiceCapabilities {
  return {
    platform: 'web',
    sdkInt: 0,
    supportsOnDeviceSpeechApi: false,
    onDeviceSpeechAvailable: false,
    cloudFallbackForbidden: true,
    microphonePermission: 'unavailable',
    whisperCppBundled: false,
    whisperCppModelInstalled: false,
    liteRtLmBundled: false,
    liteRtLmModelInstalled: false,
    totalRamMb: 0,
    freeStorageMb: 0,
    cpuCores:
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 0,
    supportedAbis: [],
    estimatedLiteRtLmSuitable: false,
  };
}

/**
 * Prüft ausschließlich lokale Gerätefähigkeiten.
 * Im Web wird bewusst NICHT die Web Speech API genutzt, da Browser diese
 * häufig über Cloud-Server von Google/Microsoft verarbeiten.
 */
export async function getLocalVoiceCapabilities(): Promise<LocalVoiceCapabilities> {
  if (!hasNativeLocalVoiceAi()) {
    return createWebFallbackCapabilities();
  }
  try {
    return await NativeLocalVoiceAi.getCapabilities();
  } catch {
    return createWebFallbackCapabilities();
  }
}

export async function requestLocalMicrophonePermission(): Promise<{
  granted: boolean;
  status: 'granted' | 'denied' | 'unavailable';
}> {
  if (!hasNativeLocalVoiceAi()) {
    return { granted: false, status: 'unavailable' };
  }
  try {
    return await NativeLocalVoiceAi.requestMicrophonePermission();
  } catch {
    return { granted: false, status: 'denied' };
  }
}

/**
 * Startet eine einmalige, nutzerausgelöste On-Device-Spracherkennung.
 * Ohne natives Android-12+-On-Device-Modul erfolgt KEIN Cloud-Fallback.
 */
export async function startLocalOnDeviceListening(
  locale = 'de-DE',
): Promise<OnDeviceListenResult> {
  if (!hasNativeLocalVoiceAi()) {
    return {
      cancelled: false,
      transcript: '',
      alternatives: [],
      engine: 'none',
      processedLocally: true,
      errorCode: 'ON_DEVICE_UNAVAILABLE',
      errorMessage:
        'In der Web-Vorschau ist keine lokale Spracherkennung aktiv (Cloud-Browser-Spracherkennung wird aus Datenschutzgründen nicht genutzt). Bitte nutze die Texteingabe.',
    };
  }
  return NativeLocalVoiceAi.startOnDeviceListening({ locale: locale.trim() || 'de-DE' });
}

export async function stopLocalListening(): Promise<void> {
  if (!hasNativeLocalVoiceAi()) return;
  await NativeLocalVoiceAi.stopListening().catch(() => {});
}

export async function cancelLocalListening(): Promise<void> {
  if (!hasNativeLocalVoiceAi()) return;
  await NativeLocalVoiceAi.cancelListening().catch(() => {});
}

export async function addLocalListeningStateListener(
  callback: (event: LocalListeningStateEvent) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeLocalVoiceAi()) return null;
  try {
    return await NativeLocalVoiceAi.addListener('listeningState', callback);
  } catch {
    return null;
  }
}
