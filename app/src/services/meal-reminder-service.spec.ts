import { describe, expect, it } from 'vitest';
import {
  buildUpcomingMealReminders,
  formatMealReminderTime,
  formatReminderBody,
  parseMealReminderTimeInput,
} from './meal-reminder-service';

describe('meal-reminder-service', () => {
  it('erzeugt keine Erinnerungen, wenn die Funktion deaktiviert ist', () => {
    const reminders = buildUpcomingMealReminders(
      [{ plan_date: '2026-05-10', slot: 'main', recipe_id: 'r1', status: 'planned' }],
      new Map([['r1', 'Lasagne']]),
      { enabled: false, hour: 10, minute: 0 },
      new Date(2026, 4, 10, 8, 0, 0),
    );

    expect(reminders).toEqual([]);
  });

  it('gruppiert geplante Gerichte nach Tag, ignoriert gekochte oder vergangene Zeiten und sortiert nach Slot', () => {
    const now = new Date(2026, 4, 10, 11, 0, 0); // 10. Mai 2026, 11:00 Uhr
    const reminders = buildUpcomingMealReminders(
      [
        // Heute 10:00 ist bereits vorbei -> überspringen
        { plan_date: '2026-05-10', slot: 'main', recipe_id: 'r1', status: 'planned' },
        // Morgen hat Suppe + Hauptgericht (Reihenfolge: Suppe dann Hauptgericht) + Beilage bereits gekocht
        { plan_date: '2026-05-11', slot: 'main', recipe_id: 'r2', status: 'planned' },
        { plan_date: '2026-05-11', slot: 'soup', recipe_id: 'r1', status: 'planned' },
        { plan_date: '2026-05-11', slot: 'side', recipe_id: 'r3', status: 'cooked' },
      ],
      new Map([
        ['r1', 'Linsensuppe'],
        ['r2', 'Käsespätzle'],
        ['r3', 'Blattsalat'],
      ]),
      { enabled: true, hour: 10, minute: 0 },
      now,
      14,
    );

    expect(reminders).toHaveLength(1);
    expect(reminders[0].date).toBe('2026-05-11');
    expect(reminders[0].body).toBe('Heute geplant: Linsensuppe und Käsespätzle.');
    expect(reminders[0].triggerAtMs).toBe(new Date(2026, 4, 11, 10, 0, 0).getTime());
  });

  it('formatiert und parst Uhrzeiten robust', () => {
    expect(formatMealReminderTime({ enabled: true, hour: 8, minute: 5 })).toBe('08:05');
    expect(parseMealReminderTimeInput('09:30')).toEqual({ hour: 9, minute: 30 });
    expect(parseMealReminderTimeInput('ungültig', { enabled: true, hour: 10, minute: 15 })).toEqual({
      hour: 10,
      minute: 15,
    });
    expect(formatReminderBody(['Suppe', 'Pasta', 'Salat', 'Dessert'])).toBe(
      'Heute geplant: Suppe, Pasta und 2 weitere Gerichte.',
    );
  });
});
