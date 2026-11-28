import { describe, expect, it } from 'vitest';
import type { Routine, Workout } from '../db/types';
import { nextRoutine, weekOf } from './training';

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
