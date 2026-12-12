import { Capacitor, registerPlugin } from '@capacitor/core';
import { DatabaseService } from './database-service';
import type { PlanSlot, PlannedItemStatus } from './weekly-plan-repository';

export interface MealReminderSettings {
  enabled: boolean;
  hour: number;
  minute: number;
}

export type NotificationPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface ScheduledMealReminder {
  date: string;
  title: string;
  body: string;
  triggerAtMs: number;
}

export interface PlannedMealReminderSource {
  plan_date: string;
  slot: PlanSlot;
  meal_type_id?: string;
  meal_slot_id?: string;
  recipe_id: string;
  status?: PlannedItemStatus;
}

export interface MealReminderSyncResult {
  scheduledCount: number;
  reminders: ScheduledMealReminder[];
}

interface MealReminderPluginContract {
  checkNotificationPermission(): Promise<{ state?: string; sdkInt?: number }>;
  requestNotificationPermission(): Promise<{ state?: string; sdkInt?: number }>;
  syncScheduledReminders(options: {
    enabled: boolean;
    reminders: ScheduledMealReminder[];
  }): Promise<{ scheduledCount?: number }>;
  cancelAllReminders(): Promise<{ scheduledCount?: number }>;
}

const MealReminderPlugin = registerPlugin<MealReminderPluginContract>('MealReminder');

export const MEAL_REMINDER_STORAGE_KEY = 'familienkochbuch.meal-reminders.v1';
export const DEFAULT_MEAL_REMINDER_HORIZON_DAYS = 14;

export const DEFAULT_MEAL_REMINDER_SETTINGS: MealReminderSettings = {
  enabled: false,
  hour: 10,
  minute: 0,
};

const SLOT_ORDER: Record<PlanSlot, number> = {
  soup: 0,
  main: 1,
  side: 2,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.trunc(num);
  return Math.min(max, Math.max(min, rounded));
}

export function normalizeMealReminderSettings(
  input: Partial<MealReminderSettings> | null | undefined,
): MealReminderSettings {
  return {
    enabled: input?.enabled === true,
    hour: clampInt(input?.hour, 0, 23, DEFAULT_MEAL_REMINDER_SETTINGS.hour),
    minute: clampInt(input?.minute, 0, 59, DEFAULT_MEAL_REMINDER_SETTINGS.minute),
  };
}

export function loadMealReminderSettings(): MealReminderSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_MEAL_REMINDER_SETTINGS };
  }

  try {
    const raw = window.localStorage.getItem(MEAL_REMINDER_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_MEAL_REMINDER_SETTINGS };
    }
    return normalizeMealReminderSettings(
      JSON.parse(raw) as Partial<MealReminderSettings>,
    );
  } catch {
    return { ...DEFAULT_MEAL_REMINDER_SETTINGS };
  }
}

export function saveMealReminderSettings(
  settings: Partial<MealReminderSettings>,
): MealReminderSettings {
  const normalized = normalizeMealReminderSettings(settings);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        MEAL_REMINDER_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      // Einstellungen bleiben im Arbeitsspeicher erhalten.
    }
  }

  return normalized;
}

export function formatMealReminderTime(settings: MealReminderSettings): string {
  const hh = String(clampInt(settings.hour, 0, 23, 10)).padStart(2, '0');
  const mm = String(clampInt(settings.minute, 0, 59, 0)).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function parseMealReminderTimeInput(
  value: string,
  fallback: MealReminderSettings = DEFAULT_MEAL_REMINDER_SETTINGS,
): { hour: number; minute: number } {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return { hour: fallback.hour, minute: fallback.minute };
  }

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

function addLocalDaysIso(date: Date, days: number): string {
  const copy = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    12,
    0,
    0,
    0,
  );
  return formatLocalDateIso(copy);
}

function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatReminderBody(recipeNames: string[]): string {
  const clean = recipeNames.map(name => name.trim()).filter(Boolean);
  if (clean.length === 0) {
    return 'Heute steht ein geplantes Gericht im Wochenplan.';
  }
  if (clean.length === 1) {
    return `Heute ist ${clean[0]} geplant.`;
  }
  if (clean.length === 2) {
    return `Heute geplant: ${clean[0]} und ${clean[1]}.`;
  }
  const rest = clean.length - 2;
  return `Heute geplant: ${clean[0]}, ${clean[1]} und ${rest} ${rest === 1 ? 'weiteres Gericht' : 'weitere Gerichte'}.`;
}

export interface MealReminderFilterContext {
  activeSlotIds?: ReadonlySet<string>;
  skippedByDate?: ReadonlyMap<string, ReadonlySet<string>>;
}

export function buildUpcomingMealReminders(
  entries: PlannedMealReminderSource[],
  recipeNamesById: ReadonlyMap<string, string>,
  settings: MealReminderSettings,
  now: Date = new Date(),
  horizonDays: number = DEFAULT_MEAL_REMINDER_HORIZON_DAYS,
  filterContext?: MealReminderFilterContext,
): ScheduledMealReminder[] {
  const normalized = normalizeMealReminderSettings(settings);
  if (!normalized.enabled) {
    return [];
  }

  const startIso = formatLocalDateIso(now);
  const endIso = addLocalDaysIso(now, Math.max(0, horizonDays));
  const groupedByDate = new Map<string, PlannedMealReminderSource[]>();

  for (const entry of entries) {
    if (entry.status === 'cooked') continue;
    if (entry.plan_date < startIso || entry.plan_date > endIso) continue;
    if (
      filterContext?.activeSlotIds &&
      entry.meal_slot_id &&
      !filterContext.activeSlotIds.has(entry.meal_slot_id)
    ) {
      continue;
    }
    if (
      filterContext?.skippedByDate &&
      entry.meal_type_id &&
      filterContext.skippedByDate.get(entry.plan_date)?.has(entry.meal_type_id)
    ) {
      continue;
    }

    const bucket = groupedByDate.get(entry.plan_date) ?? [];
    bucket.push(entry);
    groupedByDate.set(entry.plan_date, bucket);
  }

  const nowMs = now.getTime();
  const reminders: ScheduledMealReminder[] = [];
  const sortedDates = [...groupedByDate.keys()].sort();

  for (const date of sortedDates) {
    const parts = parseIsoDateParts(date);
    if (!parts) continue;

    // Lokale Zielzeit exakt für diesen Kalendertag erzeugen (berücksichtigt Sommer-/Winterzeit).
    const triggerDate = new Date(
      parts.year,
      parts.month - 1,
      parts.day,
      normalized.hour,
      normalized.minute,
      0,
      0,
    );
    const triggerAtMs = triggerDate.getTime();

    if (!Number.isFinite(triggerAtMs) || triggerAtMs <= nowMs) {
      continue;
    }

    const items = [...(groupedByDate.get(date) ?? [])].sort(
      (a, b) => (SLOT_ORDER[a.slot] ?? 99) - (SLOT_ORDER[b.slot] ?? 99),
    );
    const names = items.map(
      item => recipeNamesById.get(item.recipe_id)?.trim() || 'Geplantes Gericht',
    );

    if (names.length === 0) continue;

    reminders.push({
      date,
      title: 'Familienkochbuch',
      body: formatReminderBody(names),
      triggerAtMs,
    });
  }

  return reminders;
}

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function normalizePermissionState(raw: string | undefined): NotificationPermissionState {
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'denied';
  return 'prompt';
}

export async function checkMealReminderPermission(): Promise<NotificationPermissionState> {
  if (!isNativeAndroid()) {
    return 'unsupported';
  }

  try {
    const res = await MealReminderPlugin.checkNotificationPermission();
    return normalizePermissionState(res.state);
  } catch {
    return 'prompt';
  }
}

export async function requestMealReminderPermission(): Promise<NotificationPermissionState> {
  if (!isNativeAndroid()) {
    return 'unsupported';
  }

  const res = await MealReminderPlugin.requestNotificationPermission();
  return normalizePermissionState(res.state);
}

export async function syncMealReminders(
  entries: PlannedMealReminderSource[],
  recipeNamesById: ReadonlyMap<string, string>,
  settingsOverride?: MealReminderSettings,
  now: Date = new Date(),
  filterContext?: MealReminderFilterContext,
): Promise<MealReminderSyncResult> {
  const settings = normalizeMealReminderSettings(
    settingsOverride ?? loadMealReminderSettings(),
  );

  const reminders = buildUpcomingMealReminders(
    entries,
    recipeNamesById,
    settings,
    now,
    DEFAULT_MEAL_REMINDER_HORIZON_DAYS,
    filterContext,
  );

  if (!isNativeAndroid()) {
    return {
      scheduledCount: 0,
      reminders,
    };
  }

  if (!settings.enabled || reminders.length === 0) {
    await MealReminderPlugin.cancelAllReminders();
    return {
      scheduledCount: 0,
      reminders: [],
    };
  }

  const permission = await checkMealReminderPermission();
  if (permission === 'denied') {
    await MealReminderPlugin.cancelAllReminders();
    return {
      scheduledCount: 0,
      reminders: [],
    };
  }

  const res = await MealReminderPlugin.syncScheduledReminders({
    enabled: settings.enabled,
    reminders,
  });

  return {
    scheduledCount: res.scheduledCount ?? reminders.length,
    reminders,
  };
}

export async function syncMealRemindersFromDatabase(
  settingsOverride?: MealReminderSettings,
  now: Date = new Date(),
): Promise<MealReminderSyncResult> {
  const settings = normalizeMealReminderSettings(
    settingsOverride ?? loadMealReminderSettings(),
  );

  if (!settings.enabled) {
    if (isNativeAndroid()) {
      await MealReminderPlugin.cancelAllReminders().catch(() => {});
    }
    return { scheduledCount: 0, reminders: [] };
  }

  try {
    const db = await DatabaseService.getInstance().getDatabase();
    const startIso = formatLocalDateIso(now);
    const endIso = addLocalDaysIso(now, DEFAULT_MEAL_REMINDER_HORIZON_DAYS);

    const plannedRes = await db.query(
      `SELECT plan_date, meal_type_id, meal_slot_id, slot, recipe_id, status
       FROM planned_items
       WHERE status = 'planned'
         AND plan_date >= ?
         AND plan_date <= ?
       ORDER BY plan_date ASC`,
      [startIso, endIso],
    );

    const activeSlotsRes = await db.query(
      `SELECT ms.id
       FROM meal_slots ms
       INNER JOIN meal_types mt ON mt.id = ms.meal_type_id
       WHERE mt.archived_at IS NULL
         AND mt.is_active = 1
         AND ms.archived_at IS NULL
         AND ms.is_active = 1`,
    );
    const activeSlotRows = (activeSlotsRes.values ?? []) as Array<{ id: string }>;
    const activeSlotIds =
      activeSlotRows.length > 0 ? new Set(activeSlotRows.map(r => r.id)) : undefined;

    const skipsRes = await db.query(
      `SELECT plan_date, meal_type_id
       FROM meal_day_skips
       WHERE is_skipped = 1
         AND plan_date >= ?
         AND plan_date <= ?`,
      [startIso, endIso],
    );
    const skippedByDate = new Map<string, Set<string>>();
    for (const row of (skipsRes.values ?? []) as Array<{ plan_date: string; meal_type_id: string }>) {
      const set = skippedByDate.get(row.plan_date) ?? new Set<string>();
      set.add(row.meal_type_id);
      skippedByDate.set(row.plan_date, set);
    }

    const entries = (plannedRes.values ?? []) as PlannedMealReminderSource[];
    const recipeIds = [...new Set(entries.map(item => item.recipe_id))];
    const recipeNamesById = new Map<string, string>();

    if (recipeIds.length > 0) {
      const placeholders = recipeIds.map(() => '?').join(', ');
      const recipeRes = await db.query(
        `SELECT id, name FROM recipes WHERE id IN (${placeholders})`,
        recipeIds,
      );

      for (const row of (recipeRes.values ?? []) as Array<{ id: string; name: string }>) {
        recipeNamesById.set(row.id, row.name);
      }
    }

    return await syncMealReminders(entries, recipeNamesById, settings, now, {
      activeSlotIds,
      skippedByDate,
    });
  } catch {
    return { scheduledCount: 0, reminders: [] };
  }
}
