import { normalizeExerciseVisualName, ownerExercisePriorityVisuals, PILOT_EXERCISE_VISUALS } from "@ascend/shared";
import type { Exercise3DId } from "@/lib/exercise3DAssets";
import { exercise3DOwnerVisuals } from "./exercise3DOwnerVisuals";

// Match Ascend's reviewed movement and equipment to TalktoFit's pinned clip IDs.
const priorityClipIds: Exercise3DId[] = ownerExercisePriorityVisuals.map(visual => visual.id);
const clipsByVisualId: Partial<Record<string, Exercise3DId>> = {
  ...Object.fromEntries(priorityClipIds.map(id => [id, id])),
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

  // Original Ascend keyframes for the remaining exercise cards.
  "childs-pose": "ascend-v1-childs-pose",
  "kneeling-hip-flexor-stretch": "ascend-v1-kneeling-hip-flexor-stretch",
  "dumbbell-romanian-deadlift": "ascend-v1-dumbbell-romanian-deadlift",
  "standing-quad-stretch": "ascend-v1-standing-quad-stretch",
  "bench-hamstring-stretch": "ascend-v1-bench-hamstring-stretch",
  "thread-the-needle": "ascend-v1-thread-the-needle",
  "band-pull-apart": "ascend-v1-band-pull-apart",
  "band-monster-walk": "ascend-v1-band-monster-walk",
  "cat-cow": "ascend-v1-cat-cow",
  "standing-band-chest-press": "ascend-v1-standing-band-chest-press",
  "seated-dumbbell-calf-raise": "ascend-v1-seated-dumbbell-calf-raise",
  "dumbbell-floor-glute-bridge": "ascend-v1-dumbbell-floor-glute-bridge",
  "wall-push-up": "ascend-v1-wall-push-up",
  "chair-squat": "ascend-v1-chair-squat",
  "prone-w-raise": "ascend-v1-prone-w-raise",
  "reverse-snow-angel": "ascend-v1-reverse-snow-angel",
  "supported-split-squat": "ascend-v1-supported-split-squat",
  "low-step-up": "ascend-v1-low-step-up",
  "easy-walk": "ascend-v1-easy-walk",
  "brisk-walk": "ascend-v1-brisk-walk",
  "treadmill-walk": "ascend-v1-treadmill-walk",
  "march-in-place": "ascend-v1-march-in-place",
  "standing-calf-stretch": "ascend-v1-standing-calf-stretch",
  "anchored-standing-band-row": "ascend-v1-anchored-standing-band-row",
  "standing-torso-rotation": "ascend-v1-standing-torso-rotation",
  "standing-side-bend": "ascend-v1-standing-side-bend",
  "standing-chest-opener": "ascend-v1-standing-chest-opener",
  "standing-hamstring-hinge": "ascend-v1-standing-hamstring-hinge",
  "standing-cross-body-shoulder-stretch": "ascend-v1-standing-cross-body-shoulder-stretch",
  "standing-hip-flexor-stretch": "ascend-v1-standing-hip-flexor-stretch",
  "standing-lateral-hip-shift": "ascend-v1-standing-lateral-hip-shift",
  "chest-supported-machine-row": "ascend-v1-chest-supported-machine-row",
  "bench-sit-to-stand": "ascend-v1-bench-sit-to-stand",
  "standing-bodyweight-hip-hinge": "ascend-v1-standing-bodyweight-hip-hinge",
  "standing-knee-raise": "ascend-v1-standing-knee-raise",
  "gentle-knee-march": "ascend-v1-gentle-knee-march",
  "walk-intervals": "ascend-v1-walk-intervals",
  "walk-jog-intervals": "ascend-v1-walk-jog-intervals",
  "side-step-touch": "ascend-v1-side-step-touch",
  "standing-calf-raise": "ascend-v1-standing-calf-raise",
  "tandem-stand": "ascend-v1-tandem-stand",
  "supported-single-leg-stand": "ascend-v1-supported-single-leg-stand",
  "seated-band-row": "ascend-v1-seated-band-row",
  "band-overhead-triceps-extension": "ascend-v1-band-overhead-triceps-extension",
  "dumbbell-suitcase-hold": "ascend-v1-dumbbell-suitcase-hold",
  "standing-dumbbell-calf-raise": "ascend-v1-standing-dumbbell-calf-raise",
  "lateral-squat-step": "ascend-v1-lateral-squat-step",
  "kickstand-hip-hinge": "ascend-v1-kickstand-hip-hinge",
  "stationary-split-squat": "ascend-v1-stationary-split-squat",
  "standing-cross-body-knee-drive": "ascend-v1-standing-cross-body-knee-drive",
  "standing-upper-back-squeeze": "ascend-v1-standing-upper-back-squeeze",
  "bent-knee-calf-raise": "ascend-v1-bent-knee-calf-raise",
  "standing-hip-circles": "ascend-v1-standing-hip-circles",
  "upright-low-bar-row": "ascend-v1-upright-low-bar-row",
  "bench-incline-plank-hold": "ascend-v1-bench-incline-plank-hold",
  "kneeling-push-up-hold": "ascend-v1-kneeling-push-up-hold",
  "standing-band-hammer-curl": "ascend-v1-standing-band-hammer-curl",
  "standing-band-triceps-kickback": "ascend-v1-standing-band-triceps-kickback",
  "dumbbell-incline-bench-press": "dumbbell-incline-bench-press",
  "dumbbell-bulgarian-split-squat": "dumbbell-bulgarian-split-squat",
  "conventional-barbell-deadlift": "barbell-deadlift",
  "barbell-hip-thrust": "barbell-hip-thrust",
  "chin-up": "chin-ups",
  "cable-rope-triceps-pushdown": "cable-rope-pushdown",
  "barbell-front-squat": "front-squat",
  "smith-machine-squat": "smith-machine-squat",
  "barbell-bent-over-row": "barbell-bent-over-row-overhand",
  "barbell-overhead-press": "barbell-overhead-press",
  "parallel-bar-dips": "parallel-bar-dips",
  "machine-hip-adduction": "machine-hip-adduction",
  "cable-single-arm-lateral-raise": "cable-low-single-arm-lateral-raise",
  "ez-bar-preacher-curl": "ez-bar-preacher-curl",
  "cable-rope-overhead-triceps-extension": "cable-rope-overhead-tricep-extension",
  "kneeling-cable-crunch": "kneeling-cable-crunch",
  "trap-bar-deadlift": "trap-bar-deadlift",
  "dumbbell-chest-fly": "dumbbell-chest-fly",
  "chest-supported-t-bar-row": "chest-supported-t-bar-row",
  "reverse-crunch": "reverse-crunch",
  "barbell-sumo-deadlift": "sumo-deadlift",
  "kettlebell-swing": "kettlebell-swing",
  "dumbbell-farmer-carry": "dumbbell-farmer-carry",
  "dumbbell-incline-curl": "dumbbell-incline-curl",
  "ez-bar-skullcrusher": "ez-bar-skullcrusher",
  "hanging-leg-raise": "hanging-leg-raise",
  "high-to-low-cable-chop": "standing-high-to-low-cable-chop",
  "stair-climber": "stair-climber",
};

export const exercise3DPilotVisuals = [...PILOT_EXERCISE_VISUALS, ...exercise3DOwnerVisuals].filter(visual => clipsByVisualId[visual.id]);
const visualsById = new Map(exercise3DPilotVisuals.map(visual => [visual.id, visual]));

function matchesExerciseName(name: string, visual: (typeof exercise3DPilotVisuals)[number]) {
  const key = normalizeExerciseVisualName(name);
  return [visual.canonicalName, ...visual.aliases].some(label => normalizeExerciseVisualName(label) === key);
}

export function resolveOwnerExercise3DVisual(name: string) {
  return exercise3DOwnerVisuals.find(visual => matchesExerciseName(name, visual));
}

export function resolveExercise3D(name: string, visualId: string): Exercise3DId | undefined {
  const clip = clipsByVisualId[visualId];
  const visual = visualsById.get(visualId);
  if (!clip || !visual) return;
  const key = normalizeExerciseVisualName(name);
  if (visualId === "lat-pulldown" && key === "wide-grip lat pulldown") return "wide-grip-lat-pulldown";

  // Older workouts can use a similar illustration for a broader label. 3D
  // requires a canonical exercise name or an alias reviewed for that movement.
  if (matchesExerciseName(name, visual)) return clip;
}

export const defaultComparisonExerciseId: Exercise3DId = "bodyweight-squat";

const comparisonExercises = new Map<Exercise3DId, { id: Exercise3DId; name: string }>();
for (const visual of exercise3DPilotVisuals) {
  for (const name of [visual.canonicalName, ...visual.aliases]) {
    const id = resolveExercise3D(name, visual.id);
    if (id && !comparisonExercises.has(id)) comparisonExercises.set(id, { id, name });
  }
}

export const exerciseComparisonOptions = [...comparisonExercises.values()]
  .sort((first, second) => first.name.localeCompare(second.name));

export function getExerciseComparisonOption(id?: string) {
  return id ? comparisonExercises.get(id as Exercise3DId) : undefined;
}
