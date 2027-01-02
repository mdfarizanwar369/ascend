import { isIosFreeEdition, isIosNativeEdition, isIosZoeLibraryEdition } from "../services/appEdition";
import { randomUUID } from "node:crypto";
import { requireAiConsent } from "../middleware/aiConsent";
import { withAiWorkLease } from "../services/aiWorkLeaseService";
import { Router } from "express";
import {
  createCoachWorkoutPlan,
  createCoachZoeReply,
  createWorkoutCaptureDraft,
  estimateBurnFromText,
  refineLegacyTodayPriority,
  refineTodayPriority,
  TODAY_PRIORITY_LEGACY_PROMPT_VERSION,
  TODAY_PRIORITY_PROMPT_VERSION
} from "../integrations/openai";
import { requireAuth, type AuthUser } from "../middleware/auth";
import { ownerExerciseEquipment, type BeginnerProgrammeSummary, type OwnerExerciseEquipment } from "@ascend/shared";
import { requireActivePlan } from "../middleware/subscription";
import { query } from "../db/pool";
import { getCoachZoeAccess, logAiUsage, usesIosDailyWorkout } from "../services/aiUsageService";
import { env } from "../config/env";
import { aiRateLimit, todayPriorityRateLimit } from "../middleware/rateLimits";
import { z } from "zod";
import { getHealthSyncSummary } from "../services/healthSyncService";
import { buildWorkoutMemorySummary } from "../services/workoutMemoryService";
import { buildWorkoutPlannerContext } from "../services/workoutPlannerPersonalizationService";
import { buildWorkoutBlueprint, ownerExerciseOptions, workoutEngineV2Enabled, V2_WORKOUT_CATALOG } from "../services/workoutPlanQualityService";
import { getWorkoutCaptureAccess } from "../services/workoutCaptureAccess";
import { dismissIosDailyWorkout, generateIosDailyWorkout, getIosDailyWorkout, swapIosDailyWorkoutExercise } from "../services/iosDailyWorkoutService";
import { resolveNutritionTargets } from "../services/nutritionTargetService";
import { deterministicTodayPriority } from "../services/todayPriorityService";
import { dailyCoachingRolloutMode, resolveDailyCoachingDecision } from "../services/dailyCoachingDecisionService";
import { dailyCoachingCorrelation, dailyCoachingTelemetry, safeDailyCoachingError } from "../services/dailyCoachingTelemetry";
import { loadTodayPriorityFacts } from "../services/todayPriorityContextService";
import { localDateKeyAtOffset, localDateKeyDaysAgo, localWeekKeyAtOffset } from "../services/memberTimeService";
import { bodyCompositionScanFromDb, buildBodyCompositionSummary, getTrustedBodyCompositionHistory } from "../services/bodyCompositionService";
import { recordGeneratedWorkoutVisuals, recordVisualUiEvent } from "../services/exerciseVisualTelemetry";
import { hasExerciseVisualAccess } from "../services/exerciseVisualAccess";
import {
  getBeginnerProgramme, setBeginnerProgrammeStatus, startAdaptiveProgramme, getBeginnerProgrammeWorkout,
  getBeginnerProgrammeWorkoutForCompletion, generateBeginnerProgrammeWorkout,
  dismissBeginnerProgrammeWorkout, swapBeginnerProgrammeWorkoutExercise
} from "../services/beginnerProgrammeService";

import { adaptiveProgrammeAvailable, canReadAdaptiveProgramme } from "../services/adaptiveProgrammeAccess";

export const aiRouter = Router();
const momentumScoreTable = env.MOMENTUM_V2 ? "momentum_scores_v2" : "compliance_scores";
const momentumContextSelect = env.MOMENTUM_V2
  ? "score, fuel_score, move_score, recover_score, focus_score, fuel_status, move_status, recover_status, focus_status, focus_active, period_start, period_end"
  : "score, null::integer as fuel_score, null::integer as move_score, null::integer as recover_score, null::integer as focus_score, null::text as fuel_status, null::text as move_status, null::text as recover_status, null::text as focus_status, false as focus_active, calculated_for_date as period_start, calculated_for_date as period_end";

const coachChatSchema = z.object({
  message: z.string().trim().min(1).max(2_000),
  mode: z.enum(["general", "progress", "consistency", "meal_advice", "workout"]).optional().default("general"),
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

const ownerEquipmentSchema = z.array(z.custom<OwnerExerciseEquipment>(
  value => ownerExerciseEquipment.some(([id]) => id === value), "Unknown equipment"
)).max(ownerExerciseEquipment.length).transform(ids => [...new Set(ids)].sort());

const workoutPlannerSchema = z.object({
  location: z.enum(["gym", "home", "hotel", "outdoors"]),
  timeAvailable: z.enum(["20", "30", "45", "60"]),
  goal: z.enum(["fat_loss", "muscle_gain", "strength", "general_fitness", "recovery", "mobility"]),
  equipment: z.string().trim().min(2).max(80),
  ownerExercisePilot: z.object({ equipment: ownerEquipmentSchema, experience: z.enum(["new", "comfortable"]) }).strict().optional(),
  programmeMode: z.enum(["routine", "one_off"]).optional(),
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

const visualEventSchema = z.object({
  eventType: z.enum(["detail_opened", "image_load_failure", "incorrect_mapping_report"]),
  registryId: z.string().min(1).max(80)
}).strict();

function asNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function summarizeFoodRows(rows: Array<Record<string, unknown>>, timezoneOffsetMinutes = 0) {
  const days = new Set<string>();
  let proteinLowEvenings = 0;
  let totalProtein = 0;
  let totalCalories = 0;

  for (const row of rows) {
    const loggedAt = String(row.logged_at ?? "");
    if (loggedAt) days.add(localDateKeyAtOffset(loggedAt, timezoneOffsetMinutes));
    totalProtein += asNumber(row.protein_g) ?? 0;
    totalCalories += asNumber(row.calories) ?? 0;

    const mealType = String(row.meal_type ?? "").toLowerCase();
    const protein = asNumber(row.protein_g) ?? 0;
    if ((mealType === "dinner" || mealType === "snack") && protein < 25) proteinLowEvenings += 1;
  }

  return {
    mealsLogged: rows.length,
    foodDays: days.size,
    averageProteinPerMeal: rows.length ? Math.round((totalProtein / rows.length) * 10) / 10 : 0,
    averageCaloriesPerMeal: rows.length ? Math.round(totalCalories / rows.length) : 0,
    proteinLowEvenings
  };
}

export function summarizeWaterRows(rows: Array<Record<string, unknown>>, timezoneOffsetMinutes = 0) {
  const totalsByDay = new Map<string, number>();
  for (const row of rows) {
    const loggedAt = String(row.logged_at ?? "");
    if (!loggedAt) continue;
    const key = localDateKeyAtOffset(loggedAt, timezoneOffsetMinutes);
    totalsByDay.set(key, (totalsByDay.get(key) ?? 0) + (asNumber(row.amount_ml) ?? 0));
  }
  const days = [...totalsByDay.entries()].sort(([left], [right]) => left.localeCompare(right));
  const goalDays = days.filter(([, amount]) => amount >= 2_000).length;
  return {
    daysTracked: days.length,
    goalDays,
    averageMl: days.length ? Math.round(days.reduce((sum, [, amount]) => sum + amount, 0) / days.length) : 0,
    latestMl: days[days.length - 1]?.[1] ?? 0
  };
}

function summarizeWeightRows(rows: Array<Record<string, unknown>>) {
  const ordered = [...rows].sort((left, right) => new Date(String(left.logged_at ?? "")).getTime() - new Date(String(right.logged_at ?? "")).getTime());
  const first = asNumber(ordered[0]?.weight_kg);
  const latest = asNumber(ordered[ordered.length - 1]?.weight_kg);
  const delta = first !== null && latest !== null ? Math.round((latest - first) * 10) / 10 : null;
  return {
    logs: ordered.length,
    firstWeightKg: first,
    latestWeightKg: latest,
    changeKgWindow: delta
  };
}

function summarizeHabitRows(rows: Array<Record<string, unknown>>, timezoneOffsetMinutes = 0) {
  const completed = rows.filter((row) => row.completed === true).length;
  const days = new Set(rows.filter((row) => row.logged_at).map((row) => localDateKeyAtOffset(String(row.logged_at), timezoneOffsetMinutes)));
  return {
    completed,
    activeDays: days.size
  };
}

function coverageStats(rows: Array<Record<string, unknown>>, key: "logged_at" | "created_at", daysWindow = 90, timezoneOffsetMinutes = 0) {
  const weekdayActive = new Set<string>();
  const weekendActive = new Set<string>();
  let weekdaySlots = 0;
  let weekendSlots = 0;

  for (const row of rows) {
    const value = String(row[key] ?? "");
    if (!value) continue;
    const normalized = localDateKeyAtOffset(value, timezoneOffsetMinutes);
    const day = new Date(`${normalized}T00:00:00Z`).getUTCDay();
    if (day === 0 || day === 6) weekendActive.add(normalized);
    else weekdayActive.add(normalized);
  }

  const localToday = new Date(`${localDateKeyDaysAgo(0, timezoneOffsetMinutes)}T00:00:00.000Z`);
  for (let index = 0; index < daysWindow; index += 1) {
    const date = new Date(localToday);
    date.setUTCDate(localToday.getUTCDate() - index);
    const day = date.getUTCDay();
    if (day === 0 || day === 6) weekendSlots += 1;
    else weekdaySlots += 1;
  }

  const weekdayCoverage = weekdaySlots ? Math.round((weekdayActive.size / weekdaySlots) * 100) : 0;
  const weekendCoverage = weekendSlots ? Math.round((weekendActive.size / weekendSlots) * 100) : 0;

  return { weekdayCoverage, weekendCoverage };
}

function summarizeLongTermSignals(input: {
  foodRows: Array<Record<string, unknown>>;
  waterRows: Array<Record<string, unknown>>;
  weightRows: Array<Record<string, unknown>>;
  burnRows: Array<Record<string, unknown>>;
  habitRows: Array<Record<string, unknown>>;
  timezoneOffsetMinutes: number;
}) {
  const foodCoverage = coverageStats(input.foodRows, "logged_at", 90, input.timezoneOffsetMinutes);
  const waterCoverage = coverageStats(input.waterRows, "logged_at", 90, input.timezoneOffsetMinutes);
  const habitCoverage = coverageStats(input.habitRows, "logged_at", 90, input.timezoneOffsetMinutes);
  const workoutCoverage = coverageStats(input.burnRows, "created_at", 90, input.timezoneOffsetMinutes);

  const workoutWeeks = new Set(
    input.burnRows
      .map((row) => String(row.created_at ?? ""))
      .filter(Boolean)
      .map((value) => localWeekKeyAtOffset(value, input.timezoneOffsetMinutes))
  );

  const orderedWeights = [...input.weightRows]
    .map((row) => ({
      loggedAt: String(row.logged_at ?? ""),
      weightKg: asNumber(row.weight_kg)
    }))
    .filter((row) => row.loggedAt && row.weightKg !== null)
    .sort((left, right) => new Date(left.loggedAt).getTime() - new Date(right.loggedAt).getTime());
  const latestWeight = orderedWeights.at(-1) ?? null;
  const weight30Baseline = [...orderedWeights]
    .reverse()
    .find((row) => new Date(row.loggedAt).getTime() <= Date.now() - 30 * 86_400_000) ?? orderedWeights[0] ?? null;
  const weight90Baseline = orderedWeights[0] ?? null;
  const weightChange30d =
    latestWeight && weight30Baseline ? Math.round((latestWeight.weightKg! - weight30Baseline.weightKg!) * 10) / 10 : null;
  const weightChange90d =
    latestWeight && weight90Baseline ? Math.round((latestWeight.weightKg! - weight90Baseline.weightKg!) * 10) / 10 : null;

  const recurringPatterns: string[] = [];
  if (foodCoverage.weekdayCoverage - foodCoverage.weekendCoverage >= 20) {
    recurringPatterns.push("Food logging usually drops on weekends.");
  }
  if (waterCoverage.weekdayCoverage - waterCoverage.weekendCoverage >= 20) {
    recurringPatterns.push("Hydration tracking becomes less consistent on weekends.");
  }
  if (habitCoverage.weekdayCoverage - habitCoverage.weekendCoverage >= 20) {
    recurringPatterns.push("Habit check-ins are stronger on weekdays than weekends.");
  }
  if (workoutCoverage.weekendCoverage - workoutCoverage.weekdayCoverage >= 20) {
    recurringPatterns.push("Training is more consistent on weekends than weekdays.");
  }
  if (orderedWeights.length >= 4 && weightChange30d !== null && Math.abs(weightChange30d) <= 0.3 && weightChange90d !== null && Math.abs(weightChange90d) >= 0.8) {
    recurringPatterns.push("Progress appears to be plateauing over the last month.");
  }

  return {
    windowDays: 90,
    foodCoverage,
    waterCoverage,
    habitCoverage,
    workoutCoverage,
    workouts90d: input.burnRows.length,
    averageWorkoutsPerWeek90d: Math.round((input.burnRows.length / (90 / 7)) * 10) / 10,
    activeWorkoutWeeks90d: workoutWeeks.size,
    weightChange30d,
    weightChange90d,
    recurringPatterns
  };
}

function summarizeDataConfidence(input: {
  foodRows: Array<Record<string, unknown>>;
  waterRows: Array<Record<string, unknown>>;
  weightRows: Array<Record<string, unknown>>;
  burnRows: Array<Record<string, unknown>>;
  habitRows: Array<Record<string, unknown>>;
  bodyScanHistory: Array<{ scanDate: string | null; weightKg: number | null; bodyFatPercent: number | null; skeletalMuscleMassKg: number | null; visceralFat: number | null; bmrKcal: number | null }>;
  timezoneOffsetMinutes: number;
}) {
  const historyDays = new Set<string>();
  for (const row of input.foodRows) {
    const value = String(row.logged_at ?? "");
    if (value) historyDays.add(localDateKeyAtOffset(value, input.timezoneOffsetMinutes));
  }
  for (const row of input.waterRows) {
    const value = String(row.logged_at ?? "");
    if (value) historyDays.add(localDateKeyAtOffset(value, input.timezoneOffsetMinutes));
  }
  for (const row of input.weightRows) {
    const value = String(row.logged_at ?? "");
    if (value) historyDays.add(localDateKeyAtOffset(value, input.timezoneOffsetMinutes));
  }
  for (const row of input.burnRows) {
    const value = String(row.created_at ?? "");
    if (value) historyDays.add(localDateKeyAtOffset(value, input.timezoneOffsetMinutes));
  }
  for (const row of input.habitRows) {
    const value = String(row.logged_at ?? "");
    if (value) historyDays.add(localDateKeyAtOffset(value, input.timezoneOffsetMinutes));
  }
  for (const row of input.bodyScanHistory) {
    if (row.scanDate) historyDays.add(localDateKeyAtOffset(row.scanDate, input.timezoneOffsetMinutes));
  }

  const totalActivities =
    input.foodRows.length +
    input.waterRows.length +
    input.weightRows.length +
    input.burnRows.length +
    input.habitRows.length +
    input.bodyScanHistory.length;

  const historyDayCount = historyDays.size;
  const state =
    totalActivities === 0
      ? "FIRST_TIME_USER"
      : historyDayCount <= 1
        ? "FIRST_DAY_COMPLETE"
        : historyDayCount <= 6
          ? "EARLY_HISTORY"
          : historyDayCount <= 29
            ? "TREND_READY"
            : "LONG_TERM_HISTORY";

  return {
    state,
    historyDayCount,
    totalActivities
  };
}

aiRouter.post("/ai/chat", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    return await withAiWorkLease(`zoe-chat:${req.user!.id}`, async () => {
    const { message, mode, timezoneOffsetMinutes } = coachChatSchema.parse(req.body);
    const coachAccess = await getCoachZoeAccess(req.user!.id, timezoneOffsetMinutes);
    if ((isIosNativeEdition() || mode === "general") && coachAccess.dailyAskZoeLimit !== null && (coachAccess.dailyAskZoeRemaining ?? 0) <= 0) {
      return res.status(402).json({
        error: isIosFreeEdition()
          ? "You've used today's 10 Zoe replies. Your allowance resets at midnight. You can keep logging meals and activity."
          : "You've used today's free coaching sessions. Upgrade to Ascend Plus for unlimited conversations, deeper insights and a coach that learns from your journey."
      });
    }

    const analysisWindowDays = coachAccess.premiumDepth ? 30 : 7;
    const [contextResult, recentFoodResult, foodWindowResult, recentBurnResult, burnWindowResult, athleteResult, bodyScanHistoryResult, recentMessagesResult, healthSyncSummary, momentumResult, waterWindowResult, weightWindowResult, habitWindowResult, weeklyReportResult, recognitionResult, longTermFoodResult, longTermWaterResult, longTermWeightResult, longTermHabitResult, longTermBurnResult, resolvedNutritionTargets] = await Promise.all([
      query<{ metadata: Record<string, unknown> | null; created_at: string }>(
        `
        select goal_type, starting_weight_kg, target_weight_kg, activity_level, age_years, gender, height_cm
        from users
        where id = $1
        `,
        [req.user!.id]
      ),
      query(
        `
        select estimated_food_name, calories, protein_g, carbs_g, fat_g, meal_type, logged_at
        from food_logs
        where user_id = $1
        order by logged_at desc
        limit 5
        `,
        [req.user!.id]
      ),
      query(
        `
        select estimated_food_name, calories, protein_g, carbs_g, fat_g, meal_type, logged_at
        from food_logs
        where user_id = $1
          and logged_at >= now() - ($2::int * interval '1 day')
        order by logged_at desc
        `,
        [req.user!.id, analysisWindowDays]
      ),
      query(
        `
        select metadata, created_at
        from analytics_events
        where user_id = $1
          and event_name = 'burn_log'
        order by created_at desc
        limit 5
        `,
        [req.user!.id]
      ),
      query(
        `
        select metadata, created_at
        from analytics_events
        where user_id = $1
          and event_name = 'burn_log'
          and created_at >= now() - ($2::int * interval '1 day')
        order by created_at desc
        `,
        [req.user!.id, analysisWindowDays]
      ),
      query(
        `
        select enabled, sport, division, competition_name, competition_date, goal_weight_kg
        from athlete_profiles
        where user_id = $1
        `,
        [req.user!.id]
      ),
      query(
        `
        select *
        from body_composition_scans
        where user_id = $1
          and user_confirmed = true
          and experience_scope = 'athlete'
        order by scan_date desc, created_at desc
        limit 20
        `,
        [req.user!.id]
      ),
      query(
        `
        select role, message
        from ai_chat_messages
        where user_id = $1
        order by created_at desc
        limit 8
        `,
        [req.user!.id]
      ),
      getHealthSyncSummary(req.user!.id),
      query(
        `
        select ${momentumContextSelect}
        from ${momentumScoreTable}
        where user_id = $1
        order by calculated_for_date desc
        limit 1
        `,
        [req.user!.id]
      ),
      query(
        `
        select amount_ml, logged_at
        from water_logs
        where user_id = $1
          and logged_at >= now() - ($2::int * interval '1 day')
        order by logged_at desc
        `,
        [req.user!.id, analysisWindowDays]
      ),
      query(
        `
        select weight_kg, logged_at
        from weight_logs
        where user_id = $1
          and logged_at >= now() - ($2::int * interval '1 day')
        order by logged_at desc
        `,
        [req.user!.id, analysisWindowDays]
      ),
      query(
        `
        select completed, logged_at
        from habit_logs
        where user_id = $1
          and logged_at >= now() - ($2::int * interval '1 day')
        order by logged_at desc
        `,
        [req.user!.id, analysisWindowDays]
      ),
      query(
        `
        select summary, compliance_score, created_at, week_start, week_end
        from weekly_reports
        where user_id = $1
        order by week_start desc, created_at desc
        limit 1
        `,
        [req.user!.id]
      ),
      query(
        `
        select message, signal, created_at
        from trainer_recognitions
        where client_user_id = $1
        order by created_at desc
        limit 3
        `,
        [req.user!.id]
      ),
      coachAccess.premiumDepth
        ? query(
            `
            select estimated_food_name, calories, protein_g, carbs_g, fat_g, meal_type, logged_at
            from food_logs
            where user_id = $1
              and logged_at >= now() - interval '90 days'
            order by logged_at desc
            `,
            [req.user!.id]
          )
        : Promise.resolve({ rows: [] }),
      coachAccess.premiumDepth
        ? query(
            `
            select amount_ml, logged_at
            from water_logs
            where user_id = $1
              and logged_at >= now() - interval '90 days'
            order by logged_at desc
            `,
            [req.user!.id]
          )
        : Promise.resolve({ rows: [] }),
      coachAccess.premiumDepth
        ? query(
            `
            select weight_kg, logged_at
            from weight_logs
            where user_id = $1
              and logged_at >= now() - interval '90 days'
            order by logged_at desc
            `,
            [req.user!.id]
          )
        : Promise.resolve({ rows: [] }),
      coachAccess.premiumDepth
        ? query(
            `
            select completed, logged_at
            from habit_logs
            where user_id = $1
              and logged_at >= now() - interval '90 days'
            order by logged_at desc
            `,
            [req.user!.id]
          )
        : Promise.resolve({ rows: [] }),
      coachAccess.premiumDepth
        ? query(
            `
            select metadata, created_at
            from analytics_events
            where user_id = $1
              and event_name = 'burn_log'
              and created_at >= now() - interval '90 days'
            order by created_at desc
            `,
            [req.user!.id]
          )
        : Promise.resolve({ rows: [] }),
      resolveNutritionTargets(req.user!.id)
    ]);
    const foodWindow = summarizeFoodRows(foodWindowResult.rows, timezoneOffsetMinutes);
    const waterWindow = summarizeWaterRows(waterWindowResult.rows, timezoneOffsetMinutes);
    const weightWindow = summarizeWeightRows(weightWindowResult.rows);
    const habitsWindow = summarizeHabitRows(habitWindowResult.rows, timezoneOffsetMinutes);
    const longTermJourney = coachAccess.premiumDepth
      ? summarizeLongTermSignals({
          foodRows: longTermFoodResult.rows,
          waterRows: longTermWaterResult.rows,
          weightRows: longTermWeightResult.rows,
          burnRows: longTermBurnResult.rows,
          habitRows: longTermHabitResult.rows,
          timezoneOffsetMinutes
        })
      : null;

    const workoutMemory = buildWorkoutMemorySummary(recentBurnResult.rows, {
      currentMomentum: Number(momentumResult.rows[0]?.score ?? 0) || null,
      timezoneOffsetMinutes
    });
    const burnWindow = {
      workouts: burnWindowResult.rows.length,
      latestWorkoutAt: burnWindowResult.rows[0]?.created_at ?? null,
      completedToday: burnWindowResult.rows.some((row) => localDateKeyAtOffset(String(row.created_at ?? ""), timezoneOffsetMinutes) === localDateKeyDaysAgo(0, timezoneOffsetMinutes)),
      completedYesterday: burnWindowResult.rows.some((row) => localDateKeyAtOffset(String(row.created_at ?? ""), timezoneOffsetMinutes) === localDateKeyDaysAgo(1, timezoneOffsetMinutes))
    };
    const latestWeeklyReport = !isIosFreeEdition() && weeklyReportResult.rows[0]
      ? {
          summary: String(weeklyReportResult.rows[0].summary ?? ""),
          complianceScore: asNumber(weeklyReportResult.rows[0].compliance_score),
          weekStart: weeklyReportResult.rows[0].week_start,
          weekEnd: weeklyReportResult.rows[0].week_end
        }
      : null;
    const trustedBodyScans = isIosFreeEdition() ? [] : getTrustedBodyCompositionHistory(bodyScanHistoryResult.rows.map((row) => bodyCompositionScanFromDb(row))).confirmedHistory;
    const bodyScanSummary = buildBodyCompositionSummary(trustedBodyScans);
    const bodyScanHistory = trustedBodyScans.map((scan) => ({
      scanDate: scan.scanDate,
      weightKg: scan.weightKg ?? null,
      bodyFatPercent: scan.bodyFatPercent ?? null,
      skeletalMuscleMassKg: scan.skeletalMuscleMassKg ?? scan.muscleMassKg ?? null,
      visceralFat: scan.visceralFat ?? null,
      bmrKcal: scan.bmrKcal ?? null
    }));
    const dataConfidence = summarizeDataConfidence({
      foodRows: foodWindowResult.rows,
      waterRows: waterWindowResult.rows,
      weightRows: weightWindowResult.rows,
      burnRows: burnWindowResult.rows,
      habitRows: habitWindowResult.rows,
      bodyScanHistory,
      timezoneOffsetMinutes
    });
    const promptContext = JSON.stringify({
      coachAccess: {
        tier: coachAccess.tier,
        analysisDepth: coachAccess.premiumDepth ? "complete_journey" : "recent_history_only",
        askZoeDailyLimit: coachAccess.dailyAskZoeLimit,
        askZoeDailyRemaining: coachAccess.dailyAskZoeRemaining
      },
      profile: contextResult.rows[0] ?? {},
      nutritionTargets: resolvedNutritionTargets,
      recentFoodLogs: recentFoodResult.rows,
      recentWorkouts: recentBurnResult.rows,
      workoutMemory,
      athleteMode: isIosFreeEdition() ? null : athleteResult.rows[0] ?? null,
      latestBodyScan: bodyScanSummary.latestScan,
      bodyScanEvidence: {
        historyCount: bodyScanSummary.scanCount,
        status: bodyScanSummary.comparison.status,
        headline: bodyScanSummary.comparison.headline,
        reason: bodyScanSummary.comparison.reason,
        metrics: bodyScanSummary.comparison.metrics.map((metric) => ({
          metric: metric.metric,
          evidenceStatus: metric.evidenceStatus,
          signal: metric.signal,
          message: metric.message
        }))
      },
      recentAnalysisWindow: {
        windowDays: analysisWindowDays,
        dataConfidence,
        weightTrend: weightWindow,
        food: foodWindow,
        water: waterWindow,
        habits: habitsWindow,
        workouts: burnWindow,
        momentum: momentumResult.rows[0] ?? null,
        latestWeeklyReport,
        latestRecognition: recognitionResult.rows[0]
          ? {
              message: String(recognitionResult.rows[0].message ?? ""),
              signal: String(recognitionResult.rows[0].signal ?? ""),
              createdAt: recognitionResult.rows[0].created_at
            }
          : null
      },
      longTermJourney,
      recentConversation: recentMessagesResult.rows.reverse(),
      healthSync: healthSyncSummary
        ? {
            todaySteps: healthSyncSummary.todaySteps,
            averageSteps7d: healthSyncSummary.averageSteps7d,
            todayActiveCalories: healthSyncSummary.todayActiveCalories,
            workoutsThisWeek: healthSyncSummary.workoutsThisWeek,
            workoutCompletedToday: healthSyncSummary.workoutCompletedToday,
            lastSyncedAt: healthSyncSummary.lastSyncedAt
          }
        : null
    });
    const reply = await createCoachZoeReply(message, promptContext, mode);
    await logAiUsage({
      userId: req.user!.id,
      gymId: req.user!.gymId,
      eventType: "ai_chat_message",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "success",
      inputUnits: message.length + promptContext.length,
      outputUnits: reply.length,
      metadata: {
        mode,
        coachTier: coachAccess.tier,
        analysisWindowDays,
        premiumDepth: coachAccess.premiumDepth
      }
    });

    await query("insert into ai_chat_messages (user_id, role, message) values ($1, 'user', $2), ($1, 'assistant', $3)", [
      req.user!.id,
      message,
      reply
    ]);

    res.json({ reply });
    });
  } catch (error) {
    next(error);
  }
});

const todayPrioritySchema = z.object({
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

aiRouter.post("/ai/today-priority", requireAuth, todayPriorityRateLimit, async (req, res, next) => {
  const requestStartedAt = Date.now();
  try {
    const { timezoneOffsetMinutes } = todayPrioritySchema.parse(req.body ?? {});
    const { context, facts } = await loadTodayPriorityFacts(req.user!.id, timezoneOffsetMinutes);
    const localDay = context.localDate;
    const deterministicPriority = deterministicTodayPriority(facts);
    const resolveLegacyPriority = async () => {
      try {
        const decision = await resolveDailyCoachingDecision({
          userId: req.user!.id,
          localDate: localDay,
          timezoneOffsetMinutes,
          expiresAt: context.dayEndUtc.toISOString(),
          facts,
          allowAiRefinement: true,
          legacyPriorityKey: deterministicPriority.key
        }, {
          refine: refineLegacyTodayPriority,
          aiProvider: env.AI_PROVIDER,
          aiModel: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
          promptVersion: TODAY_PRIORITY_LEGACY_PROMPT_VERSION,
          preserveRefinedPresentation: true
        });
        if (decision.aiAttempted && !decision.cacheHit) {
          void logAiUsage({
            userId: req.user!.id,
            gymId: req.user!.gymId,
            eventType: "today_priority_analysis",
            provider: env.AI_PROVIDER,
            model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
            status: decision.decisionSource === "ai" ? "success" : "fallback",
            inputUnits: JSON.stringify(facts).length,
            outputUnits: decision.priority.title.length + decision.priority.reason.length,
            metadata: {
              selectedKey: decision.priority.key,
              engine: "legacy",
              cacheHit: false,
              refinementStatus: decision.refinementStatus,
              promptVersion: TODAY_PRIORITY_LEGACY_PROMPT_VERSION
            }
          }).catch(() => undefined);
        }
        return { priority: decision.priority, source: decision.responseSource };
      } catch (error) {
        dailyCoachingTelemetry("legacy_fallback", {
          rolloutMode: "legacy",
          correlation: dailyCoachingCorrelation(req.user!.id),
          ...safeDailyCoachingError(error)
        }, "warn");
        return { priority: deterministicPriority, source: "rules" as const };
      }
    };

    const rolloutMode = dailyCoachingRolloutMode({
      enabledForAll: env.DAILY_COACHING_DECISION_V1,
      shadowEnabled: env.DAILY_COACHING_DECISION_SHADOW,
      ownerPilotEnabled: env.DAILY_COACHING_DECISION_OWNER_PILOT,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    const unifiedDecisionActive = rolloutMode === "active";
    const shadowActive = rolloutMode === "shadow";

    if (unifiedDecisionActive) {
      try {
        const decision = await resolveDailyCoachingDecision({
          userId: req.user!.id,
          localDate: localDay,
          timezoneOffsetMinutes,
          expiresAt: context.dayEndUtc.toISOString(),
          facts,
          allowAiRefinement: true,
          legacyPriorityKey: deterministicPriority.key
        }, {
          refine: refineTodayPriority,
          aiProvider: env.AI_PROVIDER,
          aiModel: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
          promptVersion: TODAY_PRIORITY_PROMPT_VERSION
        });

        if (decision.aiAttempted && !decision.cacheHit) {
          void logAiUsage({
            userId: req.user!.id,
            gymId: req.user!.gymId,
            eventType: "today_priority_analysis",
            provider: env.AI_PROVIDER,
            model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
            status: decision.decisionSource === "ai" ? "success" : "fallback",
            inputUnits: JSON.stringify(facts).length,
            outputUnits: decision.priority.title.length + decision.priority.reason.length,
            metadata: {
              selectedKey: decision.priority.key,
              engine: decision.engineVersion,
              cacheHit: false,
              refinementStatus: decision.refinementStatus,
              promptVersion: TODAY_PRIORITY_PROMPT_VERSION
            }
          }).catch(() => undefined);
        }

        dailyCoachingTelemetry("decision_resolved", {
          rolloutMode,
          correlation: dailyCoachingCorrelation(req.user!.id),
          decisionSource: decision.decisionSource,
          responseSource: decision.responseSource,
          selectedKey: decision.priority.key,
          cacheHit: decision.cacheHit,
          aiAttempted: decision.aiAttempted,
          refinementStatus: decision.refinementStatus,
          resolutionDurationMs: decision.resolutionDurationMs,
          requestDurationMs: Date.now() - requestStartedAt,
          engineVersion: decision.engineVersion
        });

        return res.json({
          priority: decision.priority,
          source: decision.responseSource,
          decision: {
            id: decision.id,
            insight: decision.insight,
            engineVersion: decision.engineVersion,
            cacheHit: decision.cacheHit,
            active: true
          }
        });
      } catch (error) {
        dailyCoachingTelemetry("active_fallback", {
          rolloutMode,
          correlation: dailyCoachingCorrelation(req.user!.id),
          requestDurationMs: Date.now() - requestStartedAt,
          ...safeDailyCoachingError(error)
        }, "error");
        return res.json({ priority: deterministicPriority, source: "rules" });
      }
    }

    const legacy = await resolveLegacyPriority();
    if (shadowActive) {
      void resolveDailyCoachingDecision({
        userId: req.user!.id,
        localDate: localDay,
        timezoneOffsetMinutes,
        expiresAt: context.dayEndUtc.toISOString(),
        facts,
        allowAiRefinement: false,
        legacyPriorityKey: legacy.priority.key
      }).then((decision) => {
        dailyCoachingTelemetry("shadow_decision_recorded", {
          rolloutMode,
          correlation: dailyCoachingCorrelation(req.user!.id),
          decisionSource: decision.decisionSource,
          selectedKey: decision.priority.key,
          legacyKey: legacy.priority.key,
          legacyMatches: decision.priority.key === legacy.priority.key,
          cacheHit: decision.cacheHit,
          resolutionDurationMs: decision.resolutionDurationMs,
          requestDurationMs: Date.now() - requestStartedAt,
          engineVersion: decision.engineVersion
        });
      }).catch((error) => {
        dailyCoachingTelemetry("shadow_persistence_failed", {
          rolloutMode,
          correlation: dailyCoachingCorrelation(req.user!.id),
          requestDurationMs: Date.now() - requestStartedAt,
          ...safeDailyCoachingError(error)
        }, "warn");
      });
    }

    return res.json(legacy);
  } catch (error) {
    next(error);
  }
});

const workoutCaptureSchema = z.object({
  text: z.string().trim().min(2).max(5_000),
  sourceMode: z.enum(["text", "dictation"]).default("text")
});

aiRouter.post("/ai/burn-estimate", requireAuth, requireAiConsent, requireActivePlan("premium"), aiRateLimit, async (req, res, next) => {
  try {
    const text = z.string().trim().min(2).max(500).parse(req.body.text);
    const estimate = await estimateBurnFromText(text, req.user!.isPlatformOwner);
    if (!estimate) return res.status(422).json({ error: "Enter one activity and its duration in minutes to estimate calories." });
    res.json({ estimate });
  } catch (error) {
    next(error);
  }
});

aiRouter.post("/ai/workout-capture", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    const access = await getWorkoutCaptureAccess({
      featureEnabled: env.WORKOUT_CAPTURE_V1,
      userId: req.user!.id,
      primaryRole: req.user!.primaryRole,
      roles: req.user!.roles,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    if (!access.enabled) {
      return res.json({ enabled: false, draft: null, allowance: null });
    }
    if (!access.canCapture) {
      return res.status(429).json({
        error: "You've used your three free Detailed Workouts in the last seven days. Quick Activity is still unlimited, or upgrade for unlimited Detailed Workouts.",
        code: "WORKOUT_CAPTURE_LIMIT_REACHED",
        allowance: access.allowance
      });
    }

    const input = workoutCaptureSchema.parse(req.body);
    const recent = await query<{ metadata: Record<string, unknown> | null }>(
      `
      select metadata
      from analytics_events
      where user_id = $1
        and event_name = 'burn_log'
        and jsonb_typeof(metadata->'exercises') = 'array'
      order by created_at desc
      limit 10
      `,
      [req.user!.id]
    );
    const recentExerciseNames = recent.rows.flatMap((row) => {
      const exercises = Array.isArray(row.metadata?.exercises) ? row.metadata.exercises : [];
      return exercises
        .map((exercise) => exercise && typeof exercise === "object" ? String((exercise as Record<string, unknown>).name ?? "").trim() : "")
        .filter(Boolean);
    });
    const draft = await createWorkoutCaptureDraft({
      text: input.text,
      sourceMode: input.sourceMode,
      recentExerciseNames: [...new Set(recentExerciseNames)].slice(0, 30),
      userId: req.user!.id,
      gymId: req.user!.gymId
    });

    res.json({ enabled: true, draft, allowance: access.allowance });
  } catch (error) {
    next(error);
  }
});

function canReadBeginnerProgramme(user: AuthUser) {
  return env.ZOE_BEGINNER_PROGRAMME_SCHEMA && user.isPlatformOwner === true || canReadAdaptiveProgramme(user.id);
}

function beginnerProgrammePilotAvailable(user: AuthUser) {
  return adaptiveProgrammeAvailable(user.id, user.isPlatformOwner) || env.ZOE_BEGINNER_PROGRAMME_SCHEMA && user.isPlatformOwner === true
    && env.ZOE_BEGINNER_PROGRAMME_OWNER_PILOT && env.AI_PROVIDER === "gemini";
}

async function assertNoAssignedTrainerWorkout(userId: string) {
  const assigned = await query(`select 1 from trainer_homework_assignments
    where client_id=$1 and status='assigned'
      and due_date >= current_date limit 1`, [userId]);
  if (assigned.rows.length) throw Object.assign(new Error("Your trainer's assigned workout takes priority. Complete it before starting a Zoe routine session."), { status: 409 });
}

aiRouter.get("/ai/workout/programme", requireAuth, async (req, res, next) => {
  try {
    if (!canReadBeginnerProgramme(req.user!)) return res.json({ available: false, programme: null });
    const programme = await getBeginnerProgramme(req.user!.id);
    return res.json({
      available: programme?.adaptive ? adaptiveProgrammeAvailable(req.user!.id, req.user!.isPlatformOwner) : beginnerProgrammePilotAvailable(req.user!),
      programme,
      ...(adaptiveProgrammeAvailable(req.user!.id, req.user!.isPlatformOwner) ? { adaptiveAvailable: true } : {})
    });
  } catch (error) { next(error); }
});

const adaptiveProgrammeSetupSchema = z.object({
  sessionsPerWeek: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  goal: z.enum(["fat_loss", "muscle_gain", "strength", "general_fitness"]),
  timeAvailable: z.enum(["20", "30", "45", "60"]),
  equipment: z.enum(["Full Gym", "Dumbbells at Gym"]),
  experience: z.enum(["new", "comfortable"]),
  ownerExerciseEquipment: ownerEquipmentSchema.optional()
}).strict();

aiRouter.post("/ai/workout/programme", requireAuth, todayPriorityRateLimit, (req, res, next) => {
  if (!req.body?.setup || !adaptiveProgrammeAvailable(req.user!.id, req.user!.isPlatformOwner)) return next();
  return aiRateLimit(req, res, error => error ? next(error) : requireAiConsent(req, res, next));
}, async (req, res, next) => {
  try {
    const user = req.user!;
    if (!beginnerProgrammePilotAvailable(user)) return res.status(403).json({ error: "This routine is available only in the owner's preview." });
    const { action, setup } = z.object({
      action: z.enum(["start", "pause", "resume", "leave"]), setup: adaptiveProgrammeSetupSchema.optional()
    }).strict().parse(req.body);
    if (setup?.ownerExerciseEquipment !== undefined && user.isPlatformOwner !== true && !isIosZoeLibraryEdition()) {
      return res.status(403).json({ error: "The expanded exercise library is unavailable in this version." });
    }
    if (setup && (action !== "start" || !adaptiveProgrammeAvailable(user.id, user.isPlatformOwner))) {
      return res.status(403).json({ error: "This programme is available only to invited pilot members." });
    }
    if (action === "start" || action === "resume") await assertNoAssignedTrainerWorkout(user.id);
    if (setup) return res.json({ available: true, adaptiveAvailable: true, programme: await startAdaptiveProgramme(user.id, user.gymId ?? null, setup) });
    if (action === "start" && !user.isPlatformOwner) {
      return res.status(400).json({ error: "Choose your programme goal and training days first." });
    }
    return res.json({ available: true, programme: await setBeginnerProgrammeStatus(user.id, action) });
  } catch (error) { next(error); }
});

aiRouter.get("/ai/workout/today", requireAuth, async (req, res, next) => {
  try {
    if (canReadBeginnerProgramme(req.user!)) {
      const offset = z.coerce.number().int().min(-840).max(840).default(0).parse(req.query.timezoneOffsetMinutes);
      const saved = await getBeginnerProgrammeWorkout(req.user!.id, new Date(), offset);
      if (adaptiveProgrammeAvailable(req.user!.id, req.user!.isPlatformOwner)) {
        const programme = await getBeginnerProgramme(req.user!.id);
        return res.json({
          dailyWorkout: saved ?? (await usesIosDailyWorkout(req.user!.id) ? await getIosDailyWorkout(req.user!.id) : null),
          ...(programme?.adaptive && programme.status === "active" ? { adaptiveProgramme: programme.adaptive }
            : !programme || programme.status === "ended" ? { adaptiveProgramme: null } : {})
        });
      }
      if (saved) return res.json({ dailyWorkout: saved });
    }
    res.json({ dailyWorkout: await usesIosDailyWorkout(req.user!.id) ? await getIosDailyWorkout(req.user!.id) : null });
  } catch (error) { next(error); }
});

aiRouter.post("/ai/workout/dismiss", requireAuth, todayPriorityRateLimit, async (req, res, next) => {
  try {
    const { workoutCompletionKey } = z.object({ workoutCompletionKey: z.string().uuid() }).parse(req.body);
    if (canReadBeginnerProgramme(req.user!) && await getBeginnerProgrammeWorkoutForCompletion(req.user!.id, workoutCompletionKey)) {
      return res.json(await dismissBeginnerProgrammeWorkout(req.user!.id, workoutCompletionKey));
    }
    if (await usesIosDailyWorkout(req.user!.id)) {
      return res.json(await dismissIosDailyWorkout(req.user!.id, workoutCompletionKey));
    }
    const result = await query(`update analytics_events e
      set metadata = e.metadata || jsonb_build_object('dismissedAt', now())
      where e.user_id = $1 and e.event_name = 'zoe_workout_plan_generated'
        and e.metadata->>'workoutCompletionKey' = $2
        and not exists (select 1 from analytics_events b where b.user_id = $1
          and b.event_name = 'burn_log' and b.metadata->>'workoutCompletionKey' = $2)
      returning e.id`, [req.user!.id, workoutCompletionKey]);
    if (!result.rowCount) return res.status(404).json({ error: "This workout is no longer available to dismiss." });
    return res.json({ dismissed: true });
  } catch (error) { next(error); }
});

aiRouter.post("/ai/workout/today/swap", requireAuth, todayPriorityRateLimit, async (req, res, next) => {
  try {
    // A saved V2 workout must remain swappable even if the rollout is turned
    // off after it was generated. The service checks ownership and V2 status.
    const programmeReadable = canReadBeginnerProgramme(req.user!);
    const dailyLimited = await usesIosDailyWorkout(req.user!.id);
    if (!programmeReadable && !dailyLimited) {
      return res.status(404).json({ error: "Not found" });
    }
    const input = z.object({
      workoutCompletionKey: z.string().uuid(),
      exerciseIndex: z.number().int().min(0).max(7)
    }).parse(req.body);
    if (programmeReadable && await getBeginnerProgrammeWorkoutForCompletion(req.user!.id, input.workoutCompletionKey)) {
      return res.json({ dailyWorkout: await swapBeginnerProgrammeWorkoutExercise(req.user!.id, input.workoutCompletionKey, input.exerciseIndex) });
    }
    if (!dailyLimited) return res.status(404).json({ error: "Not found" });
    return res.json({ dailyWorkout: await swapIosDailyWorkoutExercise(req.user!.id, input.workoutCompletionKey, input.exerciseIndex) });
  } catch (error) { next(error); }
});

aiRouter.get("/ai/workout/visual-access", requireAuth, async (req, res) => {
  const exerciseLibraryEnabled = isIosZoeLibraryEdition();
  const workoutV2 = workoutEngineV2Enabled({
    globallyEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2 || exerciseLibraryEnabled,
    ownerPilotEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2_OWNER_PILOT,
    isPlatformOwner: req.user!.isPlatformOwner,
    provider: env.AI_PROVIDER
  });
  res.json({
    beginnerProgrammePilotEnabled: beginnerProgrammePilotAvailable(req.user!),
    ...(canReadAdaptiveProgramme(req.user!.id, req.user!.isPlatformOwner) ? { canReadAdaptiveProgramme: true } : {}),
    ...(exerciseLibraryEnabled ? { exerciseLibraryEnabled: true } : {}),
    enabled: hasExerciseVisualAccess(req.user!),
    planLoggingPilotEnabled: workoutV2,
    workoutEngineV2Enabled: workoutV2
  });
});

aiRouter.post("/ai/workout/visual-event", requireAuth, todayPriorityRateLimit, async (req, res, next) => {
  try {
    if (!hasExerciseVisualAccess(req.user!)) return res.status(404).json({ error: "Not found" });
    const { eventType, registryId } = visualEventSchema.parse(req.body);
    if (!await recordVisualUiEvent(eventType, registryId)) return res.status(400).json({ error: "Unknown exercise visual" });
    return res.json({ recorded: true });
  } catch (error) { next(error); }
});

aiRouter.post("/ai/workout", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    const input = workoutPlannerSchema.parse(req.body);
    const ownerExercisePilot = input.ownerExercisePilot;
    const exerciseLibraryEnabled = isIosZoeLibraryEdition();
    if (ownerExercisePilot && req.user!.isPlatformOwner !== true && !exerciseLibraryEnabled) {
      return res.status(403).json({ error: "The expanded exercise library is unavailable in this version." });
    }
    const dailyLimited = await usesIosDailyWorkout(req.user!.id);
    if (canReadBeginnerProgramme(req.user!)) {
      const savedProgrammeWorkout = await getBeginnerProgrammeWorkout(req.user!.id, new Date(), input.timezoneOffsetMinutes);
      if (savedProgrammeWorkout && !savedProgrammeWorkout.completed && !savedProgrammeWorkout.dismissed && input.programmeMode === "one_off") {
        return res.status(409).json({ error: "Finish or dismiss your current routine workout before creating a one-off session." });
      }
      if (savedProgrammeWorkout && (dailyLimited || !savedProgrammeWorkout.completed && !savedProgrammeWorkout.dismissed)) {
        return res.json({ workout: savedProgrammeWorkout.workout, dailyWorkout: savedProgrammeWorkout });
      }
    }
    const programme = beginnerProgrammePilotAvailable(req.user!) && input.programmeMode !== "one_off"
      ? await getBeginnerProgramme(req.user!.id) : null;
    const routine = programme?.status === "active" && (!programme.adaptive || adaptiveProgrammeAvailable(req.user!.id, req.user!.isPlatformOwner));
    const workoutV2 = routine || workoutEngineV2Enabled({ globallyEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2 || exerciseLibraryEnabled, ownerPilotEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2_OWNER_PILOT || Boolean(ownerExercisePilot), isPlatformOwner: req.user!.isPlatformOwner, provider: env.AI_PROVIDER });
    if (ownerExercisePilot && !workoutV2) return res.status(503).json({ error: "The expanded exercise library is unavailable right now." });
    const generate = async (programmeContext?: BeginnerProgrammeSummary) => {
      const [coachAccess, profileResult, latestWeightResult, recentFoodResult, recentBurnResult, recentPlanResult, athleteResult, bodyScanResult, recentMessagesResult, healthSyncSummary, momentumResult] =
        await Promise.all([
          getCoachZoeAccess(req.user!.id, input.timezoneOffsetMinutes),
          query(
            `
            select goal_type, starting_weight_kg, target_weight_kg, activity_level, age_years, gender, height_cm
            from users
            where id = $1
            `,
            [req.user!.id]
          ),
          query(
            `
            select weight_kg, logged_at
            from weight_logs
            where user_id = $1
            order by logged_at desc
            limit 1
            `,
            [req.user!.id]
          ),
          query(
            `
            select count(*)::int as logs_7d,
              count(distinct logged_at::date)::int as food_days_7d,
              coalesce(round(avg(protein_g)::numeric, 1), 0) as avg_protein_g,
              max(logged_at) as latest_food_at
            from food_logs
            where user_id = $1
              and logged_at >= now() - interval '7 days'
            `,
            [req.user!.id]
          ),
          query(
            `
            select metadata, created_at
            from analytics_events
            where user_id = $1
              and event_name = 'burn_log'
            order by created_at desc
            limit $2
            `,
            [req.user!.id, workoutV2 ? 30 : 5]
          ),
          workoutV2 ? query(
            `
            select metadata, created_at from (
              select metadata, created_at
              from analytics_events
              where user_id = $1 and event_name = 'zoe_workout_plan_generated'
                and not (metadata ? 'dismissedAt')
                and created_at >= now() - interval '30 days'
              union all
              select jsonb_build_object('exercises', workout->'exercises', 'evidenceType', 'planned') as metadata,
                created_at
              from ios_daily_workouts
              where user_id = $1 and created_at >= now() - interval '30 days'
            ) planned_workouts
            order by created_at desc
            limit 20
            `,
            [req.user!.id]
          ) : Promise.resolve({ rows: [] }),
          query(
            `
            select enabled, sport, division, competition_name, competition_date, goal_weight_kg
            from athlete_profiles
            where user_id = $1
            `,
            [req.user!.id]
          ),
          query(
            `
            select *
            from body_composition_scans
            where user_id = $1
              and user_confirmed = true
              and experience_scope = 'athlete'
            order by scan_date desc, created_at desc
            limit 20
            `,
            [req.user!.id]
          ),
          query(
            `
            select role, message
            from ai_chat_messages
            where user_id = $1
            order by created_at desc
            limit 4
            `,
            [req.user!.id]
          ),
          getHealthSyncSummary(req.user!.id),
          query(
            `
            select score
            from compliance_scores
            where user_id = $1
            order by calculated_for_date desc
            limit 1
            `,
            [req.user!.id]
          )
        ]);
      const workoutMemory = buildWorkoutMemorySummary(recentBurnResult.rows, {
        currentMomentum: Number(momentumResult.rows[0]?.score ?? 0) || null,
        timezoneOffsetMinutes: input.timezoneOffsetMinutes
      });
      const latestTrustedBodyScan = isIosFreeEdition() ? null : getTrustedBodyCompositionHistory(bodyScanResult.rows.map((row) => bodyCompositionScanFromDb(row))).latestConfirmedScan;
      const workoutBodyScan = latestTrustedBodyScan
        ? {
            scan_date: latestTrustedBodyScan.scanDate,
            weight_kg: latestTrustedBodyScan.weightKg ?? null,
            body_fat_percent: latestTrustedBodyScan.bodyFatPercent ?? null,
            skeletal_muscle_mass_kg: latestTrustedBodyScan.skeletalMuscleMassKg ?? latestTrustedBodyScan.muscleMassKg ?? null,
            visceral_fat: latestTrustedBodyScan.visceralFat ?? null,
            bmr_kcal: latestTrustedBodyScan.bmrKcal ?? null
          }
        : null;

      const plannerContext = buildWorkoutPlannerContext({
          coachAccess,
          profile: profileResult.rows[0] ?? null,
          latestWeightKg: latestWeightResult.rows[0]?.weight_kg ? Number(latestWeightResult.rows[0].weight_kg) : null,
          recentFoodConsistency: recentFoodResult.rows[0] ?? null,
          recentWorkouts: recentBurnResult.rows,
          workoutMemory,
          athleteMode: isIosFreeEdition() ? null : athleteResult.rows[0] ?? null,
          latestBodyScan: workoutBodyScan,
          recentCoachZoeContext: recentMessagesResult.rows.reverse(),
          healthSync: !isIosFreeEdition() && healthSyncSummary
            ? {
                todaySteps: healthSyncSummary.todaySteps,
                averageSteps7d: healthSyncSummary.averageSteps7d,
                todayActiveCalories: healthSyncSummary.todayActiveCalories,
                workoutsThisWeek: healthSyncSummary.workoutsThisWeek,
                workoutCompletedToday: healthSyncSummary.workoutCompletedToday,
                lastSyncedAt: healthSyncSummary.lastSyncedAt
              }
            : null,
          request: {
            location: input.location,
            timeAvailable: input.timeAvailable,
            goal: input.goal,
            equipment: input.equipment
          },
          timezoneOffsetMinutes: input.timezoneOffsetMinutes
        });
      const blueprint = workoutV2 ? buildWorkoutBlueprint({
        goal: input.goal,
        location: input.location,
        equipment: input.equipment,
        timeAvailable: input.timeAvailable,
        recentWorkouts: [...recentBurnResult.rows, ...recentPlanResult.rows].sort((a, b) =>
          Date.parse(String(b.created_at ?? "")) - Date.parse(String(a.created_at ?? ""))),
        timezoneOffsetMinutes: input.timezoneOffsetMinutes,
        conservative: plannerContext.personalization.coachingProfiles.volumeProfile === "conservative",
        completedWorkoutToday: healthSyncSummary?.workoutCompletedToday === true && !isIosFreeEdition(),
        ownerExercisePilot,
        ...(programmeContext ? { beginnerProgramme: programmeContext } : {})
      }) : null;
      // The V2 prompt replaces broad context with the facts used for planning. It is
      // smaller than the legacy prompt and still makes only one Gemini request.
      const promptContext = JSON.stringify(blueprint ? {
        profile: {
          goal: plannerContext.profile.goalType,
          activityLevel: plannerContext.profile.activityLevel,
          ageYears: plannerContext.profile.ageYears
        },
        trainingProfile: plannerContext.personalization.coachingProfiles,
        recentWorkouts: blueprint.history.slice(0, 4).map(session => ({
          date: session.date,
          exercises: session.names.slice(0, 6),
          effort: session.effort,
          evidence: session.evidence
        })),
        workoutMemory: {
          recommendation: workoutMemory.recommendation,
          latestVerifiedProgression: workoutMemory.latestVerifiedProgression
        },
        ...(programmeContext ? { beginnerProgramme: {
          sessionNumber: programmeContext.nextSessionNumber, sessionKind: programmeContext.nextSessionKind,
          stage: programmeContext.stage, note: programmeContext.note
        } } : {}),
        prescribedSession: { focus: blueprint.focus, estimatedDurationMinutes: blueprint.estimatedDurationMinutes,
          whyToday: blueprint.whyToday, exercises: blueprint.exercises.map(exercise => ({
          name: exercise.name, sets: exercise.sets, reps: exercise.reps, duration: exercise.duration, rest: exercise.rest
        })) }
      } : plannerContext);

      const workout = await createCoachWorkoutPlan({
        location: input.location,
        timeAvailable: input.timeAvailable,
        goal: input.goal,
        equipment: input.equipment,
        context: promptContext
      }, { requireAiSuccess: isIosNativeEdition(), preferReviewedVisualNames: hasExerciseVisualAccess(req.user!), blueprint: blueprint ?? undefined });
      if (programmeContext && blueprint) {
        const resistance = new Set(["squat", "hinge", "push", "pull", "single_leg"]);
        const eligibleCatalog = [...V2_WORKOUT_CATALOG, ...ownerExerciseOptions(input.equipment, input.location, ownerExercisePilot)];
        const coreExerciseIndexes = workout.exercises.flatMap((exercise, index) => {
          const item = eligibleCatalog.find(candidate => candidate.name === exercise.name);
          return item && resistance.has(item.pattern) ? [index] : [];
        }).slice(0, 3);
        workout.beginnerProgramme = {
          programmeId: programmeContext.id, sessionNumber: programmeContext.nextSessionNumber,
          sessionKind: programmeContext.nextSessionKind, stage: programmeContext.stage,
          stageLabel: programmeContext.stageLabel, note: blueprint.whyToday,
          coreExerciseIndexes, supplementary: /recovery|mobility/i.test(blueprint.focus) || coreExerciseIndexes.length === 0
        };
      }

      const planCompletionKey = workoutV2 && !dailyLimited && !programmeContext ? randomUUID() : null;
      // Web plans have no daily-workout row. Save the names so a second request
      // can rotate them without mistaking a planned workout for a completed one.
      if (workoutV2 && !dailyLimited && !programmeContext) await query(
        `insert into analytics_events (user_id, gym_id, event_name, metadata)
         values ($1, $2, 'zoe_workout_plan_generated', $3)`,
        [req.user!.id, req.user!.gymId ?? null, {
          evidenceType: "planned",
          exercises: workout.exercises.map(exercise => ({ name: exercise.name })),
          ...(planCompletionKey ? { workoutCompletionKey: planCompletionKey, workout } : {})
        }]
      );

      // Best effort: telemetry never blocks the workout response or changes generation.
      if (hasExerciseVisualAccess(req.user!)) void recordGeneratedWorkoutVisuals(workout).catch(() => undefined);

      if (!dailyLimited) await logAiUsage({
        userId: req.user!.id,
        gymId: req.user!.gymId,
        eventType: "ai_chat_message",
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        status: "success",
        inputUnits: JSON.stringify(input).length + promptContext.length,
        outputUnits: JSON.stringify(blueprint ? { ...workout, exercises: workout.exercises.map(({ alternatives, ...exercise }) => exercise) } : workout).length,
        metadata: { feature: "coach_zoe_workout_planner", mode: "workout", coachTier: coachAccess.tier, engineVersion: workout.experienceVersion ?? 1 }
      });

      return planCompletionKey ? { ...workout, planCompletionKey } : workout;
    };
    if (routine) {
      const pending = await getBeginnerProgrammeWorkout(req.user!.id, new Date(), input.timezoneOffsetMinutes);
      if (pending) return res.json({ workout: pending.workout, dailyWorkout: pending });
      // Joining never replaces an existing daily workout or increases its allowance.
      if (dailyLimited) {
        const existing = await getIosDailyWorkout(req.user!.id);
        if (existing) return res.json({ workout: existing.workout, dailyWorkout: existing });
      }
      await assertNoAssignedTrainerWorkout(req.user!.id);
      const dailyWorkout = await generateBeginnerProgrammeWorkout({
        userId: req.user!.id, gymId: req.user!.gymId,
        request: { location: input.location, timeAvailable: input.timeAvailable, goal: input.goal, equipment: input.equipment },
        timezoneOffsetMinutes: input.timezoneOffsetMinutes, generate, recordUsage: dailyLimited
      });
      return res.json({ workout: dailyWorkout.workout, dailyWorkout });
    }
    if (dailyLimited) {
      const dailyWorkout = await generateIosDailyWorkout({
        userId: req.user!.id, gymId: req.user!.gymId,
        request: { location: input.location, timeAvailable: input.timeAvailable, goal: input.goal, equipment: input.equipment },
        timezoneOffsetMinutes: input.timezoneOffsetMinutes, generate
      });
      return res.json({ workout: dailyWorkout.workout, dailyWorkout });
    }
    res.json({ workout: await generate() });
  } catch (error) {
    next(error);
  }
});
