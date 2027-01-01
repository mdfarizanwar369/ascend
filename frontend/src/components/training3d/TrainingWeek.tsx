"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { trainingMuscles, type TrainingMuscle, type TrainingWeek3D } from "@ascend/shared";
import { getTrainingWeek3D } from "@/lib/ascendApi";
import { exercise3DLibrary, prepareExercise3D } from "@/lib/exercise3DAssets";
import type { ExercisePlayer } from "@/vendor/talktofit";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const button = "min-h-11 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40";

function shiftDay(day: string, count: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function dateLabel(day: string) {
  return new Intl.DateTimeFormat("en", { timeZone: "UTC", day: "numeric", month: "short" })
    .format(new Date(`${day}T00:00:00Z`));
}

function smooth(edge: number, span: number, value: number) {
  const ratio = Math.max(0, Math.min(1, (value - edge) / span));
  return ratio * ratio * (3 - 2 * ratio);
}

function band(value: number, low: number, high: number, feather: number) {
  return smooth(low, feather, value) * (1 - smooth(high - feather, feather, value));
}

// Broad regions on the standing female rig. The squat player uses its original exercise overlays.
function regionCoverage(x: number, y: number, z: number, counts: Record<TrainingMuscle, number>, selected: TrainingMuscle | null) {
  const height = y / 1.71;
  const width = Math.abs(x);
  const front = smooth(-0.037, 0.085, z);
  const back = 1 - smooth(-0.06, 0.08, z);
  const trunk = 1 - smooth(0.12, 0.07, width);
  const leg = band(width, 0.015, 0.205, 0.047);
  const upperArm = band(width, 0.148, 0.292, 0.048) * band(height, 0.638, 0.783, 0.041);
  const areas: Record<TrainingMuscle, number> = {
    quads: band(height, 0.282, 0.545, 0.063) * front * leg,
    glutes: band(height, 0.468, 0.615, 0.063) * back * leg,
    hamstrings: band(height, 0.282, 0.502, 0.063) * back * leg,
    calves: band(height, 0.10, 0.293, 0.062) * (0.12 + back * 0.88) * leg,
    back: band(height, 0.602, 0.833, 0.059) * back * trunk,
    chest: band(height, 0.682, 0.824, 0.046) * front * trunk,
    shoulders: band(height, 0.718, 0.853, 0.054) * band(width, 0.112, 0.29, 0.053),
    biceps: upperArm * front,
    triceps: upperArm * back,
    core: band(height, 0.56, 0.711, 0.05) * front * trunk,
  };
  const opacity = (id: TrainingMuscle) => counts[id] ? Math.min(1, .16 + counts[id] * .064) * areas[id] : 0;
  return selected ? opacity(selected) : Math.max(...trainingMuscles.map(({ id }) => opacity(id)));
}

export function TrainingWeek() {
  const [week, setWeek] = useState<TrainingWeek3D | null>(null);
  const [request, setRequest] = useState({ day: undefined as string | undefined });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [muscle, setMuscle] = useState<TrainingMuscle | null>(null);
  const [angle, setAngle] = useState<"front" | "back">("front");
  const [body, setBody] = useState<"loading" | "ready" | "unavailable">("loading");
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ExercisePlayer>();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void getTrainingWeek3D(request.day, controller.signal).then(data => {
      if (!controller.signal.aborted) setWeek(data);
    }).catch(() => {
      if (!controller.signal.aborted) { setWeek(null); setFailed(true); }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => { if (active) setBody("unavailable"); };
    const timeout = window.setTimeout(unavailable, 15000);
    target.addEventListener("webglcontextlost", unavailable);
    void prepareExercise3D("bodyweight-squat", "female").then(async ({ ExercisePlayer }) => {
      if (!active) return;
      const instance = new ExercisePlayer(target, { library: exercise3DLibrary, accent: 0xc4f584 });
      player.current = instance;
      instance.pause();
      if (await instance.load("bodyweight-squat", "female") && active) setBody("ready");
    }).catch(unavailable).finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      target.removeEventListener("webglcontextlost", unavailable);
      player.current?.dispose();
      player.current = undefined;
    };
  }, []);

  const sessions = useMemo(() => week?.sessions.filter(session => !selectedDay || session.day === selectedDay) ?? [], [week, selectedDay]);
  const exercises = useMemo(() => sessions.flatMap(session => session.exercises), [sessions]);
  const counts = useMemo(() => Object.fromEntries(trainingMuscles.map(({ id }) => [
    id, exercises.reduce((total, exercise) => total + (exercise.muscles.includes(id) ? exercise.sets ?? 0 : 0), 0),
  ])) as Record<TrainingMuscle, number>, [exercises]);
  const total = exercises.reduce((sum, exercise) => sum + (exercise.sets ?? 0), 0);
  const unmapped = exercises.reduce((sum, exercise) => sum + (!exercise.muscles.length ? exercise.sets ?? 0 : 0), 0);
  const uncounted = exercises.filter(exercise => exercise.sets === null).length;
  useEffect(() => {
    if (body === "ready") player.current?.setCoverage((x, y, z) => regionCoverage(x, y, z, counts, muscle));
  }, [body, counts, muscle]);
  useEffect(() => {
    if (body === "ready") player.current?.showFrom([0, 0.07, angle === "front" ? 1 : -1]);
  }, [body, angle]);

  function goTo(day: string | undefined) {
    setWeek(null);
    setSelectedDay(null);
    setMuscle(null);
    setRequest({ day });
  }

  return (
    <section aria-busy={loading}>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Your Week in 3D</h1>
      <p className="mb-4 mt-2 text-sm text-zinc-300">See which muscles your logged workouts covered.</p>
      {week ? <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-center">
        <button type="button" className={button} aria-label="Previous week" onClick={() => goTo(shiftDay(week.weekStart, -7))}>←</button>
        <p className="text-sm font-semibold">{dateLabel(week.weekStart)} – {dateLabel(shiftDay(week.weekStart, 6))}</p>
        <button type="button" className={button} disabled={week.weekStart >= week.currentWeekStart} aria-label="Next week" onClick={() => goTo(shiftDay(week.weekStart, 7))}>→</button>
      </div> : null}
      {loading ? <p role="status" className="mb-4 text-sm text-zinc-300">Loading workouts…</p> : null}
      {failed ? <button type="button" className={`mb-4 ${button}`} onClick={() => setRequest({ day: request.day })}>Retry loading workouts</button> : null}
      {week ? <div className="mb-4 grid grid-cols-4 gap-1.5 sm:grid-cols-8" aria-label="Workout day">
        <button type="button" className={`${button} ${selectedDay === null ? "bg-lime text-ink" : "bg-surface"}`} aria-pressed={selectedDay === null} onClick={() => setSelectedDay(null)}>Week</button>
        {days.map((day, index) => {
          const key = shiftDay(week.weekStart, index);
          return <button key={key} type="button" className={`${button} ${selectedDay === key ? "bg-lime text-ink" : "bg-surface"}`}
            aria-label={`${day}, ${dateLabel(key)}`} aria-pressed={selectedDay === key} onClick={() => setSelectedDay(key)}>{day}</button>;
        })}
      </div> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <h2 className="p-4 text-sm font-semibold">Training coverage</h2>
          <div className="relative h-80 bg-[radial-gradient(ellipse_at_50%_35%,#314d39,#111a17_78%)]">
            <canvas ref={canvas} role="img" aria-label="Rotatable body highlighting training coverage" className="block h-full w-full touch-none" />
            {body !== "ready" ? <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-zinc-200">
              {body === "loading" ? "Loading 3D body…" : "The muscle list is available below. 3D could not open."}
            </p> : <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-zinc-300">Drag to rotate</p>}
          </div>
          <div className="flex items-center justify-between gap-2 p-3">
            <div className="flex gap-2">
              {(["front", "back"] as const).map(view => <button key={view} type="button" className={button}
                disabled={body !== "ready"} aria-pressed={angle === view} onClick={() => setAngle(view)}>{view === "front" ? "Front" : "Back"}</button>)}
            </div>
            <span className="text-xs text-zinc-300">Brighter means more sets</span>
          </div>
        </div>
        {week ? <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs text-zinc-300">
            {[["Workouts", sessions.length], ["Logged sets", total], ["Muscle groups", trainingMuscles.filter(({ id }) => counts[id] > 0).length]].map(([label, value]) =>
              <div className="ascend-inset p-2" key={label}><strong className="block text-2xl text-white">{value}</strong>{label}</div>)}
          </div>
          <h2 className="text-sm font-semibold">Muscle groups</h2>
          {sessions.length ? <div className="mt-2 space-y-1">
            {trainingMuscles.map(({ id, name, view }) => <button key={id} type="button" aria-pressed={id === muscle}
              className={`flex min-h-11 w-full items-center justify-between rounded px-2 text-sm ${id === muscle ? "bg-lime/15 text-lime" : "text-zinc-200"}`}
              onClick={() => { setMuscle(id === muscle ? null : id); setAngle(view); }}>
              <span>{name}</span><span>{counts[id]} {counts[id] === 1 ? "set" : "sets"}</span>
            </button>)}
          </div> : <p className="mt-3 text-sm text-zinc-300">No completed workouts with exercise details for this selection.</p>}
          {unmapped || uncounted ? <p className="mt-3 text-xs text-zinc-400">
            {unmapped ? `${unmapped} sets have no muscle mapping. ` : ""}{uncounted ? `${uncounted} exercise entries have no recorded set count.` : ""}
          </p> : null}
          {week.truncated ? <p className="mt-3 text-xs text-zinc-400">This week shows the most recent 300 workout records.</p> : null}
        </div> : null}
      </div>
      {sessions.length ? <section className="mt-4 rounded-2xl border border-line bg-surface p-4" aria-live="polite">
        <h2 className="font-semibold">{muscle ? `${trainingMuscles.find(({ id }) => id === muscle)?.name} workouts` : "Logged workouts"}</h2>
        {sessions.map(session => {
          const matching = session.exercises.filter(exercise => muscle === null || exercise.muscles.includes(muscle) && exercise.sets !== null);
          if (!matching.length) return null;
          return <div key={session.id} className="mt-3 border-t border-line pt-3">
            <h3 className="text-sm font-semibold">{session.title} <span className="font-normal text-zinc-400">· {dateLabel(session.day)}</span></h3>
            <ul className="mt-1 space-y-1 text-sm text-zinc-300">{matching.map((exercise, index) =>
              <li key={index}>{exercise.name} · {exercise.sets === null ? "sets unavailable" : `${exercise.sets} ${exercise.sets === 1 ? "set" : "sets"}`}</li>)}</ul>
          </div>;
        })}
        {muscle && !counts[muscle] ? <p className="mt-2 text-sm text-zinc-300">No logged sets for this muscle in the selection.</p> : null}
      </section> : null}
    </section>
  );
}
