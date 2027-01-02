import type { ActivityVolume } from "./trainingActivities";

export const trainingMuscles = [
  { id: "quads", name: "Quads", view: "front" },
  { id: "glutes", name: "Glutes", view: "back" },
  { id: "hamstrings", name: "Hamstrings", view: "back" },
  { id: "calves", name: "Calves", view: "back" },
  { id: "back", name: "Back", view: "back" },
  { id: "chest", name: "Chest", view: "front" },
  { id: "shoulders", name: "Shoulders", view: "front" },
  { id: "biceps", name: "Biceps", view: "front" },
  { id: "triceps", name: "Triceps", view: "back" },
  { id: "core", name: "Core", view: "front" },
  { id: "adductors", name: "Inner thighs", view: "front" },
  { id: "forearms", name: "Forearms", view: "front" },
] as const;

export type TrainingMuscle = typeof trainingMuscles[number]["id"];
export type Training3DAccess = { week: boolean; squat: boolean; replay?: boolean };
export type TrainingWeekSession = {
  id: string;
  day: string;
  title: string;
  exercises: { name: string; sets: number | null; muscles: TrainingMuscle[] }[];
  activity?: { minutes: number | null; volume?: ActivityVolume; muscles: TrainingMuscle[]; movement?: string };
};
export type TrainingWeek3D = {
  sports?: boolean;
  weekStart: string;
  currentWeekStart: string;
  timezone: string;
  truncated: boolean;
  selectedDay?: string;
  selectedWorkout?: TrainingWeekSession;
  sessions: TrainingWeekSession[];
};

export function summarizeTrainingCoverage(sessions: TrainingWeek3D["sessions"]) {
  const muscles = Object.fromEntries(trainingMuscles.map(({ id }) => [id, 0])) as Record<TrainingMuscle, number>;
  const activityMuscles = { ...muscles };
  let sets = 0;
  let unmappedSets = 0;
  let uncountedExercises = 0;
  let activities = 0;
  let activityMinutes = 0;
  for (const session of sessions) {
    if (session.activity) {
      activities++;
      activityMinutes += session.activity.minutes ?? 0;
      for (const muscle of session.activity.muscles) activityMuscles[muscle]++;
    }
    for (const exercise of session.exercises) {
      if (exercise.sets === null) {
        uncountedExercises++;
        continue;
      }
      sets += exercise.sets;
      if (!exercise.muscles.length) unmappedSets += exercise.sets;
      for (const muscle of exercise.muscles) muscles[muscle] += exercise.sets;
    }
  }
  return { sets, muscles, unmappedSets, uncountedExercises, activities, activityMinutes, activityMuscles };
}
