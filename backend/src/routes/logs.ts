import { requireAiConsent } from "../middleware/aiConsent";
import { Router } from "express";
import { randomUUID } from "crypto";
import { z } from "zod";
import { query } from "../db/pool";
import { getBeginnerProgrammeWorkoutForCompletion, withBeginnerProgrammeCompletion } from "../services/beginnerProgrammeService";
import { canReadAdaptiveProgramme } from "../services/adaptiveProgrammeAccess";
import { isIosZoeLibraryEdition } from "../services/appEdition";
import { requireAuth } from "../middleware/auth";
import type { AuthUser } from "../middleware/auth";
import { requireActivePlan } from "../middleware/subscription";
import { usesIosDailyWorkout } from "../services/aiUsageService";
import { createReadUrl, deleteStoredObjects, uploadDataUrl } from "../integrations/s3";
import { estimateFoodFromImage, estimateFoodFromText } from "../integrations/openai";
import { FoodAiLimitError, getFoodAiAllowance } from "../services/aiUsageService";
import { AiWorkBusyError } from "../services/aiWorkLeaseService";
import { aiRateLimit, uploadRateLimit, workoutDebriefRateLimit } from "../middleware/rateLimits";
import { imageDataUrlSchema } from "../utils/images";
import { UnsafeOutboundUrlError, validatePublicHttpUrl } from "../utils/outboundUrl";
import { finishFoodAiReport, logFoodAiReport, timeFoodAiStage, timeFoodAiSyncStage } from "../services/foodAiPerformance";
import { createCoachPresenceForEvent } from "../services/coachPresenceService";
import { persistCompletedWorkout } from "../services/workoutCompletionService";
import { completeScheduledWorkout, recordNudgeAction } from "../services/smartNudgeService";
import { workoutEngineV2Enabled } from "../services/workoutPlanQualityService";
import { env } from "../config/env";
import { activityVolumeUnits, estimateWorkoutDurationMinutes, portionAdjustmentMagnitude } from "@ascend/shared";
import { isActivityVolume, resolveTrainingActivity } from "../services/trainingActivityCatalog";
import { getTraining3DWorkoutId, training3DAccess } from "../services/trainingWeek3DService";
import {
  isPortionAwareEstimate,
  parsePortionAwareEstimateForSave,
  portionAwareNutritionRollout
} from "../services/portionNutritionService";
import { getWorkoutCaptureAccess } from "../services/workoutCaptureAccess";
import {
  backfillWorkoutExerciseObservations,
  getWorkoutProgressionHistory,
  saveExerciseAlias
} from "../services/workoutProgressionV3Service";
import { savedWorkoutCaptureExerciseSchema } from "../schemas/workoutCaptureSchemas";
import { storageKeyBelongsToUser } from "../utils/storageOwnership";
import { generateWorkoutDebrief, getWorkoutDebrief, initializeWorkoutDebrief } from "../services/workoutDebriefService";
import {
  getWorkoutDebriefAccess,
  reserveWorkoutDebriefGeneration,
  workoutDebriefIdentity
} from "../services/workoutDebriefAccessService";

export const logsRouter = Router();

const foodLogSchema = z.object({
  imageS3Key: z.string().optional(),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]).default("lunch"),
  description: z.string().optional(),
  estimatedFoodName: z.string().min(1),
  calories: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  aiEstimateRaw: z.unknown().optional(),
  portionAnalysis: z.unknown().optional(),
  wasEditedByUser: z.boolean().default(false),
  loggedAt: z.string().datetime().optional()
});

const foodLogQuerySchema = z.object({
  range: z.enum(["today", "7d", "30d", "all"]).default("all"),
  order: z.enum(["newest", "oldest"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(100).default(100),
  offset: z.coerce.number().int().min(0).default(0)
});

const logHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(100),
  offset: z.coerce.number().int().min(0).default(0)
});

const foodImageDataSchema = z.object({
  imageDataUrl: imageDataUrlSchema,
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

const foodTextEstimateSchema = z.object({
  description: z.string().trim().min(2).max(500),
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

const foodUrlEstimateSchema = z.object({
  imageUrl: z.string().url(),
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0)
});

const aiAllowanceQuerySchema = z.object({
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0)
});

const foodEstimateFailureCategories = new Set([
  "configuration", "timeout", "empty_response", "invalid_json", "no_food_detected",
  "service", "request_rejected", "network", "unknown", "busy"
]);
const optionalAllowanceLookupLimit = Math.max(1, Math.floor(env.DATABASE_POOL_MAX / 4));
let activeOptionalAllowanceLookups = 0;

function logFoodEstimateRouteFailure(route: string, stage: "analysis" | "allowance_refresh", error: unknown) {
  const category = error && typeof error === "object" && "category" in error &&
    typeof error.category === "string" && foodEstimateFailureCategories.has(error.category)
    ? error.category
    : "unexpected";
  // Keep production diagnostics useful without logging food descriptions, images or provider bodies.
  console.error("[food-ai-route]", { route, stage, category });
}

async function optionalFoodAiAllowance(userId: string, timezoneOffsetMinutes: number, route: string) {
  if (activeOptionalAllowanceLookups >= optionalAllowanceLookupLimit) {
    logFoodEstimateRouteFailure(route, "allowance_refresh", { category: "busy" });
    return undefined;
  }
  activeOptionalAllowanceLookups += 1;
  // Keep the slot until SQL actually settles, even if the HTTP response times out.
  // A stalled optional display lookup therefore cannot consume the whole main pool.
  const lookup = Promise.resolve().then(() => getFoodAiAllowance(userId, timezoneOffsetMinutes));
  void lookup.then(
    () => { activeOptionalAllowanceLookups -= 1; },
    () => { activeOptionalAllowanceLookups -= 1; }
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const allowance = await Promise.race([
      lookup,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 2_000);
      })
    ]);
    if (allowance === undefined) logFoodEstimateRouteFailure(route, "allowance_refresh", { category: "timeout" });
    return allowance;
  } catch (error) {
    // The allowance display is supplemental; the completed estimate is still valid.
    logFoodEstimateRouteFailure(route, "allowance_refresh", error);
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const photoUploadDataSchema = z.object({
  imageDataUrl: imageDataUrlSchema
});

function portionAwareNutritionEnabled(user: AuthUser) {
  return portionAwareNutritionRollout({
    globallyEnabled: env.PORTION_AWARE_NUTRITION_V1,
    ownerPilotEnabled: env.PORTION_AWARE_NUTRITION_OWNER_PILOT,
    isPlatformOwner: user.isPlatformOwner
  });
}

function recordPortionAnalytics(input: {
  userId: string;
  gymId?: string | null;
  eventName: "meal_photo_analysis_completed" | "photo_meal_saved";
  metadata: Record<string, unknown>;
}) {
  void query(
    "insert into analytics_events (user_id, gym_id, event_name, metadata) values ($1, $2, $3, $4)",
    [input.userId, input.gymId ?? null, input.eventName, input.metadata]
  ).catch(() => undefined);
}

function recordPortionAnalysisCompleted(user: AuthUser, estimate: Awaited<ReturnType<typeof estimateFoodFromImage>>) {
  if (!isPortionAwareEstimate(estimate)) return;
  recordPortionAnalytics({
    userId: user.id,
    gymId: user.gymId,
    eventName: "meal_photo_analysis_completed",
    metadata: {
      analysisVersion: estimate.analysisVersion,
      itemCount: estimate.items.length,
      recognitionConfidence: estimate.recognitionConfidence,
      portionConfidence: estimate.portionConfidence,
      portionFallback: estimate.portionFallback === true,
      nutritionSources: Array.from(new Set(estimate.items.map((item) => item.nutritionSource))),
      fallbackReasons: estimate.items.flatMap((item) => item.fallbackReason ? [item.fallbackReason] : [])
    }
  });
}

const weightLogSchema = z.object({
  weightKg: z.number().positive(),
  loggedAt: z.string().datetime().optional()
});

const waterLogSchema = z.object({
  amountMl: z.number().int().positive(),
  loggedAt: z.string().datetime().optional()
});

const burnLogSchema = z.object({
  scheduleId: z.string().uuid().optional(),
  activityType: z.string().min(2),
  activityVolume: z.object({ value: z.number().positive(), unit: z.enum(activityVolumeUnits) }).optional(),
  sports3D: z.boolean().optional(),
  durationMinutes: z.number().int().positive().optional(),
  caloriesBurned: z.number().int().nonnegative().optional(),
  loggedAt: z.string().datetime().optional()
}).refine(input => !input.activityVolume || isActivityVolume(input.activityVolume, input.activityType), "Check the activity distance or lap count.")
  .refine(input => input.durationMinutes !== undefined ? input.caloriesBurned !== undefined || (input.sports3D && !!resolveTrainingActivity(input.activityType))
    : input.activityVolume !== undefined && input.caloriesBurned === undefined, "Provide a duration and calories, or the distance or lap count alone.");

const completedWorkoutSchema = z.object({
  workoutCompletionKey: z.string().uuid(),
  workoutTitle: z.string().trim().min(2).max(120),
  workoutType: z.string().trim().min(2).max(80),
  workoutDifficulty: z.enum(["easy", "moderate", "challenging"]),
  durationMinutes: z.number().int().min(5).max(180),
  completedAt: z.string().datetime().optional(),
  exercises: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    sets: z.number().int().min(1).max(10).nullable().optional(),
    reps: z.string().trim().max(40).nullable().optional(),
    duration: z.string().trim().max(40).nullable().optional(),
    rest: z.string().trim().max(40).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional()
  })).min(1).max(20),
  healthProviderCaloriesBurned: z.number().int().positive().optional().nullable(),
  effortRating: z.enum(["too_easy", "about_right", "too_hard"]).optional(),
  completedExerciseIndexes: z.array(z.number().int().min(0).max(19)).min(1).max(20).optional(),
  actualDurationMinutes: z.number().int().min(1).max(180).optional(),
  observedExercises: z.array(z.object({
    exerciseIndex: z.number().int().min(0).max(19),
    sets: z.number().int().min(1).max(10).optional(),
    reps: z.string().trim().regex(/^\d{1,3}(?:\s*[,/]\s*\d{1,3})*$/).max(80).optional(),
    load: z.number().min(0).max(2_000).optional(),
    loadUnit: z.enum(["kg", "lb"]).optional(),
    durationMinutes: z.number().int().min(1).max(180).optional(),
    durationSeconds: z.number().int().min(1).max(3600).optional()
  }).refine(value => value.reps !== undefined || value.durationMinutes !== undefined || value.durationSeconds !== undefined, {
    message: "Enter actual reps, minutes or seconds for each logged exercise."
  })).min(1).max(20).optional()
});

const storedOwnerPlanSchema = z.object({
  title: z.string(),
  focus: z.string(),
  intensity: z.enum(["easy", "moderate", "challenging"]),
  estimatedDurationMinutes: z.number().int(),
  experienceVersion: z.literal(2),
  exercises: z.array(completedWorkoutSchema.shape.exercises.element.extend({
    alternatives: z.array(completedWorkoutSchema.shape.exercises.element).optional()
  }))
});

const capturedWorkoutSchema = z.object({
  workoutCompletionKey: z.string().uuid(),
  userConfirmed: z.literal(true),
  captureVersion: z.literal("workout_capture_v1"),
  sourceMode: z.enum(["text", "dictation", "photo", "screenshot", "trainer_program", "repeat"]),
  captureConfidence: z.number().min(0).max(1),
  uncertaintyCount: z.number().int().min(0).max(30).default(0),
  workoutTitle: z.string().trim().min(2).max(120),
  workoutType: z.string().trim().min(2).max(80),
  workoutDifficulty: z.enum(["easy", "moderate", "challenging"]),
  durationMinutes: z.number().int().min(5).max(300),
  completedAt: z.string().datetime().optional(),
  exercises: z.array(savedWorkoutCaptureExerciseSchema).min(1).max(30),
  healthProviderCaloriesBurned: z.number().int().positive().optional().nullable()
});

function startWorkoutDebriefAfterSave(input: {
  workoutEventId: string;
  userId: string;
  gymId: string | null;
  isPlatformOwner: boolean;
}, debrief: Awaited<ReturnType<typeof initializeWorkoutDebrief>> | null) {
  if (!debrief?.enabled || debrief.status !== "pending") return;
  void generateWorkoutDebrief(input).catch((error) => {
    console.warn("[workout-debrief]", {
      feature: "coach_zoe_workout_debrief_v1",
      event: "generation_start_failed",
      workoutEventId: input.workoutEventId,
      reason: error instanceof Error ? error.name : "unknown"
    });
  });
}

function debriefIdentity(user: AuthUser) {
  return workoutDebriefIdentity({
    userId: user.id,
    primaryRole: user.primaryRole,
    roles: user.roles,
    isPlatformOwner: user.isPlatformOwner
  });
}

async function prepareWorkoutDebriefForResponse(
  user: AuthUser,
  debrief: Awaited<ReturnType<typeof initializeWorkoutDebrief>> | null
) {
  if (!debrief?.enabled) return debrief;
  if (debrief.status === "not_required") return debrief;
  const identity = debriefIdentity(user);
  let access = await getWorkoutDebriefAccess(identity);
  if (debrief.status === "available" && access.mode === "automatic") {
    const reservation = await reserveWorkoutDebriefGeneration(identity, debrief.workoutEventId);
    access = reservation.access;
    const prepared = await getWorkoutDebrief({
      workoutEventId: debrief.workoutEventId,
      userId: user.id,
      isPlatformOwner: user.isPlatformOwner
    });
    return prepared ? { ...prepared, access } : { ...debrief, access };
  }
  return { ...debrief, access };
}

logsRouter.get("/food-logs/ai-allowance", requireAuth, async (req, res, next) => {
  try {
    const input = aiAllowanceQuerySchema.parse(req.query);
    res.json({ allowance: await getFoodAiAllowance(req.user!.id, input.timezoneOffsetMinutes) });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/food-logs/photo-upload-url", requireAuth, uploadRateLimit, (_req, res) => {
  res.status(410).json({ error: "Direct photo uploads are no longer supported. Update Ascend and try again." });
});

logsRouter.post("/food-logs/photo-upload-data-url", requireAuth, uploadRateLimit, async (req, res, next) => {
  try {
    const input = photoUploadDataSchema.parse(req.body);
    const key = `food/${req.user!.id}/${randomUUID()}.jpg`;
    res.json(await uploadDataUrl(key, input.imageDataUrl));
  } catch (error) {
    next(error);
  }
});

async function withFoodImageUrls<T extends { image_s3_key?: string | null }>(rows: T[]) {
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      image_url: await createReadUrl(row.image_s3_key)
    }))
  );
}

logsRouter.post("/food-logs/estimate", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    timeFoodAiSyncStage(req.foodAiPerf, "Request received", () => undefined, { route: req.path });
    const input = timeFoodAiSyncStage(req.foodAiPerf, "Request validation", () => foodUrlEstimateSchema.parse(req.body));
    const safeImageUrl = await validatePublicHttpUrl(input.imageUrl);
    const estimate = await timeFoodAiStage(req.foodAiPerf, "Food analysis orchestration", () =>
      estimateFoodFromImage(safeImageUrl.toString(), {
        userId: req.user!.id,
        gymId: req.user!.gymId,
        performanceTrace: req.foodAiPerf,
        timezoneOffsetMinutes: input.timezoneOffsetMinutes,
        portionAware: portionAwareNutritionEnabled(req.user!)
      })
    );
    recordPortionAnalysisCompleted(req.user!, estimate);
    const allowance = await timeFoodAiStage(req.foodAiPerf, "Allowance update", () =>
      optionalFoodAiAllowance(req.user!.id, input.timezoneOffsetMinutes, "image-url"));
    const payloadBase = timeFoodAiSyncStage(req.foodAiPerf, "Response generation", () => ({
      estimate,
      allowance
    }));
    const performance = finishFoodAiReport(req.foodAiPerf);
    logFoodAiReport(performance);
    const payload = { ...payloadBase, ...(performance ? { performance } : {}) };
    res.json(payload);
  } catch (error) {
    const performance = finishFoodAiReport(req.foodAiPerf);
    logFoodAiReport(performance);
    if (error instanceof z.ZodError) { next(error); return; }
    if (error instanceof AiWorkBusyError) { next(error); return; }
    if (error instanceof FoodAiLimitError) {
      res.status(429).json({ error: error.message, allowance: error.allowance, ...(performance ? { performance } : {}) });
      return;
    }
    if (error instanceof UnsafeOutboundUrlError) {
      res.status(400).json({ error: "Image URL is not allowed.", ...(performance ? { performance } : {}) });
      return;
    }
    if (error instanceof Error && "category" in error && error.category === "no_food_detected") {
      res.status(422).json({ error: error.message, ...(performance ? { performance } : {}) });
      return;
    }
    if (error instanceof Error) {
      logFoodEstimateRouteFailure("image-url", "analysis", error);
      res.status(503).json({ error: "Food AI estimate is temporarily unavailable.", ...(performance ? { performance } : {}) });
      return;
    }
    next(error);
  }
});

logsRouter.post("/food-logs/estimate-data-url", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    timeFoodAiSyncStage(req.foodAiPerf, "Request received", () => undefined, { route: req.path });
    const input = timeFoodAiSyncStage(req.foodAiPerf, "Request validation", () => foodImageDataSchema.parse(req.body));
    const estimate = await timeFoodAiStage(req.foodAiPerf, "Food analysis orchestration", () =>
      estimateFoodFromImage(input.imageDataUrl, {
        userId: req.user!.id,
        gymId: req.user!.gymId,
        performanceTrace: req.foodAiPerf,
        timezoneOffsetMinutes: input.timezoneOffsetMinutes,
        portionAware: portionAwareNutritionEnabled(req.user!)
      })
    );
    recordPortionAnalysisCompleted(req.user!, estimate);
    const allowance = await timeFoodAiStage(req.foodAiPerf, "Allowance update", () =>
      optionalFoodAiAllowance(req.user!.id, input.timezoneOffsetMinutes, "image-data-url"));
    const payloadBase = timeFoodAiSyncStage(req.foodAiPerf, "Response generation", () => ({
      estimate,
      allowance
    }));
    const performance = finishFoodAiReport(req.foodAiPerf);
    logFoodAiReport(performance);
    const payload = { ...payloadBase, ...(performance ? { performance } : {}) };
    res.json(payload);
  } catch (error) {
    const performance = finishFoodAiReport(req.foodAiPerf);
    logFoodAiReport(performance);
    if (error instanceof z.ZodError) { next(error); return; }
    if (error instanceof AiWorkBusyError) { next(error); return; }
    if (error instanceof FoodAiLimitError) {
      res.status(429).json({ error: error.message, allowance: error.allowance, ...(performance ? { performance } : {}) });
      return;
    }
    if (error instanceof Error && "category" in error && error.category === "no_food_detected") {
      res.status(422).json({ error: error.message, ...(performance ? { performance } : {}) });
      return;
    }
    if (error instanceof Error) {
      logFoodEstimateRouteFailure("image-data-url", "analysis", error);
      res.status(503).json({ error: "Food AI estimate is temporarily unavailable.", ...(performance ? { performance } : {}) });
      return;
    }
    next(error);
  }
});

logsRouter.post("/food-logs/estimate-text", requireAuth, requireAiConsent, aiRateLimit, async (req, res, next) => {
  try {
    const input = foodTextEstimateSchema.parse(req.body);
    const estimate = await estimateFoodFromText(input.description, { userId: req.user!.id, gymId: req.user!.gymId, timezoneOffsetMinutes: input.timezoneOffsetMinutes });
    const allowance = await optionalFoodAiAllowance(req.user!.id, input.timezoneOffsetMinutes, "text");
    res.json({ estimate, allowance });
  } catch (error) {
    if (error instanceof z.ZodError) { next(error); return; }
    if (error instanceof AiWorkBusyError) { next(error); return; }
    if (error instanceof FoodAiLimitError) {
      res.status(429).json({ error: error.message, allowance: error.allowance });
      return;
    }
    if (error instanceof Error) {
      logFoodEstimateRouteFailure("text", "analysis", error);
      res.status(503).json({ error: "Food AI estimate is temporarily unavailable." });
      return;
    }
    next(error);
  }
});

logsRouter.post("/food-logs", requireAuth, async (req, res, next) => {
  try {
    const input = foodLogSchema.parse(req.body);
    if (input.imageS3Key && !storageKeyBelongsToUser(input.imageS3Key, "food", req.user!.id)) {
      return res.status(400).json({ error: "Meal photo is invalid." });
    }
    const portionAnalysis = input.portionAnalysis === undefined || !portionAwareNutritionEnabled(req.user!)
      ? null
      : parsePortionAwareEstimateForSave(input.portionAnalysis);
    const finalEstimate = portionAnalysis ?? {
      foodName: input.estimatedFoodName,
      calories: input.calories,
      proteinG: input.proteinG,
      carbsG: input.carbsG,
      fatG: input.fatG
    };
    const portionAdjustedByUser = portionAnalysis?.items?.some((item) => item.userAdjusted) ?? false;
    const result = await query(
      `
      insert into food_logs (
        user_id, image_s3_key, meal_type, description, estimated_food_name, calories,
        protein_g, carbs_g, fat_g, ai_estimate_raw, was_edited_by_user, logged_at,
        portion_analysis, photo_analysis_version, portion_adjusted_by_user
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,coalesce($12, now()),$13,$14,$15)
      returning *
      `,
      [
        req.user!.id,
        input.imageS3Key ?? null,
        input.mealType,
        input.description ?? null,
        finalEstimate.foodName,
        Math.round(finalEstimate.calories),
        finalEstimate.proteinG,
        finalEstimate.carbsG,
        finalEstimate.fatG,
        input.aiEstimateRaw ?? null,
        input.wasEditedByUser || portionAdjustedByUser,
        input.loggedAt ?? null,
        portionAnalysis,
        portionAnalysis?.analysisVersion ?? null,
        portionAdjustedByUser
      ]
    );
    if (portionAnalysis && isPortionAwareEstimate(portionAnalysis)) {
      recordPortionAnalytics({
        userId: req.user!.id,
        gymId: req.user!.gymId,
        eventName: "photo_meal_saved",
        metadata: {
          analysisVersion: portionAnalysis.analysisVersion,
          itemCount: portionAnalysis.items.length,
          recognitionConfidence: portionAnalysis.recognitionConfidence,
          portionConfidence: portionAnalysis.portionConfidence,
          portionFallback: portionAnalysis.portionFallback === true,
          userAdjustedPortion: portionAdjustedByUser,
          averageCorrectionMagnitude: portionAdjustmentMagnitude(portionAnalysis.items),
          nutritionSources: Array.from(new Set(portionAnalysis.items.map((item) => item.nutritionSource))),
          fallbackReasons: portionAnalysis.items.flatMap((item) => item.fallbackReason ? [item.fallbackReason] : [])
        }
      });
    }
    void createCoachPresenceForEvent(req.user!.id, "food_logged").catch(() => undefined);
    if (input.mealType !== "snack") void recordNudgeAction(req.user!.id, input.mealType, new Date(input.loggedAt ?? Date.now())).catch(() => undefined);
    res.status(201).json({ foodLog: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/food-logs", requireAuth, async (req, res, next) => {
  try {
    const filters = foodLogQuerySchema.parse(req.query);
    const rangeCondition =
      filters.range === "today"
        ? "and logged_at >= current_date"
        : filters.range === "7d"
          ? "and logged_at >= current_date - interval '6 days'"
          : filters.range === "30d"
            ? "and logged_at >= current_date - interval '29 days'"
            : "";
    const result = await query(
      `
      select *
      from food_logs
      where user_id = $1
        ${rangeCondition}
      order by logged_at ${filters.order === "oldest" ? "asc" : "desc"}
      limit $2 offset $3
      `,
      [req.user!.id, filters.limit, filters.offset]
    );
    res.json({ foodLogs: await withFoodImageUrls(result.rows), nextOffset: result.rows.length === filters.limit ? filters.offset + filters.limit : null });
  } catch (error) {
    next(error);
  }
});

logsRouter.delete("/food-logs/:foodLogId", requireAuth, async (req, res, next) => {
  try {
    const foodLogId = z.string().uuid().parse(req.params.foodLogId);
    const result = await query<{ id: string; image_s3_key: string | null }>(
      `
      delete from food_logs
      where id = $1 and user_id = $2
      returning id, image_s3_key
      `,
      [foodLogId, req.user!.id]
    );
    const deleted = result.rows[0];
    if (!deleted) {
      res.status(404).json({ error: "Meal not found." });
      return;
    }

    await deleteStoredObjects([deleted.image_s3_key]).catch(() => undefined);
    res.json({ deleted: true, foodLogId: deleted.id });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/weight-logs", requireAuth, async (req, res, next) => {
  try {
    const input = weightLogSchema.parse(req.body);
    const result = await query(
      `
      with saved as (
        insert into weight_logs (user_id, weight_kg, logged_at)
        values ($1, $2, coalesce($3, now()))
        returning *
      ),
      milestone as (
        insert into goal_milestones (
          user_id, goal_version, milestone_type, goal_type, target_weight_kg, achieved_weight_kg, achieved_at
        )
        select u.id, u.goal_version, 'target_reached', u.goal_type, u.target_weight_kg, s.weight_kg, s.logged_at
        from users u
        cross join saved s
        where u.id = $1
          and u.target_weight_kg is not null
          and ((u.goal_type = 'fat_loss' and s.weight_kg <= u.target_weight_kg)
            or (u.goal_type = 'muscle_gain' and s.weight_kg >= u.target_weight_kg))
        on conflict (user_id, goal_version, milestone_type) do nothing
        returning *
      )
      select row_to_json(saved) as weight_log,
        (select row_to_json(milestone) from milestone) as milestone
      from saved
      `,
      [req.user!.id, input.weightKg, input.loggedAt ?? null]
    );
    res.status(201).json({ weightLog: result.rows[0].weight_log, milestone: result.rows[0].milestone ?? null });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/weight-logs", requireAuth, async (req, res, next) => {
  try {
    const filters = logHistoryQuerySchema.parse(req.query);
    const result = await query("select * from weight_logs where user_id = $1 order by logged_at desc limit $2 offset $3", [req.user!.id, filters.limit, filters.offset]);
    res.json({ weightLogs: result.rows, nextOffset: result.rows.length === filters.limit ? filters.offset + filters.limit : null });
  } catch (error) {
    next(error);
  }
});

logsRouter.delete("/weight-logs/:weightLogId", requireAuth, async (req, res, next) => {
  try {
    const weightLogId = z.string().uuid().parse(req.params.weightLogId);
    const result = await query<{ id: string; logged_at: string; weight_kg: number }>(
      `delete from weight_logs where id = $1 and user_id = $2 returning id, logged_at, weight_kg`,
      [weightLogId, req.user!.id]
    );
    const deleted = result.rows[0];
    if (!deleted) return res.status(404).json({ error: "Weight entry not found." });
    await query(
      `delete from goal_milestones where user_id = $1 and achieved_at = $2 and achieved_weight_kg = $3`,
      [req.user!.id, deleted.logged_at, deleted.weight_kg]
    );
    res.json({ deleted: true, weightLogId: deleted.id });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/water-logs", requireAuth, async (req, res, next) => {
  try {
    const input = waterLogSchema.parse(req.body);
  const result = await query("insert into water_logs (user_id, amount_ml, logged_at) values ($1, $2, coalesce($3, now())) returning *", [
    req.user!.id,
    input.amountMl,
    input.loggedAt ?? null
  ]);
  void createCoachPresenceForEvent(req.user!.id, "water_logged").catch(() => undefined);
  void recordNudgeAction(req.user!.id, "hydration", new Date(input.loggedAt ?? Date.now())).catch(() => undefined);
  res.status(201).json({ waterLog: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/water-logs", requireAuth, async (req, res, next) => {
  try {
    const filters = logHistoryQuerySchema.parse(req.query);
    const result = await query("select * from water_logs where user_id = $1 order by logged_at desc limit $2 offset $3", [req.user!.id, filters.limit, filters.offset]);
    res.json({ waterLogs: result.rows, nextOffset: result.rows.length === filters.limit ? filters.offset + filters.limit : null });
  } catch (error) {
    next(error);
  }
});

logsRouter.delete("/water-logs/:waterLogId", requireAuth, async (req, res, next) => {
  try {
    const waterLogId = z.string().uuid().parse(req.params.waterLogId);
    const result = await query<{ id: string }>(
      `delete from water_logs where id = $1 and user_id = $2 returning id`,
      [waterLogId, req.user!.id]
    );
    const deleted = result.rows[0];
    if (!deleted) return res.status(404).json({ error: "Water entry not found." });
    res.json({ deleted: true, waterLogId: deleted.id });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/burn-logs", requireAuth, async (req, res, next) => {
  try {
    if ((req.body?.sports3D || req.body?.activityVolume !== undefined) &&
        (!req.user!.isPlatformOwner || !training3DAccess(req.user!.isPlatformOwner).week)) {
      return res.status(403).json({ error: "Activity details are unavailable." });
    }
    const input = burnLogSchema.parse(req.body);
    const result = await query(
      `
      insert into analytics_events (user_id, gym_id, event_name, metadata, created_at)
      values ($1, $2, 'burn_log', $3, coalesce($4, now()))
      returning *
      `,
      [
        req.user!.id,
        req.user!.gymId ?? null,
        {
          activityType: input.activityType,
          activityVolume: input.activityVolume,
          durationMinutes: input.durationMinutes,
          caloriesBurned: input.caloriesBurned
        },
        input.loggedAt ?? null
      ]
    );
    void createCoachPresenceForEvent(req.user!.id, "workout_logged").catch(() => undefined);
    const burnLog = result.rows[0] as { id: string; metadata: Record<string, unknown>; created_at: string };
    if (input.scheduleId) await completeScheduledWorkout(req.user!.id, input.scheduleId, burnLog.id);
    void recordNudgeAction(req.user!.id, "workout", new Date(input.loggedAt ?? Date.now())).catch(() => undefined);
    const initializedDebrief = await initializeWorkoutDebrief({
      workoutEventId: burnLog.id,
      userId: req.user!.id,
      isPlatformOwner: req.user!.isPlatformOwner,
      source: "quick_activity",
      metadata: burnLog.metadata,
      createdAt: burnLog.created_at
    }).catch((error) => {
      console.warn("[workout-debrief]", {
        feature: "coach_zoe_workout_debrief_v1",
        event: "initialization_failed",
        workoutEventId: burnLog.id,
        reason: error instanceof Error ? error.name : "unknown"
      });
      return null;
    });
    const debrief = await prepareWorkoutDebriefForResponse(req.user!, initializedDebrief);
    const training3DWorkoutId = getTraining3DWorkoutId(req.user!.isPlatformOwner, burnLog);
    res.status(201).json({ burnLog, debrief, training3DWorkoutId });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/burn-logs/completed-workout", requireAuth, async (req, res, next) => {
  try {
    if (await usesIosDailyWorkout(req.user!.id)) return next();
    const key = z.string().uuid().safeParse(req.body?.workoutCompletionKey);
    if (key.success && canReadAdaptiveProgramme(req.user!.id, req.user!.isPlatformOwner)) {
      const workout = await getBeginnerProgrammeWorkoutForCompletion(req.user!.id, key.data);
      if (workout?.workout.beginnerProgramme?.adaptive) {
        res.locals.adaptiveProgrammeWorkout = workout;
        return next();
      }
    }
  } catch (error) { return next(error); }
  return requireActivePlan("premium")(req, res, next);
}, async (req, res, next) => {
  try {
    const input = completedWorkoutSchema.parse(req.body);
    const isDailyWorkout = await usesIosDailyWorkout(req.user!.id);
    const pilotWorkout = res.locals.adaptiveProgrammeWorkout as Awaited<ReturnType<typeof getBeginnerProgrammeWorkoutForCompletion>> | undefined;
    const programmeWorkout = pilotWorkout ?? ((env.ZOE_BEGINNER_PROGRAMME_SCHEMA && req.user!.isPlatformOwner === true || canReadAdaptiveProgramme(req.user!.id))
      ? await getBeginnerProgrammeWorkoutForCompletion(req.user!.id, input.workoutCompletionKey) : null);
    const v2Enabled = Boolean(programmeWorkout) || workoutEngineV2Enabled({ globallyEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2 || isIosZoeLibraryEdition(),
      ownerPilotEnabled: env.COACH_ZOE_WORKOUT_ENGINE_V2_OWNER_PILOT,
      isPlatformOwner: req.user!.isPlatformOwner, provider: env.AI_PROVIDER });
    if ((input.completedExerciseIndexes || input.actualDurationMinutes !== undefined) && !v2Enabled) {
      return res.status(403).json({ error: "Partial workout logging is not available for this account yet." });
    }
    if (isDailyWorkout || programmeWorkout) {
      const { getIosWorkoutForCompletion } = await import("../services/iosDailyWorkoutService");
      const stored = programmeWorkout ?? await getIosWorkoutForCompletion(req.user!.id, input.workoutCompletionKey);
      if (!stored) return res.status(404).json({ error: "Open your generated workout in Zoe before saving it." });
      if (stored.dismissed) return res.status(409).json({ error: "This workout was dismissed and cannot be saved." });
      if (stored.workout.experienceVersion === 2 && (
        input.exercises.length !== stored.workout.exercises.length ||
        input.exercises.some((exercise, index) => exercise.name !== stored.workout.exercises[index]?.name)
      )) return res.status(409).json({ error: "Today's workout changed. Reopen it in Zoe before saving." });
      // Use the account-owned plan, never a caller-supplied paid/custom workout.
      input.workoutTitle = stored.workout.title;
      input.workoutType = stored.workout.focus;
      input.workoutDifficulty = stored.workout.intensity;
      input.durationMinutes = stored.workout.experienceVersion === 2
        ? estimateWorkoutDurationMinutes(stored.workout.exercises) : stored.workout.estimatedDurationMinutes;
      input.exercises = stored.workout.exercises;
      if ((input.completedExerciseIndexes || input.actualDurationMinutes !== undefined) && stored.workout.experienceVersion !== 2) {
        return res.status(400).json({ error: "This workout does not support partial logging." });
      }
    }
    if (input.observedExercises || input.completedExerciseIndexes || input.actualDurationMinutes !== undefined) {
      if (!v2Enabled) {
        return res.status(403).json({ error: "Workout detail logging is not available for this account yet." });
      }
      if (input.observedExercises && (new Set(input.observedExercises.map(exercise => exercise.exerciseIndex)).size !== input.observedExercises.length ||
        input.observedExercises.some(exercise => exercise.exerciseIndex >= input.exercises.length))) {
        return res.status(400).json({ error: "The logged exercises do not match this workout." });
      }
      if (!isDailyWorkout && !programmeWorkout) {
        const planResult = await query<{ workout: unknown }>(
          `select metadata->'workout' as workout from analytics_events
           where user_id = $1 and event_name = 'zoe_workout_plan_generated'
             and metadata->>'workoutCompletionKey' = $2
             and not (metadata ? 'dismissedAt')
           order by created_at desc limit 1`,
          [req.user!.id, input.workoutCompletionKey]
        );
        const storedPlan = storedOwnerPlanSchema.safeParse(planResult.rows[0]?.workout);
        if (!storedPlan.success) return res.status(404).json({ error: "Open a newly generated Zoe workout before logging details." });
        if (input.exercises.length !== storedPlan.data.exercises.length) {
          return res.status(409).json({ error: "This workout changed. Reopen it in Zoe before saving." });
        }
        const selected = input.exercises.map((exercise, index) => {
          const original = storedPlan.data.exercises[index];
          return [original, ...(original.alternatives ?? [])].find(option => option.name === exercise.name);
        });
        if (selected.some(exercise => !exercise) || new Set(selected.map(exercise => exercise?.name)).size !== selected.length) {
          return res.status(409).json({ error: "The exercises no longer match the generated workout." });
        }
        input.workoutTitle = storedPlan.data.title;
        input.workoutType = storedPlan.data.focus;
        input.workoutDifficulty = storedPlan.data.intensity;
        input.exercises = selected.map(exercise => ({
          name: exercise!.name,
          sets: exercise!.sets,
          reps: exercise!.reps,
          duration: exercise!.duration,
          rest: exercise!.rest,
          note: exercise!.note
        }));
        input.durationMinutes = estimateWorkoutDurationMinutes(input.exercises);
      }
    }
    const verifiedExercises = input.exercises;
    const completedIndexes = input.completedExerciseIndexes ?? verifiedExercises.map((_, index) => index);
    if (new Set(completedIndexes).size !== completedIndexes.length ||
      completedIndexes.some(index => index >= verifiedExercises.length) ||
      input.observedExercises?.some(exercise => !completedIndexes.includes(exercise.exerciseIndex))) {
      return res.status(400).json({ error: "Choose only exercises you actually completed." });
    }
    const plannedExercises = completedIndexes.map(index => verifiedExercises[index]);
    const plannedDurationMinutes = input.durationMinutes;
    if (input.completedExerciseIndexes) input.durationMinutes = estimateWorkoutDurationMinutes(plannedExercises);
    if (input.actualDurationMinutes !== undefined) input.durationMinutes = input.actualDurationMinutes;
    const loggedExercises = input.observedExercises?.map(observed => ({
      name: verifiedExercises[observed.exerciseIndex].name,
      sets: observed.sets ?? null,
      reps: observed.reps ?? null,
      load: observed.load ?? null,
      loadUnit: observed.load !== undefined ? observed.loadUnit ?? "kg" : null,
      durationMinutes: observed.durationMinutes ?? null,
      durationValue: observed.durationSeconds ?? null,
      durationUnit: observed.durationSeconds !== undefined ? "seconds" as const : null,
      duration: observed.durationSeconds ? `${observed.durationSeconds} sec`
        : observed.durationMinutes ? `${observed.durationMinutes} min` : null,
      confidence: 1,
      exerciseOrder: observed.exerciseIndex + 1
    }));
    const deferredSideEffects: Array<() => void> = [];
    const persist = () => persistCompletedWorkout({
      userId: req.user!.id,
      gymId: req.user!.gymId ?? null,
      workoutCompletionKey: input.workoutCompletionKey,
      workoutTitle: input.workoutTitle,
      workoutType: input.workoutType,
      workoutDifficulty: input.workoutDifficulty,
      durationMinutes: input.durationMinutes,
      completedAt: input.completedAt ?? null,
      exercises: loggedExercises ?? plannedExercises,
      healthProviderCaloriesBurned: input.healthProviderCaloriesBurned ?? null,
      source: loggedExercises ? "coach_zoe_workout_observed" : "coach_zoe_workout_planner",
      ...(programmeWorkout ? { deferredSideEffects } : {}),
      extraMetadata: {
        ...(input.effortRating ? { effortRating: input.effortRating } : {}),
        ...(input.completedExerciseIndexes || input.actualDurationMinutes !== undefined ? {
          completionStatus: completedIndexes.length === verifiedExercises.length ? "complete" : "partial",
          completedExerciseIndexes: completedIndexes,
          completedExerciseCount: completedIndexes.length,
          plannedExerciseCount: verifiedExercises.length,
          completedPlanExercises: plannedExercises.map(exercise => ({ name: exercise.name })),
          plannedDurationMinutes,
          durationSource: input.actualDurationMinutes !== undefined ? "user_reported" : "estimated"
        } : {}),
        ...(loggedExercises ? { completedPlanExercises: plannedExercises.map(exercise => ({ name: exercise.name })) } : {})
      }
    });
    const result = programmeWorkout
      ? await withBeginnerProgrammeCompletion(req.user!.id, input.workoutCompletionKey, persist, programmeWorkout.workout)
      : await persist();
    for (const sideEffect of deferredSideEffects) sideEffect();

    const initializedDebrief = await initializeWorkoutDebrief({
      workoutEventId: result.burnLog.id,
      userId: req.user!.id,
      isPlatformOwner: req.user!.isPlatformOwner,
      source: loggedExercises ? "coach_zoe_workout_observed" : "coach_zoe_workout_planner",
      metadata: result.burnLog.metadata,
      createdAt: result.burnLog.created_at
    }).catch((error) => {
      console.warn("[workout-debrief]", {
        feature: "coach_zoe_workout_debrief_v1",
        event: "initialization_failed",
        workoutEventId: result.burnLog.id,
        reason: error instanceof Error ? error.name : "unknown"
      });
      return null;
    });
    const debrief = await prepareWorkoutDebriefForResponse(req.user!, initializedDebrief);

    const training3DWorkoutId = getTraining3DWorkoutId(req.user!.isPlatformOwner, result.burnLog);
    res.status(201).json({ ...result, summary: { ...result.summary, training3DWorkoutId }, debrief });
    startWorkoutDebriefAfterSave({
      workoutEventId: result.burnLog.id,
      userId: req.user!.id,
      gymId: req.user!.gymId ?? null,
      isPlatformOwner: req.user!.isPlatformOwner
    }, debrief);
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/burn-logs/captured-workout", requireAuth, async (req, res, next) => {
  try {
    const input = capturedWorkoutSchema.parse(req.body);
    const access = await getWorkoutCaptureAccess({
      featureEnabled: env.WORKOUT_CAPTURE_V1,
      userId: req.user!.id,
      primaryRole: req.user!.primaryRole,
      roles: req.user!.roles,
      isPlatformOwner: req.user!.isPlatformOwner,
      workoutCompletionKey: input.workoutCompletionKey
    });
    if (!access.enabled) {
      return res.json({ enabled: false, burnLog: null, summary: null, allowance: null });
    }
    if (!access.canCapture) {
      return res.status(429).json({
        error: "You've used your three free Detailed Workouts in the last seven days. Quick Activity is still unlimited, or upgrade for unlimited Detailed Workouts.",
        code: "WORKOUT_CAPTURE_LIMIT_REACHED",
        allowance: access.allowance
      });
    }
    const result = await persistCompletedWorkout({
      userId: req.user!.id,
      gymId: req.user!.gymId ?? null,
      workoutCompletionKey: input.workoutCompletionKey,
      workoutTitle: input.workoutTitle,
      workoutType: input.workoutType,
      workoutDifficulty: input.workoutDifficulty,
      durationMinutes: input.durationMinutes,
      completedAt: input.completedAt ?? null,
      exercises: input.exercises.map((exercise) => ({
        ...exercise,
        duration: exercise.durationMinutes ? `${exercise.durationMinutes} min` : null,
        rest: exercise.restSeconds !== null && exercise.restSeconds !== undefined ? `${exercise.restSeconds} sec` : null,
        note: exercise.note ?? null
      })),
      healthProviderCaloriesBurned: input.healthProviderCaloriesBurned ?? null,
      source: "ai_workout_capture",
      extraMetadata: {
        captureVersion: input.captureVersion,
        captureSourceMode: input.sourceMode,
        captureConfidence: input.captureConfidence,
        captureUncertaintyCount: input.uncertaintyCount,
        userConfirmed: true
      }
    });

    const refreshedAccess = await getWorkoutCaptureAccess({
      featureEnabled: env.WORKOUT_CAPTURE_V1,
      userId: req.user!.id,
      primaryRole: req.user!.primaryRole,
      roles: req.user!.roles,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    const initializedDebrief = await initializeWorkoutDebrief({
      workoutEventId: result.burnLog.id,
      userId: req.user!.id,
      isPlatformOwner: req.user!.isPlatformOwner,
      source: "ai_workout_capture",
      metadata: result.burnLog.metadata,
      createdAt: result.burnLog.created_at
    }).catch((error) => {
      console.warn("[workout-debrief]", {
        feature: "coach_zoe_workout_debrief_v1",
        event: "initialization_failed",
        workoutEventId: result.burnLog.id,
        reason: error instanceof Error ? error.name : "unknown"
      });
      return null;
    });
    const debrief = await prepareWorkoutDebriefForResponse(req.user!, initializedDebrief);
    const training3DWorkoutId = getTraining3DWorkoutId(req.user!.isPlatformOwner, result.burnLog);
    res.status(201).json({ enabled: true, ...result, summary: { ...result.summary, training3DWorkoutId }, debrief, allowance: refreshedAccess.allowance });
    startWorkoutDebriefAfterSave({
      workoutEventId: result.burnLog.id,
      userId: req.user!.id,
      gymId: req.user!.gymId ?? null,
      isPlatformOwner: req.user!.isPlatformOwner
    }, debrief);
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/burn-logs/detailed/recent", requireAuth, async (req, res, next) => {
  try {
    const access = await getWorkoutCaptureAccess({
      featureEnabled: env.WORKOUT_CAPTURE_V1,
      userId: req.user!.id,
      primaryRole: req.user!.primaryRole,
      roles: req.user!.roles,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    if (!access.enabled) {
      return res.json({ enabled: false, workouts: [], allowance: null, debriefAccess: null });
    }

    const debriefAccess = await getWorkoutDebriefAccess(debriefIdentity(req.user!));

    const limit = z.coerce.number().int().min(1).max(10).default(5).parse(req.query.limit);
    const result = await query(
      `
      select event.id, event.metadata, event.created_at, debrief.status as debrief_status
      from analytics_events event
      left join workout_debriefs debrief
        on debrief.workout_event_id = event.id
       and debrief.user_id = event.user_id
      where event.user_id = $1
        and event.event_name = 'burn_log'
        and jsonb_typeof(event.metadata->'exercises') = 'array'
      order by event.created_at desc
      limit $2
      `,
      [req.user!.id, limit]
    );
    res.json({ enabled: true, workouts: result.rows, allowance: access.allowance, debriefAccess });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/burn-logs/progression", requireAuth, async (req, res, next) => {
  try {
    if (!env.WORKOUT_PROGRESSION_INTELLIGENCE_V3) return res.json({ enabled: false, history: [] });
    const limit = z.coerce.number().int().min(1).max(25).default(10).parse(req.query.limit);
    res.json({ enabled: true, history: await getWorkoutProgressionHistory(req.user!.id, limit) });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/burn-logs/:burnLogId/debrief", requireAuth, requireAiConsent, workoutDebriefRateLimit, async (req, res, next) => {
  try {
    const workoutEventId = z.string().uuid().parse(req.params.burnLogId);
    const existing = await getWorkoutDebrief({
      workoutEventId,
      userId: req.user!.id,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    if (!existing) return res.status(404).json({ error: "Workout debrief not found." });
    if (!existing.enabled) return res.json({ debrief: existing });

    const reservation = await reserveWorkoutDebriefGeneration(debriefIdentity(req.user!), workoutEventId);
    if (reservation.outcome === "not_found") return res.status(404).json({ error: "Workout debrief not found." });
    if (reservation.outcome === "limit_reached") {
      return res.json({ debrief: { ...existing, access: reservation.access } });
    }
    const debrief = await generateWorkoutDebrief({
      workoutEventId,
      userId: req.user!.id,
      gymId: req.user!.gymId ?? null,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    if (!debrief) return res.status(404).json({ error: "Workout debrief not found." });
    res.json({ debrief: { ...debrief, access: reservation.access } });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/burn-logs/:burnLogId/debrief", requireAuth, async (req, res, next) => {
  try {
    const workoutEventId = z.string().uuid().parse(req.params.burnLogId);
    const debrief = await getWorkoutDebrief({
      workoutEventId,
      userId: req.user!.id,
      isPlatformOwner: req.user!.isPlatformOwner
    });
    if (!debrief) return res.status(404).json({ error: "Workout debrief not found." });
    if (!debrief.enabled) return res.json({ debrief });
    const access = await getWorkoutDebriefAccess(debriefIdentity(req.user!));
    res.json({ debrief: { ...debrief, access } });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/burn-logs/progression/backfill", requireAuth, async (req, res, next) => {
  try {
    if (!env.WORKOUT_PROGRESSION_INTELLIGENCE_V3) return res.json({ enabled: false, workoutsScanned: 0, observationsProjected: 0 });
    const result = await backfillWorkoutExerciseObservations(req.user!.id);
    res.json({ enabled: true, ...result });
  } catch (error) {
    next(error);
  }
});

logsRouter.put("/burn-logs/progression/aliases", requireAuth, async (req, res, next) => {
  try {
    if (!env.WORKOUT_PROGRESSION_INTELLIGENCE_V3) return res.json({ enabled: false, alias: null });
    const input = z.object({
      aliasName: z.string().trim().min(2).max(120),
      canonicalName: z.string().trim().min(2).max(120),
      relationship: z.enum(["same", "different"])
    }).parse(req.body);
    res.json({ enabled: true, alias: await saveExerciseAlias(req.user!.id, input.aliasName, input.canonicalName, input.relationship) });
  } catch (error) {
    next(error);
  }
});

logsRouter.get("/burn-logs", requireAuth, async (req, res, next) => {
  try {
    const filters = logHistoryQuerySchema.parse(req.query);
    const result = await query(
      "select * from analytics_events where user_id = $1 and event_name = 'burn_log' order by created_at desc limit $2 offset $3",
      [req.user!.id, filters.limit, filters.offset]
    );
    res.json({ burnLogs: result.rows, nextOffset: result.rows.length === filters.limit ? filters.offset + filters.limit : null });
  } catch (error) {
    next(error);
  }
});

logsRouter.delete("/burn-logs/:burnLogId", requireAuth, async (req, res, next) => {
  try {
    const burnLogId = z.string().uuid().parse(req.params.burnLogId);
    const result = await query<{ id: string }>(
      `
      with homework_reset as (
        update trainer_homework_assignments
        set status = 'assigned', completed_at = null, completed_burn_log_id = null
        where completed_burn_log_id = $1 and client_id = $2
        returning id
      )
      delete from analytics_events
      where id = $1 and user_id = $2 and event_name = 'burn_log'
        and (select count(*) from homework_reset) >= 0
      returning id
      `,
      [burnLogId, req.user!.id]
    );
    const deleted = result.rows[0];
    if (!deleted) return res.status(404).json({ error: "Activity entry not found." });
    res.json({ deleted: true, burnLogId: deleted.id });
  } catch (error) {
    next(error);
  }
});

logsRouter.post("/progress-photos/upload-url", requireAuth, requireActivePlan("premium"), uploadRateLimit, (_req, res) => {
  res.status(410).json({ error: "Direct photo uploads are no longer supported. Update Ascend and try again." });
});

logsRouter.post("/progress-photos/upload-data-url", requireAuth, requireActivePlan("premium"), uploadRateLimit, async (req, res, next) => {
  try {
    const input = photoUploadDataSchema.parse(req.body);
    const key = `progress/${req.user!.id}/${randomUUID()}.jpg`;
    res.json(await uploadDataUrl(key, input.imageDataUrl));
  } catch (error) {
    next(error);
  }
});
