import type { TrainingMuscle } from "./trainingWeek3D";

type TrainingActivityDefinition = {
  label: string;
  aliases: string[];
  muscles: TrainingMuscle[];
  movement: string;
  caloriesPerMinute: number;
  swim?: boolean;
  distance?: boolean;
};

// Representative regions for a typical full movement. See docs/activity-muscle-evidence.md.
// The rates are the quick logger's rough estimates, independent of the muscle map.
const legs: TrainingMuscle[] = ["quads", "glutes", "hamstrings", "calves"];
const swim: TrainingMuscle[] = ["shoulders", "back", "chest", "core", "quads", "hamstrings"];
const swimming = { swim: true, distance: true, caloriesPerMinute: 7 };
export const trainingActivities: TrainingActivityDefinition[] = [
  { label: "Walking", aliases: ["walk", "walked", "brisk walk", "berjalan"], muscles: legs, caloriesPerMinute: 4, distance: true,
    movement: "Your hips and thighs support each step. Your calves help push you forward." },
  { label: "Running", aliases: ["run", "ran", "jog", "jogged", "jogging", "treadmill run", "berlari"], muscles: legs, caloriesPerMinute: 10, distance: true,
    movement: "Your thighs and glutes help absorb each landing. Your calves help drive the next stride." },
  { label: "Cycling", aliases: ["cycle", "cycled", "bike", "biked", "biking", "bicycling", "bike ride", "spin class", "berbasikal"], muscles: legs, caloriesPerMinute: 8, distance: true,
    movement: "Your quads and glutes drive the downstroke. Your hamstrings and calves help control the pedal stroke." },
  { ...swimming, label: "Swimming", aliases: ["swim", "swam", "lap swimming", "swimming laps", "pool swimming", "pool laps", "open water swim", "open water swimming", "berenang"], muscles: swim,
    movement: "This is a general swim estimate. Choose a stroke when logging for a more specific view." },
  { ...swimming, label: "Swimming · Breaststroke", aliases: ["breaststroke", "breast stroke", "gaya dada", "gaya katak"], muscles: [...swim, "adductors", "biceps"],
    movement: "Your quads drive the kick and your inner thighs bring your legs together. Your chest and back power the pull." },
  { ...swimming, label: "Swimming · Freestyle", aliases: ["freestyle", "free style", "front crawl", "gaya bebas"], muscles: [...swim, "triceps", "glutes"],
    movement: "Your chest, back and triceps power the pull. Your core controls rotation as your legs flutter kick." },
  { ...swimming, label: "Swimming · Backstroke", aliases: ["backstroke", "back stroke", "back crawl", "gaya belakang", "kuak lentang"], muscles: [...swim, "glutes", "biceps", "triceps"],
    movement: "Your back and chest drive the pull. Your shoulders recover each arm as your legs flutter kick and your core controls rotation." },
  { ...swimming, label: "Swimming · Butterfly", aliases: ["butterfly", "butterfly stroke", "gaya kupu kupu"], muscles: [...swim, "glutes", "triceps"],
    movement: "Your chest and back drive both arms together. Your core controls the body wave as your thighs and glutes power the dolphin kick." },
  { label: "Hiking", aliases: ["hike", "hiked", "trekking", "trail hike", "mendaki"], muscles: legs, caloriesPerMinute: 6, distance: true,
    movement: "Your glutes and calves help on climbs. Your quads help brake each step downhill. The slope changes the demand." },
  { label: "Rowing", aliases: ["rowed", "rowing machine", "indoor rowing", "rowing ergometer", "mendayung"], muscles: [...legs, "back", "shoulders", "biceps", "triceps", "core"], caloriesPerMinute: 7, distance: true,
    movement: "Your legs start the drive. Your trunk transfers force to your back and arms, then your triceps extend your arms on recovery." },
  { label: "Football (soccer)", aliases: ["football", "soccer", "futsal", "bola sepak"], muscles: [...legs, "adductors", "core"], caloriesPerMinute: 8,
    movement: "Running and changing direction use your legs. Your inner thighs and trunk help control the kick." },
  { label: "Badminton", aliases: ["shuttlecock", "bulu tangkis"], muscles: [...legs, "shoulders", "core", "back", "chest", "triceps"], caloriesPerMinute: 6,
    movement: "Your legs brake and push off during lunges. Your trunk, shoulder and arm coordinate the overhead smash." },
  { label: "Tennis", aliases: ["lawn tennis"], muscles: [...legs, "shoulders", "core", "chest", "triceps"], caloriesPerMinute: 7,
    movement: "Your legs and trunk transfer force into your shoulder and arm during serves. The mix of strokes changes which muscles contribute." },
];

function normalizedActivityName(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const activityNames = trainingActivities.flatMap(activity => [activity.label, ...activity.aliases].map(name => ({ activity, name: normalizedActivityName(name) })));
const byName = new Map(activityNames.map(({ name, activity }) => [name, activity]));
const generalSwim = byName.get("swimming")!;

// Stored labels must match exactly. A custom name like "table tennis" must never inherit tennis.
export function resolveTrainingActivity(label: string) {
  const normalized = normalizedActivityName(label);
  const direct = byName.get(normalized);
  if (direct) return direct;
  const stroke = byName.get(normalized.replace(/^(?:swim|swimming) | (?:swim|swimming)$/g, ""));
  return stroke?.swim ? stroke : undefined;
}

function matchActivity(text: string) {
  const normalized = " " + normalizedActivityName(text) + " ";
  const matches = new Set(activityNames.filter(({ name }) => normalized.includes(" " + name + " ")).map(({ activity }) => activity));
  if (!matches.size) return;
  if (/\b(?:not|never|didn t|didnt|no|instead of|skipped|tomorrow|plan to|tidak|tak)\b/.test(normalized)) return null;
  if (/\b(?:table tennis|american football|australian football|walking lunges?|walking plank|walk outs?|farmer(?: ?s)? walk|dumbbell|barbell|motor ?bike|freestyle wrestling|butterfly (?:stretch|machine|press|sit ups?))\b/.test(normalized)) return null;
  if (/\b(?:kick ?board|pull buoy|kicks? only|only kicks?|pull only|arms only|legs only|drills?|medley)\b/.test(normalized)) return null;
  if ([...matches].some(activity => activity.swim && activity !== generalSwim)) matches.delete(generalSwim);
  if (matches.size !== 1) return null;
  const activity = [...matches][0];
  // "Butterfly" and "freestyle" also describe other sports and exercises.
  if (activity.swim && /\b(?:butterfly|free ?style)\b/.test(normalized) &&
      !/\b(?:swim|swam|swimming|berenang|laps?|lengths?|pool|stroke|water)\b/.test(normalized)) return null;
  return activity;
}

export function trainingActivityFromText(text: string) {
  return matchActivity(text) ?? undefined;
}

export function needsActivityReview(text: string) {
  return matchActivity(text) === null;
}

export const activityVolumeUnits = ["lap", "length", "m", "km", "yd", "mi"] as const;
export type ActivityVolume = { value: number; unit: typeof activityVolumeUnits[number] };

export function isActivityVolume(volume: unknown, label: string): volume is ActivityVolume {
  if (!volume || typeof volume !== "object") return false;
  const { value, unit } = volume as ActivityVolume;
  const activity = resolveTrainingActivity(label);
  if (!activity?.distance || !activityVolumeUnits.includes(unit) || !Number.isFinite(value) || value <= 0 || value > 1_000_000) return false;
  if (unit === "lap" || unit === "length") return Number.isInteger(value) && (unit === "lap" || Boolean(activity.swim));
  return true;
}

export function formatActivityVolume({ value, unit }: ActivityVolume) {
  const plural = value !== 1 && (unit === "lap" || unit === "length");
  return value + " " + unit + (plural ? "s" : "");
}

const smallCounts = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

function explicitVolume(text: string, label: string): ActivityVolume | undefined {
  // A pool size, lap convention, pace or interval is not a total distance.
  if (/\d\s*(?:x|×|[-–]|to)\s*\d|(?:^|\s)[-−]\s*\d|(?:per|\/)\s*(?:lap|length)\b/i.test(text)) return;
  const laps = [...text.matchAll(/\b([a-z]+|\d+(?:\.\d+)?)\s*(laps?|lengths?|pusingan)\b/gi)];
  if (laps.length) {
    if (laps.length !== 1) return;
    const token = laps[0][1].toLowerCase();
    const before = text.slice(0, laps[0].index);
    if (/(?:\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point|to|or)|\d)\s*[-–]?\s*$/i.test(before)) return;
    const value = /^[a-z]/.test(token) ? smallCounts.indexOf(token) : Number(token);
    const volume = { value, unit: /^length/i.test(laps[0][2]) ? "length" : "lap" };
    return isActivityVolume(volume, label) ? volume : undefined;
  }
  const distances = [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(km|k|kilomet(?:er|re)s?|m|met(?:er|re)s?|yards?|yds?|miles?|mi)\b(?!\s*(?:pool|track|\/|per\b|each\b))/gi)];
  if (distances.length !== 1 || /\b(?:pool|track)\s*(?:length|size)?\s*[:=]?\s*\d/i.test(text)) return;
  const raw = distances[0][2].toLowerCase();
  const unit = raw.startsWith("k") ? "km" : raw.startsWith("y") ? "yd" : raw.startsWith("mi") ? "mi" : "m";
  const volume = { value: Number(distances[0][1]), unit };
  return isActivityVolume(volume, label) ? volume : undefined;
}

export function explicitActivityMinutes(text: string) {
  if (/\d\s*(?:x|×|[-–]|to)\s*\d|(?:^|\s)[-−]\s*\d|\b(?:pace|rest|per|each)\b|\d\s*(?:min\w*|h\w*)\s*\//i.test(text)) return;
  const times = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|minit|hours?|hrs?|h|jam)(?=\b|\d)/gi)];
  if (!times.length || times.length > 2) return;
  const hours = (unit: string) => /^(?:h|jam)/i.test(unit);
  if (times.length === 2 && (!hours(times[0][2]) || hours(times[1][2]))) return;
  const minutes = Math.round(times.reduce((sum, [, amount, unit]) => sum + Number(amount) * (hours(unit) ? 60 : 1), 0));
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : undefined;
}

export function activityDetailsFromText(text: string) {
  const activity = trainingActivityFromText(text);
  if (!activity) return;
  const quantities = text.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(\d),(?=\d)/g, "$1.").replace(/(^|\s)\.(?=\d)/g, "$10.");
  return { activity, minutes: explicitActivityMinutes(quantities), volume: activity.distance ? explicitVolume(quantities, activity.label) : undefined };
}
