import type { DurationValue } from './types';

/**
 * Parst ISO-8601-Dauern (z. B. "PT1H30M", "P1DT2H", "PT45M") sowie
 * verbreitete deutsche und englische Freitextangaben ("1 Std. 15 Min.", "45 minutes").
 */
export function parseDurationValue(input: unknown): DurationValue | undefined {
  if (typeof input === 'number' && Number.isFinite(input) && input >= 0) {
    return { minutes: Math.round(input), raw: String(input) };
  }
  if (typeof input !== 'string') return undefined;
  const raw = input.trim();
  if (!raw) return undefined;

  // ISO-8601 Duration (inkl. großzügiger Behandlung von fehlenden Sekunden/Tagen)
  const isoMatch = raw.match(
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i,
  );
  if (isoMatch && (isoMatch[1] || isoMatch[2] || isoMatch[3] || isoMatch[4])) {
    const days = Number(isoMatch[1] ?? 0);
    const hours = Number(isoMatch[2] ?? 0);
    const mins = Number(isoMatch[3] ?? 0);
    const secs = Number(isoMatch[4] ?? 0);
    const totalMinutes = Math.round(days * 1440 + hours * 60 + mins + secs / 60);
    return { minutes: totalMinutes, raw };
  }

  // Reine Zahl als Minuten interpretieren
  if (/^\d+(?:[.,]\d+)?$/.test(raw)) {
    const val = Number(raw.replace(',', '.'));
    if (Number.isFinite(val) && val >= 0) {
      return { minutes: Math.round(val), raw };
    }
  }

  // Freitext DE/EN: z. B. "1 Std. 30 Min.", "1 hour 15 mins", "2 h 10 m", "45 min"
  let totalMinutes = 0;
  let matched = false;

  const dayRe = /(\d+(?:[.,]\d+)?)\s*(?:tage?|d|days?)\b/gi;
  const hourRe = /(\d+(?:[.,]\d+)?)\s*(?:stunden?|std\.?|hours?|hrs?|hr|h)\b/gi;
  const minRe = /(\d+(?:[.,]\d+)?)\s*(?:minuten?|min\.?|minutes?|mins?|m)\b/gi;
  const secRe = /(\d+(?:[.,]\d+)?)\s*(?:sekunden?|sek\.?|seconds?|secs?|s)\b/gi;

  for (const m of raw.matchAll(dayRe)) {
    totalMinutes += Number(m[1].replace(',', '.')) * 1440;
    matched = true;
  }
  for (const m of raw.matchAll(hourRe)) {
    totalMinutes += Number(m[1].replace(',', '.')) * 60;
    matched = true;
  }
  for (const m of raw.matchAll(minRe)) {
    totalMinutes += Number(m[1].replace(',', '.'));
    matched = true;
  }
  for (const m of raw.matchAll(secRe)) {
    totalMinutes += Number(m[1].replace(',', '.')) / 60;
    matched = true;
  }

  if (matched) {
    return { minutes: Math.round(totalMinutes), raw };
  }

  return { raw };
}

export function formatIsoDuration(duration?: DurationValue): string | undefined {
  if (!duration) return undefined;
  if (duration.minutes !== undefined && Number.isFinite(duration.minutes) && duration.minutes > 0) {
    const total = Math.round(duration.minutes);
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    if (hours > 0 && mins > 0) return `PT${hours}H${mins}M`;
    if (hours > 0) return `PT${hours}H`;
    return `PT${mins}M`;
  }
  if (duration.raw && /^P/i.test(duration.raw.trim())) {
    return duration.raw.trim();
  }
  return undefined;
}

export function parseServingsValue(input: unknown): { servings?: number; text?: string } | undefined {
  if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
    return { servings: input, text: String(input) };
  }
  if (Array.isArray(input) && input.length > 0) {
    return parseServingsValue(input[0]);
  }
  if (typeof input !== 'string') return undefined;
  const text = input.trim();
  if (!text) return undefined;
  const numMatch = text.match(/(\d+(?:[.,]\d+)?)/);
  if (numMatch) {
    const parsed = Number(numMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      return { servings: parsed, text };
    }
  }
  return { text };
}
