import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DISPLAY_SETTINGS_STORAGE_KEY,
  applyDisplaySettings,
  loadDisplaySettings,
  normalizeDisplaySettings,
  saveDisplaySettings,
} from './display-settings';

describe('display-settings', () => {
  const storageMap = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};

  beforeEach(() => {
    storageMap.clear();
    for (const key of Object.keys(dataset)) {
      delete dataset[key];
    }

    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, value);
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
    });
    vi.stubGlobal('document', {
      documentElement: { dataset },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalisiert ungültige Eingaben sicher auf Standardwerte', () => {
    expect(
      normalizeDisplaySettings({
        fontSize: 'giant' as never,
        imageSize: 'large',
        cardDensity: 'compact',
        theme: 'midnight' as never,
      }),
    ).toEqual({
      fontSize: 'normal',
      imageSize: 'large',
      cardDensity: 'compact',
      theme: 'warm',
    });
  });

  it('speichert, lädt und wendet Darstellungseinstellungen lokal an', () => {
    const saved = saveDisplaySettings({
      fontSize: 'xlarge',
      imageSize: 'compact',
      cardDensity: 'compact',
      theme: 'dark',
    });

    expect(saved).toEqual({
      fontSize: 'xlarge',
      imageSize: 'compact',
      cardDensity: 'compact',
      theme: 'dark',
    });

    expect(loadDisplaySettings()).toEqual(saved);
    expect(dataset.theme).toBe('dark');
    expect(dataset.fontSize).toBe('xlarge');
    expect(dataset.imageSize).toBe('compact');
    expect(dataset.cardDensity).toBe('compact');
  });

  it('fällt bei beschädigtem Speicher auf Standardwerte zurück', () => {
    storageMap.set(DISPLAY_SETTINGS_STORAGE_KEY, '{broken');
    expect(loadDisplaySettings()).toEqual(DEFAULT_DISPLAY_SETTINGS);

    applyDisplaySettings(DEFAULT_DISPLAY_SETTINGS);
    expect(dataset.theme).toBe('warm');
  });
});
