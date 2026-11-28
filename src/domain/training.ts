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

export type DotState = 'hit' | 'miss' | 'off' | 'future';

export interface ConsistencyRow {
  done: number;
  /** What counts as the goal so far; null when there is none (e.g. no schedule). */
  of: number | null;
  /** One per day Monday..Sunday: hit, missed, not applicable (off), or still to come. */
  dots: DotState[];
}

export interface WeekInput {
  days: DateStr[]; // Monday..Sunday
  today: DateStr;
  workoutDates: Set<DateStr>; // days with a finished workout
  plannedWeekdays: number[]; // Monday = 0
  foodDates: Set<DateStr>; // days with at least one food entry
  protein: Map<DateStr, { eaten: number; target: number | null }>;
}

/**
 * This week's consistency for the home page.
 * - Workouts: count of training days done, against the planned days for the whole week.
 *   A planned day that has passed without a workout is a miss; unplanned days without one are off.
 * - Food logged: days with any food entry, out of the days that have passed. Today joins the
 *   count once something is logged, so the numbers don't drop every morning.
 * - Protein: days whose protein reached that day's target, out of the past days that had one,
 *   plus today once reached. Until then today is still to come, not a miss.
 */
export function weekConsistency(w: WeekInput): { workouts: ConsistencyRow; food: ConsistencyRow; protein: ConsistencyRow } {
  const past = (d: DateStr) => d < w.today;
  const soFar = w.days.filter((d) => d <= w.today);

  const workouts: ConsistencyRow = {
    done: w.days.filter((d) => w.workoutDates.has(d)).length,
    of: w.plannedWeekdays.length || null,
    dots: w.days.map((d, i) => {
      if (w.workoutDates.has(d)) return 'hit';
      if (d > w.today || (d === w.today && w.plannedWeekdays.includes(i))) return 'future';
      return w.plannedWeekdays.includes(i) ? 'miss' : 'off';
    }),
  };

  const todayCounts = (hit: boolean) => (hit ? 1 : 0);
  const food: ConsistencyRow = {
    done: soFar.filter((d) => w.foodDates.has(d)).length,
    of: soFar.filter(past).length + todayCounts(w.foodDates.has(w.today)),
    dots: w.days.map((d) => (w.foodDates.has(d) ? 'hit' : past(d) ? 'miss' : 'future')),
  };

  const reached = (d: DateStr) => {
    const p = w.protein.get(d);
    return !!p && p.target !== null && Math.round(p.eaten) >= Math.round(p.target);
  };
  const hasTarget = (d: DateStr) => w.protein.get(d)?.target != null;
  const protein: ConsistencyRow = {
    done: soFar.filter(reached).length,
    of: soFar.filter((d) => past(d) && hasTarget(d)).length + todayCounts(reached(w.today)) || null,
    dots: w.days.map((d) => {
      if (d > w.today) return 'future';
      if (!hasTarget(d)) return 'off';
      if (reached(d)) return 'hit';
      return d === w.today ? 'future' : 'miss';
    }),
  };

  return { workouts, food, protein };
}
