"use client";

import { SavedWorkout3DLink } from "@/components/training3d/SavedWorkout3DLink";

import { BusyIcon, FeedbackRing } from "@/components/tracking/ActionFeedback";
import { iosFeedback } from "@/lib/iosFeedback";
import { useIosFreeEdition, useIosApp } from "@/lib/appEdition";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Check, CheckCircle2, ChevronDown, ChevronUp, Dumbbell, MessageCircle, RotateCcw, Send, Sparkles, UtensilsCrossed, Zap } from "lucide-react";
import { BackButton } from "@/components/BackButton";
import { StaggerItem, ZoeAvatar } from "@/components/ExperienceVisuals";
import { CoachZoeWorkoutDebrief } from "@/components/coach/CoachZoeWorkoutDebrief";
import type { WorkoutDebriefView } from "@ascend/shared";
import { estimateWorkoutDurationMinutes, preserveTimedSwapDuration, resolveExerciseVisual, resolveV2WorkoutExerciseVisual } from "@ascend/shared";
import { ExerciseVisualCard } from "@/components/coach/ExerciseVisualCard";
import { Exercise3DPilotPreview } from "@/components/coach/Exercise3DPilotPreview";
import { getExerciseComparisonOption, resolveExercise3D, resolveOwnerExercise3DVisual } from "@/lib/exercise3DPilot";
import {
  CoachChatMode,
  GeneratedWorkout,
  DailyWorkout,
  BeginnerProgrammeSummary,
  dismissTodayWorkout,
  WorkoutPlannerGoal,
  WorkoutPlannerLocation,
  getAscendMemory,
  generateTodayWorkout,
  recordWorkoutVisualEvent,
  getTodayWorkout,
  getBeginnerProgramme,
  updateBeginnerProgramme,
  swapTodayWorkoutExercise,
  getBurnLogs,
  getCoachPresence,
  getFoodLogs,
  getGoalStatus,
  getHealthSyncStatus,
  getMe,
  getMyStreak,
  getMySubscription,
  getTodayPriorityRecommendation,
  getWorkoutVisualAccess,
  generateWorkoutDebrief,
  saveCompletedWorkout,
  sendCoachMessage,
  waitForWorkoutDebrief
} from "@/lib/ascendApi";
import { usablePlan } from "@/lib/subscriptionPlan";
import { loadAccountProfile } from "@/lib/accountSession";
import { rememberDashboardRecord } from "@/lib/dataSync";
import { getFirebaseClientAuth, waitForFirebasePersistence } from "@/lib/firebase";
import {
  clearWorkoutSessionDraft,
  readWorkoutSessionDraft,
  workoutDraftExpiration,
  workoutProgressForPlan,
  writeWorkoutSessionDraft,
  type WorkoutSessionExerciseDetails
} from "@/lib/workoutSessionDraft";

import type { AdaptiveProgrammeSetup, OwnerExercisePilotSetup } from "@ascend/shared";
import { AdaptiveProgrammeDetails, AdaptiveProgrammeSetupForm } from "./AdaptiveProgrammePanel";
import { OwnerExercisePilotFields } from "./OwnerExercisePilotFields";

type ChatMessage = {
  role: "assistant" | "user";
  text: string;
};

type WorkoutAnswers = {
  location?: WorkoutPlannerLocation;
  timeAvailable?: "20" | "30" | "45" | "60";
  goal?: WorkoutPlannerGoal;
  equipment?: string;
  ownerExercisePilot?: OwnerExercisePilotSetup;
};

type WorkoutSaveSuccess = {
  workoutTitle: string;
  durationMinutes: number;
  workoutType: string;
  difficulty: string;
  estimatedCaloriesBurned: number;
  caloriesLabel: string;
  coachMessage: string;
  momentumEarned: number;
  training3DWorkoutId?: string;
};

type ObservedExerciseDraft = WorkoutSessionExerciseDetails;
const emptyObservedExercise = (): ObservedExerciseDraft => ({ sets: "", reps: "", load: "", loadUnit: "kg", durationMinutes: "", durationSeconds: "" });

type WorkoutPlannerTime = NonNullable<WorkoutAnswers["timeAvailable"]>;

const starterMessages: ChatMessage[] = [
  {
    role: "assistant",
    text: "Ask about meals, workouts, recovery, habits, or how to make today easier to follow through on."
  }
];

const locationOptions: Array<{ value: WorkoutPlannerLocation; label: string }> = [
  { value: "gym", label: "Gym" },
  { value: "home", label: "Home" },
  { value: "hotel", label: "Hotel" },
  { value: "outdoors", label: "Outdoors" }
];

const timeOptions: Array<{ value: WorkoutPlannerTime; label: string }> = [
  { value: "20", label: "20 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "45", label: "45 minutes" },
  { value: "60", label: "60+ minutes" }
];

const goalOptions: Array<{ value: WorkoutPlannerGoal; label: string }> = [
  { value: "fat_loss", label: "Fat Loss" },
  { value: "muscle_gain", label: "Muscle Gain" },
  { value: "strength", label: "Strength" },
  { value: "general_fitness", label: "General Fitness" },
  { value: "recovery", label: "Recovery" },
  { value: "mobility", label: "Mobility" }
];

const equipmentByLocation: Record<WorkoutPlannerLocation, string[]> = {
  gym: ["Full Gym", "Limited Gym"],
  home: ["Bodyweight", "Dumbbells", "Resistance Bands"],
  hotel: ["Bodyweight", "Dumbbells", "Resistance Bands"],
  outdoors: ["Bodyweight", "Walking or Running Route", "Park Bench or Bars"]
};

const equipmentByLocationV2: Record<WorkoutPlannerLocation, string[]> = {
  gym: ["Full Gym", "Dumbbells at Gym"],
  home: ["Bodyweight", "Dumbbells", "Long Resistance Band", "Sturdy Chair", "Low Step"],
  hotel: ["Bodyweight", "Dumbbells", "Long Resistance Band"],
  outdoors: ["Bodyweight", "Walking or Running Route", "Park Bench", "Low Exercise Bar", "Pull-Up Bar", "Exercise Mat"]
};

const locationVisuals: Record<WorkoutPlannerLocation, string> = {
  gym: "/workouts/location-gym.jpg",
  home: "/workouts/location-home.jpg",
  hotel: "/workouts/location-hotel.jpg",
  outdoors: "/workouts/location-outdoors.jpg"
};

const goalVisuals: Record<WorkoutPlannerGoal, string> = {
  fat_loss: "/workouts/goal-fat-loss.jpg",
  muscle_gain: "/workouts/goal-muscle-gain.jpg",
  strength: "/workouts/goal-strength.jpg",
  general_fitness: "/workouts/goal-general-fitness.jpg",
  recovery: "/workouts/goal-recovery.jpg",
  mobility: "/workouts/goal-mobility.jpg"
};

function workoutHeroImage(answers: WorkoutAnswers) {
  if (answers.goal) return goalVisuals[answers.goal];
  if (answers.location) return locationVisuals[answers.location];
  return locationVisuals.gym;
}

function asNumber(value: string | number | null | undefined) {
  if (value === null || value === undefined) return 0;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function buildTodaysInsight({
  coachPresence,
  foodCountToday,
  totalWorkoutLogs,
  hasJourneyHistory,
  latestWorkoutToday,
  latestWorkoutYesterday,
  streak,
  todaySteps,
  averageSteps7d,
  goalAchieved
}: {
  coachPresence?: string | null;
  foodCountToday: number;
  totalWorkoutLogs: number;
  hasJourneyHistory: boolean;
  latestWorkoutToday: boolean;
  latestWorkoutYesterday: boolean;
  streak: number;
  todaySteps: number;
  averageSteps7d: number;
  goalAchieved: boolean;
}) {
  if (!hasJourneyHistory && totalWorkoutLogs === 0 && foodCountToday === 0 && streak === 0 && todaySteps === 0 && averageSteps7d === 0 && !goalAchieved) {
    return "Welcome to Ascend. Give me one honest check-in today and I'll start coaching from something real.";
  }
  if (!hasJourneyHistory && (foodCountToday + totalWorkoutLogs) >= 1 && streak <= 1 && !goalAchieved) {
    return "Great start. One real check-in is enough to begin building momentum.";
  }
  if (goalAchieved) return "You already hit an important milestone. Today is about protecting the win.";
  if (coachPresence) return coachPresence;
  if (latestWorkoutToday) return "You already trained today. Recovery, water, and protein matter most now.";
  if (latestWorkoutYesterday) return "You trained yesterday. Recovery matters today.";
  if (foodCountToday === 0) return "Protein is your biggest opportunity today.";
  if (streak >= 7) return "One workout today keeps your streak feeling real.";
  if (averageSteps7d > 0 && todaySteps < averageSteps7d) return "A short walk would already move you closer to your usual rhythm.";
  return "One honest action is enough to keep today moving.";
}

function OptionButton({ imageUrl, label, onClick }: { imageUrl?: string; label: string; onClick: () => void }) {
  if (imageUrl) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="ascend-pressable group relative aspect-[1.45/1] overflow-hidden rounded-xl border border-line bg-ink text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime"
      >
        <Image src={imageUrl} alt="" fill sizes="(max-width: 480px) 44vw, 210px" className="object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent" />
        <span className="absolute inset-x-0 bottom-0 px-3 pb-3 text-sm font-semibold text-white">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border border-line bg-ink/80 px-4 py-3 text-left text-sm font-semibold text-zinc-100 hover:border-lime/60 hover:bg-lime/10"
    >
      {label}
    </button>
  );
}

function workoutCardVisual(name: string, version: GeneratedWorkout["experienceVersion"], pilot: boolean) {
  const workoutVisual = version === 2 ? resolveV2WorkoutExerciseVisual(name) : resolveExerciseVisual(name);
  const ownerVisual = pilot ? resolveOwnerExercise3DVisual(name) : undefined;
  const pilotVisual = ownerVisual ? { status: "resolved" as const, exercise: ownerVisual }
    : pilot && workoutVisual.status !== "resolved" && version !== 2 ? resolveV2WorkoutExerciseVisual(name) : workoutVisual;
  const exercise3D = pilot && pilotVisual.status === "resolved" ? resolveExercise3D(name, pilotVisual.exercise.id) : undefined;
  return { visual: exercise3D ? pilotVisual : workoutVisual, exercise3D, ownerVisual };
}

function WorkoutPlannerCard({
  answers,
  checkedExercises,
  isGenerating,
  onAnswer,
  onCancel,
  onGenerate,
  onToggleExercise,
  onSwapExercise,
  onRegenerate,
  onDismiss,
  onSavePartial,
  setMessage,
  showExistingChoice,
  exerciseVisualsEnabled,
  exercise3DPilotEnabled,
  exercise3DDemosEnabled,
  comparisonEnabled,
  returnExerciseIndex,
  workoutEngineV2Enabled,
  allowRegenerate = true,
  isDismissing,
  workoutSaved,
  reuseSetup = false,
  onChangeSetup,
  workout
}: {
  answers: WorkoutAnswers;
  checkedExercises: Set<number>;
  isGenerating: boolean;
  onAnswer: (next: Partial<WorkoutAnswers>) => void;
  onCancel: () => void;
  onGenerate: (finalEquipment: string) => void;
  onToggleExercise: (index: number) => void;
  onSwapExercise: (index: number) => void;
  onRegenerate: () => void;
  onDismiss: () => Promise<boolean>;
  onSavePartial: () => void;
  setMessage: (message: string) => void;
  showExistingChoice: boolean;
  exerciseVisualsEnabled: boolean;
  exercise3DPilotEnabled: boolean;
  exercise3DDemosEnabled: boolean;
  comparisonEnabled: boolean;
  returnExerciseIndex?: number;
  workoutEngineV2Enabled: boolean;
  allowRegenerate?: boolean;
  isDismissing: boolean;
  workoutSaved: boolean;
  reuseSetup?: boolean;
  onChangeSetup?: () => void;
  workout: GeneratedWorkout | null;
}) {
  const ios = useIosApp();
  const nextStep = !answers.location ? "location" : !answers.timeAvailable ? "time" : !answers.goal ? "goal" : !answers.equipment ? "equipment" : "done";
  const equipmentOptions = answers.location ? (workoutEngineV2Enabled ? equipmentByLocationV2 : equipmentByLocation)[answers.location] : [];
  const [expandedExerciseIndex, setExpandedExerciseIndex] = useState<number | null>(returnExerciseIndex ?? 0);
  useEffect(() => {
    if (returnExerciseIndex !== undefined) setExpandedExerciseIndex(returnExerciseIndex);
  }, [returnExerciseIndex]);
  const [confirmDismiss, setConfirmDismiss] = useState(false);
  useEffect(() => { if (!showExistingChoice || workoutSaved) setConfirmDismiss(false); }, [showExistingChoice, workoutSaved]);
  const completionPercent = workout?.exercises.length ? Math.round((checkedExercises.size / workout.exercises.length) * 100) : 0;
  const canSaveChecked = checkedExercises.size > 0 && (workout?.experienceVersion === 2 || checkedExercises.size === workout?.exercises.length);

  if (showExistingChoice && workout) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet/20 text-purple-200">
            <Dumbbell size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">You already have today&apos;s workout.</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-400">{workout.beginnerProgramme ? "Keep your session, swap a move below, or dismiss it without advancing your routine." : allowRegenerate ? workout.experienceVersion === 2 ? "Keep it, refresh its exercises, or ask Zoe to adjust it in chat." : "Keep it, regenerate it, or ask Zoe to adjust it in chat." : "Your daily workout is ready. You can build a new one after midnight, or ask Zoe for guidance in chat."}</p>
          </div>
        </div>
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={() => { setConfirmDismiss(false); onCancel(); }} className="rounded-xl bg-lime px-4 py-3 text-sm font-bold text-ink">
            Keep current workout
          </button>
          {allowRegenerate ? <button
            type="button"
            onClick={() => { setConfirmDismiss(false); onRegenerate(); }}
            className="rounded-xl border border-line bg-ink px-4 py-3 text-sm font-semibold text-zinc-100"
          >
            {workout.experienceVersion === 2 ? "Refresh exercises" : "Regenerate"}
          </button> : null}
          <button
            type="button"
            onClick={() => {
              setConfirmDismiss(false);
              setMessage("Can you modify today's workout to be ");
              onCancel();
            }}
            className="rounded-xl border border-line bg-ink px-4 py-3 text-sm font-semibold text-zinc-100"
          >
            Modify in chat
          </button>
          {!workoutSaved && !confirmDismiss ? <button type="button" onClick={() => setConfirmDismiss(true)}
            className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-zinc-300">
            Dismiss workout
          </button> : null}
          {!workoutSaved && confirmDismiss ? <div className="rounded-xl border border-rose-300/25 bg-rose-300/5 p-3" aria-label="Dismiss workout confirmation">
            <p className="text-sm font-semibold text-zinc-100">Dismiss this workout?</p>
            <p className="mt-1 text-xs leading-5 text-zinc-400">{checkedExercises.size > 0
              ? `${checkedExercises.size} checked exercise${checkedExercises.size === 1 ? "" : "s"} will be ${canSaveChecked ? "lost unless you save what you did" : "discarded because this workout cannot be saved partially"}.`
              : "This plan will not count as a completed workout."} {workout.beginnerProgramme ? "Your routine will keep its place." : allowRegenerate ? "You can build another workout later." : "Your next free workout is available after today's reset."}</p>
            {canSaveChecked ? <button type="button" onClick={() => { setConfirmDismiss(false); onSavePartial(); }}
              className="mt-3 w-full rounded-xl bg-lime px-4 py-3 text-sm font-bold text-ink">
              Save what I did
            </button> : null}
            <button type="button" disabled={isDismissing} onClick={() => { void onDismiss().then(dismissed => { if (dismissed) setConfirmDismiss(false); }); }}
              className="mt-2 w-full rounded-xl border border-rose-300/30 px-4 py-3 text-sm font-semibold text-rose-200 disabled:opacity-60">
              {isDismissing ? "Dismissing..." : checkedExercises.size > 0 ? "Discard checked progress" : "Discard workout"}
            </button>
            <button type="button" disabled={isDismissing} onClick={() => setConfirmDismiss(false)} className="mt-2 w-full px-4 py-2 text-sm text-zinc-300 disabled:opacity-60">Cancel</button>
          </div> : null}
        </div>
      </section>
    );
  }

  if (workout && !isGenerating) {
    return (
      <section className={`${ios ? "ascend-success-reveal" : ""} overflow-hidden rounded-2xl border border-lime/25 bg-surface shadow-soft`}>
        <div className="relative aspect-[16/9] overflow-hidden bg-ink">
          <Image src={workoutHeroImage(answers)} alt={`${answers.location ?? "Personalized"} workout setting`} fill sizes="(max-width: 480px) 100vw, 448px" className="object-cover" priority />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-4">
            <div className="flex flex-wrap items-center gap-2 text-lime">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-lime text-ink">{ios && workoutSaved ? <Check size={17} /> : <Dumbbell size={17} />}</span>
              <p className="text-xs font-bold uppercase tracking-[0.24em]">{ios && !workoutSaved && checkedExercises.size === 0 ? "Workout ready" : "Today's workout"}</p>
              {answers.location ? (
                <span className="rounded-full border border-white/20 bg-black/35 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur-sm">
                  Built for {answers.location}
                </span>
              ) : null}
            </div>
            <h2 className="mt-2 text-2xl font-semibold leading-tight text-white">{workout.title}</h2>
          </div>
        </div>

        <div className="p-4">
        {workout.beginnerProgramme ? <p className="mb-2 text-xs font-semibold text-purple-200">{workout.beginnerProgramme.supplementary ? "Easy movement · Your routine keeps its place" : `Session ${workout.beginnerProgramme.sessionNumber} · ${workout.beginnerProgramme.stageLabel}`}</p> : null}
        <p className="text-sm leading-6 text-zinc-300">{workout.intro}</p>
        {workout.experienceVersion === 2 && workout.whyToday ? (
          <div className="mt-4 rounded-xl border border-lime/30 bg-lime/10 p-3">
            <p className="text-xs font-bold uppercase tracking-wider text-lime">Why this workout today</p>
            <p className="mt-1 text-sm leading-6 text-zinc-200">{workout.whyToday}</p>
          </div>
        ) : null}
        {workout.experienceVersion === 2 && workout.sessionRoadmap?.length ? (
          <div className="mt-3 grid grid-cols-3 gap-2" aria-label="Training roadmap">
            {workout.sessionRoadmap.map(({ step, focus }) => <div key={step} className="rounded-xl border border-line bg-ink/60 p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-300">{step}</p>
              <p className="mt-1 text-xs leading-4 text-zinc-200">{focus}</p>
            </div>)}
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-xl border border-line bg-ink/70 p-3">
            <p className="text-zinc-500">{workout.experienceVersion === 2 ? "About" : "Duration"}</p>
            <p className="mt-1 font-bold text-zinc-100">{workout.experienceVersion === 2
              ? `${estimateWorkoutDurationMinutes(workout.exercises)} min`
              : `${workout.estimatedDurationMinutes} min`}</p>
          </div>
          <div className="rounded-xl border border-line bg-ink/70 p-3">
            <p className="text-zinc-500">Focus</p>
            <p className="mt-1 font-bold text-zinc-100">{workout.focus}</p>
          </div>
          <div className="rounded-xl border border-line bg-ink/70 p-3">
            <p className="text-zinc-500">Effort</p>
            <p className="mt-1 font-bold capitalize text-zinc-100">{workout.intensity}</p>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <p className="text-sm font-semibold text-zinc-100">Warm-up</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {workout.warmup.map((item) => (
                <span key={item} className="rounded-full border border-line bg-ink/70 px-3 py-2 text-xs text-zinc-300">
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-zinc-100">Your session</p>
                <p className="mt-1 text-xs text-zinc-500">Tap an exercise for coaching details.</p>
              </div>
              <p className="text-sm font-semibold text-lime">{checkedExercises.size}/{workout.exercises.length}</p>
            </div>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-ink">
              <div className="h-full rounded-full bg-lime transition-[width] duration-500" style={{ width: `${completionPercent}%` }} />
            </div>
            <div className="space-y-2">
            {workout.exercises.map((exercise, index) => {
              const complete = checkedExercises.has(index);
              const expanded = expandedExerciseIndex === index;
              const { visual, ownerVisual, exercise3D } = workoutCardVisual(exercise.name, workout.experienceVersion, exercise3DDemosEnabled);
              const showVisual = exerciseVisualsEnabled || workout.experienceVersion === 2 || Boolean(exercise3D);
              const reportVisual = exerciseVisualsEnabled && !ownerVisual;
              const hasValidSwap = exercise.alternatives?.some(candidate => !workout.exercises.some((other, otherIndex) =>
                otherIndex !== index && other.name.toLowerCase() === candidate.name.toLowerCase())) ?? false;
              return (
                <article
                  key={`${exercise.name}-${index}`}
                  className={`ascend-stagger-enter rounded-xl border p-3 transition-colors ${
                    complete ? "border-lime/50 bg-lime/10" : "border-line bg-ink/75"
                  }`}
                  style={{ animationDelay: `${Math.min(index, 7) * 45}ms` }}
                >
                  <div className="flex items-start gap-3">
                  <button
                    type="button"
                    disabled={workoutSaved}
                    onClick={() => onToggleExercise(index)}
                    aria-label={`${complete ? "Mark incomplete" : "Mark complete"}: ${exercise.name}`}
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border ${
                      complete ? "border-lime bg-lime text-ink" : "border-line text-zinc-500"
                    }`}
                  >
                    {complete ? <Check size={17} /> : index + 1}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedExerciseIndex(expanded ? null : index);
                      if (reportVisual && !expanded && visual.status === "resolved") {
                        void recordWorkoutVisualEvent("detail_opened", visual.exercise.id).catch(() => undefined);
                      }
                    }}
                    aria-expanded={expanded}
                    className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                  >
                    <span className="min-w-0">
                    <span className="block text-sm font-semibold text-zinc-100">{exercise.name}</span>
                    <span className="mt-1 block text-xs leading-5 text-zinc-400">
                      {workout.beginnerProgramme?.adaptive ? "Target · " : null}
                      {[exercise.sets ? `${exercise.sets} sets` : null, exercise.reps && workout.beginnerProgramme?.adaptive ? exercise.reps + " reps" : exercise.reps, exercise.duration, exercise.rest ? `${exercise.rest} rest` : null]
                        .filter(Boolean)
                        .join(" / ")}
                    </span>
                    </span>
                    {expanded ? <ChevronUp className="mt-1 shrink-0 text-zinc-500" size={18} /> : <ChevronDown className="mt-1 shrink-0 text-zinc-500" size={18} />}
                  </button>
                  </div>
                  {showVisual && expanded && visual.status === "resolved" ? (
                    <div className={exercise3D ? "sm:ml-[52px]" : "ml-[52px]"}>
                      <ExerciseVisualCard key={visual.exercise.id} exercise={visual.exercise}
                        variationOf={workout.experienceVersion === 2 && !ownerVisual ? exercise.name : undefined}
                        reportingEnabled={reportVisual} exercise3D={exercise3D} comparisonEnabled={comparisonEnabled}
                        comparisonSource={index} restoreFocus={returnExerciseIndex === index} />
                    </div>
                  ) : null}
                  {workout.beginnerProgramme?.adaptive?.targets.filter(target => target.exercise === exercise.name).map(target => (
                    <div key={target.exercise} className="ml-[52px] mt-2 space-y-1 text-xs leading-5 text-zinc-300">
                      <p>Last time · {target.lastLogged}</p>
                      {target.loadTarget ? <p className="font-medium text-calm">{target.loadTarget}</p> : null}
                      <p className="text-zinc-400">{target.reason}</p>
                    </div>
                  ))}
                  {expanded && exercise.note ? <p className="ascend-soft-enter ml-[52px] mt-2 text-xs leading-5 text-zinc-400">{exercise.note}</p> : null}
                  {workout.experienceVersion === 2 && !workoutSaved && !complete && hasValidSwap ? (
                    <button type="button" onClick={() => onSwapExercise(index)} className="ml-[52px] mt-2 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-purple-200 hover:border-violet/60">
                      Swap exercise
                    </button>
                  ) : null}
                </article>
              );
            })}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-ink/70 p-3">
            <p className="text-sm font-semibold text-zinc-100">Cooldown</p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">{workout.cooldown.join(" / ")}</p>
          </div>

          <div className="rounded-xl border border-violet/30 bg-violet/10 p-3">
            <p className="text-sm font-semibold text-purple-200">Coach tip</p>
            <p className="mt-2 text-sm leading-6 text-zinc-300">{workout.coachTip}</p>
          </div>
          <p className="text-xs leading-5 text-zinc-500">{workout.disclaimer}</p>
        </div>
        </div>
      </section>
    );
  }

  if (isGenerating) {
    return (
      <section role="status" className="rounded-2xl border border-lime/25 bg-surface p-4 shadow-soft">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime text-ink">
            {ios ? <BusyIcon /> : <Sparkles size={18} />}
          </span>
          <div>
            <h2 className="text-lg font-semibold">Building today&apos;s workout...</h2>
            <p className="mt-1 text-sm text-zinc-400">Coach Zoe is matching the session to your setup and recent activity.</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime text-ink">
          <Dumbbell size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Generate Today&apos;s Workout</h2>
          <p className="mt-1 text-sm leading-6 text-zinc-400">A quick session for today, based on where you are and how much time you have.</p>
        </div>
      </div>

      {nextStep === "done" ? null : (
        <div className="mt-4">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-purple-300">
            {nextStep === "location"
              ? "Where are you training?"
              : nextStep === "time"
                ? "How much time do you have?"
                : nextStep === "goal"
                  ? "Today's goal?"
                  : "Equipment available?"}
          </p>
          {nextStep === "equipment" && exercise3DPilotEnabled ? <div className="mt-3">
            <OwnerExercisePilotFields value={answers.ownerExercisePilot} onChange={value => onAnswer({ ownerExercisePilot: value })} />
          </div> : null}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {nextStep === "location"
              ? locationOptions.map((option) => (
                  <OptionButton key={option.value} imageUrl={locationVisuals[option.value]} label={workoutEngineV2Enabled && option.value === "hotel" ? "Hotel Room" : option.label} onClick={() => onAnswer({ location: option.value })} />
                ))
              : null}
            {nextStep === "time"
              ? timeOptions.map((option) => (
                  <OptionButton key={option.value} label={option.label} onClick={() => onAnswer({ timeAvailable: option.value })} />
                ))
              : null}
            {nextStep === "goal"
              ? goalOptions.map((option) => (
                  <OptionButton key={option.value} imageUrl={goalVisuals[option.value]} label={option.label} onClick={() => onAnswer({ goal: option.value })} />
                ))
              : null}
            {nextStep === "equipment"
              ? equipmentOptions.map((option) => <OptionButton key={option} label={option} onClick={() => onGenerate(option)} />)
              : null}
          </div>
        </div>
      )}

      {reuseSetup && nextStep === "done" ? <div className="mt-4 space-y-3">
        <p className="text-sm text-zinc-400">{answers.location} · {answers.timeAvailable} minutes · {answers.equipment}</p>
        {exercise3DPilotEnabled ? <OwnerExercisePilotFields value={answers.ownerExercisePilot}
          onChange={value => onAnswer({ ownerExercisePilot: value })} /> : null}
        <button type="button" disabled={isGenerating} onClick={() => { if (answers.equipment) onGenerate(answers.equipment); }} className="w-full rounded-xl bg-lime px-4 py-3 text-sm font-bold text-ink disabled:opacity-60">Generate next workout</button>
        <button type="button" onClick={onChangeSetup} className="text-sm font-semibold text-purple-200">Change today&apos;s setup</button>
      </div> : null}

      {Object.keys(answers).length ? (
        <button type="button" onClick={onCancel} className="mt-4 text-sm font-semibold text-zinc-400">
          Cancel
        </button>
      ) : null}
    </section>
  );
}

export function CoachHubClient({ openWorkout = false, compareExercise, compareStep }: { openWorkout?: boolean; compareExercise?: string; compareStep?: number }) {
  const freeEdition = useIosFreeEdition();
  const iosApp = useIosApp();
  const [nativePaid, setNativePaid] = useState(false);
  const [exerciseVisualsEnabled, setExerciseVisualsEnabled] = useState(false);
  const [exerciseLibraryEnabled, setExerciseLibraryEnabled] = useState(false);
  const [workoutEngineV2Enabled, setWorkoutEngineV2Enabled] = useState(false);
  const [planLoggingPilotEnabled, setPlanLoggingPilotEnabled] = useState(false);
  const [programmePilotEnabled, setProgrammePilotEnabled] = useState(false);
  const [programmeReadable, setProgrammeReadable] = useState(false);
  const [adaptiveProgrammeAvailable, setAdaptiveProgrammeAvailable] = useState(false);
  const [programme, setProgramme] = useState<BeginnerProgrammeSummary | null>(null);
  const [programmeMode, setProgrammeMode] = useState<"routine" | "one_off">("routine");
  const [programmeInviteDismissed, setProgrammeInviteDismissed] = useState(false);
  const [programmeOptionsOpen, setProgrammeOptionsOpen] = useState(false);
  const [isUpdatingProgramme, setIsUpdatingProgramme] = useState(false);
  const [workoutAccessLoaded, setWorkoutAccessLoaded] = useState(false);
  const [reuseProgrammeSetup, setReuseProgrammeSetup] = useState(false);
  const [routineClosedToday, setRoutineClosedToday] = useState(false);
  const iosFree = freeEdition || (iosApp && !nativePaid);
  useEffect(() => {
    if (!iosApp || freeEdition) return;
    let active = true;
    const refresh = () => { void Promise.all([getMySubscription(), loadAccountProfile()]).then(([{ subscription }, profile]) => {
      if (active) setNativePaid(profile.isPlatformOwner === true || profile.roles.some(role => ["owner", "admin", "trainer"].includes(role)) || usablePlan(subscription.plan, subscription.status, subscription.current_period_end) !== "free");
    }).catch(() => { /* Keep the free allowance until access can be verified. */ }); };
    refresh();
    window.addEventListener("ascend:subscription-changed", refresh);
    return () => { active = false; window.removeEventListener("ascend:subscription-changed", refresh); };
  }, [iosApp, freeEdition]);
  useEffect(() => {
    let active = true;
    void getWorkoutVisualAccess()
      .then(async ({ enabled, workoutEngineV2Enabled, planLoggingPilotEnabled, exerciseLibraryEnabled, beginnerProgrammePilotEnabled, canReadAdaptiveProgramme }) => {
        if (active) {
          setExerciseVisualsEnabled(enabled === true);
          setExerciseLibraryEnabled(exerciseLibraryEnabled === true);
          setProgrammeReadable(canReadAdaptiveProgramme === true);
          setWorkoutEngineV2Enabled(workoutEngineV2Enabled === true);
          setPlanLoggingPilotEnabled(planLoggingPilotEnabled === true);
        }
        if (active && beginnerProgrammePilotEnabled === true) {
          const response = await getBeginnerProgramme().catch(() => null);
          if (active && response?.available) {
            setProgrammePilotEnabled(true);
            setAdaptiveProgrammeAvailable(response.adaptiveAvailable === true);
            setProgramme(response.programme);
            setProgrammeMode(response.programme?.status === "active" ? "routine" : "one_off");
          }
        }
      })
      .catch(() => {
        void loadAccountProfile()
          .then((profile) => {
            if (active) setExerciseVisualsEnabled(profile.exerciseVisualsEnabled === true);
          })
          .catch(() => {
            if (active) setExerciseVisualsEnabled(false);
          });
      }).finally(() => { if (active) setWorkoutAccessLoaded(true); });
    return () => { active = false; };
  }, []);
  const [messages, setMessages] = useState<ChatMessage[]>(starterMessages);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [showExistingChoice, setShowExistingChoice] = useState(false);
  const [answers, setAnswers] = useState<WorkoutAnswers>({});
  const [workout, setWorkout] = useState<GeneratedWorkout | null>(null);
  const [checkedExercises, setCheckedExercises] = useState<Set<number>>(new Set());
  const [isGeneratingWorkout, setIsGeneratingWorkout] = useState(false);
  const [isLoadingWorkout, setIsLoadingWorkout] = useState(false);
  const [dailyWorkoutCompleted, setDailyWorkoutCompleted] = useState(false);
  const [dailyWorkoutDismissed, setDailyWorkoutDismissed] = useState(false);
  const [isSavingWorkout, setIsSavingWorkout] = useState(false);
  const [isDismissingWorkout, setIsDismissingWorkout] = useState(false);
  const [savedWorkoutSummary, setSavedWorkoutSummary] = useState<WorkoutSaveSuccess | null>(null);
  const [effortRating, setEffortRating] = useState<"too_easy" | "about_right" | "too_hard" | null>(null);
  const [actualWorkoutMinutes, setActualWorkoutMinutes] = useState("");
  const [showWorkoutDetails, setShowWorkoutDetails] = useState(false);
  const [observedExercises, setObservedExercises] = useState<Record<number, ObservedExerciseDraft>>({});
  const [workoutDebrief, setWorkoutDebrief] = useState<WorkoutDebriefView | null>(null);
  const [isRequestingDebrief, setIsRequestingDebrief] = useState(false);
  const [workoutCompletionKey, setWorkoutCompletionKey] = useState<string | null>(null);
  const [workoutDraftOwnerUid, setWorkoutDraftOwnerUid] = useState<string | null>(null);
  const [verifiedExercise3DOwnerUid, setVerifiedExercise3DOwnerUid] = useState<string | null>(null);
  const [verifiedComparisonUid, setVerifiedComparisonUid] = useState<string | null>(null);
  const [workoutDraftExpiresAt, setWorkoutDraftExpiresAt] = useState<string | null>(null);
  const [workoutDraftHydrated, setWorkoutDraftHydrated] = useState(false);
  const [workoutRestored, setWorkoutRestored] = useState(false);
  const [todaysInsight, setTodaysInsight] = useState("One honest action is enough to keep today moving.");
  const saveWorkoutLockRef = useRef(false);
  const workoutSessionTouchedRef = useRef(false);
  const autoWorkoutOpenRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const completedCount = useMemo(() => checkedExercises.size, [checkedExercises]);
  const allExercisesCompleted = Boolean(workout && workout.exercises.length > 0 && completedCount === workout.exercises.length);
  const canSaveWorkout = allExercisesCompleted || (workout?.experienceVersion === 2 && completedCount > 0);
  const exercise3DPilotEnabled = exerciseLibraryEnabled || verifiedExercise3DOwnerUid !== null && verifiedExercise3DOwnerUid === workoutDraftOwnerUid;
  const comparisonEnabled = verifiedComparisonUid !== null && verifiedComparisonUid === workoutDraftOwnerUid;
  const exercise3DDemosEnabled = exercise3DPilotEnabled || comparisonEnabled;
  const returnExercise = comparisonEnabled ? getExerciseComparisonOption(compareExercise)?.id : undefined;
  const returnMove = compareStep === undefined ? undefined : workout?.exercises[compareStep];
  const returnExerciseIndex = returnExercise && returnMove && workout && plannerOpen &&
    workoutCardVisual(returnMove.name, workout.experienceVersion, exercise3DDemosEnabled).exercise3D === returnExercise ? compareStep : undefined;
  const returnLibraryExercise = returnExerciseIndex === undefined ? returnExercise : undefined;

  useEffect(() => {
    if (!workoutDraftOwnerUid) return;
    let active = true;
    void getMe({ fresh: true }).then(({ user }) => {
      if (active && getFirebaseClientAuth().currentUser?.uid === workoutDraftOwnerUid) {
        setVerifiedExercise3DOwnerUid(user.is_platform_owner === true ? workoutDraftOwnerUid : null);
        setVerifiedComparisonUid(user.training_3d_access?.squat ? workoutDraftOwnerUid : null);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [workoutDraftOwnerUid]);

  useEffect(() => {
    let active = true;
    void waitForFirebasePersistence()
      .then(() => {
        if (!active) return;
        const ownerUid = getFirebaseClientAuth().currentUser?.uid ?? null;
        setWorkoutDraftOwnerUid(ownerUid);
        if (!ownerUid) return;
        const draft = readWorkoutSessionDraft(ownerUid);
        if (!draft || workoutSessionTouchedRef.current) return;
        setWorkout(draft.workout);
        setAnswers(draft.answers);
        setWorkoutCompletionKey(draft.workoutCompletionKey);
        setCheckedExercises(new Set(draft.checkedExerciseIndexes));
        setObservedExercises(draft.observedExercises);
        setEffortRating(draft.effortRating);
        setActualWorkoutMinutes(draft.actualWorkoutMinutes);
        setShowWorkoutDetails(draft.showWorkoutDetails);
        setWorkoutDraftExpiresAt(draft.expiresAt);
        setSavedWorkoutSummary(null);
        setWorkoutDebrief(null);
        setDailyWorkoutCompleted(false);
        setShowExistingChoice(false);
        setPlannerOpen(true);
        setWorkoutRestored(draft.checkedExerciseIndexes.length > 0);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setWorkoutDraftHydrated(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!workoutDraftHydrated || !workoutDraftOwnerUid) return;
    if (!workout || !workoutCompletionKey || savedWorkoutSummary || dailyWorkoutCompleted) {
      clearWorkoutSessionDraft(workoutDraftOwnerUid);
      return;
    }
    const expiresAt = workoutDraftExpiresAt ?? workoutDraftExpiration();
    writeWorkoutSessionDraft(workoutDraftOwnerUid, {
      workoutCompletionKey,
      workout,
      answers,
      checkedExerciseIndexes: [...checkedExercises].sort((a, b) => a - b),
      observedExercises,
      effortRating,
      actualWorkoutMinutes,
      showWorkoutDetails,
      expiresAt
    });
  }, [actualWorkoutMinutes, answers, checkedExercises, dailyWorkoutCompleted, effortRating, observedExercises,
    savedWorkoutSummary, showWorkoutDetails, workout, workoutCompletionKey, workoutDraftExpiresAt,
    workoutDraftHydrated, workoutDraftOwnerUid]);

  useEffect(() => {
    let active = true;
    const priorityRequest = loadAccountProfile()
      .then((profile) => profile.isPlatformOwner ? getTodayPriorityRecommendation() : null)
      .catch(() => null);

    Promise.all([getCoachPresence(), getMyStreak(), getBurnLogs(), getFoodLogs({ range: "today", order: "newest", limit: 12 }), getHealthSyncStatus(), getGoalStatus(), getAscendMemory(), priorityRequest])
      .then(([coachPresenceResponse, streakResponse, burnResponse, foodResponse, healthResponse, goalResponse, memoryResponse, priorityResponse]) => {
        if (!active) return;
        const todayKey = new Date().toDateString();
        const latestWorkoutToday = burnResponse.burnLogs.some((log) => new Date(log.created_at).toDateString() === todayKey);
        const latestWorkoutYesterday = burnResponse.burnLogs.some((log) => {
          const date = new Date();
          date.setDate(date.getDate() - 1);
          return new Date(log.created_at).toDateString() === date.toDateString();
        });
        setTodaysInsight(
          priorityResponse?.decision?.active
            ? priorityResponse.decision.insight.body
            : buildTodaysInsight({
            coachPresence: coachPresenceResponse.latest?.message ?? null,
            foodCountToday: foodResponse.foodLogs.length,
            totalWorkoutLogs: burnResponse.burnLogs.length,
            hasJourneyHistory: memoryResponse.timeline.length > 0,
            latestWorkoutToday,
            latestWorkoutYesterday,
            streak: streakResponse.streak.current,
            todaySteps: healthResponse.status.summary?.todaySteps ?? 0,
            averageSteps7d: healthResponse.status.summary?.averageSteps7d ?? 0,
            goalAchieved: Boolean(goalResponse.goalStatus?.achieved_at)
          })
        );
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  function nextWorkoutCompletionKey() {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
      const random = Math.floor(Math.random() * 16);
      const value = character === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }

  function clearActiveWorkout(dismissedToday = false) {
    workoutSessionTouchedRef.current = true;
    const ownerUid = workoutDraftOwnerUid ?? getFirebaseClientAuth().currentUser?.uid ?? null;
    if (ownerUid) clearWorkoutSessionDraft(ownerUid);
    setWorkout(null);
    setWorkoutCompletionKey(null);
    setWorkoutDraftExpiresAt(null);
    setWorkoutRestored(false);
    setCheckedExercises(new Set());
    setObservedExercises({});
    setEffortRating(null);
    setActualWorkoutMinutes("");
    setShowWorkoutDetails(false);
    setAnswers({});
    setSavedWorkoutSummary(null);
    setWorkoutDebrief(null);
    setDailyWorkoutCompleted(false);
    setDailyWorkoutDismissed(dismissedToday);
    setShowExistingChoice(false);
    setPlannerOpen(false);
    setReuseProgrammeSetup(false);
    setRoutineClosedToday(false);
    if (programmePilotEnabled) setProgrammeMode(programme?.status === "active" ? "routine" : "one_off");
  }

  async function dismissCurrentWorkout() {
    if (!workout || !workoutCompletionKey || savedWorkoutSummary || dailyWorkoutCompleted || isDismissingWorkout) return false;
    setIsDismissingWorkout(true);
    setStatus("");
    try {
      if (iosFree || workout.planCompletionKey || workout.beginnerProgramme) await dismissTodayWorkout(workoutCompletionKey);
      clearActiveWorkout(iosFree && !workout.beginnerProgramme);
      if (workout.beginnerProgramme) setRoutineClosedToday(true);
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not dismiss this workout. Your progress is still saved.");
      return false;
    } finally {
      setIsDismissingWorkout(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || isSending) return;

    setMessage("");
    setStatus("");
    setIsSending(true);
    setMessages((current) => [...current, { role: "user", text: trimmed }]);

    try {
      const response = await sendCoachMessage(trimmed, "general");
      setMessages((current) => [...current, { role: "assistant", text: response.reply }]);
    } catch (error) {
      setMessage((current) => current || trimmed);
      const nextStatus = error instanceof Error ? error.message : "AI coach is temporarily busy.";
      const limitReached = /free coaching sessions|ascend plus|10 Zoe replies/i.test(nextStatus);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: limitReached
            ? nextStatus
            : "The coach is having a short connection issue. Keep today simple: one useful meal, one useful movement, and one useful check-in."
        }
      ]);
      setStatus(nextStatus);
    } finally {
      setIsSending(false);
    }
  }

  async function sendPresetPrompt(input: { label: string; prompt: string; mode: CoachChatMode }) {
    if (isSending) return;
    setStatus("");
    setIsSending(true);
    setMessages((current) => [...current, { role: "user", text: input.label }]);
    try {
      const response = await sendCoachMessage(input.prompt, input.mode);
      setMessages((current) => [...current, { role: "assistant", text: response.reply }]);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Coach Zoe is temporarily busy.");
    } finally {
      setIsSending(false);
    }
  }

  function applyDailyWorkout(daily: DailyWorkout) {
    if (daily.dismissed) { clearActiveWorkout(true); return; }
    const changed = workoutCompletionKey !== daily.workoutCompletionKey;
    const draftOwnerUid = workoutDraftOwnerUid ?? getFirebaseClientAuth().currentUser?.uid ?? null;
    const savedProgress = draftOwnerUid
      ? workoutProgressForPlan(readWorkoutSessionDraft(draftOwnerUid), daily)
      : null;
    setWorkout(daily.workout);
    setAnswers(daily.request);
    setWorkoutCompletionKey(daily.workoutCompletionKey);
    setWorkoutDraftExpiresAt(workoutDraftExpiration(daily.resetsAt));
    setDailyWorkoutCompleted(daily.completed);
    setDailyWorkoutDismissed(false);
    if (daily.completed) {
      if (draftOwnerUid) clearWorkoutSessionDraft(draftOwnerUid);
      setShowWorkoutDetails(false);
      setObservedExercises({});
      setEffortRating(null);
      setActualWorkoutMinutes("");
      setCheckedExercises(new Set(daily.completedExerciseIndexes ?? daily.workout.exercises.map((_, index) => index)));
      setSavedWorkoutSummary(null);
      setWorkoutDebrief(null);
      setWorkoutRestored(false);
    } else if (savedProgress) {
      setShowWorkoutDetails(savedProgress.showWorkoutDetails);
      setObservedExercises(savedProgress.observedExercises);
      setEffortRating(savedProgress.effortRating);
      setActualWorkoutMinutes(savedProgress.actualWorkoutMinutes);
      setCheckedExercises(new Set(savedProgress.checkedExerciseIndexes));
      setSavedWorkoutSummary(null);
      setWorkoutDebrief(null);
      setWorkoutRestored(savedProgress.checkedExerciseIndexes.length > 0);
    } else if (changed) {
      setShowWorkoutDetails(false);
      setObservedExercises({});
      setEffortRating(null);
      setActualWorkoutMinutes("");
      setCheckedExercises(new Set());
      setSavedWorkoutSummary(null);
      setWorkoutDebrief(null);
      setWorkoutRestored(false);
    }
    setShowExistingChoice(false);
    setPlannerOpen(true);
    setReuseProgrammeSetup(false);
  }

  async function changeProgramme(action: "start" | "pause" | "resume" | "leave", setup?: AdaptiveProgrammeSetup) {
    if (!programmePilotEnabled || isUpdatingProgramme) return;
    setIsUpdatingProgramme(true);
    setStatus("");
    try {
      const response = setup ? await updateBeginnerProgramme(action, setup) : await updateBeginnerProgramme(action);
      if (!response.available) return;
      setProgramme(response.programme);
      setProgrammeOptionsOpen(false);
      setProgrammeMode(action === "pause" || action === "leave" ? "one_off" : "routine");
      setProgrammeInviteDismissed(false);
      if (action === "start" && setup) setStatus("Your four-week programme is ready.");
      else if (action === "start") setStatus(workout && !savedWorkoutSummary && !dailyWorkoutCompleted
        ? "Your routine is on. Keep or finish the current workout; Zoe will build your next session from there."
        : "Your routine is on. Open today's workout when you're ready.");
      if (action === "pause") setStatus("Your routine is paused. Your workout and history are still saved.");
      if (action === "leave") setStatus("Your routine is stopped. Your workout and history are still saved.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not update your routine. Please try again.");
    } finally { setIsUpdatingProgramme(false); }
  }

  function changeProgrammeSetup(oneOff = false) {
    if (workout && !savedWorkoutSummary && !dailyWorkoutCompleted) {
      setShowExistingChoice(true);
      setPlannerOpen(true);
      setStatus("Finish or dismiss the current workout before changing today's setup. Your checked progress is still saved.");
      return;
    }
    clearActiveWorkout();
    setProgrammeMode(oneOff ? "one_off" : "routine");
    setProgrammeOptionsOpen(false);
    setAnswers({});
    setPlannerOpen(true);
  }

  async function startWorkoutPlanner(mode = programmeMode) {
    if (isLoadingWorkout || isGeneratingWorkout) return;
    if (programme?.adaptive?.finished && mode === "routine") {
      document.getElementById("my-programme")?.scrollIntoView({ block: "start" });
      return;
    }
    workoutSessionTouchedRef.current = true;
    setStatus("");
    // Joining a routine must not replace a legacy web plan or one-off session.
    // Those plans can live in the local draft and analytics rather than /today.
    if (programmePilotEnabled && workout && !workout.beginnerProgramme && !savedWorkoutSummary && !dailyWorkoutCompleted) {
      setShowExistingChoice(true);
      setPlannerOpen(true);
      return;
    }
    if (iosFree || programmeReadable || programmePilotEnabled && programme !== null) {
      setIsLoadingWorkout(true);
      try {
        const { dailyWorkout } = await getTodayWorkout(programmePilotEnabled || programmeReadable ? { timezoneOffsetMinutes: new Date().getTimezoneOffset() } : undefined);
        if (programmePilotEnabled && programme?.status === "active" && dailyWorkout &&
          (dailyWorkout.workout.beginnerProgramme || iosFree) && (dailyWorkout.completed || dailyWorkout.dismissed)) {
          applyDailyWorkout(dailyWorkout);
          setRoutineClosedToday(true);
          setStatus(`${dailyWorkout.dismissed ? "You dismissed today's workout." : "Today's workout is saved."} Your next routine session is available tomorrow; your progress is saved.`);
          return;
        }
        if (dailyWorkout && (!(dailyWorkout.completed || dailyWorkout.dismissed) || programme?.status !== "active" || mode === "one_off")) {
          applyDailyWorkout(dailyWorkout);
          if (dailyWorkout.dismissed && !programmePilotEnabled) setStatus("You dismissed today's workout. A new free workout is available after today's reset.");
          return;
        }
        setDailyWorkoutDismissed(false);
        setRoutineClosedToday(false);
        setWorkout(null);
        setWorkoutCompletionKey(null);
        setWorkoutDraftExpiresAt(null);
        setWorkoutRestored(false);
        setSavedWorkoutSummary(null);
        setWorkoutDebrief(null);
        setDailyWorkoutCompleted(false);
        setCheckedExercises(new Set());
        const savedSetup = programme?.status === "active" && mode === "routine" ? programme.lastSetup : null;
        setAnswers(savedSetup ?? {});
        setReuseProgrammeSetup(Boolean(savedSetup));
        setShowExistingChoice(false);
        setPlannerOpen(true);
        if (savedSetup && programme?.adaptive) await generateWorkout(savedSetup.equipment, savedSetup, mode);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Could not load today's workout. Please try again.");
      } finally { setIsLoadingWorkout(false); }
      return;
    }
    if (workout) {
      setShowExistingChoice(true);
      setPlannerOpen(true);
      return;
    }
    setAnswers({});
    setPlannerOpen(true);
  }

  useEffect(() => {
    if (!openWorkout || !workoutDraftHydrated || !workoutAccessLoaded || plannerOpen || autoWorkoutOpenRef.current) return;
    autoWorkoutOpenRef.current = true;
    void startWorkoutPlanner();
    // This is a one-time navigation action. The ref prevents query-driven re-entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWorkout, plannerOpen, workoutDraftHydrated, workoutAccessLoaded]);

  useEffect(() => {
    if (!adaptiveProgrammeAvailable || window.location.hash !== "#my-programme") return;
    document.getElementById("my-programme")?.scrollIntoView({ block: "start" });
  }, [adaptiveProgrammeAvailable, programme?.id]);

  function closeWorkoutPlanner() {
    setShowExistingChoice(false);
    if (!workout) setAnswers({});
    setPlannerOpen(Boolean(workout));
  }

  async function generateWorkout(finalEquipment: string, preset = answers, mode = programmeMode) {
    const nextAnswers = { ...preset, equipment: finalEquipment };
    if (!nextAnswers.location || !nextAnswers.timeAvailable || !nextAnswers.goal || !nextAnswers.equipment || isGeneratingWorkout) return;

    workoutSessionTouchedRef.current = true;
    void iosFeedback("light");
    setAnswers(nextAnswers);
    setStatus("");
    setIsGeneratingWorkout(true);
    setShowExistingChoice(false);

    try {
      const response = await generateTodayWorkout({
        location: nextAnswers.location,
        timeAvailable: nextAnswers.timeAvailable,
        goal: nextAnswers.goal,
        equipment: nextAnswers.equipment,
        ...(exercise3DPilotEnabled && nextAnswers.ownerExercisePilot ? { ownerExercisePilot: nextAnswers.ownerExercisePilot } : {}),
        ...(programmePilotEnabled && programme !== null ? { programmeMode: mode } : {})
      });
      if (!response.dailyWorkout?.dismissed && !response.dailyWorkout?.completed) void iosFeedback("success");
      if ((iosFree || programmePilotEnabled || response.dailyWorkout?.workout.beginnerProgramme) && response.dailyWorkout) {
        applyDailyWorkout(response.dailyWorkout);
        if (response.dailyWorkout.dismissed) return;
        setMessages((current) => [...current, { role: "assistant", text: response.workout.intro }]);
        return;
      }
      setWorkout(response.workout);
      setDailyWorkoutDismissed(false);
      setWorkoutDraftExpiresAt(workoutDraftExpiration());
      setWorkoutRestored(false);
      setShowWorkoutDetails(false);
      setObservedExercises({});
      setEffortRating(null);
      setActualWorkoutMinutes("");
      setCheckedExercises(new Set());
      setSavedWorkoutSummary(null);
      setWorkoutDebrief(null);
      setWorkoutCompletionKey(response.workout.planCompletionKey ?? nextWorkoutCompletionKey());
      setMessages((current) => [...current, { role: "assistant", text: response.workout.intro }]);
    } catch (error) {
      setAnswers(current => ({ ...current, equipment: undefined }));
      setStatus(error instanceof Error ? error.message : "Coach Zoe could not build the workout yet.");
    } finally {
      setIsGeneratingWorkout(false);
    }
  }

  async function swapWorkoutExercise(index: number) {
    if (workout?.experienceVersion !== 2 || checkedExercises.has(index) || savedWorkoutSummary || dailyWorkoutCompleted) return;
    workoutSessionTouchedRef.current = true;
    if (iosFree || workout.beginnerProgramme) {
      if (!workoutCompletionKey) return;
      try {
        setWorkoutRestored(false);
        const response = await swapTodayWorkoutExercise(workoutCompletionKey, index);
        applyDailyWorkout(response.dailyWorkout);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Could not swap this exercise. Please try again.");
      }
      return;
    }
    setWorkoutRestored(false);
    setWorkout((current) => {
      if (current?.experienceVersion !== 2) return current;
      const exercise = current.exercises[index];
      const alternatives = exercise?.alternatives ?? [];
      const replacementIndex = alternatives.findIndex(candidate => candidate.name && !current.exercises.some((other, otherIndex) =>
        otherIndex !== index && other.name.toLowerCase() === candidate.name.toLowerCase()));
      if (!exercise || replacementIndex < 0) return current;
      const replacement = preserveTimedSwapDuration(exercise, alternatives[replacementIndex]);
      const nextExercises = [...current.exercises];
      nextExercises[index] = {
        ...replacement,
        alternatives: [...alternatives.slice(replacementIndex + 1), ...alternatives.slice(0, replacementIndex), {
          name: exercise.name, sets: exercise.sets, reps: exercise.reps, duration: exercise.duration, rest: exercise.rest, note: exercise.note
        }]
      };
      const barIntroduced = "The bar is used for a short hold; Zoe has no completed pull-up on record yet.";
      const barSwapped = "You swapped the bar hold for a lighter upper-back movement.";
      const whyToday = exercise.name === "Short Bar Hang" && replacement.name === "Standing Upper-Back Squeeze"
        ? current.whyToday?.replace(barIntroduced, barSwapped)
        : exercise.name === "Standing Upper-Back Squeeze" && replacement.name === "Short Bar Hang"
          ? current.whyToday?.replace(barSwapped, barIntroduced) : current.whyToday;
      return { ...current, exercises: nextExercises,
        estimatedDurationMinutes: estimateWorkoutDurationMinutes(nextExercises), whyToday };
    });
  }

  async function saveWorkoutCompletion() {
    if (!workout || !canSaveWorkout || !workoutCompletionKey || saveWorkoutLockRef.current) return;
    workoutSessionTouchedRef.current = true;
    saveWorkoutLockRef.current = true;
    setIsSavingWorkout(true);
    setStatus("");

    try {
      const completedExerciseIndexes = [...checkedExercises].sort((a, b) => a - b);
      const actualDurationMinutes = actualWorkoutMinutes.trim() ? Number(actualWorkoutMinutes) : undefined;
      if (actualDurationMinutes !== undefined && (!Number.isInteger(actualDurationMinutes) || actualDurationMinutes < 1 || actualDurationMinutes > 180)) {
        setStatus("Enter whole minutes between 1 and 180, or leave the time blank for an estimate.");
        return;
      }
      const observed = Object.entries(observedExercises).flatMap(([index, draft]) => {
        if (!checkedExercises.has(Number(index))) return [];
        const reps = draft.reps.trim();
        const durationMinutes = draft.durationMinutes.trim();
        const durationSeconds = draft.durationSeconds.trim();
        if (!reps && !durationMinutes && !durationSeconds) return [];
        return [{
          exerciseIndex: Number(index),
          ...(draft.sets.trim() ? { sets: Number(draft.sets) } : {}),
          ...(reps ? { reps } : {}),
          ...(draft.load.trim() ? { load: Number(draft.load), loadUnit: draft.loadUnit } : {}),
          ...(durationMinutes ? { durationMinutes: Number(durationMinutes) } : {}),
          ...(durationSeconds ? { durationSeconds: Number(durationSeconds) } : {})
        }];
      });
      if (showWorkoutDetails && Object.entries(observedExercises).some(([index, draft]) => checkedExercises.has(Number(index)) &&
        (draft.sets.trim() || draft.load.trim()) && !draft.reps.trim() && !draft.durationMinutes.trim() && !draft.durationSeconds.trim())) {
        setStatus("Add the reps, minutes or seconds you did for any exercise with a weight or set entry.");
        return;
      }
      if (observed.some(exercise =>
        exercise.reps && !/^\d{1,3}(?:\s*[,/]\s*\d{1,3})*$/.test(exercise.reps) ||
        exercise.sets !== undefined && (!Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 10) ||
        exercise.load !== undefined && (!Number.isFinite(exercise.load) || exercise.load < 0 || exercise.load > 2000) ||
        exercise.durationMinutes !== undefined && (!Number.isInteger(exercise.durationMinutes) || exercise.durationMinutes < 1 || exercise.durationMinutes > 180) ||
        exercise.durationSeconds !== undefined && (!Number.isInteger(exercise.durationSeconds) || exercise.durationSeconds < 1 || exercise.durationSeconds > 3600))) {
        setStatus("Check your workout details. Use numbers for actual reps, sets, weight and time.");
        return;
      }
      const response = await saveCompletedWorkout({
        workoutCompletionKey,
        workoutTitle: workout.title,
        workoutType: workout.focus,
        workoutDifficulty: workout.intensity,
        durationMinutes: workout.experienceVersion === 2 ? estimateWorkoutDurationMinutes(workout.exercises) : workout.estimatedDurationMinutes,
        completedAt: new Date().toISOString(),
        exercises: workout.exercises,
        ...(workout.experienceVersion === 2 && effortRating ? { effortRating } : {}),
        ...(workout.experienceVersion === 2 ? { completedExerciseIndexes,
          ...(actualDurationMinutes !== undefined ? { actualDurationMinutes } : {}) } : {}),
        ...((planLoggingPilotEnabled || workout.beginnerProgramme?.adaptive) && workout.experienceVersion === 2 && (iosFree || workout.planCompletionKey || workout.beginnerProgramme) && observed.length ? { observedExercises: observed } : {})
      });

      rememberDashboardRecord("burn", response.burnLog);
      void iosFeedback("success");
      const draftOwnerUid = workoutDraftOwnerUid ?? getFirebaseClientAuth().currentUser?.uid ?? null;
      if (draftOwnerUid) clearWorkoutSessionDraft(draftOwnerUid);
      setWorkoutRestored(false);
      setSavedWorkoutSummary(response.summary);
      if (iosFree || workout.beginnerProgramme) setDailyWorkoutCompleted(true);
      if (workout.beginnerProgramme) setRoutineClosedToday(true);
      if (programmePilotEnabled) setProgrammeMode(programme?.status === "active" ? "routine" : "one_off");
      if (programmePilotEnabled) void getBeginnerProgramme().then(response => {
        if (response.available) setProgramme(response.programme);
      }).catch(() => undefined);
      setWorkoutDebrief(response.debrief);
      if (response.debrief?.enabled && (response.debrief.status === "pending" || response.debrief.status === "generating")) {
        void waitForWorkoutDebrief(response.burnLog.id)
          .then(({ debrief }) => setWorkoutDebrief(debrief))
          .catch(() => setWorkoutDebrief({
            ...response.debrief!,
            status: "fallback",
            text: response.debrief!.fallbackText,
            source: "deterministic"
          }));
      }
      setStatus("");
    } catch (error) {
      setStatus(
        error instanceof Error
          ? `${error.message} Your workout is still here, so you can retry saving in a moment.`
          : "Could not save the workout yet. Your workout is still here, so you can try again."
      );
    } finally {
      saveWorkoutLockRef.current = false;
      setIsSavingWorkout(false);
    }
  }

  async function requestWorkoutReview() {
    if (!workoutDebrief?.workoutEventId || isRequestingDebrief) return;
    setIsRequestingDebrief(true);
    try {
      const response = await generateWorkoutDebrief(workoutDebrief.workoutEventId);
      setWorkoutDebrief(response.debrief);
      if (response.debrief.status === "pending" || response.debrief.status === "generating") {
        const terminal = await waitForWorkoutDebrief(workoutDebrief.workoutEventId);
        setWorkoutDebrief(terminal.debrief);
      }
    } catch {
      setStatus("Coach Zoe could not review this workout yet. Your saved workout is safe, so you can try again.");
    } finally {
      setIsRequestingDebrief(false);
    }
  }

  function focusCoachInput() {
    inputRef.current?.focus();
  }

  const quickActions = [
    { label: "Ask Zoe", icon: MessageCircle, action: "focus" },
    { label: "Generate Today's Workout", icon: Dumbbell, action: "workout" },
    { label: "Meal Advice", icon: UtensilsCrossed, action: "meal" },
    { label: "Explain my progress", icon: Zap, action: "progress" },
    { label: "Help me stay consistent", icon: Sparkles, action: "consistency" }
  ] as const;

  return (
    <main className="ascend-page px-4 py-3 text-white sm:py-5">
      <div className="ascend-member-frame flex min-h-screen flex-col">
        <header className="flex items-center gap-3 py-3">
          <BackButton fallbackHref="/dashboard" />
          <ZoeAvatar />
          <div>
            <h1 className="text-xl font-semibold">Coach Zoe</h1>
            <p className="text-xs text-zinc-400">A steady voice between sessions</p>
          </div>
        </header>

        {status ? <p className="mt-3 rounded-lg border border-amber/40 bg-amber/10 p-3 text-sm text-amber">{status}</p> : null}

        <section className="ascend-stagger-enter ascend-branded-surface mt-4 rounded-2xl border border-purple-400/20 bg-[linear-gradient(145deg,rgba(139,92,246,0.13),rgba(18,23,33,0.98)_52%,rgba(61,230,209,0.06))] p-5 shadow-soft">
          <div className="flex items-center gap-3"><ZoeAvatar size="lg" /><div><p className="ascend-eyebrow text-purple-200">Today&apos;s Insight</p><p className="mt-1 text-sm font-semibold text-white">Zoe noticed something useful</p></div></div>
          <h2 className="mt-4 text-2xl font-semibold leading-tight text-white">{todaysInsight}</h2>
          <p className="mt-3 text-sm leading-6 text-zinc-400">One useful observation, based on what you&apos;ve logged.</p>
        </section>

        <section className="ascend-stagger-enter mt-5 border-t border-line pt-5" style={{ animationDelay: "70ms" }}>
          <div className="flex items-center gap-2">
            <Sparkles className="text-calm" size={18} />
            <div>
              <p className="text-sm font-semibold text-white">Quick Coach Actions</p>
              <p className="text-xs text-zinc-400">Practical help without the guesswork.</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  type="button"
                  disabled={action.action === "workout" && (isLoadingWorkout || isGeneratingWorkout)}
                  onClick={() => {
                    if (action.action === "focus") {
                      focusCoachInput();
                      return;
                    }
                    if (action.action === "workout") {
                      void startWorkoutPlanner();
                      return;
                    }
                    if (action.action === "meal") {
                      void sendPresetPrompt({
                        label: "Meal Advice",
                        prompt: "Use my recent history and give me meal advice for today.",
                        mode: "meal_advice"
                      });
                      return;
                    }
                    if (action.action === "progress") {
                      void sendPresetPrompt({
                        label: "Explain my progress",
                        prompt: "Explain my recent progress using my actual data and tell me what matters most today.",
                        mode: "progress"
                      });
                      return;
                    }
                    void sendPresetPrompt({
                      label: "Help me stay consistent",
                      prompt: "Help me stay consistent today using my recent patterns.",
                      mode: "consistency"
                    });
                  }}
                  className="ascend-pressable ascend-surface-subtle flex min-h-16 items-center gap-3 px-3 py-3 text-left"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface text-calm">
                    <Icon size={17} />
                  </span>
                  <span className="text-sm font-semibold text-zinc-100">{action.action === "workout" && programmePilotEnabled && programme?.status === "active"
                    ? programme.adaptive?.finished && programmeMode === "routine" ? "Review programme" : isLoadingWorkout ? "Opening workout..." : routineClosedToday ? "Today's workout" : workout && !savedWorkoutSummary && !dailyWorkoutCompleted ? "Continue workout" : "My next workout"
                    : action.action === "workout" && iosFree ? isLoadingWorkout ? "Opening workout..." : dailyWorkoutDismissed ? "Workout dismissed today" : workout ? "Open Today's Workout" : action.label : action.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="space-y-3 py-4">
          {exercise3DDemosEnabled ? <Exercise3DPilotPreview key={returnLibraryExercise ?? "library"}
            comparisonEnabled={comparisonEnabled} returnExercise={returnLibraryExercise} /> : null}
          {adaptiveProgrammeAvailable && (!programme || programme.status === "ended") ? (
            <AdaptiveProgrammeSetupForm ownerPilot={exercise3DPilotEnabled} busy={isUpdatingProgramme} onStart={setup => void changeProgramme("start", setup)} />
          ) : null}
          {programmePilotEnabled && !adaptiveProgrammeAvailable && (!programme || programme.status === "ended") && !programmeInviteDismissed ? <section className="rounded-2xl border border-lime/25 bg-surface p-4">
            <p className="text-sm font-semibold text-zinc-100">Keep building with Zoe</p>
            <p className="mt-1 text-sm leading-6 text-zinc-400">A simple beginner routine that builds from what you finish. Your current workout stays as it is.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={isUpdatingProgramme} onClick={() => void changeProgramme("start")} className="rounded-xl bg-lime px-4 py-2 text-sm font-bold text-ink disabled:opacity-60">{isUpdatingProgramme ? "Starting..." : "Start my routine"}</button>
              <button type="button" onClick={() => setProgrammeInviteDismissed(true)} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-zinc-300">Just today</button>
            </div>
          </section> : null}
          {programmePilotEnabled && programme && programme.status !== "ended" ? <section className="rounded-2xl border border-line bg-surface p-4" aria-label="Your Zoe routine">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-zinc-100">{programme.status === "paused" ? "Routine paused · Your place is saved" : programme.adaptive ? "My Programme" : "Your routine with Zoe"}</p>
                <p className="mt-1 text-xs text-zinc-400">{programme.adaptive ? programme.adaptive.finished ? "Programme complete" : "Week " + programme.adaptive.week + " of " + programme.adaptive.totalWeeks + " · Next: " + programme.adaptive.nextSession : workout?.beginnerProgramme && !dailyWorkoutCompleted && !savedWorkoutSummary ? `Session ${workout.beginnerProgramme.sessionNumber} · ${workout.beginnerProgramme.stageLabel}` : `Next: session ${programme.nextSessionNumber} · ${programme.stageLabel}`}</p>
              </div>
              {!showExistingChoice ? <button type="button" aria-expanded={programmeOptionsOpen} onClick={() => setProgrammeOptionsOpen(value => !value)} className="text-xs font-semibold text-purple-300">Routine options</button> : null}
            </div>
            {programme.adaptive ? <AdaptiveProgrammeDetails programme={programme} /> : null}
            {programme.adaptive && !programme.adaptive.finished && programme.status === "active" && !routineClosedToday ? (
              <button type="button" disabled={isGeneratingWorkout || isLoadingWorkout} onClick={() => { setProgrammeMode("routine"); void startWorkoutPlanner("routine"); }} className="mt-3 min-h-11 rounded-xl bg-lime px-4 text-sm font-semibold text-ink disabled:opacity-60">Start next workout</button>
            ) : null}
            {routineClosedToday && !programme.adaptive?.finished ? <p className="mt-2 text-xs leading-5 text-zinc-400">Next routine session available tomorrow. Your routine keeps its place.</p> : !workout?.beginnerProgramme && workout && !dailyWorkoutCompleted && !savedWorkoutSummary ? <p className="mt-2 text-xs leading-5 text-zinc-400">Finish or dismiss your current workout. Your routine starts with the next new session.</p> : <p className="mt-2 text-xs leading-5 text-zinc-400">{programme.note}</p>}
            {programmeOptionsOpen || showExistingChoice ? <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={isUpdatingProgramme} onClick={() => void changeProgramme(programme.status === "paused" ? "resume" : "pause")} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-zinc-200 disabled:opacity-60">{programme.status === "paused" ? "Resume routine" : "Pause routine"}</button>
              {!routineClosedToday ? <button type="button" disabled={isUpdatingProgramme} onClick={() => changeProgrammeSetup()} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-zinc-200">Change today&apos;s setup</button> : null}
              <button type="button" disabled={isUpdatingProgramme} onClick={() => changeProgrammeSetup(true)} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-zinc-200">One-off workout</button>
              <button type="button" disabled={isUpdatingProgramme} onClick={() => void changeProgramme("leave")} className="rounded-lg px-3 py-2 text-xs text-zinc-400 disabled:opacity-60">Stop routine</button>
            </div> : null}
          </section> : null}
          {iosFree && !(programmePilotEnabled && programme?.status === "active") ? <p className="text-sm text-zinc-400">{dailyWorkoutDismissed ? "Today's workout was dismissed. Your next free workout is available after today's reset." : "1 free workout per day. Reopen today's workout anytime. New workouts become available at local midnight."}</p> : null}
          {plannerOpen ? (
            <WorkoutPlannerCard
              answers={answers}
              checkedExercises={checkedExercises}
              isGenerating={isGeneratingWorkout}
              onAnswer={(next) => {
                void iosFeedback("light");
                setAnswers((current) => ({ ...current, ...next }));
              }}
              onCancel={closeWorkoutPlanner}
              onGenerate={generateWorkout}
              onDismiss={dismissCurrentWorkout}
              onSavePartial={() => { setShowExistingChoice(false); void saveWorkoutCompletion(); }}
              isDismissing={isDismissingWorkout}
              onRegenerate={() => {
                setWorkoutRestored(false);
                if (workout?.experienceVersion === 2) {
                  setWorkout((current) => {
                    if (current?.experienceVersion !== 2) return current;
                    const usedNames = new Set(current.exercises.map(exercise => exercise.name.toLowerCase()));
                    const exercises = current.exercises.map((exercise) => {
                      const alternatives = exercise.alternatives ?? [];
                      const index = alternatives.findIndex(candidate => !usedNames.has(candidate.name.toLowerCase()));
                      if (index < 0) return exercise;
                      const replacement = preserveTimedSwapDuration(exercise, alternatives[index]);
                      usedNames.add(replacement.name.toLowerCase());
                      return { ...replacement, alternatives: [...alternatives.slice(index + 1), ...alternatives.slice(0, index), {
                        name: exercise.name, sets: exercise.sets, reps: exercise.reps, duration: exercise.duration, rest: exercise.rest, note: exercise.note
                      }] };
                    });
                    return { ...current, exercises };
                  });
                  setCheckedExercises(new Set());
                  setEffortRating(null);
                  setActualWorkoutMinutes("");
                  setShowExistingChoice(false);
                  return;
                }
                setWorkout(null);
                setCheckedExercises(new Set());
                setAnswers({});
                setShowExistingChoice(false);
                setSavedWorkoutSummary(null);
                setWorkoutDebrief(null);
                setWorkoutCompletionKey(null);
                setWorkoutDraftExpiresAt(null);
              }}
              onToggleExercise={(index) => {
                void iosFeedback("light");
                workoutSessionTouchedRef.current = true;
                setWorkoutRestored(false);
                setCheckedExercises((current) => {
                  const next = new Set(current);
                  if (next.has(index)) next.delete(index);
                  else next.add(index);
                  return next;
                });
              }}
              onSwapExercise={(index) => void swapWorkoutExercise(index)}
              setMessage={setMessage}
              showExistingChoice={showExistingChoice}
              exerciseVisualsEnabled={exerciseVisualsEnabled}
              exercise3DPilotEnabled={exercise3DPilotEnabled}
              exercise3DDemosEnabled={exercise3DDemosEnabled}
              comparisonEnabled={comparisonEnabled}
              returnExerciseIndex={returnExerciseIndex}
              workoutEngineV2Enabled={workoutEngineV2Enabled}
              allowRegenerate={!iosFree && !workout?.beginnerProgramme}
              reuseSetup={reuseProgrammeSetup}
              onChangeSetup={() => changeProgrammeSetup()}
              workoutSaved={Boolean(savedWorkoutSummary) || dailyWorkoutCompleted}
              workout={workout}
            />
          ) : null}

          {workout ? (
            <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-zinc-300">
                  <CheckCircle2 className="text-lime" size={18} />
                  {completedCount}/{workout.exercises.length} exercises checked
                </span>
                <button
                  type="button"
                  onClick={() => setShowExistingChoice(true)}
                  className="flex items-center gap-1 text-xs font-semibold text-purple-300"
                >
                  <RotateCcw size={14} />
                  Options
                </button>
              </div>

              {workoutRestored ? (
                <p className="mt-4 rounded-xl border border-lime/20 bg-lime/10 px-4 py-3 text-sm leading-5 text-lime">
                  Welcome back. Your workout progress was saved, so you can continue where you left off.
                </p>
              ) : null}

              {savedWorkoutSummary ? (
                <div className="ascend-success-reveal mt-4 overflow-hidden rounded-2xl border border-lime/30 bg-ink">
                  <div className="relative aspect-[16/8] overflow-hidden">
                    <Image src={workoutHeroImage(answers)} alt="Completed workout" fill sizes="(max-width: 480px) 100vw, 416px" className="object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/25 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4">
                      {iosApp ? <FeedbackRing tone="move" /> : (
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-lime text-ink shadow-[0_0_32px_rgba(61,230,209,0.28)]">
                          <Check size={20} />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p role="status" className="text-xs font-bold uppercase tracking-[0.16em] text-lime">Workout saved{iosApp && " · Move updated"}</p>
                        <h3 className="mt-1 truncate text-xl font-semibold text-white">{savedWorkoutSummary.workoutTitle}</h3>
                      </div>
                    </div>
                  </div>
                  <div className="p-4">
                      <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-zinc-200">
                        <div className="rounded-xl border border-white/10 bg-ink/60 px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Duration</p>
                          <p className="mt-1 font-semibold">{savedWorkoutSummary.durationMinutes} min</p>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-ink/60 px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">{savedWorkoutSummary.caloriesLabel}</p>
                          <p className="mt-1 font-semibold">~{savedWorkoutSummary.estimatedCaloriesBurned} kcal</p>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-ink/60 px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Momentum Earned</p>
                          <p className="mt-1 font-semibold text-lime">+{savedWorkoutSummary.momentumEarned}</p>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-ink/60 px-3 py-3">
                          <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Workout Type</p>
                          <p className="mt-1 font-semibold">{savedWorkoutSummary.workoutType}</p>
                        </div>
                      </div>
                      <SavedWorkout3DLink workoutId={savedWorkoutSummary.training3DWorkoutId} from="coach" />
                      {workoutDebrief?.enabled && !(workoutDebrief.status === "available" && workoutDebrief.access?.mode === "automatic" && !workoutDebrief.access.canGenerate) ? (
                        <CoachZoeWorkoutDebrief
                          debrief={workoutDebrief}
                          onRequestReview={() => void requestWorkoutReview()}
                          isRequesting={isRequestingDebrief}
                        />
                      ) : (
                        <div className="mt-4 flex items-start gap-2 rounded-xl border border-purple-300/15 bg-purple-400/8 p-3"><ZoeAvatar size="sm" /><p className="text-sm leading-6 text-zinc-200">{savedWorkoutSummary.coachMessage}</p></div>
                      )}
                  </div>
                </div>
              ) : dailyWorkoutCompleted ? (
                <p className="mt-4 rounded-xl bg-lime/10 p-4 text-sm text-lime">This workout is already saved in your activity log.</p>
              ) : canSaveWorkout ? (
                <div className="mt-4 space-y-3">
                {workout.experienceVersion === 2 && !allExercisesCompleted ? <p className="text-sm leading-5 text-zinc-300">You can stop here. Zoe will remember only the exercises you checked.</p> : null}
                {(planLoggingPilotEnabled || workout.beginnerProgramme?.adaptive) && workout.experienceVersion === 2 && (iosFree || workout.planCompletionKey || workout.beginnerProgramme) ? <div className="rounded-xl border border-line bg-ink/55 p-3">
                  <button type="button" onClick={() => setShowWorkoutDetails(value => !value)} aria-expanded={showWorkoutDetails}
                    className="flex w-full items-center justify-between text-left text-sm font-semibold text-zinc-200">
                    <span>Add your actual reps or weight <span className="font-normal text-zinc-500">Optional</span></span>
                    {showWorkoutDetails ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </button>
                  {showWorkoutDetails ? <div className="mt-3 space-y-3">
                    <p className="text-xs leading-5 text-zinc-400">Only enter what you actually did. If sets differ, list each set’s reps. Leave an exercise blank to save it without performance details.</p>
                    {workout.exercises.map((exercise, index) => {
                      if (!checkedExercises.has(index)) return null;
                      const draft = observedExercises[index] ?? emptyObservedExercise();
                      const update = (change: Partial<ObservedExerciseDraft>) => setObservedExercises(current => ({
                        ...current, [index]: { ...(current[index] ?? emptyObservedExercise()), ...change }
                      }));
                      return <div key={`${index}:${exercise.name}`} className="rounded-lg border border-line p-3">
                        <p className="text-sm font-semibold text-white">{exercise.name}</p>
                        <p className="mt-1 text-xs text-zinc-500">Plan: {exercise.sets ? `${exercise.sets} sets` : exercise.duration ?? ""}{exercise.reps ? ` · ${exercise.reps} reps` : ""}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <label className="text-xs text-zinc-300">Sets done<input aria-label={`${exercise.name} sets done`} inputMode="numeric" value={draft.sets} onChange={event => update({ sets: event.target.value })} placeholder="Optional" className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base" /></label>
                          <label className="text-xs text-zinc-300">Reps done<input aria-label={`${exercise.name} reps done`} inputMode="text" value={draft.reps} onChange={event => update({ reps: event.target.value })} placeholder={workout.beginnerProgramme?.adaptive ? "e.g. 10, 9" : "10 or 10, 9, 8"} className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base" /></label>
                          <label className="text-xs text-zinc-300">Weight<input aria-label={`${exercise.name} weight`} inputMode="decimal" value={draft.load} onChange={event => update({ load: event.target.value })} placeholder="Optional" className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base" /></label>
                          <label className="text-xs text-zinc-300">Unit<select aria-label={`${exercise.name} weight unit`} value={draft.loadUnit} onChange={event => update({ loadUnit: event.target.value as "kg" | "lb" })} className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base"><option value="kg">kg</option><option value="lb">lb</option></select></label>
                          {exercise.duration && /\bsec(?:ond)?s?\b/i.test(exercise.duration)
                            ? <label className="col-span-2 text-xs text-zinc-300">Seconds per set<input aria-label={`${exercise.name} seconds done`} inputMode="numeric" value={draft.durationSeconds} onChange={event => update({ durationSeconds: event.target.value })} placeholder="Optional" className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base" /></label>
                            : exercise.duration ? <label className="col-span-2 text-xs text-zinc-300">Minutes done<input aria-label={`${exercise.name} minutes done`} inputMode="numeric" value={draft.durationMinutes} onChange={event => update({ durationMinutes: event.target.value })} placeholder="Optional" className="ascend-field mt-1 w-full rounded-lg px-2 py-2 text-base" /></label> : null}
                        </div>
                      </div>;
                    })}
                  </div> : null}
                </div> : null}
                {workout.experienceVersion === 2 ? <label className="block text-xs text-zinc-400">Minutes actually spent <span className="text-zinc-500">Optional</span>
                  <input aria-label="Minutes actually spent" inputMode="numeric" value={actualWorkoutMinutes}
                    onChange={event => setActualWorkoutMinutes(event.target.value)}
                    placeholder={`About ${estimateWorkoutDurationMinutes(workout.exercises.filter((_, index) => checkedExercises.has(index)))} min`}
                    className="ascend-field mt-1 w-full rounded-lg px-3 py-2 text-base" />
                </label> : null}
                {workout.experienceVersion === 2 ? <div>
                  <p className="mb-2 text-sm font-semibold text-zinc-200">How did that feel? <span className="font-normal text-zinc-500">Optional</span></p>
                  <div className="grid grid-cols-3 gap-2">
                    {([ ["too_easy", "Too easy"], ["about_right", "About right"], ["too_hard", "Too hard"] ] as const).map(([value, label]) => (
                      <button key={value} type="button" onClick={() => setEffortRating(value)} aria-pressed={effortRating === value}
                        className={`rounded-xl border px-2 py-2 text-xs font-semibold ${effortRating === value ? "border-lime bg-lime/10 text-lime" : "border-line text-zinc-300"}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div> : null}
                <button
                  type="button"
                  onClick={saveWorkoutCompletion}
                  disabled={isSavingWorkout} aria-busy={isSavingWorkout}
                  className="flex h-14 w-full items-center justify-center rounded-2xl bg-[linear-gradient(135deg,rgba(61,230,209,1),rgba(109,246,220,0.92))] text-base font-bold text-ink shadow-[0_18px_44px_rgba(61,230,209,0.24)] transition-transform duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {iosApp && isSavingWorkout && <span className="mr-2"><BusyIcon /></span>}
                  {isSavingWorkout ? "Saving workout..." : allExercisesCompleted ? "Complete & Save Workout" : "Save what I did"}
                </button>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-white/5 bg-ink/55 px-4 py-3 text-sm text-zinc-400">
                  Check off an exercise when you finish it. You can save a shorter session too.
                </div>
              )}
            </div>
          ) : null}
        </div>

        <section aria-label="Conversation" aria-live="polite" className="mt-2 flex-1 space-y-3 border-t border-line py-5">
          {messages.map((item, index) => (
            <StaggerItem key={`${item.role}-${index}`} index={Math.min(index, 5)} className={item.role === "user" ? "ml-auto max-w-[86%]" : "max-w-[92%]"}>
              <div className={`flex items-start gap-2 ${item.role === "user" ? "justify-end" : ""}`}>
                {item.role === "assistant" ? <ZoeAvatar size="sm" className="mt-0.5" /> : null}
                <div className={`rounded-xl p-3 text-sm leading-6 ${item.role === "user" ? "bg-lime text-ink" : "ascend-surface-subtle text-zinc-200"}`}>{item.text}</div>
              </div>
            </StaggerItem>
          ))}
          {isSending ? <p className="flex items-center gap-2 rounded-lg bg-surface p-3 text-sm text-zinc-400">{iosApp && <BusyIcon />}Coach is thinking...</p> : null}
        </section>

        <form className="sticky bottom-0 flex gap-2 border-t border-line bg-ink/95 pb-4 pt-3 backdrop-blur" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            className="h-12 flex-1 rounded-xl border border-line bg-surface px-3 outline-none focus:border-lime"
            placeholder="Ask Coach Zoe"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <button
            type="submit"
            disabled={isSending || !message.trim()}
            className="ascend-pressable grid h-12 w-12 place-items-center rounded-xl bg-lime text-ink disabled:opacity-60"
            aria-label="Send message"
          >
            {iosApp && isSending ? <BusyIcon /> : <Send size={19} />}
          </button>
        </form>
      </div>
    </main>
  );
}
