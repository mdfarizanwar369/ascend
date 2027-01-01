"use client";

import { useEffect, useMemo, useState } from "react";
import { summarizeTrainingCoverage, trainingMuscles, type TrainingMuscle, type TrainingWeek3D } from "@ascend/shared";
import { getTrainingWeek3D } from "@/lib/ascendApi";
import { TrainingCoverage3D } from "./TrainingCoverage3D";
import { shiftTrainingDay as shiftDay, trainingDayLabel as dateLabel } from "./trainingWeekDates";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const button = "min-h-11 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40";

export function TrainingWeek() {
  const [week, setWeek] = useState<TrainingWeek3D | null>(null);
  const [request, setRequest] = useState({ day: undefined as string | undefined });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [muscle, setMuscle] = useState<TrainingMuscle | null>(null);
  const [angle, setAngle] = useState<"front" | "back">("front");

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

  const sessions = useMemo(() => week?.sessions.filter(session => !selectedDay || session.day === selectedDay) ?? [], [week, selectedDay]);
  const { muscles: counts, sets: total, unmappedSets: unmapped, uncountedExercises: uncounted } = useMemo(() => summarizeTrainingCoverage(sessions), [sessions]);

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
        <TrainingCoverage3D counts={counts} muscle={muscle} angle={angle} onAngleChange={setAngle} />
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
