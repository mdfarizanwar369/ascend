import { useState, type FormEvent } from "react";
import type { AdaptiveProgrammeSetup, BeginnerProgrammeSummary } from "@ascend/shared";
import { OwnerExercisePilotFields } from "./OwnerExercisePilotFields";

const goals = [
  ["strength", "Get stronger"],
  ["muscle_gain", "Build muscle"],
  ["general_fitness", "Improve general fitness"],
  ["fat_loss", "Support fat loss"]
] as const;
const field = "ascend-field mt-1 w-full rounded-lg px-3 py-2 text-base text-white";

export function AdaptiveProgrammeSetupForm({ onStart, busy, ownerPilot = false }: {
  onStart: (setup: AdaptiveProgrammeSetup) => void;
  busy: boolean;
  ownerPilot?: boolean;
}) {
  const [setup, setSetup] = useState<AdaptiveProgrammeSetup>({
    sessionsPerWeek: 4, goal: "general_fitness", timeAvailable: "45", equipment: "Full Gym", experience: "new"
  });
  const update = <K extends keyof AdaptiveProgrammeSetup>(key: K, value: AdaptiveProgrammeSetup[K]) =>
    setSetup(current => ({ ...current, [key]: value }));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onStart(ownerPilot ? setup : { ...setup, ownerExerciseEquipment: undefined });
  }

  return (
    <form id="my-programme" onSubmit={submit} aria-label="My Programme setup" className="space-y-3 rounded-2xl border border-lime/25 bg-surface p-4">
      <h2 className="text-base font-semibold text-white">My Programme</h2>
      <p className="text-sm leading-6 text-zinc-400">Build a four-week gym plan. Zoe adjusts each session when you repeat it, using what you logged last time.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm text-zinc-300">Training goal
          <select className={field} value={setup.goal} onChange={event => update("goal", event.target.value as AdaptiveProgrammeSetup["goal"])}>
            {goals.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm text-zinc-300">Gym visits per week
          <select className={field} value={setup.sessionsPerWeek} onChange={event => update("sessionsPerWeek", Number(event.target.value) as AdaptiveProgrammeSetup["sessionsPerWeek"])}>
            {[1, 2, 3, 4].map(visits => <option value={visits} key={visits}>{visits}</option>)}
          </select>
        </label>
        <label className="text-sm text-zinc-300">Time per visit
          <select className={field} value={setup.timeAvailable} onChange={event => update("timeAvailable", event.target.value as AdaptiveProgrammeSetup["timeAvailable"])}>
            {[20, 30, 45, 60].map(minute => <option value={minute} key={minute}>{minute} minutes</option>)}
          </select>
        </label>
        <label className="text-sm text-zinc-300">Equipment
          <select className={field} value={setup.equipment} onChange={event => update("equipment", event.target.value as AdaptiveProgrammeSetup["equipment"])}>
            <option>Full Gym</option><option>Dumbbells at Gym</option>
          </select>
        </label>
        <label className="text-sm text-zinc-300">{setup.ownerExerciseEquipment === undefined ? "Lifting experience" : "Training experience"}
          <select className={field} value={setup.experience} onChange={event => update("experience", event.target.value as AdaptiveProgrammeSetup["experience"])}>
            <option value="new">{setup.ownerExerciseEquipment === undefined ? "New to lifting" : "New to these exercises"}</option>
            <option value="comfortable">{setup.ownerExerciseEquipment === undefined ? "Comfortable with the basics" : "Comfortable with these exercises"}</option>
          </select>
        </label>
      </div>
      {ownerPilot ? <OwnerExercisePilotFields showExperience={false}
        value={setup.ownerExerciseEquipment === undefined ? undefined : { equipment: setup.ownerExerciseEquipment, experience: setup.experience }}
        onChange={value => update("ownerExerciseEquipment", value?.equipment)} /> : null}
      <button disabled={busy} type="submit" className="min-h-11 rounded-xl bg-lime px-4 py-2 text-sm font-semibold text-ink disabled:opacity-60">
        {busy ? "Building your programme…" : "Build my programme"}
      </button>
    </form>
  );
}

export function AdaptiveProgrammeDetails({ programme }: { programme: BeginnerProgrammeSummary }) {
  const plan = programme.adaptive;
  if (!plan) return null;
  const total = plan.sessionsPerWeek * plan.totalWeeks;
  return (
    <div id="my-programme" className="mt-3 space-y-3">
      <p className="text-sm text-zinc-300">{goals.find(([value]) => value === plan.goal)?.[1]} · {plan.sessionsPerWeek} visits a week</p>
      <p className="text-sm text-zinc-400">{programme.completedSessions} of {total} sessions completed</p>
      {plan.finished ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-white">Your four-week review</h3>
          {plan.comparisons.length ? plan.comparisons.map(item => <div key={item.exercise} className="rounded-lg border border-line p-3 text-xs leading-6 text-zinc-300">
            <p className="font-semibold text-white">{item.exercise}</p>
            <p>First log · {item.first}</p><p>Latest log · {item.latest}</p>
          </div>) : <p className="text-sm text-zinc-400">There are no comparable sets, reps and weights to show yet. Your completed sessions are saved.</p>}
        </div>
      ) : (
        <details className="rounded-xl border border-line px-3 py-2.5">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-100">See all sessions</summary>
          <ol className="mt-2 space-y-2">
            {plan.sessions.map(session => <li key={session.title} className="text-xs leading-6 text-zinc-400">
              <p className="font-semibold text-zinc-200">{session.title} · {session.minutes} min</p>
              <p>{session.exercises.join(" · ")}</p>
            </li>)}
          </ol>
        </details>
      )}
    </div>
  );
}
