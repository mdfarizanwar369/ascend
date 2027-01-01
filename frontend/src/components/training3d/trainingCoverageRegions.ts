import { trainingMuscles, type TrainingMuscle } from "@ascend/shared";

function smooth(edge: number, span: number, value: number) {
  const ratio = Math.max(0, Math.min(1, (value - edge) / span));
  return ratio * ratio * (3 - 2 * ratio);
}

function band(value: number, low: number, high: number, feather: number) {
  return smooth(low, feather, value) * (1 - smooth(high - feather, feather, value));
}

// Broad regions on the standing female rig. The squat player uses its original exercise overlays.
export function regionCoverage(x: number, y: number, z: number, counts: Record<TrainingMuscle, number>, selected: TrainingMuscle | null) {
  const height = y / 1.71;
  const width = Math.abs(x);
  const front = smooth(-0.037, 0.085, z);
  const back = 1 - smooth(-0.06, 0.08, z);
  const trunk = 1 - smooth(0.12, 0.07, width);
  const leg = band(width, 0.015, 0.205, 0.047);
  const upperArm = band(width, 0.148, 0.292, 0.048) * band(height, 0.638, 0.783, 0.041);
  const areas: Record<TrainingMuscle, number> = {
    quads: band(height, 0.282, 0.545, 0.063) * front * leg,
    glutes: band(height, 0.468, 0.615, 0.063) * back * leg,
    hamstrings: band(height, 0.282, 0.502, 0.063) * back * leg,
    calves: band(height, 0.10, 0.293, 0.062) * (0.12 + back * 0.88) * leg,
    back: band(height, 0.602, 0.833, 0.059) * back * trunk,
    chest: band(height, 0.682, 0.824, 0.046) * front * trunk,
    shoulders: band(height, 0.718, 0.853, 0.054) * band(width, 0.112, 0.29, 0.053),
    biceps: upperArm * front,
    triceps: upperArm * back,
    core: band(height, 0.56, 0.711, 0.05) * front * trunk,
  };
  const opacity = (id: TrainingMuscle) => counts[id] ? Math.min(1, .16 + counts[id] * .064) * areas[id] : 0;
  return selected ? opacity(selected) : Math.max(...trainingMuscles.map(({ id }) => opacity(id)));
}
