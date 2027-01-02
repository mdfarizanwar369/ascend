"use client";

import { useConfirmRemoval } from "@/components/tracking/useConfirmRemoval";

import { BusyIcon, FeedbackRing } from "./ActionFeedback";
import { iosFeedback } from "@/lib/iosFeedback";
import { isIosFreeEdition, useIosApp } from "@/lib/appEdition";
import { activityUnits, createActivityLibrary, formatActivityVolume, nudgeUuid, type ActivityVolume, type TrainingActivityDefinition } from "@ascend/shared";
import { completeWorkoutSchedule, getTrainingActivities } from "@/lib/ascendApi";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Flame, ListChecks, Save, Trash2, X, Zap } from "lucide-react";
import { deleteBurnLog, estimateBurnFromText, getBurnLogs, getCurrentCoachHomework, getMe, getMySubscription, saveBurnLog, TrainerHomeworkAssignment } from "@/lib/ascendApi";
import { Field, inputClass, selectClass } from "@/components/Field";
import { localDateKey } from "@/lib/date";
import { usablePlan } from "@/lib/subscriptionPlan";
import { forgetDashboardRecord, rememberDashboardRecord } from "@/lib/dataSync";
import { trainerHomeworkEnabled } from "@/lib/trainerHomeworkFlag";
import { workoutCaptureEnabled } from "@/lib/workoutCaptureFlag";
import { WorkoutCapturePanel } from "@/components/tracking/WorkoutCapturePanel";
import { trainerSessionCaptureEnabled } from "@/lib/trainerSessionFlag";
import { CoachedSessionsCard } from "@/components/tracking/CoachedSessionsCard";
import { MetricPulse } from "@/components/ExperienceVisuals";
import { TrackingHero, TrackingPageHeader, TrackingStatus } from "@/components/tracking/TrackingVisuals";
import { activityDraft, readActivityDraft, type ActivityDraft } from "./activityDraft";
import { SavedWorkout3DLink } from "@/components/training3d/SavedWorkout3DLink";

const burnRates: Record<string, number> = { Walking: 4, "Strength training": 6, Cycling: 8, Running: 10, "Group class": 7 };
function understandBurnText(text: string) {
  const lower = text.toLowerCase();
  const durationMatch = lower.match(/(\d+(?:\.\d+)?)\s*(min|mins|minute|minutes|km|kilometer|kilometers|k)/);
  const amount = durationMatch ? Number(durationMatch[1]) : 30;
  const unit = durationMatch?.[2] ?? "minutes";

  let activityType = "Strength training";
  if (lower.includes("run") || lower.includes("jog")) activityType = "Running";
  if (lower.includes("walk")) activityType = "Walking";
  if (lower.includes("cycle") || lower.includes("bike")) activityType = "Cycling";
  if (lower.includes("class") || lower.includes("hiit") || lower.includes("zumba")) activityType = "Group class";
  if (lower.includes("gym") || lower.includes("lift") || lower.includes("weight")) activityType = "Strength training";

  const durationMinutes = unit.startsWith("km") || unit === "k" ? Math.round(amount * (activityType === "Running" ? 6 : 12)) : Math.round(amount);
  return { activityType, durationMinutes: Math.max(durationMinutes, 1) };
}

const volumeLabels = { lap: "Laps", length: "Lengths", m: "Metres", km: "Kilometres", yd: "Yards", mi: "Miles",
  game: "Games", set: "Sets", round: "Rounds", hole: "Holes", rep: "Reps" };

export function BurnLogClient({ scheduleId, initialDetailed = false }: { scheduleId?: string; initialDetailed?: boolean }) {
  const coachedSessionsEnabled = trainerSessionCaptureEnabled();
  const homeworkFeatureEnabled = trainerHomeworkEnabled();
  const captureFeatureEnabled = workoutCaptureEnabled();
  const canUseDetailedCapture = captureFeatureEnabled;
  const [loggingMode, setLoggingMode] = useState<"quick" | "detailed">(initialDetailed ? "detailed" : "quick");
  const [detailedBusy, setDetailedBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activities, setActivities] = useState<TrainingActivityDefinition[]>([]);
  const [checkingCatalog, setCheckingCatalog] = useState(true);
  const hasSportsCatalog = activities.length > 0;
  const library = useMemo(() => createActivityLibrary(activities), [activities]);
  const { isActivityVolume, resolveTrainingActivity } = library;
  const [activityText, setActivityText] = useState("");
  const [manual, setManual] = useState<ActivityDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const description = useRef<HTMLTextAreaElement>(null);
  const parsed = useMemo(() => hasSportsCatalog ? readActivityDraft(library, activityText) : null, [hasSportsCatalog, library, activityText]);
  const draft = manual ?? parsed?.details ?? activityDraft(library, "Strength training");
  const { activityType, customActivity, durationMinutes, volumeUnit, volumeValue } = draft;
  const [todayCalories, setTodayCalories] = useState(0);
  const [todayLogs, setTodayLogs] = useState<Awaited<ReturnType<typeof getBurnLogs>>["burnLogs"]>([]);
  const [aiCalories, setAiCalories] = useState<number | null>(null);
  const [estimateNotes, setEstimateNotes] = useState("");
  const ios = useIosApp();
  const [savedActivity, setSavedActivity] = useState<{ id: string; message: string; training3DWorkoutId?: string } | null>(null);
  const { confirmRemoval, removalDialog } = useConfirmRemoval();
  const [status, setStatus] = useState("Loading today's burn...");
  const [isSaving, setIsSaving] = useState(false);
  const [isEstimating, setIsEstimating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [canUseAiEstimate, setCanUseAiEstimate] = useState(false);
  const [homework, setHomework] = useState<TrainerHomeworkAssignment | null>(null);
  const saveLockRef = useRef(false);

  const handleDetailedSaved = useCallback((burnLog: { id: string; metadata: Record<string, unknown>; created_at: string }, calories: number) => {
    rememberDashboardRecord("burn", burnLog);
    void iosFeedback("success");
    setTodayLogs((current) => [burnLog as Awaited<ReturnType<typeof getBurnLogs>>["burnLogs"][number], ...current]);
    setTodayCalories((current) => current + calories);
    if (scheduleId && nudgeUuid.test(scheduleId)) void completeWorkoutSchedule(scheduleId, burnLog.id).catch(() => setStatus("Workout saved. Please mark the planned session done in your workout schedule."));
  }, [scheduleId]);

  const busy = loading || checkingCatalog || isSaving || !!deletingId || isEstimating || detailedBusy;
  const activityName = activityType === "Other activity" ? customActivity.trim() : activityType;
  const sport = resolveTrainingActivity(activityType);
  const units = sport ? activityUnits(sport) : [];
  const rate = sport ? sport.caloriesPerMinute : burnRates[activityType] ?? 6;
  const estimatedCalories = aiCalories ?? (rate ? Math.round(rate * Number(durationMinutes || 0)) : undefined);
  const volume = units.length && volumeValue ? { value: Number(volumeValue.replace(",", ".")), unit: volumeUnit } : undefined;
  const validTime = Number.isSafeInteger(Number(durationMinutes)) && Number(durationMinutes) > 0
    && (!hasSportsCatalog || (/^\d+$/.test(durationMinutes) && Number(durationMinutes) <= 1440));
  const canSave = !busy && !(hasSportsCatalog && savedActivity) && activityName.length >= 2 && (!volume || (/^\d+(?:[.,]\d+)?$/.test(volumeValue) && isActivityVolume(volume, activityName)))
    && (durationMinutes ? validTime : Boolean(volume));
  const search = activityText.trim().toLowerCase();
  const suggestions = hasSportsCatalog && search.length >= 2 && !manual && !parsed?.review ? activities.filter(item =>
    item.label !== activityType && [item.label, ...item.aliases].some(name => name.toLowerCase().includes(search))).slice(0, 5) : [];
  const detailsLine = [
    volume && isActivityVolume(volume, activityName) && formatActivityVolume(volume),
    validTime && durationMinutes + " min",
    validTime && estimatedCalories !== undefined && "≈ " + estimatedCalories + " kcal"
  ].filter(Boolean).join(" · ");

  function resetReceipt() {
    if (!savedActivity) return;
    setSavedActivity(null);
    setStatus("");
  }

  function changeDescription(text: string) {
    resetReceipt();
    setActivityText(text);
    setManual(null);
    setEditing(false);
    setStatus("");
    setAiCalories(null);
    setEstimateNotes("");
  }

  function updateDraft(changes: Partial<ActivityDraft>) {
    setManual({ ...draft, ...changes });
    setAiCalories(null);
    setEstimateNotes("");
  }

  async function estimateFromText() {
    if (busy || hasSportsCatalog) return;
    resetReceipt();
    if (!canUseAiEstimate) {
      setStatus("Premium is required for AI burn estimates. You can still choose the activity and save it manually.");
      return;
    }

    const localEstimate = understandBurnText(activityText);
    setManual(activityDraft(library, localEstimate.activityType, String(localEstimate.durationMinutes)));
    setIsEstimating(true);
    setAiCalories(null);
    setEstimateNotes("");
    setStatus("Estimating activity burn...");

    try {
      const response = await estimateBurnFromText(activityText);
      setManual(activityDraft(library, response.estimate.activityType, String(response.estimate.durationMinutes)));
      setAiCalories(response.estimate.caloriesBurned);
      setEstimateNotes(response.estimate.notes ?? "");
      setStatus("AI burn estimate ready. Review, then save.");
    } catch {
      setStatus(`Estimated ${localEstimate.activityType.toLowerCase()} for ${localEstimate.durationMinutes} minutes. Review, then save.`);
    } finally {
      setIsEstimating(false);
    }
  }

  useEffect(() => {
    let isMounted = true;

    async function load() {
      try {
        const logs = await getBurnLogs();
        if (!isMounted) return;

        const today = localDateKey();
        const todaysLogs = logs.burnLogs.filter((log) => localDateKey(log.created_at) === today);
        const total = todaysLogs
          .reduce((sum, log) => sum + Number(log.metadata?.caloriesBurned ?? 0), 0);

        setTodayLogs(todaysLogs);
        setTodayCalories(total);
        setStatus("");
      } catch (error) {
        if (isMounted) {
          setStatus(error instanceof Error ? error.message : "Please log in again if activity burn does not load.");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    load();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!homeworkFeatureEnabled) return;
    let isMounted = true;

    getCurrentCoachHomework()
      .then((response) => {
        if (isMounted) setHomework(response.assignment);
      })
      .catch(() => {
        if (isMounted) setHomework(null);
      });

    return () => {
      isMounted = false;
    };
  }, [homeworkFeatureEnabled]);

  useEffect(() => {
    let isMounted = true;

    const profile = getMe({ fresh: true });
    void profile.then(async ({ user }) => {
      if (!isMounted || !user.training_3d_access?.week) return;
      const catalog = await getTrainingActivities();
      if (isMounted) setActivities(catalog.activities);
    }).catch(() => { if (isMounted) setActivities([]); })
      .finally(() => { if (isMounted) setCheckingCatalog(false); });
    Promise.all([getMySubscription(), profile])
      .then(([subscriptionResponse, meResponse]) => {
        if (!isMounted) return;
        const plan = usablePlan(
          subscriptionResponse.subscription.plan,
          subscriptionResponse.subscription.status,
          subscriptionResponse.subscription.current_period_end
        );
        setCanUseAiEstimate(plan === "premium" || plan === "trainer_pro" || meResponse.roles.includes("admin") || meResponse.roles.includes("owner"));
      })
      .catch(() => {
        if (isMounted) {
          setCanUseAiEstimate(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLockRef.current || !canSave) return;
    setSavedActivity(null);
    saveLockRef.current = true;
    setIsSaving(true);
    setStatus("Saving activity...");

    try {
      const saved = await saveBurnLog({
        activityType: activityName,
        sports3D: hasSportsCatalog && sport ? true : undefined,
        activityVolume: volume,
        durationMinutes: validTime ? Number(durationMinutes) : undefined,
        caloriesBurned: validTime ? estimatedCalories : undefined,
        scheduleId: scheduleId && nudgeUuid.test(scheduleId) ? scheduleId : undefined
      });
      if (hasSportsCatalog) {
        setActivityText("");
        setManual(null);
        setEditing(false);
      }
      rememberDashboardRecord("burn", saved.burnLog);
      setStatus("");
      void iosFeedback("success");
      setTodayLogs((current) => [saved.burnLog, ...current]);
      setTodayCalories((current) => current + (estimatedCalories ?? 0));
      setSavedActivity({
        id: saved.burnLog.id,
        training3DWorkoutId: hasSportsCatalog ? saved.training3DWorkoutId : undefined,
        message: !validTime && volume ? activityName + " · " + formatActivityVolume(volume) + " saved."
          : estimatedCalories === undefined ? `${activityName} saved. No calorie estimate added.`
          : saved.debrief?.enabled && saved.debrief.text
          ? saved.debrief.text
          : `${activityName} saved. About ${estimatedCalories} kcal added to today's movement.`
      });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save activity. Please make sure you are logged in.");
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  }

  const undoEntry = todayLogs.find((entry) => entry.id === savedActivity?.id);
  async function removeActivity(log: typeof todayLogs[number], undo = false) {
    if (busy || saveLockRef.current) return;
    if (!undo && !await confirmRemoval("Remove this activity from your history and today's progress?")) return;
    setDeletingId(log.id);
    try {
      await deleteBurnLog(log.id);
      const calories = Number(log.metadata?.caloriesBurned ?? log.metadata?.estimatedCaloriesBurned ?? 0);
      setTodayLogs((current) => current.filter((entry) => entry.id !== log.id));
      setTodayCalories((current) => Math.max(0, current - calories));
      forgetDashboardRecord("burn", log.id);
      setSavedActivity(null);
      if (undo) void iosFeedback("light");
      setStatus(undo ? "Activity undone." : "Activity entry removed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not remove that activity.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="ascend-page px-4 py-3 text-white sm:py-5">
      <div className="ascend-member-frame">
        <TrackingPageHeader eyebrow="Daily tracking" title="Movement" disabled={isSaving || detailedBusy} />

        <TrackingHero icon={Flame} label="Activity logged today" value={<MetricPulse pulseKey={todayCalories}>{todayCalories} kcal</MetricPulse>} detail="Movement added to Today's Progress" tone="amber" />

        {homework ? (
          <section className="ascend-branded-surface mt-4 rounded-xl border border-calm/30 bg-[linear-gradient(145deg,rgba(61,230,209,0.09),rgba(18,23,33,0.98))] p-4">
            <p className="ascend-eyebrow text-calm">Coach Homework</p>
            <h2 className="mt-2 text-xl font-semibold text-white">{homework.title}</h2>
            <p className="mt-2 text-sm text-zinc-300">Assigned by {homework.trainer_name ?? "your coach"}</p>
            <div className="mt-3 space-y-1 text-sm text-zinc-400">
              <p>Scheduled for {new Date(`${homework.assignment_date}T00:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
              <p>Due {new Date(`${homework.due_date}T00:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
            </div>
            {homework.coach_note ? (
              <div className="mt-3 rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-zinc-100">
                Coach note: {homework.coach_note}
              </div>
            ) : null}
            <Link
              href={`/coach-homework/${homework.id}`}
              className="ascend-pressable mt-4 flex h-12 items-center justify-center rounded-xl bg-lime font-semibold text-ink"
            >
              Start Homework
            </Link>
          </section>
        ) : null}

        {canUseDetailedCapture ? (
          <section className="ascend-surface mt-4 p-1" aria-label="Movement logging depth">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setLoggingMode("quick")}
                disabled={detailedBusy}
                aria-pressed={loggingMode === "quick"}
                className={`ascend-pressable flex min-h-14 items-center justify-center gap-2 rounded-[0.65rem] px-2 text-xs font-semibold transition-colors disabled:opacity-50 sm:text-sm ${loggingMode === "quick" ? "bg-lime text-ink" : "text-zinc-300"}`}
              >
                <Zap size={18} />
                <span>Quick Activity</span>
              </button>
              <button
                type="button"
                onClick={() => { resetReceipt(); setLoggingMode("detailed"); }}
                disabled={busy}
                aria-pressed={loggingMode === "detailed"}
                className={`ascend-pressable flex min-h-14 items-center justify-center gap-2 rounded-[0.65rem] px-2 text-xs font-semibold transition-colors disabled:opacity-50 sm:text-sm ${loggingMode === "detailed" ? "bg-lime text-ink" : "text-zinc-300"}`}
              >
                <ListChecks size={18} />
                <span>Detailed Workout</span>
              </button>
            </div>
          </section>
        ) : null}

        {!canUseDetailedCapture || loggingMode === "quick" ? (
        <form onSubmit={onSubmit} onChange={resetReceipt} className="ascend-surface mt-4 space-y-4 p-4">
          {hasSportsCatalog ? <>
            <div className="space-y-2">
              <label htmlFor="activity-description" className="block text-sm font-medium text-zinc-200">Tell Ascend what you did</label>
              <div className="relative">
                <textarea
                  ref={description} id="activity-description" rows={2} maxLength={500}
                  className="ascend-field block w-full resize-none rounded-xl border py-3 pl-3 pr-11 text-base leading-6 outline-none focus:border-lime"
                  value={activityText} disabled={busy} placeholder="Swam 10 laps breaststroke"
                  onChange={event => changeDescription(event.target.value)}
                />
                {activityText && <button type="button" aria-label="Clear activity" disabled={busy}
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-zinc-400"
                  onClick={() => { changeDescription(""); description.current?.focus(); }}><X size={18} /></button>}
              </div>
              {!search && !editing && !savedActivity && <p className="text-xs leading-5 text-[#bcdeef]">Search {activities.length} sports and variations or type what you did.</p>}
              {!!suggestions.length && <div className="flex flex-wrap gap-1.5">
                {suggestions.map(item =>
                  <button key={item.label} type="button" disabled={busy} className="ascend-pressable min-h-11 rounded-xl border border-[#33576c] bg-[#17242c] px-3 text-sm text-[#bcdeef]"
                    onClick={() => changeDescription(item.label)}>{item.label}</button>)}
              </div>}
            </div>
            {!savedActivity && <div className="rounded-xl border border-line bg-ink/30 px-3 py-1">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 py-2 text-sm leading-5" aria-live="polite" aria-atomic="true">
                  {activityName ? <>
                    <p className="break-words font-semibold">{activityName}</p>
                    {detailsLine && <p className="mt-1 text-lime">{detailsLine}</p>}
                    {durationMinutes && !validTime ? <p className="mt-1 text-xs text-amber-200">Enter 1 to 1,440 whole minutes.</p>
                      : !validTime && !volume ? <p className="mt-1 text-xs text-zinc-300">{units.length ? "Add a quantity or duration." : "Add the duration in minutes."}</p>
                      : estimatedCalories === undefined ? <p className="mt-1 text-xs text-zinc-300">No calorie estimate available.</p>
                      : !validTime ? <p className="mt-1 text-xs text-zinc-300">Add minutes for a calorie estimate, or save as is.</p> : null}
                  </> : <p className="text-zinc-300">{parsed?.review ? "Check the wording. Log different sports or strokes separately."
                    : search && !suggestions.length ? "No clear match. Try another name or choose an activity."
                    : search ? "Select a match or keep typing." : "Prefer to enter it yourself?"}</p>}
                </div>
                <button type="button" disabled={busy} className="ascend-pressable inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-lime"
                  aria-expanded={editing} aria-controls="activity-details" onClick={() => setEditing(!editing)}>
                  {editing ? "Hide details" : activityName ? "Edit details" : "Enter manually"}
                  <ChevronDown size={15} aria-hidden="true" className={editing ? "rotate-180" : ""} />
                </button>
              </div>
            </div>}
          </> : <>
            <Field label="Tell Ascend what you did">
              <input className={selectClass} value={activityText} disabled={busy} maxLength={500} placeholder="Ran 30 minutes"
                onChange={event => { setActivityText(event.target.value); setAiCalories(null); setEstimateNotes(""); }} />
            </Field>
            {!isIosFreeEdition() && <button type="button" disabled={busy || !activityText.trim()} onClick={estimateFromText}
              className="ascend-pressable h-11 w-full rounded-xl border border-lime/40 bg-lime/10 font-semibold text-lime disabled:opacity-60">
              {isEstimating ? "Estimating..." : canUseAiEstimate ? "Estimate with AI" : "Premium AI estimate"}
            </button>}
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">or enter it yourself</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          </>}

          {(!hasSportsCatalog || editing) && <div id="activity-details" className="space-y-4">
            <Field label="Activity">
              <select
                className={selectClass}
                value={activityType} disabled={busy}
                onChange={(event) => {
                  const sameSwim = sport?.swim && resolveTrainingActivity(event.target.value)?.swim;
                  updateDraft(sameSwim ? { activityType: event.target.value } : activityDraft(library, event.target.value, durationMinutes));
                }}
              >
                {hasSportsCatalog && <option value="" disabled>Choose an activity</option>}
                {hasSportsCatalog && Array.from(new Set(activities.map(item => item.category))).map(category => (
                  <optgroup key={category} label={category}>
                    {activities.filter(item => item.category === category).map(item =>
                      <option key={item.label} value={item.label}>{item.label}</option>)}
                  </optgroup>
                ))}
                {(hasSportsCatalog ? ["Strength training", "Group class", "Other activity"] : Object.keys(burnRates)).map((activity) => (
                  <option key={activity} value={activity}>
                    {activity}
                  </option>
                ))}
              </select>
            </Field>

            {hasSportsCatalog && activityType === "Other activity" ? <Field label="Activity name">
              <input className={inputClass} value={customActivity} disabled={busy} maxLength={100} placeholder="e.g. Climbing"
                onChange={event => updateDraft({ customActivity: event.target.value })} />
            </Field> : null}

            {sport && units.length > 0 ? <div className="grid grid-cols-2 gap-3">
              <Field label={sport.swim ? "Laps or distance" : sport.distance ? "Distance or laps" : "Quantity"}>
                <input className={inputClass} disabled={busy} value={volumeValue} inputMode={["m", "km", "yd", "mi"].includes(volumeUnit) ? "decimal" : "numeric"}
                  maxLength={12} placeholder="Optional" onChange={event => {
                    updateDraft({ volumeValue: event.target.value });
                  }} />
              </Field>
              <Field label="Unit">
                <select className={selectClass} value={volumeUnit} disabled={busy} onChange={event => {
                  updateDraft({ volumeUnit: event.target.value as ActivityVolume["unit"] });
                }}>
                  {units.map(unit =>
                    <option key={unit} value={unit}>{volumeLabels[unit]}</option>)}
                </select>
              </Field>
              {volume && !isActivityVolume(volume, activityName) ? <p className="col-span-2 text-xs text-amber-200">Check the distance or enter a positive whole count.</p> : null}
            </div> : null}

            <Field label="Minutes">
              <input
                className={inputClass}
                value={durationMinutes} disabled={busy}
                onChange={event => updateDraft({ durationMinutes: event.target.value })}
                inputMode="numeric"
                placeholder={volume ? "Optional" : "45"}
              />
            </Field>

            {hasSportsCatalog && sport && <p className="text-sm leading-5 text-[#bcdeef]">{sport.movement}</p>}
            {!hasSportsCatalog && <div className="ascend-inset p-4">
              <p className="text-sm text-zinc-400">Estimated burn</p>
              {validTime ? <p className="mt-1 text-3xl font-semibold">{estimatedCalories} kcal</p> : null}
              <p className="mt-2 text-sm leading-6 text-zinc-400">{estimateNotes || (validTime ? "A rough estimate. Effort and body weight affect your burn." : "Add minutes to estimate calories.")}</p>
            </div>}
          </div>}

          {ios && savedActivity && !status && <div className="flex items-center gap-3 font-semibold text-lime"><FeedbackRing tone="move" /> Move updated</div>}
          <TrackingStatus message={status || savedActivity?.message || ""} success={Boolean(savedActivity) && !deletingId && !status} actionHref="/dashboard"
            undo={ios && !scheduleId && undoEntry ? <button type="button" className="min-h-11 min-w-12 text-left font-semibold underline" disabled={!!deletingId}
              onClick={() => removeActivity(undoEntry, true)}>{deletingId === undoEntry.id ? "Removing…" : "Undo"}</button> : null} />
          {hasSportsCatalog && <SavedWorkout3DLink workoutId={savedActivity?.training3DWorkoutId} from="activity" />}
          {hasSportsCatalog && savedActivity && <button type="button" disabled={busy} className="ascend-pressable min-h-11 w-full text-sm font-semibold text-lime"
            onClick={() => { changeDescription(""); description.current?.focus(); }}>Log another activity</button>}

          {(!hasSportsCatalog || !savedActivity) && <button
            type="submit"
            disabled={!canSave}
            className="ascend-pressable flex h-12 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {ios && isSaving ? <span className="mr-2"><BusyIcon /></span> : <Save className="mr-2" size={18} />}
            {isSaving ? "Saving..." : "Save activity"}
          </button>}
        </form>
        ) : (
          <WorkoutCapturePanel onBusyChange={setDetailedBusy} onSaved={handleDetailedSaved} />
        )}
        {todayLogs.length ? (
          <section className="ascend-surface mt-4 p-4">
            <h2 className="text-base font-semibold">Today&apos;s movement</h2>
            <div className="mt-3 space-y-2">
              {todayLogs.map((log) => {
                const label = log.metadata?.workoutTitle ?? log.metadata?.activityType ?? "Activity";
                const calories = Number(log.metadata?.caloriesBurned ?? log.metadata?.estimatedCaloriesBurned ?? 0);
                return (
                  <div key={log.id} className="ascend-inset flex min-h-14 items-center gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{label}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {log.metadata?.activityVolume ? formatActivityVolume(log.metadata.activityVolume) + " · " : ""}
                        {log.metadata?.caloriesBurned != null || log.metadata?.estimatedCaloriesBurned != null ? calories + " kcal · " : ""}
                        {new Date(log.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </p>
                    </div>
                    <button type="button" onClick={() => removeActivity(log)} disabled={busy} className="ascend-pressable ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-red-400/30 text-red-300 disabled:opacity-50" aria-label={`Remove ${label}`}>
                      <Trash2 size={18} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
        {coachedSessionsEnabled ? <CoachedSessionsCard /> : null}
      </div>
      {removalDialog}
    </main>
  );
}
