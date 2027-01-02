import { activityDetailsFromText, needsActivityReview } from "../services/trainingActivityCatalog";
import OpenAI from "openai";
import { assertAiProviderConsent } from "../services/aiConsentService";
import { createHash } from "crypto";
import { explicitActivityMinutes, FoodEstimate, FoodNutritionLabelReading, LOCAL_FOODS, PILOT_EXERCISE_VISUALS, WorkoutCaptureDraft, WorkoutCaptureSourceMode } from "@ascend/shared";
import { env } from "../config/env";
import { assertFoodAiAllowance, getCachedFoodEstimate, imageHashFromDataUrl, logAiUsage, saveFoodEstimateCache } from "../services/aiUsageService";
import { normalizeWithLocalFoodDatabase } from "../services/localFoodService";
import {
  buildPortionAwareEstimate,
  NoFoodDetectedError,
  parsePortionAwareVisionResponse,
  runPortionAnalysisSingleFlight
} from "../services/portionNutritionService";
import { buildBodyCompositionAiPrompt, mergeBodyCompositionDrafts, normalizeBodyCompositionScan } from "../services/bodyCompositionService";
import {
  annotateLatestGeminiParse,
  FoodAiPerformanceTrace,
  recordGeminiAttempt,
  timeFoodAiStage,
  timeFoodAiSyncStage
} from "../services/foodAiPerformance";
import { buildWorkoutCapturePrompt, createFallbackWorkoutCapture, normalizeWorkoutCaptureResponse } from "../services/workoutCaptureService";
import { dailyCoachingTelemetry, safeDailyCoachingError } from "../services/dailyCoachingTelemetry";
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES } from "../utils/images";
import { fetchPublicHttpUrl, readResponseBufferLimited } from "../utils/outboundUrl";
import { AiWorkBusyError, createAiProviderGate, withAiWorkLease } from "../services/aiWorkLeaseService";
import { workoutResponseSchema } from "./workoutResponseSchema";
import {
  foodLabelPanelPrompt, foodLabelPanelResponseSchema, foodLabelVisionPrompt, foodLabelVisionResponseSchema,
  validateFoodLabelPanelReading, validateFoodLabelReading
} from "./foodLabelVision";

const openaiClient = env.OPENAI_API_KEY ? new OpenAI({ apiKey: env.OPENAI_API_KEY }) : null;
const geminiBaseUrl = "https://generativelanguage.googleapis.com/v1beta";
const providerGate = createAiProviderGate(env.AI_PROVIDER_MAX_CONCURRENT ?? 8);

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type GeminiResponse = {
  promptFeedback?: {
    blockReason?: string;
  };
  usageMetadata?: Record<string, unknown>;
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
};
type GeminiTextResult = {
  text: string;
  finishReason?: string;
  blockReason?: string;
  usageMetadata?: Record<string, unknown>;
  rawResponse?: GeminiResponse;
};
type GeminiCallOptions = {
  models?: string[];
  attemptsPerModel?: number;
  timeoutMs?: number;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  responseMimeType?: "application/json" | "text/plain";
  responseSchema?: Record<string, unknown>;
  performanceTrace?: FoodAiPerformanceTrace | null;
};

export type WorkoutDebriefProviderReply = {
  text: string;
  provider: "gemini" | "openai";
  model: string;
};

class GeminiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly retryable = false,
    public readonly terminalAccess = false,
    public readonly finishReason?: string
  ) {
    super(message);
  }
}

const geminiFinishReasons = new Set([
  "FINISH_REASON_UNSPECIFIED", "STOP", "MAX_TOKENS", "SAFETY", "RECITATION", "LANGUAGE", "OTHER",
  "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MALFORMED_FUNCTION_CALL", "UNEXPECTED_TOOL_CALL",
  "TOO_MANY_TOOL_CALLS", "MALFORMED_RESPONSE", "CONTINUATION"
]);

function safeGeminiFinishReason(value: unknown) {
  return typeof value === "string" && geminiFinishReasons.has(value) ? value : "UNKNOWN";
}

class IncompleteWorkoutResponseError extends Error {
  constructor(public readonly finishReason: string) {
    super("Incomplete workout response");
  }
}

class BodyCompositionExtractionError extends Error {
  constructor(
    message: string,
    public readonly category: "configuration" | "request" | "gemini" | "timeout" | "empty_response" | "invalid_json" | "unknown",
    public readonly technicalDetail?: string,
    public readonly rawResponse?: string
  ) {
    super(message);
    this.name = "BodyCompositionExtractionError";
  }
}

class FoodAiError extends Error {
  constructor(
    message: string,
    public readonly category: "configuration" | "timeout" | "empty_response" | "invalid_json" | "no_food_detected" | "service" | "request_rejected" | "network" | "unknown",
    public readonly technicalDetail?: string,
    public readonly rawResponse?: string
  ) {
    super(message);
    this.name = "FoodAiError";
  }
}

function bodyCompositionDebugLog(event: string, metadata: Record<string, unknown>) {
  const shouldLog = env.BODY_COMPOSITION_AI_DEBUG_LOGS || env.NODE_ENV !== "production";
  if (!shouldLog) return;
  console.info("[body-composition-ai]", event, metadata);
}

const productionAiErrorMetadataKeys = new Set([
  "aiProvider",
  "blockReason",
  "category",
  "finishReason",
  "hasGeminiKey",
  "imageHash",
  "imageIndex",
  "model",
  "models",
  "provider",
  "responseMode",
  "stage",
  "durationMs",
  "status"
]);

export function safeAiErrorMetadata(metadata: Record<string, unknown>) {
  if (env.NODE_ENV !== "production") return metadata;
  return Object.fromEntries(
    Object.entries(metadata).filter(([key]) => productionAiErrorMetadataKeys.has(key))
  );
}

function bodyCompositionErrorLog(event: string, metadata: Record<string, unknown>) {
  console.error("[body-composition-ai]", event, safeAiErrorMetadata(metadata));
}

function foodAiDebugLog(event: string, metadata: Record<string, unknown>) {
  const shouldLog = env.FOOD_AI_PERFORMANCE_LOGS || env.NODE_ENV !== "production";
  if (!shouldLog) return;
  console.info("[food-ai]", event, metadata);
}

function foodAiErrorLog(event: string, metadata: Record<string, unknown>) {
  console.error("[food-ai]", event, safeAiErrorMetadata(metadata));
}

function demoFoodEstimate(): FoodEstimate {
  return {
    foodName: "Manual food entry",
    confidence: 0,
    calories: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    notes: "Live AI image analysis is temporarily unavailable. Please enter the food and macros manually before saving."
  };
}

function starterFoodEstimate(reason: string): FoodEstimate {
  return {
    foodName: "Mixed meal or snack plate",
    confidence: 0.25,
    calories: 450,
    proteinG: 18,
    carbsG: 35,
    fatG: 25,
    notes: `AI had trouble reading this photo clearly, so Ascend filled a conservative starter estimate. Please edit the food name, portion, and macros before saving. ${reason}`
  };
}

function cleanJsonText(text: string) {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  if (start >= 0) {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < cleaned.length; index += 1) {
      const char = cleaned[index];

      if (escaped) {
        escaped = false;
        continue;
      }

      if (char === "\\") {
        escaped = true;
        continue;
      }

      if (char === '"') {
        inString = !inString;
        continue;
      }

      if (inString) continue;

      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      if (depth === 0) return cleaned.slice(start, index + 1);
    }
  }
  return cleaned;
}

function normalizeJsonCandidate(text: string) {
  return cleanJsonText(text)
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, "$1")
    .trim();
}

function parseJsonObject(text: string) {
  return JSON.parse(normalizeJsonCandidate(text)) as unknown;
}

function firstValue(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function parseFoodEstimate(text: string): FoodEstimate {
  let json: unknown;
  try {
    json = parseJsonObject(text);
  } catch (error) {
    const extracted = extractFoodEstimateFromText(text);
    if (extracted) {
      foodAiDebugLog("food_estimate_parse_recovered", {
        mode: "flexible_text_recovery",
        responsePreview: text.slice(0, 400)
      });
      return extracted;
    }
    throw error;
  }
  const parsed =
    Array.isArray(json) && json[0] && typeof json[0] === "object"
      ? (json[0] as Record<string, unknown>)
      : json && typeof json === "object"
        ? (json as Record<string, unknown>)
        : {};

  return {
    foodName: String(firstValue(parsed, ["foodName", "food_name", "name", "dishName"]) ?? "Food item").trim() || "Food item",
    confidence: confidenceNumber(firstValue(parsed, ["confidence", "confidenceScore", "confidence_score"])),
    calories: clampNumber(firstValue(parsed, ["calories", "kcal", "calorieEstimate"]), 0, 5000),
    proteinG: clampNumber(firstValue(parsed, ["proteinG", "protein_g", "protein", "proteinGrams"]), 0, 500),
    carbsG: clampNumber(firstValue(parsed, ["carbsG", "carbs_g", "carbs", "carbohydrates", "carbohydrateG"]), 0, 800),
    fatG: clampNumber(firstValue(parsed, ["fatG", "fat_g", "fat", "fats", "fatGrams"]), 0, 500),
    notes: String(firstValue(parsed, ["notes", "note", "explanation"]) ?? "AI estimate. Please review and edit if needed.").trim()
  };
}

function extractFoodEstimateFromText(text: string): FoodEstimate | null {
  const compact = text.replace(/\r/g, "");
  const foodNameMatch =
    compact.match(/"foodName"\s*:\s*"([^"]+)"/i) ??
    compact.match(/food(?:\s|_)?name\s*[:=-]\s*([^\n,]+)/i) ??
    compact.match(/dish(?:\s|_)?name\s*[:=-]\s*([^\n,]+)/i) ??
    compact.match(/name\s*[:=-]\s*([^\n,]+)/i);
  const caloriesMatch = compact.match(/(?:calories|kcal|calorieEstimate)\s*[:=-]\s*([0-9]+(?:\.[0-9]+)?)/i);
  const proteinMatch = compact.match(/(?:proteinG|protein_g|protein(?:\s*grams?)?)\s*[:=-]\s*([0-9]+(?:\.[0-9]+)?)/i);
  const carbsMatch = compact.match(/(?:carbsG|carbs_g|carbs|carbohydrates?)\s*[:=-]\s*([0-9]+(?:\.[0-9]+)?)/i);
  const fatMatch = compact.match(/(?:fatG|fat_g|fat|fats)\s*[:=-]\s*([0-9]+(?:\.[0-9]+)?)/i);
  const confidenceMatch = compact.match(/(?:confidence|confidenceScore|confidence_score)\s*[:=-]\s*([0-9]+(?:\.[0-9]+)?)/i);
  const notesMatch =
    compact.match(/"notes"\s*:\s*"([^"]+)"/i) ??
    compact.match(/notes?\s*[:=-]\s*([^\n]+)$/im) ??
    compact.match(/explanation\s*[:=-]\s*([^\n]+)$/im);

  if (!foodNameMatch || !caloriesMatch || !proteinMatch || !carbsMatch || !fatMatch) {
    return null;
  }

  return {
    foodName: String(foodNameMatch[1]).replace(/^["'\s]+|["'\s]+$/g, "").trim() || "Food item",
    confidence: confidenceNumber(confidenceMatch?.[1] ?? 0.45),
    calories: clampNumber(caloriesMatch[1], 0, 5000),
    proteinG: clampNumber(proteinMatch[1], 0, 500),
    carbsG: clampNumber(carbsMatch[1], 0, 800),
    fatG: clampNumber(fatMatch[1], 0, 500),
    notes:
      String(notesMatch?.[1] ?? "AI returned a flexible response. Please review and edit if needed.")
        .replace(/^["'\s]+|["'\s]+$/g, "")
        .trim() || "AI returned a flexible response. Please review and edit if needed."
  };
}

function nullishNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const poundsToKg = 0.45359237;

function roundBodyMetric(value: number | null, decimals = 2) {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function numberFromParsed(source: Record<string, unknown>, keys: string[]) {
  return nullishNumber(firstValue(source, keys));
}

function kgFromParsed(source: Record<string, unknown>, kgKeys: string[], lbKeys: string[]) {
  const explicitLb = numberFromParsed(source, lbKeys);
  if (explicitLb !== null) return roundBodyMetric(explicitLb * poundsToKg);
  return numberFromParsed(source, kgKeys);
}

function bodyCompositionConfidence(value: unknown) {
  const number = nullishNumber(value);
  if (number === null) return null;
  if (number > 1 && number <= 10) return roundBodyMetric(number / 10, 2);
  if (number > 10 && number <= 100) return roundBodyMetric(number / 100, 2);
  return clampNumber(number, 0, 1);
}

function bodyCompositionScanDate(value: unknown) {
  if (typeof value !== "string" || value.toLowerCase() === "null" || !/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return new Date().toISOString().slice(0, 10);
  }
  return value.slice(0, 10);
}

function sanitizeSegmentalValues(segmental: unknown) {
  if (!segmental || typeof segmental !== "object") return {};
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(segmental as Record<string, unknown>)) {
    const number = nullishNumber(value);
    if (number === null) {
      output[key] = value;
      continue;
    }
    const lowerKey = key.toLowerCase();
    if (lowerKey.endsWith("kg")) {
      const plausibleKgMax = lowerKey.includes("arm") ? 20 : lowerKey.includes("leg") ? 45 : lowerKey.includes("trunk") ? 80 : 80;
      const likelyPercentThreshold = lowerKey.includes("trunk") ? 90 : lowerKey.includes("leg") ? 70 : 30;
      if (number >= likelyPercentThreshold && number <= 300) {
        output[key.replace(/Kg$/i, "Percent")] = number;
        continue;
      }
      output[key] = number > plausibleKgMax ? roundBodyMetric(number * poundsToKg) : number;
      continue;
    }
    output[key] = number;
  }
  return output;
}

function sanitizeBodyCompositionUnitMix(input: ReturnType<typeof normalizeBodyCompositionScan>) {
  const output = { ...input };
  const impliedWeightFromFat = output.fatMassKg && output.bodyFatPercent ? output.fatMassKg / (output.bodyFatPercent / 100) : null;
  const weightForBmi = output.weightKg ?? impliedWeightFromFat;
  const impliedHeightM = weightForBmi && output.bmi ? Math.sqrt(weightForBmi / output.bmi) : null;
  const likelyPoundReport = Boolean(weightForBmi && output.bmi && impliedHeightM && impliedHeightM > 2.25 && weightForBmi > 180);

  if (likelyPoundReport) {
    output.weightKg = output.weightKg ? roundBodyMetric(output.weightKg * poundsToKg) : roundBodyMetric((impliedWeightFromFat ?? 0) * poundsToKg);
    output.fatMassKg = output.fatMassKg ? roundBodyMetric(output.fatMassKg * poundsToKg) : null;
    output.leanBodyMassKg = output.leanBodyMassKg ? roundBodyMetric(output.leanBodyMassKg * poundsToKg) : null;
    output.estimatedLeanBodyMassKg = output.estimatedLeanBodyMassKg ? roundBodyMetric(output.estimatedLeanBodyMassKg * poundsToKg) : null;
    output.skeletalMuscleMassKg = output.skeletalMuscleMassKg ? roundBodyMetric(output.skeletalMuscleMassKg * poundsToKg) : null;
    output.muscleMassKg = output.muscleMassKg ? roundBodyMetric(output.muscleMassKg * poundsToKg) : null;
    output.boneMassKg = output.boneMassKg ? roundBodyMetric(output.boneMassKg * poundsToKg) : null;
    output.notes = `${output.notes ? `${output.notes} ` : ""}Ascend detected an lb-based report and converted body composition weights to kg.`;
  }

  output.segmentalMuscle = sanitizeSegmentalValues(output.segmentalMuscle);
  output.segmentalFat = sanitizeSegmentalValues(output.segmentalFat);
  return normalizeBodyCompositionScan(output);
}

function parseBodyCompositionExtraction(text: string) {
  const cleaned = cleanJsonText(text);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch (error) {
    bodyCompositionErrorLog("invalid_json", {
      message: error instanceof Error ? error.message : "Unknown JSON parse error",
      responsePreview: text.slice(0, 500),
      rawResponse: env.NODE_ENV === "production" ? undefined : text
    });
    throw new BodyCompositionExtractionError(
      "Gemini returned invalid JSON for this body composition scan.",
      "invalid_json",
      error instanceof Error ? error.message : "Unknown JSON parse error",
      env.NODE_ENV === "production" ? undefined : text
    );
  }
  return sanitizeBodyCompositionUnitMix(normalizeBodyCompositionScan({
    scanDate: bodyCompositionScanDate(parsed.scanDate),
    machine: typeof parsed.machine === "string" ? parsed.machine : null,
    weightKg: kgFromParsed(parsed, ["weightKg", "weight_kg"], ["weightLb", "weight_lb", "weightLbs"]),
    bmi: nullishNumber(parsed.bmi),
    bodyFatPercent: nullishNumber(parsed.bodyFatPercent),
    fatMassKg: kgFromParsed(parsed, ["fatMassKg", "fat_mass_kg"], ["fatMassLb", "fat_mass_lb", "bodyFatMassLb"]),
    leanBodyMassKg: kgFromParsed(parsed, ["leanBodyMassKg", "lean_body_mass_kg"], ["leanBodyMassLb", "lean_body_mass_lb"]),
    estimatedLeanBodyMassKg: kgFromParsed(parsed, ["estimatedLeanBodyMassKg", "estimated_lean_body_mass_kg"], ["estimatedLeanBodyMassLb"]),
    skeletalMuscleMassKg: kgFromParsed(parsed, ["skeletalMuscleMassKg", "skeletal_muscle_mass_kg", "smmKg"], ["skeletalMuscleMassLb", "skeletal_muscle_mass_lb", "smmLb"]),
    muscleMassKg: kgFromParsed(parsed, ["muscleMassKg", "muscle_mass_kg"], ["muscleMassLb", "muscle_mass_lb"]),
    visceralFat: nullishNumber(parsed.visceralFat),
    bodyWaterPercent: nullishNumber(parsed.bodyWaterPercent),
    proteinPercent: nullishNumber(parsed.proteinPercent),
    mineralPercent: nullishNumber(parsed.mineralPercent),
    boneMassKg: kgFromParsed(parsed, ["boneMassKg", "bone_mass_kg"], ["boneMassLb", "bone_mass_lb"]),
    bmrKcal: nullishNumber(parsed.bmrKcal),
    metabolicAge: nullishNumber(parsed.metabolicAge),
    segmentalMuscle: parsed.segmentalMuscle && typeof parsed.segmentalMuscle === "object" ? parsed.segmentalMuscle as Record<string, unknown> : {},
    segmentalFat: parsed.segmentalFat && typeof parsed.segmentalFat === "object" ? parsed.segmentalFat as Record<string, unknown> : {},
    confidenceScore: bodyCompositionConfidence(parsed.confidenceScore),
    missingFields: Array.isArray(parsed.missingFields) ? parsed.missingFields.map(String).slice(0, 30) : [],
    notes: typeof parsed.notes === "string" ? parsed.notes.slice(0, 2000) : null,
    importSource: "ai_import",
    userConfirmed: false
  }));
}

function bodyCompositionFallbackDraft(reason: string) {
  return normalizeBodyCompositionScan({
    scanDate: new Date().toISOString().slice(0, 10),
    machine: null,
    confidenceScore: 0,
    missingFields: [
      "weightKg",
      "bmi",
      "bodyFatPercent",
      "fatMassKg",
      "leanBodyMassKg",
      "skeletalMuscleMassKg",
      "visceralFat",
      "bodyWaterPercent",
      "bmrKcal"
    ],
    notes: `AI could not read this body composition scan reliably. Please enter or confirm the visible values manually. ${reason}`.slice(0, 2000),
    importSource: "ai_import",
    userConfirmed: false
  });
}

function classifyBodyCompositionError(error: unknown): BodyCompositionExtractionError {
  if (error instanceof BodyCompositionExtractionError) return error;
  if (error instanceof GeminiError) {
    const category = error.message.includes("timed out")
      ? "timeout"
      : error.message.includes("empty response")
        ? "empty_response"
        : "gemini";
    return new BodyCompositionExtractionError(
      category === "timeout"
        ? "Gemini timed out while reading this body composition scan."
        : category === "empty_response"
          ? "Gemini returned an empty response for this scan."
          : "Gemini could not process this body composition scan.",
      category,
      error.message
    );
  }
  if (error instanceof SyntaxError) {
    return new BodyCompositionExtractionError("Gemini returned invalid JSON for this body composition scan.", "invalid_json", error.message);
  }
  if (error instanceof Error) {
    return new BodyCompositionExtractionError("Body composition AI extraction failed.", "unknown", error.message);
  }
  return new BodyCompositionExtractionError("Body composition AI extraction failed.", "unknown", "Unknown error");
}

function confidenceNumber(value: unknown) {
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (lower.includes("high")) return 0.9;
    if (lower.includes("medium") || lower.includes("moderate")) return 0.65;
    if (lower.includes("low")) return 0.35;
  }
  return clampNumber(value, 0, 1);
}

function providerConfigured() {
  if (env.AI_PROVIDER === "gemini") return Boolean(env.GEMINI_API_KEY);
  if (env.AI_PROVIDER === "openai") return Boolean(openaiClient);
  return false;
}

function geminiText(response: GeminiResponse) {
  return response.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
}

function clampNumber(value: unknown, min: number, max: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGeminiStatus(status: number) {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isTerminalGeminiAccessError(error: unknown): error is Error {
  return error instanceof GeminiError && (
    [401, 402, 403].includes(error.status ?? 0) || error.terminalAccess
  );
}

function isTransientGeminiRateLimit(error: unknown): error is GeminiError {
  return error instanceof GeminiError && error.status === 429 && !error.terminalAccess;
}

function isConfirmedGeminiQuotaOrBillingFailure(errorBody: string) {
  const dailyQuota = /quota_exceeded|(?:daily|per[_ -]?day)[^\n]{0,60}(?:quota|limit)|(?:quota|limit)[^\n]{0,60}(?:daily|per[_ -]?day)|(?:requests?|tokens?)perday/i.test(errorBody);
  const unavailableBilling = /(?:prepay |billing )?credits? (?:are |is )?(?:depleted|exhausted)|billing (?:account )?(?:is )?(?:disabled|not enabled|inactive|required)|payment (?:required|failed)/i.test(errorBody);
  return dailyQuota || unavailableBilling;
}

function sanitizedTerminalGeminiError(error: Error) {
  const status = error instanceof GeminiError ? error.status : undefined;
  const message = status === 401 || status === 402 || status === 403
    ? "Gemini authentication or billing was rejected."
    : "Gemini quota or billing is temporarily unavailable.";
  return new GeminiError(message, status, false, true);
}

function uniqueModels(models: string[]) {
  return Array.from(new Set(models.map((model) => model.trim()).filter(Boolean)));
}

function geminiFailureReason(error: unknown) {
  if (error instanceof GeminiError) {
    if (error.message.includes("timed out")) return "Timeout";
    if (error.message.includes("empty response")) return "Empty response";
    if (error.status === 429) return "Quota or rate limit";
    if (error.status && error.status >= 500) return "Gemini service error";
    if (error.status && error.status >= 400) return "Gemini request rejected";
    return error.message;
  }

  if (error instanceof SyntaxError) return "JSON parse error";
  if (error instanceof Error) return error.message;
  return "Unknown error";
}

async function callGeminiOnce(model: string, parts: GeminiPart[], maxOutputTokens = 700, options: GeminiCallOptions = {}) {
  return providerGate("provider:gemini", () => callGeminiOnceReserved(model, parts, maxOutputTokens, options));
}

async function callGeminiOnceReserved(model: string, parts: GeminiPart[], maxOutputTokens = 700, options: GeminiCallOptions = {}) {
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  await assertAiProviderConsent("gemini");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  const generationConfig: Record<string, unknown> = {
    temperature: 0.25,
    maxOutputTokens
  };

  if (model.includes("2.5")) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  } else if (model.startsWith("gemini-3") && options.thinkingLevel) {
    generationConfig.thinkingConfig = { thinkingLevel: options.thinkingLevel };
  }

  if (options.responseMimeType) {
    generationConfig.responseMimeType = options.responseMimeType;
  }
  if (options.responseSchema) {
    generationConfig.responseSchema = options.responseSchema;
  }

  foodAiDebugLog("gemini_request", {
    model,
    responseMimeType: options.responseMimeType ?? "text/plain",
    hasResponseSchema: Boolean(options.responseSchema),
    maxOutputTokens,
    timeoutMs: options.timeoutMs ?? 20_000,
    textPartsChars: parts.filter((part): part is { text: string } => "text" in part).map((part) => part.text.length),
    imageCount: parts.filter((part) => "inlineData" in part).length
  });

  try {
    const response = await fetch(`${geminiBaseUrl}/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig
      })
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      const terminalAccess = isConfirmedGeminiQuotaOrBillingFailure(errorBody);
      throw new GeminiError(
        `Gemini ${model} request failed with status ${response.status}${errorBody ? `: ${errorBody.slice(0, 180)}` : ""}`,
        response.status,
        isRetryableGeminiStatus(response.status) && !terminalAccess,
        terminalAccess
      );
    }

    const data = (await response.json()) as GeminiResponse;
    const text = geminiText(data);
    foodAiDebugLog("gemini_response", {
      model,
      status: response.status,
      finishReason: data.candidates?.[0]?.finishReason,
      blockReason: data.promptFeedback?.blockReason,
      responseChars: text.length,
      responsePreview: text.slice(0, 400)
    });
    if (!text) {
      throw new GeminiError(`Gemini ${model} returned an empty response.`, undefined, true, false,
        safeGeminiFinishReason(data.candidates?.[0]?.finishReason));
    }

    return {
      text,
      finishReason: data.candidates?.[0]?.finishReason,
      blockReason: data.promptFeedback?.blockReason,
      usageMetadata: data.usageMetadata,
      rawResponse: env.NODE_ENV === "production" ? undefined : data
    };
  } catch (error) {
    if (error instanceof GeminiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new GeminiError("Gemini request timed out.", undefined, true);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGemini(parts: GeminiPart[], maxOutputTokens = 700) {
  const result = await callGeminiWithOptions(parts, maxOutputTokens);
  return result.text;
}

async function callGeminiWithOptions(parts: GeminiPart[], maxOutputTokens = 700, options: GeminiCallOptions = {}) {
  let lastError: unknown;
  const errors: string[] = [];
  const models = uniqueModels(options.models ?? [env.GEMINI_MODEL]);
  const attemptsPerModel = options.attemptsPerModel ?? 1;
  const responseMode = options.responseMimeType === "application/json" ? "JSON" : "Flexible";

  for (const [modelIndex, model] of models.entries()) {
    for (let attempt = 0; attempt < attemptsPerModel; attempt += 1) {
      const startedAtEpochMs = Date.now();
      const attemptNumber = (options.performanceTrace?.geminiAttempts.length ?? 0) + 1;
      try {
        const result = await callGeminiOnce(model, parts, maxOutputTokens, options);
        const endedAtEpochMs = Date.now();
        recordGeminiAttempt(options.performanceTrace, {
          attempt: attemptNumber,
          model,
          responseMode,
          startedAtEpochMs,
          endedAtEpochMs,
          success: true
        });
        return result;
      } catch (error) {
        if (error instanceof AiWorkBusyError) throw error;
        const endedAtEpochMs = Date.now();
        recordGeminiAttempt(options.performanceTrace, {
          attempt: attemptNumber,
          model,
          responseMode,
          startedAtEpochMs,
          endedAtEpochMs,
          success: false,
          failureReason: geminiFailureReason(error),
          status: error instanceof GeminiError ? error.status : undefined,
          timeout: error instanceof GeminiError && error.message.includes("timed out")
        });
        // A generic 429 may be a temporary model rate limit. Only proven daily
        // quota, billing, or credential failures should stop recovery attempts.
        if (isTerminalGeminiAccessError(error)) throw sanitizedTerminalGeminiError(error);
        const safeError = isTransientGeminiRateLimit(error)
          ? new GeminiError("Gemini is temporarily rate limited.", 429, true)
          : error;
        lastError = safeError;
        if (safeError instanceof Error) errors.push(safeError.message);
        const retryable = error instanceof GeminiError ? error.retryable : false;
        if (!retryable || attempt === attemptsPerModel - 1) {
          if (isTransientGeminiRateLimit(error) && modelIndex < models.length - 1) await sleep(700);
          break;
        }
        await sleep(700 * (attempt + 1));
      }
    }
  }

  if (errors.length) {
    if (lastError instanceof Error) throw lastError;
    throw new Error(`All Gemini models failed: ${errors.join(" | ")}`);
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini request failed.");
}

function dataUrlToGeminiPart(imageUrl: string): GeminiPart | null {
  const match = imageUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return {
    inlineData: {
      mimeType: match[1],
      data: match[2]
    }
  };
}

async function prepareFoodImageDataUrl(imageUrl: string) {
  if (dataUrlToGeminiPart(imageUrl)) return imageUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchPublicHttpUrl(imageUrl, { signal: controller.signal }, { maxRedirects: 3 });
    if (!response.ok) {
      throw new Error("Could not fetch image for Gemini analysis.");
    }

    const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (!contentType || !ALLOWED_IMAGE_TYPES.includes(contentType as (typeof ALLOWED_IMAGE_TYPES)[number])) {
      throw new Error("Could not fetch image for Gemini analysis.");
    }
    const buffer = await readResponseBufferLimited(response, MAX_IMAGE_BYTES);
    if (!buffer.length) throw new Error("Could not fetch image for Gemini analysis.");
    return `data:${contentType};base64,${buffer.toString("base64")}`;
  } finally {
    clearTimeout(timeout);
  }
}

async function urlToGeminiPart(imageUrl: string): Promise<GeminiPart> {
  const preparedImageUrl = await prepareFoodImageDataUrl(imageUrl);
  const part = dataUrlToGeminiPart(preparedImageUrl);
  if (!part) throw new Error("Could not fetch image for Gemini analysis.");
  return part;
}

async function estimateFoodWithGemini(imageUrl: string, performanceTrace?: FoodAiPerformanceTrace | null) {
  const imagePart = await urlToGeminiPart(imageUrl);
  const parts: GeminiPart[] = [
    imagePart,
    {
      text:
        "You are estimating food for a fitness accountability app. Identify the visible food and portion size from this photo, then estimate calories and macros. Prioritize Malaysia and Singapore foods when they match the image, such as " +
        LOCAL_FOODS.join(", ") +
        ". If the food is not local, identify it normally, for example croissant, eggs, oats, sandwich, pasta, coffee, fruit, dessert, chicken nuggets, sausage, hot dog, fries, burger, or mixed snack plate. Do not guess a local food unless it visually matches. If there are multiple visible foods, name the main items together, estimate the full visible portion, and mention portion assumptions in notes. Always return your best editable starter estimate for recognizable food; use lower confidence when unsure instead of refusing. Return only strict JSON with these exact keys: foodName, confidence, calories, proteinG, carbsG, fatG, notes. Use confidence from 0 to 1. The user can edit the estimate."
    }
  ];
  const strongerModels = uniqueModels([env.GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.0-flash"]);
  const rateLimitFallbackModel = strongerModels.find((model) => model !== env.GEMINI_MODEL) ?? env.GEMINI_MODEL;
  const foodEstimateResponseSchema = {
    type: "OBJECT",
    properties: {
      foodName: { type: "STRING" },
      confidence: { type: "NUMBER" },
      calories: { type: "NUMBER" },
      proteinG: { type: "NUMBER" },
      carbsG: { type: "NUMBER" },
      fatG: { type: "NUMBER" },
      notes: { type: "STRING" }
    },
    required: ["foodName", "confidence", "calories", "proteinG", "carbsG", "fatG", "notes"]
  };

  async function generateEstimate(models: string[], responseMimeType?: "application/json") {
    const result = await callGeminiWithOptions(parts, 700, {
      models,
      attemptsPerModel: 1,
      timeoutMs: 22_000,
      responseMimeType,
      responseSchema: responseMimeType === "application/json" ? foodEstimateResponseSchema : undefined,
      performanceTrace
    });
    const text = result.text;
    try {
      const estimate = timeFoodAiSyncStage(performanceTrace, "Gemini response parse", () => parseFoodEstimate(text), {
        responseMode: responseMimeType === "application/json" ? "JSON" : "Flexible",
        finishReason: result.finishReason,
        blockReason: result.blockReason
      });
      annotateLatestGeminiParse(performanceTrace, { success: true });
      return estimate;
    } catch (error) {
      foodAiErrorLog("food_estimate_parse_failed", {
        model: models.join(","),
        responseMode: responseMimeType === "application/json" ? "JSON" : "Flexible",
        finishReason: result.finishReason,
        blockReason: result.blockReason,
        responsePreview: text.slice(0, 500),
        rawResponse: env.NODE_ENV === "production" ? undefined : result.rawResponse,
        error: error instanceof Error ? error.message : "Unknown parse failure"
      });
      annotateLatestGeminiParse(performanceTrace, { success: false, failureReason: geminiFailureReason(error) });
      throw error;
    }
  }

  try {
    return await generateEstimate([env.GEMINI_MODEL], "application/json");
  } catch (error) {
    if (error instanceof AiWorkBusyError) throw error;
    if (isTerminalGeminiAccessError(error)) throw error;
    if (isTransientGeminiRateLimit(error)) {
      await sleep(700);
      return generateEstimate([rateLimitFallbackModel], "application/json");
    }
    foodAiErrorLog("primary_json_attempt_failed", {
      model: env.GEMINI_MODEL,
      error: error instanceof Error ? error.message : "Unknown error"
    });
  }

  try {
    const estimate = await generateEstimate([env.GEMINI_MODEL]);
    return {
      ...estimate,
      notes: `${estimate.notes} Ascend retried the scan with a more flexible response format.`
    };
  } catch (error) {
    if (error instanceof AiWorkBusyError) throw error;
    if (isTerminalGeminiAccessError(error)) throw error;
    if (isTransientGeminiRateLimit(error)) {
      await sleep(700);
      return generateEstimate([rateLimitFallbackModel]);
    }
    foodAiErrorLog("primary_flexible_attempt_failed", {
      model: env.GEMINI_MODEL,
      error: error instanceof Error ? error.message : "Unknown error"
    });
  }

  try {
    const estimate = await generateEstimate(strongerModels, "application/json");
    return {
      ...estimate,
      notes: `${estimate.notes} Ascend used a stronger backup AI model because the first scan was unclear.`
    };
  } catch (error) {
    if (error instanceof AiWorkBusyError) throw error;
    if (isTerminalGeminiAccessError(error)) throw error;
    // This stage already tried the bounded backup model list. A rate limit
    // here should not restart the same list with another response format.
    if (isTransientGeminiRateLimit(error)) throw error;
    foodAiErrorLog("backup_json_attempt_failed", {
      models: strongerModels,
      error: error instanceof Error ? error.message : "Unknown error"
    });
    const estimate = await generateEstimate(strongerModels);
    return {
      ...estimate,
      notes: `${estimate.notes} Ascend used a stronger backup AI model with a flexible response format.`
    };
  }
}

const portionAwareFoodResponseSchema = {
  type: "OBJECT",
  properties: {
    mealName: { type: "STRING" },
    overallConfidence: { type: "NUMBER" },
    portionEstimationConfidence: { type: "NUMBER" },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          normalizedHint: { type: "STRING" },
          estimatedQuantity: { type: "NUMBER", nullable: true },
          unit: { type: "STRING", enum: ["g", "ml", "piece", "slice", "serving"] },
          quantityConfidence: { type: "NUMBER" },
          foodConfidence: { type: "NUMBER" },
          visiblePortionLabel: { type: "STRING", enum: ["small", "regular", "large", "unknown"] },
          consumptionEvidence: {
            type: "STRING",
            enum: ["visible_food", "opened_or_served_condiment", "intended_packaged_food", "sealed_packaging_only"]
          },
          preparation: { type: "STRING", nullable: true },
          notes: { type: "STRING", nullable: true },
          nutritionForVisibleQuantity: {
            type: "OBJECT",
            properties: {
              calories: { type: "NUMBER" },
              proteinG: { type: "NUMBER" },
              carbsG: { type: "NUMBER" },
              fatG: { type: "NUMBER" }
            },
            required: ["calories", "proteinG", "carbsG", "fatG"]
          }
        },
        required: [
          "name", "normalizedHint", "estimatedQuantity", "unit", "quantityConfidence", "foodConfidence",
          "visiblePortionLabel", "consumptionEvidence", "preparation", "notes", "nutritionForVisibleQuantity"
        ]
      }
    },
    clarificationRequired: { type: "BOOLEAN" },
    clarification: { type: "STRING", nullable: true }
  },
  required: ["mealName", "overallConfidence", "portionEstimationConfidence", "items", "clarificationRequired", "clarification"]
};

const portionAwareFoodPrompt =
  "You are the vision estimator for Ascend, a fitness accountability app. Analyse this specific meal photograph, not a generic serving. " +
  "First identify the intended meal subject: the dominant foreground food or drink that is centered, actively presented, or contained on the same plate, bowl, cup, or takeaway container. Exclude unrelated background drinks, food on adjacent plates or tables, scene props, and partially cropped edge items unless they are clearly part of that same intended meal. Do not combine everything visible in a restaurant scene into one log. " +
  "Identify edible food visibly present. A clearly centered, readable, ready-to-eat packaged food or drink may be the intended subject even when its contents are sealed: identify the product from its name on the package and mark it intended_packaged_food. This applies to a photographed packaged cream roll, for example. Do not treat a printed product photo as evidence of the actual portion. If pack size or nutrition facts are unreadable, use one honest standard-serving fallback (estimatedQuantity null, unit serving, low quantityConfidence); do not invent label values. Do not infer food from unrelated branding, wrappers, empty containers, or incidental sealed condiment sachets. Mark incidental sealed condiment packets as sealed_packaging_only. Use opened_or_served_condiment only when condiment is visibly dispensed or its container is visibly open for this meal. If no identifiable intended food exists, return an empty items array. " +
  "Estimate how much of each edible component is actually visible. Use grams for solid foods, milliliters for drinks or soups, and pieces or slices when individual items can be counted reliably. For 20 or fewer clearly visible countable items, use the exact visible count with unit piece or slice instead of converting the portion to a generic gram serving. Count only distinct visible items; never invent additional pieces that might be hidden under overlaps or packaging. If overlap makes the exact count genuinely uncertain, use a cautious visible gram estimate and lower quantityConfidence instead of claiming an exact piece count. This includes a small number of fries, nuggets, dumplings, sushi pieces, eggs, or fruit pieces. For example, five visible fries should be 5 pieces with nutrition for those five fries, not 100g or a regular serving. " +
  "Do not simply return a standard serving. Use only visible portion cues such as countable pieces, cups, containers, plate or bowl context, thickness, perspective, and typical edible dimensions. Do not claim the food was measured. " +
  "For mixed meals, separate sensible components such as rice, chicken, sauce, egg, and vegetables without over-fragmenting garnish. Prioritize Malaysia and Singapore food identity when the image supports it, including " +
  LOCAL_FOODS.join(", ") +
  ". For every item, nutritionForVisibleQuantity must contain calories, protein, carbs, and fat for exactly that item's estimatedQuantity and unit, not for a generic serving. If estimatedQuantity is null, nutritionForVisibleQuantity may represent one honest standard-serving fallback. " +
  "mealName must describe the intended food or drink, never the restaurant category or surrounding packaging. " +
  "Food identity confidence and quantity confidence are separate values from 0 to 1. If an amount cannot be inferred safely, set estimatedQuantity to null, unit to serving, visiblePortionLabel to unknown, and lower quantityConfidence. " +
  "Account cautiously for visually supported preparation such as frying or creamy sauce, but do not invent exact hidden oil or ingredients. clarificationRequired should be true only when one short answer would materially change calories. " +
  "Use sensible rounded quantities such as 185g or 250ml, never false precision. Return only JSON matching the required schema.";

const PORTION_AWARE_CACHE_VERSION = "portion-aware-production-v1";

async function portionAwareEstimateFromText(text: string) {
  const parsed = parseJsonObject(text);
  return buildPortionAwareEstimate(parsePortionAwareVisionResponse(parsed));
}

async function estimateFoodWithGeminiPortionAware(imageUrl: string, performanceTrace?: FoodAiPerformanceTrace | null) {
  const imagePart = await urlToGeminiPart(imageUrl);
  const parts: GeminiPart[] = [imagePart, { text: portionAwareFoodPrompt }];

  // Gemini counts reasoning and JSON against the same output limit. Leave room
  // for a multi-item meal while keeping image-analysis reasoning bounded.
  const result = await callGeminiWithOptions(parts, 4096, {
    models: [env.GEMINI_MODEL],
    attemptsPerModel: 1,
    timeoutMs: 22_000,
    thinkingLevel: "low",
    responseMimeType: "application/json",
    responseSchema: portionAwareFoodResponseSchema,
    performanceTrace
  });
  try {
    if (result.finishReason === "MAX_TOKENS") {
      throw new FoodAiError("Food AI returned an incomplete response. Please try again.", "invalid_json", "Gemini reached the photo response token limit.");
    }
    const estimate = await timeFoodAiStage(performanceTrace, "Portion response validation and scaling", () => portionAwareEstimateFromText(result.text), {
      responseMode: "JSON",
      finishReason: result.finishReason,
      blockReason: result.blockReason
    });
    annotateLatestGeminiParse(performanceTrace, { success: true });
    return estimate;
  } catch (error) {
    if (error instanceof NoFoodDetectedError) {
      annotateLatestGeminiParse(performanceTrace, { success: true });
      throw error;
    }
    annotateLatestGeminiParse(performanceTrace, { success: false, failureReason: geminiFailureReason(error) });
    foodAiErrorLog("portion_food_estimate_parse_failed", {
      model: env.GEMINI_MODEL,
      responseMode: "JSON",
      finishReason: result.finishReason,
      responsePreview: result.text.slice(0, 500),
      error: error instanceof Error ? error.message : "Unknown parse failure"
    });
    throw error;
  }
}

async function estimateFoodWithOpenAI(imageUrl: string) {
  if (!openaiClient) return demoFoodEstimate();
  const preparedImageUrl = await prepareFoodImageDataUrl(imageUrl);

  await assertAiProviderConsent("openai");
  const response = await openaiClient.responses.create({
    model: env.OPENAI_MODEL,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text:
              "Estimate calories and macros from this food photo. Prioritize Malaysia and Singapore foods such as " +
              LOCAL_FOODS.join(", ") +
              ". Return strict JSON with foodName, confidence, calories, proteinG, carbsG, fatG, notes. The user can edit the estimate."
          },
          { type: "input_image", image_url: preparedImageUrl, detail: "auto" }
        ]
      }
    ]
  });

  return parseFoodEstimate(response.output_text);
}

async function estimateFoodWithOpenAIPortionAware(imageUrl: string) {
  if (!openaiClient) return demoFoodEstimate();
  const preparedImageUrl = await prepareFoodImageDataUrl(imageUrl);
  await assertAiProviderConsent("openai");
  const response = await openaiClient.responses.create({
    model: env.OPENAI_MODEL,
    input: [{
      role: "user",
      content: [
        { type: "input_text", text: `${portionAwareFoodPrompt} Use camelCase property names exactly.` },
        { type: "input_image", image_url: preparedImageUrl, detail: "auto" }
      ]
    }]
  });
  return portionAwareEstimateFromText(response.output_text);
}

async function estimateFoodTextWithGemini(description: string) {
  const prompt =
    "You are estimating nutrition for a fitness accountability app from a short food description, not a photo. Identify all foods mentioned, infer a realistic common portion only when the user does not specify one, and estimate calories and macros. Prioritize Malaysia and Singapore foods when they match the description, such as " +
    LOCAL_FOODS.join(", ") +
    ". Accept short natural entries like chicken rice, nasi lemak + fried chicken, 2 eggs and toast, protein shake, chicken breast 200g, banana, burger and fries. Do not ask follow-up questions. Return only strict JSON with these exact keys: foodName, confidence, calories, proteinG, carbsG, fatG, notes. Use confidence from 0 to 1. In notes, briefly state the portion assumption. User entry: " +
    description;
  const responseSchema = {
    type: "OBJECT",
    properties: {
      foodName: { type: "STRING" },
      confidence: { type: "NUMBER" },
      calories: { type: "NUMBER" },
      proteinG: { type: "NUMBER" },
      carbsG: { type: "NUMBER" },
      fatG: { type: "NUMBER" },
      notes: { type: "STRING" }
    },
    required: ["foodName", "confidence", "calories", "proteinG", "carbsG", "fatG", "notes"]
  };

  let lastError: unknown;
  // Parse inside the model loop so incomplete HTTP 200 responses also fall
  // back. Gemini's output budget includes reasoning as well as the final JSON.
  const models = uniqueModels([env.GEMINI_MODEL, "gemini-2.5-flash"]);
  for (const [modelIndex, model] of models.entries()) {
    try {
      const result = await callGeminiWithOptions([{ text: prompt }], 2048, {
        models: [model],
        attemptsPerModel: models.length === 1 ? 2 : 1,
        timeoutMs: 18_000,
        thinkingLevel: "low",
        responseMimeType: "application/json",
        responseSchema
      });
      if (result.finishReason === "MAX_TOKENS") {
        throw new FoodAiError("Food AI returned an incomplete response.", "invalid_json", "Gemini stopped at MAX_TOKENS.");
      }
      return parseFoodEstimate(result.text);
    } catch (error) {
      lastError = error;
      if (isTerminalGeminiAccessError(error)) throw error;
      if (isTransientGeminiRateLimit(error) && modelIndex < models.length - 1) await sleep(700);
      foodAiErrorLog("food_text_json_attempt_failed", {
        model,
        error: error instanceof Error ? error.message : "Unknown error"
      });
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Food AI text estimation failed.");
}

async function estimateFoodTextWithOpenAI(description: string) {
  if (!openaiClient) return demoFoodEstimate();

  await assertAiProviderConsent("openai");
  const response = await openaiClient.responses.create({
    model: env.OPENAI_MODEL,
    input: [
      {
        role: "user",
        content:
          "Estimate calories and macros from this short food description. Identify all foods, infer common portions when unspecified, prioritize Malaysia and Singapore foods when relevant, and return strict JSON with foodName, confidence, calories, proteinG, carbsG, fatG, notes. User entry: " +
          description
      }
    ]
  });

  return parseFoodEstimate(response.output_text);
}

function classifyFoodAiError(error: unknown): FoodAiError {
  if (error instanceof FoodAiError) return error;
  if (error instanceof NoFoodDetectedError) {
    return new FoodAiError(error.message, "no_food_detected", error.message);
  }
  if (error instanceof GeminiError) {
    if (error.message.includes("timed out")) {
      return new FoodAiError("Food AI timed out while reading this image.", "timeout", error.message);
    }
    if (error.message.includes("empty response")) {
      return new FoodAiError("Food AI returned an empty result for this image.", "empty_response", error.message);
    }
    if (error.status === 429) {
      return new FoodAiError("Food AI is temporarily rate limited.", "service", error.message);
    }
    if (error.status && error.status >= 500) {
      return new FoodAiError("Food AI is temporarily unavailable.", "service", error.message);
    }
    if (error.status && error.status >= 400) {
      return new FoodAiError("Food AI request was rejected.", "request_rejected", error.message);
    }
    return new FoodAiError("Food AI request failed.", "unknown", error.message);
  }
  if (error instanceof SyntaxError) {
    return new FoodAiError("Food AI returned a malformed response.", "invalid_json", error.message);
  }
  if (error instanceof Error) {
    if (/Could not fetch image/i.test(error.message)) {
      return new FoodAiError("Ascend could not prepare the image for AI analysis.", "network", error.message);
    }
    if (/quota|billing|RESOURCE_EXHAUSTED|429/i.test(error.message)) {
      return new FoodAiError("Food AI is temporarily unavailable because Gemini quota or billing is exhausted.", "service", error.message);
    }
    if (/All Gemini models failed:/i.test(error.message)) {
      return new FoodAiError("Food AI could not complete reliably across Gemini attempts.", "service", error.message);
    }
    return new FoodAiError("Food AI failed unexpectedly.", "unknown", error.message);
  }
  return new FoodAiError("Food AI failed unexpectedly.", "unknown", "Unknown error");
}

function shouldUseFoodFallback(estimate: FoodEstimate) {
  if (estimate.analysisVersion === "portion_aware_v1" && estimate.items?.length && estimate.calories > 0) return false;
  return estimate.confidence <= 0.35 && /mixed|snack plate|meal or snack plate|food item/i.test(estimate.foodName);
}

export async function readFoodNutritionLabel(imageDataUrl: string, context: {
  userId: string;
  gymId?: string | null;
  timezoneOffsetMinutes?: number;
  findPanel?: boolean;
  cropped?: boolean;
}): Promise<FoodNutritionLabelReading> {
  if (!providerConfigured()) throw new Error("Food label AI is unavailable.");
  return withAiWorkLease(`food-ai:${context.userId}`, async () => {
    await assertFoodAiAllowance(context.userId, context.timezoneOffsetMinutes);
    const image = dataUrlToGeminiPart(imageDataUrl);
    if (!image) throw new Error("Invalid label photo.");
    const provider = env.AI_PROVIDER;
    const model = provider === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL;
    const prompt = context.findPanel ? foodLabelPanelPrompt : foodLabelVisionPrompt;
    const responseSchema = context.findPanel ? foodLabelPanelResponseSchema : foodLabelVisionResponseSchema;
    const thinkingLevel = context.cropped && !context.findPanel && model === "gemini-3.6-flash" ? "minimal" : "low";
    const result = provider === "gemini"
      ? await callGeminiWithOptions([{ text: prompt }, image], 2048, {
          models: [model], attemptsPerModel: 1, timeoutMs: 22_000, thinkingLevel,
          responseMimeType: "application/json", responseSchema
        })
      : await providerGate("provider:openai", async () => {
          await assertAiProviderConsent("openai");
          const response = await openaiClient!.responses.create({
            model,
            input: [{ role: "user", content: [
              { type: "input_text", text: prompt },
              { type: "input_image", image_url: imageDataUrl, detail: "high" }
            ] }]
          }, { timeout: 22_000, maxRetries: 0 });
          return { text: response.output_text };
        });
    await logAiUsage({
      userId: context.userId, gymId: context.gymId, eventType: "food_image_analysis",
      provider, model, status: "success", metadata: { source: "barcode_label" }
    });
    const reading = parseJsonObject(result.text);
    return context.findPanel ? validateFoodLabelPanelReading(reading) : validateFoodLabelReading(reading);
  });
}

export async function estimateFoodFromImage(imageUrl: string, context: Parameters<typeof estimateFoodFromImageReserved>[1] = {}) {
  return context.userId
    ? withAiWorkLease(`food-ai:${context.userId}`, () => estimateFoodFromImageReserved(imageUrl, context))
    : estimateFoodFromImageReserved(imageUrl, context);
}

async function estimateFoodFromImageReserved(
  imageUrl: string,
  context: {
    userId?: string | null;
    gymId?: string | null;
    performanceTrace?: FoodAiPerformanceTrace | null;
    timezoneOffsetMinutes?: number;
    portionAware?: boolean;
  } = {}
): Promise<FoodEstimate> {
  const imageHash = timeFoodAiSyncStage(context.performanceTrace, "Image hash calculation", () =>
    imageUrl.startsWith("data:image/") ? imageHashFromDataUrl(imageUrl) : null
  );
  const cacheHash = imageHash && context.portionAware
    ? createHash("sha256").update(`${imageHash}:${PORTION_AWARE_CACHE_VERSION}`).digest("hex")
    : imageHash;
  if (cacheHash) {
    const cached = await timeFoodAiStage(context.performanceTrace, "Cache lookup", () => getCachedFoodEstimate(cacheHash));
    if (cached) {
      await timeFoodAiStage(context.performanceTrace, "AI usage logging", () => logAiUsage({
        ...context,
        eventType: "food_image_analysis",
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        status: "cache_hit",
        cacheHit: true,
        metadata: { imageHash }
      }));
      return cached;
    }
  }

  if (!providerConfigured()) {
    await timeFoodAiStage(context.performanceTrace, "AI usage logging", () => logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "fallback",
      metadata: { reason: "provider_not_configured", imageHash }
    }));
    return demoFoodEstimate();
  }

  if (context.userId) {
    await timeFoodAiStage(context.performanceTrace, "Allowance lookup", () => assertFoodAiAllowance(context.userId!, context.timezoneOffsetMinutes));
  }

  try {
    const analyzeWithProvider = async () => env.AI_PROVIDER === "gemini"
      ? context.portionAware
        ? estimateFoodWithGeminiPortionAware(imageUrl, context.performanceTrace)
        : estimateFoodWithGemini(imageUrl, context.performanceTrace)
      : env.AI_PROVIDER === "openai"
        ? context.portionAware
          ? estimateFoodWithOpenAIPortionAware(imageUrl)
          : estimateFoodWithOpenAI(imageUrl)
        : Promise.resolve({
            ...demoFoodEstimate(),
            notes: "Starter estimate. Live AI image analysis is temporarily unavailable."
          });
    const rawEstimate = context.portionAware && cacheHash
      ? await runPortionAnalysisSingleFlight(cacheHash, analyzeWithProvider)
      : await analyzeWithProvider();
    const estimate = context.portionAware
      ? rawEstimate
      : await timeFoodAiStage(context.performanceTrace, "Local food normalization", () => normalizeWithLocalFoodDatabase(rawEstimate));

    if (shouldUseFoodFallback(estimate)) {
      const fallbackEstimate = starterFoodEstimate(estimate.notes || "The AI could not classify this photo confidently.");
      await timeFoodAiStage(context.performanceTrace, "AI usage logging", () => logAiUsage({
        ...context,
        eventType: "food_image_analysis",
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        status: "fallback",
        metadata: { imageHash, confidence: estimate.confidence, foodName: estimate.foodName, reason: "low_confidence_classification" }
      }));
      return fallbackEstimate;
    }

    if (cacheHash && estimate.confidence >= 0.5 && estimate.calories > 0) {
      await timeFoodAiStage(context.performanceTrace, "Cache write", () => saveFoodEstimateCache({
        imageHash: cacheHash,
        estimate,
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        source: estimate.analysisVersion === "portion_aware_v1"
          ? "portion_aware_v1"
          : estimate.notes.includes("local food database") ? "local_food_match" : "ai"
      }));
    }

    await timeFoodAiStage(context.performanceTrace, "AI usage logging", () => logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "success",
      metadata: {
        imageHash,
        confidence: estimate.confidence,
        foodName: estimate.foodName,
        analysisVersion: estimate.analysisVersion,
        itemCount: estimate.items?.length,
        portionConfidence: estimate.portionConfidence,
        portionFallback: estimate.portionFallback
      }
    }));

    return estimate;
  } catch (error) {
    if (error instanceof AiWorkBusyError) throw error;
    const classified = classifyFoodAiError(error);
    foodAiErrorLog("food_analysis_failed", {
      category: classified.category,
      status: error instanceof GeminiError ? error.status : undefined,
      message: classified.message,
      technicalDetail: classified.technicalDetail,
      imageHash,
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL
    });
    await timeFoodAiStage(context.performanceTrace, "AI usage logging", () => logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "error",
      metadata: { imageHash, error: classified.technicalDetail ?? classified.message, category: classified.category }
    }));
    throw classified;
  }

}

export async function estimateFoodFromText(description: string, context: Parameters<typeof estimateFoodFromTextReserved>[1] = {}) {
  return context.userId
    ? withAiWorkLease(`food-ai:${context.userId}`, () => estimateFoodFromTextReserved(description, context))
    : estimateFoodFromTextReserved(description, context);
}

async function estimateFoodFromTextReserved(
  description: string,
  context: { userId?: string | null; gymId?: string | null; timezoneOffsetMinutes?: number } = {}
): Promise<FoodEstimate> {
  const trimmed = description.trim().replace(/\s+/g, " ").slice(0, 500);
  if (context.userId) {
    await assertFoodAiAllowance(context.userId, context.timezoneOffsetMinutes);
  }

  if (!providerConfigured()) {
    await logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "fallback",
      metadata: { source: "manual_text", reason: "provider_not_configured", descriptionLength: trimmed.length }
    });
    return {
      ...demoFoodEstimate(),
      foodName: trimmed,
      notes: "Live AI text analysis is temporarily unavailable. Please enter the macros manually before saving."
    };
  }

  try {
    const rawEstimate =
      env.AI_PROVIDER === "gemini"
        ? await estimateFoodTextWithGemini(trimmed)
        : env.AI_PROVIDER === "openai"
          ? await estimateFoodTextWithOpenAI(trimmed)
          : {
              ...demoFoodEstimate(),
              foodName: trimmed,
              notes: "Starter estimate. Live AI text analysis is temporarily unavailable."
            };
    const estimate = await normalizeWithLocalFoodDatabase(rawEstimate);
    await logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "success",
      metadata: { source: "manual_text", confidence: estimate.confidence, foodName: estimate.foodName, descriptionLength: trimmed.length }
    });
    return estimate;
  } catch (error) {
    if (error instanceof AiWorkBusyError) throw error;
    const classified = classifyFoodAiError(error);
    foodAiErrorLog("food_text_analysis_failed", {
      category: classified.category,
      status: error instanceof GeminiError ? error.status : undefined,
      message: classified.message,
      technicalDetail: classified.technicalDetail,
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL
    });
    await logAiUsage({
      ...context,
      eventType: "food_image_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "error",
      metadata: { source: "manual_text", error: classified.technicalDetail ?? classified.message, category: classified.category }
    });
    throw classified;
  }
}

export async function extractBodyCompositionFromImages(imageDataUrls: string[]) {
  if (env.AI_PROVIDER !== "gemini" || !env.GEMINI_API_KEY) {
    bodyCompositionErrorLog("configuration_missing", {
      aiProvider: env.AI_PROVIDER,
      hasGeminiKey: Boolean(env.GEMINI_API_KEY)
    });
    return bodyCompositionFallbackDraft("Gemini Flash Vision is not configured right now.");
  }
  if (imageDataUrls.length < 1 || imageDataUrls.length > 6) {
    throw new BodyCompositionExtractionError("Upload between 1 and 6 scan images.", "request");
  }

  const imageByteSizes = imageDataUrls.map((imageUrl) => Buffer.byteLength(imageUrl, "utf8"));
  bodyCompositionDebugLog("request_start", {
    model: env.GEMINI_MODEL,
    imageCount: imageDataUrls.length,
    imageByteSizes,
    totalRequestBytes: imageByteSizes.reduce((sum, size) => sum + size, 0)
  });

  const imageParts = imageDataUrls.map((imageUrl) => {
    const part = dataUrlToGeminiPart(imageUrl);
    if (!part) throw new BodyCompositionExtractionError("Body scan images must be JPEG, PNG, or WebP data URLs.", "request");
    return part;
  });
  const prompt = buildBodyCompositionAiPrompt();
  bodyCompositionDebugLog("gemini_request", {
    model: env.GEMINI_MODEL,
    responseMimeType: "application/json",
    temperature: 0.25,
    maxOutputTokens: 1600,
    promptChars: prompt.length,
    imageMimeTypes: imageParts.map((part) => "inlineData" in part ? part.inlineData.mimeType : "text")
  });
  try {
    const startedAt = Date.now();
    const result = await callGeminiWithOptions([
      ...imageParts,
      { text: prompt }
    ], 1600, {
      models: [env.GEMINI_MODEL],
      attemptsPerModel: 2,
      timeoutMs: 25_000,
      responseMimeType: "application/json"
    });
    const text = result.text;
    bodyCompositionDebugLog("gemini_response", {
      durationMs: Date.now() - startedAt,
      responseChars: text.length,
      responsePreview: text.slice(0, 500),
      rawResponse: env.NODE_ENV === "production" ? undefined : text
    });

    return parseBodyCompositionExtraction(text);
  } catch (error) {
    const classified = classifyBodyCompositionError(error);
    bodyCompositionErrorLog("primary_attempt_failed", {
      category: classified.category,
      message: classified.message,
      technicalDetail: classified.technicalDetail
    });
    if (imageParts.length === 1) {
      return bodyCompositionFallbackDraft(classified.message);
    }
    const partials = [];
    const failedImages: number[] = [];
    for (const [index, imagePart] of imageParts.entries()) {
      try {
        const startedAt = Date.now();
        const result = await callGeminiWithOptions([imagePart, { text: prompt }], 1200, {
          models: [env.GEMINI_MODEL],
          attemptsPerModel: 1,
          timeoutMs: 18_000,
          responseMimeType: "application/json"
        });
        const text = result.text;
        bodyCompositionDebugLog("single_image_response", {
          imageIndex: index,
          durationMs: Date.now() - startedAt,
          responseChars: text.length,
          responsePreview: text.slice(0, 300),
          rawResponse: env.NODE_ENV === "production" ? undefined : text
        });
        partials.push(parseBodyCompositionExtraction(text));
      } catch (partialError) {
        const partialClassified = classifyBodyCompositionError(partialError);
        failedImages.push(index + 1);
        bodyCompositionErrorLog("single_image_failed", {
          imageIndex: index,
          category: partialClassified.category,
          message: partialClassified.message,
          technicalDetail: partialClassified.technicalDetail
        });
        // The review screen still allows manual entry for fields missing from failed images.
      }
    }
    if (!partials.length) {
      return bodyCompositionFallbackDraft(classified.message);
    }
    return {
      ...mergeBodyCompositionDrafts(partials),
      notes: failedImages.length
        ? `Ascend merged values from the readable scan images. Image ${failedImages.join(", ")} could not be read reliably. Please manually confirm any missing fields.`
        : "Ascend merged values from the readable scan images. Please manually confirm any missing fields."
    };
  }
}

async function createTextReply(systemPrompt: string, userPrompt: string, fallback: string, maxOutputTokens?: number, requireCompleteJson = false, responseSchema?: Record<string, unknown>) {
  if (!providerConfigured()) {
    if (requireCompleteJson) throw new Error("AI provider unavailable");
    return fallback;
  }

  if (env.AI_PROVIDER === "gemini") {
    if (requireCompleteJson) {
      const result = await callGeminiWithOptions([{ text: `${systemPrompt}\n\n${userPrompt}` }], maxOutputTokens ?? 4096, {
        thinkingLevel: "low", responseMimeType: "application/json", responseSchema, timeoutMs: 22_000
      });
      if (result.finishReason !== "STOP") throw new IncompleteWorkoutResponseError(safeGeminiFinishReason(result.finishReason));
      return result.text;
    }
    try {
      return await callGemini([{ text: `${systemPrompt}\n\n${userPrompt}` }], maxOutputTokens ?? 1400);
    } catch {
      return fallback;
    }
  }

  if (env.AI_PROVIDER === "openai" && openaiClient) {
    await assertAiProviderConsent("openai");
    const response = await openaiClient.responses.create({
      model: env.OPENAI_MODEL,
      ...(maxOutputTokens ? { max_output_tokens: maxOutputTokens } : {}),
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    });

    if (requireCompleteJson && response.status !== "completed") throw new Error("Incomplete workout response");
    return response.output_text;
  }

  if (requireCompleteJson) throw new Error("AI provider unavailable");
  return fallback;
}

type BodyScanCoachingReply = {
  text: string;
  source: "ai" | "fallback";
  provider: string;
  model: string | null;
};

async function createBodyScanCoachingReply(
  systemPrompt: string,
  userPrompt: string,
  fallback: string,
  maxOutputTokens: number
): Promise<BodyScanCoachingReply> {
  const provider = env.AI_PROVIDER;
  const model = provider === "gemini" ? env.GEMINI_MODEL : provider === "openai" ? env.OPENAI_MODEL : null;
  if (!providerConfigured()) return { text: fallback, source: "fallback", provider, model };

  try {
    if (provider === "gemini") {
      const response = await callGeminiWithOptions([{ text: `${systemPrompt}\n\n${userPrompt}` }], maxOutputTokens, {
        attemptsPerModel: 1,
        timeoutMs: 15_000,
        responseMimeType: "application/json"
      });
      return { text: response.text, source: "ai", provider, model };
    }

    if (provider === "openai" && openaiClient) {
      await assertAiProviderConsent("openai");
      const response = await openaiClient.responses.create({
        model: env.OPENAI_MODEL,
        max_output_tokens: maxOutputTokens,
        input: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      }, { timeout: 15_000 });
      return { text: response.output_text, source: "ai", provider, model };
    }
  } catch {
    return { text: fallback, source: "fallback", provider, model };
  }

  return { text: fallback, source: "fallback", provider, model };
}

export async function createWorkoutDebriefProviderReply(
  systemPrompt: string,
  userPrompt: string
): Promise<WorkoutDebriefProviderReply> {
  if (!providerConfigured()) throw new Error("Workout debrief AI provider is not configured.");

  if (env.AI_PROVIDER === "gemini") {
    const response = await callGeminiWithOptions([{ text: `${systemPrompt}\n\n${userPrompt}` }], 360, {
      models: [env.GEMINI_MODEL],
      attemptsPerModel: 1,
      timeoutMs: 10_000,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          accomplishment: { type: "STRING" },
          observation: { type: "STRING" },
          recoveryGuidance: { type: "STRING" },
          nextConsideration: { type: "STRING" },
          debrief: { type: "STRING" }
        },
        required: ["accomplishment", "observation", "recoveryGuidance", "nextConsideration", "debrief"]
      }
    });
    return { text: response.text, provider: "gemini", model: env.GEMINI_MODEL };
  }

  if (env.AI_PROVIDER === "openai" && openaiClient) {
    await assertAiProviderConsent("openai");
    const response = await openaiClient.responses.create({
      model: env.OPENAI_MODEL,
      max_output_tokens: 360,
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    }, { timeout: 10_000 });
    return { text: response.output_text, provider: "openai", model: env.OPENAI_MODEL };
  }

  throw new Error("Workout debrief AI provider is not supported.");
}

export function createBodyScanExplanationReply(facts: unknown, fallbackJson: string) {
  const systemPrompt = [
    "You are Coach Zoe inside Ascend. Translate one confirmed body-composition scan into plain, calm fitness coaching for an everyday person.",
    "The supplied JSON is the only source of truth. Never invent, recalculate, diagnose, or introduce a number that is not supplied.",
    "This is a first-scan baseline, so do not claim progress, decline, trends, comparisons, or that a reading is medically healthy or unhealthy.",
    "Explain what the available readings mean in context of the member's stated goal without using clinical jargon.",
    "Describe skeletal muscle mass as the member's current machine reading, never as the amount they can potentially build. Do not label any value good, bad, high, low, optimal, or concerning unless that interpretation is explicitly supplied.",
    "Return strict JSON with keys: headline, summary, importantNumbers, priorities, measurementNote, nextScanGuidance, safetyNote.",
    "importantNumbers must contain 2 or 3 objects with label, value, meaning. priorities must contain 2 or 3 objects with title and action.",
    "The total across every JSON string value, including labels and values, must be 150 to 190 words. Count and shorten it before returning. Keep every sentence useful.",
    "Mention that small body-composition readings can vary with hydration, food, glycogen, recent training, and time of day.",
    "Use the supplied recommendedRescanWindowWeeks for nextScanGuidance. Do not introduce a different interval.",
    "Do not make medical claims or prescribe an exact calorie intake."
  ].join(" ");
  return createBodyScanCoachingReply(systemPrompt, `Confirmed scan facts:\n${JSON.stringify(facts)}`, fallbackJson, 900);
}

export function createBodyScanFollowUpReply(input: { facts: unknown; explanation: unknown; question: string; fallbackJson: string }) {
  const systemPrompt = [
    "You are Coach Zoe answering one follow-up question about a confirmed first body-composition scan.",
    "Use only the supplied scan facts and cached explanation. Never invent numbers, trends, diagnoses, or comparisons.",
    "Answer the actual question in warm, plain language in no more than 120 words.",
    "If the scan cannot support the requested conclusion, say so clearly and explain what can be concluded.",
    "Return strict JSON with one key: answer."
  ].join(" ");
  return createBodyScanCoachingReply(systemPrompt, JSON.stringify({ facts: input.facts, explanation: input.explanation, question: input.question }), input.fallbackJson, 500);
}

export const TODAY_PRIORITY_PROMPT_VERSION = "today-priority-referee-v2";
export const TODAY_PRIORITY_LEGACY_PROMPT_VERSION = "today-priority-legacy-v1";

type TodayPriorityRefinementInput = {
  candidates: Array<{
    key: "Meal" | "Water" | "Movement";
    title: string;
    reason: string;
    href: string;
    cta: string;
    rank: number;
  }>;
  facts: unknown;
};

async function requestTodayPriorityRefinement(prompt: string, promptVersion: string) {
  try {
    if (env.AI_PROVIDER === "gemini") {
      const response = await callGeminiWithOptions([{ text: prompt }], 180, {
        attemptsPerModel: 1,
        timeoutMs: 2_500,
        responseMimeType: "application/json"
      });
      return response.text;
    }
    if (env.AI_PROVIDER === "openai" && openaiClient) {
      await assertAiProviderConsent("openai");
      const response = await openaiClient.responses.create({
        model: env.OPENAI_MODEL,
        input: [{ role: "user", content: prompt }]
      }, { timeout: 2_500 });
      return response.output_text;
    }
    return null;
  } catch (error) {
    dailyCoachingTelemetry("refinement_provider_failed", {
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      promptVersion,
      ...safeDailyCoachingError(error)
    }, "warn");
    return null;
  }
}

export async function refineTodayPriority(input: TodayPriorityRefinementInput) {
  if (!providerConfigured() || input.candidates.length < 2) return null;

  const prompt =
    "You are the judgement layer for Ascend's Today screen. Deterministic safety rules have already removed inappropriate actions. " +
    "Choose exactly one supplied candidate based on the member's current facts. Never introduce another category. Habits are not a core Today priority. " +
    "A workout yesterday or poor sleep should favor gentle movement rather than hard training. Keep the wording human and specific. " +
    "Return strict JSON only with selectedKey. Do not rewrite the supplied candidate because Ascend refreshes its wording from live data.\n\n" +
    `Current facts: ${JSON.stringify(input.facts)}\nEligible candidates: ${JSON.stringify(input.candidates.map(({ key, title, reason, rank }) => ({ key, title, reason, rank })))}`;

  const reply = await requestTodayPriorityRefinement(prompt, TODAY_PRIORITY_PROMPT_VERSION);
  if (!reply) return null;

  try {
    const parsed = parseJsonObject(reply);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      dailyCoachingTelemetry("refinement_response_invalid", {
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        promptVersion: TODAY_PRIORITY_PROMPT_VERSION,
        failureStage: "json_shape"
      }, "warn");
      return null;
    }
    const result = parsed as Record<string, unknown>;
    const selected = input.candidates.find((candidate) => candidate.key === result.selectedKey);
    if (!selected) {
      dailyCoachingTelemetry("refinement_response_invalid", {
        provider: env.AI_PROVIDER,
        model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
        promptVersion: TODAY_PRIORITY_PROMPT_VERSION,
        failureStage: "candidate_selection"
      }, "warn");
      return null;
    }
    return selected;
  } catch (error) {
    dailyCoachingTelemetry("refinement_response_invalid", {
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      promptVersion: TODAY_PRIORITY_PROMPT_VERSION,
      failureStage: "response_parse",
      ...safeDailyCoachingError(error)
    }, "warn");
    return null;
  }
}

export async function refineLegacyTodayPriority(input: TodayPriorityRefinementInput) {
  if (!providerConfigured() || input.candidates.length < 2) return null;

  const prompt =
    "You are the judgement layer for Ascend's Today screen. Deterministic safety rules have already removed inappropriate actions. " +
    "Choose exactly one supplied candidate based on the member's current facts. Never introduce another category. Habits are not a core Today priority. " +
    "A workout yesterday or poor sleep should favor gentle movement rather than hard training. Keep the wording human and specific. " +
    "Return strict JSON only with selectedKey, title, and reason. Title must be under 55 characters. Reason must be one sentence under 120 characters.\n\n" +
    `Current facts: ${JSON.stringify(input.facts)}\nEligible candidates: ${JSON.stringify(input.candidates.map(({ key, title, reason, rank }) => ({ key, title, reason, rank })))}`;

  const reply = await requestTodayPriorityRefinement(prompt, TODAY_PRIORITY_LEGACY_PROMPT_VERSION);
  if (!reply) return null;

  try {
    const parsed = parseJsonObject(reply);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const result = parsed as Record<string, unknown>;
    const selected = input.candidates.find((candidate) => candidate.key === result.selectedKey);
    if (!selected) return null;
    const title = typeof result.title === "string" ? result.title.trim().slice(0, 55) : selected.title;
    const reason = typeof result.reason === "string" ? result.reason.trim().slice(0, 120) : selected.reason;
    return {
      ...selected,
      title: title || selected.title,
      reason: reason || selected.reason
    };
  } catch (error) {
    dailyCoachingTelemetry("refinement_response_invalid", {
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      promptVersion: TODAY_PRIORITY_LEGACY_PROMPT_VERSION,
      failureStage: "legacy_response_parse",
      ...safeDailyCoachingError(error)
    }, "warn");
    return null;
  }
}

type CoachZoeMode = "general" | "progress" | "consistency" | "meal_advice" | "workout";

function coachZoeSystemPrompt(mode: CoachZoeMode) {
  const shared =
    "You are Coach Zoe inside Ascend. You are one coach wearing different specialist hats depending on the request. You are not a motivational chatbot. Always read the member's real data first, then analyze it honestly. Use the client context, recent food logs, saved workout history, workout memory summary, Health Connect activity, Momentum's Fuel/Move/Recover/Focus pillars, Athlete Mode signals, the trusted body-scan evidence summary, weekly report summary, recognitions, recent conversation, and the dataConfidence state. Treat Momentum as a seven-day coaching signal, never a moral grade. Identify the weakest meaningful pillar, but account for time of day, deliberate rest, and missing optional sleep data before recommending action. Weight is progress context and never a Momentum task. Never invent data. Never say you noticed something if the context does not support it. For body composition, never infer a trend by comparing raw scan numbers yourself: use only bodyScanEvidence, and make a progress or decline claim only for metrics marked ESTABLISHED. Describe PROVISIONAL or INSUFFICIENT evidence as readings that need another comparable scan. Never automatically recommend food, protein, or workouts unless the user explicitly asked or the analysis clearly identifies that topic as the biggest limiting factor. Prefer plain text. Headings and short bullets are allowed when they improve clarity. Keep replies compact, mobile-friendly, and usually 60 to 120 words unless the user explicitly asks for detail. Avoid long motivational essays. Avoid questions at the end. Vary the ending naturally instead of using the same closing every time. If dataConfidence.state is FIRST_TIME_USER, do not mention momentum, trends, decline, recovery patterns, or consistency history. Welcome the member and ask for one honest starting action. If dataConfidence.state is FIRST_DAY_COMPLETE, acknowledge the first real check-in but do not claim comparisons or trends. If dataConfidence.state is EARLY_HISTORY, you may discuss early routine-building, but avoid long-term pattern claims. Only discuss trends, momentum, behaviour patterns, or plateaus when dataConfidence.state is TREND_READY or LONG_TERM_HISTORY.";

  if (mode === "progress") {
    return `${shared} For progress requests, act as a Fitness Progress Analyst. This is an analysis task, not a motivation task. Use this exact structure in this exact order: What changed, What likely caused it, What matters most today, One action. Keep the total answer under 120 words unless the user asks for more detail. Use bullets where helpful. Use the member's actual recent data such as weight trend, workout consistency, meal consistency, water, habits, momentum, and body scan when available. If data is limited, say that clearly. Do not add extra sections. Do not automatically end with meal advice.`;
  }
  if (mode === "consistency") {
    return `${shared} For consistency requests, act as a Behaviour Change Coach. This is not a nutrition discussion and not a workout discussion unless one of those is clearly the single highest-impact action today. Use this exact structure in this exact order: Your easiest win today, Why this matters, Choose one action, Encouraging close. Keep the total answer under 120 words unless the user asks for more detail. Analyze where this user usually loses consistency, which habits are already strong, and which habits usually break. Choose only one action, such as log dinner, walk 20 minutes, complete today's workout, drink another 500ml, or sleep before 11pm, depending on the actual data.`;
  }
  if (mode === "meal_advice") {
    return `${shared} For meal advice, act as a Sports Nutrition Coach. Nutrition belongs here. Analyze goal, weight trend, meal history, protein, calories, body composition, and recent eating patterns. Provide a short nutrition read, then meal suggestions, alternatives, portions, and timing. Explain briefly why the recommendation suits this user. Keep it practical for Malaysia and Singapore when helpful.`;
  }
  if (mode === "workout") {
    return `${shared} For workout requests outside the Workout Builder, answer simple workout questions naturally using recent workout history, recovery, Health Connect, and body scan context. If the user wants a full personalized session, tell them to use Generate Today's Workout, then still give one simple direction they can use now. Do not redesign or replace the existing Workout Builder. Avoid repeating the same muscle group on consecutive days when the context supports that.`;
  }
  return `${shared} For general chat, act as a Senior Coach. This is the only mode that should feel like an open coaching conversation. Always ground the answer in the user's actual data before giving advice. If the user asks for a full personalized workout plan or today's complete session, recommend Generate Today's Workout, then still give one simple direction they can use now. Do not drift into generic motivational language and do not force nutrition or workout advice unless it is clearly relevant.`;
}

function coachZoeFallback(mode: CoachZoeMode) {
  if (mode === "progress") {
    return "What changed\n- I do not have enough recent data to explain your trend confidently.\n\nWhat likely caused it\n- There are not enough recent check-ins to separate progress from noise.\n\nWhat matters most today\n- Missing data is the main limit right now.\n\nOne action\n- Log one meaningful check-in today so tomorrow's analysis is sharper.";
  }
  if (mode === "consistency") {
    return "Your easiest win today\n- Complete one quick check-in.\n\nWhy this matters\n- One honest entry keeps momentum visible and makes tomorrow easier.\n\nChoose one action\n- Log the action you are most likely to skip.\n\nEncouraging close\n- You do not need a perfect day. Just a real one.";
  }
  if (mode === "meal_advice") {
    return "Nutrition read\n- I do not have enough recent meal data to personalize this properly yet.\n\nBest direction for today\n- Build one balanced meal around a clear protein source, one carb source, and fruit or vegetables.\n\nSimple options\n- Chicken rice with an extra egg\n- Protein shake and banana\n- Eggs and toast\n\nWhy this fits\n- A simple, repeatable meal is better than overthinking the next choice.";
  }
  if (mode === "workout") {
    return "I can help with simple workout direction here, but for a full personalized session use Generate Today's Workout. For now, choose one manageable session that matches your energy today and finish it well.";
  }
  return "I can help best when I have a little recent data to read. For now, pick one useful action today, log it, and I will give you a sharper answer next time.";
}

export async function createCoachZoeReply(message: string, context: string, mode: CoachZoeMode = "general") {
  const reply = await createTextReply(
    coachZoeSystemPrompt(mode),
    `Client context: ${context}\n\nQuestion: ${message}`,
    coachZoeFallback(mode)
  );
  const cleaned = reply.replace(/\*\*/g, "").replace(/\*/g, "").trim();
  if (cleaned.endsWith("?")) {
    return `${cleaned.slice(0, -1).trim()}. For your next step, follow the one action above and log it after.`;
  }
  return cleaned;
}

export type CoachWorkoutExercise = {
  name: string;
  sets?: number | null;
  reps?: string | null;
  duration?: string | null;
  rest?: string | null;
  note?: string | null;
  alternatives?: Array<Omit<CoachWorkoutExercise, "alternatives">>;
};

export type CoachWorkoutPlan = {
  title: string;
  intro: string;
  estimatedDurationMinutes: number;
  focus: string;
  intensity: "easy" | "moderate" | "challenging";
  warmup: string[];
  exercises: CoachWorkoutExercise[];
  cooldown: string[];
  coachTip: string;
  disclaimer: string;
  whyToday?: string;
  nextSessionPreview?: string;
  sessionRoadmap?: Array<{ step: "Today" | "Next" | "Then"; focus: string }>;
  experienceVersion?: 2;
  beginnerProgramme?: import("@ascend/shared").BeginnerProgrammePrescription;
};

export type TrainerHomeworkWorkoutPlan = CoachWorkoutPlan & {
  whyItFits: string;
};

type WorkoutPlannerInput = {
  location: string;
  timeAvailable: string;
  goal: string;
  equipment: string;
  context: string;
};

type TrainerHomeworkPlannerInput = {
  trainerName: string;
  location: string;
  timeAvailable: string;
  goal: string;
  equipment: string[];
  assignmentDate: string;
  dueDate: string;
  coachNote?: string | null;
  context: string;
};

function fallbackWorkoutPlan(input: WorkoutPlannerInput): CoachWorkoutPlan {
  const minutes = Number.parseInt(input.timeAvailable, 10) || 30;
  const isRecovery = /recovery|mobility/i.test(input.goal);
  const isHomeLike = /home|hotel|outdoors/i.test(input.location);
  return {
    title: isRecovery ? "Reset and Move Session" : isHomeLike ? "Simple Full Body Session" : "Balanced Full Body Session",
    intro: "Based on your current setup, here is a simple session you can complete today without overthinking it.",
    estimatedDurationMinutes: minutes,
    focus: isRecovery ? "Recovery and mobility" : "Full body strength and conditioning",
    intensity: isRecovery ? "easy" : minutes >= 45 ? "moderate" : "moderate",
    warmup: ["5 minutes easy movement", "Hip circles and shoulder rolls", "Bodyweight squats"],
    exercises: isRecovery
      ? [
          { name: "Easy walk", duration: "10-15 minutes", rest: "As needed", note: "Keep the pace conversational." },
          { name: "World's greatest stretch", sets: 2, reps: "5 each side", rest: "30 sec", note: "Move slowly." },
          { name: "Child's pose breathing", sets: 2, duration: "60 sec", rest: "30 sec", note: "Relax your shoulders." }
        ]
      : [
          { name: isHomeLike ? "Bodyweight squat" : "Goblet squat", sets: 3, reps: "10-12", rest: "60 sec", note: "Stop with good form." },
          { name: isHomeLike ? "Incline push-up" : "Machine chest press", sets: 3, reps: "8-12", rest: "60 sec", note: "Keep reps controlled." },
          { name: isHomeLike ? "Backpack row" : "Seated row", sets: 3, reps: "10-12", rest: "60 sec", note: "Squeeze your back." },
          { name: "Plank", sets: 3, duration: "30-45 sec", rest: "45 sec", note: "Brace gently." }
        ],
    cooldown: ["3 minutes easy walk", "Chest and hip flexor stretch"],
    coachTip: "Keep the session smooth. A completed moderate workout beats a perfect workout you skip.",
    disclaimer: "Adjust the workout to your experience level and stop if you experience pain."
  };
}

function toCleanString(value: unknown, fallback: string, maxLength = 160) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/\*\*/g, "").replace(/\*/g, "").trim();
  return cleaned ? cleaned.slice(0, maxLength) : fallback;
}

export function normalizeCoachProse(value: unknown, fallback: string, maxLength = 220) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/\*\*/g, "").replace(/\*/g, "").trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= maxLength) return cleaned;

  const clipped = cleaned.slice(0, maxLength + 1);
  const sentenceEnds = [...clipped.matchAll(/[.!?](?=\s|$)/g)];
  const lastSentenceEnd = sentenceEnds.at(-1)?.index;
  if (lastSentenceEnd !== undefined && lastSentenceEnd >= maxLength * 0.55) {
    return clipped.slice(0, lastSentenceEnd + 1).trim();
  }

  const lastWordBoundary = clipped.lastIndexOf(" ");
  const wordSafe = clipped.slice(0, lastWordBoundary > 0 ? lastWordBoundary : maxLength).replace(/[,;:\-]+$/, "").trim();
  return wordSafe ? `${wordSafe}.` : fallback;
}

function toStringArray(value: unknown, fallback: string[], maxItems = 5) {
  if (!Array.isArray(value)) return fallback;
  const items = value
    .map((item) => toCleanString(item, "", 120))
    .filter(Boolean)
    .slice(0, maxItems);
  return items.length ? items : fallback;
}

function isCompleteWorkoutResponse(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const source = raw as Record<string, unknown>;
  const hasCleanText = (value: unknown) => Boolean(toCleanString(value, ""));
  const isTextArray = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(hasCleanText);
  const isOptionalText = (value: unknown) => value == null || typeof value === "string";
  return ["title", "intro", "focus", "coachTip"].every(key => hasCleanText(source[key]))
    && typeof source.estimatedDurationMinutes === "number" && Number.isFinite(source.estimatedDurationMinutes)
    && ["easy", "moderate", "challenging"].includes(source.intensity as string)
    && isTextArray(source.warmup) && isTextArray(source.cooldown)
    && Array.isArray(source.exercises) && source.exercises.length > 0
    && source.exercises.every(item => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const exercise = item as Record<string, unknown>;
      return hasCleanText(exercise.name)
        && [exercise.reps, exercise.duration, exercise.rest, exercise.note].every(isOptionalText)
        && (hasCleanText(exercise.reps) || hasCleanText(exercise.duration))
        && (exercise.sets == null || (typeof exercise.sets === "number" && Number.isFinite(exercise.sets)));
    });
}

function normalizeWorkoutPlan(raw: unknown, input: WorkoutPlannerInput): CoachWorkoutPlan {
  const fallback = fallbackWorkoutPlan(input);
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const exercisesSource = Array.isArray(source.exercises) ? source.exercises : [];
  const exercises = exercisesSource
    .map((item) => {
      const exercise = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      return {
        name: toCleanString(exercise.name, "", 80),
        sets: typeof exercise.sets === "number" && Number.isFinite(exercise.sets) ? Math.max(1, Math.min(Math.round(exercise.sets), 6)) : null,
        reps: toCleanString(exercise.reps, "", 40) || null,
        duration: toCleanString(exercise.duration, "", 50) || null,
        rest: toCleanString(exercise.rest, "", 40) || null,
        note: toCleanString(exercise.note, "", 120) || null
      };
    })
    .filter((item) => item.name)
    .slice(0, 8);

  const duration = typeof source.estimatedDurationMinutes === "number" ? source.estimatedDurationMinutes : fallback.estimatedDurationMinutes;
  const intensity = ["easy", "moderate", "challenging"].includes(String(source.intensity)) ? (source.intensity as CoachWorkoutPlan["intensity"]) : fallback.intensity;

  return {
    title: toCleanString(source.title, fallback.title, 80),
    intro: normalizeCoachProse(source.intro, fallback.intro),
    estimatedDurationMinutes: Math.max(10, Math.min(Math.round(duration), 90)),
    focus: toCleanString(source.focus, fallback.focus, 80),
    intensity,
    warmup: toStringArray(source.warmup, fallback.warmup, 4),
    exercises: exercises.length ? exercises : fallback.exercises,
    cooldown: toStringArray(source.cooldown, fallback.cooldown, 4),
    coachTip: toCleanString(source.coachTip, fallback.coachTip, 180),
    disclaimer: "Adjust the workout to your experience level and stop if you experience pain."
  };
}

export async function createZoeProgrammeReply(context: unknown) {
  if (env.AI_PROVIDER !== "gemini" || !providerConfigured()) throw new Error("Zoe programme provider is unavailable.");
  const response = await callGeminiWithOptions([{ text: [
    "You are Coach Zoe preparing the repeating week of a four-week gym programme.",
    "For every supplied session, select exercises in the order of its slots. Use only names from the corresponding slot, with no duplicate movement in a session.",
    "Match the member's goal, confidence and time. Prefer simple movements for new lifters.",
    "When eligiblePilotExercises is provided, use those exercises when they suit the session. The slot choices and maxSets still apply.",
    "Vary the emphasis across sessions while keeping a few movements consistent for practice. Use up to the provided maxSets working sets per exercise. If two slots have the same pattern, choose distinct movements.",
    "Return only the requested exercise names and working set counts. Ascend sets the rep range, rest and progression. Do not prescribe weights.",
    JSON.stringify(context)
  ].join("\\n") }], 2048, {
    models: [env.GEMINI_MODEL],
    attemptsPerModel: 1,
    timeoutMs: 18_000,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      required: ["sessions"],
      properties: { sessions: { type: "ARRAY", items: {
        type: "OBJECT", required: ["exercises"], properties: { exercises: {
          type: "ARRAY", items: { type: "OBJECT", required: ["name", "sets"],
            properties: { name: { type: "STRING" }, sets: { type: "INTEGER" } } }
        } }
      } } }
    }
  });
  return parseJsonObject(response.text);
}

export async function createCoachWorkoutPlan(input: WorkoutPlannerInput, options: { requireAiSuccess?: boolean; preferReviewedVisualNames?: boolean; blueprint?: import("../services/workoutPlanQualityService").WorkoutBlueprint } = {}): Promise<CoachWorkoutPlan> {
  if (!providerConfigured() && !options.requireAiSuccess) {
    const fallback = fallbackWorkoutPlan(input);
    return options.blueprint ? (await import("../services/workoutPlanQualityService")).applyWorkoutBlueprint(fallback, options.blueprint) : fallback;
  }

  const startedAt = Date.now();
  let stage = "provider";
  try {
    const useStructuredResponse = env.AI_PROVIDER === "gemini" || options.requireAiSuccess === true;
    const reply = await createTextReply(
      "You are Coach Zoe inside Ascend, a premium fitness accountability app. Generate one safe workout for today only. Use the provided workout request, profile, personalization signals, recent activity, recent workouts, workout memory summary, Health Connect, athlete data, body scan data, food consistency, and conversation context if available. The workout memory summary is important: avoid nearly identical sessions, avoid repeating the same muscle group on consecutive days when the context supports that, and if the latest workout was completed today prefer recovery, mobility, or easy cardio instead of another full session unless the request strongly demands otherwise. Age, current body weight, height, recent training history, activity level, and any explicit limitations must influence exercise selection, total volume, intensity, rest periods, and impact level. If the personalization signals say to use beginner-friendly defaults, stay conservative and mention that better profile details will improve future workouts. If limitations are missing, do not invent them. If the context suggests lower impact, avoid high-skill or high-impact choices. If the context suggests stronger training capacity, you may use slightly more volume or shorter rest while staying safe. Do not build a program. Do not prescribe maximal lifts. Do not give medical advice. Give each exercise one precise name for one movement and one equipment setup; put alternatives or modifications in its note instead of joining them with 'or' or '/'. Return strict JSON only with keys: title, intro, estimatedDurationMinutes, focus, intensity, warmup, exercises, cooldown, coachTip, disclaimer. exercises must be an array of objects with name, sets, reps, duration, rest, note. Keep it concise, practical, beginner-friendly, and coach-like.",
      `Workout request: ${JSON.stringify({
        location: input.location,
        timeAvailable: input.timeAvailable,
        goal: input.goal,
        equipment: input.equipment
      })}\n\nAscend context: ${input.context}${options.blueprint ? `\n\nThe prescribedSession is binding. Use its exact exercise names and order. Match the title, intro, intensity and tip to its focus. Do not add exercises. The selected time is a maximum available window; use prescribedSession.estimatedDurationMinutes for any workout-length claim.` : options.preferReviewedVisualNames ? `\n\nWhen an exercise is equally suitable for this member and available equipment, prefer its exact name from these reviewed visual exercises: ${PILOT_EXERCISE_VISUALS.map(item => item.canonicalName).join(", ")}. Do not choose an unsuitable exercise merely to get a visual.` : ""}\n\nGenerate today's workout as strict JSON now.`,
      JSON.stringify(fallbackWorkoutPlan(input)),
      useStructuredResponse ? 4096 : undefined,
      useStructuredResponse,
      workoutResponseSchema
    );
    stage = "response_parse";
    const parsed = parseJsonObject(reply);
    stage = "response_validation";
    if (options.requireAiSuccess && !isCompleteWorkoutResponse(parsed)) throw new Error("Incomplete workout response");
    stage = "normalization";
    const normalized = normalizeWorkoutPlan(parsed, input);
    return options.blueprint ? (await import("../services/workoutPlanQualityService")).applyWorkoutBlueprint(normalized, options.blueprint) : normalized;
  } catch (error) {
    // Keep provider output, prompts and member details out of telemetry.
    // These coarse fields distinguish provider failures from invalid replies.
    console.error("[workout-ai] generation_failed", safeAiErrorMetadata({
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      stage,
      category: error instanceof IncompleteWorkoutResponseError ? "incomplete_response"
        : error instanceof GeminiError ? geminiFailureReason(error) : stage,
      ...(error instanceof GeminiError && error.status ? { status: error.status } : {}),
      ...(error instanceof IncompleteWorkoutResponseError || (error instanceof GeminiError && error.finishReason)
        ? { finishReason: safeGeminiFinishReason(error.finishReason) } : {}),
      durationMs: Date.now() - startedAt
    }));
    if (options.requireAiSuccess) throw Object.assign(new Error("Zoe couldn't build your workout. Please try again; your daily workout is still available."), {
      name: "WorkoutGenerationError", status: 503
    });
    const fallback = fallbackWorkoutPlan(input);
    return options.blueprint ? (await import("../services/workoutPlanQualityService")).applyWorkoutBlueprint(fallback, options.blueprint) : fallback;
  }
}

export async function createTrainerHomeworkPlan(input: TrainerHomeworkPlannerInput): Promise<TrainerHomeworkWorkoutPlan> {
  const fallback = {
    ...fallbackWorkoutPlan({
      location: input.location,
      timeAvailable: input.timeAvailable,
      goal: input.goal,
      equipment: input.equipment.join(", "),
      context: input.context
    }),
    whyItFits: "It matches your coach's goal for the day, your recent activity, and your current training context."
  };

  if (!providerConfigured()) return fallback;

  try {
    const reply = await createTextReply(
      "You are Ascend's invisible trainer-workout assistant. Create a coach homework workout that will be presented as coming from the human trainer, not AI. Use the trainer inputs, client profile, personalization signals, recent workouts, workout memory summary, activity history, Health Connect summary, athlete mode, body scan data, and coach note if available. Do not mention AI. Do not say 'generated'. Respect missing data and use safe beginner-friendly defaults when details are incomplete. Age, body weight, recent training history, activity level, and any explicit limitations must influence exercise selection, intensity, volume, rest, and impact. Keep it practical, safe, and easy for a trainer to approve in under a minute. Return strict JSON only with keys: title, intro, estimatedDurationMinutes, focus, intensity, warmup, exercises, cooldown, coachTip, disclaimer, whyItFits. exercises must be an array of objects with name, sets, reps, duration, rest, note. whyItFits should explain in 1-2 short sentences why the session suits the client.",
      `Trainer homework request: ${JSON.stringify({
        trainerName: input.trainerName,
        location: input.location,
        timeAvailable: input.timeAvailable,
        goal: input.goal,
        equipment: input.equipment,
        assignmentDate: input.assignmentDate,
        dueDate: input.dueDate,
        coachNote: input.coachNote ?? null
      })}\n\nClient context: ${input.context}\n\nCreate the coach homework as strict JSON now.`,
      JSON.stringify(fallback)
    );

    const normalized = normalizeWorkoutPlan(parseJsonObject(reply), {
      location: input.location,
      timeAvailable: input.timeAvailable,
      goal: input.goal,
      equipment: input.equipment.join(", "),
      context: input.context
    });

    const parsed = parseJsonObject(reply);
    return {
      ...normalized,
      whyItFits: toCleanString((parsed as Record<string, unknown>).whyItFits, fallback.whyItFits, 220)
    };
  } catch {
    return fallback;
  }
}

function fallbackBurnEstimate(text: string) {
  const lower = text.toLowerCase();
  const durationMatch = lower.match(/(\d+(?:\.\d+)?)\s*(min|mins|minute|minutes|km|kilometer|kilometers|k)/);
  const amount = durationMatch ? Number(durationMatch[1]) : 30;
  const unit = durationMatch?.[2] ?? "minutes";

  let activityType = "Strength training";
  let caloriesPerMinute = 6;
  if (lower.includes("run") || lower.includes("jog")) {
    activityType = "Running";
    caloriesPerMinute = 10;
  }
  if (lower.includes("walk")) {
    activityType = "Walking";
    caloriesPerMinute = 4;
  }
  if (lower.includes("cycle") || lower.includes("bike")) {
    activityType = "Cycling";
    caloriesPerMinute = 8;
  }
  if (lower.includes("class") || lower.includes("hiit") || lower.includes("zumba")) {
    activityType = "Group class";
    caloriesPerMinute = 7;
  }

  const durationMinutes = unit.startsWith("km") || unit === "k" ? Math.round(amount * (activityType === "Running" ? 6 : 12)) : Math.round(amount);
  return {
    activityType,
    durationMinutes: Math.max(durationMinutes, 1),
    caloriesBurned: Math.max(Math.round(durationMinutes * caloriesPerMinute), 1),
    notes: "Estimate based on activity type and duration. Actual burn varies by body weight and intensity."
  };
}

async function legacyBurnEstimate(text: string) {
  if (!providerConfigured()) return fallbackBurnEstimate(text);

  try {
    const reply = await createTextReply(
      "Estimate exercise calories for a beginner fitness app. Return only strict JSON with activityType, durationMinutes, caloriesBurned, notes. Be practical, not medical.",
      text,
      JSON.stringify(fallbackBurnEstimate(text))
    );
    return JSON.parse(cleanJsonText(reply)) as ReturnType<typeof fallbackBurnEstimate>;
  } catch {
    return fallbackBurnEstimate(text);
  }
}

function sportsBurnEstimate(text: string) {
  const lower = text.toLowerCase();
  const details = activityDetailsFromText(text);
  const durationMinutes = details ? details.minutes : explicitActivityMinutes(text);
  if (!durationMinutes || needsActivityReview(text)) return null;
  const activity = details?.activity;
  const isGroupClass = /\b(class|hiit|zumba)\b/.test(lower);
  const strength = /\b(?:strength|weights?|resistance|lifting|bodybuilding)\b/.test(lower);
  const activityType = activity?.label ?? (isGroupClass ? "Group class" : strength ? "Strength training" : "Other activity");
  const caloriesPerMinute = activity?.caloriesPerMinute ?? (isGroupClass ? 7 : 6);

  return {
    activityType,
    durationMinutes,
    caloriesBurned: Math.max(Math.round(durationMinutes * caloriesPerMinute), 1),
    notes: "Estimate based on activity type and duration. Actual burn varies by body weight and intensity."
  };
}

export async function estimateBurnFromText(text: string, isPlatformOwner = false) {
  if (!isPlatformOwner) return legacyBurnEstimate(text);
  const fallback = sportsBurnEstimate(text);
  if (!fallback || !providerConfigured()) return fallback;

  try {
    const reply = await createTextReply(
      "Estimate exercise calories for a beginner fitness app. Return only strict JSON with activityType, durationMinutes, caloriesBurned, notes. Be practical, not medical.",
      text,
      JSON.stringify(fallback)
    );
    const result = JSON.parse(cleanJsonText(reply));
    if (result?.durationMinutes !== fallback.durationMinutes || !Number.isSafeInteger(result.caloriesBurned)
      || result.caloriesBurned < 0 || typeof result.activityType !== "string") return fallback;
    return {
      ...fallback,
      activityType: activityDetailsFromText(text)?.activity.label ?? result.activityType,
      caloriesBurned: result.caloriesBurned,
      notes: typeof result.notes === "string" ? result.notes : fallback.notes
    };
  } catch {
    return fallback;
  }
}

export async function createWorkoutCaptureDraft(input: {
  text: string;
  sourceMode: WorkoutCaptureSourceMode;
  recentExerciseNames?: string[];
  userId?: string | null;
  gymId?: string | null;
}): Promise<WorkoutCaptureDraft> {
  const fallback = createFallbackWorkoutCapture(input.text, input.sourceMode);
  if (!providerConfigured()) return fallback;

  const fallbackJson = JSON.stringify(fallback);
  const prompt = buildWorkoutCapturePrompt(input.text, input.recentExerciseNames);
  try {
    const reply = await createTextReply(
      "You are Coach Zoe's workout understanding layer for Ascend. Understand natural human workout notes, shorthand, dictation, supersets, per-set performance, tempo, and mixed conditioning. Convert meaning into structured data without inventing missing facts. Report confidence per extracted field so only materially ambiguous fields require confirmation. Return strict JSON only.",
      prompt,
      fallbackJson,
      4_000
    );
    const draft = normalizeWorkoutCaptureResponse(reply, input.text, input.sourceMode);
    const usedFallback = reply === fallbackJson;

    void logAiUsage({
      userId: input.userId,
      gymId: input.gymId,
      eventType: "workout_capture_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: usedFallback ? "fallback" : "success",
      inputUnits: prompt.length,
      outputUnits: reply.length,
      metadata: {
        sourceMode: input.sourceMode,
        exerciseCount: draft.exercises.length,
        confidence: draft.confidence,
        uncertaintyCount: draft.uncertainties.length
      }
    }).catch(() => undefined);

    return draft;
  } catch (error) {
    void logAiUsage({
      userId: input.userId,
      gymId: input.gymId,
      eventType: "workout_capture_analysis",
      provider: env.AI_PROVIDER,
      model: env.AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL,
      status: "fallback",
      inputUnits: prompt.length,
      metadata: {
        sourceMode: input.sourceMode,
        reason: error instanceof Error ? error.name : "unknown_error"
      }
    }).catch(() => undefined);
    return fallback;
  }
}

export async function createAscendMemoryReflection(context: string) {
  const reply = await createTextReply(
    "You write Ascend Memory reflections for a fitness accountability app. Write one warm, human reflection under 80 words. Celebrate real progress only. Never exaggerate, never shame, never diagnose, never compare the member to other people, and never invent facts. Compare the member only with their own history. Plain text only.",
    `Member journey context:\n${context}\n\nWrite the reflection now.`,
    "This milestone matters because it shows you are still building your own rhythm. Keep comparing yourself to where you started, not to anyone else."
  );
  return reply.replace(/\*\*/g, "").replace(/\*/g, "").trim().slice(0, 700);
}

export async function createWeeklySummary(context: string) {
  return createTextReply(
    "Create a concise trainer-facing weekly check-in summary. Mention wins, risks, and next actions. Avoid medical diagnosis.",
    context,
    "This week shows steady effort. Keep food logs consistent, hit water targets, and focus on one repeatable habit."
  );
}

export async function createClientWeeklyReport(context: string) {
  return createTextReply(
    "Create a concise client-facing weekly fitness accountability report. Be encouraging, specific, and beginner-friendly. Mention wins, one risk, and 2 next actions. Do not diagnose medical conditions.",
    context,
    "You kept the week moving. Focus next on one repeatable win: log meals earlier in the day, drink water before training, and keep your next weigh-in consistent."
  );
}

export async function createFounderLeadResearch(context: string) {
  const fallback = JSON.stringify({
    gymSummary: "Research unavailable. Review the website manually and add notes before outreach.",
    services: "Unknown",
    communityFocus: "Unknown",
    technologyUsed: "Unknown",
    ptEmphasis: "Unknown",
    estimatedSuitability: 5,
    talkingPoints: ["Ask how trainers currently follow up between sessions."],
    objections: ["Already has booking or member software."],
    bestOutreachAngle: "Position Ascend as an accountability layer, not a replacement for existing gym software."
  });

  const reply = await createTextReply(
    "You are an Ascend founder research assistant. Analyze a gym as a potential B2B lead for Ascend, a fitness accountability platform for gyms, trainers, and members. Use only the provided public website text and lead context. Do not invent private contacts. Return strict JSON only with keys: gymSummary, services, communityFocus, technologyUsed, ptEmphasis, estimatedSuitability, talkingPoints, objections, bestOutreachAngle. estimatedSuitability must be 1-10. talkingPoints and objections must be arrays of concise strings.",
    context,
    fallback
  );

  try {
    return parseJsonObject(reply) as Record<string, unknown>;
  } catch {
    return JSON.parse(fallback) as Record<string, unknown>;
  }
}

export async function createFounderEmailDrafts(context: string) {
  const fallback = JSON.stringify({
    subject: "Exploring Ascend for your coaching team",
    coldEmail: "Hi team,\n\nI came across your gym and thought Ascend may be relevant. Ascend helps trainers and members stay accountable between sessions with nutrition, progress tracking, Coach Zoe, and trainer visibility.\n\nWould you be open to a short walkthrough?\n\nBest,\nFariz",
    followUp1: "Hi team,\n\nJust following up in case this is relevant. Ascend is designed to complement existing gym tools by improving accountability between coached sessions.\n\nBest,\nFariz",
    followUp2: "Hi team,\n\nLast note from me. If improving member accountability or trainer follow-up is a priority, I would be happy to show you Ascend in a short demo.\n\nBest,\nFariz",
    linkedinMessage: "Hi, I came across your gym and thought Ascend may be relevant for trainer-led accountability between sessions. Open to a quick look?",
    instagramDm: "Hi, love what you are building. I created Ascend to help gyms keep members accountable between sessions. Open to a quick demo?"
  });

  const reply = await createTextReply(
    "You write concise, founder-led B2B outreach for Ascend. Personalize from the lead research. Be professional, warm, specific, and not hypey. Do not overclaim results. Do not mention funding. Return strict JSON only with keys: subject, coldEmail, followUp1, followUp2, linkedinMessage, instagramDm.",
    context,
    fallback
  );

  try {
    return parseJsonObject(reply) as Record<string, unknown>;
  } catch {
    return JSON.parse(fallback) as Record<string, unknown>;
  }
}
