import { describe, expect, it, vi } from 'vitest';
import {
  LiteRtLocalLlmBackend,
  type LocalLlmBridgeAdapter,
} from './litert-local-llm-backend';
import {
  DEFAULT_LOCAL_LLM_METADATA,
  computeDownloadPercent,
  createWebFallbackLlmStatus,
  formatBytesDe,
  type LocalLlmDownloadProgressEvent,
  type LocalLlmRuntimeStatus,
} from './local-llm-plugin';

function makeAndroidStatus(
  overrides: Partial<LocalLlmRuntimeStatus> = {},
): LocalLlmRuntimeStatus {
  return {
    ...createWebFallbackLlmStatus(),
    platform: 'android',
    state: 'unloaded',
    modelStorageScope: 'app-private',
    modelPath:
      '/data/user/0/de.familienkochbuch.app/files/local_ai/models/qwen3-1.7b-wi4b32.litertlm',
    totalRamMb: 6144,
    availableRamMb: 3400,
    lowMemory: false,
    freeStorageMb: 8192,
    supportedAbis: ['arm64-v8a'],
    isArm64: true,
    isCompatible: true,
    thermalStatus: 'none',
    wifiConnected: true,
    lastErrorCode: null,
    lastErrorMessage: null,
    ...overrides,
  };
}

function makeAdapter(
  initial: LocalLlmRuntimeStatus,
  overrides: Partial<LocalLlmBridgeAdapter> = {},
) {
  let current = initial;
  let statusCb: ((s: LocalLlmRuntimeStatus) => void) | null = null;
  let progressCb: ((e: LocalLlmDownloadProgressEvent) => void) | null = null;

  const adapter: LocalLlmBridgeAdapter = {
    getStatus: vi.fn(async () => current),
    downloadModel: vi.fn(async () => current),
    cancelDownload: vi.fn(async () => current),
    installModel: vi.fn(async () => current),
    deleteModel: vi.fn(async () => current),
    testModel: vi.fn(async () => ({
      ok: true,
      durationMs: 245,
      responseText: 'Kartoffeln und Milch.',
      testedAt: '2026-12-27T10:00:00.000Z',
      backend: 'cpu' as const,
    })),
    initializeModel: vi.fn(async () => current),
    generate: vi.fn(async () => ({
      ok: true,
      cancelled: false,
      text: '',
      backend: 'cpu' as const,
      durationMs: 100,
    })),
    cancelGeneration: vi.fn(async () => {}),
    closeModel: vi.fn(async () => current),
    addStatusListener: vi.fn(async cb => {
      statusCb = cb;
      return { remove: vi.fn(async () => {}) };
    }),
    addTokenListener: vi.fn(async () => ({
      remove: vi.fn(async () => {}),
    })),
    addDownloadProgressListener: vi.fn(async cb => {
      progressCb = cb;
      return { remove: vi.fn(async () => {}) };
    }),
    ...overrides,
  };

  return {
    adapter,
    setCurrent: (next: LocalLlmRuntimeStatus) => {
      current = next;
    },
    emitStatus: (next: LocalLlmRuntimeStatus) => {
      current = next;
      statusCb?.(next);
    },
    emitProgress: (event: LocalLlmDownloadProgressEvent) => {
      progressCb?.(event);
    },
  };
}

describe('Local LLM Model Manager (Phase 24C)', () => {
  it('exposes verified official HTTPS source, exact LFS byte size, Apache 2.0 license, and SHA-256', () => {
    expect(DEFAULT_LOCAL_LLM_METADATA.modelSourceUrl.startsWith('https://huggingface.co/')).toBe(
      true,
    );
    expect(DEFAULT_LOCAL_LLM_METADATA.expectedSizeBytes).toBe(977_184_032);
    expect(DEFAULT_LOCAL_LLM_METADATA.expectedSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(DEFAULT_LOCAL_LLM_METADATA.expectedSha256).toBe(
      '2a72330b504a6596d53a2c00923c57173b10f1b83e6a541213ffec08d1fc5de8',
    );
    expect(DEFAULT_LOCAL_LLM_METADATA.modelLicense).toContain('Apache 2.0');
  });

  it('formats byte sizes and clamps download percentages safely', () => {
    expect(formatBytesDe(0)).toBe('0 B');
    expect(formatBytesDe(512)).toBe('512 B');
    expect(formatBytesDe(2048)).toBe('2 KB');
    expect(formatBytesDe(977_184_032)).toContain('MB');
    expect(formatBytesDe(2 * 1024 * 1024 * 1024)).toContain('GB');

    expect(computeDownloadPercent(0, 0)).toBe(0);
    expect(computeDownloadPercent(-10, 100)).toBe(0);
    expect(computeDownloadPercent(500, 1000)).toBe(50);
    expect(computeDownloadPercent(2000, 1000)).toBe(100);
  });

  it('defaults downloadModel to wifiOnly=true and forwards progress events', async () => {
    const progressEvents: LocalLlmDownloadProgressEvent[] = [];
    const { adapter, emitProgress } = makeAdapter(
      makeAndroidStatus({ wifiConnected: false }),
      {
        downloadModel: vi.fn(async opts => {
          expect(opts?.wifiOnly).toBe(true);
          expect(opts?.forceRedownload).toBe(false);
          return makeAndroidStatus({
            wifiConnected: false,
            downloadState: 'error',
            downloadErrorCode: 'WIFI_REQUIRED',
            downloadErrorMessage: 'Kein WLAN aktiv.',
          });
        }),
      },
    );

    const backend = new LiteRtLocalLlmBackend(adapter);
    backend.onDownloadProgress(evt => progressEvents.push(evt));

    const refused = await backend.downloadModel();
    expect(refused.downloadErrorCode).toBe('WIFI_REQUIRED');
    expect(refused.modelInstalled).toBe(false);
    expect(backend.isAvailable()).toBe(false);

    emitProgress({
      state: 'downloading',
      downloadedBytes: 244_296_008,
      totalBytes: 977_184_032,
      percent: 25,
      bytesPerSecond: 12_500_000,
      errorCode: null,
      errorMessage: null,
    });
    expect(progressEvents).toHaveLength(1);
    expect(backend.getRuntimeStatus().downloadState).toBe('downloading');
    expect(backend.getRuntimeStatus().downloadPercent).toBe(25);
  });

  it('supports pause/cancel with resume, install verification, and rejects incomplete files', async () => {
    let state = makeAndroidStatus({
      modelInstalled: false,
      partialFileExists: true,
      downloadState: 'paused',
      downloadedBytes: 400_000_000,
      downloadPercent: 40.9,
    });

    const { adapter, setCurrent } = makeAdapter(state, {
      cancelDownload: vi.fn(async opts => {
        expect(opts?.discardPartial).toBe(false);
        return state;
      }),
      installModel: vi.fn(async () => {
        if (state.downloadedBytes < state.expectedSizeBytes) {
          state = {
            ...state,
            modelInstalled: false,
            downloadState: 'error',
            downloadErrorCode: 'SIZE_MISMATCH',
            downloadErrorMessage: 'Dateigröße stimmt nicht überein.',
          };
          setCurrent(state);
          return state;
        }
        state = {
          ...state,
          modelInstalled: true,
          offlineReady: true,
          partialFileExists: false,
          modelFileSizeBytes: state.expectedSizeBytes,
          totalModelStorageBytes: state.expectedSizeBytes,
          downloadState: 'completed',
          downloadPercent: 100,
          downloadErrorCode: null,
          downloadErrorMessage: null,
        };
        setCurrent(state);
        return state;
      }),
    });

    const backend = new LiteRtLocalLlmBackend(adapter);
    await backend.refreshStatus();
    expect(backend.isAvailable()).toBe(false);

    // Pause behält Teildatei
    const paused = await backend.cancelDownload();
    expect(paused.partialFileExists).toBe(true);
    expect(paused.modelInstalled).toBe(false);

    // Unvollständige Datei darf niemals als installiert gelten
    const rejected = await backend.installModel();
    expect(rejected.modelInstalled).toBe(false);
    expect(rejected.downloadErrorCode).toBe('SIZE_MISMATCH');
    expect(backend.isAvailable()).toBe(false);

    // Nach vollständigem Download + erfolgreicher Prüfung → offline verfügbar
    state = { ...state, downloadedBytes: state.expectedSizeBytes };
    const installed = await backend.installModel();
    expect(installed.modelInstalled).toBe(true);
    expect(installed.offlineReady).toBe(true);
    expect(backend.isAvailable()).toBe(true);
  });

  it('runs testModel and refreshes status with last test metadata', async () => {
    const { adapter, setCurrent } = makeAdapter(
      makeAndroidStatus({
        modelInstalled: true,
        offlineReady: true,
        modelFileSizeBytes: 977_184_032,
        totalModelStorageBytes: 977_184_032,
      }),
      {
        testModel: vi.fn(async () => {
          setCurrent(
            makeAndroidStatus({
              modelInstalled: true,
              offlineReady: true,
              state: 'ready',
              activeBackend: 'cpu',
              lastTestedAt: '2026-12-27T10:05:00.000Z',
              lastTestSummary: 'Offline-Test erfolgreich (310 ms).',
            }),
          );
          return {
            ok: true,
            durationMs: 310,
            responseText: 'Kartoffeln und Butter.',
            testedAt: '2026-12-27T10:05:00.000Z',
            backend: 'cpu' as const,
          };
        }),
      },
    );

    const backend = new LiteRtLocalLlmBackend(adapter);
    const result = await backend.testModel();
    expect(result.ok).toBe(true);
    expect(result.durationMs).toBe(310);
    expect(backend.getRuntimeStatus().lastTestedAt).toBe('2026-12-27T10:05:00.000Z');
    expect(backend.getRuntimeStatus().lastTestSummary).toContain('310 ms');
  });

  it('clears model references, runtime state, and storage on deleteModel', async () => {
    const { adapter } = makeAdapter(
      makeAndroidStatus({
        modelInstalled: true,
        offlineReady: true,
        state: 'ready',
        activeBackend: 'cpu',
        loadedAt: '2026-12-27T09:50:00.000Z',
        modelFileSizeBytes: 977_184_032,
        cacheSizeBytes: 64_000_000,
        totalModelStorageBytes: 1_041_184_032,
      }),
      {
        deleteModel: vi.fn(async () =>
          makeAndroidStatus({
            modelInstalled: false,
            modelFileCorrupt: false,
            modelFileSizeBytes: 0,
            cacheSizeBytes: 0,
            totalModelStorageBytes: 0,
            partialFileExists: false,
            downloadedBytes: 0,
            downloadState: 'idle',
            downloadPercent: 0,
            offlineReady: false,
            state: 'ready', // Selbst falls nativer Cache noch altes Flag meldet, muss TS sauber zurücksetzen
          }),
        ),
      },
    );

    const backend = new LiteRtLocalLlmBackend(adapter);
    await backend.refreshStatus();
    expect(backend.isAvailable()).toBe(true);

    const deleted = await backend.deleteModel();
    expect(deleted.modelInstalled).toBe(false);
    expect(deleted.offlineReady).toBe(false);
    expect(deleted.state).toBe('unloaded');
    expect(deleted.activeBackend).toBe('none');
    expect(deleted.loadedAt).toBeNull();
    expect(deleted.totalModelStorageBytes).toBe(0);
    expect(backend.isAvailable()).toBe(false);
    expect(backend.isLoadedInMemory()).toBe(false);
  });
});
