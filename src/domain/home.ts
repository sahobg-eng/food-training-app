import type { DateStr } from '../db/types';
import { addDays, parseDateStr } from './dates';
import { weekOf } from './training';

export interface WeekAverage {
  avg: number;
  count: number;
}

export interface WeightTrend {
  thisWeek: WeekAverage | null; // Monday..today
  lastWeek: WeekAverage | null; // the previous Monday..Sunday
  /** thisWeek.avg - lastWeek.avg, when both exist. */
  change: number | null;
}

const average = (vs: number[]): WeekAverage | null =>
  vs.length ? { avg: Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 10) / 10, count: vs.length } : null;

/**
 * This calendar week's average body weight against last week's. Averages smooth out daily
 * water swings, so they are a fairer comparison than one day against another.
 */
export function weightTrend(entries: { date: DateStr; value: number }[], today: DateStr): WeightTrend {
  const week = weekOf(today);
  const prev = weekOf(addDays(week[0], -1));
  const inRange = (from: DateStr, to: DateStr) => entries.filter((e) => e.date >= from && e.date <= to).map((e) => e.value);
  const thisWeek = average(inRange(week[0], today));
  const lastWeek = average(inRange(prev[0], prev[6]));
  const change = thisWeek && lastWeek ? Math.round((thisWeek.avg - lastWeek.avg) * 10) / 10 : null;
  return { thisWeek, lastWeek, change };
}

export type ReminderKind = 'backup' | 'weight' | 'food';

export interface Reminder {
  kind: ReminderKind;
  text: string;
}

export const WEIGHT_REMINDER_DAYS = 7;
export const BACKUP_REMINDER_DAYS = 7;
const DAY = 86_400_000;

const daysBetween = (from: DateStr, to: DateStr) =>
  Math.round((parseDateStr(to).getTime() - parseDateStr(from).getTime()) / DAY);

export interface ReminderInput {
  today: DateStr;
  now: number;
  hasTrainingData: boolean;
  lastExportAt: number | null;
  /** Null when body weight has never been logged. */
  lastWeightDate: DateStr | null;
  /** Whether body weight has ever been logged, or the user otherwise tracks weight. */
  tracksWeight: boolean;
  foodYesterday: boolean;
  /** Any food logged in the two weeks before yesterday: the user is tracking food. */
  tracksFood: boolean;
}

/** Reminders for the home page, most important first. Each appears only when it applies. */
export function homeReminders(r: ReminderInput): Reminder[] {
  const out: Reminder[] = [];
  if (r.hasTrainingData || r.tracksWeight || r.tracksFood) {
    const days = r.lastExportAt === null ? null : Math.floor((r.now - r.lastExportAt) / DAY);
    if (days === null) out.push({ kind: 'backup', text: 'No backup yet. Your data is only on this phone.' });
    else if (days >= BACKUP_REMINDER_DAYS)
      out.push({ kind: 'backup', text: `Last backup ${days} days ago. Your data is only on this phone.` });
  }
  if (r.tracksWeight) {
    const since = r.lastWeightDate === null ? null : daysBetween(r.lastWeightDate, r.today);
    if (since === null || since >= WEIGHT_REMINDER_DAYS)
      out.push({ kind: 'weight', text: since === null ? 'No weight logged yet.' : `No weight logged in ${since} days.` });
  }
  if (r.tracksFood && !r.foodYesterday) out.push({ kind: 'food', text: 'Nothing logged for yesterday.' });
  return out;
}
