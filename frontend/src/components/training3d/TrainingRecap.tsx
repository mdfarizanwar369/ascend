"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { formatActivityVolume, summarizeTrainingCoverage, trainingMuscles, type TrainingMuscle, type TrainingWeek3D, type TrainingWeekSession } from "@ascend/shared";
import { TrainingCoverage3D } from "./TrainingCoverage3D";
import { TrainingCoverageAtlas } from "./TrainingCoverageAtlas";
import { muscleCoverageLabel } from "./trainingCoverageRegions";
import { shiftTrainingDay, trainingDayLabel } from "./trainingWeekDates";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const periodButton = "ascend-pressable flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-xs font-semibold transition-colors";
const number = new Intl.NumberFormat("en");
const noSessions: TrainingWeek3D["sessions"] = [];
const emptyCoverage = summarizeTrainingCoverage(noSessions);

type Coverage = ReturnType<typeof summarizeTrainingCoverage>;
type Preview = Coverage & { workouts: number; truncated: boolean };

function trainedSide(counts: Coverage["muscles"]) {
  const balance = trainingMuscles.reduce((total, group) => total + (group.view === "back" ? counts[group.id] : -counts[group.id]), 0);
  return balance > 0 ? "back" : "front";
}

function coverageSide(coverage: Coverage) {
  return trainedSide(coverage.sets > 0 ? coverage.muscles : coverage.activityMuscles);
}

function activitySummary(session: TrainingWeekSession) {
  const activity = session.activity;
  return [activity?.volume && formatActivityVolume(activity.volume), activity?.minutes && `${activity.minutes} min`, trainingDayLabel(session.day)].filter(Boolean).join(" · ");
}

export function TrainingRecap({ week, preview, coaching = Boolean(preview) }: { week: TrainingWeek3D | null; preview?: Preview; coaching?: boolean }) {
  const savedWorkout = week?.selectedWorkout;
  const [selection, setSelection] = useState(savedWorkout ? "workout" : week?.selectedDay ?? "week");
  const [activityId, setActivityId] = useState("");
  const [muscle, setMuscle] = useState<TrainingMuscle | null>(null);
  const [angleOverride, setAngle] = useState<"front" | "back" | null>(null);
  const savedDay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A saved weekend session can initially be outside the phone's scrollable day strip.
    if (savedWorkout) savedDay.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [savedWorkout]);

  const allSessions = week?.sessions ?? noSessions;
  const recap = useMemo(() => summarizeTrainingCoverage(allSessions), [allSessions]);
  const timeline = useMemo(() => {
    if (!week) return [];
    const groups = new Map<string, TrainingWeek3D["sessions"]>();
    for (const session of week.sessions) {
      const group = groups.get(session.day) ?? [];
      group.push(session);
      groups.set(session.day, group);
    }
    return days.map((label, index) => {
      const day = shiftTrainingDay(week.weekStart, index);
      const sessions = groups.get(day) ?? noSessions;
      const coverage = sessions.length ? summarizeTrainingCoverage(sessions) : emptyCoverage;
      return { day, label, view: coverageSide(coverage), sessions, coverage } as const;
    });
  }, [week]);

  const selected = timeline.find(({ day }) => day === selection);
  const workout = selection === "workout" ? savedWorkout : undefined;
  const periodSessions = selected?.sessions ?? allSessions;
  const activityOptions = coaching && periodSessions.length > 1
    ? periodSessions.filter(session => session.activity) : noSessions;
  const isolated = workout ?? activityOptions.find(session => session.id === activityId);
  const coverage = isolated ? summarizeTrainingCoverage([isolated]) : selected?.coverage ?? (week ? recap : { ...emptyCoverage, ...preview });
  const { muscles: counts, sets, unmappedSets, uncountedExercises, activities, activityMinutes, activityMuscles } = coverage;
  const sessions = isolated ? [isolated] : periodSessions;
  const defaultAngle = isolated || selected || (activities > 0 && sets === 0) ? coverageSide(coverage) : "front";
  const angle = angleOverride ?? defaultAngle;
  const workouts = week ? sessions.length - activities : preview?.workouts ?? 0;
  const ranked = trainingMuscles.filter(({ id }) => activities || (id !== "forearms" && id !== "adductors"))
    .sort((left, right) => counts[right.id] - counts[left.id] || activityMuscles[right.id] - activityMuscles[left.id]);
  const highest = Math.max(1, ...Object.values(counts));
  const focused = trainingMuscles.find(({ id }) => id === muscle);
  const muscleGroups = ranked.filter(({ id }) => counts[id] > 0 || activityMuscles[id] > 0);
  const workoutMetrics = [{ label: workouts === 1 ? "Workout" : "Workouts", value: workouts }, { label: sets === 1 ? "Logged set" : "Logged sets", value: sets }];
  const singleActivity = sessions.length === 1 && sessions[0].activity ? sessions[0] : undefined;
  const movement = singleActivity?.activity?.movement;
  const volume = singleActivity?.activity?.volume;
  const volumeLabel = volume && (["m", "km", "mi", "yd"].includes(volume.unit) ? `Distance (${volume.unit})` :
    volume.unit.charAt(0).toUpperCase() + volume.unit.slice(1) + (volume.value === 1 ? "" : "s"));
  const activityMetrics = [
    volume && volumeLabel ? { label: volumeLabel, value: volume.value } : { label: activities === 1 ? "Activity" : "Activities", value: activities },
    ...(activityMinutes ? [{ label: "Activity minutes", value: activityMinutes }]
      : volume ? [{ label: "Activity", value: 1 }] : []),
  ];
  const metrics = [
    ...((workouts || !activities) ? workoutMetrics : []),
    ...(activities ? activityMetrics : []),
    ...(!(activities && workouts) && !coaching ? [{ label: "Muscle groups", value: muscleGroups.length }] : []),
  ];
  const entriesLabel = activities ? workouts ? "Logged training" : "Logged activities" : "Logged workouts";
  const sessionTitle = isolated?.title ?? singleActivity?.title ?? (selected
    ? selected.sessions.length === 1 ? selected.sessions[0].title : trainingDayLabel(selected.day)
    : null);

  function selectPeriod(period: string) {
    setSelection(period);
    setActivityId("");
    setAngle(null);
    setMuscle(null);
  }

  const breakdown = (
    <section className="min-w-0 rounded-2xl border border-[#2c3637] bg-[#111718] px-3 py-3 sm:px-4">
      <h2 className="text-base font-semibold tracking-tight">Muscle breakdown</h2>
      {workouts || muscleGroups.length ? (
        <ul className="mt-2 grid">
          {(activities ? muscleGroups : ranked).map(({ id, name, view }) => (
            <li key={id}>
              <button type="button" aria-pressed={id === muscle}
                className={`ascend-pressable grid min-h-11 w-full grid-cols-[minmax(0,1fr)_minmax(1rem,1fr)_auto] items-center gap-2 rounded-lg border px-2 text-left text-sm ${id === muscle ? "border-[#659980] bg-[#20382e] text-[#e0ffed]" : "border-transparent text-[#d3e3dc] hover:border-[#40574f]"}`}
                onClick={() => { setMuscle(id === muscle ? null : id); setAngle(view); }}>
                <span className="break-words">{name}</span>
                <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-[#2c3a38]">
                  {counts[id] > 0 ? <span className="block h-full rounded-full bg-[#83f5bb]" style={{ width: `${100 * counts[id] / highest}%` }} />
                    : activityMuscles[id] > 0 ? <span className="block h-full w-2 rounded-full bg-[#80d9ff]" /> : null}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-[#bdd9cc]">{muscleCoverageLabel(counts[id], activityMuscles[id])}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-[#bacbc3]">No muscle coverage for this selection yet.</p>}
      {unmappedSets || uncountedExercises ? (
        <p className="mt-3 text-xs text-[#bacbc3]">
          {unmappedSets ? `${unmappedSets} ${unmappedSets === 1 ? "set has" : "sets have"} no muscle mapping. ` : ""}
          {uncountedExercises ? `${uncountedExercises} ${uncountedExercises === 1 ? "exercise entry has" : "exercise entries have"} no recorded set count.` : ""}
        </p>
      ) : null}
      {(week?.truncated ?? preview?.truncated) ? <p className="mt-3 text-xs text-[#bacbc3]">This week shows the most recent 300 training records.</p> : null}
    </section>
  );

  return (
    <div className="grid min-w-0 gap-3 text-[#eff7f3]">
      {week ? (
        <div role="group" aria-label="Workout day" className="flex min-w-0 items-stretch gap-1.5 rounded-xl border border-[#2c3737] bg-[#111718] p-1">
          {savedWorkout ? <button type="button" aria-pressed={Boolean(workout)} onClick={() => selectPeriod("workout")}
            className={`${periodButton} w-20 shrink-0 px-2 ${workout ? "border-[#83f5bb] bg-[#17372b] text-[#b7ffdb]" : "border-transparent text-[#bbcbc6] hover:border-[#476557]"}`}>
            {savedWorkout.activity ? "Saved activity" : "Saved workout"}
          </button> : null}
          <button type="button" aria-pressed={selection === "week"} onClick={() => selectPeriod("week")}
            className={`${periodButton} w-11 shrink-0 ${selection === "week" ? "border-[#83f5bb] bg-[#17372b] text-[#b7ffdb]" : "border-transparent text-[#bbcbc6] hover:border-[#476557]"}`}>
            Week
          </button>
          <div className="min-w-0 flex-1 overflow-x-auto">
            <div className="grid min-w-[19.25rem] grid-cols-7">
              {timeline.map(day => {
                const active = selected?.day === day.day;
                const logged = day.sessions.length > 0;
                return (
                  <button key={day.day} type="button" ref={savedWorkout?.day === day.day ? savedDay : undefined} aria-label={`${day.label}, ${trainingDayLabel(day.day)}${logged ? day.coverage.activities ? ", activities logged" : ", workouts logged" : ""}`}
                    aria-pressed={active} onClick={() => selectPeriod(day.day)}
                    className={`${periodButton} pb-1 pt-0.5 ${active ? "border-[#83f5bb] bg-[#17372b] text-[#b7ffdb]" : "border-transparent text-[#bbcbc6] hover:border-[#476557]"}`}>
                    {!coaching ? day.label : null}
                    <span className={`flex w-full justify-center ${logged ? "" : "opacity-60"}`}>
                      <TrainingCoverageAtlas counts={day.coverage.muscles} activityCounts={day.coverage.activityMuscles} view={day.view} mini />
                    </span>
                    {coaching ? day.label : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {activityOptions.length ? (
        <select aria-label="Show activity on body" value={activityId} onChange={event => {
          setActivityId(event.target.value);
          setAngle(null);
          setMuscle(null);
        }} className="min-h-11 w-full min-w-0 truncate rounded-xl border border-[#33576c] bg-[#17242c] px-3 text-base font-medium text-[#c1e7fc]">
          <option value="">All training · {activityOptions.length} {activityOptions.length === 1 ? "activity" : "activities"}</option>
          {activityOptions.map(session => <option key={session.id} value={session.id}>{session.title} · {activitySummary(session)}</option>)}
        </select>
      ) : null}
      {workout ? <p className="text-sm font-semibold text-[#d6e7df]">{workout.title} · {activitySummary(workout)}</p> : null}
      <div className="grid min-w-0 items-start gap-3 md:grid-cols-[minmax(0,1.13fr)_minmax(0,0.87fr)]">
        <TrainingCoverage3D counts={counts} activityCounts={activityMuscles} muscle={muscle} angle={angle} onAngleChange={setAngle}
          coaching={coaching} periodTitle={sessionTitle}
          onMuscleChange={id => setMuscle(current => id === current ? null : id)} />
        <div className="grid min-w-0 gap-3">
          <dl className={`grid min-w-0 divide-x divide-[#303939] border-y border-[#303939] py-1 ${metrics.length === 1 ? "grid-cols-1" : metrics.length === 2 ? "grid-cols-2" : metrics.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
            {metrics.map(({ label, value }) => (
              <div key={label} className="flex min-w-0 flex-col gap-1 px-2 py-2.5 text-center sm:px-3">
                <dt className="order-last text-[11px] leading-snug text-[#bacbc3] sm:text-xs">{label}</dt>
                <dd className="break-all text-xl font-semibold leading-none tracking-tight tabular-nums sm:text-2xl">{number.format(value)}</dd>
              </div>
            ))}
          </dl>
          {movement ? <p className="rounded-xl border border-[#33576c] bg-[#17242c] px-3 py-2 text-sm leading-5 text-[#daedf7]">{movement}</p> : null}
          {!coaching ? breakdown : null}
        </div>
      </div>

      {sessions.length ? (
        <section aria-live="polite" className="min-w-0 rounded-2xl border border-[#2c3637] bg-[#111718] p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight">{focused ? `${focused.name} ${activities ? "training" : "workouts"}` : entriesLabel}</h2>
            {focused ? <button type="button" onClick={() => setMuscle(null)} className="ascend-pressable inline-flex min-h-11 shrink-0 items-center gap-1 text-xs text-[#a5efc5]">
                {activities ? "Clear filter" : "All workouts"} <ChevronRight size={14} aria-hidden="true" />
            </button> : null}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {sessions.map(session => {
              if (session.activity) {
                if (muscle && !session.activity.muscles.includes(muscle)) return null;
                const estimated = trainingMuscles.filter(({ id }) => session.activity?.muscles.includes(id)).map(({ name }) => name);
                return (
                  <article key={session.id} className="min-w-0 rounded-xl border border-[#33576c] bg-[#17242c] p-3">
                    <h3 className="break-words text-sm font-semibold">{session.title}</h3>
                    <p className="text-xs text-[#bcdeef]">{activitySummary(session)}</p>
                    {!singleActivity && session.activity.movement ? <p className="mt-2 text-sm text-[#daedf7]">{session.activity.movement}</p> : null}
                    <p className="mt-2 text-sm text-[#daedf7]">{estimated.length ? `Estimated muscle use: ${estimated.join(", ")}` : "Muscle coverage unavailable for this activity."}</p>
                  </article>
                );
              }
              const matching = session.exercises.filter(exercise => muscle === null || exercise.muscles.includes(muscle) && exercise.sets !== null);
              if (!matching.length) return null;
              return (
                <article key={session.id} className="min-w-0 rounded-xl border border-[#2c3637] bg-[#161e1e] p-3">
                  <h3 className="break-words text-sm font-semibold">{session.title}</h3>
                  <time dateTime={session.day} className="text-xs text-[#bacbc3]">{trainingDayLabel(session.day)}</time>
                  <ul className="mt-2 divide-y divide-[#2c3637] text-sm text-[#d3e3dc]">
                    {matching.map((exercise, index) => (
                      <li key={index} className="flex items-baseline justify-between gap-2 py-1.5">
                        <span className="min-w-0 break-words">{exercise.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-[#bdd9cc]">{exercise.sets === null ? "Sets unavailable" : `${number.format(exercise.sets)} ${exercise.sets === 1 ? "set" : "sets"}`}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
          {muscle && !counts[muscle] && !activityMuscles[muscle] ? <p className="text-sm text-[#bacbc3]">No logged training for this muscle in the selection.</p> : null}
        </section>
      ) : null}
      {coaching ? breakdown : null}
    </div>
  );
}
