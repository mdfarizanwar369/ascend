import { PILOT_EXERCISE_VISUALS, resolveExerciseVisual } from "@ascend/shared";
import pilotCatalog from "@/vendor/talktofit/pilotCatalog.json";

type Exercise3DId = keyof typeof pilotCatalog;

function hasClip(id: string): id is Exercise3DId {
  return Object.hasOwn(pilotCatalog, id);
}

export const exercise3DPilotVisuals = PILOT_EXERCISE_VISUALS.filter(exercise => hasClip(exercise.id));

export function resolveExercise3D(name: string, visualId: string): Exercise3DId | undefined {
  if (!hasClip(visualId)) return;
  const match = resolveExerciseVisual(name);
  if (match.status !== "resolved" || match.exercise.id !== visualId) return;
  // The illustration also accepts Wide-Grip Lat Pulldown, which has a separate 3D clip.
  if (visualId === "lat-pulldown" && match.match !== "exact") return;
  return visualId;
}
