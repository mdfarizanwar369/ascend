import type { TrainingMuscle } from "@ascend/shared";
import { coverageIntensity } from "./trainingCoverageRegions";

// Two views per row, with the neutral pose first. Rendered from the bundled TalkToFit rig
// under the notices in public/exercise-visuals/talktofit-v2.2.4.
const atlasMuscles = ["quads", "glutes", "hamstrings", "calves", "back", "chest", "shoulders", "biceps", "triceps", "core"] as const;
const artwork = "url('/training-coverage/client-muscle-atlas-v2.webp')";

export function TrainingCoverageAtlas({ counts, view = "both", muscle = null, mini = false }: {
  counts: Record<TrainingMuscle, number>;
  view?: "front" | "back" | "both";
  muscle?: TrainingMuscle | null;
  mini?: boolean;
}) {
  const background = {
    backgroundImage: artwork,
    backgroundSize: view === "both" ? "100% 1100%" : "200% 1100%",
    backgroundPositionX: view === "back" ? "100%" : "0%",
  };
  return (
    <span aria-hidden="true" className={`relative block w-full ${view === "both" ? "aspect-[330/246] max-w-60" : `aspect-[165/246] ${mini ? "max-w-8" : "max-w-[12.5rem]"}`}`}>
      <span className="absolute inset-0" style={background} />
      {atlasMuscles.map((id, index) => counts[id] > 0 && (!muscle || muscle === id) ? (
        <span key={id} className="absolute inset-0"
          style={{ ...background, backgroundPositionY: `${(index + 1) * 10}%`, opacity: coverageIntensity(counts[id]) }} />
      ) : null)}
    </span>
  );
}
