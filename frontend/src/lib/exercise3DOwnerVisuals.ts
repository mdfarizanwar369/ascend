import { exercise3DOwnerVisuals as ownerExercises, type ExerciseVisual } from "@ascend/shared";
import reviewedIllustrations from "./ownerExerciseIllustrations.json";

const reviewedIds = new Set<string>(reviewedIllustrations);
const illustrationRoot = "/exercise-visuals/ascend-original-v10";

export const exercise3DOwnerVisuals = ownerExercises.map(exercise => ({
  ...exercise,
  images: reviewedIds.has(exercise.id)
    ? { kind: "single", main: `${illustrationRoot}/${exercise.id}-main.webp` } satisfies ExerciseVisual["images"]
    : undefined
}));
