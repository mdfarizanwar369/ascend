import { estimateWorkoutDurationMinutes, type AdaptiveExerciseTarget, type AdaptiveProgrammeSetup, type AdaptiveProgrammeProgress } from "@ascend/shared";
import { z } from "zod";
import type { CoachWorkoutPlan } from "../integrations/openai";
import { OWNER_EXERCISE_PILOT_CATALOG } from "./ownerExercisePilotCatalog";
import { programmeExerciseOptions, type CatalogExercise } from "./workoutPlanQualityService";

const programmeWeeks = 4;

type Exercise = CoachWorkoutPlan["exercises"][number];
type WeeklySession = { title: string; exercises: Exercise[] };
export type AdaptiveProgramme = { setup: AdaptiveProgrammeSetup; sessions: WeeklySession[] };
export type ProgrammeEvidence = { workout: CoachWorkoutPlan; metadata: Record<string, unknown> };

const replySchema = z.object({
  sessions: z.array(z.object({
    exercises: z.array(z.object({ name: z.string(), sets: z.number().int().min(1).max(3) }))
  }))
});

const fullBodyPatterns = [
  ["squat", "push", "pull", "hinge", "core"],
  ["hinge", "pull", "push", "single_leg", "core"],
  ["squat", "pull", "push", "single_leg", "core"]
];
const fourDayPatterns = [
  { title: "Upper A", patterns: ["push", "pull", "core", "push", "pull"] },
  { title: "Lower A", patterns: ["squat", "hinge", "single_leg", "core", "lower accessory"] },
  { title: "Upper B", patterns: ["pull", "push", "core", "pull", "push"] },
  { title: "Lower B", patterns: ["hinge", "squat", "single_leg", "core", "lower accessory"] }
];
const lowerAccessoryTargets = ["quads", "hamstrings", "glutes", "calves", "adductors", "tibialis"];
const ownerExercises = new Map(OWNER_EXERCISE_PILOT_CATALOG.map(exercise => [exercise.name, exercise]));

function midpointMinutes(duration: string) {
  const [min, max = min] = duration.match(/\d+/g)?.map(Number) ?? [];
  return Math.floor((min + max) / 2);
}

function matchesSlot(exercise: CatalogExercise, pattern: string) {
  if (pattern === "lower accessory" || pattern === "upper accessory") {
    if (exercise.pattern !== "accessory" || !exercise.target) return false;
    return lowerAccessoryTargets.includes(exercise.target) === (pattern === "lower accessory");
  }
  return exercise.pattern === pattern;
}

export async function createAdaptiveProgramme(
  setup: AdaptiveProgrammeSetup,
  generate?: (context: unknown) => Promise<unknown>
): Promise<AdaptiveProgramme> {
  const pilot = setup.ownerExerciseEquipment === undefined ? undefined
    : { equipment: setup.ownerExerciseEquipment, experience: setup.experience };
  const catalog = programmeExerciseOptions(setup.equipment, pilot).filter(exercise =>
    exercise.reps || pilot && ownerExercises.has(exercise.name));
  const minutes = Number(setup.timeAvailable);
  const lowerRep = setup.goal === "strength" && setup.experience === "comfortable" ? 6 : 8;
  const upperRep = setup.goal === "strength" ? 10 : setup.goal === "general_fitness" ? 12 : 15;
  const rest = setup.goal === "strength" ? "90 sec" : "60 sec";
  const split = setup.sessionsPerWeek === 4 ? fourDayPatterns
    : fullBodyPatterns.slice(0, setup.sessionsPerWeek).map((patterns, index) => ({ title: ["Full body A", "Full body B", "Full body C"][index], patterns }));
  const sessions = split.map((session, index) => {
    const patterns = session.patterns.slice(0, minutes === 20 ? 3 : minutes === 30 ? 4 : 5);
    const slots = patterns.map(pattern => ({
      choices: catalog.filter(exercise => matchesSlot(exercise, pattern)).map(exercise => exercise.name),
      maxSets: pattern === "core" || minutes === 20 ? 1 : !pilot && minutes >= 45 && setup.experience === "comfortable" ? 3 : 2
    }));
    if (pilot) {
      const extras: string[] = [];
      if (minutes >= 45) {
        if (session.title.startsWith("Upper")) extras.push("upper accessory");
        else if (session.title.startsWith("Full body")) extras.push(index % 2 === 0 ? "upper accessory" : "lower accessory");
        if (index === split.length - 1) extras.push("cardio");
      }
      if (index === 0) extras.push("mobility");
      for (const pattern of extras) {
        const choices = catalog.filter(exercise => ownerExercises.has(exercise.name) && matchesSlot(exercise, pattern));
        slots.push({ choices: choices.map(exercise => exercise.name), maxSets: 1 });
      }
    }
    return { title: session.title, slots: slots.filter(slot => slot.choices.length > 0) };
  });
  const generateReply = generate ?? (await import("../integrations/openai")).createZoeProgrammeReply;
  const reply = replySchema.parse(await generateReply({
    ...setup, sessions,
    ...(pilot ? { eligiblePilotExercises: catalog.filter(exercise => ownerExercises.has(exercise.name)).map(exercise => exercise.name) } : {})
  }));
  if (reply.sessions.length !== sessions.length) throw new Error("Zoe returned an incomplete programme.");
  return {
    setup,
    sessions: sessions.map((session, index) => {
      const selection = reply.sessions[index].exercises;
      if (selection.length !== session.slots.length || new Set(selection.map(item => item.name)).size !== selection.length) {
        throw new Error("Zoe returned an incomplete or repetitive session.");
      }
      const exercises = selection.map((item, position) => {
        const slot = session.slots[position];
        const entry = catalog.find(exercise => exercise.name === item.name);
        if (!entry || !slot.choices.includes(item.name) || item.sets > slot.maxSets) throw new Error("Zoe returned an unsuitable exercise.");
        const prescribe = (move: CatalogExercise): Exercise => ({
          name: move.name,
          sets: item.sets,
          reps: ownerExercises.has(move.name) ? move.reps : String(lowerRep) + "–" + upperRep + (/each side/i.test(move.reps ?? "") ? " each side" : ""),
          ...(move.duration ? { duration: move.duration } : {}),
          rest: move.pattern === "cardio" || move.pattern === "mobility" ? null : rest,
          note: move.note
        });
        return {
          ...prescribe(entry),
          alternatives: catalog.filter(move => slot.choices.includes(move.name)
            && !selection.some(selected => selected.name === move.name)
            && (!pilot || Boolean(move.duration) === Boolean(entry.duration))
            && (!pilot || entry.pattern !== "accessory" || move.target === entry.target)).map(move => {
              const alternative = prescribe(move);
              if (move.pattern === "cardio" && entry.duration && move.duration) {
                alternative.duration = `${Math.min(midpointMinutes(entry.duration), midpointMinutes(move.duration))} min`;
              }
              return alternative;
            })
        };
      });
      if (estimateWorkoutDurationMinutes(exercises) > minutes) throw new Error("Zoe returned a session that exceeds the chosen time.");
      return { title: session.title, exercises };
    })
  };
}

function observation(metadata: Record<string, unknown>, name: string) {
  if (metadata.evidenceType !== "observed_performance" || !Array.isArray(metadata.exercises)) return null;
  const exercise = metadata.exercises.find(value => value?.name === name);
  if (!exercise) return null;
  const sets = typeof exercise.sets === "number" && Number.isInteger(exercise.sets) && exercise.sets > 0 ? exercise.sets : null;
  const reps: number[] = typeof exercise.reps === "string" && /^\d{1,3}(?:\s*[,/]\s*\d{1,3})*$/.test(exercise.reps)
    ? exercise.reps.split(/[,/]/).map(Number) : [];
  const load = typeof exercise.load === "number" && Number.isFinite(exercise.load) && exercise.load >= 0
    && (exercise.loadUnit === "kg" || exercise.loadUnit === "lb") ? "" + exercise.load + " " + exercise.loadUnit : null;
  if (sets === null && !reps.length && load === null) return null;
  const description = [sets === null ? null : sets + " sets", reps.length ? reps.join(", ") + " reps" : null, load].filter(Boolean).join(" · ");
  const effort = metadata.effortRating;
  return { sets, reps, load, description, effort };
}

const targetRange = (reps: string | null | undefined) => reps?.match(/^(\d+)(?:[-\u2013](\d+))?( each side)?$/);

function adaptExercise(base: Exercise, previous?: ProgrammeEvidence): { exercise: Exercise; target?: AdaptiveExerciseTarget } {
  if (!previous || ownerExercises.get(base.name)?.pattern === "mobility") return { exercise: base };
  const prescribed = previous.workout.exercises.find(item => item.name === base.name);
  const target = targetRange(prescribed?.reps);
  const range = targetRange(base.reps);
  const observed = observation(previous.metadata, base.name);
  const exercise = { ...base, reps: target ? prescribed?.reps : base.reps };
  if (!observed || !target || !range) return { exercise };
  const min = Number(range[1]);
  const max = Number(range[2] ?? range[1]);
  let reps = Math.min(max, Math.max(min, Number(target[1])));
  const allSets = observed.sets === base.sets && observed.reps.length > 0
    && (observed.reps.length === 1 || observed.reps.length === observed.sets);
  const worstSet = Math.min(...observed.reps);
  let reason = "Repeat the target while Zoe gathers a comparable log.";
  let loadTarget = observed.load ? "Use " + observed.load + " as a reference" : undefined;
  if (observed.effort === "too_hard") {
    reps = Math.max(min, Math.min(reps - 1, allSets ? worstSet : reps));
    exercise.reps = String(reps) + (range[3] ?? "");
    reason = "That session felt hard. Keep the effort comfortable and choose a lighter weight if needed.";
  } else if (allSets && observed.load !== null && ["about_right", "too_easy"].includes(String(observed.effort)) && worstSet >= reps) {
    if (worstSet >= max && Number.parseFloat(observed.load) > 0) {
      exercise.reps = String(min) + (range[3] ?? "");
      loadTarget = "Try the smallest available increase from " + observed.load + " if your reps stayed controlled";
      reason = "You reached the top of the rep range on every set.";
    } else if (worstSet < max) {
      exercise.reps = String(worstSet + 1) + (range[3] ?? "");
      reason = "You reached the target on every set. Try one more rep per set at the same weight.";
    }
  }
  return { exercise, target: { exercise: base.name, lastLogged: observed.description, reason, loadTarget } };
}

export function adaptiveProgrammeProgress(
  plan: AdaptiveProgramme,
  completed: number,
  evidence: ProgrammeEvidence[] = []
): AdaptiveProgrammeProgress {
  const frequency = plan.setup.sessionsPerWeek;
  const finished = completed >= frequency * programmeWeeks;
  return {
    week: Math.min(programmeWeeks, Math.floor(completed / frequency) + 1),
    totalWeeks: programmeWeeks,
    finished,
    sessionsPerWeek: frequency,
    nextSession: finished ? "" : plan.sessions[completed % frequency].title,
    goal: plan.setup.goal,
    sessions: plan.sessions.map(session => ({
      title: session.title,
      exercises: session.exercises.map(exercise => exercise.name),
      minutes: estimateWorkoutDurationMinutes(session.exercises)
    })),
    comparisons: finished ? reviewComparisons(plan, evidence) : []
  };
}

function reviewComparisons(plan: AdaptiveProgramme, evidence: ProgrammeEvidence[]) {
  const names = [...new Set(plan.sessions.flatMap(session => session.exercises.map(exercise => exercise.name)))];
  return names.flatMap(exercise => {
    const history = evidence.map(item => observation(item.metadata, exercise))
      .filter(item => item?.sets && item.reps.length && item.load);
    const first = history[0];
    const latest = history.at(-1);
    return history.length > 1 && first && latest ? [{ exercise, first: first.description, latest: latest.description }] : [];
  }).slice(0, 4);
}

export function adaptiveWorkout(plan: AdaptiveProgramme, completed: number, previous?: ProgrammeEvidence) {
  const frequency = plan.setup.sessionsPerWeek;
  const week = Math.floor(completed / frequency) + 1;
  const session = plan.sessions[completed % frequency];
  const adapted = session.exercises.map(exercise => adaptExercise(exercise, previous));
  const exercises = adapted.map(item => item.exercise);
  const warmup = /Lower/.test(session.title) ? "Practice a few easy reps of your first lower-body movement."
    : "Practice a few easy reps of your first movement.";
  const workout: CoachWorkoutPlan = {
    title: session.title,
    intro: "Week " + week + " of your Zoe programme.",
    estimatedDurationMinutes: estimateWorkoutDurationMinutes(exercises),
    focus: session.title,
    intensity: "moderate",
    warmup: ["3 minutes of easy walking", warmup],
    exercises,
    cooldown: ["2 minutes of easy walking", "Finish with slow breathing"],
    coachTip: "Log the sets, reps and weight you actually used so Zoe can adjust your next session.",
    disclaimer: "Stop if an exercise causes pain.",
    experienceVersion: 2
  };
  return {
    workout,
    prescription: { week, targets: adapted.flatMap(item => item.target ? [item.target] : []) }
  };
}
