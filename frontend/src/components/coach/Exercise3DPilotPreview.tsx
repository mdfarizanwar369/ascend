"use client";

import { useState } from "react";
import { exercise3DPilotVisuals, resolveExercise3D } from "@/lib/exercise3DPilot";
import { ExerciseVisualCard } from "./ExerciseVisualCard";

export function Exercise3DPilotPreview() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(exercise3DPilotVisuals[0].id);
  const exercise = exercise3DPilotVisuals.find(visual => visual.id === selected);

  return (
    <section aria-label="3D exercise pilot" className="rounded-2xl border border-line bg-surface p-3">
      <button type="button" aria-expanded={open} className="min-h-11 w-full text-left text-sm font-semibold text-zinc-100" onClick={() => setOpen(!open)}>
        Test 3D exercises
      </button>
      {open && exercise ? <>
        <label className="block text-xs text-zinc-300">
          Exercise
          <select value={selected} onChange={event => setSelected(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-sm text-zinc-100">
            {exercise3DPilotVisuals.map(visual => <option key={visual.id} value={visual.id}>{visual.canonicalName}</option>)}
          </select>
        </label>
        <ExerciseVisualCard key={selected} exercise={exercise} exercise3D={resolveExercise3D(exercise.canonicalName, exercise.id)} reportingEnabled={false} />
      </> : null}
    </section>
  );
}
