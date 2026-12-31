import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  LocalListeningStateEvent,
  LocalTtsStateEvent,
  LocalVoiceCapabilities,
  OfflineTtsSpeakResult,
  OfflineTtsStatus,
  OnDeviceListenResult,
} from './local-voice-types';

interface LocalVoiceAiNativePlugin {
  getCapabilities(): Promise<LocalVoiceCapabilities>;
  requestMicrophonePermission(): Promise<{ granted: boolean; status: 'granted' | 'denied' }>;
  startOnDeviceListening(options: { locale: string }): Promise<OnDeviceListenResult>;
  stopListening(): Promise<void>;
  cancelListening(): Promise<void>;
  getOfflineTtsStatus(): Promise<OfflineTtsStatus>;
  speakOffline(options: { text: string; locale: string }): Promise<OfflineTtsSpeakResult>;
  stopSpeaking(): Promise<void>;
  addListener(
    eventName: 'listeningState',
    listenerFunc: (event: LocalListeningStateEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'ttsState',
    listenerFunc: (event: LocalTtsStateEvent) => void,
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
    germanOfflinePackStatus: 'missing',
    cloudFallbackForbidden: true,
    microphonePermission: 'unavailable',
    whisperCppBundled: false,
    whisperCppModelInstalled: false,
    liteRtLmBundled: false,
    liteRtLmModelInstalled: false,
    offlineTtsAvailable: false,
    offlineTtsVoiceName: '',
    offlineTtsVoiceLocale: '',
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

export async function getOfflineTtsStatus(): Promise<OfflineTtsStatus> {
  if (!hasNativeLocalVoiceAi()) {
    return {
      available: false,
      offlineVoicesCount: 0,
      voiceName: '',
      voiceLocale: '',
      cloudVoicesBlocked: true,
      reason:
        'In der Web-Vorschau wird keine Browser-Sprachsynthese verwendet (keine nachweisliche Offline-Stimme).',
    };
  }
  try {
    return await NativeLocalVoiceAi.getOfflineTtsStatus();
  } catch {
    return {
      available: false,
      offlineVoicesCount: 0,
      voiceName: '',
      voiceLocale: '',
      cloudVoicesBlocked: true,
      reason: 'Der Status der lokalen Sprachausgabe konnte nicht geprüft werden.',
    };
  }
}

/**
 * Liest Text ausschließlich über eine nachweislich lokal installierte Android-Offline-Stimme vor.
 * Nutzt niemals speechSynthesis im Web oder Online-Stimmen unter Android.
 */
export async function speakLocalOffline(
  text: string,
  locale = 'de-DE',
): Promise<OfflineTtsSpeakResult> {
  const clean = text.trim();
  if (!clean) {
    return {
      ok: false,
      errorCode: 'EMPTY_TEXT',
      errorMessage: 'Kein Text zum Vorlesen vorhanden.',
    };
  }
  if (!hasNativeLocalVoiceAi()) {
    return {
      ok: false,
      errorCode: 'OFFLINE_TTS_UNAVAILABLE',
      errorMessage:
        'Offline-Sprachausgabe ist nur in der Android-App mit lokal installierter deutscher Stimme verfügbar.',
    };
  }
  return NativeLocalVoiceAi.speakOffline({
    text: clean,
    locale: locale.trim() || 'de-DE',
  });
}

export async function stopLocalSpeaking(): Promise<void> {
  if (!hasNativeLocalVoiceAi()) return;
  await NativeLocalVoiceAi.stopSpeaking().catch(() => {});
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

export async function addLocalTtsStateListener(
  callback: (event: LocalTtsStateEvent) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeLocalVoiceAi()) return null;
  try {
    return await NativeLocalVoiceAi.addListener('ttsState', callback);
  } catch {
    return null;
  }
}
