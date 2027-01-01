"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, CalendarDays, ChevronLeft, ChevronRight, Dumbbell, Layers3 } from "lucide-react";
import { summarizeTrainingCoverage, trainingMuscles, type TrainingMuscle, type TrainingWeek3D } from "@ascend/shared";
import { getTrainingWeek3D } from "@/lib/ascendApi";
import { TrainingCoverage3D } from "./TrainingCoverage3D";
import { shiftTrainingDay as shiftDay, trainingDayLabel as dateLabel } from "./trainingWeekDates";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekArrow = "ascend-pressable inline-grid size-11 place-items-center rounded-xl border border-[#3d6054] bg-[#0c201f] text-[#d7fae9] transition-colors hover:border-[#90e8bf] disabled:opacity-40";
const periodButton = "ascend-pressable flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-colors";
const sectionCard = "min-w-0 rounded-[1.5rem] border border-[#29443d] bg-[#0c191e] p-4 sm:p-5";
const number = new Intl.NumberFormat("en");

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
    void getTrainingWeek3D(request.day, controller.signal).then(data => {
      if (!controller.signal.aborted) setWeek(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [request]);

  const current = loading || failed ? null : week;
  const sessions = useMemo(() => current?.sessions.filter(session => !selectedDay || session.day === selectedDay) ?? [], [current, selectedDay]);
  const { muscles: counts, sets: total, unmappedSets: unmapped, uncountedExercises: uncounted } = useMemo(() => summarizeTrainingCoverage(sessions), [sessions]);
  const ranked = [...trainingMuscles].sort((left, right) => counts[right.id] - counts[left.id]);
  const highest = Math.max(1, ...Object.values(counts));
  const focused = trainingMuscles.find(({ id }) => id === muscle);
  const metrics = [
    { label: "Workouts", value: sessions.length, Icon: Dumbbell },
    { label: "Logged sets", value: total, Icon: Layers3 },
    { label: "Muscle groups", value: ranked.filter(({ id }) => counts[id] > 0).length, Icon: Activity },
  ];

  function goTo(day: string | undefined) {
    setLoading(true);
    setFailed(false);
    setSelectedDay(null);
    setMuscle(null);
    setAngle("front");
    setRequest({ day });
  }

  return (
    <section className="grid gap-3 text-[#eefcf5]">
      <header className="rounded-[1.5rem] border border-[#33564b] bg-[radial-gradient(ellipse_at_93%_0%,#2b5b49_0%,#18362f_43%,#0d1d22_85%)] p-4 shadow-[0_12px_35px_rgba(0,0,0,0.22)] sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-4">
          <div>
            <h1 className="text-[clamp(1.625rem,6.8vw,2.75rem)] font-semibold leading-tight tracking-[-0.045em]">Your Week in 3D</h1>
            <p className="mt-1 text-sm text-[#c0ddd1]">See which muscles your logged workouts covered.</p>
          </div>
          {week ? (
            <div role="group" aria-label="Training week" className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-center sm:w-auto">
              <button type="button" className={weekArrow} disabled={loading || week.weekStart <= "2000-01-03"} aria-label="Previous week" onClick={() => goTo(shiftDay(week.weekStart, -7))}>
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
              <p className="text-sm font-semibold tabular-nums text-[#e1f8ec] sm:min-w-[8.5rem]">
                {dateLabel(week.weekStart)} – {dateLabel(shiftDay(week.weekStart, 6))}
              </p>
              <button type="button" className={weekArrow} disabled={loading || week.weekStart >= week.currentWeekStart} aria-label="Next week" onClick={() => goTo(shiftDay(week.weekStart, 7))}>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {loading ? <p role="status" className={`${sectionCard} text-sm text-[#c0ddd1]`}>Loading workouts…</p> : null}
      {failed ? (
        <div className={sectionCard}>
          <p role="status" className="text-sm text-[#c0ddd1]">Couldn’t load your workouts.</p>
          <button type="button" className="ascend-pressable mt-2 min-h-11 rounded-xl bg-[#a3f8cb] px-3 text-sm font-semibold text-[#102821]" onClick={() => goTo(request.day)}>Retry loading workouts</button>
        </div>
      ) : null}

      {current ? (
        <div role="group" aria-label="Workout day" className="grid min-w-0 grid-cols-8 gap-0.5 rounded-2xl border border-[#2a463f] bg-[#101e22] p-1 min-[360px]:gap-1 sm:p-1.5">
          <button type="button" aria-pressed={selectedDay === null} onClick={() => setSelectedDay(null)}
            className={`${periodButton} ${selectedDay === null ? "border-[#a3f8cb] bg-[#a3f8cb] text-[#102821]" : "border-transparent text-[#c0ddd1] hover:border-[#507c6c]"}`}>
            Week
          </button>
          {days.map((day, index) => {
            const key = shiftDay(current.weekStart, index);
            const logged = current.sessions.some(session => session.day === key);
            const selected = selectedDay === key;
            return (
              <button key={key} type="button" aria-label={`${day}, ${dateLabel(key)}${logged ? ", workouts logged" : ""}`}
                aria-pressed={selected} onClick={() => setSelectedDay(key)}
                className={`${periodButton} ${selected ? "border-[#a3f8cb] bg-[#a3f8cb] text-[#102821]" : "border-transparent text-[#c0ddd1] hover:border-[#507c6c]"}`}>
                {day}
                <span aria-hidden="true" className={`size-1 rounded-full ${logged ? (selected ? "bg-[#1d6249]" : "bg-[#a3f8cb] shadow-[0_0_7px_#a3f8cb]") : "bg-current opacity-25"}`} />
              </button>
            );
          })}
        </div>
      ) : null}

      {week ? (
        <div className={`grid min-w-0 items-start gap-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] ${current ? "" : "hidden"}`}>
          <TrainingCoverage3D counts={counts} muscle={muscle} angle={angle} onAngleChange={setAngle} />
          {current ? (
            <div className="grid gap-3">
              <dl className="grid min-w-0 grid-cols-3 overflow-hidden rounded-2xl border border-[#33564b] bg-[linear-gradient(125deg,#19352e,#0d1d22)]">
                {metrics.map(({ label, value, Icon }) => (
                  <div key={label} className="flex min-w-0 flex-col gap-1 border-r border-[#33564b] px-2 py-3 last:border-r-0 min-[360px]:px-3 sm:px-4">
                    <Icon size={15} className="text-[#a3f8cb]" aria-hidden="true" />
                    <dt className="order-last text-[11px] font-medium leading-snug text-[#c0ddd1] sm:text-xs">{label}</dt>
                    <dd className="break-all text-xl font-semibold leading-none tracking-tight tabular-nums sm:text-2xl">{number.format(value)}</dd>
                  </div>
                ))}
              </dl>

              <section className={sectionCard}>
                <h2 className="text-base font-semibold tracking-tight">Muscle breakdown</h2>
                {sessions.length ? (
                  <ul className="mt-2 grid gap-1">
                    {ranked.map(({ id, name, view }) => (
                      <li key={id}>
                        <button type="button" aria-pressed={id === muscle}
                          className={`ascend-pressable grid min-h-11 w-full gap-1.5 rounded-lg border px-2 py-1.5 text-left text-sm ${id === muscle ? "border-[#5da887] bg-[#1c3b32] text-[#e1ffef]" : "border-transparent text-[#d3e9df] hover:border-[#385e51]"}`}
                          onClick={() => { setMuscle(id === muscle ? null : id); setAngle(view); }}>
                          <span className="flex items-center justify-between gap-2">
                            <span>{name}</span>
                            <span className="shrink-0 text-xs tabular-nums text-[#bde8d6]">{number.format(counts[id])} {counts[id] === 1 ? "set" : "sets"}</span>
                          </span>
                          <span aria-hidden="true" className="h-0.5 overflow-hidden rounded-full bg-[#28433b]">
                            <span className="block h-full rounded-full bg-gradient-to-r from-[#427f68] to-[#a3f8cb]" style={{ width: `${100 * counts[id] / highest}%` }} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-sm text-[#c0ddd1]">No completed workouts with exercise details for this selection.</p>}
                {unmapped || uncounted ? <p className="mt-3 text-xs text-[#b1c9c3]">
                  {unmapped ? `${unmapped} ${unmapped === 1 ? "set has" : "sets have"} no muscle mapping. ` : ""}{uncounted ? `${uncounted} ${uncounted === 1 ? "exercise entry has" : "exercise entries have"} no recorded set count.` : ""}
                </p> : null}
                {current.truncated ? <p className="mt-3 text-xs text-[#b1c9c3]">This week shows the most recent 300 workout records.</p> : null}
              </section>
            </div>
          ) : null}
        </div>
      ) : null}

      {sessions.length ? (
        <section className={sectionCard} aria-live="polite">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <CalendarDays size={17} className="text-[#a3f8cb]" aria-hidden="true" />
            {focused ? `${focused.name} workouts` : "Logged workouts"}
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {sessions.map(session => {
              const matching = session.exercises.filter(exercise => muscle === null || exercise.muscles.includes(muscle) && exercise.sets !== null);
              if (!matching.length) return null;
              return (
                <article key={session.id} className="min-w-0 rounded-xl border border-[#29443d] bg-[#112323] p-3">
                  <h3 className="break-words text-sm font-semibold">{session.title}</h3>
                  <time dateTime={session.day} className="text-xs text-[#b1c9c3]">{dateLabel(session.day)}</time>
                  <ul className="mt-2 divide-y divide-[#29443d] text-sm text-[#d3e9df]">
                    {matching.map((exercise, index) => (
                      <li key={index} className="flex items-baseline justify-between gap-2 py-1.5">
                        <span className="min-w-0 break-words">{exercise.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-[#bde8d6]">{exercise.sets === null ? "Sets unavailable" : `${number.format(exercise.sets)} ${exercise.sets === 1 ? "set" : "sets"}`}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
          {muscle && !counts[muscle] ? <p className="text-sm text-[#c0ddd1]">No logged sets for this muscle in the selection.</p> : null}
        </section>
      ) : null}
    </section>
  );
}
