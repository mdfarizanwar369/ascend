"use client";

import { BusyIcon, FeedbackRing } from "./ActionFeedback";
import { useIosApp } from "@/lib/appEdition";

import { isIosFreeEdition } from "@/lib/appEdition";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  CheckCircle2,
  ChevronRight,
  Dumbbell,
  Plus,
  RefreshCcw,
  Sparkles,
  Trash2
} from "lucide-react";
import { createRepeatWorkoutCaptureDraft } from "@ascend/shared";
import type {
  WorkoutCaptureConfidenceField,
  WorkoutCaptureDifficulty,
  WorkoutCaptureDraft,
  WorkoutCaptureExercise,
  WorkoutCaptureAllowance,
  WorkoutDebriefAccess,
  WorkoutDebriefView,
  WorkoutLoadBasis,
  WorkoutTrainingMethod
} from "@ascend/shared";
import { analyzeWorkoutCapture, generateWorkoutDebrief, getRecentDetailedWorkouts, getWorkoutDebrief, getWorkoutProgressionHistory, saveCapturedWorkout, waitForWorkoutDebrief } from "@/lib/ascendApi";
import { SavedWorkout3DLink } from "@/components/training3d/SavedWorkout3DLink";
import { inputClass, selectClass } from "@/components/Field";
import { CoachZoeWorkoutDebrief } from "@/components/coach/CoachZoeWorkoutDebrief";
import { workoutProgressionEnabled } from "@/lib/workoutProgressionFlag";
import { workoutProgressionV3Enabled } from "@/lib/workoutProgressionV3Flag";

type RecentWorkout = Awaited<ReturnType<typeof getRecentDetailedWorkouts>>["workouts"][number];
type SavedSummary = NonNullable<Awaited<ReturnType<typeof saveCapturedWorkout>>["summary"]>;
type ProgressionHistoryItem = Awaited<ReturnType<typeof getWorkoutProgressionHistory>>["history"][number];

type WorkoutCapturePanelProps = {
  onBusyChange?: (busy: boolean) => void;
  onSaved: (burnLog: { id: string; metadata: Record<string, unknown>; created_at: string }, calories: number) => void;
};

function optionalNumber(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalInteger(value: string) {
  const parsed = optionalNumber(value);
  return parsed === null ? null : Math.round(parsed);
}

function metadataText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

const METHOD_LABELS: Record<WorkoutTrainingMethod, string> = {
  fst_7: "FST-7",
  drop_set: "Drop set",
  back_off: "Back-off",
  ramp_up: "Ramp-up",
  rest_pause: "Rest-pause",
  amrap: "AMRAP",
  superset: "Superset",
  alternating_set: "Alternating",
  giant_set: "Giant set",
  circuit: "Circuit",
  short_rest: "Short rest"
};

const LOAD_BASIS_LABELS: Record<WorkoutLoadBasis, string> = {
  total: "total",
  per_side: "per side",
  per_hand: "per hand",
  assistance: "assistance",
  bodyweight: "bodyweight",
  bodyweight_plus: "bodyweight + load",
  machine_setting: "machine setting",
  band: "band",
  unknown: ""
};

function formatLoad(value: number | null | undefined, unit: "kg" | "lb" | null | undefined, basis: WorkoutLoadBasis | undefined) {
  if (basis === "bodyweight" && value === null) return "Bodyweight";
  if (basis === "band" && value === null) return "Resistance band";
  if (value === null || value === undefined) return null;
  const suffix = unit ? ` ${unit}` : "";
  const basisLabel = basis ? LOAD_BASIS_LABELS[basis] : "";
  return `${value}${suffix}${basisLabel ? ` ${basisLabel}` : ""}`;
}

function formatDuration(value: number | null | undefined, unit: "seconds" | "minutes" | null | undefined) {
  if (value === null || value === undefined || !unit) return null;
  return unit === "seconds" ? `${value} sec` : `${value} min`;
}

function exerciseFacts(exercise: WorkoutCaptureExercise) {
  const setDurations = [...new Set((exercise.setDetails ?? [])
    .map((set) => formatDuration(set.durationValue, set.durationUnit))
    .filter((value): value is string => Boolean(value)))];
  const facts = [
    exercise.sets ? `${exercise.sets} ${exercise.sets === 1 ? "set" : "sets"}` : null,
    exercise.reps ? `${exercise.approximateReps ? "~" : ""}${exercise.reps} reps` : null,
    formatLoad(exercise.load, exercise.loadUnit, exercise.loadBasis),
    exercise.loadText,
    exercise.durationValue && exercise.durationUnit ? `${exercise.durationValue} ${exercise.durationUnit}` : exercise.durationMinutes ? `${exercise.durationMinutes} min` : null,
    setDurations.length === 1 ? `${setDurations[0]} each set` : null,
    exercise.rpe ? `RPE ${exercise.rpe}` : null,
    exercise.rir !== null && exercise.rir !== undefined ? `${exercise.rir} RIR` : null,
    exercise.restSeconds !== null && exercise.restSeconds !== undefined ? `${exercise.restSeconds}s rest` : null,
    exercise.groupRounds ? `${exercise.groupRounds} rounds` : null
  ];
  return [...new Set(facts.filter((fact): fact is string => Boolean(fact)))];
}

function progressionFacts(exercise: WorkoutCaptureExercise) {
  const basis = exercise.loadBasis;
  const unit = exercise.loadUnit;
  const facts: string[] = [];
  if (exercise.startingLoad !== null && exercise.startingLoad !== undefined && exercise.workingLoad !== null && exercise.workingLoad !== undefined) {
    facts.push(`Progression: ${formatLoad(exercise.startingLoad, unit, basis)} -> ${formatLoad(exercise.workingLoad, unit, basis)}`);
  } else if (exercise.startingLoad !== null && exercise.startingLoad !== undefined) {
    facts.push(`Starting load: ${formatLoad(exercise.startingLoad, unit, basis)}`);
  }
  if (exercise.topLoad !== null && exercise.topLoad !== undefined) facts.push(`Top load: ${formatLoad(exercise.topLoad, unit, basis)}`);
  if (exercise.backoffLoad !== null && exercise.backoffLoad !== undefined) {
    const backoffStep = exercise.loadSteps?.find((step) => step.role === "backoff" || step.role === "correction");
    facts.push(`Back-off: ${formatLoad(exercise.backoffLoad, unit, basis)}${backoffStep?.reps ? ` x ${backoffStep.reps}` : ""}`);
  }
  return facts;
}

function parseMethodInput(value: string): WorkoutTrainingMethod[] {
  const normalized = value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  return Object.entries(METHOD_LABELS)
    .filter(([key, label]) => normalized.includes(key) || normalized.includes(label.toLowerCase()))
    .map(([key]) => key as WorkoutTrainingMethod);
}

function blankExercise(): WorkoutCaptureExercise {
  return {
    name: "",
    originalText: null,
    sets: null,
    reps: null,
    load: null,
    loadUnit: "kg",
    durationMinutes: null,
    restSeconds: null,
    note: null,
    movementPattern: "other",
    confidence: 1,
    needsConfirmation: false,
    section: null,
    exerciseOrder: null,
    loadBasis: "unknown",
    trainingMethods: [],
    loadSteps: [],
    setDetails: [],
    uncertainFields: [],
    fieldConfidence: {}
  };
}

function newCompletionKey() {
  return globalThis.crypto.randomUUID();
}

export function WorkoutCapturePanel({ onBusyChange, onSaved }: WorkoutCapturePanelProps) {
  const ios = useIosApp();
  const [workoutText, setWorkoutText] = useState("");
  const [draft, setDraft] = useState<WorkoutCaptureDraft | null>(null);
  const [completionKey, setCompletionKey] = useState<string | null>(null);
  const [recentWorkouts, setRecentWorkouts] = useState<RecentWorkout[]>([]);
  const [progressionHistory, setProgressionHistory] = useState<ProgressionHistoryItem[]>([]);
  const [allowance, setAllowance] = useState<WorkoutCaptureAllowance | null>(null);
  const [isLoadingRecent, setIsLoadingRecent] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [savedSummary, setSavedSummary] = useState<SavedSummary | null>(null);
  const [workoutDebrief, setWorkoutDebrief] = useState<WorkoutDebriefView | null>(null);
  const [debriefAccess, setDebriefAccess] = useState<WorkoutDebriefAccess | null>(null);
  const [savedDebriefs, setSavedDebriefs] = useState<Record<string, WorkoutDebriefView>>({});
  const [openDebriefId, setOpenDebriefId] = useState<string | null>(null);
  const [loadingDebriefId, setLoadingDebriefId] = useState<string | null>(null);
  const [requestingDebriefId, setRequestingDebriefId] = useState<string | null>(null);
  const saveLockRef = useRef(false);

  const busy = isAnalyzing || isSaving;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    let mounted = true;
    getRecentDetailedWorkouts(3)
      .then((response) => {
        if (mounted && response.enabled) {
          setRecentWorkouts(response.workouts);
          setAllowance(response.allowance);
          setDebriefAccess(response.debriefAccess ?? null);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setIsLoadingRecent(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!workoutProgressionV3Enabled()) return;
    let mounted = true;
    getWorkoutProgressionHistory(5)
      .then((response) => {
        if (mounted && response.enabled) setProgressionHistory(response.history);
      })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  const canSave = useMemo(() => {
    return Boolean(
      draft &&
      draft.title.trim().length >= 2 &&
      draft.workoutType.trim().length >= 2 &&
      Number(draft.durationMinutes) >= 5 && Number(draft.durationMinutes) <= 300 &&
      draft.exercises.length > 0 &&
      draft.exercises.every((exercise) =>
        exercise.name.trim().length > 0 &&
        (exercise.sets === null || (exercise.sets >= 1 && exercise.sets <= 100)) &&
        (exercise.load === null || (exercise.load >= 0 && exercise.load <= 2_000)) &&
        (exercise.durationMinutes === null || (exercise.durationMinutes >= 1 && exercise.durationMinutes <= 300)) &&
        (exercise.restSeconds === null || (exercise.restSeconds >= 0 && exercise.restSeconds <= 3_600)) &&
        !exercise.needsConfirmation
      )
    );
  }, [draft]);

  const activeUncertainties = useMemo(() => {
    if (!draft) return [];
    const workoutUncertainties = draft.uncertainties.filter((uncertainty) => {
      const lower = uncertainty.toLowerCase();
      if (lower.includes("duration") && Number(draft.durationMinutes) >= 5) return false;
      return !lower.startsWith("confirm ") && !lower.includes("confirm the details");
    });
    const fieldUncertainties = draft.exercises.flatMap((exercise) => {
      const fields = exercise.uncertainFields ?? [];
      return exercise.needsConfirmation && fields.length
        ? [`Confirm ${fields.map((field) => field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).join(" and ")} for ${exercise.name}.`]
        : [];
    });
    return [...new Set([...workoutUncertainties, ...fieldUncertainties])];
  }, [draft]);

  function resetCapture() {
    setWorkoutText("");
    setDraft(null);
    setCompletionKey(null);
    setSavedSummary(null);
    setWorkoutDebrief(null);
    setStatus("");
  }

  async function analyze() {
    if (!workoutText.trim() || isAnalyzing) return;
    setIsAnalyzing(true);
    setStatus("Reading your workout...");
    setSavedSummary(null);
    setWorkoutDebrief(null);
    try {
      const response = await analyzeWorkoutCapture({ text: workoutText, sourceMode: "text" });
      if (!response.enabled || !response.draft) {
        setStatus("Detailed Workout is temporarily unavailable. Quick Activity is still ready to use.");
        return;
      }
      setDraft(response.draft);
      setAllowance(response.allowance);
      setCompletionKey(newCompletionKey());
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Ascend could not read that workout. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  }

  function chooseRecentWorkout(workout: RecentWorkout) {
    const nextDraft = createRepeatWorkoutCaptureDraft(workout.metadata ?? {});
    if (!nextDraft) {
      setStatus("That workout does not contain enough detail to repeat.");
      return;
    }
    setWorkoutText("");
    setDraft(nextDraft);
    setCompletionKey(newCompletionKey());
    setSavedSummary(null);
    setWorkoutDebrief(null);
    setStatus("");
  }

  async function toggleSavedDebrief(workout: RecentWorkout) {
    if (openDebriefId === workout.id) {
      setOpenDebriefId(null);
      return;
    }
    if (savedDebriefs[workout.id]) {
      setOpenDebriefId(workout.id);
      return;
    }

    setLoadingDebriefId(workout.id);
    try {
      const response = await getWorkoutDebrief(workout.id);
      if (response.debrief.status !== "generated" && response.debrief.status !== "fallback") return;
      setSavedDebriefs((current) => ({ ...current, [workout.id]: response.debrief }));
      setOpenDebriefId(workout.id);
    } catch {
      setStatus("Coach Zoe's saved review is not available right now.");
    } finally {
      setLoadingDebriefId(null);
    }
  }

  async function requestSavedDebrief(workoutEventId: string, currentWorkout = false) {
    if (requestingDebriefId) return;
    setRequestingDebriefId(workoutEventId);
    try {
      let response = await generateWorkoutDebrief(workoutEventId);
      if (response.debrief.status === "pending" || response.debrief.status === "generating") {
        response = await waitForWorkoutDebrief(workoutEventId);
      }
      if (response.debrief.access) setDebriefAccess(response.debrief.access);
      if (currentWorkout) {
        setWorkoutDebrief(response.debrief);
      } else {
        setSavedDebriefs((current) => ({ ...current, [workoutEventId]: response.debrief }));
        setRecentWorkouts((current) => current.map((workout) => workout.id === workoutEventId
          ? { ...workout, debrief_status: response.debrief.status }
          : workout));
        setOpenDebriefId(workoutEventId);
      }
    } catch {
      setStatus("Coach Zoe could not review this workout yet. Your saved workout is safe, so you can try again.");
    } finally {
      setRequestingDebriefId(null);
    }
  }

  function updateDraft(patch: Partial<WorkoutCaptureDraft>) {
    setDraft((current) => current ? { ...current, ...patch } : current);
  }

  function updateExercise(index: number, patch: Partial<WorkoutCaptureExercise>, resolvedFields: WorkoutCaptureConfidenceField[] = []) {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((exercise, exerciseIndex) => {
          if (exerciseIndex !== index) return exercise;
          const remainingUncertainFields = (exercise.uncertainFields ?? []).filter((field) => !resolvedFields.includes(field as WorkoutCaptureConfidenceField));
          const fieldConfidence = { ...exercise.fieldConfidence };
          resolvedFields.forEach((field) => { fieldConfidence[field] = 1; });
          return {
            ...exercise,
            ...patch,
            needsConfirmation: remainingUncertainFields.length > 0,
            confidence: remainingUncertainFields.length ? exercise.confidence : Math.max(exercise.confidence, 0.9),
            uncertainFields: remainingUncertainFields,
            fieldConfidence
          };
        })
      };
    });
  }

  function confirmExerciseFields(index: number) {
    const fields = (draft?.exercises[index]?.uncertainFields ?? []) as WorkoutCaptureConfidenceField[];
    updateExercise(index, {}, fields);
  }

  function removeExercise(index: number) {
    setDraft((current) => current ? {
      ...current,
      exercises: current.exercises.filter((_, exerciseIndex) => exerciseIndex !== index)
    } : current);
  }

  async function save() {
    if (!draft || !canSave || !completionKey || saveLockRef.current) return;
    saveLockRef.current = true;
    setIsSaving(true);
    setStatus("Saving your workout...");
    try {
      const response = await saveCapturedWorkout({
        workoutCompletionKey: completionKey,
        userConfirmed: true,
        captureVersion: draft.version,
        sourceMode: draft.sourceMode,
        captureConfidence: draft.confidence,
        uncertaintyCount: activeUncertainties.length,
        workoutTitle: draft.title.trim(),
        workoutType: draft.workoutType.trim(),
        workoutDifficulty: draft.difficulty,
        durationMinutes: Number(draft.durationMinutes),
        exercises: draft.exercises
      });
      if (!response.enabled || !response.burnLog || !response.summary) {
        setStatus("Detailed Workout is temporarily unavailable. Quick Activity is still ready to use.");
        return;
      }
      onSaved(response.burnLog, response.summary.estimatedCaloriesBurned);
      setSavedSummary(response.summary);
      setWorkoutDebrief(response.debrief);
      if (response.debrief?.access) setDebriefAccess(response.debrief.access);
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
      setAllowance(response.allowance);
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Your workout was not saved. Please check your connection and try again.");
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  }

  if (savedSummary) {
    const freeLimitReached = allowance?.tier === "free" && allowance.remaining === 0;
    return (
      <section className="ascend-success-reveal mt-4 overflow-hidden rounded-2xl border border-lime/40 bg-surface" aria-live="polite">
        <div className="relative aspect-[16/8] overflow-hidden">
          <Image src="/workouts/goal-general-fitness.jpg" alt="Workout equipment ready for a session" fill sizes="(max-width: 480px) 100vw, 448px" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-5">
            {ios ? <FeedbackRing tone="move" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-lime text-ink"><CheckCircle2 size={25} /></span>}
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-lime">Workout saved</p>
              <h2 className="mt-1 text-xl font-semibold text-white">{savedSummary.workoutTitle}</h2>
              <p className="mt-1 text-sm text-zinc-200">{savedSummary.durationMinutes} min / ~{savedSummary.estimatedCaloriesBurned} kcal</p>
            </div>
          </div>
        </div>
        <div className="p-5">
        <SavedWorkout3DLink workoutId={savedSummary.training3DWorkoutId} from="log" />
        {workoutDebrief?.enabled && !(workoutDebrief.status === "available" && workoutDebrief.access?.mode === "automatic" && !workoutDebrief.access.canGenerate) ? (
          <CoachZoeWorkoutDebrief
            debrief={workoutDebrief}
            onRequestReview={() => void requestSavedDebrief(workoutDebrief.workoutEventId, true)}
            isRequesting={requestingDebriefId === workoutDebrief.workoutEventId}
          />
        ) : (
          <p className="ascend-inset mt-4 p-3 text-sm leading-6 text-zinc-300">{savedSummary.coachMessage}</p>
        )}
        {workoutProgressionV3Enabled() && savedSummary.progressionV3 ? (
          <div className="mt-3 rounded-lg border border-purple-400/35 bg-purple-400/10 p-3">
            <div className="flex items-center gap-2 text-purple-200">
              <Sparkles size={17} aria-hidden="true" />
              <p className="text-xs font-bold uppercase tracking-[0.14em]">
                {savedSummary.progressionV3.overallStatus === "personal_best" ? "Personal best" : "Progress intelligence"}
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold leading-6 text-white">{savedSummary.progressionV3.headline}</p>
            {(savedSummary.progressionV3.achievements[0] ?? savedSummary.progressionV3.reviewNotes[0]) ? (
              <p className="mt-1 text-sm leading-6 text-zinc-300">{savedSummary.progressionV3.achievements[0] ?? savedSummary.progressionV3.reviewNotes[0]}</p>
            ) : null}
            {savedSummary.progressionV3.nextSessionFocus ? (
              <div className="mt-3 border-t border-purple-300/15 pt-3">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-zinc-400">Next time</p>
                <p className="mt-1 text-sm leading-6 text-zinc-200">{savedSummary.progressionV3.nextSessionFocus}</p>
              </div>
            ) : null}
          </div>
        ) : workoutProgressionEnabled() && savedSummary.progression ? (
          <div className="mt-3 rounded-lg border border-purple-400/35 bg-purple-400/10 p-3">
            <div className="flex items-center gap-2 text-purple-200">
              <Sparkles size={17} aria-hidden="true" />
              <p className="text-xs font-bold uppercase tracking-[0.14em]">
                {savedSummary.progression.overallStatus === "progressed" ? "Progress detected" : "Performance saved"}
              </p>
            </div>
            <p className="mt-2 text-sm font-semibold leading-6 text-white">{savedSummary.progression.headline}</p>
            {savedSummary.progression.highlights[0] ? (
              <p className="mt-1 text-sm leading-6 text-zinc-300">{savedSummary.progression.highlights[0]}</p>
            ) : null}
          </div>
        ) : null}
        {freeLimitReached ? (
          <div className="mt-4 rounded-lg border border-calm/30 bg-calm/10 p-3 text-sm leading-6 text-zinc-200">
            <p>Your three free Detailed Workouts are saved. Quick Activity remains unlimited.</p>
            {!isIosFreeEdition() && <Link href="/subscription" className="mt-2 inline-flex font-semibold text-calm">Explore unlimited workouts</Link>}
          </div>
        ) : (
          <button
            type="button"
            onClick={resetCapture}
            className="ascend-pressable mt-4 flex h-12 w-full items-center justify-center rounded-xl border border-line bg-ink font-semibold text-white"
          >
            Log another workout
          </button>
        )}
        </div>
      </section>
    );
  }

  if (!draft) {
    const freeLimitReached = allowance?.tier === "free" && allowance.remaining === 0;
    return (
      <section className="ascend-surface mt-4 space-y-4 p-4">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-lime/15 text-lime">
            <Dumbbell size={22} />
          </span>
          <div>
            <h2 className="font-semibold text-white">Capture the whole session</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-400">Type, paste, or use your keyboard microphone. Short notes are enough.</p>
          </div>
        </div>

        {allowance ? (
          <div className="ascend-inset flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="text-zinc-400">Your access</span>
            <span className="font-semibold text-white">
              {allowance.tier === "premium" ? "Unlimited Detailed Workouts" : `${allowance.remaining} of ${allowance.limit} available now`}
            </span>
          </div>
        ) : null}

        <div>
          <label htmlFor="workout-capture-text" className="text-sm font-medium text-zinc-200">What did you do?</label>
          <textarea
            id="workout-capture-text"
            value={workoutText}
            onChange={(event) => {
              setWorkoutText(event.target.value);
              setStatus("");
            }}
            maxLength={5_000}
            rows={5}
            placeholder={"Bench 60kg 3x10\nLat pulldown 45kg 3x12\n45 minutes total"}
            className="ascend-field mt-2 w-full resize-none rounded-xl border px-3 py-3 text-base leading-6 outline-none focus:border-lime"
          />
          <p className="mt-2 text-xs leading-5 text-zinc-500">Ascend creates a review first. Nothing is saved automatically.</p>
        </div>

        {freeLimitReached ? (
          <div className="rounded-lg border border-calm/30 bg-calm/10 p-3 text-sm leading-6 text-zinc-200">
            <p>You&apos;ve saved three Detailed Workouts in the last seven days. Quick Activity remains unlimited.</p>
            {!isIosFreeEdition() && <Link href="/subscription" className="mt-2 inline-flex font-semibold text-calm">Explore unlimited workouts</Link>}
          </div>
        ) : null}

        {status ? <p className="ascend-inset p-3 text-sm text-zinc-300" role="status">{status}</p> : null}

        <button
          type="button"
          onClick={analyze}
          disabled={isAnalyzing || workoutText.trim().length < 2 || freeLimitReached}
          className="ascend-pressable flex h-12 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ios && isAnalyzing ? <span className="mr-2"><BusyIcon /></span> : <Sparkles className="mr-2" size={18} />}
          {isAnalyzing ? "Reading workout..." : "Create Workout Receipt"}
        </button>

        {!isLoadingRecent && recentWorkouts.length ? (
          <div className="border-t border-line pt-4">
            <p className="text-sm font-semibold text-white">Repeat a recent workout</p>
            <div className="mt-2 space-y-2">
              {recentWorkouts.map((workout) => (
                <div key={workout.id} className="ascend-inset overflow-hidden">
                  <button
                    type="button"
                    onClick={() => chooseRecentWorkout(workout)}
                    disabled={freeLimitReached}
                    className="ascend-pressable flex min-h-12 w-full items-center justify-between px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>
                      <span className="block font-medium text-white">{metadataText(workout.metadata.workoutTitle) ?? "Saved workout"}</span>
                      <span className="mt-0.5 block text-xs text-zinc-500">Use as today&apos;s starting point</span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-zinc-400" />
                  </button>
                  {workout.debrief_status === "generated" || workout.debrief_status === "fallback" || (workout.debrief_status === "available" && debriefAccess?.mode === "select_one") ? (
                    <>
                      <button
                        type="button"
                        onClick={() => workout.debrief_status === "available"
                          ? void requestSavedDebrief(workout.id)
                          : void toggleSavedDebrief(workout)}
                        disabled={loadingDebriefId === workout.id || requestingDebriefId === workout.id || (workout.debrief_status === "available" && !debriefAccess?.canGenerate)}
                        aria-expanded={openDebriefId === workout.id}
                        className="ascend-pressable flex min-h-11 w-full items-center border-t border-line px-3 text-left text-sm font-semibold text-purple-200 disabled:opacity-60"
                      >
                        {workout.debrief_status === "available"
                          ? debriefAccess?.canGenerate ? "Ask Zoe to review this workout" : "Weekly Zoe review used"
                          : openDebriefId === workout.id ? "Hide Zoe review" : "View Zoe review"}
                      </button>
                      {openDebriefId === workout.id && savedDebriefs[workout.id] ? (
                        <div className="border-t border-line p-3">
                          <CoachZoeWorkoutDebrief debrief={savedDebriefs[workout.id]} />
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {workoutProgressionV3Enabled() && progressionHistory.length ? (
          <div className="border-t border-line pt-4">
            <p className="text-sm font-semibold text-white">Recent progression</p>
            <div className="mt-2 space-y-2">
              {progressionHistory.slice(0, 3).map((item) => (
                <div key={item.workoutEventId} className="ascend-surface-subtle p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-medium text-white">{item.workoutTitle}</p>
                    <span className="text-xs text-zinc-500">{new Date(item.completedAt).toLocaleDateString([], { day: "numeric", month: "short" })}</span>
                  </div>
                  <p className="mt-1 text-sm leading-5 text-zinc-300">{item.intelligence.headline}</p>
                  {item.intelligence.nextSessionFocus ? <p className="mt-1 text-xs leading-5 text-zinc-500">Next: {item.intelligence.nextSessionFocus}</p> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  const receiptGroups = draft.exercises.reduce<Array<{ section: string | null; exercises: Array<{ exercise: WorkoutCaptureExercise; index: number }> }>>((groups, exercise, index) => {
    const section = exercise.section?.trim() || null;
    const existing = groups.at(-1);
    if (!existing || existing.section !== section) groups.push({ section, exercises: [] });
    groups.at(-1)?.exercises.push({ exercise, index });
    return groups;
  }, []);

  return (
    <section className="ascend-surface mt-4 space-y-4 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="ascend-eyebrow text-lime">Workout receipt</p>
          <h2 className="mt-1 text-xl font-semibold text-white">Review before saving</h2>
          <p className="mt-1 text-sm text-zinc-400">Only change what Ascend did not understand.</p>
        </div>
        <button
          type="button"
          onClick={resetCapture}
          disabled={busy}
          aria-label="Start workout capture again"
          className="ascend-pressable grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-ink text-zinc-300 disabled:opacity-50"
        >
          <RefreshCcw size={18} />
        </button>
      </div>

      {activeUncertainties.length ? (
        <div className="rounded-lg border border-amber-400/35 bg-amber-400/10 p-3">
          <p className="text-sm font-semibold text-amber-200">A few details need a look</p>
          <ul className="mt-2 space-y-1 text-sm leading-5 text-amber-100/80">
            {activeUncertainties.slice(0, 4).map((uncertainty) => <li key={uncertainty}>- {uncertainty}</li>)}
          </ul>
        </div>
      ) : (
        <p className="rounded-lg border border-lime/25 bg-lime/10 p-3 text-sm text-zinc-200">Ascend found the key details. Give them a quick check.</p>
      )}

      <div className="space-y-3">
        <label className="block">
          <span className="text-sm font-medium text-zinc-200">Workout name</span>
          <input className={`${inputClass} mt-2`} value={draft.title} onChange={(event) => updateDraft({ title: event.target.value })} maxLength={120} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Type</span>
            <input className={`${inputClass} mt-2`} value={draft.workoutType} onChange={(event) => updateDraft({ workoutType: event.target.value })} maxLength={80} />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Total minutes</span>
            <input
              className={`${inputClass} mt-2`}
              inputMode="numeric"
              value={draft.durationMinutes ?? ""}
              onChange={(event) => updateDraft({ durationMinutes: optionalInteger(event.target.value) })}
              placeholder="45"
            />
          </label>
        </div>
        <label className="block">
          <span className="text-sm font-medium text-zinc-200">Effort</span>
          <select className={`${selectClass} mt-2`} value={draft.difficulty} onChange={(event) => updateDraft({ difficulty: event.target.value as WorkoutCaptureDifficulty })}>
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="challenging">Challenging</option>
          </select>
        </label>
      </div>

      <div className="space-y-5">
        {receiptGroups.map((group, groupIndex) => (
          <div key={`${group.section ?? "workout"}-${groupIndex}`} className="space-y-3">
            {group.section ? <p className="ascend-eyebrow border-b border-line pb-2 text-purple-200">{group.section}</p> : null}
            {group.exercises.map(({ exercise, index }) => {
              const facts = exerciseFacts(exercise);
              const progressions = progressionFacts(exercise);
              const methods = exercise.trainingMethods ?? [];
              const uncertainFields = (exercise.uncertainFields ?? []) as WorkoutCaptureConfidenceField[];
              const uncertainFieldSet = new Set(uncertainFields);
              const fieldClass = (field: WorkoutCaptureConfidenceField, baseClass: string) => uncertainFieldSet.has(field)
                ? `${baseClass} border-amber-300/70 bg-amber-300/5 ring-1 ring-amber-300/20`
                : baseClass;
              const uncertaintyLabel = uncertainFields.map((field) => field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).join(" and ");
              return (
                <article
                  key={`${index}-${exercise.originalText ?? "exercise"}`}
                  className="rounded-xl border border-line bg-ink p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-white">{exercise.name}</h3>
                        {exercise.needsConfirmation ? <span className="rounded-full border border-amber-300/35 bg-amber-300/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.1em] text-amber-200">Check {uncertaintyLabel}</span> : null}
                      </div>
                      {facts.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {facts.map((fact) => <span key={fact} className="rounded-full border border-white/10 bg-surface px-2.5 py-1 text-xs text-zinc-300">{fact}</span>)}
                        </div>
                      ) : <p className="mt-1 text-sm text-zinc-500">No sets, reps, or load were stated.</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeExercise(index)}
                      disabled={busy}
                      aria-label={`Remove ${exercise.name}`}
                      className="ascend-pressable grid h-11 w-11 shrink-0 place-items-center rounded-xl text-zinc-400 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>

                  {progressions.length ? (
                    <div className="mt-3 space-y-1 rounded-lg border border-lime/15 bg-lime/5 p-3 text-sm text-zinc-200">
                      {progressions.map((fact) => <p key={fact}>{fact}</p>)}
                    </div>
                  ) : null}
                  {methods.length ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {methods.map((method) => <span key={method} className="rounded-full border border-purple-300/25 bg-purple-300/10 px-2.5 py-1 text-xs font-medium text-purple-100">{METHOD_LABELS[method]}</span>)}
                    </div>
                  ) : null}
                  {exercise.setDetails?.length && exercise.setDetails.length > 1 ? (
                    <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {exercise.setDetails.slice(0, 8).map((set) => (
                        <p key={`${set.order}-${set.load}-${set.reps}`} className="rounded-lg bg-surface px-2.5 py-2 text-xs text-zinc-400">
                          Set {set.order}: {[formatLoad(set.load, set.loadUnit, set.loadBasis), set.reps ? `${set.reps} reps` : null, formatDuration(set.durationValue, set.durationUnit), set.rpe ? `RPE ${set.rpe}` : null].filter(Boolean).join(" / ") || "Details not stated"}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {exercise.note ? <p className="mt-3 text-sm leading-6 text-zinc-400">{exercise.note}</p> : null}
                  {exercise.needsConfirmation && exercise.originalText ? (
                    <div className="mt-3 rounded-lg border border-amber-300/30 bg-amber-300/5 p-3">
                      <p className="text-xs font-semibold text-amber-100">Only {uncertaintyLabel} {uncertainFields.length === 1 ? "needs" : "need"} confirmation.</p>
                      <p className="mt-1 border-l-2 border-amber-300/40 pl-3 text-xs leading-5 text-amber-100/75">From your note: &quot;{exercise.originalText}&quot;</p>
                      <button type="button" onClick={() => confirmExerciseFields(index)} className="ascend-pressable mt-3 min-h-10 rounded-lg border border-amber-200/35 px-3 text-sm font-semibold text-amber-100">
                        Use the values shown
                      </button>
                    </div>
                  ) : null}

                  <details className="mt-3 border-t border-line pt-3" open={exercise.needsConfirmation || undefined}>
                    <summary className="cursor-pointer list-none text-sm font-semibold text-lime">{exercise.needsConfirmation ? `Check ${uncertaintyLabel}` : "Review or edit details"}</summary>
                    <div className="mt-3 space-y-3">
                      <input aria-label={`Exercise ${index + 1} name`} className={fieldClass("name", inputClass)} value={exercise.name} onChange={(event) => updateExercise(index, { name: event.target.value }, ["name"])} placeholder="Exercise name" maxLength={120} />
                      <label className="block">
                        <span className="text-xs text-zinc-500">Section</span>
                        <input className={`${fieldClass("section", inputClass)} mt-1`} value={exercise.section ?? ""} onChange={(event) => updateExercise(index, { section: event.target.value || null }, ["section"])} placeholder="Optional" maxLength={80} />
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <label><span className="text-xs text-zinc-500">Sets</span><input aria-label={`Sets for ${exercise.name}`} className={`${fieldClass("sets", inputClass)} mt-1`} inputMode="numeric" value={exercise.sets ?? ""} onChange={(event) => updateExercise(index, { sets: optionalInteger(event.target.value), completedSets: optionalInteger(event.target.value) }, ["sets"])} placeholder="3" /></label>
                        <label><span className="text-xs text-zinc-500">Reps</span><input aria-label={`Reps for ${exercise.name}`} className={`${fieldClass("reps", inputClass)} mt-1`} value={exercise.reps ?? ""} onChange={(event) => updateExercise(index, { reps: event.target.value || null }, ["reps"])} placeholder="10 or 8-10" maxLength={80} /></label>
                        <label><span className="text-xs text-zinc-500">Load</span><input className={`${fieldClass("load", inputClass)} mt-1`} inputMode="decimal" value={exercise.load ?? ""} onChange={(event) => { const load = optionalNumber(event.target.value); updateExercise(index, { load, loadUnit: load !== null ? exercise.loadUnit ?? "kg" : exercise.loadUnit }, ["load"]); }} placeholder="Optional" /></label>
                        <label><span className="text-xs text-zinc-500">Unit</span><select className={`${fieldClass("loadUnit", selectClass)} mt-1`} value={exercise.loadUnit ?? ""} onChange={(event) => updateExercise(index, { loadUnit: event.target.value ? event.target.value as "kg" | "lb" : null }, ["loadUnit"])}><option value="">Not stated</option><option value="kg">kg</option><option value="lb">lb</option></select></label>
                        <label className="col-span-2"><span className="text-xs text-zinc-500">Load meaning</span><select className={`${fieldClass("loadBasis", selectClass)} mt-1`} value={exercise.loadBasis ?? "unknown"} onChange={(event) => updateExercise(index, { loadBasis: event.target.value as WorkoutLoadBasis }, ["loadBasis"])}>{Object.entries(LOAD_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label || "Not stated"}</option>)}</select></label>
                        <label><span className="text-xs text-zinc-500">Minutes</span><input className={`${fieldClass("durationMinutes", inputClass)} mt-1`} inputMode="numeric" value={exercise.durationMinutes ?? ""} onChange={(event) => updateExercise(index, { durationMinutes: optionalInteger(event.target.value) }, ["durationMinutes"])} placeholder="Optional" /></label>
                        <label><span className="text-xs text-zinc-500">Rest seconds</span><input className={`${fieldClass("restSeconds", inputClass)} mt-1`} inputMode="numeric" value={exercise.restSeconds ?? ""} onChange={(event) => updateExercise(index, { restSeconds: optionalInteger(event.target.value) }, ["restSeconds"])} placeholder="Optional" /></label>
                        <label><span className="text-xs text-zinc-500">RPE</span><input className={`${fieldClass("rpe", inputClass)} mt-1`} inputMode="decimal" value={exercise.rpe ?? ""} onChange={(event) => updateExercise(index, { rpe: optionalNumber(event.target.value) }, ["rpe"])} placeholder="Optional" /></label>
                        <label><span className="text-xs text-zinc-500">RIR</span><input className={`${fieldClass("rir", inputClass)} mt-1`} inputMode="decimal" value={exercise.rir ?? ""} onChange={(event) => updateExercise(index, { rir: optionalNumber(event.target.value) }, ["rir"])} placeholder="Optional" /></label>
                      </div>
                      <label className="block"><span className="text-xs text-zinc-500">Methods</span><input className={`${fieldClass("trainingMethods", inputClass)} mt-1`} value={methods.map((method) => METHOD_LABELS[method]).join(", ")} onChange={(event) => updateExercise(index, { trainingMethods: parseMethodInput(event.target.value) }, ["trainingMethods"])} placeholder="Superset, drop set, FST-7" maxLength={160} /></label>
                      <label className="block"><span className="text-xs text-zinc-500">Note</span><input className={`${fieldClass("note", inputClass)} mt-1`} value={exercise.note ?? ""} onChange={(event) => updateExercise(index, { note: event.target.value || null }, ["note"])} placeholder="Optional" maxLength={500} /></label>
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => updateDraft({ exercises: [...draft.exercises, blankExercise()] })}
        disabled={busy || draft.exercises.length >= 30}
        className="ascend-pressable flex h-11 w-full items-center justify-center rounded-xl border border-line bg-ink font-semibold text-zinc-200 disabled:opacity-50"
      >
        <Plus className="mr-2" size={17} />
        Add exercise
      </button>

      {!canSave ? (
        <p className="text-sm text-amber-200">
          {draft.exercises.some((exercise) => exercise.needsConfirmation)
            ? "Confirm the highlighted details before saving. Everything else is ready."
            : "Add the workout name, total time, and at least one exercise to save."}
        </p>
      ) : null}
      {status ? <p className="ascend-inset p-3 text-sm text-zinc-300" role="status">{status}</p> : null}

      <button
        type="button"
        onClick={save}
        disabled={!canSave || busy}
        className="ascend-pressable flex h-12 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {ios && isSaving ? <span className="mr-2"><BusyIcon /></span> : <CheckCircle2 className="mr-2" size={19} />}
        {isSaving ? "Saving workout..." : "Confirm & Save Workout"}
      </button>
    </section>
  );
}
