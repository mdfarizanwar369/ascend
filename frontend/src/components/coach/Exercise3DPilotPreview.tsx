"use client";

import { useState } from "react";
import Link from "next/link";
import { exercise3DPilotVisuals, resolveExercise3D } from "@/lib/exercise3DPilot";
import { ExerciseVisualCard } from "./ExerciseVisualCard";

export function Exercise3DPilotPreview({ ownerPreview = true, squatComparison = false }: { ownerPreview?: boolean; squatComparison?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(exercise3DPilotVisuals[0].id);
  const term = query.trim().toLowerCase();
  const matches = exercise3DPilotVisuals.filter(visual => [visual.canonicalName, ...visual.aliases].some(name => name.toLowerCase().includes(term)));
  const exercise = matches.find(visual => visual.id === selected);

  return (
    <section aria-label={ownerPreview ? "3D exercise pilot" : "Exercise library"} className="rounded-2xl border border-line bg-surface p-3">
      <button type="button" aria-expanded={open} className="min-h-11 w-full text-left text-sm font-semibold text-zinc-100" onClick={() => setOpen(!open)}>
        {ownerPreview ? "Test 3D exercises" : "Exercise library"}
      </button>
      {open ? <>
        <label className="block text-xs text-zinc-300">
          Search exercises
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-base text-zinc-100" />
        </label>
        <p role="status" className="mt-2 text-xs text-zinc-400">{matches.length ? `${matches.length} ${matches.length === 1 ? "exercise" : "exercises"}` : "No matching 3D exercises."}</p>
        {matches.length ? <label className="mt-2 block text-xs text-zinc-300">
          Exercise
          <select value={exercise?.id ?? ""} onChange={event => setSelected(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-base text-zinc-100">
            {!exercise ? <option value="" disabled>Choose an exercise</option> : null}
            {matches.map(visual => <option key={visual.id} value={visual.id}>{visual.canonicalName}</option>)}
          </select>
        </label> : null}
        {exercise ? <ExerciseVisualCard key={selected} exercise={exercise}
          exercise3D={resolveExercise3D(exercise.canonicalName, exercise.id)} reportingEnabled={false} /> : null}
        {exercise?.id === "bodyweight-squat" && squatComparison ? <Link href="/training-3d?view=squat" prefetch={false}
          className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold text-lime">Compare with Zoe</Link> : null}
      </> : null}
    </section>
  );
}
