import { Capacitor, registerPlugin } from '@capacitor/core';
import type { NotificationPermissionState, ScheduledMealReminder } from './meal-reminder-service';
import type { PantryCheckResult } from './pantry-check-service';

export type PantryAlertScope = 'today' | 'week' | 'both';

export interface PantryAlertSettings {
  enabled: boolean;
  scope: PantryAlertScope;
  hour: number;
  minute: number;
}

export interface PantryAlertSyncResult {
  scheduledCount: number;
  skippedDuplicate: boolean;
  reminders: ScheduledMealReminder[];
}

interface PantryAlertPluginContract {
  syncPantryAlerts(options: {
    enabled: boolean;
    reminders: ScheduledMealReminder[];
  }): Promise<{ scheduledCount?: number }>;
  cancelPantryAlerts(): Promise<{ scheduledCount?: number }>;
}

const MealReminderPlugin = registerPlugin<PantryAlertPluginContract>('MealReminder');

export const PANTRY_ALERT_STORAGE_KEY = 'familienkochbuch.pantry-alerts.v1';
export const PANTRY_ALERT_DEDUP_KEY = 'familienkochbuch.pantry-alerts.dedup.v1';

export const DEFAULT_PANTRY_ALERT_SETTINGS: PantryAlertSettings = {
  enabled: false,
  scope: 'both',
  hour: 10,
  minute: 30,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.trunc(num);
  return Math.min(max, Math.max(min, rounded));
}

function normalizeScope(value: unknown): PantryAlertScope {
  if (value === 'today' || value === 'week' || value === 'both') {
    return value;
  }
  return DEFAULT_PANTRY_ALERT_SETTINGS.scope;
}

export function normalizePantryAlertSettings(
  input: Partial<PantryAlertSettings> | null | undefined,
): PantryAlertSettings {
  return {
    enabled: input?.enabled === true,
    scope: normalizeScope(input?.scope),
    hour: clampInt(input?.hour, 0, 23, DEFAULT_PANTRY_ALERT_SETTINGS.hour),
    minute: clampInt(input?.minute, 0, 59, DEFAULT_PANTRY_ALERT_SETTINGS.minute),
  };
}

export function loadPantryAlertSettings(): PantryAlertSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PANTRY_ALERT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(PANTRY_ALERT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PANTRY_ALERT_SETTINGS };
    return normalizePantryAlertSettings(JSON.parse(raw) as Partial<PantryAlertSettings>);
  } catch {
    return { ...DEFAULT_PANTRY_ALERT_SETTINGS };
  }
}

export function savePantryAlertSettings(
  settings: Partial<PantryAlertSettings>,
): PantryAlertSettings {
  const normalized = normalizePantryAlertSettings(settings);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PANTRY_ALERT_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Speicher optional
    }
  }
  return normalized;
}

export function formatPantryAlertTime(settings: PantryAlertSettings): string {
  const hh = String(clampInt(settings.hour, 0, 23, 10)).padStart(2, '0');
  const mm = String(clampInt(settings.minute, 0, 59, 30)).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function parsePantryAlertTimeInput(
  value: string,
  fallback: PantryAlertSettings = DEFAULT_PANTRY_ALERT_SETTINGS,
): { hour: number; minute: number } {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hour: fallback.hour, minute: fallback.minute };
  return {
    hour: clampInt(Number(match[1]), 0, 23, fallback.hour),
    minute: clampInt(Number(match[2]), 0, 59, fallback.minute),
  };
}

function formatLocalDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computePantryAlertSignature(options: {
  periodKey: string;
  scope: PantryAlertScope;
  todayResult: PantryCheckResult | null;
  weekResult: PantryCheckResult | null;
}): string {
  const parts: string[] = [`p=${options.periodKey}`, `s=${options.scope}`];
  if ((options.scope === 'today' || options.scope === 'both') && options.todayResult) {
    const names = options.todayResult.missingItems
      .map(i => `${i.normalizedName}:${i.shortfallDisplay}`)
      .sort()
      .join(',');
    parts.push(`t=${options.todayResult.missingCount}:${names}`);
  }
  if ((options.scope === 'week' || options.scope === 'both') && options.weekResult) {
    const names = options.weekResult.missingItems
      .map(i => `${i.normalizedName}:${i.shortfallDisplay}`)
      .sort()
      .join(',');
    parts.push(`w=${options.weekResult.missingCount}:${names}`);
  }
  return parts.join('|');
}

export function buildPantryAlertNotifications(options: {
  todayResult: PantryCheckResult | null;
  weekResult: PantryCheckResult | null;
  settings: PantryAlertSettings;
  now?: Date;
}): ScheduledMealReminder[] {
  const { todayResult, weekResult, settings, now = new Date() } = options;
  if (!settings.enabled) return [];

  const includeToday = settings.scope === 'today' || settings.scope === 'both';
  const includeWeek = settings.scope === 'week' || settings.scope === 'both';

  const todayMissing = includeToday ? (todayResult?.missingCount ?? 0) : 0;
  const weekMissing = includeWeek ? (weekResult?.missingCount ?? 0) : 0;

  if (todayMissing === 0 && weekMissing === 0) {
    return [];
  }

  let body = '';
  if (todayMissing > 0 && weekMissing > 0 && settings.scope === 'both') {
    body =
      todayMissing === 1
        ? `Für heute fehlt 1 Zutat. Insgesamt fehlen diese Woche ${weekMissing} Zutaten.`
        : `Für heute fehlen ${todayMissing} Zutaten. Insgesamt fehlen diese Woche ${weekMissing} Zutaten.`;
  } else if (todayMissing > 0) {
    body =
      todayMissing === 1
        ? 'Für deine heutigen Mahlzeiten fehlt noch 1 Zutat.'
        : `Für deine heutigen Mahlzeiten fehlen noch ${todayMissing} Zutaten.`;
  } else {
    body =
      weekMissing === 1
        ? 'Für diese Woche fehlt noch 1 Zutat.'
        : `Für diese Woche fehlen noch ${weekMissing} Zutaten.`;
  }

  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    settings.hour,
    settings.minute,
    0,
    0,
  );
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  const dateIso = formatLocalDateIso(target);
  return [
    {
      date: dateIso,
      title: 'Vorratsprüfung · Familienkochbuch',
      body,
      triggerAtMs: target.getTime(),
    },
  ];
}

function loadLastAlertSignature(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(PANTRY_ALERT_DEDUP_KEY);
  } catch {
    return null;
  }
}

function saveLastAlertSignature(signature: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (signature) {
      window.localStorage.setItem(PANTRY_ALERT_DEDUP_KEY, signature);
    } else {
      window.localStorage.removeItem(PANTRY_ALERT_DEDUP_KEY);
    }
  } catch {
    // Optional
  }
}

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function syncPantryAlerts(options: {
  todayResult: PantryCheckResult | null;
  weekResult: PantryCheckResult | null;
  settingsOverride?: PantryAlertSettings;
  force?: boolean;
  now?: Date;
  permissionState?: NotificationPermissionState;
}): Promise<PantryAlertSyncResult> {
  const { todayResult, weekResult, settingsOverride, force = false, now = new Date() } = options;
  const settings = normalizePantryAlertSettings(settingsOverride ?? loadPantryAlertSettings());

  if (!settings.enabled) {
    saveLastAlertSignature(null);
    if (isNativeAndroid()) {
      await MealReminderPlugin.cancelPantryAlerts().catch(() => {});
    }
    return { scheduledCount: 0, skippedDuplicate: false, reminders: [] };
  }

  const reminders = buildPantryAlertNotifications({ todayResult, weekResult, settings, now });
  if (reminders.length === 0) {
    saveLastAlertSignature(null);
    if (isNativeAndroid()) {
      await MealReminderPlugin.cancelPantryAlerts().catch(() => {});
    }
    return { scheduledCount: 0, skippedDuplicate: false, reminders: [] };
  }

  const signature = computePantryAlertSignature({
    periodKey: reminders[0].date,
    scope: settings.scope,
    todayResult,
    weekResult,
  });

  if (!force && loadLastAlertSignature() === signature) {
    return { scheduledCount: 0, skippedDuplicate: true, reminders };
  }

  saveLastAlertSignature(signature);

  if (!isNativeAndroid()) {
    return { scheduledCount: 0, skippedDuplicate: false, reminders };
  }

  try {
    const res = await MealReminderPlugin.syncPantryAlerts({
      enabled: true,
      reminders,
    });
    return {
      scheduledCount: res.scheduledCount ?? reminders.length,
      skippedDuplicate: false,
      reminders,
    };
  } catch {
    return { scheduledCount: 0, skippedDuplicate: false, reminders };
  }
}
