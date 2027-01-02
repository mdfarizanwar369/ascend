import type { TrainingMuscle } from "./trainingWeek3D";

type TrainingActivityDefinition = {
  label: string;
  aliases: string[];
  muscles: TrainingMuscle[];
  caloriesPerMinute: number;
};

// General movement patterns, with set-free coverage for a recorded activity.
// Swimming: USMS freestyle pull and core guidance. Cycling: Exploratorium Human Power.
// Rowing: Concept2 Muscles Used While Rowing. Running: PMC2973845 (running gait model).
// Racquet and field sports: published kinetic-chain and match movement research (PMC2577490, PMC7205924, PMC3786235).
// The calorie rates continue the quick logger's rough estimates, using moderate activities from the 2024 Adult Compendium as a reference.
export const trainingActivities: TrainingActivityDefinition[] = [
  { label: "Walking", aliases: ["walk", "walked", "brisk walk", "berjalan"], muscles: ["quads", "glutes", "hamstrings", "calves"], caloriesPerMinute: 4 },
  { label: "Running", aliases: ["run", "ran", "jog", "jogged", "jogging", "treadmill run", "berlari"], muscles: ["quads", "glutes", "hamstrings", "calves"], caloriesPerMinute: 10 },
  { label: "Cycling", aliases: ["cycle", "cycled", "bike", "biked", "biking", "bicycling", "bike ride", "spin class", "berbasikal"], muscles: ["quads", "glutes", "hamstrings", "calves"], caloriesPerMinute: 8 },
  { label: "Swimming", aliases: ["swim", "swam", "lap swimming", "swimming laps", "pool swimming", "pool laps", "open water swim", "open water swimming", "freestyle swimming", "swimming freestyle", "berenang"], muscles: ["shoulders", "back", "chest", "core", "glutes"], caloriesPerMinute: 7 },
  { label: "Hiking", aliases: ["hike", "hiked", "trekking", "trail hike", "mendaki"], muscles: ["quads", "glutes", "hamstrings", "calves"], caloriesPerMinute: 6 },
  { label: "Rowing", aliases: ["rowed", "rowing machine", "indoor rowing", "rowing ergometer", "mendayung"], muscles: ["quads", "glutes", "hamstrings", "back", "shoulders", "biceps", "core"], caloriesPerMinute: 7 },
  { label: "Football (soccer)", aliases: ["soccer", "futsal", "bola sepak"], muscles: ["quads", "glutes", "hamstrings", "calves", "core"], caloriesPerMinute: 8 },
  { label: "Badminton", aliases: ["shuttlecock", "bulu tangkis"], muscles: ["quads", "glutes", "calves", "shoulders", "core"], caloriesPerMinute: 6 },
  { label: "Tennis", aliases: ["lawn tennis"], muscles: ["quads", "glutes", "calves", "shoulders", "core"], caloriesPerMinute: 7 },
];

function normalizedActivityName(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const activityNames = trainingActivities.flatMap(activity => [activity.label, ...activity.aliases].map(name => ({ activity, name: normalizedActivityName(name) })));
const byName = new Map(activityNames.map(({ name, activity }) => [name, activity]));

export function resolveTrainingActivity(label: string) {
  return byName.get(normalizedActivityName(label));
}

export function trainingActivityFromText(text: string) {
  const normalized = ` ${normalizedActivityName(text)} `;
  const matches = new Set(activityNames.filter(({ name }) => normalized.includes(` ${name} `)).map(({ activity }) => activity));
  return matches.size === 1 ? [...matches][0] : undefined;
}
