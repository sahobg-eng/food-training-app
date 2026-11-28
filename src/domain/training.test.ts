import { describe, expect, it } from 'vitest';
import type { Routine, Workout } from '../db/types';
import { nextRoutine, weekConsistency, weekOf } from './training';

const r = (id: string): Routine => ({ id, name: id, exerciseIds: [], createdAt: 0, updatedAt: 0 });
const w = (routineId: string | null): Workout => ({
  id: Math.random().toString(), date: '2026-11-20', startedAt: 0, endedAt: 1, durationSec: 1, routineId, routineName: routineId, exercises: [],
});

describe('weekOf', () => {
  it('gives Monday to Sunday around any day', () => {
    expect(weekOf('2026-11-28')).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    expect(weekOf('2026-11-23')[0]).toBe('2026-11-23'); // a Monday
    expect(weekOf('2026-11-29')[0]).toBe('2026-11-23'); // a Sunday
    expect(weekOf('2026-12-31')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });
});

describe('nextRoutine', () => {
  const routines = [r('Legs'), r('Pull'), r('Push')];
  it('suggests the routine after the last one done, wrapping round', () => {
    expect(nextRoutine(routines, [w('Pull'), w('Legs')])?.id).toBe('Push');
    expect(nextRoutine(routines, [w('Push')])?.id).toBe('Legs');
  });
  it('skips free workouts and deleted routines', () => {
    expect(nextRoutine(routines, [w(null), w('Gone'), w('Legs')])?.id).toBe('Pull');
  });
  it('starts with the first routine, and is null with none', () => {
    expect(nextRoutine(routines, [])?.id).toBe('Legs');
    expect(nextRoutine([], [w('Legs')])).toBeNull();
  });
});

describe('weekConsistency', () => {
  const days = weekOf('2026-11-28'); // Mon 23 .. Sun 29, today = Sat 28
  const base = {
    days,
    today: '2026-11-28',
    workoutDates: new Set(['2026-11-23', '2026-11-25']),
    plannedWeekdays: [0, 2, 4, 5], // Mon Wed Fri Sat
    foodDates: new Set(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-28']),
    protein: new Map<string, { eaten: number; target: number | null }>([
      ['2026-11-23', { eaten: 182, target: 180 }],
      ['2026-11-24', { eaten: 150, target: 180 }],
      ['2026-11-25', { eaten: 179.6, target: 180 }], // rounds to 180: hit
      ['2026-11-27', { eaten: 200, target: 180 }],
      ['2026-11-28', { eaten: 90, target: 180 }], // today, not reached yet
    ]),
  };

  it('counts workouts against planned days, with misses for planned days that passed', () => {
    const { workouts } = weekConsistency(base);
    expect([workouts.done, workouts.of]).toEqual([2, 4]);
    expect(workouts.dots).toEqual(['hit', 'off', 'hit', 'off', 'miss', 'future', 'future']);
  });

  it('counts days with food logged; today joins once logged', () => {
    const { food } = weekConsistency(base);
    expect([food.done, food.of]).toEqual([5, 6]);
    expect(food.dots).toEqual(['hit', 'hit', 'hit', 'miss', 'hit', 'hit', 'future']);
    const morning = weekConsistency({ ...base, foodDates: new Set(['2026-11-23']) });
    expect([morning.food.done, morning.food.of]).toEqual([1, 5]); // today not counted yet
  });

  it('counts protein days reached, today still open, days without a target off', () => {
    const { protein } = weekConsistency({ ...base, protein: new Map([...base.protein, ['2026-11-26', { eaten: 0, target: null }]]) });
    expect([protein.done, protein.of]).toEqual([3, 4]); // today not reached: not counted yet
    expect(protein.dots).toEqual(['hit', 'miss', 'hit', 'off', 'hit', 'future', 'future']);
  });

  it('has no workout goal without a schedule', () => {
    const { workouts } = weekConsistency({ ...base, plannedWeekdays: [] });
    expect(workouts.of).toBeNull();
    expect(workouts.dots).toEqual(['hit', 'off', 'hit', 'off', 'off', 'off', 'future']);
  });
});
