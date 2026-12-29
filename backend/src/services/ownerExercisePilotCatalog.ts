import { exercise3DOwnerVisuals, type OwnerExerciseEquipment } from "@ascend/shared";
import type { CatalogExercise } from "./workoutPlanQualityService";
import { ownerExercisePriorityRules } from "./ownerExercisePriorityRules";

export type PilotRules = Omit<CatalogExercise, "name" | "note"> & { needs: readonly OwnerExerciseEquipment[] };
type PilotId = (typeof exercise3DOwnerVisuals)[number]["id"];

const rules = {
  "dumbbell-incline-bench-press": { pattern: "push", kit: ["dumbbells"], needs: ["adjustable_bench"], reps: "8-12" },
  "dumbbell-bulgarian-split-squat": { pattern: "single_leg", kit: ["dumbbells"], needs: ["adjustable_bench"], reps: "6-8 each side", advanced: true },
  "conventional-barbell-deadlift": { pattern: "hinge", kit: ["gym"], needs: ["barbell"], reps: "5-8", advanced: true },
  "barbell-hip-thrust": { pattern: "hinge", kit: ["gym"], needs: ["barbell", "adjustable_bench", "bar_pad"], reps: "8-12", advanced: true },
  "chin-up": { pattern: "pull", kit: ["gym", "pullup_bar"], needs: ["pull_up_bar"], reps: "3-6", advanced: true },
  "cable-rope-triceps-pushdown": { pattern: "accessory", kit: ["gym"], needs: ["cable_rope"], reps: "10-15", target: "triceps" },
  "barbell-front-squat": { pattern: "squat", kit: ["gym"], needs: ["barbell", "rack"], reps: "5-8", advanced: true },
  "smith-machine-squat": { pattern: "squat", kit: ["gym"], needs: ["smith_machine"], reps: "8-10", advanced: true },
  "barbell-bent-over-row": { pattern: "pull", kit: ["gym"], needs: ["barbell"], reps: "6-10", advanced: true },
  "barbell-overhead-press": { pattern: "push", kit: ["gym"], needs: ["barbell", "rack"], reps: "6-8", advanced: true },
  "parallel-bar-dips": { pattern: "push", kit: ["gym"], needs: ["dip_bars"], reps: "4-8", advanced: true },
  "machine-hip-adduction": { pattern: "accessory", kit: ["gym"], needs: ["hip_adduction"], reps: "10-15", target: "adductors" },
  "cable-single-arm-lateral-raise": { pattern: "accessory", kit: ["gym"], needs: ["cable_handle"], reps: "10-12 each side", target: "shoulders" },
  "ez-bar-preacher-curl": { pattern: "accessory", kit: ["gym"], needs: ["ez_bar", "preacher_bench"], reps: "8-12", target: "biceps" },
  "cable-rope-overhead-triceps-extension": { pattern: "accessory", kit: ["gym"], needs: ["cable_rope"], reps: "10-12", target: "triceps" },
  "kneeling-cable-crunch": { pattern: "core", kit: ["gym"], needs: ["cable_rope"], reps: "8-12", requiresFloor: true },
  "trap-bar-deadlift": { pattern: "hinge", kit: ["gym"], needs: ["trap_bar"], reps: "5-8", advanced: true },
  "dumbbell-chest-fly": { pattern: "accessory", kit: ["dumbbells"], needs: ["adjustable_bench"], reps: "10-12", target: "chest" },
  "chest-supported-t-bar-row": { pattern: "pull", kit: ["gym"], needs: ["t_bar"], reps: "8-12" },
  "reverse-crunch": { pattern: "core", kit: ["bodyweight"], needs: [], reps: "8-12", requiresFloor: true },
  "barbell-sumo-deadlift": { pattern: "hinge", kit: ["gym"], needs: ["barbell"], reps: "5-8", advanced: true },
  "kettlebell-swing": { pattern: "hinge", kit: ["gym"], needs: ["kettlebell"], reps: "8-12", requiresRoomToTravel: true, advanced: true },
  "dumbbell-farmer-carry": { pattern: "core", kit: ["dumbbells"], needs: ["carry_space"], duration: "20-30 sec", requiresRoomToTravel: true },
  "dumbbell-incline-curl": { pattern: "accessory", kit: ["dumbbells"], needs: ["adjustable_bench"], reps: "8-12", target: "biceps" },
  "ez-bar-skullcrusher": { pattern: "accessory", kit: ["gym"], needs: ["ez_bar", "adjustable_bench"], reps: "8-12", target: "triceps", advanced: true },
  "hanging-leg-raise": { pattern: "core", kit: ["gym", "pullup_bar"], needs: ["pull_up_bar"], reps: "4-8", advanced: true },
  "high-to-low-cable-chop": { pattern: "core", kit: ["gym"], needs: ["cable_handle"], reps: "8-10 each side" },
  "stair-climber": { pattern: "cardio", kit: ["gym"], needs: ["stair_climber"], duration: "5-8 min" },
  ...ownerExercisePriorityRules
} satisfies Record<PilotId, PilotRules>;

export const OWNER_EXERCISE_PILOT_CATALOG: Array<CatalogExercise & Pick<PilotRules, "needs">> =
  exercise3DOwnerVisuals.map(visual => ({ ...rules[visual.id], name: visual.canonicalName, note: visual.cue }));
