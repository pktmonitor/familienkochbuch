import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildPantryAlertNotifications,
  computePantryAlertSignature,
  DEFAULT_PANTRY_ALERT_SETTINGS,
  normalizePantryAlertSettings,
  parsePantryAlertTimeInput,
  syncPantryAlerts,
} from './pantry-alert-service';
import type { PantryCheckResult } from './pantry-check-service';

function makeResult(
  scope: 'today' | 'week',
  missingNames: Array<{ name: string; shortfallDisplay: string }>,
): PantryCheckResult {
  const missingItems = missingNames.map(entry => ({
    key: `auto::${entry.name.toLowerCase()}::dim:mass`,
    name: entry.name,
    normalizedName: entry.name.toLowerCase(),
    status: 'missing' as const,
    linkMode: 'auto' as const,
    requiredQuantity: 500,
    requiredUnit: 'g',
    requiredDisplay: '500 g',
    availableQuantity: 0,
    availableUnit: 'g',
    availableDisplay: '0 g',
    shortfallQuantity: 500,
    shortfallUnit: 'g',
    shortfallDisplay: entry.shortfallDisplay,
    matchedPantryItemId: null,
    matchedPantryItemName: null,
    matchedLocationLabel: '',
    similarPantryNames: [],
    reason: 'Fehlt',
    sourceMeals: [],
    onShoppingList: null,
  }));

  return {
    scope,
    overallStatus: missingItems.length > 0 ? 'missing' : 'all-available',
    headline: missingItems.length > 0 ? 'Fehlt' : 'Alles vorhanden',
    summaryText: '',
    plannedMealCount: 1,
    items: missingItems,
    missingItems,
    needsCheckItems: [],
    availableItems: [],
    optedOutItems: [],
    missingCount: missingItems.length,
    needsCheckCount: 0,
    availableCount: 0,
    optedOutCount: 0,
    previewMissingItems: missingItems,
    remainingMissingPreviewCount: 0,
    previewNeedsCheckItems: [],
  };
}

describe('pantry-alert-service', () => {
  const memoryStorage = new Map<string, string>();

  beforeEach(() => {
    memoryStorage.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => memoryStorage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          memoryStorage.set(key, String(value));
        },
        removeItem: (key: string) => {
          memoryStorage.delete(key);
        },
        clear: () => {
          memoryStorage.clear();
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes settings and time input safely', () => {
    expect(
      normalizePantryAlertSettings({ enabled: true, scope: 'week', hour: 99, minute: -4 }),
    ).toEqual({
      enabled: true,
      scope: 'week',
      hour: 23,
      minute: 0,
    });

    expect(parsePantryAlertTimeInput('08:15')).toEqual({ hour: 8, minute: 15 });
    expect(parsePantryAlertTimeInput('invalid', DEFAULT_PANTRY_ALERT_SETTINGS)).toEqual({
      hour: 10,
      minute: 30,
    });
  });

  it('builds no notifications when disabled or when nothing is missing', () => {
    const missing = makeResult('today', [{ name: 'Kartoffeln', shortfallDisplay: '500 g' }]);
    const ok = makeResult('today', []);

    expect(
      buildPantryAlertNotifications({
        todayResult: missing,
        weekResult: missing,
        settings: { ...DEFAULT_PANTRY_ALERT_SETTINGS, enabled: false },
      }),
    ).toEqual([]);

    expect(
      buildPantryAlertNotifications({
        todayResult: ok,
        weekResult: ok,
        settings: { ...DEFAULT_PANTRY_ALERT_SETTINGS, enabled: true, scope: 'both' },
      }),
    ).toEqual([]);
  });

  it('respects scope selection (today, week, both) and rolls past times to next day', () => {
    const todayMissing = makeResult('today', [
      { name: 'Kartoffeln', shortfallDisplay: '500 g' },
      { name: 'Sahne', shortfallDisplay: '200 ml' },
    ]);
    const weekMissing = makeResult('week', [
      { name: 'Kartoffeln', shortfallDisplay: '500 g' },
      { name: 'Sahne', shortfallDisplay: '200 ml' },
      { name: 'Eier', shortfallDisplay: '2 Stück' },
    ]);
    const now = new Date(2026, 11, 27, 12, 0, 0);

    const todayOnly = buildPantryAlertNotifications({
      todayResult: todayMissing,
      weekResult: weekMissing,
      settings: { enabled: true, scope: 'today', hour: 10, minute: 0 },
      now,
    });
    expect(todayOnly).toHaveLength(1);
    expect(todayOnly[0].date).toBe('2026-12-28');
    expect(todayOnly[0].body).toContain('2 Zutaten');

    const weekOnly = buildPantryAlertNotifications({
      todayResult: makeResult('today', []),
      weekResult: weekMissing,
      settings: { enabled: true, scope: 'week', hour: 15, minute: 0 },
      now,
    });
    expect(weekOnly).toHaveLength(1);
    expect(weekOnly[0].date).toBe('2026-12-27');
    expect(weekOnly[0].body).toContain('diese Woche fehlen noch 3 Zutaten');

    const both = buildPantryAlertNotifications({
      todayResult: todayMissing,
      weekResult: weekMissing,
      settings: { enabled: true, scope: 'both', hour: 18, minute: 0 },
      now,
    });
    expect(both).toHaveLength(1);
    expect(both[0].body).toContain('heute fehlen 2 Zutaten');
    expect(both[0].body).toContain('diese Woche 3 Zutaten');
  });

  it('deduplicates identical alerts until shortfall changes or new period begins', async () => {
    const todayMissing = makeResult('today', [{ name: 'Sahne', shortfallDisplay: '200 ml' }]);
    const now = new Date(2026, 11, 27, 8, 0, 0);
    const settings = { enabled: true, scope: 'today' as const, hour: 10, minute: 30 };

    const first = await syncPantryAlerts({
      todayResult: todayMissing,
      weekResult: null,
      settingsOverride: settings,
      now,
    });
    expect(first.skippedDuplicate).toBe(false);

    const second = await syncPantryAlerts({
      todayResult: todayMissing,
      weekResult: null,
      settingsOverride: settings,
      now,
    });
    expect(second.skippedDuplicate).toBe(true);

    const changedMissing = makeResult('today', [
      { name: 'Sahne', shortfallDisplay: '400 ml' },
    ]);
    const third = await syncPantryAlerts({
      todayResult: changedMissing,
      weekResult: null,
      settingsOverride: settings,
      now,
    });
    expect(third.skippedDuplicate).toBe(false);

    const sigDay1 = computePantryAlertSignature({
      periodKey: '2026-12-27',
      scope: 'today',
      todayResult: todayMissing,
      weekResult: null,
    });
    const sigDay2 = computePantryAlertSignature({
      periodKey: '2026-12-28',
      scope: 'today',
      todayResult: todayMissing,
      weekResult: null,
    });
    expect(sigDay1).not.toBe(sigDay2);
  });
});
