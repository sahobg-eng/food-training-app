import type { DateStr, Routine, Workout } from '../db/types';
import { addDays, weekday } from './dates';

/** The 7 days (Monday first) of the week containing `date`. */
export function weekOf(date: DateStr): DateStr[] {
  const monday = addDays(date, -weekday(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The routine to suggest next: the one after the most recently done routine, in the given
 * order (wrapping round). With no routine done yet (or it was deleted), the first routine.
 * Null when there are no routines.
 *
 * @param routines in display order
 * @param finished finished workouts, newest first
 */
export function nextRoutine(routines: Routine[], finished: Workout[]): Routine | null {
  if (routines.length === 0) return null;
  for (const w of finished) {
    if (!w.routineId) continue;
    const i = routines.findIndex((r) => r.id === w.routineId);
    if (i >= 0) return routines[(i + 1) % routines.length];
  }
  return routines[0];
}
