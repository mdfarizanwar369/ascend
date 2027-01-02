import {
  CoachingMode,
  Training3DAccess,
  ActivityVolume,
  TrainingActivityDefinition,
  TrainingWeek3D,
  FoodBarcodeLookup,
  FoodNutritionLabelReading,
  FoodEstimate,
  SavedFoodBarcodeLabel,
  GoalType,
  MotivationAnchor,
  NutritionTargetInput,
  PrimaryBarrier,
  SubscriptionPlan,
  WorkoutCaptureAnalysisResponse,
  WorkoutCaptureAllowance,
  WorkoutCaptureDifficulty,
  WorkoutCaptureExercise,
  WorkoutCaptureSourceMode,
  ClientCoachedSession,
  TrainerCoachingSession,
  TrainerSessionActivitySummary,
  TrainerSessionNarratives,
  TrainerSessionIntelligence,
  TrainerSessionStartMode,
  TrainerBodyScanSharing,
  TrainerBodyScanSummary,
  TrainerSessionWorksheet,
  WorkoutCaptureDraft,
  WorkoutProgressionSnapshot,
  WorkoutProgressionHistoryItem,
  WorkoutProgressionIntelligenceV3,
  WorkoutDebriefView
} from "@ascend/shared";
import { api, apiBlob } from "./api";
import { getFirebaseToken } from "./authToken";
import type { DailyActivitySummary, HealthActivityConnection, HealthActivityImport, HealthActivityStatus,MomentumV2Breakdown,HealthExternalWorkout } from "@ascend/shared";
import type { AdaptiveProgrammeProgress, AdaptiveProgrammeSetup, BeginnerProgrammePrescription, BeginnerProgrammeSummary, OwnerExercisePilotSetup } from "@ascend/shared";
import type { PtBookingAction, PtBookingRole, PtBookingWeek, PtCalendarBlockInput, PtSessionWellbeing, PtTrainerOpenings } from "@ascend/shared";
import type { ChallengeDetail, ChallengeList, ChallengeRole, ChallengeRules } from "@ascend/shared";
import type { CoachingClientTrainingDetail, CoachingClientTrainingWeek, CoachingOverview } from "@ascend/shared";
export type { BeginnerProgrammeSummary } from "@ascend/shared";

export interface ProgressComparison {
  periodDays: number;
  daysTracked: number;
  hasComparison: boolean;
  current: { weightKg: number | null; momentum: number | null; checkinDays: number };
  baseline: { weightKg: number | null; momentum: number | null; checkinDays: number };
  highlights: Array<{ key: string; label: string; message: string }>;
}

export type HealthSyncSummary = {
  connected: boolean;
  todaySteps: number;
  averageSteps7d: number;
  todayActiveCalories: number;
  workoutsThisWeek: number;
  workoutCompletedToday: boolean;
  latestWorkoutAt: string | null;
  lastSyncedAt: string | null;
};

export type HealthSyncStatus = {
  provider: "health_connect";
  connected: boolean;
  permissions: string[];
  timezone: string | null;
  lastSyncedAt: string | null;
  summary: HealthSyncSummary | null;
  activitySummary?: DailyActivitySummary | null;
};

export type ImportedHealthSyncRecord = {
  type: "steps_daily" | "active_calories_daily" | "exercise_session";
  externalRecordId: string;
  recordedOn?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  valueNumeric?: number | null;
  unit?: string | null;
  sourceApp?: string | null;
  metadata?: Record<string, unknown> | null;
};

type BodyCompositionNutrition = NonNullable<NutritionTargetInput["bodyComposition"]>;
type CacheEntry<T> = { value: T; expiresAt: number };

const responseCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

function perfLogsEnabled() {
  if (process.env.NEXT_PUBLIC_API_TIMING === "1") return true;
  if (process.env.NODE_ENV === "production") return false;
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem("ascend:api-timing") === "1";
}

function bodyCompositionSaveDebugEnabled() {
  if (process.env.NEXT_PUBLIC_BODY_COMPOSITION_SAVE_DEBUG === "1") return true;
  if (process.env.NODE_ENV === "production") return false;
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem("ascend:body-composition-save-debug") === "1";
}

function traceApi(label: string, startedAt: number, extra: Record<string, unknown> = {}) {
  if (!perfLogsEnabled()) return;
  console.info("[ascend-api-timing]", label, {
    durationMs: Math.round(performance.now() - startedAt),
    ...extra
  });
}

function readCached<T>(cacheKey: string) {
  const cached = responseCache.get(cacheKey) as CacheEntry<T> | undefined;
  if (!cached) return null;
  if (Date.now() >= cached.expiresAt) {
    responseCache.delete(cacheKey);
    return null;
  }
  return cached.value;
}

function writeCached<T>(cacheKey: string, value: T, ttlMs: number) {
  responseCache.set(cacheKey, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

function invalidateCached(match?: string | RegExp) {
  if (!match) {
    responseCache.clear();
    inflightRequests.clear();
    return;
  }

  for (const key of [...responseCache.keys()]) {
    if (typeof match === "string" ? key.startsWith(match) : match.test(key)) {
      responseCache.delete(key);
    }
  }

  for (const key of [...inflightRequests.keys()]) {
    if (typeof match === "string" ? key.startsWith(match) : match.test(key)) {
      inflightRequests.delete(key);
    }
  }
}

function shouldRefreshToken(error: unknown) {
  if (!(error instanceof Error)) return false;
  return /401|invalid or expired token|missing bearer token|authentication is still loading/i.test(error.message);
}

async function authed<T>(path: string, options: RequestInit = {}) {
  const startedAt = performance.now();
  const shouldLogBodyCompositionSave = path.includes("/body-composition/scans") && options.method === "POST" && bodyCompositionSaveDebugEnabled();
  try {
    if (shouldLogBodyCompositionSave) console.info("[body-composition-save] Entering authed()", { path, method: options.method });
    const token = await getFirebaseToken();
    if (shouldLogBodyCompositionSave) console.info("[body-composition-save] Token resolved, entering api()", { path });
    const response = await api<T>(path, options, token);
    traceApi(path, startedAt, { method: options.method ?? "GET" });
    return response;
  } catch (error) {
    traceApi(path, startedAt, { method: options.method ?? "GET", failed: true });
    if (shouldLogBodyCompositionSave) {
      console.error("[body-composition-save] authed() failed before/inside api()", {
        path,
        error,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : null
      });
    }
    if (!shouldRefreshToken(error)) throw error;
    if (shouldLogBodyCompositionSave) console.info("[body-composition-save] Retrying with refreshed token", { path });
    const response = await api<T>(path, options, await getFirebaseToken(true));
    traceApi(`${path} retry`, startedAt, { method: options.method ?? "GET" });
    return response;
  }
}

async function authedBlob(path: string) {
  try {
    return await apiBlob(path, {}, await getFirebaseToken());
  } catch (error) {
    if (!shouldRefreshToken(error)) throw error;
    return apiBlob(path, {}, await getFirebaseToken(true));
  }
}

async function authedCached<T>(cacheKey: string, path: string, ttlMs: number) {
  const startedAt = performance.now();
  const cached = readCached<T>(cacheKey);
  if (cached) {
    traceApi(`${path} cache hit`, startedAt, { cacheKey });
    return cached;
  }

  const inflight = inflightRequests.get(cacheKey) as Promise<T> | undefined;
  if (inflight) {
    traceApi(`${path} inflight reuse`, startedAt, { cacheKey });
    return inflight;
  }

  const request = authed<T>(path)
    .then((response) => {
      // An invalidation removes this request from the map. Its caller still
      // receives the response, but the old response must not refill the cache.
      if (inflightRequests.get(cacheKey) === request) writeCached(cacheKey, response, ttlMs);
      return response;
    })
    .finally(() => {
      // A newer request may have started for this key after invalidation.
      if (inflightRequests.get(cacheKey) === request) inflightRequests.delete(cacheKey);
    });

  inflightRequests.set(cacheKey, request);
  return request;
}

async function withTimeout<T>(ms: number, action: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);

  try {
    return await action(controller.signal);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("AI is taking too long. Please try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function combineAbortSignals(signals: AbortSignal[]) {
  const availableSignals = signals.filter(Boolean);
  if (typeof AbortSignal !== "undefined" && "any" in AbortSignal) {
    return AbortSignal.any(availableSignals);
  }
  const controller = new AbortController();
  for (const signal of availableSignals) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export function completeOnboarding(input: {
  fullName: string;
  referralCode?: string;
  coachingMode?: CoachingMode;
  goalType: GoalType;
  gender?: "female" | "male" | "prefer_not_to_say";
  ageYears?: number;
  activityLevel?: "low" | "moderate" | "high";
  heightCm?: number;
  startingWeightKg: number;
  targetWeightKg?: number;
  primaryBarrier?: PrimaryBarrier;
  motivationAnchor?: MotivationAnchor | null;
}) {
  invalidateCached("me:");
  invalidateCached("nutrition:");
  return authed("/me/onboarding", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateGuideProfile(input: {
  gender: "female" | "male" | "prefer_not_to_say";
  ageYears: number;
  activityLevel: "low" | "moderate" | "high";
  heightCm: number;
  goalType: GoalType;
  targetWeightKg?: number | null;
}) {
  invalidateCached("me:");
  invalidateCached("nutrition:");
  return authed("/me/guide-profile", {
    method: "PATCH",
    body: JSON.stringify(input)
  });
}

export function requestAccountDeletion(confirmationText: string) {
  invalidateCached();
  return authed<{
    outcome: "deleted" | "requested";
    message: string;
    request: {
      id: string;
      email: string;
      fullName: string;
      primaryRole: string;
      mode: "immediate" | "manual_review";
      status: "requested" | "completed" | "rejected";
      reasonCodes: Array<"managed_role" | "live_paid_subscription" | "platform_owner">;
      requestedAt: string;
      processedAt: string | null;
      notes: string | null;
    };
  }>("/me/account-deletion", {
    method: "POST",
    body: JSON.stringify({ confirmationText })
  });
}

export function bootstrapOwner() {
  invalidateCached();
  return authed<{
    user: {
      id: string;
      email: string;
      full_name: string;
      primary_role: string;
    };
    roles: string[];
  }>("/auth/bootstrap-owner", {
    method: "POST"
  });
}

type MyProfileResponse = {
  user: {
    id: string;
    email: string;
    full_name: string;
    firebase_uid?: string;
    status?: string | null;
    primary_role?: "client" | "trainer" | "admin" | "owner";
    coaching_mode?: CoachingMode | string | null;
    goal_type?: GoalType | null;
    goal_updated_at?: string | null;
    gender?: "female" | "male" | "prefer_not_to_say" | string | null;
    age_years?: string | number | null;
    activity_level?: "low" | "moderate" | "high" | string | null;
    height_cm?: string | number | null;
    starting_weight_kg?: string | number | null;
    target_weight_kg?: string | number | null;
    primary_barrier?: PrimaryBarrier | null;
    motivation_anchor?: MotivationAnchor | null;
    goal_version?: string | number | null;
    gym_id?: string | null;
    assigned_trainer_id?: string | null;
    pt_booking_update?: boolean;
    assigned_trainer_name?: string | null;
    trainer_status?: string | null;
    profile_photo_url?: string | null;
    is_platform_owner?: boolean;
    voice_beta_enabled?: boolean;
    exercise_visuals_enabled?: boolean;
    body_scan_owner_preview_enabled?: boolean;
    training_3d_access?: Training3DAccess;
    weekly_client_training_3d?: boolean;
    body_scan_introductory_enabled?: boolean;
    athlete_mode_enabled?: boolean;
    body_composition_nutrition?: BodyCompositionNutrition | null;
    last_meaningful_activity_at?: string | null;
    return_mode_last_shown_at?: string | null;
    return_mode_shown_for_activity_at?: string | null;
  };
  roles: string[];
};

export function getMe({ fresh = false } = {}) {
  if (fresh) return authed<MyProfileResponse>("/me");
  return authedCached<MyProfileResponse>("me:profile", "/me", 15_000);
}

export function getTrainingActivities() {
  return authed<{ activities: TrainingActivityDefinition[] }>("/me/training-activities", { cache: "no-store" });
}

export function getTrainingWeek3D(weekStart?: string, signal?: AbortSignal, workoutId?: string) {
  const search = workoutId ? `?workoutId=${encodeURIComponent(workoutId)}`
    : weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : "";
  return authed<TrainingWeek3D>(`/me/training-week-3d${search}`, { signal, cache: "no-store" });
}

export type VoiceTodayIntent = "calories_consumed" | "calories_remaining" | "protein_remaining" | "water_logged" | "today_summary";

export function getVoiceToday(intent: VoiceTodayIntent) {
  const offset = new Date().getTimezoneOffset();
  return authed<{
    intent: VoiceTodayIntent;
    spokenText: string;
    totals: { calories: number; proteinG: number; waterMl: number; meals: number };
    targets: { calories: number; proteinG: number; waterMl: number };
  }>(`/me/voice/today?intent=${encodeURIComponent(intent)}&timezoneOffsetMinutes=${offset}`);
}

export function listMonthlyChallenges(role: ChallengeRole) {
  return authed<ChallengeList>(`/monthly-challenges/${role}`);
}

export function getMonthlyChallenge(role: ChallengeRole, id: string) {
  return authed<ChallengeDetail>(`/monthly-challenges/${role}/${id}`);
}

export function saveMonthlyChallenge(role: "trainer" | "gym", rules: ChallengeRules & { gymId: string; publish: boolean }, edit?: { id: string; version: number }) {
  return authed<{ id: string }>(`/monthly-challenges/${role}${edit ? `/${edit.id}` : ""}`, {
    method: edit ? "PUT" : "POST",
    body: JSON.stringify({ ...rules, version: edit?.version })
  });
}

export function setMonthlyChallengeMembership(id: string, membership: { displayName: string | null } | null) {
  return authed<{ saved: boolean }>(`/monthly-challenges/member/${id}/membership`, {
    method: membership ? "PUT" : "DELETE",
    body: membership ? JSON.stringify(membership) : undefined
  });
}

export function confirmChallengeMealDay(id: string, day: string) {
  return authed<{ saved: boolean }>(`/monthly-challenges/member/${id}/meal-day`, {
    method: "PUT", body: JSON.stringify({ day })
  });
}

export function getVoiceTodayAudio(intent: VoiceTodayIntent) {
  return authed<{ spokenText: string; audioBase64: string; mimeType: "audio/wav" }>("/me/voice/today/audio", {
    method: "POST",
    body: JSON.stringify({ intent, timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export function claimReturnMode() {
  return authed<{
    returnMode: {
      claimed: boolean;
      fullName?: string;
      inactivityBucket?: "5_13_days" | "14_29_days" | "30_plus_days";
    };
  }>("/me/return-mode/claim", { method: "POST" });
}

export function continueReturnMode() {
  return authed<{ recorded: boolean }>("/me/return-mode/continue", { method: "POST" });
}

export function saveProfilePhoto(imageDataUrl: string) {
  invalidateCached("me:");
  return authed<{ profilePhotoUrl: string }>("/me/profile-photo", {
    method: "POST",
    body: JSON.stringify({ imageDataUrl })
  });
}

export function removeProfilePhoto() {
  invalidateCached("me:");
  return authed<{ removed: boolean }>("/me/profile-photo", { method: "DELETE" });
}

export function getFoodLogs(
  filters: { range?: "today" | "7d" | "30d" | "all"; order?: "newest" | "oldest"; limit?: number; offset?: number } = {}
) {
  const params = new URLSearchParams();
  if (filters.range) params.set("range", filters.range);
  if (filters.order) params.set("order", filters.order);
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.offset) params.set("offset", String(filters.offset));
  const query = params.toString();

  return authedCached<{
    foodLogs: Array<{
      id: string;
      image_url?: string | null;
      image_s3_key?: string | null;
      meal_type?: "breakfast" | "lunch" | "dinner" | "snack" | string;
      estimated_food_name: string;
      description?: string | null;
      calories: number;
      protein_g: string | number;
      carbs_g: string | number;
      fat_g: string | number;
      ai_estimate_raw?: unknown;
      was_edited_by_user?: boolean;
      logged_at: string;
    }>;
    nextOffset?: number | null;
  }>(`dashboard:food-logs:${query || "all"}`, `/food-logs${query ? `?${query}` : ""}`, 15_000);
}

export async function getAllFoodLogs() {
  return { foodLogs: await collectAllHistory(async (offset) => {
    const page = await getFoodLogs({ range: "all", order: "newest", limit: 100, offset });
    return { items: page.foodLogs, nextOffset: page.nextOffset };
  }) };
}

export function clearAscendResponseCache() {
  invalidateCached();
}

function invalidateDashboardReadCaches() {
  invalidateCached("dashboard:");
}

export function deleteFoodLog(foodLogId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{ deleted: true; foodLogId: string }>(`/food-logs/${foodLogId}`, { method: "DELETE" });
}

type HistoryPageOptions = { limit?: number; offset?: number };

function historyPageQuery(options: HistoryPageOptions) {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  const query = params.toString();
  return query ? `?${query}` : "";
}

async function collectAllHistory<T>(load: (offset: number) => Promise<{ items: T[]; nextOffset?: number | null }>) {
  const items: T[] = [];
  let offset = 0;
  for (let page = 0; page < 100; page += 1) {
    const response = await load(offset);
    items.push(...response.items);
    if (response.nextOffset === null || response.nextOffset === undefined) return items;
    offset = response.nextOffset;
  }
  throw new Error("History is larger than the supported safety limit.");
}

export function getWeightLogs(options: HistoryPageOptions = {}) {
  const query = historyPageQuery(options);
  return authedCached<{
    weightLogs: Array<{
      id: string;
      weight_kg: string | number;
      logged_at: string;
    }>;
    nextOffset?: number | null;
  }>(`dashboard:weight-logs:${query || "first"}`, `/weight-logs${query}`, 15_000);
}

export function getWaterLogs(options: HistoryPageOptions = {}) {
  const query = historyPageQuery(options);
  return authedCached<{
    waterLogs: Array<{
      id: string;
      amount_ml: number;
      logged_at: string;
    }>;
    nextOffset?: number | null;
  }>(`dashboard:water-logs:${query || "first"}`, `/water-logs${query}`, 15_000);
}

export async function getAllWeightLogs() {
  return { weightLogs: await collectAllHistory(async (offset) => {
    const page = await getWeightLogs({ limit: 100, offset });
    return { items: page.weightLogs, nextOffset: page.nextOffset };
  }) };
}

export async function getAllWaterLogs() {
  return { waterLogs: await collectAllHistory(async (offset) => {
    const page = await getWaterLogs({ limit: 100, offset });
    return { items: page.waterLogs, nextOffset: page.nextOffset };
  }) };
}

export function deleteWeightLog(weightLogId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  invalidateCached("nutrition:");
  return authed<{ deleted: true; weightLogId: string }>(`/weight-logs/${weightLogId}`, { method: "DELETE" });
}

export function deleteWaterLog(waterLogId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  return authed<{ deleted: true; waterLogId: string }>(`/water-logs/${waterLogId}`, { method: "DELETE" });
}

export function saveWeightLog(input: { weightKg: number; loggedAt?: string }) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  invalidateCached("nutrition:");
  return authed<{
    weightLog: {
      id: string;
      weight_kg: string | number;
      logged_at: string;
    };
    milestone?: {
      id: string;
      goal_type: GoalType;
      target_weight_kg: string | number;
      achieved_weight_kg: string | number;
      achieved_at: string;
    } | null;
  }>("/weight-logs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getGoalStatus() {
  return authedCached<{
    goalStatus: {
      goal_type?: GoalType | null;
      goal_updated_at?: string | null;
      goal_version?: string | number | null;
      starting_weight_kg?: string | number | null;
      target_weight_kg?: string | number | null;
      current_weight_kg?: string | number | null;
      milestone_id?: string | null;
      milestone_goal_type?: GoalType | null;
      milestone_target_weight_kg?: string | number | null;
      achieved_weight_kg?: string | number | null;
      achieved_at?: string | null;
      acknowledged_at?: string | null;
    };
  }>("dashboard:goal-status", "/me/goal-status", 15_000);
}

export function getMyProgressComparison() {
  return authedCached<{ comparison: ProgressComparison }>("dashboard:progress-comparison", "/me/progress-comparison", 15_000);
}

export function acknowledgeGoalMilestone(milestoneId: string) {
  invalidateCached("memory:");
  return authed(`/me/goal-milestones/${milestoneId}/acknowledge`, { method: "PATCH" });
}

export function saveWaterLog(input: { amountMl: number; loggedAt?: string }) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{
    waterLog: {
      id: string;
      amount_ml: number;
      logged_at: string;
    };
  }>("/water-logs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getHabits() {
  return authedCached<{
    habits: Array<{
      id: string;
      name: string;
      frequency: string;
      active: boolean;
      created_at: string;
    }>;
  }>("dashboard:habits", "/habits", 15_000);
}

export function createHabit(input: { name: string; frequency?: "daily" | "weekly" }) {
  invalidateDashboardReadCaches();
  return authed<{
    habit: {
      id: string;
      name: string;
      frequency: string;
      active: boolean;
      created_at: string;
    };
  }>("/habits", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getHabitLogs() {
  return authedCached<{
    habitLogs: Array<{
      id: string;
      habit_id: string;
      completed: boolean;
      logged_at: string;
    }>;
  }>("dashboard:habit-logs", "/habit-logs", 15_000);
}

export function saveHabitLog(input: { habitId: string; completed?: boolean; loggedAt?: string }) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  return authed<{
    habitLog: {
      id: string;
      habit_id: string;
      completed: boolean;
      logged_at: string;
    };
  }>("/habit-logs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function getComplianceToday() {
  const [base,privateActivity] = await Promise.all([authedCached<{
    compliance: {
      id: string;
      score: number;
      food_score: number;
      weight_score: number;
      water_score: number;
      habit_score: number;
      fuel_score?: number;
      move_score?: number;
      recover_score?: number;
      focus_score?: number | null;
      fuel_status?: "strong" | "building" | "needs_attention" | "not_available";
      move_status?: "strong" | "building" | "needs_attention" | "not_available";
      recover_status?: "strong" | "building" | "needs_attention" | "not_available";
      focus_status?: "strong" | "building" | "needs_attention" | "not_available";
      focus_active?: boolean;
      period_start?: string;
      period_end?: string;
      score_version?: "v2";
      calculated_for_date: string;
    } | null;
  }>("dashboard:compliance-today", "/compliance/today", 15_000),getPrivateHealthInsights().catch(() => null)]);
  const score = privateActivity?.momentum;
  if (!score || !base.compliance) return base;
  // This override is for the signed-in member's own screen only. No Health-
  // derived score is written into the shared server/trainer/AI score tables.
  return { compliance:{ ...base.compliance,score:score.score,fuel_score:score.fuelScore,move_score:score.moveScore,
    recover_score:score.recoverScore,focus_score:score.focusScore,fuel_status:score.fuelStatus,move_status:score.moveStatus,
    recover_status:score.recoverStatus,focus_status:score.focusStatus,focus_active:score.focusActive,
    food_score:score.fuelScore,weight_score:score.moveScore,water_score:score.recoverScore,habit_score:score.focusScore ?? 0,
    period_start:score.periodStart,period_end:score.periodEnd,score_version:score.scoreVersion,calculated_for_date:score.periodEnd } };
}

export function getMyStreak() {
  return authedCached<{
    streak: {
      current: number;
      best: number;
      activeDaysThisWeek: number;
      checkedInToday: boolean;
    };
  }>("dashboard:streak", "/streaks/me", 15_000);
}

export function getBurnLogs(options: HistoryPageOptions = {}) {
  const query = historyPageQuery(options);
  return authedCached<{
    burnLogs: Array<{
      id: string;
      metadata: {
        activityType?: string;
        activityVolume?: ActivityVolume;
        durationMinutes?: number;
        caloriesBurned?: number;
        estimatedCaloriesBurned?: number;
        caloriesSource?: "estimated_met" | "health_provider_actual";
        workoutTitle?: string;
        workoutType?: string;
        workoutDifficulty?: "easy" | "moderate" | "challenging";
        workoutDifficultyLabel?: string;
        coachMessage?: string;
        momentumEarned?: number;
        source?: string;
        workoutCompletionKey?: string;
        trainerHomeworkAssignmentId?: string;
        trainerHomeworkAssignedDate?: string;
        trainerHomeworkDueDate?: string;
        trainerHomeworkCoachNote?: string | null;
        trainerHomeworkTrainerName?: string | null;
      };
      created_at: string;
    }>;
    nextOffset?: number | null;
  }>(`dashboard:burn-logs:${query || "first"}`, `/burn-logs${query}`, 15_000);
}

export async function getAllBurnLogs() {
  return { burnLogs: await collectAllHistory(async (offset) => {
    const page = await getBurnLogs({ limit: 100, offset });
    return { items: page.burnLogs, nextOffset: page.nextOffset };
  }) };
}

export function deleteBurnLog(burnLogId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  return authed<{ deleted: true; burnLogId: string }>(`/burn-logs/${burnLogId}`, { method: "DELETE" });
}

export function getTodayMission() {
  return authedCached<{
    mission: {
      id: string;
      title: string;
      status: "open" | "completed";
      due_date: string;
      completed_at?: string | null;
      trainer_name?: string | null;
      created_at: string;
    } | null;
  }>("dashboard:mission", "/missions/today", 15_000);
}

export function getLatestRecognition() {
  return authedCached<{
    recognition: {
      id: string;
      message: string;
      signal: string;
      trainer_name?: string | null;
      created_at: string;
    } | null;
  }>("dashboard:recognition", "/recognitions/latest", 20_000);
}

export type CoachPresenceMessage = {
  id: string;
  trigger_type: string;
  message: string;
  tone: string;
  dismissed_at?: string | null;
  shown_count?: number;
  created_at: string;
};

export type CoachPresenceSettings = {
  style: "motivational" | "balanced" | "minimal";
  paused: boolean;
  pauseUntil?: string | null;
};

export function getCoachPresence() {
  return authedCached<{
    latest: CoachPresenceMessage | null;
    history: CoachPresenceMessage[];
    settings: CoachPresenceSettings;
  }>("coach:presence", "/coach-presence", 20_000);
}

export async function getHealthSyncStatus() {
  const [legacy,activity] = await Promise.all([
    authedCached<{ status: HealthSyncStatus }>("health-sync:status", "/health-sync/status", 20_000),
    getHealthActivityStatus().catch(() => null)
  ]);
  return { status: { ...legacy.status,activitySummary:activity?.status.summary ?? null } };
}

export function getHealthActivityStatus() {
  return authed<{ status: HealthActivityStatus }>("/health-sync/v2/status");
}
export function connectHealthActivity(input: { installationId: string; timezone: string; consentVersion: string; consented: true; select: boolean }) {
  return authed<{ connection: HealthActivityConnection; timezone: string; calendarGeneration: string }>("/health-sync/v2/connect",{ method:"POST",body:JSON.stringify(input) });
}
export async function importHealthActivity(input: HealthActivityImport) {
  const result = await authed<{ accepted: boolean; requestId: string }>("/health-sync/v2/import",{ method:"POST",body:JSON.stringify(input) });
  invalidateCached();
  return result;
}
export async function disconnectHealthActivity(installationId: string, deleteHistory = false) {
  const result = await authed("/health-sync/v2/" + (deleteHistory ? "history" : "disconnect"), {
    method:deleteHistory ? "DELETE" : "POST",body:JSON.stringify({ installationId,...(deleteHistory ? { confirmation:"DELETE IMPORTED HISTORY" } : {}) })
  });
  invalidateCached();
  return result;
}
export async function saveHealthManualAdjustment(activityId: string, activeCalories: number | null, untracked: boolean, matchedWorkoutId: string | null = null) {
  const result = await authed(`/activity/manual/${encodeURIComponent(activityId)}`,{ method:"PATCH",body:JSON.stringify({ activeCalories,untracked,matchedWorkoutId }) });
  invalidateCached();
  return result;
}
export function getDailyActivity(day?: string) {
  return authed<{ summary: DailyActivitySummary | null }>(`/activity/daily${day ? `?day=${encodeURIComponent(day)}` : ""}`);
}
export function getPrivateHealthInsights() {
  return authedCached<{ days:DailyActivitySummary[]; momentum:MomentumV2Breakdown | null }>("health:private-insights","/activity/private-insights",15_000);
}
export async function selectHealthActivitySource(installationId: string) {
  const result = await authed<{ requested:boolean }>("/health-sync/v2/select-source",{ method:"POST",body:JSON.stringify({ installationId }) });
  clearAscendResponseCache(); return result;
}
export function exportHealthActivity() {
  return authed<Record<string,unknown>>("/health-sync/v2/export");
}
export function getHealthWorkoutHistory(day: string,after?: string) {
  return authed<{ workouts:HealthExternalWorkout[]; nextCursor:string | null; timezone:string | null }>(`/activity/workouts?day=${encodeURIComponent(day)}${after ? `&after=${encodeURIComponent(after)}` : ""}`);
}
export async function changeHealthReportingTimezone(timezone: string,calendarGeneration: string) {
  const result=await authed<{ saved:boolean }>("/health-sync/v2/timezone",{ method:"POST",body:JSON.stringify({ timezone,calendarGeneration }) });
  invalidateCached(); return result;
}

export function importHealthSync(input: {
  provider: "health_connect";
  permissions: string[];
  timezone: string | null;
  syncedAt?: string | null;
  records: ImportedHealthSyncRecord[];
}) {
  invalidateCached("health-sync:");
  return authed<{ importedCount: number; summary: HealthSyncSummary | null }>("/health-sync/import", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function disconnectHealthSync() {
  invalidateCached("health-sync:");
  return authed<{ disconnected: boolean }>("/health-sync/disconnect", {
    method: "POST"
  });
}

export type AscendMemoryItem = {
  id?: string;
  milestoneKey: string;
  type: string;
  title: string;
  subtitle: string;
  occurredAt: string;
  priority: number;
  reflection?: string | null;
  aiGenerated?: boolean;
  metadata?: Record<string, unknown>;
};

export type AscendMemoryResponse = {
  access: "none" | "free" | "premium" | "athlete";
  timeline: AscendMemoryItem[];
  stats: {
    aiReflectionsThisMonth: number;
    monthlyLimit: number;
    cacheHits: number;
  };
};

export function getAscendMemory() {
  return authedCached<AscendMemoryResponse>("memory:me", "/memory/me", 45_000);
}

export function updateCoachPresenceStyle(style: CoachPresenceSettings["style"]) {
  invalidateCached("coach:");
  return authed<{ settings: unknown }>("/coach-presence/settings", {
    method: "PATCH",
    body: JSON.stringify({ style })
  });
}

export function dismissCoachPresence(messageId: string) {
  invalidateCached("coach:");
  return authed<{ dismissed: boolean }>(`/coach-presence/${messageId}/dismiss`, {
    method: "POST"
  });
}

export function completeMission(missionId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("coach:");
  return authed<{
    mission: {
      id: string;
      title: string;
      status: "completed";
      due_date: string;
      completed_at?: string | null;
    };
  }>(`/missions/${missionId}/complete`, {
    method: "PATCH"
  });
}

export function saveBurnLog(input: {
  activityType: string;
  sports3D?: boolean;
  activityVolume?: ActivityVolume;
  durationMinutes?: number;
  caloriesBurned?: number;
  loggedAt?: string;
  scheduleId?: string;
}) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{
    training3DWorkoutId?: string;
    burnLog: {
      id: string;
      metadata: {
        activityType?: string;
        activityVolume?: ActivityVolume;
        durationMinutes?: number;
        caloriesBurned?: number;
      };
      created_at: string;
    };
    debrief: WorkoutDebriefView | null;
  }>("/burn-logs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function saveCompletedWorkout(input: {
  workoutCompletionKey: string;
  workoutTitle: string;
  workoutType: string;
  workoutDifficulty: "easy" | "moderate" | "challenging";
  durationMinutes: number;
  completedAt?: string;
  exercises: GeneratedWorkout["exercises"];
  healthProviderCaloriesBurned?: number | null;
  effortRating?: "too_easy" | "about_right" | "too_hard";
  completedExerciseIndexes?: number[];
  actualDurationMinutes?: number;
  observedExercises?: Array<{
    exerciseIndex: number;
    sets?: number;
    reps?: string;
    load?: number;
    loadUnit?: "kg" | "lb";
    durationMinutes?: number;
    durationSeconds?: number;
  }>;
}) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{
    burnLog: {
      id: string;
      metadata: {
        activityType?: string;
        durationMinutes?: number;
        caloriesBurned?: number;
        estimatedCaloriesBurned?: number;
        caloriesSource?: "estimated_met" | "health_provider_actual";
        workoutTitle?: string;
        workoutType?: string;
        workoutDifficulty?: "easy" | "moderate" | "challenging";
        workoutDifficultyLabel?: string;
        coachMessage?: string;
        momentumEarned?: number;
        source?: string;
      };
      created_at: string;
    };
    summary: {
      workoutTitle: string;
      durationMinutes: number;
      workoutType: string;
      difficulty: string;
      estimatedCaloriesBurned: number;
      caloriesLabel: string;
      coachMessage: string;
      momentumEarned: number;
      progression: WorkoutProgressionSnapshot | null;
      progressionV3: WorkoutProgressionIntelligenceV3 | null;
      training3DWorkoutId?: string;
    };
    debrief: WorkoutDebriefView | null;
  }>("/burn-logs/completed-workout", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function uploadFoodPhotoDataUrl(imageDataUrl: string) {
  return authed<{ key: string; storageConfigured?: boolean }>("/food-logs/photo-upload-data-url", {
    method: "POST",
    body: JSON.stringify({ imageDataUrl })
  });
}

export function uploadProgressPhotoDataUrl(imageDataUrl: string) {
  return authed<{ key: string; storageConfigured?: boolean }>("/progress-photos/upload-data-url", {
    method: "POST",
    body: JSON.stringify({ imageDataUrl })
  });
}

export function getProgressPhotos(options: HistoryPageOptions = {}) {
  const query = historyPageQuery(options);
  return authed<{
    progressPhotos: Array<{
      id: string;
      image_url?: string | null;
      image_s3_key?: string | null;
      photo_type: "front" | "side" | "back" | "other";
      logged_at: string;
    }>;
    nextOffset?: number | null;
  }>(`/progress-photos${query}`);
}

export async function getAllProgressPhotos() {
  return { progressPhotos: await collectAllHistory(async (offset) => {
    const page = await getProgressPhotos({ limit: 100, offset });
    return { items: page.progressPhotos, nextOffset: page.nextOffset };
  }) };
}

export function deleteProgressPhoto(photoId: string) {
  invalidateDashboardReadCaches();
  invalidateCached("memory:");
  invalidateCached("athlete:");
  return authed<{ deleted: true; photoId: string }>(`/progress-photos/${photoId}`, { method: "DELETE" });
}

export function getProgressPhotoImageBlob(photoId: string) {
  return authedBlob(`/progress-photos/${encodeURIComponent(photoId)}/image`);
}

export function saveProgressPhoto(input: { imageS3Key: string; photoType: "front" | "side" | "back" | "other"; loggedAt?: string }) {
  invalidateCached("memory:");
  invalidateCached("athlete:");
  return authed<{
    progressPhoto: {
      id: string;
      image_s3_key: string;
      photo_type: string;
      logged_at: string;
    };
  }>("/progress-photos", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export type FoodAiAllowance = {
  period: "week" | "day" | "unlimited";
  label: string;
  limit: number | null;
  used: number;
  remaining: number | null;
};

export type FoodAiPerformanceReport = {
  traceId: string;
  enabled: boolean;
  startedAt: string;
  totalMs: number;
  route?: string;
  stages: Array<{
    name: string;
    startOffsetMs: number;
    endOffsetMs: number;
    durationMs: number;
    metadata?: Record<string, unknown>;
  }>;
  geminiAttempts: Array<{
    attempt: number;
    model: string;
    responseMode: string;
    startOffsetMs: number;
    endOffsetMs: number;
    durationMs: number;
    success: boolean;
    failureReason?: string;
    status?: number;
    timeout?: boolean;
    parseSuccess?: boolean;
    parseFailureReason?: string;
  }>;
  summary: {
    slowestStage?: string;
    slowestStageMs?: number;
    modelUsed?: string;
    totalGeminiDurationMs: number;
    retryCount: number;
    totalAttempts: number;
    successfulAttempts: number;
    failedAttempts: number;
    httpStatuses: Array<number | undefined>;
    geminiFallbackOccurred: boolean;
    firstAttemptSucceeded: boolean;
    jsonParsingFailed: boolean;
    duplicateWorkObserved: string[];
    unnecessarySequentialWaiting: string[];
  };
};

export function getFoodAiAllowance() {
  return authed<{ allowance: FoodAiAllowance }>(`/food-logs/ai-allowance?timezoneOffsetMinutes=${new Date().getTimezoneOffset()}`);
}

export function lookupFoodBarcode(barcode: string, signal?: AbortSignal) {
  return authed<FoodBarcodeLookup>("/food-logs/barcode", {
    method: "POST",
    body: JSON.stringify({ barcode }),
    signal
  });
}

export function saveFoodBarcodeLabel(label: SavedFoodBarcodeLabel, signal?: AbortSignal) {
  return authed<{ label: SavedFoodBarcodeLabel }>("/food-logs/barcode/label", {
    method: "PUT",
    body: JSON.stringify(label),
    signal
  });
}

export function readFoodNutritionLabel(
  imageDataUrl: string,
  signal?: AbortSignal,
  options?: { findPanel?: boolean; cropped?: boolean }
) {
  return authed<{ reading: FoodNutritionLabelReading }>("/food-logs/barcode/label/read", {
    method: "POST",
    signal,
    body: JSON.stringify({ imageDataUrl, timezoneOffsetMinutes: new Date().getTimezoneOffset(), ...options })
  });
}

export function estimateFood(imageUrl: string) {
  return authed<{ estimate: FoodEstimate; allowance?: FoodAiAllowance; performance?: FoodAiPerformanceReport }>("/food-logs/estimate", {
    method: "POST",
    body: JSON.stringify({ imageUrl, timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export function estimateFoodFromDataUrl(imageDataUrl: string) {
  return withTimeout(75_000, (signal) =>
    authed<{ estimate: FoodEstimate; allowance?: FoodAiAllowance; performance?: FoodAiPerformanceReport }>("/food-logs/estimate-data-url", {
      method: "POST",
      body: JSON.stringify({ imageDataUrl, timezoneOffsetMinutes: new Date().getTimezoneOffset() }),
      signal
    })
  );
}

export function estimateFoodFromText(description: string) {
  return withTimeout(45_000, (signal) =>
    authed<{ estimate: FoodEstimate; allowance?: FoodAiAllowance }>("/food-logs/estimate-text", {
      method: "POST",
      body: JSON.stringify({ description, timezoneOffsetMinutes: new Date().getTimezoneOffset() }),
      signal
    })
  );
}

export function saveFoodLog(input: {
  imageS3Key?: string;
  mealType: string;
  description?: string;
  estimatedFoodName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  aiEstimateRaw?: FoodEstimate;
  portionAnalysis?: FoodEstimate;
  wasEditedByUser: boolean;
}) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  return authed<{
    foodLog: {
      id: string;
      image_s3_key?: string | null;
      meal_type: string;
      estimated_food_name: string;
      calories: number;
      protein_g: string | number;
      carbs_g: string | number;
      fat_g: string | number;
      logged_at: string;
    };
  }>("/food-logs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function createCheckout(plan: Exclude<SubscriptionPlan, "free">) {
  invalidateCached("subscription:");
  return authed<{ checkoutUrl: string; providerReference: string }>("/subscriptions/checkout", {
    method: "POST",
    body: JSON.stringify({ plan })
  });
}

export function analyzeWorkoutCapture(input: { text: string; sourceMode?: "text" | "dictation" }) {
  return authed<WorkoutCaptureAnalysisResponse>("/ai/workout-capture", {
    method: "POST",
    body: JSON.stringify({ text: input.text, sourceMode: input.sourceMode ?? "text" })
  });
}

export function saveCapturedWorkout(input: {
  workoutCompletionKey: string;
  userConfirmed: true;
  captureVersion: "workout_capture_v1";
  sourceMode: WorkoutCaptureSourceMode;
  captureConfidence: number;
  uncertaintyCount: number;
  workoutTitle: string;
  workoutType: string;
  workoutDifficulty: WorkoutCaptureDifficulty;
  durationMinutes: number;
  completedAt?: string;
  exercises: WorkoutCaptureExercise[];
  healthProviderCaloriesBurned?: number | null;
}) {
  invalidateDashboardReadCaches();
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{
    enabled: boolean;
    allowance: WorkoutCaptureAllowance | null;
    burnLog: { id: string; metadata: Record<string, unknown>; created_at: string } | null;
    summary: {
      workoutTitle: string;
      durationMinutes: number;
      workoutType: string;
      difficulty: string;
      estimatedCaloriesBurned: number;
      caloriesLabel: string;
      coachMessage: string;
      momentumEarned: number;
      progression: WorkoutProgressionSnapshot | null;
      progressionV3: WorkoutProgressionIntelligenceV3 | null;
      training3DWorkoutId?: string;
    } | null;
    debrief: WorkoutDebriefView | null;
  }>("/burn-logs/captured-workout", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function generateWorkoutDebrief(workoutEventId: string) {
  return authed<{ debrief: WorkoutDebriefView }>(`/burn-logs/${encodeURIComponent(workoutEventId)}/debrief`, {
    method: "POST"
  });
}

export function getWorkoutDebrief(workoutEventId: string) {
  return authed<{ debrief: WorkoutDebriefView }>(`/burn-logs/${encodeURIComponent(workoutEventId)}/debrief`);
}

export async function waitForWorkoutDebrief(workoutEventId: string) {
  let latest = await getWorkoutDebrief(workoutEventId);
  for (let attempt = 0; attempt < 16 && (latest.debrief.status === "pending" || latest.debrief.status === "generating"); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 750));
    latest = await getWorkoutDebrief(workoutEventId);
  }
  return latest;
}

export function getRecentDetailedWorkouts(limit = 5) {
  return authed<{
    enabled: boolean;
    allowance: WorkoutCaptureAllowance | null;
    debriefAccess: WorkoutDebriefView["access"] | null;
    workouts: Array<{
      id: string;
      metadata: Record<string, unknown>;
      created_at: string;
      debrief_status?: WorkoutDebriefView["status"] | null;
    }>;
  }>(`/burn-logs/detailed/recent?limit=${Math.min(10, Math.max(1, Math.round(limit)))}`);
}

export function getTodayRecoveryCheckin() {
  return authedCached<{
    checkin: { id: string; checkin_date: string; sleep_quality: "poor" | "okay" | "good" } | null;
  }>("dashboard:recovery-checkin", "/recovery-checkins/today", 15_000);
}

export function saveRecoveryCheckin(sleepQuality: "poor" | "okay" | "good") {
  invalidateDashboardReadCaches();
  return authed<{
    checkin: { id: string; checkin_date: string; sleep_quality: "poor" | "okay" | "good" };
  }>("/recovery-checkins", { method: "POST", body: JSON.stringify({ sleepQuality }) });
}

export function getWorkoutProgressionHistory(limit = 10) {
  return authed<{ enabled: boolean; history: WorkoutProgressionHistoryItem[] }>(
    `/burn-logs/progression?limit=${Math.min(25, Math.max(1, Math.round(limit)))}`
  );
}

export function backfillWorkoutProgression() {
  return authed<{ enabled: boolean; workoutsScanned: number; observationsProjected: number }>("/burn-logs/progression/backfill", { method: "POST" });
}

export function confirmWorkoutExerciseAlias(input: { aliasName: string; canonicalName: string; relationship: "same" | "different" }) {
  return authed<{ enabled: boolean; alias: { aliasKey: string; canonicalKey: string; relationship: "same" | "different" } | null }>(
    "/burn-logs/progression/aliases",
    { method: "PUT", body: JSON.stringify(input) }
  );
}

export function verifyGooglePlaySubscription(input: {
  purchaseToken: string;
  productId?: string;
  packageName?: string;
}) {
  invalidateCached("subscription:");
  return authed<{
    subscription: {
      id?: string;
      plan: SubscriptionPlan;
      provider?: string;
      status: string;
      amount_cents?: number;
      currency?: string;
      current_period_end?: string | null;
    };
    purchase: {
      plan: Exclude<SubscriptionPlan, "free">;
      productId: string;
      purchaseToken: string;
      status: string;
      currentPeriodEnd?: string | null;
      acknowledgementState: "pending" | "acknowledged";
      autoRenewEnabled: boolean;
      latestOrderId?: string | null;
    };
  }>("/subscriptions/google-play/verify", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getMySubscription() {
  return authedCached<{
    subscription: {
      id?: string;
      plan: SubscriptionPlan;
      provider?: string;
      status: string;
      amount_cents?: number;
      currency?: string;
      current_period_end?: string | null;
    };
  }>("subscription:me", "/subscriptions/me", 20_000);
}

export type CoachNutritionPlan = {
  id: string;
  user_id: string;
  status: "active" | "archived" | string;
  plan_label?: string | null;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  coach_note?: string | null;
  phase_type?: string | null;
  schedule_type?: string | null;
  metadata?: Record<string, unknown> | null;
  updated_at: string;
  created_at: string;
  updated_by_name?: string | null;
};

export type ResolvedNutritionTargets = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  source: "coach_plan" | "member_custom" | "body_scan" | "ascend_recommendation";
  sourceLabel: string;
  explanation: string;
  updatedAt: string | null;
  editableByMember: boolean;
  memberPreferenceMode: "ascend" | "custom";
  savedMemberTargets: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  } | null;
};

export function getMyNutritionTargets() {
  return authedCached<{ targets: ResolvedNutritionTargets }>("nutrition:targets", "/me/nutrition-targets", 15_000);
}

export function saveMyNutritionTargets(input: {
  mode: "ascend" | "custom";
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
}) {
  invalidateDashboardReadCaches();
  invalidateCached("nutrition:");
  return authed<{ targets: ResolvedNutritionTargets }>("/me/nutrition-targets", {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export function getMyNutritionPlan() {
  return authed<{ coachPlan: CoachNutritionPlan | null }>("/me/nutrition-plan");
}

export function getTrainerClientNutritionPlan(clientId: string) {
  return authed<{ coachPlan: CoachNutritionPlan | null }>(`/trainer/clients/${clientId}/nutrition-plan`);
}

export function saveTrainerClientNutritionPlan(clientId: string, input: {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  coachNote?: string | null;
  planLabel?: string | null;
}) {
  return authed<{ coachPlan: CoachNutritionPlan }>(`/trainer/clients/${clientId}/nutrition-plan`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export function getBillingPortal() {
  return authed<{ url: string }>("/subscriptions/billing-portal");
}

export function cancelSubscription() {
  invalidateCached("subscription:");
  return authed<{
    subscription: {
      id: string;
      plan: SubscriptionPlan;
      provider: string;
      status: string;
      current_period_end?: string | null;
    } | null;
  }>("/subscriptions/cancel", {
    method: "POST"
  });
}

export function activatePilotSubscription(plan: Exclude<SubscriptionPlan, "free">) {
  invalidateCached("subscription:");
  return authed<{
    subscription: {
      id: string;
      plan: SubscriptionPlan;
      provider: string;
      status: string;
      amount_cents: number;
      currency: string;
      current_period_end: string;
    };
  }>("/subscriptions/demo-activate", {
    method: "POST",
    body: JSON.stringify({ plan })
  });
}

export type CoachChatMode = "general" | "progress" | "consistency" | "meal_advice" | "workout";

export function sendCoachMessage(message: string, mode: CoachChatMode = "general") {
  return authed<{ reply: string }>("/ai/chat", {
    method: "POST",
    body: JSON.stringify({ message, mode, timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export type TodayPriorityRecommendation = {
  key: "Meal" | "Water" | "Movement" | null;
  title: string;
  reason: string;
  href: string;
  cta: string;
};

export type DailyCoachingDecisionInsight = {
  title: "Today's Insight";
  body: string;
  href: string;
};

export type TodayPriorityResponse = {
  priority: TodayPriorityRecommendation;
  source: "rules" | "cache" | "ai";
  decision?: {
    id: string | null;
    insight: DailyCoachingDecisionInsight;
    engineVersion: string;
    cacheHit: boolean;
    active: true;
  };
};

export function getTodayPriorityRecommendation() {
  return authed<TodayPriorityResponse>("/ai/today-priority", {
    method: "POST",
    body: JSON.stringify({ timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export type WorkoutPlannerLocation = "gym" | "home" | "hotel" | "outdoors";
export type WorkoutPlannerGoal = "fat_loss" | "muscle_gain" | "strength" | "general_fitness" | "recovery" | "mobility";
export type BeginnerProgrammeWorkout = BeginnerProgrammePrescription;
export type GeneratedWorkout = {
  planCompletionKey?: string;
  beginnerProgramme?: BeginnerProgrammeWorkout;
  title: string;
  intro: string;
  estimatedDurationMinutes: number;
  focus: string;
  intensity: "easy" | "moderate" | "challenging";
  warmup: string[];
  exercises: Array<{
    name: string;
    sets?: number | null;
    reps?: string | null;
    duration?: string | null;
    rest?: string | null;
    note?: string | null;
    alternatives?: Array<{ name: string; sets?: number | null; reps?: string | null; duration?: string | null; rest?: string | null; note?: string | null }>;
  }>;
  cooldown: string[];
  coachTip: string;
  disclaimer: string;
  whyToday?: string;
  nextSessionPreview?: string;
  sessionRoadmap?: Array<{ step: "Today" | "Next" | "Then"; focus: string }>;
  experienceVersion?: 2;
};

export type CoachHomeworkWorkout = GeneratedWorkout & {
  whyItFits: string;
};

export type TrainerHomeworkStatus = "assigned" | "completed" | "missed";

export type TrainerHomeworkAssignment = {
  id: string;
  client_id: string;
  assigned_by_user_id: string;
  trainer_name: string | null;
  title: string;
  goal: string;
  location: string;
  equipment: string[];
  duration_minutes: number;
  intensity: "easy" | "moderate" | "challenging" | string;
  coach_note: string | null;
  assignment_date: string;
  due_date: string;
  status: TrainerHomeworkStatus;
  assigned_at: string;
  completed_at: string | null;
  completion_percent: number;
  workout: CoachHomeworkWorkout | null;
};

export type DailyWorkout = {
  workout: GeneratedWorkout;
  workoutCompletionKey: string;
  resetsAt: string;
  completed: boolean;
  dismissed?: boolean;
  completedExerciseIndexes?: number[] | null;
  request: {
    location: WorkoutPlannerLocation;
    timeAvailable: "20" | "30" | "45" | "60";
    goal: WorkoutPlannerGoal;
    equipment: string;
  };
};

export function getTodayWorkout(input?: { timezoneOffsetMinutes?: number }) {
  const query = input?.timezoneOffsetMinutes !== undefined ? `?timezoneOffsetMinutes=${encodeURIComponent(input.timezoneOffsetMinutes)}` : "";
  return authed<{ dailyWorkout: DailyWorkout | null; adaptiveProgramme?: AdaptiveProgrammeProgress | null }>(`/ai/workout/today${query}`);
}

export function dismissTodayWorkout(workoutCompletionKey: string) {
  return authed<{ dismissed: boolean }>("/ai/workout/dismiss", {
    method: "POST",
    body: JSON.stringify({ workoutCompletionKey })
  });
}

export function swapTodayWorkoutExercise(workoutCompletionKey: string, exerciseIndex: number) {
  return authed<{ dailyWorkout: DailyWorkout }>("/ai/workout/today/swap", {
    method: "POST",
    body: JSON.stringify({ workoutCompletionKey, exerciseIndex })
  });
}

export function getWorkoutVisualAccess() {
  return authed<{ enabled: boolean; workoutEngineV2Enabled: boolean; planLoggingPilotEnabled: boolean; exerciseLibraryEnabled?: boolean; beginnerProgrammePilotEnabled?: boolean; canReadAdaptiveProgramme?: boolean }>("/ai/workout/visual-access");
}

export function getBeginnerProgramme() {
  return authed<{ available: boolean; programme: BeginnerProgrammeSummary | null; adaptiveAvailable?: boolean }>("/ai/workout/programme");
}

export function updateBeginnerProgramme(action: "start" | "pause" | "resume" | "leave", setup?: AdaptiveProgrammeSetup) {
  return authed<{ available: boolean; programme: BeginnerProgrammeSummary | null; adaptiveAvailable?: boolean }>("/ai/workout/programme", {
    method: "POST",
    body: JSON.stringify({ action, ...(setup ? { setup } : {}) })
  });
}

export function generateTodayWorkout(input: {
  location: WorkoutPlannerLocation;
  timeAvailable: "20" | "30" | "45" | "60";
  goal: WorkoutPlannerGoal;
  equipment: string;
  ownerExercisePilot?: OwnerExercisePilotSetup;
  programmeMode?: "routine" | "one_off";
}) {
  return authed<{ workout: GeneratedWorkout; dailyWorkout?: DailyWorkout }>("/ai/workout", {
    method: "POST",
    body: JSON.stringify({ ...input, timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export function recordWorkoutVisualEvent(eventType: "detail_opened" | "image_load_failure" | "incorrect_mapping_report", registryId: string) {
  return authed<{ recorded: boolean }>("/ai/workout/visual-event", {
    method: "POST",
    body: JSON.stringify({ eventType, registryId })
  });
}

export function generateTrainerHomeworkPreview(clientId: string, input: {
  location: "home" | "commercial_gym" | "hotel_gym" | "outdoor" | "minimal_equipment";
  timeAvailable: "20" | "30" | "45" | "60";
  goal: "fat_loss" | "strength" | "hypertrophy" | "mobility" | "recovery" | "conditioning" | "technique" | "cardio" | "full_body";
  equipment: string[];
  assignmentDate: string;
  dueDate: string;
  coachNote?: string | null;
}) {
  return authed<{ workout: CoachHomeworkWorkout }>(`/trainer/clients/${clientId}/homework/generate`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getTrainerHomeworkAssignments(clientId: string) {
  return authed<{
    assignments: TrainerHomeworkAssignment[];
    summary: { assigned: number; completed: number; missed: number };
  }>(`/trainer/clients/${clientId}/homework`);
}

export function assignTrainerHomework(clientId: string, input: {
  location: "home" | "commercial_gym" | "hotel_gym" | "outdoor" | "minimal_equipment";
  timeAvailable: "20" | "30" | "45" | "60";
  goal: "fat_loss" | "strength" | "hypertrophy" | "mobility" | "recovery" | "conditioning" | "technique" | "cardio" | "full_body";
  equipment: string[];
  assignmentDate: string;
  dueDate: string;
  coachNote?: string | null;
  workout: CoachHomeworkWorkout;
}) {
  invalidateCached("trainer:");
  return authed<{ assignment: TrainerHomeworkAssignment }>(`/trainer/clients/${clientId}/homework`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getCurrentCoachHomework() {
  return authed<{ assignment: TrainerHomeworkAssignment | null }>("/me/coach-homework/current");
}

export function getCoachHomework(assignmentId: string) {
  return authed<{ assignment: TrainerHomeworkAssignment }>(`/me/coach-homework/${assignmentId}`);
}

export function completeCoachHomework(assignmentId: string, input: { completedAt?: string } = {}) {
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{
    burnLog: {
      id: string;
      metadata: {
        activityType?: string;
        durationMinutes?: number;
        caloriesBurned?: number;
        estimatedCaloriesBurned?: number;
        caloriesSource?: "estimated_met" | "health_provider_actual";
        workoutTitle?: string;
        workoutType?: string;
        workoutDifficulty?: "easy" | "moderate" | "challenging";
        workoutDifficultyLabel?: string;
        coachMessage?: string;
        momentumEarned?: number;
        source?: string;
        workoutCompletionKey?: string;
        trainerHomeworkAssignmentId?: string;
        trainerHomeworkAssignedDate?: string;
        trainerHomeworkDueDate?: string;
        trainerHomeworkCoachNote?: string | null;
        trainerHomeworkTrainerName?: string | null;
      };
      created_at: string;
    };
    summary: {
      workoutTitle: string;
      durationMinutes: number;
      workoutType: string;
      difficulty: string;
      estimatedCaloriesBurned: number;
      caloriesLabel: string;
      coachMessage: string;
      momentumEarned: number;
    };
  }>(`/me/coach-homework/${assignmentId}/complete`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export type TrainerSessionOverview = {
  enabled: boolean;
  activeSession: TrainerCoachingSession | null;
  recentSessions: TrainerCoachingSession[];
  previousWorkout: WorkoutCaptureDraft | null;
  activitySummary?: TrainerSessionActivitySummary;
};

export function getTrainerSessionOverview(clientId: string, includeWorksheet = false) {
  return authed<TrainerSessionOverview>(`/trainer/clients/${clientId}/coaching-sessions${includeWorksheet ? "?worksheet=1" : ""}`);
}

export function getWorksheetSessionCheckIn(clientId: string, bookingId: string, signal: AbortSignal) {
  return authed<{ checkIn: (PtSessionWellbeing & { expiresAt: string }) | null }>(
    `/trainer/clients/${clientId}/coaching-sessions/session-check-in?bookingId=${encodeURIComponent(bookingId)}`, { signal }
  );
}

export function getWorksheetBodyScanSummaries(clientId: string, signal: AbortSignal) {
  return authed<{ scans: TrainerBodyScanSummary[] }>(`/trainer/clients/${clientId}/coaching-sessions/shared-body-scan`, { signal });
}

export function startTrainerCoachingSession(clientId: string, mode: TrainerSessionStartMode) {
  return authed<{ session: TrainerCoachingSession }>(`/trainer/clients/${clientId}/coaching-sessions`, {
    method: "POST",
    body: JSON.stringify({ mode })
  });
}

export function updateTrainerCoachingSession(clientId: string, sessionId: string, input: {
  version: number;
  rawInput: string;
  durationMinutes?: number | null;
  workoutDraft?: WorkoutCaptureDraft | null;
  worksheet?: TrainerSessionWorksheet;
  narratives?: TrainerSessionNarratives;
  shareClientRecap?: boolean;
}) {
  return authed<{ session: TrainerCoachingSession }>(`/trainer/clients/${clientId}/coaching-sessions/${sessionId}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  });
}

export function interpretTrainerCoachingSession(clientId: string, sessionId: string, input: {
  version?: number;
  rawInput: string;
  durationMinutes: number;
  sourceMode: "text" | "dictation";
}) {
  return authed<{ draft: WorkoutCaptureDraft; narratives: TrainerSessionNarratives; version: number; intelligence: TrainerSessionIntelligence; estimatedCaloriesBurned: number; caloriesLabel: string }>(`/trainer/clients/${clientId}/coaching-sessions/${sessionId}/interpret`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function completeTrainerCoachingSession(clientId: string, sessionId: string, input: {
  userConfirmed: true;
  version?: number;
  draft: WorkoutCaptureDraft;
  narratives: TrainerSessionNarratives;
  worksheet: TrainerSessionWorksheet;
  shareClientRecap: boolean;
  completedAt?: string | null;
}) {
  invalidateCached("trainer:");
  invalidateCached("reports:weekly");
  invalidateCached("memory:");
  invalidateCached("coach:");
  invalidateCached("athlete:");
  return authed<{ session: TrainerCoachingSession; completion: { summary: { estimatedCaloriesBurned: number; momentumEarned: number; coachMessage: string } } }>(`/trainer/clients/${clientId}/coaching-sessions/${sessionId}/complete`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function cancelTrainerCoachingSession(clientId: string, sessionId: string, version?: number) {
  const query = version === undefined ? "" : `?version=${version}`;
  return authed<{ cancelled: boolean }>(`/trainer/clients/${clientId}/coaching-sessions/${sessionId}${query}`, { method: "DELETE" });
}

export function getMyCoachedSessions(limit = 10) {
  return authed<{ enabled: boolean; sessions: ClientCoachedSession[] }>(`/me/coaching-sessions?limit=${Math.min(25, Math.max(1, limit))}`);
}

export function getGymClientCoachingSessions(clientId: string) {
  return authed<{ enabled: boolean; sessions: Array<{
    id: string;
    trainerName: string;
    completedAt: string;
    title?: string;
    worksheet?: TrainerSessionWorksheet;
    narratives: TrainerSessionNarratives | null;
    shareClientRecap?: boolean;
    exercises: (ClientCoachedSession["exercises"][number] & { note: string | null })[];
  }> }>(`/admin/users/${encodeURIComponent(clientId)}/coaching-sessions`);
}

export function getCurrentWeeklyReport() {
  return authedCached<{
    report: {
      id: string;
      week_start: string;
      week_end: string;
      summary: string;
      ai_generated_checkin?: string | null;
      compliance_score?: number | null;
      fuel_score?: number | null;
      move_score?: number | null;
      recover_score?: number | null;
      focus_score?: number | null;
      focus_active?: boolean;
      created_at: string;
    } | null;
  }>("reports:weekly:current", "/reports/weekly/current", 30_000);
}

export function generateWeeklyReport() {
  invalidateCached("reports:weekly");
  return authed<{
    report: {
      id: string;
      week_start: string;
      week_end: string;
      summary: string;
      ai_generated_checkin?: string | null;
      compliance_score?: number | null;
      fuel_score?: number | null;
      move_score?: number | null;
      recover_score?: number | null;
      focus_score?: number | null;
      focus_active?: boolean;
      created_at: string;
    };
  }>("/reports/weekly/generate", {
    method: "POST"
  });
}

export function estimateBurnFromText(text: string) {
  return authed<{
    estimate: {
      activityType: string;
      durationMinutes: number;
      caloriesBurned: number;
      notes?: string;
    };
  }>("/ai/burn-estimate", {
    method: "POST",
    body: JSON.stringify({ text })
  });
}

export function getMessageContacts() {
  return authed<{
    contacts: Array<{
      id: string;
      full_name: string;
      email: string;
      primary_role: string;
      profile_photo_url?: string | null;
      unread_count?: string | number | null;
      last_message_at?: string | null;
    }>;
  }>("/messages/contacts");
}

export function getAppleBillingConfig() {
  return authed<{
    enabled: boolean;
    purchaseBlocked: boolean;
    canStartTrainerOnboarding: boolean;
    canPurchaseTrainerPro: boolean;
    trainerOnboarding: TrainerOnboardingStatus | null;
    appAccountToken: string;
    productIds: string[];
  }>("/subscriptions/apple/config");
}

export type TrainerOnboardingStatus = {
  mode?: "independent" | "gym" | null;
  workspace_name?: string | null;
  country?: string | null;
  timezone?: string | null;
  gym_name?: string | null;
  status?: "pending" | "activated" | "expired" | "failed" | null;
  activated_at?: string | null;
  trainer_id?: string | null;
  trainer_status?: string | null;
  referral_code?: string | null;
};

export function saveTrainerOnboardingIntent(input: {
  mode: "independent" | "gym";
  workspaceName?: string;
  country?: string;
  timezone?: string;
  invitationCode?: string;
}) {
  return authed<{ onboarding: TrainerOnboardingStatus }>("/trainer-onboarding/intent", {
    method: "POST", body: JSON.stringify(input)
  });
}

export function validateTrainerGymInvitation(code: string) {
  return authed<{ invitation: { gymName: string; expiresAt: string } }>("/trainer-onboarding/gym-invitation/validate", {
    method: "POST", body: JSON.stringify({ code })
  });
}

export function getTrainerOnboardingStatus() {
  return authed<{ onboarding: TrainerOnboardingStatus | null }>("/trainer-onboarding/status");
}

export function createTrainerReferralCode() {
  return authed<{ referral: { code: string } }>("/trainer/referral-code", { method: "POST" });
}

export type TrainerConnectionPreview = {
  code: string;
  trainerId: string;
  trainerName: string;
  workspaceName: string;
  workspaceType: "gym" | "independent";
  consentVersion: string;
  sharedCategories: string[];
};

export function previewTrainerConnection(code: string) {
  return authed<{ connection: TrainerConnectionPreview }>("/me/trainer-connection/preview", {
    method: "POST", body: JSON.stringify({ code })
  });
}

export async function confirmTrainerConnection(code: string, consentVersion: string) {
  const result = await authed<{ connection: { trainerId: string; trainerName: string; workspaceName: string } }>("/me/trainer-connection/confirm", {
    method: "POST", body: JSON.stringify({ code, consentVersion })
  });
  invalidateCached("me:");
  invalidateDashboardReadCaches();
  return result;
}

export async function disconnectTrainerConnection() {
  const result = await authed<{ disconnected: boolean }>("/me/trainer-connection", { method: "DELETE" });
  invalidateCached("me:");
  invalidateDashboardReadCaches();
  return result;
}

export async function verifyAppleSubscription(input: { signedTransaction: string; environment?: "Production" | "Sandbox" }) {
  const result = await authed<Awaited<ReturnType<typeof getMySubscription>>>("/subscriptions/apple/verify", {
    method: "POST", body: JSON.stringify(input)
  });
  invalidateCached("subscription:");
  invalidateDashboardReadCaches();
  return result;
}

export type ConversationSafety = { blockedByMe: boolean; canSend: boolean };
export function getConversationSafety(userId: string) {
  return authed<ConversationSafety>(`/messages/contacts/${userId}/safety`);
}
export function setConversationBlocked(userId: string, blocked: boolean) {
  return authed<ConversationSafety>(`/messages/contacts/${userId}/block`, { method: "PUT", body: JSON.stringify({ blocked }) });
}
export function reportMessage(messageId: string, reason: string, details: string) {
  return authed<{ report: { id: string } }>(`/messages/${messageId}/report`, { method: "POST", body: JSON.stringify({ reason, details }) });
}
export type MessageReport = {
  id: string; message_body: string; reason: string; details: string; status: string;
  sender_name: string; reporter_name: string; created_at: string;
};
export function getMessageReports() {
  return authed<{ reports: MessageReport[] }>("/moderation/messages");
}
export function resolveMessageReport(reportId: string, action: "remove" | "restrict" | "dismiss") {
  return authed<{ resolved: boolean }>(`/moderation/messages/${reportId}/resolve`, { method: "POST", body: JSON.stringify({ action }) });
}

export function getMessages(userId: string) {
  return authed<{
    messages: Array<{
      id: string;
      sender_user_id: string;
      receiver_user_id: string;
      body: string;
      created_at: string;
      read_at?: string | null;
    }>;
  }>(`/messages/${userId}`);
}

export function sendMessage(input: { receiverUserId: string; body: string }) {
  return authed<{
    message: {
      id: string;
      sender_user_id: string;
      receiver_user_id: string;
      body: string;
      created_at: string;
    };
  }>("/messages", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export async function getTrainerClientMessages(clientId: string, options: { markRead?: boolean } = {}) {
  const markRead = options.markRead ?? true;
  const response = await authed<{
    messages: Array<{
      id: string;
      sender_user_id: string;
      receiver_user_id: string;
      body: string;
      created_at: string;
      read_at?: string | null;
    }>;
  }>(`/trainer/clients/${clientId}/messages?markRead=${markRead}`);
  if (markRead) invalidateCached("trainer:");
  return response;
}

export function getTrainerClientCoachPresence(clientId: string) {
  return authed<{
    latest: CoachPresenceMessage | null;
    history: CoachPresenceMessage[];
    settings: CoachPresenceSettings;
  }>(`/trainer/clients/${clientId}/coach-presence`);
}

export function getTrainerClientMemory(clientId: string) {
  return authed<AscendMemoryResponse>(`/trainer/clients/${clientId}/memory`);
}

export function pauseTrainerClientCoachPresence(clientId: string, pauseHours: number | null) {
  return authed<{ settings: unknown }>(`/trainer/clients/${clientId}/coach-presence`, {
    method: "PATCH",
    body: JSON.stringify({ pauseHours })
  });
}

export function sendTrainerClientMessage(clientId: string, body: string) {
  invalidateCached("trainer:");
  return authed<{
    message: {
      id: string;
      sender_user_id: string;
      receiver_user_id: string;
      body: string;
      created_at: string;
    };
  }>(`/trainer/clients/${clientId}/messages`, {
    method: "POST",
    body: JSON.stringify({ body })
  });
}

export function getTrainerClients() {
  return authedCached<{
    clients: Array<{
      id: string;
      full_name: string;
      email: string;
      goal_type?: GoalType | null;
      goal_updated_at?: string | null;
      goal_achieved_at?: string | null;
      gender?: "female" | "male" | "prefer_not_to_say" | string | null;
      age_years?: string | number | null;
      activity_level?: "low" | "moderate" | "high" | string | null;
      height_cm?: string | number | null;
      starting_weight_kg?: string | number | null;
      target_weight_kg?: string | number | null;
      compliance_score?: number | null;
      fuel_score?: number | null;
      move_score?: number | null;
      recover_score?: number | null;
      focus_score?: number | null;
      focus_active?: boolean;
      risk_severity?: string | null;
      last_food_logged_at?: string | null;
      food_logged_days_7d?: string | number | null;
      recorded_workouts_7d?: string | number | null;
      recovery_checkin_days_7d?: string | number | null;
      calories_today?: string | number | null;
      protein_g_today?: string | number | null;
      carbs_g_today?: string | number | null;
      fat_g_today?: string | number | null;
      latest_weight_kg?: string | number | null;
      last_weight_logged_at?: string | null;
      last_water_logged_at?: string | null;
      last_client_message_at?: string | null;
      last_activity_at?: string | null;
      active_today?: boolean;
      unread_messages?: string | number | null;
      open_alerts?: string | number | null;
      consistency_streak?: string | number | null;
      profile_photo_url?: string | null;
      athlete_mode_enabled?: boolean;
      current_plan?: SubscriptionPlan;
      body_composition_nutrition?: BodyCompositionNutrition | null;
      body_composition_summary?: BodyCompositionSummary | null;
    }>;
  }>("trainer:clients", "/trainer/clients", 20_000);
}

export function getTrainerAttention() {
  return authed<{
    attention: Array<{
      id: string;
      full_name: string;
      email: string;
      goal_type?: GoalType | null;
      current_score?: string | number | null;
      reason: string;
      detail: string;
      priority: number;
      profile_photo_url?: string | null;
    }>;
    summary: {
      totalClients: number;
      needsAttention: number;
      allClear: boolean;
    };
  }>("/trainer/attention");
}

export function sendTrainerClientPraise(clientId: string) {
  invalidateCached("trainer:");
  return authed<{
    recognition: {
      id: string;
      message: string;
      signal: string;
      created_at: string;
    };
    reused: boolean;
  }>(`/trainer/clients/${clientId}/praise`, {
    method: "POST"
  });
}

export function getTrainerClient(clientId: string) {
  return authed<{
    weeklyClientTraining3D?: boolean;
    weeklyClientTrainingSummary?: { weekStart: string; workouts: number; activities: number };
    client: {
      id: string;
      full_name: string;
      email: string;
      goal_type?: GoalType | null;
      goal_updated_at?: string | null;
      goal_achieved_at?: string | null;
      gender?: "female" | "male" | "prefer_not_to_say" | string | null;
      age_years?: string | number | null;
      activity_level?: "low" | "moderate" | "high" | string | null;
      height_cm?: string | number | null;
      starting_weight_kg?: string | number | null;
      target_weight_kg?: string | number | null;
      gym_name?: string | null;
      compliance_score?: number | null;
      fuel_score?: number | null;
      move_score?: number | null;
      recover_score?: number | null;
      focus_score?: number | null;
      focus_active?: boolean;
      last_trainer_message_at?: string | null;
      profile_photo_url?: string | null;
      athlete_mode_enabled?: boolean;
      body_composition_nutrition?: BodyCompositionNutrition | null;
      nutrition_targets?: ResolvedNutritionTargets;
    };
  }>(`/trainer/clients/${clientId}`);
}

export type TrainerClientInsights = {
  windowDays: 7 | 30;
  timeZone: string;
  days: Array<{
    date: string;
    foodEntries: number;
    loggedCalories: number | null;
    loggedProteinG: number | null;
    recordedWorkouts: number;
    sleepQuality: "poor" | "okay" | "good" | null;
    sleepHours: number | null;
  }>;
  summary: {
    foodLoggedDays: number;
    foodEntries: number;
    recordedWorkouts: number;
    recoveryCheckinDays: number;
    sleepHoursDays: number;
  };
};

export function getTrainerClientInsights(clientId: string, days: 7 | 30) {
  return authed<{ insights: TrainerClientInsights }>(`/trainer/clients/${clientId}/insights?days=${days}`);
}

export function getTrainerClientProgressComparison(clientId: string) {
  return authed<{ comparison: ProgressComparison }>(`/trainer/clients/${clientId}/progress-comparison`);
}

export function getTrainerClientFoodLogs(
  clientId: string,
  filters: { range?: "today" | "7d" | "30d" | "all"; order?: "newest" | "oldest"; limit?: number; offset?: number } = {}
) {
  const params = new URLSearchParams();
  if (filters.range) params.set("range", filters.range);
  if (filters.order) params.set("order", filters.order);
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.offset) params.set("offset", String(filters.offset));
  const query = params.toString();

  return authed<{
    foodLogs: Array<{
      id: string;
      image_url?: string | null;
      image_s3_key?: string | null;
      estimated_food_name: string;
      description?: string | null;
      calories: number;
      protein_g: string | number;
      carbs_g: string | number;
      fat_g: string | number;
      ai_estimate_raw?: unknown;
      was_edited_by_user?: boolean;
      logged_at: string;
    }>;
    nextOffset?: number | null;
  }>(`/trainer/clients/${clientId}/food-logs${query ? `?${query}` : ""}`);
}

export function getTrainerClientWeightLogs(clientId: string) {
  return authed<{
    weightLogs: Array<{
      id: string;
      weight_kg: string | number;
      logged_at: string;
    }>;
  }>(`/trainer/clients/${clientId}/weight-logs`);
}

export function getTrainerClientWaterLogs(clientId: string) {
  return authed<{
    waterLogs: Array<{
      id: string;
      amount_ml: number;
      logged_at: string;
    }>;
  }>(`/trainer/clients/${clientId}/water-logs`);
}

export function getTrainerClientBurnLogs(clientId: string) {
  return authed<{
    burnLogs: Array<{
      id: string;
      metadata: {
        activityType?: string;
        durationMinutes?: number;
        caloriesBurned?: number;
        estimatedCaloriesBurned?: number;
        caloriesSource?: "estimated_met" | "health_provider_actual";
        workoutTitle?: string;
        workoutType?: string;
        workoutDifficulty?: "easy" | "moderate" | "challenging";
        workoutDifficultyLabel?: string;
        coachMessage?: string;
        momentumEarned?: number;
        source?: string;
        trainerName?: string;
        trainerUserId?: string;
        coachingSessionId?: string;
        sessionIntelligence?: TrainerSessionIntelligence;
        exercises?: Array<{
          name?: string;
          sets?: string | number | null;
          reps?: string | number | null;
          load?: number | null;
          loadUnit?: "kg" | "lb" | null;
          duration?: string | null;
          rest?: string | null;
          note?: string | null;
          completed?: boolean;
        }>;
      };
      created_at: string;
    }>;
  }>(`/trainer/clients/${clientId}/burn-logs`);
}

export function getTrainerClientWeeklyReport(clientId: string) {
  return authed<{
    report: {
      id: string;
      week_start: string;
      week_end: string;
      summary: string;
      ai_generated_checkin?: string | null;
      compliance_score?: string | number | null;
      created_at: string;
    } | null;
  }>(`/trainer/clients/${clientId}/weekly-report`);
}

export function getTrainerClientProgressPhotos(clientId: string) {
  return authed<{
    progressPhotos: Array<{
      id: string;
      image_url?: string | null;
      image_s3_key?: string | null;
      photo_type: "front" | "side" | "back" | "other";
      logged_at: string;
    }>;
  }>(`/trainer/clients/${clientId}/progress-photos`);
}

export function getTrainerClientMissions(clientId: string) {
  return authed<{
    missions: Array<{
      id: string;
      title: string;
      status: "open" | "completed";
      due_date: string;
      completed_at?: string | null;
      created_by_name?: string | null;
      created_at: string;
    }>;
  }>(`/trainer/clients/${clientId}/missions`);
}

export function createTrainerClientMission(input: { clientId: string; title: string; dueDate?: string }) {
  invalidateCached("trainer:");
  return authed<{
    mission: {
      id: string;
      title: string;
      status: "open" | "completed";
      due_date: string;
      created_at: string;
    };
  }>(`/trainer/clients/${input.clientId}/missions`, {
    method: "POST",
    body: JSON.stringify({ title: input.title, dueDate: input.dueDate })
  });
}

export function getTrainerRiskAlerts() {
  return authedCached<{
    alerts: Array<{
      id: string;
      user_id: string;
      type: string;
      severity: string;
      message: string;
      status: string;
      created_at: string;
      full_name?: string | null;
      profile_photo_url?: string | null;
    }>;
  }>("trainer:risk-alerts", "/trainer/risk-alerts", 20_000);
}

export type TrainerWorkQueueDisposition = {
  client_user_id: string;
  kind: "followup" | "win";
  signal_key: string;
  disposition: "handled" | "snoozed";
  suppress_until: string;
};

export function getTrainerWorkQueueDispositions() {
  return authed<{ dispositions: TrainerWorkQueueDisposition[] }>("/trainer/work-queue-dispositions");
}

export function putTrainerWorkQueueDisposition(clientId: string, input: { kind: "followup" | "win"; signalKey: string; disposition: "handled" | "snoozed" }) {
  return authed<{ disposition: TrainerWorkQueueDisposition }>(`/trainer/work-queue-dispositions/${clientId}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
}

export function updateTrainerRiskAlert(alertId: string, status: "acknowledged" | "resolved") {
  invalidateCached("trainer:");
  return authed<{ alert: { id: string; status: string } }>(`/trainer/risk-alerts/${alertId}`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
}

export function createWeeklyCheckin(clientId: string) {
  return authed<{ summary: string }>(`/ai/weekly-checkin/${clientId}`, {
    method: "POST"
  });
}

export function getAdminCoachingOverview(gymId?: string, signal?: AbortSignal) {
  const search = gymId ? `?${new URLSearchParams({ gymId })}` : "";
  return authed<CoachingOverview>(`/admin/coaching-overview${search}`, { signal });
}

export async function getWeeklyTrainingGyms(gymId?: string, signal?: AbortSignal): Promise<CoachingOverview> {
  const search = gymId ? `?${new URLSearchParams({ gymId })}` : "";
  const { gym, gyms } = await authed<Pick<CoachingOverview, "gym" | "gyms">>(`/admin/coaching-overview/training-week/gyms${search}`, { signal, cache: "no-store" });
  return { gym, gyms, trainers: [], clients: [], weeklyClientTraining3D: true };
}

export function getCoachingClientTrainingWeek(
  gymId: string, params: { weekStart?: string; page: number; search: string }, signal?: AbortSignal
) {
  const search = new URLSearchParams({ gymId, page: String(params.page), q: params.search });
  if (params.weekStart) search.set("weekStart", params.weekStart);
  return authed<CoachingClientTrainingWeek>(`/admin/coaching-overview/training-week?${search}`, { signal, cache: "no-store" });
}

export function getCoachingClientTrainingDetail(clientId: string, params: { gymId?: string; weekStart?: string } = {}, signal?: AbortSignal) {
  const search = new URLSearchParams();
  if (params.gymId) search.set("gymId", params.gymId);
  if (params.weekStart) search.set("weekStart", params.weekStart);
  const query = search.size ? `?${search}` : "";
  return authed<CoachingClientTrainingDetail>(`/admin/coaching-overview/training-week/clients/${encodeURIComponent(clientId)}${query}`, { signal, cache: "no-store" });
}

export function getAdminRevenue() {
  return authedCached<{
    byGym: Array<{
      id: string;
      gym_name: string | null;
      active_plan_value_cents: string | number;
      active_subscriptions: string | number;
      currency: string;
      currency_count: string | number;
    }>;
    byTrainer: Array<{
      id: string;
      trainer_name: string | null;
      gym_id: string;
      gym_name: string;
      clients_assigned: string | number;
      clients_contacted_7d: string | number;
      weekly_reviews_7d: string | number;
      open_risk_alerts: string | number;
      attributed_plan_value_cents: string | number;
      attributed_subscriptions: string | number;
      currency: string;
      currency_count: string | number;
    }>;
  }>("admin:revenue", "/admin/analytics/revenue", 30_000);
}

export function getAdminUsage() {
  return authedCached<{
    usage: Array<{
      gym_id: string;
      gym_name: string;
      clients: string | number;
      food_logs: string | number;
      weight_logs: string | number;
      water_logs: string | number;
      weekly_active_clients: string | number;
      workout_loggers_7d: string | number;
      body_scan_users_90d: string | number;
      assigned_clients: string | number;
      active_trainers: string | number;
      clients_contacted_7d: string | number;
    }>;
  }>("admin:usage", "/admin/analytics/usage", 30_000);
}

export function getAdminCompliance() {
  return authedCached<{
    compliance: Array<{
      gym_id: string;
      gym_name: string;
      average_compliance: string | number | null;
      low_compliance_clients: string | number;
    }>;
  }>("admin:compliance", "/admin/analytics/compliance", 30_000);
}

export function getAdminAiUsage() {
  return authedCached<{
    summary: {
      monthly_food_image_analyses: string | number;
      monthly_ai_chat_messages: string | number;
      monthly_weekly_reports: string | number;
      monthly_cache_hits: string | number;
      monthly_errors: string | number;
      monthly_estimated_cost_cents: string | number;
      projected_monthly_cost_cents: string | number;
      spend_limit_cents: string | number;
      spend_percent: string | number;
      warning_level: 50 | 75 | 90 | null;
      limits: {
        monthlySpendLimitCents: number;
        monthlyFoodAnalysisLimit: number;
        monthlyChatLimit: number;
        monthlyWeeklyReportLimit: number;
      };
    };
    daily: Array<Record<string, string | number | null>>;
    weekly: Array<Record<string, string | number | null>>;
    monthly: Array<Record<string, string | number | null>>;
  }>("admin:ai-usage", "/admin/analytics/ai-usage", 30_000);
}

export function getAdminPilotMetrics() {
  return authedCached<{
    generatedAt: string;
    clients: {
      totalClients: number;
      dailyActiveUsers: number;
      weeklyActiveUsers: number;
      foodLoggingRate: number;
      weightLoggingRate: number;
      waterLoggingRate: number;
      habitCompletionRate: number;
      workoutLoggingRate: number;
      bodyScanUsers90d: number;
      athleteClients: number;
      bodyScanAdoptionRate: number;
      averageComplianceScore: number;
    };
    trainers: {
      activeTrainers: number;
      trainersMessagedToday: number;
      clientsContacted7d: number;
      followUpCoverageRate: number;
      weeklyReviewsCompleted7d: number;
      outstandingFollowUps: number;
      unassignedClients: number;
      pendingTrainers: number;
      responseWithin48hRate: number;
      riskAlertsGenerated: number;
      riskAlertsResolved: number;
      clientsMonitored: number;
    };
    business: {
      freeUsers: number;
      premiumUsers: number;
      premiumReviewCandidates: number;
      trainerProUsers: number;
      activeSubscriptions: number;
      activePlanValueCents: number;
      referralPerformance: Array<{
        code: string;
        type: "gym" | "trainer";
        gym_name: string | null;
        trainer_name: string | null;
        referred_users: string | number;
        converted_users: string | number;
        active_plan_value_cents: string | number;
      }>;
    };
    ai: {
      aiSpendCents: number;
      costPerActiveUserCents: number;
      cacheHitRate: number;
      estimatedMonthlyCostCents: number;
    };
    trends: Array<{
      period: string;
      active_users: string | number;
      food_logs: string | number;
      weight_logs: string | number;
      water_logs: string | number;
      habit_completions: string | number;
      workout_logs: string | number;
      average_compliance_score: string | number;
      ai_cost_cents: string | number;
    }>;
  }>("admin:pilot-metrics", "/admin/analytics/pilot-metrics", 30_000);
}

export function getAdminNotifications() {
  return authedCached<{
    notifications: Array<{
      id: string;
      type: string;
      severity: "critical" | "important";
      title: string;
      body: string;
      href: string;
      count: number;
    }>;
    summary: {
      total: number;
      critical: number;
      important: number;
    };
  }>("admin:notifications", "/admin/notifications", 20_000);
}

export function registerNotificationDevice(input: {
  fcmToken: string;
  platform: "android" | "ios" | "desktop" | "web";
  timezoneOffsetMinutes?: number;
  provider?: "fcm" | "apns";
  timezone?: string;
}) {
  return authed<{ device: { id: string; platform: string; enabled: boolean; last_seen_at: string } }>("/notifications/devices", {
    method: "POST",
    body: JSON.stringify({ ...input, timezoneOffsetMinutes: input.timezoneOffsetMinutes ?? new Date().getTimezoneOffset() })
  });
}

export type SmartNudgeSettingsResponse = {
  available: boolean; categories: import("@ascend/shared").NudgeCategory[]; preferences: import("@ascend/shared").NudgePreferences; version: number; apnsAvailable?: boolean;
};
export function getSmartNudgePreferences() { return authed<SmartNudgeSettingsResponse>("/notifications/preferences"); }
export function saveSmartNudgePreferences(preferences: import("@ascend/shared").NudgePreferences, version: number) {
  return authed<SmartNudgeSettingsResponse>("/notifications/preferences", { method: "PUT", body: JSON.stringify({ preferences, version }) });
}
export type ScheduledWorkout = { id: string; title: string; starts_at: string; lead_minutes: number; status: "planned" | "completed" | "cancelled"; version: number };
export function getWorkoutSchedule() { return authed<{ sessions: ScheduledWorkout[] }>("/notifications/workout-schedule"); }

export function getPtBookingWeek(role: PtBookingRole, week?: string, gymId?: string) {
  const params = new URLSearchParams();
  if (week) params.set("week", week);
  if (gymId) params.set("gymId", gymId);
  const search = params.toString();
  return authed<PtBookingWeek>(`/pt-bookings/${role}${search ? `?${search}` : ""}`);
}

export function requestPtBooking(trainerId: string, startsAt: string) {
  return authed<{ id: string }>("/pt-bookings/client/requests", {
    method: "POST", body: JSON.stringify({ trainerId, startsAt })
  });
}

export function savePtSessionWellbeing(id: string, version: number, wellbeing: PtSessionWellbeing | null) {
  return authed<{ saved: boolean }>(`/pt-bookings/client/requests/${encodeURIComponent(id)}/wellbeing`, {
    method: "PUT", body: JSON.stringify({ version, wellbeing })
  });
}

export function getTrainerPtOpenings(clientId: string, week?: string, bookingId?: string) {
  const params = new URLSearchParams();
  if (week) params.set("week", week);
  if (bookingId) params.set("bookingId", bookingId);
  const search = params.toString();
  return authed<PtTrainerOpenings>(`/pt-bookings/trainer/clients/${clientId}/openings${search ? `?${search}` : ""}`);
}

export function bookPtForClient(clientId: string, startsAt: string, move?: { id: string; version: number }) {
  return authed<{ id: string }>(`/pt-bookings/trainer/clients/${clientId}/bookings`, {
    method: "POST", body: JSON.stringify({ startsAt, move })
  });
}

export function dismissPtBookingUpdate(id: string) {
  return authed<{ saved: boolean }>(`/pt-bookings/client/updates/${id}`, { method: "PATCH" })
    .then((response) => {
      invalidateCached("me:");
      return response;
    });
}

export function addPtCalendarBlock(block: PtCalendarBlockInput) {
  return authed<{ id: string }>("/pt-bookings/trainer/blocks", {
    method: "POST", body: JSON.stringify(block)
  });
}

export function removePtCalendarBlock(id: string) {
  return authed<{ saved: boolean }>(`/pt-bookings/trainer/blocks/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function updatePtBooking(role: Exclude<PtBookingRole, "manager">, id: string, action: PtBookingAction, version: number) {
  return authed<{ saved: boolean }>(`/pt-bookings/${role}/requests/${id}`, {
    method: "PATCH", body: JSON.stringify({ action, version })
  });
}
export function saveWorkoutSchedule(input: { id?: string; version?: number; title: string; startsAt: string; leadMinutes: number; status: ScheduledWorkout["status"] }) {
  return authed<{ id: string }>("/notifications/workout-schedule", { method: "PUT", body: JSON.stringify(input) });
}
export function openSmartNudge(id: string) { return authed<{ href: string; available: boolean }>("/notifications/open", { method: "POST", body: JSON.stringify({ id }) }); }
export function completeWorkoutSchedule(scheduleId: string, eventId: string) {
  return authed<{ completed: boolean }>("/notifications/workout-schedule/complete", { method: "POST", body: JSON.stringify({ scheduleId, eventId }) });
}

export function unregisterNotificationDevice(fcmToken: string) {
  return authed<{ disabled: boolean }>("/notifications/devices", {
    method: "DELETE",
    body: JSON.stringify({ fcmToken })
  });
}
export function notificationDeviceStatus(fcmToken: string) {
  return authed<{ registered: boolean }>("/notifications/devices/status", { method: "POST", body: JSON.stringify({ fcmToken }) });
}

export function recordNotificationActivity(screenName: string) {
  return authed<{ recorded: boolean }>("/notifications/activity", {
    method: "POST",
    body: JSON.stringify({ screenName, timezoneOffsetMinutes: new Date().getTimezoneOffset() })
  });
}

export function getGyms() {
  return api<{
    gyms: Array<{
      id: string;
      name: string;
      slug: string;
      location: string;
      country: string;
      timezone: string;
    }>;
  }>("/gyms");
}

export function validateReferral(code: string) {
  return api<{
    referral: {
      id: string;
      code: string;
      type: "gym" | "trainer";
      gym_name: string | null;
      trainer_name: string | null;
    };
  }>(`/referrals/validate/${encodeURIComponent(code)}`);
}

export function getAdminUsers() {
  return authedCached<{
    canManageOwnerGyms: boolean;
    users: Array<{
      id: string;
      full_name: string;
      email: string;
      primary_role: "client" | "trainer" | "admin" | "owner";
      roles: string[];
      gym_id: string | null;
      gym_name: string | null;
      assigned_trainer_id: string | null;
      assigned_trainer_name: string | null;
      referred_by_gym_id: string | null;
      referred_gym_name: string | null;
      referred_by_trainer_id: string | null;
      referred_trainer_name: string | null;
      referral_source: "gym" | "trainer" | "none";
      coaching_mode: CoachingMode | string | null;
      athlete_mode_enabled: boolean;
      owner_gym_ids: string[];
      current_plan: SubscriptionPlan;
      subscription_status: string | null;
      subscription_provider: string | null;
      subscription_current_period_end: string | null;
      trainer_assignment_eligible: boolean;
      status: "active" | "inactive";
      created_at: string;
    }>;
  }>("admin:users", "/admin/users", 20_000);
}

export function getAdminTrainers() {
  return authedCached<{
    trainers: Array<{
      id: string;
      user_id: string;
      gym_id: string;
      full_name: string;
      email: string;
      user_status: "active" | "inactive";
      gym_name: string;
      specialties: string[];
      status: string;
    }>;
  }>("admin:trainers", "/admin/trainers", 20_000);
}

export function updateAdminUserRole(input: { userId: string; role: "client" | "trainer" | "admin" | "owner"; gymId?: string }) {
  invalidateCached("admin:");
  return authed<{ user: unknown }>(`/admin/users/${input.userId}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role: input.role, gymId: input.gymId })
  });
}

export function grantAdminSubscription(input: { userId: string; plan: SubscriptionPlan }) {
  invalidateCached("admin:");
  invalidateCached("subscription:");
  return authed<{ subscription: unknown }>(`/admin/users/${input.userId}/subscription`, {
    method: "POST",
    body: JSON.stringify({ plan: input.plan })
  });
}

export function updateAdminUserStatus(input: { userId: string; status: "active" | "inactive" }) {
  invalidateCached("admin:");
  return authed<{
    user: {
      id: string;
      full_name: string;
      email: string;
      status: "active" | "inactive";
    };
  }>(`/admin/users/${input.userId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: input.status })
  });
}

export function assignOwnerGym(userId: string, gymId: string) {
  invalidateCached("admin:");
  return authed<{ assigned: true }>(`/admin/owners/${userId}/gyms`, {
    method: "POST",
    body: JSON.stringify({ gymId })
  });
}

export function removeOwnerGym(userId: string, gymId: string) {
  invalidateCached("admin:");
  return authed<{ assigned: false }>(`/admin/owners/${userId}/gyms/${gymId}`, { method: "DELETE" });
}

export function deleteAdminUser(userId: string) {
  invalidateCached("admin:");
  return authed<{
    deleted: { id: string; full_name: string; email: string };
  }>(`/admin/users/${userId}`, { method: "DELETE" });
}

export function assignAdminClient(input: { clientId: string; trainerId: string | null }) {
  invalidateCached("admin:");
  invalidateCached("trainer:");
  return authed<{ user: unknown }>("/admin/assign-client", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function setAdminAthleteMode(userId: string, enabled: boolean) {
  invalidateCached("admin:");
  invalidateCached("trainer:");
  return authed<{ athleteProfile: AthleteProfile }>(`/admin/users/${userId}/athlete-mode`, {
    method: "PATCH",
    body: JSON.stringify({ enabled })
  });
}

export type AthleteProfile = {
  user_id: string;
  enabled: boolean;
  sport?: string | null;
  division?: string | null;
  competition_name?: string | null;
  competition_date?: string | null;
  coach_name?: string | null;
  goal_weight_kg?: string | number | null;
  current_weight_kg?: string | number | null;
  timezone?: string | null;
};

export type AthleteCheckin = {
  id: string;
  checkin_date: string;
  sleep_hours: string | number;
  energy: number;
  soreness: number;
  stress: number;
  hunger: number;
  motivation: number;
  readiness_score: number;
  readiness_band: "green" | "yellow" | "red";
};

export type AthleteTarget = {
  id: string;
  target_type: string;
  cadence: "daily" | "weekly";
  target_value: number;
  completed_value: number;
  today_completed_value: number;
  weekly_completed_value: number;
  unit: string;
  notes?: string | null;
  week_start: string;
};

export type AthleteReview = {
  id: string;
  week_start: string;
  week_end: string;
  readiness_average?: string | number | null;
  compliance_percent: string | number;
  checkins_completed: number;
  summary: string;
  coach_comment?: string | null;
};

export type AthleteDashboard = {
  profile: AthleteProfile;
  countdown: { days: number; weeks: number; milestone?: string | null } | null;
  latestCheckin: AthleteCheckin | null;
  readiness: {
    score: number | null;
    band: "green" | "yellow" | "red" | null;
    status: string;
    warningReasons: string[];
  };
  readinessTrend: {
    direction: "improving" | "steady" | "declining";
    warningPatterns: string[];
    days: Array<{ date: string; score: number; band: "green" | "yellow" | "red" }>;
  };
  checkins: AthleteCheckin[];
  targets: AthleteTarget[];
  compliancePercent: number;
  dailyCompliancePercent: number;
  weeklyCompliancePercent: number;
  latestReview: AthleteReview | null;
  progressPhotos: Array<{ id: string; photo_type: string; image_url?: string | null; logged_at: string }>;
};

export function getAthleteDashboard() {
  return authedCached<{ athlete: AthleteDashboard }>("athlete:dashboard", "/athlete/me", 15_000);
}

export function updateAthleteProfile(input: {
  sport?: string;
  division?: string | null;
  competitionName?: string | null;
  competitionDate?: string | null;
  coachName?: string | null;
  goalWeightKg?: number | null;
  timezone?: string;
}) {
  invalidateCached("athlete:");
  invalidateCached("trainer:");
  invalidateCached("me:");
  return authed<{ profile: AthleteProfile }>("/athlete/me/profile", { method: "PATCH", body: JSON.stringify(input) });
}

export function updateAthleteTimezone(timezone: string) {
  invalidateCached("athlete:");
  return authed<{ timezone: string }>("/athlete/me/timezone", {
    method: "PATCH",
    body: JSON.stringify({ timezone })
  });
}

export function saveAthleteCheckin(input: {
  sleepHours: number;
  energy: number;
  soreness: number;
  stress: number;
  hunger: number;
  motivation: number;
}) {
  invalidateCached("athlete:");
  return authed<{ checkin: AthleteCheckin }>("/athlete/me/checkins", { method: "POST", body: JSON.stringify(input) });
}

export function saveAthleteTargetProgress(targetId: string, completedValue: number) {
  invalidateCached("athlete:");
  return authed<{ progress: unknown }>(`/athlete/me/targets/${targetId}/progress`, {
    method: "PUT",
    body: JSON.stringify({ completedValue })
  });
}

export function generateAthleteWeeklyReview() {
  invalidateCached("athlete:");
  return authed<{ review: AthleteReview }>("/athlete/me/reviews/generate", { method: "POST" });
}

export function getTrainerAthleteDashboard(clientId: string) {
  return authed<{ athlete: AthleteDashboard }>(`/trainer/clients/${clientId}/athlete`);
}

export function createAthleteTarget(clientId: string, input: {
  targetType: string;
  cadence: "daily" | "weekly";
  targetValue: number;
  unit: string;
  notes?: string;
}) {
  return authed<{ target: AthleteTarget }>(`/trainer/clients/${clientId}/athlete/targets`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getAthleteCoachNotes(clientId: string) {
  return authed<{ notes: Array<{ id: string; body: string; author_name: string; created_at: string }> }>(
    `/trainer/clients/${clientId}/athlete/notes`
  );
}

export function createAthleteCoachNote(clientId: string, body: string) {
  return authed<{ note: { id: string; body: string; created_at: string } }>(`/trainer/clients/${clientId}/athlete/notes`, {
    method: "POST",
    body: JSON.stringify({ body })
  });
}

export function updateAthleteReviewComment(clientId: string, coachComment: string | null) {
  return authed<{ review: AthleteReview }>(`/trainer/clients/${clientId}/athlete/review`, {
    method: "PATCH",
    body: JSON.stringify({ coachComment })
  });
}

export type BodyCompositionScan = {
  id?: string;
  scanDate: string;
  machine?: string | null;
  weightKg?: number | null;
  bmi?: number | null;
  bodyFatPercent?: number | null;
  fatMassKg?: number | null;
  leanBodyMassKg?: number | null;
  estimatedLeanBodyMassKg?: number | null;
  skeletalMuscleMassKg?: number | null;
  muscleMassKg?: number | null;
  visceralFat?: number | null;
  bodyWaterPercent?: number | null;
  proteinPercent?: number | null;
  mineralPercent?: number | null;
  boneMassKg?: number | null;
  bmrKcal?: number | null;
  metabolicAge?: number | null;
  segmentalMuscle?: Record<string, unknown> | null;
  segmentalFat?: Record<string, unknown> | null;
  confidenceScore?: number | null;
  missingFields?: string[];
  notes?: string | null;
  importSource: "ai_import" | "manual_entry";
  sourceImages?: Array<{ key?: string | null; url?: string | null }>;
  userConfirmed?: boolean;
  createdAt?: string;
};

export type BodyCompositionSummary = {
  latestScan: BodyCompositionScan | null;
  previousScan: BodyCompositionScan | null;
  scanCount: number;
  derived: {
    fatFreeMassKg: number | null;
    estimatedLeanBodyMassKg: number | null;
    ffmi: number | null;
    estimatedDailyEnergyNeedsKcal: number | null;
    bodyRecompositionIndex: number | null;
    rateOfFatLossKgPerWeek: number | null;
    rateOfMuscleGainKgPerMonth: number | null;
    goalEtaWeeks: number | null;
    weeklyProgressPercent: number | null;
    monthlyProgressPercent: number | null;
  };
  dnaScore: { current: number | null; previous: number | null; change: number | null; label: string };
  trends: Array<{ metric: string; current: number | null; previous: number | null; bestEver: number | null; change: number | null }>;
  coachAlerts: Array<{ type: string; severity: "positive" | "medium" | "high"; message: string }>;
  insights: string[];
  comparison: {
    available: boolean;
    daysBetweenScans: number | null;
    sameMachine: boolean | null;
    status: "INSUFFICIENT" | "PROVISIONAL" | "ESTABLISHED";
    confidence: "high" | "possible" | "insufficient";
    reason: string;
    headline: string;
    measurementNote: string;
    metrics: Array<{
      metric: string;
      current: number | null;
      previous: number | null;
      change: number | null;
      unit: string;
      threshold: number;
      signal: "higher" | "lower" | "no_clear_change" | "uncertain_change" | "not_comparable";
      evidenceStatus: "INSUFFICIENT" | "PROVISIONAL" | "ESTABLISHED";
      confidence: "high" | "possible" | "insufficient";
      meaningful: boolean;
      message: string;
    }>;
  };
  nutritionDataSource: "Profile Only" | "Profile + Body Scan" | "Profile + Body Scan History";
};

export type BodyScanPreviewAccess = {
  enabled: boolean;
  experience: "introductory";
  rollout: "public" | "owner_preview" | "disabled";
  canCapture: boolean;
  canViewBaseline: boolean;
  canCompareScans: false;
  canViewDna: false;
  canUseScanForNutrition: false;
  followUpLimit: 2;
  captureLimit: 1;
  capturesUsed: 0 | 1;
  capturesRemaining: 0 | 1;
};

export type BodyScanIntroductoryBaseline = {
  id: string;
  scanDate: string;
  machine: string | null;
  weightKg: number | null;
  bmi: number | null;
  bodyFatPercent: number | null;
  fatMassKg: number | null;
  leanBodyMassKg: number | null;
  skeletalMuscleMassKg: number | null;
  visceralFat: number | null;
  bodyWaterPercent: number | null;
  bmrKcal: number | null;
  confidenceScore: number | null;
  sourceImageUrl: string | null;
};

export type BodyScanExplanation = {
  headline: string;
  summary: string;
  importantNumbers: Array<{ label: string; value: string; meaning: string }>;
  priorities: Array<{ title: string; action: string }>;
  measurementNote: string;
  nextScanGuidance: string;
  safetyNote: string;
};

export type BodyScanFollowUp = {
  id: string;
  question: string;
  answer: string;
  slot: number;
  created_at: string;
};

export type BodyScanCoaching = {
  id: string;
  explanation: BodyScanExplanation;
  source: "ai" | "fallback";
  followUps: BodyScanFollowUp[];
  followUpsRemaining: number;
  cacheHit: boolean;
};

export function getBodyScanPreviewAccess() {
  return authedCached<{ access: BodyScanPreviewAccess }>("body-scan-preview:access", "/body-composition/access", 30_000);
}

export function getTrainerBodyScanSharing(signal?: AbortSignal) {
  return authed<TrainerBodyScanSharing>("/body-composition/trainer-sharing", { signal });
}

export function setTrainerBodyScanSharing(scanId: string, trainerId: string | null) {
  return authed<TrainerBodyScanSharing>(`/body-composition/trainer-sharing/${scanId}`,
    trainerId ? { method: "PUT", body: JSON.stringify({ trainerId }) } : { method: "DELETE" });
}

export function getBodyScanPreviewBaseline() {
  return authedCached<{
    scan: BodyScanIntroductoryBaseline | null;
    explanation: BodyScanExplanation | null;
    access: BodyScanPreviewAccess;
  }>("body-scan-preview:baseline", "/body-composition/baseline", 15_000);
}

export function extractBodyScanPreview(images: string[], externalSignal?: AbortSignal) {
  return withTimeout(90_000, (timeoutSignal) =>
    authed<{ draft: BodyCompositionScan; access: BodyScanPreviewAccess }>("/body-composition/extract", {
      method: "POST",
      body: JSON.stringify({ images }),
      signal: externalSignal ? combineAbortSignals([timeoutSignal, externalSignal]) : timeoutSignal
    })
  );
}

export function saveBodyScanPreview(scan: BodyCompositionScan) {
  invalidateCached("body-scan-preview:");
  return authed<{ scan: BodyScanIntroductoryBaseline; access: BodyScanPreviewAccess }>("/body-composition/scans", {
    method: "POST",
    body: JSON.stringify(scan)
  });
}

export function getBodyScanPreviewExplanation(scanId: string) {
  invalidateCached("body-scan-preview:");
  return authed<{ coaching: BodyScanCoaching; access: BodyScanPreviewAccess }>(`/body-composition/scans/${scanId}/explanation`, {
    method: "POST"
  });
}

export function askBodyScanPreviewQuestion(scanId: string, question: string) {
  return authed<{ followUp: BodyScanFollowUp; followUpsRemaining: number; access: BodyScanPreviewAccess }>(
    `/body-composition/scans/${scanId}/follow-ups`,
    { method: "POST", body: JSON.stringify({ question }) }
  );
}

export function extractBodyComposition(images: string[], externalSignal?: AbortSignal) {
  return withTimeout(90_000, (timeoutSignal) =>
    authed<{ draft: BodyCompositionScan }>("/athlete/body-composition/extract", {
      method: "POST",
      body: JSON.stringify({ images }),
      signal: externalSignal ? combineAbortSignals([timeoutSignal, externalSignal]) : timeoutSignal
    })
  );
}

export function saveBodyCompositionScan(scan: BodyCompositionScan) {
  if (bodyCompositionSaveDebugEnabled()) console.info("[body-composition-save] Entering saveBodyCompositionScan()", { scan });
  invalidateCached("athlete:");
  invalidateCached("me:");
  invalidateCached("trainer:");
  invalidateCached("nutrition:");
  return authed<{ scan: BodyCompositionScan; summary: BodyCompositionSummary; nutritionTargets: ResolvedNutritionTargets }>("/athlete/body-composition/scans", {
    method: "POST",
    body: JSON.stringify(scan)
  });
}

export function getBodyCompositionSummary() {
  return authedCached<{ summary: BodyCompositionSummary; nutritionTargets: ResolvedNutritionTargets }>("athlete:body-composition:summary", "/athlete/body-composition/summary", 20_000);
}

export function getBodyCompositionScans() {
  return authedCached<{ scans: BodyCompositionScan[] }>("athlete:body-composition:scans", "/athlete/body-composition/scans", 20_000);
}

export function getTrainerBodyComposition(clientId: string) {
  return authed<{ summary: BodyCompositionSummary; scans: BodyCompositionScan[]; nutritionTargets: ResolvedNutritionTargets }>(`/trainer/clients/${clientId}/body-composition`);
}

export function saveTrainerBodyCompositionScan(clientId: string, scan: BodyCompositionScan) {
  if (bodyCompositionSaveDebugEnabled()) console.info("[body-composition-save] Entering saveTrainerBodyCompositionScan()", { clientId, scan });
  invalidateCached("trainer:");
  invalidateCached("athlete:");
  invalidateCached("nutrition:");
  return authed<{ scan: BodyCompositionScan; summary: BodyCompositionSummary; nutritionTargets: ResolvedNutritionTargets }>(`/trainer/clients/${clientId}/body-composition/scans`, {
    method: "POST",
    body: JSON.stringify(scan)
  });
}

export function createAdminReferral(input: {
  code: string;
  type: "gym" | "trainer";
  gymId?: string | null;
  trainerId?: string | null;
}) {
  return authed<{ referral: unknown }>("/admin/referral-codes", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getAdminReferrals() {
  return authed<{
    referrals: Array<{
      code: string;
      type: "gym" | "trainer";
      gym_name: string | null;
      trainer_name: string | null;
      referred_users: string | number;
      active_plan_value_cents: string | number;
      currency: string;
      currency_count: string | number;
    }>;
  }>("/admin/referrals/analytics");
}

export function getAdminSubscriptions(input: { page?: number; pageSize?: number; status?: string; provider?: string; q?: string } = {}) {
  const params = new URLSearchParams({
    page: String(input.page ?? 1),
    pageSize: String(input.pageSize ?? 50),
    status: input.status ?? "current"
  });
  if (input.provider) params.set("provider", input.provider);
  if (input.q) params.set("q", input.q);
  return authed<{
    subscriptions: Array<{
      id: string;
      full_name: string;
      email: string;
      plan: string;
      provider: string;
      status: string;
      amount_cents: number;
      currency: string;
      referred_gym_name: string | null;
      referred_trainer_name: string | null;
      current_period_start: string | null;
      current_period_end: string | null;
      created_at: string;
    }>;
    summary: { current: number; trials: number; pastDue: number };
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/admin/subscriptions?${params.toString()}`);
}

export type FounderLeadStatus =
  | "Not Contacted"
  | "Email Sent"
  | "Replied"
  | "Meeting Booked"
  | "Demo Completed"
  | "Pilot"
  | "Customer"
  | "Lost";

export type FounderLead = {
  id: string;
  gymName: string;
  website: string | null;
  country: string | null;
  city: string | null;
  publicEmail: string | null;
  contactPerson: string | null;
  ownerManagerName: string | null;
  linkedinUrl: string | null;
  instagramUrl: string | null;
  gymSize: string | null;
  ptFocus: string | null;
  existingApp: string | null;
  aiFitScore: number;
  status: FounderLeadStatus;
  expectedMrrCents: number;
  currentMrrCents: number;
  lastContactedAt: string | null;
  nextActionAt: string | null;
  research: Record<string, unknown>;
  emailDrafts: Record<string, unknown>;
  sourceUrls: string[];
  createdAt: string;
  updatedAt: string;
};

export type FounderDashboardSummary = {
  leads: number;
  emailsSent: number;
  openRate: number | null;
  replyRate: number;
  meetingsBooked: number;
  pilots: number;
  customers: number;
  mrrCents: number;
  expectedMrrCents: number;
};

export function getFounderDashboard() {
  return authedCached<{
    summary: FounderDashboardSummary;
    byStatus: Array<{ status: FounderLeadStatus; count: number }>;
  }>("founder:dashboard", "/founder/dashboard", 15_000);
}

export function getFounderLeads() {
  return authedCached<{ leads: FounderLead[] }>("founder:leads", "/founder/leads", 15_000);
}

export function createFounderLead(input: Partial<FounderLead> & { gymName: string }) {
  invalidateCached("founder:");
  return authed<{ lead: FounderLead }>("/founder/leads", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateFounderLead(leadId: string, input: Partial<FounderLead>) {
  invalidateCached("founder:");
  return authed<{ lead: FounderLead }>(`/founder/leads/${leadId}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  });
}

export function researchFounderWebsite(input: { website: string; gymName?: string }) {
  return authed<{ research: Record<string, unknown>; sourceUrl: string; sourceChars: number }>("/founder/research", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function researchFounderLead(leadId: string) {
  invalidateCached("founder:");
  return authed<{ lead: FounderLead; research: Record<string, unknown>; sourceChars: number }>(`/founder/leads/${leadId}/research`, {
    method: "POST"
  });
}

export function generateFounderEmailDrafts(input: { leadId?: string; research?: Record<string, unknown>; outreachAngle?: string }) {
  invalidateCached("founder:");
  return authed<{ drafts: Record<string, unknown> }>("/founder/email-drafts", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function createFounderNote(leadId: string, input: { noteType: "general" | "meeting" | "objection" | "feature_request" | "next_action"; body: string }) {
  return authed<{ note: unknown }>(`/founder/leads/${leadId}/notes`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getFounderNotes(leadId: string) {
  return authed<{ notes: Array<{ id: string; lead_id: string; note_type: string; body: string; created_at: string }> }>(`/founder/leads/${leadId}/notes`);
}

export function createFounderConversation(input: {
  leadId: string;
  channel: "gmail" | "linkedin" | "instagram" | "manual";
  direction: "outbound" | "inbound";
  subject?: string | null;
  body: string;
  externalMessageId?: string | null;
  sentAt?: string | null;
  receivedAt?: string | null;
}) {
  invalidateCached("founder:");
  return authed<{ conversation: unknown }>("/founder/conversations", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getFounderGmailStatus() {
  return authed<{
    configured: boolean;
    connected: boolean;
    available: boolean;
    gmailEmail: string | null;
    lastSyncedAt: string | null;
    connectedAt: string | null;
    message: string;
    manualApprovalRequired: boolean;
  }>("/founder/gmail/status");
}

export function getFounderGmailAuthUrl() {
  return authed<{ authUrl: string }>("/founder/gmail/auth-url");
}

export function sendFounderGmail(input: { leadId: string; to?: string; subject: string; body: string; approved: true }) {
  invalidateCached("founder:");
  return authed<{ sent: boolean; messageId: string; threadId: string; conversation: unknown }>("/founder/gmail/send", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function syncFounderGmailReplies() {
  invalidateCached("founder:");
  return authed<{ importedReplies: number }>("/founder/gmail/sync-replies", { method: "POST" });
}

export function disconnectFounderGmail() {
  invalidateCached("founder:");
  return authed<{ disconnected: boolean }>("/founder/gmail", { method: "DELETE" });
}
