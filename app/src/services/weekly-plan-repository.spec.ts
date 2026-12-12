import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    query: vi.fn(),
    run: vi.fn(),
    beginTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
  },
  getDatabase: vi.fn(),
}));

vi.mock('./database-service', () => ({
  DatabaseService: {
    getInstance: () => ({
      getDatabase: mocks.getDatabase,
    }),
  },
}));

vi.mock('./sync-tracking-service', () => ({
  SyncTrackingService: {
    getInstance: () => ({
      recordWeeklyPlanSnapshot: vi.fn().mockResolvedValue(undefined),
      findPlannedItemIdsForDate: vi.fn().mockResolvedValue([]),
      recordPlannedItemSnapshot: vi.fn().mockResolvedValue(undefined),
      recordPlannedItemDelete: vi.fn().mockResolvedValue(undefined),
    }),
  },
}));

import { MEAL_SLOT_IDS, MEAL_TYPE_IDS } from './meal-config-types';
import { WeeklyPlanRepository } from './weekly-plan-repository';

describe('WeeklyPlanRepository', () => {
  let repository: WeeklyPlanRepository;

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getDatabase.mockResolvedValue(mocks.db);
    mocks.db.query.mockResolvedValue({ values: [] });
    mocks.db.run.mockResolvedValue({ changes: { changes: 1 } });
    mocks.db.beginTransaction.mockResolvedValue(undefined);
    mocks.db.commitTransaction.mockResolvedValue(undefined);
    mocks.db.rollbackTransaction.mockResolvedValue(undefined);

    repository = new WeeklyPlanRepository();
  });

  it('weist ein Datum zurück, das kein Montag ist', async () => {
    await expect(
      repository.getOrCreateWeek('2026-12-04'),
    ).rejects.toThrow('Montag');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('weist ein ungültiges Kalenderdatum zurück', async () => {
    await expect(
      repository.getOrCreateWeek('2026-02-30'),
    ).rejects.toThrow('ungültig');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('legt sieben Tage an und wählt alle vorhandenen Personen je Tag vor', async () => {
    mocks.db.query
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({
        values: [{ id: 'm1' }, { id: 'm2' }],
      });

    const planId = await repository.getOrCreateWeek('2026-11-30');

    expect(planId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(mocks.db.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();

    const dayCalls = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO weekly_plan_days'),
    );
    const attendeeCalls = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO weekly_plan_attendees'),
    );

    expect(dayCalls).toHaveLength(7);
    expect(attendeeCalls).toHaveLength(14);

    expect(dayCalls.map((call: unknown[]) => (call[1] as unknown[])[2])).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('verwendet eine bereits vorhandene Woche erneut', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ id: 'plan-existing' }],
    });

    await expect(
      repository.getOrCreateWeek('2026-11-30'),
    ).resolves.toBe('plan-existing');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('lädt Tage, Teilnehmer und Planeinträge als gemeinsame Woche', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{
          id: 'p1',
          week_start_date: '2026-11-30',
          created_at: 'created',
          updated_at: 'updated',
        }],
      })
      .mockResolvedValueOnce({
        values: [
          { id: 'd1', plan_id: 'p1', plan_date: '2026-11-30' },
          { id: 'd2', plan_id: 'p1', plan_date: '2026-12-01' },
        ],
      })
      .mockResolvedValueOnce({
        values: [
          { plan_day_id: 'd1', member_id: 'm1' },
          { plan_day_id: 'd1', member_id: 'm2' },
        ],
      })
      .mockResolvedValueOnce({
        values: [{
          id: 'i1',
          plan_id: 'p1',
          plan_date: '2026-11-30',
          slot: 'main',
          recipe_id: 'r1',
          servings: 4,
          status: 'cooked',
          completion_type: 'auto_archived',
          created_at: 'created',
          updated_at: 'updated',
        }],
      })
      .mockResolvedValueOnce({
        values: [{ planned_item_id: 'i1', member_id: 'm2' }],
      })
      .mockResolvedValueOnce({
        values: [{
          plan_day_id: 'd1',
          proposal_key: 'B',
        }],
      });

    const result = await repository.getWeek('2026-11-30');

    expect(result?.id).toBe('p1');
    expect(result?.days).toHaveLength(2);
    expect(result?.days[0].attendees).toEqual(['m1', 'm2']);
    expect(result?.days[1].attendees).toEqual([]);
    expect(result?.days[0].planned_items[0].recipe_id).toBe('r1');
    expect(result?.days[0].planned_items[0].status).toBe('cooked');
    expect(result?.days[0].planned_items[0].completion_type)
      .toBe('auto_archived');
    expect(result?.days[0].planned_items[0].attendees).toEqual(['m2']);
    expect(String(mocks.db.query.mock.calls[3][0]))
      .toContain('LEFT JOIN cooking_events');
    expect(result?.days[1].planned_items).toEqual([]);
    expect(result?.days[0].shuffleConfirmedProposalKey).toBe('B');
    expect(result?.days[1].shuffleConfirmedProposalKey).toBeNull();
  });

  it('liefert null, wenn die Woche noch nicht existiert', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(repository.getWeek('2026-11-30')).resolves.toBeNull();
    expect(mocks.db.query).toHaveBeenCalledTimes(1);
  });

  it('ändert nur die Teilnehmer eines bestimmten Tages', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ id: 'day-monday' }],
    });

    await repository.setDayAttendees(
      'p1',
      '2026-11-30',
      ['m1', 'm2', 'm1'],
    );

    expect(mocks.db.run).toHaveBeenCalledTimes(4);
    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'DELETE FROM weekly_plan_attendees',
    );
    expect(mocks.db.run.mock.calls[1][1]).toEqual(
      expect.arrayContaining(['day-monday', 'm1']),
    );
    expect(mocks.db.run.mock.calls[2][1]).toEqual(
      expect.arrayContaining(['day-monday', 'm2']),
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('rollt eine Teilnehmeränderung zurück, wenn der Tag nicht existiert', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await expect(
      repository.setDayAttendees('p1', '2026-11-30', ['m1']),
    ).rejects.toThrow('gehört nicht zu diesem Wochenplan');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('legt einen neuen Planeintrag mit individueller Portionszahl an', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({ values: [] });

    const id = await repository.savePlannedItem(
      'p1',
      '2026-12-01',
      'soup',
      'recipe-1',
      2,
      ['m1', 'm2'],
    );

    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    const insert = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes('INSERT INTO planned_items'),
    );

    expect(insert).toBeDefined();
    expect(insert?.[1]).toEqual([
      id,
      'p1',
      '2026-12-01',
      MEAL_TYPE_IDS.dinner,
      MEAL_SLOT_IDS.dinner_soup,
      'soup',
      'recipe-1',
      2,
      expect.any(String),
      expect.any(String),
    ]);

    const attendeeInserts = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO planned_item_attendees'),
    );
    expect(attendeeInserts).toHaveLength(2);
    expect(attendeeInserts[0][1]).toEqual(
      expect.arrayContaining([id, 'm1']),
    );
    expect(attendeeInserts[1][1]).toEqual(
      expect.arrayContaining([id, 'm2']),
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('aktualisiert statt dupliziert einen aktiven Planeintrag desselben Slots', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'existing-item' }],
      });

    const id = await repository.savePlannedItem(
      'p1',
      '2026-11-30',
      'main',
      'recipe-2',
      5,
    );

    expect(id).toBe('existing-item');
    expect(mocks.db.run.mock.calls.some(
      ([sql]) => String(sql).includes('INSERT INTO planned_items'),
    )).toBe(false);

    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'UPDATE planned_items',
    );
  });

  it('weist eine Portionszahl von null oder kleiner zurück', async () => {
    await expect(
      repository.savePlannedItem('p1', '2026-11-30', 'main', 'r1', 0),
    ).rejects.toThrow('größer als null');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('weist Planeinträge außerhalb der gewählten Woche zurück', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ week_start_date: '2026-11-30' }],
    });

    await expect(
      repository.savePlannedItem('p1', '2026-12-07', 'main', 'r1', 4),
    ).rejects.toThrow('außerhalb dieser Planungswoche');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
  });


  it('speichert drei Gerichte eines Tages in einer gemeinsamen Transaktion', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] })
      .mockResolvedValueOnce({ values: [] });

    const result = await repository.saveDayMenu('p1', '2026-12-01', [
      {
        slot: 'soup',
        recipeId: 'recipe-soup',
        servings: 3,
        memberIds: ['m1', 'm2'],
      },
      {
        slot: 'main',
        recipeId: 'recipe-main',
        servings: 4,
        memberIds: ['m1'],
      },
      {
        slot: 'side',
        recipeId: 'recipe-side',
        servings: 2,
        memberIds: ['m2'],
      },
    ]);

    expect(Object.keys(result)).toEqual(['soup', 'main', 'side']);

    for (const id of Object.values(result)) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    }

    const plannedInserts = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO planned_items'),
    );
    expect(plannedInserts).toHaveLength(3);

    const attendeeInserts = mocks.db.run.mock.calls.filter(
      ([sql]) => String(sql).includes('INSERT INTO planned_item_attendees'),
    );
    expect(attendeeInserts).toHaveLength(4);

    expect(mocks.db.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();

    expect(
      mocks.db.run.mock.calls.every(call => call[2] === false),
    ).toBe(true);
  });

  it('aktualisiert einen aktiven Slot, statt einen zweiten Planeintrag anzulegen', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'existing-main' }],
      });

    const result = await repository.saveDayMenu('p1', '2026-11-30', [
      {
        slot: 'main',
        recipeId: 'new-recipe',
        servings: 5,
        memberIds: ['m1'],
      },
    ]);

    expect(result.main).toBe('existing-main');

    expect(mocks.db.run.mock.calls.some(
      ([sql]) => String(sql).includes('INSERT INTO planned_items'),
    )).toBe(false);

    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'UPDATE planned_items',
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });


  it('speichert die Shuffle-Bestätigung gemeinsam mit den Gerichten', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({ values: [] });

    await repository.saveDayMenu(
      'p1',
      '2026-11-30',
      [{
        slot: 'main',
        recipeId: 'recipe-1',
        servings: 3,
        memberIds: ['m1'],
      }],
      'B',
    );

    const confirmationInsert = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes(
        'INSERT INTO weekly_shuffle_confirmations',
      ),
    );

    expect(confirmationInsert).toBeDefined();
    expect(confirmationInsert?.[1]).toEqual([
      'day-1',
      'B',
      expect.any(String),
    ]);
    expect(confirmationInsert?.[2]).toBe(false);

    expect(mocks.db.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('aktualisiert eine bereits vorhandene Shuffle-Bestätigung für denselben Tag', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'existing-main' }],
      });

    await repository.saveDayMenu(
      'p1',
      '2026-11-30',
      [{
        slot: 'main',
        recipeId: 'recipe-2',
        servings: 4,
        memberIds: ['m1'],
      }],
      'C',
    );

    const confirmationInsert = mocks.db.run.mock.calls.find(
      ([sql]) => String(sql).includes(
        'INSERT INTO weekly_shuffle_confirmations',
      ),
    );

    expect(confirmationInsert).toBeDefined();
    expect(String(confirmationInsert?.[0]))
      .toContain('ON CONFLICT(plan_day_id) DO UPDATE');
    expect(confirmationInsert?.[1]).toEqual([
      'day-1',
      'C',
      expect.any(String),
    ]);

    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('löscht beim bestätigten Überschreiben alte geplante Gerichte des Tages ohne gekochte Einträge zu berühren', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({
        values: [],
      });

    await repository.saveDayMenu(
      'p1',
      '2026-11-30',
      [{
        slot: 'main',
        recipeId: 'recipe-new',
        servings: 4,
        memberIds: [],
      }],
      'B',
      true,
    );

    const deletePlannedCall = mocks.db.run.mock.calls.find(
      ([sql]) =>
        String(sql).includes('DELETE FROM planned_items') &&
        String(sql).includes("status = 'planned'"),
    );

    expect(deletePlannedCall).toBeDefined();
    expect(deletePlannedCall?.[1]).toEqual(['2026-11-30']);
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('weist doppelte Slots zurück, bevor eine Datenbankverbindung geöffnet wird', async () => {
    await expect(
      repository.saveDayMenu('p1', '2026-11-30', [
        {
          slot: 'soup',
          recipeId: 'r1',
          servings: 2,
          memberIds: [],
        },
        {
          slot: 'soup',
          recipeId: 'r2',
          servings: 2,
          memberIds: [],
        },
      ]),
    ).rejects.toThrow('nur einmal');

    expect(mocks.getDatabase).not.toHaveBeenCalled();
  });

  it('rollt zurück, wenn das Datum außerhalb der Planungswoche liegt', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ week_start_date: '2026-11-30' }],
    });

    await expect(
      repository.saveDayMenu('p1', '2026-12-07', [
        {
          slot: 'main',
          recipeId: 'r1',
          servings: 4,
          memberIds: [],
        },
      ]),
    ).rejects.toThrow('außerhalb dieser Planungswoche');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rollt alle Änderungen zurück, wenn ein Schreibvorgang fehlschlägt', async () => {
    mocks.db.query
      .mockResolvedValueOnce({
        values: [{ week_start_date: '2026-11-30' }],
      })
      .mockResolvedValueOnce({
        values: [{ id: 'day-1' }],
      })
      .mockResolvedValueOnce({ values: [] });

    mocks.db.run.mockRejectedValueOnce(
      new Error('Simulierter Schreibfehler'),
    );

    await expect(
      repository.saveDayMenu('p1', '2026-11-30', [
        {
          slot: 'main',
          recipeId: 'r1',
          servings: 4,
          memberIds: [],
        },
      ]),
    ).rejects.toThrow('Simulierter Schreibfehler');

    expect(mocks.db.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.db.commitTransaction).not.toHaveBeenCalled();
  });

  it('entfernt einen Planeintrag und aktualisiert den Wochenzeitstempel', async () => {
    mocks.db.query.mockResolvedValueOnce({
      values: [{ plan_id: 'p1' }],
    });

    await repository.removePlannedItem('i1');

    expect(mocks.db.run).toHaveBeenCalledTimes(2);
    expect(mocks.db.run.mock.calls[0][0]).toContain(
      'DELETE FROM planned_items',
    );
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('entfernt keinen unbekannten Planeintrag', async () => {
    mocks.db.query.mockResolvedValueOnce({ values: [] });

    await repository.removePlannedItem('unknown');

    expect(mocks.db.run).not.toHaveBeenCalled();
    expect(mocks.db.commitTransaction).toHaveBeenCalledTimes(1);
  });
});
