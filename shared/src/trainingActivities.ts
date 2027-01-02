import type { TrainingMuscle } from "./trainingWeek3D";

export type TrainingActivityDefinition = {
  label: string;
  aliases: string[];
  muscles: TrainingMuscle[];
  movement: string;
  category: string;
  unit?: "round" | "game" | "hole";
  caloriesPerMinute?: number;
  swim?: boolean;
  distance?: boolean;
};

function normalizedActivityName(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export const activityVolumeUnits = ["lap", "length", "m", "km", "yd", "mi", "game", "set", "round", "hole", "rep"] as const;
export type ActivityVolume = { value: number; unit: typeof activityVolumeUnits[number] };

export function activityUnits(activity: TrainingActivityDefinition): ActivityVolume["unit"][] {
  if (activity.swim) return ["lap", "length", "m", "km", "yd", "mi"];
  if (activity.distance) return ["km", "m", "yd", "mi", "lap"];
  if (activity.unit === "game") return ["game", "set"];
  if (activity.unit === "round") return ["round", "rep"];
  if (activity.unit === "hole") return ["hole"];
  return [];
}

export function formatActivityVolume({ value, unit }: ActivityVolume) {
  const plural = value !== 1 && !["m", "km", "yd", "mi"].includes(unit);
  return value + " " + unit + (plural ? "s" : "");
}

const smallCounts = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

export function explicitActivityMinutes(text: string) {
  if (/\d\s*(?:x|×|[-–]|to)\s*\d|(?:^|\s)[-−]\s*\d|\b(?:pace|rest|per|each)\b|\d\s*(?:min\w*|h\w*)\s*\//i.test(text)) return;
  text = text.replace(/\b(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?=hours?|minutes?|mins?|hrs?|jam|minit)/gi,
    (_, word: string) => String(/^an?$/i.test(word) ? 1 : smallCounts.indexOf(word.toLowerCase())) + " ");
  const times = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|minit|hours?|hrs?|h|jam)(?=\b|\d)/gi)];
  if (!times.length || times.length > 2) return;
  const hours = (unit: string) => /^(?:h|jam)/i.test(unit);
  if (times.length === 2 && (!hours(times[0][2]) || hours(times[1][2]))) return;
  const minutes = Math.round(times.reduce((sum, [, amount, unit]) => sum + Number(amount) * (hours(unit) ? 60 : 1), 0));
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : undefined;
}

export function createActivityLibrary(trainingActivities: TrainingActivityDefinition[]) {
  const names = trainingActivities.flatMap(activity => [activity.label, ...activity.aliases].map(name => ({ activity, name: normalizedActivityName(name) })));
  const byName = new Map(names.map(({ name, activity }) => [name, activity]));
  const variants = trainingActivities.flatMap(activity => {
    const [sport, variant] = activity.label.split(" · ");
    if (!variant) return [];
    return [{ activity, sport: normalizedActivityName(sport), variant: normalizedActivityName(variant) }];
  });
  function resolveTrainingActivity(label: string) {
    const normalized = normalizedActivityName(label);
    const direct = byName.get(normalized);
    if (direct) return direct;
    const stroke = byName.get(normalized.replace(/^(?:swim|swimming) | (?:swim|swimming)$/g, ""));
    return stroke?.swim ? stroke : undefined;
  }

  function matchActivity(text: string) {
    const normalized = " " + normalizedActivityName(text) + " ";
    if (!normalized.trim()) return;
    if (/\b(?:not|never|didn t|didnt|no|instead of|tomorrow|plan to|tidak|tak|american football|australian football|walking plank|walk outs?|dumbbell|motor ?bike|butterfly (?:stretch|machine|press|sit ups?)|medley)\b/.test(normalized)) return null;
    if (/\bskipped\b(?! rope)/.test(normalized)) return null;
    if (/\bwalking lunges?\b/.test(normalized) && !normalized.includes(" weighted walking lunges ")) return null;
    const exact = byName.get(normalized.trim());
    if (exact && normalizedActivityName(exact.label) === normalized.trim()) return exact;
    // Only suppress a general term inside a longer phrase, e.g. tennis within table tennis.
    const hits = names.filter(({ name }) => normalized.includes(" " + name + " "));
    const matches = new Set(hits.filter(hit => !hits.some(other => hit.name !== other.name && (" " + other.name + " ").includes(" " + hit.name + " "))).map(hit => hit.activity));
    const remove = (label: string) => {
      const parent = byName.get(label);
      if (parent) matches.delete(parent);
    };
    for (const { activity, sport, variant } of variants) {
      const parent = byName.get(sport);
      if (parent && matches.has(parent) && normalized.includes(" " + variant + " ") &&
        ![...matches].some(other => other !== parent && normalizedActivityName(other.label).includes(variant))) matches.add(activity);
    }
    for (const activity of [...matches]) {
      if (activity.label.includes(" · ")) remove(normalizedActivityName(activity.label.split(" · ")[0]));
      if (activity.label === "Futsal") remove("football");
      if (activity.label === "BMX racing") remove("cycling");
    }
    if (!matches.size) return;
    if (matches.size !== 1) return null;
    const activity = [...matches][0];
    if (activity.swim) {
      if (/\b(?:kick ?board|pull buoy|kicks? only|only kicks?|pull only|arms only|legs only|drills?)\b/.test(normalized)
        && !/ kick$| pull$/i.test(activity.label)) return null;
      if (/\b(?:butterfly|free ?style|flutter kicks?)\b/.test(normalized) && !/ kick$| pull$/i.test(activity.label) &&
        !/\b(?:swim|swam|swimming|berenang|laps?|lengths?|pool|stroke|water|kickboard|buoy)\b/.test(normalized)) return null;
    }
    return activity;
  }

  function trainingActivityFromText(text: string) { return matchActivity(text) ?? undefined; }
  function needsActivityReview(text: string) { return matchActivity(text) === null; }

  function isActivityVolume(volume: unknown, label: string): volume is ActivityVolume {
    if (!volume || typeof volume !== "object") return false;
    const { value, unit } = volume as ActivityVolume;
    const activity = resolveTrainingActivity(label);
    if (!activity || !activityVolumeUnits.includes(unit) || !Number.isFinite(value) || value <= 0 || value > 1_000_000) return false;
    if (unit === "round" || unit === "game" || unit === "hole" || unit === "set" || unit === "rep") {
      return Number.isInteger(value) && activityUnits(activity).includes(unit);
    }
    if (!activity.distance) return false;
    if (unit === "lap" || unit === "length") return Number.isInteger(value) && (unit === "lap" || Boolean(activity.swim));
    return true;
  }

  function explicitVolume(text: string, label: string): ActivityVolume | undefined {
    // A pool size, lap convention, pace or interval is not a total distance.
    if (/\d\s*(?:x|×|[-–]|to)\s*\d|(?:^|\s)[-−]\s*\d|(?:per|\/)\s*(?:lap|length)\b/i.test(text)) return;
    const laps = [...text.matchAll(/\b([a-z]+|\d+(?:\.\d+)?)\s*(laps?|lengths?|pusingan|rounds?|games?|holes?|sets?|reps?)\b/gi)];
    if (laps.length) {
      if (laps.length !== 1) return;
      const token = laps[0][1].toLowerCase();
      const before = text.slice(0, laps[0].index);
      if (/(?:\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point|to|or)|\d)\s*[-–]?\s*$/i.test(before)) return;
      const value = /^[a-z]/.test(token) ? smallCounts.indexOf(token) : Number(token);
      const tokenUnit = laps[0][2].toLowerCase();
      const volume = { value, unit: tokenUnit === "pusingan" ? "lap" : tokenUnit.replace(/s$/, "") };
      return isActivityVolume(volume, label) ? volume : undefined;
    }
    const distances = [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(km|k|kilomet(?:er|re)s?|m|met(?:er|re)s?|yards?|yds?|miles?|mi)\b(?!\s*(?:pool|track|\/|per\b|each\b))/gi)];
    if (distances.length !== 1 || /\b(?:pool|track)\s*(?:length|size)?\s*[:=]?\s*\d/i.test(text)) return;
    const raw = distances[0][2].toLowerCase();
    const unit = raw.startsWith("k") ? "km" : raw.startsWith("y") ? "yd" : raw.startsWith("mi") ? "mi" : "m";
    const volume = { value: Number(distances[0][1]), unit };
    return isActivityVolume(volume, label) ? volume : undefined;
  }

  function activityDetailsFromText(text: string) {
    const activity = trainingActivityFromText(text);
    if (!activity) return;
    const quantities = text.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(\d),(?=\d)/g, "$1.").replace(/(^|\s)\.(?=\d)/g, "$10.");
    return { activity, minutes: explicitActivityMinutes(quantities), volume: activityUnits(activity).length ? explicitVolume(quantities, activity.label) : undefined };
  }

  return { resolveTrainingActivity, trainingActivityFromText, needsActivityReview, isActivityVolume, activityDetailsFromText };
}
