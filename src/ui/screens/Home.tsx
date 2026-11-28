import { useEffect, useRef, useState } from 'preact/hooks';
import { getLastExportAt } from '../../db/backup';
import { entriesBetween, entriesForDate } from '../../db/foods';
import { getDayPlan, getMacroSettings, setDayType, type DayPlan } from '../../db/macros';
import { entriesOn, latestValues, listEntries, listMeasurementTypes, logMeasurements, type LatestValue } from '../../db/measurements';
import { listRoutines } from '../../db/routines';
import type { DateStr, MeasurementEntry, MeasurementType, Routine, Workout } from '../../db/types';
import { getActiveWorkout, listFinishedWorkouts, startWorkout, type WorkoutSummary } from '../../db/workouts';
import { addDays, toDateStr } from '../../domain/dates';
import { homeReminders, weightTrend, type Reminder, type WeightTrend } from '../../domain/home';
import { sumMacros, type Macros } from '../../domain/food';
import { formatChange, formatDay, formatDuration, formatKg } from '../../domain/format';
import { versionFor, WEEKDAY_LABELS } from '../../domain/macros';
import { nextRoutine, weekConsistency, weekOf, type ConsistencyRow } from '../../domain/training';
import { navigate } from '../../router';
import { GearIcon, PlayIcon } from '../components/Icons';
import { Timer } from '../components/Timer';
import { errorMessage } from '../errors';

interface HomeData {
  today: DateStr;
  plan: DayPlan;
  eaten: Macros;
  active: Workout | null;
  routines: Routine[];
  finished: WorkoutSummary[]; // newest first
  bodyWeight: MeasurementType | null;
  lastWeight: MeasurementEntry | null;
  weightToday: MeasurementEntry | null;
  week: ReturnType<typeof weekConsistency>;
  days: DateStr[];
  trend: WeightTrend;
  /** Other active measurement types with at least one entry, and their latest values. */
  others: { type: MeasurementType; latest: LatestValue }[];
  reminders: Reminder[];
}

async function loadHome(): Promise<HomeData> {
  const today = toDateStr();
  const days = weekOf(today);
  const [plan, todayEntries, weekEntries, active, routines, finished, settings, types, latest, onToday, lastExport] =
    await Promise.all([
      getDayPlan(today),
      entriesForDate(today),
      entriesBetween(days[0], days[6]),
      getActiveWorkout(),
      listRoutines(),
      listFinishedWorkouts(),
      getMacroSettings(),
      listMeasurementTypes({ includeArchived: true }),
      latestValues(),
      entriesOn(today),
      getLastExportAt(),
    ]);
  const yesterday = addDays(today, -1);
  const bodyWeight = types.find((t) => t.isDefault) ?? null;
  const [plans, weights, foodYesterday, foodBefore] = await Promise.all([
    Promise.all(days.filter((d) => d <= today).map((d) => getDayPlan(d))),
    bodyWeight ? listEntries(bodyWeight.id) : Promise.resolve([]),
    entriesForDate(yesterday),
    entriesBetween(addDays(yesterday, -14), addDays(yesterday, -1)),
  ]);

  const foodByDate = new Map<DateStr, Macros[]>();
  for (const e of weekEntries) foodByDate.set(e.date, [...(foodByDate.get(e.date) ?? []), e]);
  const lastWeight = bodyWeight ? (latest.get(bodyWeight.id)?.latest ?? null) : null;

  return {
    today,
    plan,
    eaten: sumMacros(todayEntries),
    active: active ?? null,
    routines,
    finished,
    bodyWeight,
    lastWeight,
    weightToday: bodyWeight ? (onToday.get(bodyWeight.id) ?? null) : null,
    days,
    trend: weightTrend(weights, today),
    others: types
      .filter((t) => !t.isDefault && !t.archived && latest.has(t.id))
      .map((t) => ({ type: t, latest: latest.get(t.id)! })),
    reminders: homeReminders({
      today,
      now: Date.now(),
      hasTrainingData: finished.length > 0,
      lastExportAt: lastExport,
      lastWeightDate: lastWeight?.date ?? null,
      tracksWeight: lastWeight !== null,
      foodYesterday: foodYesterday.length > 0,
      tracksFood: foodBefore.length > 0 || foodYesterday.length > 0,
    }),
    week: weekConsistency({
      days,
      today,
      workoutDates: new Set(finished.map((s) => s.workout.date).filter((d) => d >= days[0] && d <= days[6])),
      plannedWeekdays: versionFor(settings.schedules, today)?.workoutWeekdays ?? [],
      foodDates: new Set(foodByDate.keys()),
      protein: new Map(
        plans.map((p) => [p.date, { eaten: sumMacros(foodByDate.get(p.date) ?? []).proteinG, target: p.target?.proteinG ?? null }]),
      ),
    }),
  };
}

export function Home() {
  const [data, setData] = useState<HomeData | null>(null);
  // The weight box can be opened from its quick action or from the weight reminder.
  const [weightOpen, setWeightOpen] = useState(false);
  const reload = () => loadHome().then(setData);
  useEffect(() => void reload(), []);

  return (
    <section class="home">
      <header class="home-head">
        <div class="grow">
          <h1>Today</h1>
          {data && <span class="muted">{formatDay(data.today)}</span>}
        </div>
        <a class="icon-btn gear" href="#/settings" aria-label="Settings">
          <GearIcon />
        </a>
      </header>
      {data && (
        <>
          <Reminders data={data} onWeight={() => setWeightOpen(true)} />
          <TodayCard data={data} onChange={reload} />
          <QuickActions data={data} onChange={reload} weightOpen={weightOpen} setWeightOpen={setWeightOpen} />
          <WeekCard data={data} />
          <BodyCard data={data} />
        </>
      )}
    </section>
  );
}

/** Day type, food left today, and what to do about training today. */
function TodayCard({ data, onChange }: { data: HomeData; onChange: () => void }) {
  const { plan, eaten } = data;
  const t = plan.target;
  const kcalLeft = t ? Math.round(t.kcal) - Math.round(eaten.kcal) : null;

  async function switchType() {
    await setDayType(data.today, plan.dayType === 'workout' ? 'rest' : 'workout');
    onChange();
  }

  return (
    <section class="card today-card" aria-label="Today">
      <div class="row">
        <span class={`day-pill ${plan.dayType}`}>{plan.dayType === 'workout' ? 'Workout day' : 'Rest day'}</span>
        {plan.isOverride && <span class="muted small">switched</span>}
        <span class="grow" />
        <button type="button" class="link small switch-link" onClick={switchType}>
          Make it a {plan.dayType === 'workout' ? 'rest' : 'workout'} day
        </button>
      </div>

      <a class="kcal-block" href="#/food">
        {kcalLeft === null ? (
          <>
            <span class="kcal-big">{Math.round(eaten.kcal)}</span>
            <span class="muted">kcal eaten · no target set</span>
          </>
        ) : kcalLeft >= 0 ? (
          <>
            <span class="kcal-big">{kcalLeft}</span>
            <span class="muted">
              kcal left of {Math.round(t!.kcal)} · {Math.round(eaten.kcal)} eaten
            </span>
          </>
        ) : (
          <>
            <span class="kcal-big over-text">{-kcalLeft}</span>
            <span class="muted">kcal over {Math.round(t!.kcal)}</span>
          </>
        )}
      </a>

      {t ? (
        <div class="macro-bars">
          <MacroBar label="Protein" eaten={eaten.proteinG} target={t.proteinG} strong />
          <MacroBar label="Carbs" eaten={eaten.carbsG} target={t.carbsG} />
          <MacroBar label="Fat" eaten={eaten.fatG} target={t.fatG} />
        </div>
      ) : (
        <p class="muted small">
          <a href="#/food/goals">Set your goals</a> to see what's left today.
        </p>
      )}

      <WorkoutStatus data={data} />
    </section>
  );
}

function MacroBar({ label, eaten, target, strong }: { label: string; eaten: number; target: number; strong?: boolean }) {
  const e = Math.round(eaten);
  const g = Math.round(target);
  const over = e > g;
  return (
    <div class={strong ? 'mbar strong' : 'mbar'}>
      <div class="row">
        <span class="grow">{label}</span>
        <span class="small">
          <strong>{e}</strong>
          <span class="muted"> / {g} g</span>
        </span>
      </div>
      <div class="bar">
        <div class={over ? 'fill over' : 'fill'} style={{ width: `${g ? Math.min(100, (e / g) * 100) : 0}%` }} />
      </div>
    </div>
  );
}

/** Resume, done today, next routine on a workout day, or rest. */
function WorkoutStatus({ data }: { data: HomeData }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (data.active)
    return (
      <a class="wo-status live" href={`#/train/workout/${data.active.id}`}>
        <span class="grow">
          <span class="wo-kicker">In progress</span>
          <strong>{data.active.routineName ?? 'Workout'}</strong>
        </span>
        <Timer startedAt={data.active.startedAt} />
        <span class="wo-go">Resume ›</span>
      </a>
    );

  const doneToday = data.finished.filter((s) => s.workout.date === data.today);
  if (doneToday.length)
    return (
      <a class="wo-status done" href={`#/train/workout/${doneToday[0].workout.id}`}>
        <span class="wo-check" aria-hidden="true">
          ✓
        </span>
        <span class="grow">
          <span class="wo-kicker">Done today</span>
          <strong>
            {doneToday.map((s) => s.workout.routineName ?? 'Workout').join(' + ')} ·{' '}
            {formatDuration(doneToday.reduce((n, s) => n + (s.workout.durationSec ?? 0), 0))}
          </strong>
        </span>
        <span class="chev">›</span>
      </a>
    );

  const next = nextRoutine(data.routines, data.finished.map((s) => s.workout));

  async function start() {
    if (busy || !next) return;
    setBusy(true);
    try {
      navigate(`/train/workout/${(await startWorkout(next.id)).id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (data.plan.dayType === 'rest')
    return (
      <div class="wo-status rest">
        <span class="grow">
          <span class="wo-kicker">Rest day</span>
          <strong>Recover well</strong>
        </span>
        <a class="small" href="#/train/start">
          Train anyway ›
        </a>
      </div>
    );

  return (
    <div class="wo-status next">
      <span class="grow">
        <span class="wo-kicker">Next up</span>
        <strong>{next?.name ?? 'A workout'}</strong>
      </span>
      {next ? (
        <button type="button" class="primary wo-go-btn" disabled={busy} onClick={start}>
          <PlayIcon size={18} /> Start
        </button>
      ) : (
        <a class="primary-link wo-go-btn" href="#/train/start">
          Start
        </a>
      )}
      {error && <p class="error">{error}</p>}
    </div>
  );
}

/** + Food, one-tap weight, Start workout. */
function QuickActions(props: {
  data: HomeData;
  onChange: () => void;
  weightOpen: boolean;
  setWeightOpen: (open: boolean) => void;
}) {
  const { data, onChange } = props;
  return (
    <section class="quick" aria-label="Quick actions">
      <a class="quick-btn" href={`#/food/add/${data.today}`}>
        <span class="quick-ico">+</span>
        <span>Food</span>
      </a>
      <WeightQuick data={data} onChange={onChange} editing={props.weightOpen} setEditing={props.setWeightOpen} />
      <a class="quick-btn" href={data.active ? `#/train/workout/${data.active.id}` : '#/train/start'}>
        <span class="quick-ico">
          <PlayIcon size={18} />
        </span>
        <span>{data.active ? 'Resume' : 'Workout'}</span>
      </a>
    </section>
  );
}

/** Today's body weight in one tap: prefilled with the last value. */
function WeightQuick(props: {
  data: HomeData;
  onChange: () => void;
  editing: boolean;
  setEditing: (open: boolean) => void;
}) {
  const { data, onChange, editing, setEditing } = props;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const type = data.bodyWeight;

  useEffect(() => {
    if (!editing) return;
    // Prefill when opened (from the button or the reminder), then focus with the text selected.
    const v = data.weightToday ?? data.lastWeight;
    setValue(v ? formatKg(v.value) : '');
    setError(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }, [editing]);

  if (!type) return null;

  const open = () => setEditing(true);

  async function save(ev: Event) {
    ev.preventDefault();
    try {
      await logMeasurements(data.today, [{ typeId: type!.id, value }]);
      setEditing(false);
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (editing)
    return (
      <form class="quick-btn weight-form" onSubmit={save}>
        <div class="row">
          <input
            ref={input}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            aria-label="Body weight today in kg"
            value={value}
            onInput={(e) => {
              setValue(e.currentTarget.value);
              setError(null);
            }}
          />
          <span class="muted small">kg</span>
        </div>
        <div class="row">
          <button type="submit" class="primary grow small-btn">
            Save
          </button>
          <button type="button" class="small-btn" aria-label="Cancel" onClick={() => setEditing(false)}>
            ✕
          </button>
        </div>
        {error && <p class="error small">{error}</p>}
      </form>
    );

  return (
    <button type="button" class={data.weightToday ? 'quick-btn weighed' : 'quick-btn'} onClick={open}>
      <span class="quick-ico">{data.weightToday ? '✓' : 'kg'}</span>
      <span>{data.weightToday ? `${formatKg(data.weightToday.value)} kg` : 'Weight'}</span>
      <span class="quick-sub">
        {data.weightToday ? 'today' : data.lastWeight ? `last ${formatKg(data.lastWeight.value)}` : 'log today'}
      </span>
    </button>
  );
}

/** Workouts, food logged and protein reached, this week, with a dot per day. */
function WeekCard({ data }: { data: HomeData }) {
  const rows: { label: string; row: ConsistencyRow; href: string }[] = [
    { label: 'Workouts', row: data.week.workouts, href: '#/train' },
    { label: 'Food', row: data.week.food, href: '#/food' },
    { label: 'Protein', row: data.week.protein, href: '#/food' },
  ];
  return (
    <section class="card week-consistency" aria-label="This week">
      <div class="row">
        <strong class="grow">This week</strong>
        <span class="muted small">Mon–Sun</span>
      </div>
      <div class="wc-grid">
        <span />
        {WEEKDAY_LABELS.map((l, i) => (
          <span key={l} class={data.days[i] === data.today ? 'wc-day today' : 'wc-day'}>
            {l[0]}
          </span>
        ))}
        <span />
        {rows.map(({ label, row, href }) => (
          <a key={label} class="wc-row" href={href}>
            <span class="wc-label">{label}</span>
            {row.dots.map((d, i) => (
              <span key={i} class={`dot ${d}`} aria-hidden="true" />
            ))}
            <span class="wc-count">
              <strong>{row.done}</strong>
              {row.of !== null && <span class="muted"> / {row.of}</span>}
            </span>
          </a>
        ))}
      </div>
      {data.week.workouts.of === null && (
        <p class="muted small">
          Set your training days in <a href="#/food/goals">Food → Goals</a> to get a workout target.
        </p>
      )}
    </section>
  );
}

/** Only the reminders that apply right now (see homeReminders). */
function Reminders({ data, onWeight }: { data: HomeData; onWeight: () => void }) {
  if (data.reminders.length === 0) return null;
  const yesterday = addDays(data.today, -1);
  return (
    <div class="reminders">
      {data.reminders.map((r) =>
        r.kind === 'weight' ? (
          <button key={r.kind} type="button" class="nudge" onClick={onWeight}>
            <span class="grow">{r.text}</span>
            <strong>Log now ›</strong>
          </button>
        ) : (
          <a key={r.kind} class="nudge" href={r.kind === 'backup' ? '#/settings' : `#/food/day/${yesterday}`}>
            <span class="grow">{r.text}</span>
            <strong>{r.kind === 'backup' ? 'Back up ›' : 'Log it ›'}</strong>
          </a>
        ),
      )}
    </div>
  );
}

/** Weekly average weight against last week, and the latest of the other measurements. */
function BodyCard({ data }: { data: HomeData }) {
  const { trend, others } = data;
  if (!trend.thisWeek && !trend.lastWeek && others.length === 0) return null;
  const n = (c: number) => `${c} weigh-in${c === 1 ? '' : 's'}`;
  return (
    <a class="card body-card" href="#/body">
      <div class="row">
        <strong class="grow">Body</strong>
        <span class="chev" aria-hidden="true">
          ›
        </span>
      </div>
      {(trend.thisWeek || trend.lastWeek) && (
        <div class="bw-trend">
          <span class="muted small">Body weight · weekly average</span>
          {trend.thisWeek ? (
            <span class="row bw-main">
              <span class="bw-big">{formatKg(trend.thisWeek.avg)} kg</span>
              {trend.change !== null && (
                <span class={trend.change < 0 ? 'bw-change down' : trend.change > 0 ? 'bw-change up' : 'bw-change'}>
                  {formatChange(trend.change)} vs last week
                </span>
              )}
            </span>
          ) : (
            <span class="bw-main muted">No weigh-in this week yet</span>
          )}
          <span class="muted small">
            {trend.thisWeek ? `This week: ${n(trend.thisWeek.count)}` : ''}
            {trend.thisWeek && trend.lastWeek ? ' · ' : ''}
            {trend.lastWeek ? `last week ${formatKg(trend.lastWeek.avg)} kg (${n(trend.lastWeek.count)})` : ''}
          </span>
        </div>
      )}
      {others.length > 0 && (
        <ul class="other-measures">
          {others.map(({ type, latest: l }) => (
            <li key={type.id} class="row">
              <span class="grow">{type.name}</span>
              <strong>
                {formatKg(l.latest.value)} {type.unit}
              </strong>
              <span class="muted small other-change">
                {l.previous ? `${formatChange(l.latest.value - l.previous.value)} since ${formatDay(l.previous.date)}` : formatDay(l.latest.date)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </a>
  );
}
