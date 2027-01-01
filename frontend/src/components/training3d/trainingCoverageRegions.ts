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
  // The standing squat frame is offset behind the origin. Use its midline
  // from ankle to torso so front and back refer to the body, not world z = 0.
  const depth = z - (-0.295 + 0.13 * smooth(0.13, 0.61, height));
  const front = smooth(-0.016, 0.055, depth);
  const back = 1 - smooth(-0.036, 0.054, depth);
  const trunk = 1 - smooth(0.12, 0.07, width);
  const leg = band(width, 0.015, 0.205, 0.047);
  const upperArm = band(width, 0.148, 0.292, 0.048) * band(height, 0.638, 0.783, 0.041);
  const areas: Record<TrainingMuscle, number> = {
    quads: band(height, 0.265, 0.495, 0.055) * front * leg,
    glutes: band(height, 0.445, 0.555, 0.044) * back * leg,
    hamstrings: band(height, 0.265, 0.465, 0.055) * back * leg,
    calves: band(height, 0.10, 0.29, 0.050) * (0.10 + back * 0.90) * leg,
    back: band(height, 0.58, 0.80, 0.055) * back * trunk,
    chest: band(height, 0.675, 0.79, 0.037) * front * trunk,
    shoulders: band(height, 0.718, 0.853, 0.054) * band(width, 0.112, 0.29, 0.053),
    biceps: upperArm * front,
    triceps: upperArm * back,
    core: band(height, 0.53, 0.704, 0.045) * front * trunk,
  };
  const opacity = (id: TrainingMuscle) => counts[id] ? Math.min(1, .20 + counts[id] * .095) * areas[id] : 0;
  return selected ? opacity(selected) : Math.max(...trainingMuscles.map(({ id }) => opacity(id)));
}
