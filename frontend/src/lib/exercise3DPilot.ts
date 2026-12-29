import { normalizeExerciseVisualName, PILOT_EXERCISE_VISUALS } from "@ascend/shared";
import type { Exercise3DId } from "@/lib/exercise3DAssets";

// Match Ascend's reviewed movement and equipment to TalktoFit's pinned clip IDs.
const clipsByVisualId: Partial<Record<string, Exercise3DId>> = {
  "bodyweight-squat": "bodyweight-squat",
  "glute-bridge": "glute-bridge",
  "bird-dog": "bird-dog",
  "bodyweight-reverse-lunge": "bodyweight-reverse-lunge",
  "dumbbell-bench-press": "dumbbell-bench-press",
  "dumbbell-floor-press": "floor-press",
  "dumbbell-shoulder-press": "standing-dumbbell-overhead-press",
  "hanging-knee-raise": "hanging-knee-raises",
  "push-up": "push-up",
  "knee-push-up": "bodyweight-knee-push-ups",
  "jumping-jacks": "jumping-jack",
  "crunch": "crunches",
  "dead-bug": "dead-bug",
  "high-plank": "hand-plank",
  "forearm-plank": "front-plank-on-elbows",
  "forearm-side-plank": "elbow-side-plank",
  "wall-sit": "wall-sit",
  "bodyweight-walking-lunge": "walking-lunge",
  "machine-chest-press": "machine-chest-press",
  "seated-cable-row": "machine-seated-cable-row",
  "45-degree-leg-press": "machine-leg-press",
  "dumbbell-lateral-raise": "dumbbell-lateral-raise",
  "dumbbell-bicep-curl": "dumbbell-curl",
  "pull-up": "pull-ups",
  "machine-assisted-pull-up": "machine-assisted-pull-up",
  "bent-over-dumbbell-row": "dumbbell-row-bilateral",
  "straight-bar-cable-triceps-pushdown": "cable-bar-pushdown",
  "dumbbell-goblet-squat": "dumbbell-goblet-squat",
  "lat-pulldown": "lat-pulldown",
  "bench-incline-push-up": "incline-push-up",
  "bench-supported-single-arm-dumbbell-row": "dumbbell-single-arm-row",
  "standing-band-squat": "band-squat",
  "band-bent-over-row": "band-row",
  "band-overhead-press": "band-overhead-press",
  "standing-band-pallof-press": "pallof-press",
  "bench-dip": "bench-dips",
  "inverted-row": "inverted-row",
  "worlds-greatest-stretch": "worlds-greatest-stretch",
  "bench-step-up": "bodyweight-step-up",
  "dumbbell-reverse-lunge": "dumbbell-reverse-lunge",
  "dumbbell-front-squat": "dumbbell-front-squat",
  "single-leg-glute-bridge": "single-leg-glute-bridge",
  "band-good-morning": "band-good-morning",
  "cable-pull-through": "cable-pull-through",
  "stationary-bike": "upright-stationary-bike",
  "single-arm-dumbbell-row": "dumbbell-row-unilateral",
  "seated-leg-curl": "seated-leg-curl",
  "leg-extension": "machine-leg-extension",
  "machine-shoulder-press": "selectorized-overhead-press-machine",
  "pec-deck-fly": "machine-pec-fly",
  "reverse-pec-deck": "reverse-pec-deck",
  "hip-abduction-machine": "machine-hip-abduction",
  "seated-calf-raise-machine": "machine-seated-calf-raise",
  "hack-squat-machine": "machine-hack-squat",
  "cable-face-pull": "cable-rope-face-pulls",
  "cable-chest-fly": "cable-pec-fly",
  "seated-leg-press": "machine-horizontal-leg-press",
  "short-bar-hang": "dead-hang",
  "standing-band-biceps-curl": "band-curl",
  "standing-band-lateral-raise": "band-lateral-raise",
  "barbell-back-squat": "barbell-squat",
  "barbell-romanian-deadlift": "barbell-romanian-deadlift",
  "barbell-bench-press": "barbell-bench-press",
  "hip-thrust-machine": "machine-hip-thrust",
  "lying-leg-curl": "lying-leg-curl",
  "standing-calf-raise-machine": "standing-calf-raise-machine",
  "cable-pallof-press": "cable-pallof-press",
  "elliptical-trainer": "elliptical",
  "rowing-machine": "steady-state-rowing-machine",
  "dumbbell-hammer-curl": "dumbbell-hammer-curl",
  "dumbbell-front-raise": "dumbbell-front-raise",
};

const visualsById = new Map(PILOT_EXERCISE_VISUALS.map(visual => [visual.id, visual]));

export const exercise3DPilotVisuals = PILOT_EXERCISE_VISUALS.filter(visual => clipsByVisualId[visual.id]);

export function resolveExercise3D(name: string, visualId: string): Exercise3DId | undefined {
  const clip = clipsByVisualId[visualId];
  const visual = visualsById.get(visualId);
  if (!clip || !visual) return;
  const key = normalizeExerciseVisualName(name);
  if (visualId === "lat-pulldown" && key === "wide-grip lat pulldown") return "wide-grip-lat-pulldown";

  // Older workouts can use a similar illustration for a broader label. 3D
  // requires a canonical exercise name or an alias reviewed for that movement.
  if ([visual.canonicalName, ...visual.aliases].some(label => normalizeExerciseVisualName(label) === key)) return clip;
}
