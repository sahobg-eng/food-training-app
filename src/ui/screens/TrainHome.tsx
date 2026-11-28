import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { getLastExportAt } from '../../db/backup';
import { listExercises } from '../../db/exercises';
import { getMacroSettings } from '../../db/macros';
import { listRoutines } from '../../db/routines';
import type { DateStr, Routine, Workout } from '../../db/types';
import { getActiveWorkout, listFinishedWorkouts, startWorkout, type WorkoutSummary } from '../../db/workouts';
import { toDateStr, weekday } from '../../domain/dates';
import { formatDay, formatDuration } from '../../domain/format';
import { versionFor, WEEKDAY_LABELS } from '../../domain/macros';
import { nextRoutine, weekOf } from '../../domain/training';
import { navigate } from '../../router';
import { ChecklistIcon, DumbbellIcon, PlayIcon } from '../components/Icons';
import { ScreenHeader } from '../components/ScreenHeader';
import { Timer } from '../components/Timer';
import { WorkoutCalendar } from '../components/WorkoutCalendar';
import { errorMessage } from '../errors';

const BACKUP_NUDGE_DAYS = 7;
const MONTH_KEY = 'train.monthOpen';

interface HomeData {
  exerciseCount: number;
  routines: Routine[];
  active: Workout | null;
  finished: WorkoutSummary[]; // newest first
  plannedWeekdays: number[]; // from the weekly schedule (Food → Goals), Monday = 0
  lastExport: number | null;
}

async function loadHome(): Promise<HomeData> {
  const today = toDateStr();
  const [exercises, routines, active, finished, settings, lastExport] = await Promise.all([
    listExercises(),
    listRoutines(),
    getActiveWorkout(),
    listFinishedWorkouts(),
    getMacroSettings(),
    getLastExportAt(),
  ]);
  return {
    exerciseCount: exercises.length,
    routines,
    active: active ?? null,
    finished,
    plannedWeekdays: versionFor(settings.schedules, today)?.workoutWeekdays ?? [],
    lastExport,
  };
}

export function TrainHome() {
  const [data, setData] = useState<HomeData | null>(null);
  useEffect(() => void loadHome().then(setData), []);

  return (
    <section class="train-home">
      <ScreenHeader title="Train" />
      {data && (
        <>
          <BackupNudge lastExport={data.lastExport} hasData={data.finished.length > 0} />
          {data.exerciseCount === 0 && data.finished.length === 0 && !data.active && <GettingStarted />}
          <HeroCard data={data} />
          <WeekCard data={data} />
          {data.finished[0] && <LastWorkout summary={data.finished[0]} />}
          <nav class="shortcuts" aria-label="Training library">
            <Shortcut href="#/train/routines" label="Routines" count={data.routines.length} unit="routine" tone="routines">
              <ChecklistIcon size={28} />
            </Shortcut>
            <Shortcut href="#/train/exercises" label="Exercises" count={data.exerciseCount} unit="exercise" tone="exercises">
              <DumbbellIcon size={28} />
            </Shortcut>
          </nav>
        </>
      )}
    </section>
  );
}

/** The main action: resume the running workout, or start the suggested next routine. */
function HeroCard({ data }: { data: HomeData }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (data.active)
    return (
      <a class="hero hero-live" href={`#/train/workout/${data.active.id}`}>
        <span class="hero-kicker">Workout in progress</span>
        <span class="hero-title">{data.active.routineName ?? 'Empty workout'}</span>
        <span class="hero-row">
          <Timer startedAt={data.active.startedAt} />
          <span class="hero-btn">Resume ›</span>
        </span>
      </a>
    );

  const next = nextRoutine(data.routines, data.finished.map((s) => s.workout));
  const lastDone = next && data.finished.find((s) => s.workout.routineId === next.id)?.workout;

  async function start() {
    if (busy || !next) return;
    setBusy(true);
    try {
      const w = await startWorkout(next.id);
      navigate(`/train/workout/${w.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div class="hero">
      {next ? (
        <>
          <span class="hero-kicker">Next up</span>
          <span class="hero-title">{next.name}</span>
          <span class="hero-meta">
            {next.exerciseIds.length} {next.exerciseIds.length === 1 ? 'exercise' : 'exercises'}
            {' · '}
            {lastDone ? `last done ${formatDay(lastDone.date)}` : 'not done yet'}
          </span>
          <button type="button" class="hero-btn primary" disabled={busy} onClick={start}>
            <PlayIcon size={22} /> Start {next.name}
          </button>
          <a class="hero-alt" href="#/train/start">
            Other workout ›
          </a>
        </>
      ) : (
        <>
          <span class="hero-kicker">Ready to train?</span>
          <span class="hero-title">Start a workout</span>
          <span class="hero-meta">Start empty, or create a routine to get a suggestion here.</span>
          <a class="hero-btn primary" href="#/train/start">
            <PlayIcon size={22} /> Start workout
          </a>
        </>
      )}
      {error && <p class="error">{error}</p>}
    </div>
  );
}

/** This week's progress against the weekly schedule, a Mon–Sun strip, and the month on request. */
function WeekCard({ data }: { data: HomeData }) {
  const today = toDateStr();
  const days = weekOf(today);
  const byDate = new Map<DateStr, Workout[]>();
  for (const { workout } of data.finished)
    if (workout.date >= days[0] && workout.date <= days[6]) byDate.set(workout.date, [...(byDate.get(workout.date) ?? []), workout]);
  const done = [...byDate.values()].reduce((n, ws) => n + ws.length, 0);
  const target = data.plannedWeekdays.length;
  const [selected, setSelected] = useState<DateStr | null>(null);
  const [monthOpen, setMonthOpen] = useState(() => {
    try {
      return localStorage.getItem(MONTH_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleMonth = () =>
    setMonthOpen((open) => {
      try {
        localStorage.setItem(MONTH_KEY, open ? '0' : '1');
      } catch {
        // storage unavailable: just don't remember it
      }
      return !open;
    });

  function onDay(d: DateStr) {
    const ws = byDate.get(d);
    if (!ws) return;
    if (ws.length === 1) navigate(`/train/workout/${ws[0].id}`);
    else setSelected(selected === d ? null : d);
  }

  return (
    <section class="card week-card" aria-label="This week">
      <div class="row week-head">
        <strong class="grow">This week</strong>
        <span class="week-count">
          {target > 0 ? (
            <>
              <strong>{done}</strong> of {target} workouts
            </>
          ) : (
            <>
              <strong>{done}</strong> {done === 1 ? 'workout' : 'workouts'}
            </>
          )}
        </span>
      </div>
      {target > 0 && (
        <div class="bar week-bar" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={done}>
          <div class={done >= target ? 'fill done' : 'fill'} style={{ width: `${Math.min(100, (done / target) * 100)}%` }} />
        </div>
      )}

      <div class="week-strip">
        {days.map((d, i) => {
          const ws = byDate.get(d);
          const planned = data.plannedWeekdays.includes(weekday(d));
          const cls = ['wk-day', ws && 'has', planned && 'planned', d === today && 'today', d > today && 'future', d === selected && 'sel']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={d}
              type="button"
              class={cls}
              disabled={!ws}
              aria-label={`${formatDay(d)}${ws ? `, ${ws.length} ${ws.length === 1 ? 'workout' : 'workouts'}` : planned ? ', planned' : ''}`}
              onClick={() => onDay(d)}
            >
              <span class="wk-label">{WEEKDAY_LABELS[i][0]}</span>
              <span class="wk-num">{Number(d.slice(8))}</span>
              <span class="wk-mark" aria-hidden="true">
                {ws ? '✓' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <ul class="list cal-list">
          {(byDate.get(selected) ?? []).map((w) => (
            <li key={w.id}>
              <a class="list-item history-item" href={`#/train/workout/${w.id}`}>
                <strong>{w.routineName ?? 'Workout'}</strong>
                <span class="muted small">{formatDuration(w.durationSec ?? 0)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      {target === 0 && (
        <p class="muted small week-hint">
          Set your training days in <a href="#/food/goals">Food → Goals</a> to get a weekly target.
        </p>
      )}

      <button type="button" class="link month-toggle" aria-expanded={monthOpen} onClick={toggleMonth}>
        {monthOpen ? 'Hide month ⌃' : 'Month view ⌄'}
      </button>
      {monthOpen && <WorkoutCalendar />}
    </section>
  );
}

function LastWorkout({ summary }: { summary: WorkoutSummary }) {
  const w = summary.workout;
  return (
    <a class="card last-workout" href={`#/train/workout/${w.id}`}>
      <span class="muted small">Last workout</span>
      <span class="row">
        <strong class="grow">{w.routineName ?? 'Workout'}</strong>
        <span class="chev" aria-hidden="true">
          ›
        </span>
      </span>
      <span class="muted small">
        {formatDay(w.date)} · {formatDuration(w.durationSec ?? 0)} · {summary.setCount} {summary.setCount === 1 ? 'set' : 'sets'}
      </span>
    </a>
  );
}

function GettingStarted() {
  return (
    <div class="card getting-started">
      <strong>Getting started</strong>
      <ol>
        <li>
          Add the <a href="#/train/exercises">exercises</a> you train.
        </li>
        <li>
          Optionally group them into <a href="#/train/routines">routines</a>, e.g. "Push day".
        </li>
        <li>Start a workout and log your sets.</li>
      </ol>
      <p class="muted small">
        Body measurements and food are on the other tabs. Everything stays on this phone, so back up from Settings now
        and then.
      </p>
    </div>
  );
}

/** Reminds to export once there is training data and no backup in the last week. */
function BackupNudge({ lastExport, hasData }: { lastExport: number | null; hasData: boolean }) {
  if (!hasData) return null;
  const days = lastExport === null ? null : Math.floor((Date.now() - lastExport) / 86_400_000);
  if (days !== null && days < BACKUP_NUDGE_DAYS) return null;
  return (
    <a class="nudge" href="#/settings">
      <span class="grow">{days === null ? 'No backup yet.' : `Last backup ${days} days ago.`} Your data is only on this phone.</span>
      <strong>Back up ›</strong>
    </a>
  );
}

function Shortcut(props: {
  href: string;
  label: string;
  count: number;
  unit: string;
  tone: 'routines' | 'exercises';
  children: ComponentChildren;
}) {
  return (
    <a class={`shortcut tile-${props.tone}`} href={props.href}>
      <span class="shortcut-icon">{props.children}</span>
      <span class="shortcut-text">
        <strong>{props.label}</strong>
        <span class="muted small">
          {props.count} {props.count === 1 ? props.unit : `${props.unit}s`}
        </span>
      </span>
    </a>
  );
}
