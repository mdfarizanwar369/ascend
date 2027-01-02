import { resolveV2WorkoutExerciseVisual, type Training3DAccess, type TrainingMuscle, type TrainingWeek3D } from "@ascend/shared";
import { isActivityVolume, resolveTrainingActivity } from "./trainingActivityCatalog";
import { env } from "../config/env";
import { query } from "../db/pool";
import { localDateKey } from "./athleteService";
import { workoutEvidenceTypeForSource } from "./workoutProgressionEngine";

export type TrainingWorkoutRow = { id: string; day: string; metadata: Record<string, unknown> | null };

export const maxTrainingWeekSessions = 300;
const defaultTimezone = "Asia/Kuala_Lumpur";
const musclePatterns: [TrainingMuscle, RegExp][] = [
  ["quads", /\b(?:quads|quadriceps)\b/i],
  ["glutes", /\bglutes?\b/i],
  ["hamstrings", /\bhamstrings?\b/i],
  ["calves", /\bcalves\b/i],
  ["back", /\b(?:upper back|mid[- ]back|middle back|lats|rhomboids)\b/i],
  ["chest", /\b(?:chest|pectorals)\b/i],
  ["shoulders", /\b(?:shoulders?|deltoids?|delts?)\b/i],
  ["biceps", /\bbiceps\b/i],
  ["triceps", /\btriceps\b/i],
  ["core", /\b(?:core|abs|abdominals|obliques)\b/i],
];

export function training3DAccess(isPlatformOwner: boolean): Training3DAccess {
  const available = isPlatformOwner || env.TRAINING_3D_PUBLIC;
  const comparison = available && env.SQUAT_COMPARISON_OWNER_PILOT;
  return {
    week: available && env.TRAINING_WEEK_3D_OWNER_PILOT,
    squat: comparison,
    replay: comparison && env.TRAINING_POSE_REPLAY_OWNER_PILOT,
  };
}

export function isMonday(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1;
}

function mondayOf(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export function getTrainingWeekPeriod(timezone: string, requestedWeek?: string, now = new Date()) {
  const currentWeekStart = mondayOf(localDateKey(now, timezone));
  const weekStart = requestedWeek ?? currentWeekStart;
  if (!isMonday(weekStart) || weekStart > currentWeekStart || weekStart < "2000-01-01") return null;
  return { weekStart, currentWeekStart };
}

function entry(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function count(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100 ? value : null;
}

function mappedMuscles(name: string): TrainingMuscle[] {
  const resolved = resolveV2WorkoutExerciseVisual(name);
  if (resolved.status !== "resolved") return [];
  const { movementPattern, targetMuscles } = resolved.exercise;
  if (/\b(?:stretch|mobility|resting|warm[- ]?up|cardio|walk|cycling|running|rowing ergometer)\b/i.test(movementPattern)) return [];
  return musclePatterns.filter(([, pattern]) => pattern.test(targetMuscles)).map(([id]) => id);
}

export function summarizeTrainingSessions(rows: TrainingWorkoutRow[], includeActivities = false): TrainingWeek3D["sessions"] {
  const seen = new Set<string>();
  const sessions: TrainingWeek3D["sessions"] = [];
  for (const { id, day, metadata } of rows) {
    if (!metadata) continue;
    const completionKey = typeof metadata.workoutCompletionKey === "string" && metadata.workoutCompletionKey
      ? metadata.workoutCompletionKey : id;
    if (seen.has(completionKey)) continue;
    if (!Array.isArray(metadata.exercises) || !metadata.exercises.length) {
      const title = typeof metadata.activityType === "string" ? metadata.activityType.trim().slice(0, 100) : "";
      if (!includeActivities || !title) continue;
      const duration = metadata.durationMinutes;
      const minutes = typeof duration === "number" && Number.isSafeInteger(duration) && duration > 0 ? duration : null;
      const volume = isActivityVolume(metadata.activityVolume, title) ? metadata.activityVolume : undefined;
      if (!minutes && !volume) continue;
      const activity = resolveTrainingActivity(title);
      sessions.push({ id, day, title, exercises: [], activity: { minutes, ...(volume && { volume: { value: volume.value, unit: volume.unit } }),
        ...(activity && { movement: activity.movement }), muscles: activity?.muscles ?? [] } });
      seen.add(completionKey);
      continue;
    }
    const source = typeof metadata.source === "string" ? metadata.source : undefined;
    const evidence = workoutEvidenceTypeForSource(source);
    const observed = evidence === "observed_performance";
    if (!observed && evidence !== "completed_plan" && !metadata.workoutTitle) continue;
    const exercises = [];
    for (const raw of metadata.exercises.slice(0, 100)) {
      const exercise = entry(raw);
      if (!exercise || typeof exercise.name !== "string" || !exercise.name.trim()) continue;
      const name = exercise.name.trim().slice(0, 120);
      if (exercise.warmup === true || exercise.setType === "warmup") continue;
      const details = Array.isArray(exercise.setDetails) ? exercise.setDetails.map(entry).filter(detail => detail !== undefined) : [];
      const recorded = count(exercise.completedSets) ?? (observed ? count(exercise.sets) : null);
      const performedDetails = observed && details.length > 0 && details.every(detail =>
        typeof detail.reps === "string" && detail.reps.trim() || count(detail.durationValue) !== null);
      const total = recorded ?? (performedDetails ? count(details.length) : null);
      const warmups = total !== null && details.length === total ? details.filter(detail => detail.setType === "warmup").length : 0;
      const sets = total === null ? null : total - warmups;
      if (sets === 0) continue;
      exercises.push({ name, sets, muscles: mappedMuscles(name) });
    }
    if (!exercises.length) continue;
    seen.add(completionKey);
    const title = typeof metadata.workoutTitle === "string" && metadata.workoutTitle.trim() ? metadata.workoutTitle.trim().slice(0, 100) : "Workout";
    sessions.push({ id, day, title, exercises });
  }
  return sessions;
}

function savedWorkoutFor3D(workout: TrainingWorkoutRow, includeActivities: boolean) {
  const session = summarizeTrainingSessions([workout], includeActivities)[0];
  if (session?.activity?.muscles.length || session?.exercises.some(exercise => exercise.sets !== null && exercise.muscles.length > 0)) return session;
}

export function getTraining3DWorkoutId(isPlatformOwner: boolean, workout: { id: string; metadata: Record<string, unknown> }) {
  return training3DAccess(isPlatformOwner).week && savedWorkoutFor3D({ ...workout, day: "" }, isPlatformOwner) ? workout.id : undefined;
}

export async function getTrainingWeek3D(userId: string, requestedWeek?: string, now = new Date(), workoutId?: string, isPlatformOwner = false): Promise<TrainingWeek3D | null> {
  const settings = await query<{ timezone: string }>(
    "select timezone from health_activity_settings where user_id = $1", [userId]
  );
  const configuredTimezone = settings.rows[0]?.timezone;
  let timezone = defaultTimezone;
  if (configuredTimezone) {
    try {
      timezone = new Intl.DateTimeFormat("en", { timeZone: configuredTimezone }).resolvedOptions().timeZone;
    } catch { /* Invalid legacy settings use the default. */ }
  }
  if (workoutId) {
    const { rows: [workout] } = await query<TrainingWorkoutRow>(
      `select id, to_char(created_at at time zone $3, 'YYYY-MM-DD') as day, metadata
       from analytics_events
       where user_id = $1 and id = $2 and event_name = 'burn_log' and created_at <= $4`,
      [userId, workoutId, timezone, now.toISOString()]
    );
    const selectedWorkout = workout && savedWorkoutFor3D(workout, isPlatformOwner);
    if (!selectedWorkout) return null;
    const period = getTrainingWeekPeriod(timezone, mondayOf(workout.day), now);
    if (!period) return null;
    const week = await readTrainingWeekSessions(userId, timezone, period, undefined, isPlatformOwner);
    return { ...week, selectedDay: selectedWorkout.day, selectedWorkout };
  }
  const period = getTrainingWeekPeriod(timezone, requestedWeek, now);
  if (!period) return null;
  return readTrainingWeekSessions(userId, timezone, period, undefined, isPlatformOwner);
}

export async function readTrainingWeekSessions(
  userId: string, timezone: string, period: NonNullable<ReturnType<typeof getTrainingWeekPeriod>>,
  coaching?: { through: Date; gymId: string | null; trainerId: string | null }, isPlatformOwner = false
): Promise<TrainingWeek3D> {
  const includeActivities = !coaching && isPlatformOwner;
  const { rows } = await query<TrainingWorkoutRow>(
    `select id, to_char(created_at at time zone $3, 'YYYY-MM-DD') as day, metadata
     from analytics_events
     where user_id = $1 and event_name = 'burn_log'
       and created_at >= ($2::date::timestamp at time zone $3)
       and created_at < (($2::date + 7)::timestamp at time zone $3)
       ${coaching ? `and created_at <= $5::timestamptz
         and exists (select 1 from users member where member.id = $1 and member.gym_id is not distinct from $6::uuid
           and member.primary_role = 'client' and member.status = 'active'
           and ($7::uuid is null or (member.assigned_trainer_id = $7 and exists (
             select 1 from trainers trainer where trainer.id = $7 and trainer.status = 'active'
           ))))` : ""}
       and (jsonb_typeof(metadata->'exercises') = 'array' ${!includeActivities ? "" : `or (
         jsonb_typeof(metadata->'activityType') = 'string' and (jsonb_typeof(metadata->'durationMinutes') = 'number'
           or jsonb_typeof(metadata->'activityVolume') = 'object')
       )`})
     order by created_at desc, id desc
     limit $4`,
    [userId, period.weekStart, timezone, maxTrainingWeekSessions + 1, ...(coaching ? [coaching.through.toISOString(), coaching.gymId, coaching.trainerId] : [])],
  );
  return {
    ...period, timezone, ...(includeActivities && { sports: true }), truncated: rows.length > maxTrainingWeekSessions,
    sessions: summarizeTrainingSessions(rows.slice(0, maxTrainingWeekSessions), includeActivities),
  };
}
