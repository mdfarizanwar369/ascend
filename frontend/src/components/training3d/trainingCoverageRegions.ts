import { trainingMuscles, type TrainingMuscle } from "@ascend/shared";

export const trainingCoverageModel = "male";

// Label positions on the resting model, shared by both recaps.
export const coverageLabelPoints: Record<TrainingMuscle, [number, number, number]> = {
  quads: [.100, .713, -.17],
  adductors: [-.051, .764, -.152],
  forearms: [-.264, 1.034, -.16],
  glutes: [.096, .942, -.36],
  hamstrings: [-.096, .666, -.37],
  calves: [.105, .37, -.36],
  back: [.098, 1.24, -.34],
  chest: [-.100, 1.35, .006],
  shoulders: [.212, 1.41, -.11],
  biceps: [-.219, 1.22, -.10],
  triceps: [-.218, 1.22, -.30],
  core: [.041, 1.11, .003],
};

function smooth(edge: number, span: number, value: number) {
  const ratio = Math.max(0, Math.min(1, (value - edge) / span));
  return ratio * ratio * (3 - 2 * ratio);
}

function oval(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  const across = (x - cx) / rx;
  const along = (y - cy) / ry;
  return 1 - smooth(0.60, 0.38, across * across + along * along);
}

function muscleWeight(id: TrainingMuscle, x: number, height: number, front: number, back: number) {
  // Areas follow the resting squat rig. Leave gaps between adjacent regions and across the sternum.
  const innerThigh = .047 - (height - .42) * .32;
  switch (id) {
    case "adductors": return oval(x, height, innerThigh, .416, .028, .059) * front;
    case "forearms": return oval(x, height, .242 - (height - .57) * .16, .567, .055, .062);
    case "quads": return oval(x, height, .102, .394, .073, .116) * front *
      (1 - oval(x, height, innerThigh, .416, .034, .067));
    case "glutes": return oval(x, height, .085, .52, .090, .059) * back;
    case "hamstrings": return oval(x, height, .086, .368, .070, .112) * back;
    case "calves": return oval(x, height, .096, .205, .078, .084) * (.12 + back * .88);
    case "back": return oval(x, height, .077, .683, .082, .115) * back;
    case "chest": return oval(x, height, .083, .747, .074, .052) * front;
    case "shoulders": return oval(x, height, .183, .783, .063, .065);
    case "biceps": return oval(x, height, .198, .681, .063, .063) * front;
    case "triceps": return oval(x, height, .196, .676, .064, .064) * back;
    case "core": return oval(x, height, .043, .611, .064, .083) * front;
  }
}

function frontOf(height: number, z: number) {
  const depth = z - (-.295 + .13 * smooth(.13, .61, height));
  return smooth(-.052, .108, depth);
}

export function coverageIntensity(sets: number) {
  // Compress the range without turning several working sets into the same highlight as one.
  return sets > 0 ? Math.min(.98, .45 + .065 * sets) : 0;
}

export function muscleCoverageLabel(sets: number, activities: number) {
  const setLabel = `${sets} ${sets === 1 ? "set" : "sets"}`;
  if (!activities) return setLabel;
  const activityLabel = `${activities} ${activities === 1 ? "activity" : "activities"}`;
  return sets ? `${setLabel} · ${activityLabel}` : activityLabel;
}

export function createCoveragePaint(counts: Record<TrainingMuscle, number>, selected: TrainingMuscle | null, activityCounts?: Record<TrainingMuscle, number>) {
  // Negative paint is the fixed activity tint. Set counts retain the existing gradient.
  const active = trainingMuscles.filter(({ id }) => (counts[id] > 0 || (activityCounts?.[id] ?? 0) > 0) && (!selected || selected === id))
    .map(({ id }) => ({ id, intensity: counts[id] > 0 ? coverageIntensity(counts[id]) : -.78 }));
  if (!active.length) return () => 0;
  return (x: number, y: number, z: number) => {
    const height = y / 1.81;
    const width = Math.abs(x) / 1.12;
    const front = frontOf(height, z);
    let level = 0;
    for (const { id, intensity } of active) {
      const candidate = muscleWeight(id, width, height, front, 1 - front) * intensity;
      if (Math.abs(candidate) > Math.abs(level)) level = candidate;
    }
    return level;
  };
}

export function pickTrainingMuscle(x: number, y: number, z: number) {
  const height = y / 1.81;
  const width = Math.abs(x) / 1.12;
  const front = frontOf(height, z);
  let selected: TrainingMuscle | null = null;
  let strongest = .28;
  for (const { id } of trainingMuscles) {
    const strength = muscleWeight(id, width, height, front, 1 - front);
    if (strength > strongest) {
      selected = id;
      strongest = strength;
    }
  }
  return selected;
}
