import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type LocalLlmRuntimeState =
  | 'unloaded'
  | 'initializing'
  | 'ready'
  | 'generating'
  | 'error';

export type LocalLlmDownloadState =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'paused'
  | 'completed'
  | 'error';

export type LocalLlmBackendKind = 'none' | 'cpu' | 'gpu';

export type LocalLlmThermalStatus =
  | 'none'
  | 'light'
  | 'moderate'
  | 'severe'
  | 'critical'
  | 'emergency'
  | 'shutdown'
  | 'unknown';

export interface LocalLlmRuntimeStatus {
  platform: 'android' | 'web';
  state: LocalLlmRuntimeState;
  runtimeName: string;
  runtimeVersion: string;
  modelId: string;
  modelName: string;
  modelVersion: string;
  quantization: string;
  modelFileName: string;
  modelLicense: string;
  modelSourceUrl: string;
  minAndroidLabel: string;
  expectedSizeBytes: number;
  expectedSha256: string;
  modelInstalled: boolean;
  modelFileCorrupt: boolean;
  modelFileSizeBytes: number;
  cacheSizeBytes: number;
  totalModelStorageBytes: number;
  modelStorageScope: 'app-private' | 'none';
  modelPath: string;
  activeBackend: LocalLlmBackendKind;
  downloadState: LocalLlmDownloadState;
  downloadedBytes: number;
  partialFileExists: boolean;
  downloadPercent: number;
  wifiConnected: boolean;
  downloadErrorCode: string | null;
  downloadErrorMessage: string | null;
  installedAt: string | null;
  lastTestedAt: string | null;
  lastTestSummary: string | null;
  totalRamMb: number;
  availableRamMb: number;
  lowMemory: boolean;
  freeStorageMb: number;
  supportedAbis: string[];
  isArm64: boolean;
  isCompatible: boolean;
  thermalStatus: LocalLlmThermalStatus;
  offlineReady: boolean;
  loadedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface LocalLlmDownloadOptions {
  wifiOnly?: boolean;
  forceRedownload?: boolean;
}

export interface LocalLlmCancelDownloadOptions {
  discardPartial?: boolean;
}

export interface LocalLlmDownloadProgressEvent {
  state: LocalLlmDownloadState;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSecond: number;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface LocalLlmTestResult {
  ok: boolean;
  durationMs: number;
  responseText: string;
  testedAt?: string;
  backend?: LocalLlmBackendKind;
  errorCode?: string;
  errorMessage?: string;
}

export interface LocalLlmGenerateOptions {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  topP?: number;
  topK?: number;
  requestId?: string;
  preferGpu?: boolean;
}

export interface LocalLlmGenerateResult {
  ok: boolean;
  requestId?: string;
  cancelled: boolean;
  text: string;
  backend?: LocalLlmBackendKind;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface LocalLlmTokenEvent {
  requestId: string;
  token: string;
  done: boolean;
  cancelled: boolean;
}

interface LocalLlmNativePlugin {
  getStatus(): Promise<LocalLlmRuntimeStatus>;
  downloadModel(options?: LocalLlmDownloadOptions): Promise<LocalLlmRuntimeStatus>;
  cancelDownload(options?: LocalLlmCancelDownloadOptions): Promise<LocalLlmRuntimeStatus>;
  installModel(): Promise<LocalLlmRuntimeStatus>;
  deleteModel(): Promise<LocalLlmRuntimeStatus>;
  testModel(): Promise<LocalLlmTestResult>;
  initializeModel(options?: {
    modelFileName?: string;
    preferGpu?: boolean;
  }): Promise<LocalLlmRuntimeStatus>;
  generate(options: LocalLlmGenerateOptions): Promise<LocalLlmGenerateResult>;
  cancelGeneration(): Promise<{ cancelled: boolean }>;
  closeModel(): Promise<LocalLlmRuntimeStatus>;
  addListener(
    eventName: 'llmToken',
    listenerFunc: (event: LocalLlmTokenEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'llmStatus',
    listenerFunc: (status: LocalLlmRuntimeStatus) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'llmDownloadProgress',
    listenerFunc: (event: LocalLlmDownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeLocalLlm = registerPlugin<LocalLlmNativePlugin>('LocalLlm');

export const DEFAULT_LOCAL_LLM_METADATA = {
  runtimeName: 'LiteRT-LM',
  runtimeVersion: '0.21.0',
  modelId: 'qwen3-1.7b-wi4b32',
  modelName: 'Qwen3-1.7B',
  modelVersion: '1.0',
  quantization: 'Dynamic INT4 (wi4b32_afp32)',
  modelFileName: 'qwen3-1.7b-wi4b32.litertlm',
  modelLicense: 'Apache 2.0 (Runtime & Modell)',
  modelSourceUrl:
    'https://huggingface.co/litert-community/Qwen3-1.7B/resolve/main/Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm',
  minAndroidLabel: 'Android 7.0+ (API 24+), 64-Bit (arm64-v8a)',
  requiredFreeStorageLabel: 'mind. ~1,5–2,2 GB frei',
  hardwareLabel: 'arm64-v8a, mind. 4 GB RAM empfohlen',
  contextWindow: 4096,
  expectedSizeBytes: 977_184_032,
  expectedSha256: '2a72330b504a6596d53a2c00923c57173b10f1b83e6a541213ffec08d1fc5de8',
} as const;

export function hasNativeLocalLlm(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalLlm');
}

export function formatBytesDe(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) {
    return `${Math.round(safe)} B`;
  }
  const kb = safe / 1024;
  if (kb < 1024) {
    return `${kb.toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} GB`;
}

export function computeDownloadPercent(downloadedBytes: number, totalBytes: number): number {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return 0;
  if (!Number.isFinite(downloadedBytes) || downloadedBytes <= 0) return 0;
  return Math.min(100, Math.max(0, (downloadedBytes / totalBytes) * 100));
}

export function createWebFallbackLlmStatus(): LocalLlmRuntimeStatus {
  return {
    platform: 'web',
    state: 'unloaded',
    runtimeName: DEFAULT_LOCAL_LLM_METADATA.runtimeName,
    runtimeVersion: DEFAULT_LOCAL_LLM_METADATA.runtimeVersion,
    modelId: DEFAULT_LOCAL_LLM_METADATA.modelId,
    modelName: DEFAULT_LOCAL_LLM_METADATA.modelName,
    modelVersion: DEFAULT_LOCAL_LLM_METADATA.modelVersion,
    quantization: DEFAULT_LOCAL_LLM_METADATA.quantization,
    modelFileName: DEFAULT_LOCAL_LLM_METADATA.modelFileName,
    modelLicense: DEFAULT_LOCAL_LLM_METADATA.modelLicense,
    modelSourceUrl: DEFAULT_LOCAL_LLM_METADATA.modelSourceUrl,
    minAndroidLabel: DEFAULT_LOCAL_LLM_METADATA.minAndroidLabel,
    expectedSizeBytes: DEFAULT_LOCAL_LLM_METADATA.expectedSizeBytes,
    expectedSha256: DEFAULT_LOCAL_LLM_METADATA.expectedSha256,
    modelInstalled: false,
    modelFileCorrupt: false,
    modelFileSizeBytes: 0,
    cacheSizeBytes: 0,
    totalModelStorageBytes: 0,
    modelStorageScope: 'none',
    modelPath: '',
    activeBackend: 'none',
    downloadState: 'idle',
    downloadedBytes: 0,
    partialFileExists: false,
    downloadPercent: 0,
    wifiConnected: false,
    downloadErrorCode: null,
    downloadErrorMessage: null,
    installedAt: null,
    lastTestedAt: null,
    lastTestSummary: null,
    totalRamMb: 0,
    availableRamMb: 0,
    lowMemory: false,
    freeStorageMb: 0,
    supportedAbis: [],
    isArm64: false,
    isCompatible: false,
    thermalStatus: 'unknown',
    offlineReady: false,
    loadedAt: null,
    lastErrorCode: 'PLATFORM_UNSUPPORTED',
    lastErrorMessage:
      'In der Web-Vorschau ist die native LiteRT-LM-Runtime nicht verfügbar. Auf Android (arm64-v8a) läuft das Modell vollständig lokal.',
  };
}

export async function getLocalLlmStatus(): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return createWebFallbackLlmStatus();
  }
  try {
    return await NativeLocalLlm.getStatus();
  } catch (err) {
    return {
      ...createWebFallbackLlmStatus(),
      platform: 'android',
      state: 'error',
      lastErrorCode: 'STATUS_FAILED',
      lastErrorMessage:
        err instanceof Error
          ? err.message
          : 'Der Status der lokalen KI-Runtime konnte nicht abgefragt werden.',
    };
  }
}

export async function downloadLocalLlmModel(
  options?: LocalLlmDownloadOptions,
): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return {
      ...createWebFallbackLlmStatus(),
      downloadState: 'error',
      downloadErrorCode: 'PLATFORM_UNSUPPORTED',
      downloadErrorMessage:
        'Der Modelldownload ist nur in der Android-App (arm64-v8a) verfügbar.',
    };
  }
  return NativeLocalLlm.downloadModel({
    wifiOnly: options?.wifiOnly ?? true,
    forceRedownload: options?.forceRedownload ?? false,
  });
}

export async function cancelLocalLlmDownload(
  options?: LocalLlmCancelDownloadOptions,
): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return createWebFallbackLlmStatus();
  }
  return NativeLocalLlm.cancelDownload({
    discardPartial: options?.discardPartial ?? false,
  });
}

export async function installLocalLlmModel(): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return {
      ...createWebFallbackLlmStatus(),
      downloadState: 'error',
      downloadErrorCode: 'PLATFORM_UNSUPPORTED',
      downloadErrorMessage:
        'Die Modellinstallation ist nur in der Android-App (arm64-v8a) verfügbar.',
    };
  }
  return NativeLocalLlm.installModel();
}

export async function deleteLocalLlmModel(): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return createWebFallbackLlmStatus();
  }
  return NativeLocalLlm.deleteModel();
}

export async function testLocalLlmModel(): Promise<LocalLlmTestResult> {
  if (!hasNativeLocalLlm()) {
    return {
      ok: false,
      durationMs: 0,
      responseText: '',
      errorCode: 'PLATFORM_UNSUPPORTED',
      errorMessage: 'Der lokale Modelltest ist nur in der Android-App verfügbar.',
    };
  }
  return NativeLocalLlm.testModel();
}

export async function initializeLocalLlm(options?: {
  modelFileName?: string;
  preferGpu?: boolean;
}): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return createWebFallbackLlmStatus();
  }
  return NativeLocalLlm.initializeModel(options ?? {});
}

export async function generateLocalLlm(
  options: LocalLlmGenerateOptions,
): Promise<LocalLlmGenerateResult> {
  if (!hasNativeLocalLlm()) {
    return {
      ok: false,
      cancelled: false,
      text: '',
      errorCode: 'PLATFORM_UNSUPPORTED',
      errorMessage: 'Die native LiteRT-LM-Runtime ist nur in der Android-App verfügbar.',
    };
  }
  return NativeLocalLlm.generate(options);
}

export async function cancelLocalLlmGeneration(): Promise<void> {
  if (!hasNativeLocalLlm()) return;
  await NativeLocalLlm.cancelGeneration().catch(() => {});
}

export async function closeLocalLlm(): Promise<LocalLlmRuntimeStatus> {
  if (!hasNativeLocalLlm()) {
    return createWebFallbackLlmStatus();
  }
  try {
    return await NativeLocalLlm.closeModel();
  } catch {
    return createWebFallbackLlmStatus();
  }
}

export async function addLocalLlmStatusListener(
  callback: (status: LocalLlmRuntimeStatus) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeLocalLlm()) return null;
  try {
    return await NativeLocalLlm.addListener('llmStatus', callback);
  } catch {
    return null;
  }
}

export async function addLocalLlmTokenListener(
  callback: (event: LocalLlmTokenEvent) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeLocalLlm()) return null;
  try {
    return await NativeLocalLlm.addListener('llmToken', callback);
  } catch {
    return null;
  }
}

export async function addLocalLlmDownloadProgressListener(
  callback: (event: LocalLlmDownloadProgressEvent) => void,
): Promise<PluginListenerHandle | null> {
  if (!hasNativeLocalLlm()) return null;
  try {
    return await NativeLocalLlm.addListener('llmDownloadProgress', callback);
  } catch {
    return null;
  }
}
