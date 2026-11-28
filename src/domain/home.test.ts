import { describe, expect, it } from 'vitest';
import { homeReminders, weightTrend, type ReminderInput } from './home';

describe('weightTrend', () => {
  const today = '2026-11-28'; // Saturday; week = Mon 23 .. Sun 29, last week = 16 .. 22
  it('compares this week’s average with last week’s', () => {
    const t = weightTrend(
      [
        { date: '2026-11-16', value: 83 },
        { date: '2026-11-19', value: 82.6 },
        { date: '2026-11-22', value: 82.5 },
        { date: '2026-11-24', value: 82.4 },
        { date: '2026-11-27', value: 82.0 },
        { date: '2026-11-15', value: 90 }, // two weeks ago: ignored
      ],
      today,
    );
    expect(t.lastWeek).toEqual({ avg: 82.7, count: 3 });
    expect(t.thisWeek).toEqual({ avg: 82.2, count: 2 });
    expect(t.change).toBe(-0.5);
  });
  it('has no change when a week has no weigh-ins', () => {
    expect(weightTrend([{ date: '2026-11-20', value: 82 }], today)).toEqual({
      thisWeek: null,
      lastWeek: { avg: 82, count: 1 },
      change: null,
    });
    expect(weightTrend([], today)).toEqual({ thisWeek: null, lastWeek: null, change: null });
  });
});

describe('homeReminders', () => {
  const now = new Date(2026, 10, 28, 9).getTime();
  const base: ReminderInput = {
    today: '2026-11-28',
    now,
    hasTrainingData: true,
    lastExportAt: now - 2 * 86_400_000,
    lastWeightDate: '2026-11-26',
    tracksWeight: true,
    foodYesterday: true,
    tracksFood: true,
  };
  const kinds = (r: Partial<ReminderInput>) => homeReminders({ ...base, ...r }).map((x) => x.kind);

  it('shows nothing when everything is up to date', () => {
    expect(homeReminders(base)).toEqual([]);
  });
  it('reminds about a backup once there is data', () => {
    expect(homeReminders({ ...base, lastExportAt: null })[0].text).toBe('No backup yet. Your data is only on this phone.');
    expect(homeReminders({ ...base, lastExportAt: now - 8 * 86_400_000 })[0].text).toBe('Last backup 8 days ago. Your data is only on this phone.');
    expect(kinds({ lastExportAt: null, hasTrainingData: false, tracksWeight: false, tracksFood: false })).toEqual([]);
  });
  it('reminds about weight after 7 days without a weigh-in', () => {
    expect(kinds({ lastWeightDate: '2026-11-22' })).toEqual([]); // 6 days
    expect(homeReminders({ ...base, lastWeightDate: '2026-11-21' })).toEqual([{ kind: 'weight', text: 'No weight logged in 7 days.' }]);
    expect(kinds({ lastWeightDate: null, tracksWeight: false })).toEqual([]);
  });
  it('reminds about yesterday’s food only for someone who logs food', () => {
    expect(kinds({ foodYesterday: false })).toEqual(['food']);
    expect(kinds({ foodYesterday: false, tracksFood: false })).toEqual([]);
  });
  it('orders backup, weight, food', () => {
    expect(kinds({ lastExportAt: null, lastWeightDate: '2026-11-01', foodYesterday: false })).toEqual(['backup', 'weight', 'food']);
  });
});
