"use client";

import { BusyIcon, FeedbackRing } from "@/components/tracking/ActionFeedback";
import { useIosApp } from "@/lib/appEdition";
import { iosFeedback } from "@/lib/iosFeedback";
import { takeMealPhoto } from "@/lib/mealPhotoHandoff";
import { useConfirmRemoval } from "@/components/tracking/useConfirmRemoval";

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Barcode, CalendarDays, Camera, Check, ChevronDown, ChevronUp, ImagePlus, Mic, Pencil, Save, Share2, SlidersHorizontal, Sparkles, Square, Trash2, Utensils } from "lucide-react";
import {
  aggregatePortionNutrition,
  calculateAdaptiveNutritionTargets,
  FoodEstimate,
  FoodPortionItem,
  PORTION_QUANTITY_MAXIMUMS,
  recalculatePortionItem
} from "@ascend/shared";
import {
  estimateFoodFromDataUrl,
  estimateFoodFromText,
  deleteFoodLog,
  FoodAiAllowance,
  FoodAiPerformanceReport,
  getFoodAiAllowance,
  getFoodLogs,
  getMe,
  getMyNutritionTargets,
  getWeightLogs,
  saveFoodLog,
  uploadFoodPhotoDataUrl
} from "@/lib/ascendApi";
import { TrackingPageHeader } from "@/components/tracking/TrackingVisuals";
import { forgetDashboardRecord, rememberSavedFoodLog } from "@/lib/dataSync";
import { markInstallEligible } from "@/lib/installAscend";
import { Field, inputClass } from "@/components/Field";
import { localDateKey } from "@/lib/date";
import { DelightEmptyState } from "@/components/Delight";
import { pickNativeImage } from "@/lib/nativeImagePicker";
import { FoodSharePreview } from "@/components/food/FoodSharePreview";
import { FoodBarcodePanel } from "@/components/food/FoodBarcodePanel";
import { FoodShareCardData, FoodShareFormat, renderFoodShareCard } from "@/lib/foodShareCard";
import {
  cancelMealSpeechRecognition,
  getMealSpeechAvailability,
  isMealSpeechCancellation,
  isMealSpeechPotentiallyAvailable,
  mealSpeechErrorMessage,
  startMealSpeechRecognition,
  stopMealSpeechRecognition
} from "@/lib/mealSpeech";

type FoodLog = Awaited<ReturnType<typeof getFoodLogs>>["foodLogs"][number];
type FoodUser = Awaited<ReturnType<typeof getMe>>["user"];
type WeightLog = Awaited<ReturnType<typeof getWeightLogs>>["weightLogs"][number];
type ResolvedNutritionTargets = Awaited<ReturnType<typeof getMyNutritionTargets>>["targets"];
type RangeFilter = "today" | "7d" | "30d" | "all";
type OrderFilter = "newest" | "oldest";
type SavedMealSummary = {
  id: string;
  foodName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  imagePreviewUrl: string | null;
};
type FrontendFoodAiStage = {
  name: string;
  startOffsetMs: number;
  endOffsetMs: number;
  durationMs: number;
  metadata?: Record<string, unknown>;
};
type FrontendFoodAiTrace = {
  traceId: string;
  startedAt: string;
  startedAtMs: number;
  source: string;
  stages: FrontendFoodAiStage[];
  backend?: FoodAiPerformanceReport;
};

const frontendFoodAiPerformanceEnabled = process.env.NEXT_PUBLIC_FOOD_AI_PERFORMANCE_LOGS === "true";
const rangeOptions: Array<{ label: string; value: RangeFilter }> = [
  { label: "Today", value: "today" },
  { label: "Last 7 Days", value: "7d" },
  { label: "Last 30 Days", value: "30d" },
  { label: "All Time", value: "all" }
];

function asNumber(value: string | number | null | undefined) {
  if (value === null || value === undefined) return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function manualEstimate(): FoodEstimate {
  return {
    foodName: "",
    confidence: 0,
    calories: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    notes: "AI could not estimate this photo reliably. Please type the food name and macros before saving, or try a clearer photo."
  };
}

function resizeImageToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);

    image.onload = () => {
      const maxSize = 640;
      const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));

      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not prepare image."));
        return;
      }

      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/jpeg", 0.76));
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read image."));
    };

    image.src = objectUrl;
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isOwnerUser(user: FoodUser | null) {
  return user?.primary_role === "owner";
}

function createFrontendFoodAiTrace(source: string, user: FoodUser | null): FrontendFoodAiTrace | null {
  if (!isOwnerUser(user)) return null;
  if (!frontendFoodAiPerformanceEnabled || typeof performance === "undefined") return null;
  const startedAtMs = performance.now();
  return {
    traceId: `frontend-food-ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    startedAt: new Date().toISOString(),
    startedAtMs,
    source,
    stages: []
  };
}

function frontendOffset(trace: FrontendFoodAiTrace, value: number) {
  return Math.round(value - trace.startedAtMs);
}

function markFrontendStage(trace: FrontendFoodAiTrace | null, name: string, metadata?: Record<string, unknown>) {
  if (!trace || typeof performance === "undefined") return;
  const now = performance.now();
  trace.stages.push({
    name,
    startOffsetMs: frontendOffset(trace, now),
    endOffsetMs: frontendOffset(trace, now),
    durationMs: 0,
    metadata
  });
}

async function timeFrontendStage<T>(
  trace: FrontendFoodAiTrace | null,
  name: string,
  action: () => Promise<T>,
  metadata?: Record<string, unknown>
) {
  if (!trace || typeof performance === "undefined") return action();
  const started = performance.now();
  try {
    return await action();
  } finally {
    const ended = performance.now();
    trace.stages.push({
      name,
      startOffsetMs: frontendOffset(trace, started),
      endOffsetMs: frontendOffset(trace, ended),
      durationMs: Math.round(ended - started),
      metadata
    });
  }
}

function logFrontendFoodAiReport(trace: FrontendFoodAiTrace | null) {
  if (!trace || typeof performance === "undefined") return;
  const totalMs = Math.round(performance.now() - trace.startedAtMs);
  const slowestFrontend = [...trace.stages].sort((a, b) => b.durationMs - a.durationMs)[0];
  console.info(
    "[Ascend Food AI Frontend Performance]",
    JSON.stringify({
      traceId: trace.traceId,
      source: trace.source,
      startedAt: trace.startedAt,
      totalMs,
      frontend: {
        stages: trace.stages,
        slowestStage: slowestFrontend?.name,
        slowestStageMs: slowestFrontend?.durationMs
      },
      backend: trace.backend ?? null,
      rootCauseSummary: {
        slowestOverallStage:
          trace.backend?.summary.slowestStage && (trace.backend.summary.slowestStageMs ?? 0) > (slowestFrontend?.durationMs ?? 0)
            ? trace.backend.summary.slowestStage
            : slowestFrontend?.name,
        geminiFallbackOccurred: trace.backend?.summary.geminiFallbackOccurred ?? false,
        firstGeminiAttemptSucceeded: trace.backend?.summary.firstAttemptSucceeded ?? false,
        jsonParsingFailed: trace.backend?.summary.jsonParsingFailed ?? false,
        duplicateWorkObserved: trace.backend?.summary.duplicateWorkObserved ?? [],
        unnecessarySequentialWaiting: trace.backend?.summary.unnecessarySequentialWaiting ?? []
      }
    })
  );
}

function shouldRetryEstimate(error: unknown) {
  if (!(error instanceof Error)) return true;
  if (/premium plan required|401|403/i.test(error.message)) return false;
  if (/quota|billing|AI provider/i.test(error.message)) return false;
  return true;
}

function estimateFailureMessage(error: unknown) {
  if (error instanceof Error && /couldn't identify food in this photo/i.test(error.message)) {
    return error.message;
  }
  if (error instanceof Error && error.message.startsWith("AI data sharing is off.")) {
    return "AI data sharing is off. Open AI privacy to review your choice. You can still enter this meal manually.";
  }
  if (error instanceof Error && /Premium plan required/i.test(error.message)) {
    return "Premium access is required for AI food estimates. Ask your trainer or gym owner for approved access, or open plans.";
  }
  if (error instanceof Error && /limit reached/i.test(error.message)) {
    return error.message;
  }
  if (error instanceof Error && /quota|billing|AI provider|temporarily unavailable|timed out|malformed response|empty result|request was rejected/i.test(error.message)) {
    return "Zoe's meal estimates are temporarily unavailable. You can enter meal details manually, or try AI again later.";
  }
  return "Zoe couldn't complete this estimate. Try again, or enter the meal details manually.";
}

function allowanceText(allowance: FoodAiAllowance | null) {
  if (!allowance) return "Checking AI scan allowance...";
  if (allowance.limit === null) return "Unlimited owner/admin AI scans";
  const used = Math.min(allowance.used, allowance.limit);
  return `${used} / ${allowance.limit} used ${allowance.period === "week" ? "this week" : "today"}`;
}

function allowanceHint(allowance: FoodAiAllowance | null) {
  if (!allowance) return "Your food scan limit will appear here.";
  if (allowance.limit === null) return "Your scans are still tracked in the owner AI dashboard.";
  if ((allowance.remaining ?? 0) <= 0) return "You can still save food manually until this allowance resets.";
  return `${allowance.remaining} AI ${allowance.remaining === 1 ? "scan" : "scans"} remaining.`;
}

function portionLabel(value: FoodEstimate["visiblePortionLabel"]) {
  if (!value || value === "unknown") return "Standard estimate";
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function formatPortionItemQuantity(item: FoodPortionItem) {
  if (item.estimatedQuantity === null && item.portionSource === "standard_serving_fallback") return "standard serving";
  const quantity = item.finalQuantity ?? item.estimatedQuantity;
  if (quantity === null) return "amount unclear";
  const unit = item.unit === "piece" || item.unit === "slice" || item.unit === "serving"
    ? `${item.unit}${quantity === 1 ? "" : "s"}`
    : item.unit;
  return `${quantity}${item.unit === "g" || item.unit === "ml" ? "" : " "}${unit}`;
}

function PortionQuantityInput({ item, onCommit }: { item: FoodPortionItem; onCommit: (quantity: number) => void }) {
  const quantity = item.finalQuantity ?? item.estimatedQuantity ?? item.nutritionBasis.amount;
  const [draft, setDraft] = useState(String(quantity));

  useEffect(() => setDraft(String(quantity)), [quantity]);

  function commit(value: string) {
    setDraft(value);
    if (!value.trim()) return;
    const number = Number(value);
    if (Number.isFinite(number) && number > 0 && number <= PORTION_QUANTITY_MAXIMUMS[item.unit]) onCommit(number);
  }

  return (
    <input
      id={`portion-${item.id}`}
      aria-label={`${item.name} quantity`}
      className="h-10 w-24 rounded-lg border border-line bg-ink px-3 text-right text-sm text-white outline-none focus:border-lime"
      inputMode="decimal"
      min="0.5"
      max={PORTION_QUANTITY_MAXIMUMS[item.unit]}
      step={item.unit === "g" || item.unit === "ml" ? 5 : 0.5}
      type="number"
      value={draft}
      onChange={(event) => commit(event.target.value)}
      onBlur={() => {
        const number = Number(draft);
        if (!draft.trim() || !Number.isFinite(number) || number <= 0 || number > PORTION_QUANTITY_MAXIMUMS[item.unit]) {
          setDraft(String(quantity));
        }
      }}
    />
  );
}

function mealInsight(estimate: FoodEstimate, targets: ReturnType<typeof calculateAdaptiveNutritionTargets>) {
  const calorieShare = estimate.calories / targets.calorieTarget;
  const proteinCalories = estimate.proteinG * 4;
  const proteinRatio = estimate.calories > 0 ? proteinCalories / estimate.calories : 0;
  const fatShare = estimate.fatG / targets.fatTargetG;
  const carbsShare = estimate.carbsG / targets.carbsTargetG;

  if (estimate.calories <= 0) {
    return {
      title: "Add meal details",
      detail: "Enter the food name and macros so Ascend can guide the rest of your day."
    };
  }

  if (proteinRatio < 0.16 && estimate.proteinG < 25) {
    return {
      title: "Protein looks low",
      detail: "Add chicken, eggs, tofu, fish, tempeh, or Greek yogurt later today to support recovery."
    };
  }

  if (fatShare >= 0.55) {
    return {
      title: "High-fat meal",
      detail: "This uses a lot of today's fat guide. Keep the next meal leaner and add vegetables or fruit."
    };
  }

  if (carbsShare >= 0.5 && calorieShare < 0.45) {
    return {
      title: "Carb-heavy meal",
      detail: "Useful for training energy. Balance the next meal with more protein and lighter fats."
    };
  }

  if (calorieShare >= 0.45) {
    return {
      title: "Big meal",
      detail: "This uses a larger part of today's calorie guide. Keep the next meal simple and protein-focused."
    };
  }

  return {
    title: "Balanced enough",
    detail: "Good start. Keep the next meal aligned with your protein and water guide."
  };
}

function formatLogDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date);
}

function formatLogTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

function formatHistoryTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function dateLabel(dateKey: string) {
  const today = localDateKey();
  const yesterday = localDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
  if (dateKey === today) return "Today";
  if (dateKey === yesterday) return "Yesterday";
  const date = new Date(`${dateKey}T12:00:00`);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : dateKey;
}

function dateKeysForRange(range: RangeFilter) {
  if (range === "all") return [];
  const days = range === "today" ? 1 : range === "7d" ? 7 : 30;
  return Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - index);
    return localDateKey(date);
  });
}

function parseAiEstimate(raw: unknown): { confidence?: number; notes?: string } {
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const confidence = Number(source.confidence ?? source.confidenceScore ?? source.confidence_score);
  const notes = source.notes ?? source.note ?? source.explanation;
  return {
    confidence: Number.isFinite(confidence) ? confidence : undefined,
    notes: typeof notes === "string" ? notes : undefined
  };
}

function summarizeLogs(logs: FoodLog[]) {
  return logs.reduce(
    (total, log) => ({
      calories: total.calories + asNumber(log.calories),
      proteinG: total.proteinG + asNumber(log.protein_g),
      carbsG: total.carbsG + asNumber(log.carbs_g),
      fatG: total.fatG + asNumber(log.fat_g)
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );
}

function complianceStatus(logs: FoodLog[], totals: ReturnType<typeof summarizeLogs>, targets: ReturnType<typeof calculateAdaptiveNutritionTargets>) {
  if (!logs.length) return { label: "No Food Logged", tone: "danger" as const };
  const proteinRatio = targets.proteinTargetG ? totals.proteinG / targets.proteinTargetG : 0;
  const calorieRatio = targets.calorieTarget ? totals.calories / targets.calorieTarget : 0;
  if (logs.length >= 2 && proteinRatio >= 0.8 && calorieRatio >= 0.65 && calorieRatio <= 1.15) {
    return { label: "Strong Day", tone: "success" as const };
  }
  return { label: "Partially Logged", tone: "warning" as const };
}

function mealObservations(logs: FoodLog[], totals: ReturnType<typeof summarizeLogs>, targets: ReturnType<typeof calculateAdaptiveNutritionTargets>) {
  if (!logs.length) return ["No meals logged for this date."];

  const observations: string[] = [];
  const proteinRatio = targets.proteinTargetG ? totals.proteinG / targets.proteinTargetG : 0;
  const calorieRatio = targets.calorieTarget ? totals.calories / targets.calorieTarget : 0;
  const lateNightMeal = logs.some((log) => {
    const hour = new Date(log.logged_at).getHours();
    return hour >= 22 || hour < 4;
  });

  observations.push(proteinRatio >= 0.9 ? "Protein target achieved." : "Protein could use a top-up.");
  if (calorieRatio >= 0.8 && calorieRatio <= 1.1) observations.push("Calories are close to your daily guide.");
  if (calorieRatio > 1.1) observations.push("Calories are above today's guide.");
  if (calorieRatio < 0.8) observations.push("Calories are still below today's guide.");
  observations.push(logs.length >= 2 ? "Good logging consistency for the day." : "One meal logged so far.");
  if (lateNightMeal) observations.push("Late-night meal recorded.");

  return observations;
}

function progressPercent(value: number, target: number) {
  if (!Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((value / target) * 100)));
}

function MacroProgress({ label, value, target, unit = "g" }: { label: string; value: number; target: number; unit?: string }) {
  const percentage = progressPercent(value, target);
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-zinc-200">{label}</span>
        <span className="text-zinc-400">{Math.round(value)}{unit} <span className="text-zinc-600">/</span> {Math.round(target)}{unit}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink">
        <div className="ascend-food-progress h-full rounded-full bg-lime" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

export function FoodLogClient({ initialView = "log", initialMeal = "lunch", initialEntry }: { initialEntry?: "photo" | "describe" | "manual"; initialView?: "log" | "history"; initialMeal?: "breakfast" | "lunch" | "dinner" }) {
  const ios = useIosApp();
  const [manualMode, setManualMode] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [removalMessage, setRemovalMessage] = useState("");
  const entryHandled = useRef(false);
  const { confirmRemoval, removalDialog } = useConfirmRemoval();
  const [mealType, setMealType] = useState<string>(initialMeal);
  useEffect(() => { setMealType(initialMeal); }, [initialMeal]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedImageDataUrl, setSelectedImageDataUrl] = useState<string | null>(null);
  const [manualMealText, setManualMealText] = useState("");
  const [estimate, setEstimate] = useState<FoodEstimate | null>(null);
  const [foodLogs, setFoodLogs] = useState<FoodLog[]>([]);
  const [historyLogs, setHistoryLogs] = useState<FoodLog[]>([]);
  const [historyRange, setHistoryRange] = useState<RangeFilter>("7d");
  const [historyOrder, setHistoryOrder] = useState<OrderFilter>("newest");
  const [historyNextOffset, setHistoryNextOffset] = useState<number | null>(null);
  const [historyStatus, setHistoryStatus] = useState("");
  const [isLoadingHistoryMore, setIsLoadingHistoryMore] = useState(false);
  const [deletingFoodLogId, setDeletingFoodLogId] = useState<string | null>(null);
  const [user, setUser] = useState<FoodUser | null>(null);
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([]);
  const [resolvedTargets, setResolvedTargets] = useState<ResolvedNutritionTargets | null>(null);
  const [status, setStatus] = useState("Upload a food photo to estimate calories and macros.");
  const [isEstimating, setIsEstimating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [wasEdited, setWasEdited] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [showBarcode, setShowBarcode] = useState(false);
  const [barcodeMeal, setBarcodeMeal] = useState(false);
  const [showEstimateEditor, setShowEstimateEditor] = useState(false);
  const [showPortionEditor, setShowPortionEditor] = useState(false);
  const [showPortionDiagnostics, setShowPortionDiagnostics] = useState(false);
  const [savedMeal, setSavedMeal] = useState<SavedMealSummary | null>(null);
  const [shareCard, setShareCard] = useState<{ blob: Blob; previewUrl: string; data: FoodShareCardData; format: FoodShareFormat } | null>(null);
  const [isPreparingShareCard, setIsPreparingShareCard] = useState(false);
  const [shareError, setShareError] = useState("");
  const [allowance, setAllowance] = useState<FoodAiAllowance | null>(null);
  const [mealSpeechAvailable, setMealSpeechAvailable] = useState(isMealSpeechPotentiallyAvailable);
  const [isListeningForMeal, setIsListeningForMeal] = useState(false);
  const [mealSpeechMessage, setMealSpeechMessage] = useState("");
  const [view, setView] = useState<"log" | "history">(initialView);
  const captureRef = useRef<HTMLElement>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const foodNameInputRef = useRef<HTMLInputElement | null>(null);
  const foodLogsRequestRef = useRef(0);
  const saveLockRef = useRef(false);
  const mealSpeechRequestRef = useRef(0);
  const mealSpeechLockRef = useRef(false);

  const mealPreview = previewUrl ?? savedMeal?.imagePreviewUrl;
  useEffect(() => {
    if (!mealPreview) return;
    return () => URL.revokeObjectURL(mealPreview);
  }, [mealPreview]);

  useEffect(() => {
    if (!shareCard) return;
    return () => URL.revokeObjectURL(shareCard.previewUrl);
  }, [shareCard]);

  async function openFoodShareCard(data: FoodShareCardData) {
    if (isPreparingShareCard) return;
    setIsPreparingShareCard(true);
    setShareError("");
    try {
      const format: FoodShareFormat = data.imageUrl ? "story" : "post";
      const blob = await renderFoodShareCard(data, format);
      setShareCard({ blob, previewUrl: URL.createObjectURL(blob), data, format });
    } catch (error) {
      setShareError(error instanceof Error ? error.message : "Could not prepare your meal card. Please try again.");
    } finally {
      setIsPreparingShareCard(false);
    }
  }

  async function changeFoodShareFormat(format: FoodShareFormat) {
    if (!shareCard || format === shareCard.format || isPreparingShareCard) return;
    setIsPreparingShareCard(true);
    setShareError("");
    try {
      const blob = await renderFoodShareCard(shareCard.data, format);
      setShareCard({ blob, previewUrl: URL.createObjectURL(blob), data: shareCard.data, format });
    } catch (error) {
      setShareError(error instanceof Error ? error.message : "Could not prepare your meal card. Please try again.");
    } finally {
      setIsPreparingShareCard(false);
    }
  }

  async function loadFoodLogs() {
    const requestId = ++foodLogsRequestRef.current;
    const response = await getFoodLogs();
    if (requestId === foodLogsRequestRef.current) {
      setFoodLogs(response.foodLogs);
    }
  }

  const loadHistoryLogs = useCallback(async (offset = 0, append = false) => {
    setHistoryStatus(offset ? "" : "Loading your meal history...");
    const response = await getFoodLogs({ range: historyRange, order: historyOrder, limit: 30, offset });
    setHistoryLogs((current) => append ? [...current, ...response.foodLogs] : response.foodLogs);
    setHistoryNextOffset(response.nextOffset ?? null);
    setHistoryStatus("");
  }, [historyOrder, historyRange]);

  async function loadUser() {
    const [response, weights, targets] = await Promise.all([getMe(), getWeightLogs(), getMyNutritionTargets()]);
    setUser(response.user);
    setWeightLogs(weights.weightLogs);
    setResolvedTargets(targets.targets);
  }

  const loadAllowance = useCallback(async () => {
    const response = await getFoodAiAllowance();
    setAllowance(response.allowance);
  }, []);

  useEffect(() => {
    Promise.allSettled([loadFoodLogs(), loadAllowance(), loadUser()]).catch(() => {
      setStatus("Upload a food photo to estimate calories and macros.");
    });
  }, [loadAllowance]);

  useEffect(() => {
    let active = true;
    getMealSpeechAvailability().then((availability) => {
      if (active) setMealSpeechAvailable(availability.available);
    });
    return () => {
      active = false;
      mealSpeechRequestRef.current += 1;
      cancelMealSpeechRecognition().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (view !== "history") return;
    loadHistoryLogs().catch((error) => {
      setHistoryStatus(error instanceof Error ? error.message : "Could not load meal history.");
    });
  }, [view, loadHistoryLogs]);

  const todaysFoodLogs = useMemo(() => {
    const today = localDateKey();
    return foodLogs.filter((log) => localDateKey(log.logged_at) === today);
  }, [foodLogs]);

  const todaysTotals = useMemo(
    () =>
      todaysFoodLogs.reduce(
        (total, log) => ({
          calories: total.calories + Number(log.calories),
          proteinG: total.proteinG + Number(log.protein_g),
          carbsG: total.carbsG + Number(log.carbs_g),
          fatG: total.fatG + Number(log.fat_g)
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
      ),
    [todaysFoodLogs]
  );

  const macroTotal = useMemo(() => {
    if (!estimate) return 0;
    return Math.round(estimate.proteinG * 4 + estimate.carbsG * 4 + estimate.fatG * 9);
  }, [estimate]);

  const nutritionTargets = useMemo(() => calculateAdaptiveNutritionTargets({
    goalType: user?.goal_type,
    sex: user?.gender === "female" || user?.gender === "male" ? user.gender : "prefer_not_to_say",
    ageYears: user?.age_years,
    heightCm: user?.height_cm,
    weightKg: weightLogs[0]?.weight_kg ?? user?.starting_weight_kg,
    targetWeightKg: user?.target_weight_kg,
    activityLevel:
      user?.activity_level === "low" || user?.activity_level === "moderate" || user?.activity_level === "high"
        ? user.activity_level
        : "moderate",
    bodyComposition: user?.athlete_mode_enabled ? user.body_composition_nutrition ?? undefined : undefined
  }, weightLogs.map((log) => ({ weightKg: log.weight_kg, loggedAt: log.logged_at }))), [user, weightLogs]);

  const effectiveNutritionTargets = useMemo(() => ({
    ...nutritionTargets,
    calorieTarget: resolvedTargets?.calories ?? nutritionTargets.calorieTarget,
    proteinTargetG: resolvedTargets?.proteinG ?? nutritionTargets.proteinTargetG,
    carbsTargetG: resolvedTargets?.carbsG ?? nutritionTargets.carbsTargetG,
    fatTargetG: resolvedTargets?.fatG ?? nutritionTargets.fatTargetG,
    waterTargetMl: resolvedTargets?.waterMl ?? nutritionTargets.waterTargetMl
  }), [nutritionTargets, resolvedTargets]);

  const isStarterNutritionGuide = resolvedTargets?.source === "ascend_recommendation" && !(
    user?.goal_type &&
    user?.age_years &&
    user?.height_cm &&
    (weightLogs[0]?.weight_kg ?? user?.starting_weight_kg)
  );

  const validMacros = estimate && [estimate.proteinG, estimate.carbsG, estimate.fatG]
    .every((value) => Number.isFinite(value) && value >= 0);
  const canSaveEstimate = Boolean(estimate?.foodName.trim() && Number.isSafeInteger(estimate.calories)
    && estimate.calories > 0 && validMacros);
  const foodShareEnabled = user?.is_platform_owner === true || process.env.NEXT_PUBLIC_FOOD_SHARE_PUBLIC === "true";

  const currentMealInsight = estimate && !manualMode ? mealInsight(estimate, effectiveNutritionTargets) : null;
  const portionAwareEstimate = estimate?.analysisVersion === "portion_aware_v1" && estimate.items?.length
    ? estimate
    : null;
  const groupedHistoryDays = useMemo(() => {
    const map = new Map<string, FoodLog[]>();
    for (const log of historyLogs) {
      const key = localDateKey(log.logged_at);
      if (!key) continue;
      map.set(key, [...(map.get(key) ?? []), log]);
    }

    const visibleKeys = Array.from(map.keys())
      .filter((dateKey) => historyRange === "all" || dateKeysForRange(historyRange).includes(dateKey))
      .sort((a, b) => historyOrder === "newest" ? b.localeCompare(a) : a.localeCompare(b));

    return visibleKeys.map((dateKey) => {
      const logs = [...(map.get(dateKey) ?? [])].sort((a, b) => new Date(a.logged_at).getTime() - new Date(b.logged_at).getTime());
      const totals = summarizeLogs(logs);
      const status = complianceStatus(logs, totals, effectiveNutritionTargets);
      return {
        dateKey,
        logs,
        totals,
        status,
        observations: mealObservations(logs, totals, effectiveNutritionTargets)
      };
    });
  }, [effectiveNutritionTargets, historyLogs, historyOrder, historyRange]);

  async function loadMoreHistory() {
    if (historyNextOffset === null) return;
    setIsLoadingHistoryMore(true);
    try {
      await loadHistoryLogs(historyNextOffset, true);
    } catch (error) {
      setHistoryStatus(error instanceof Error ? error.message : "Could not load more meals.");
    } finally {
      setIsLoadingHistoryMore(false);
    }
  }

  async function handleDeleteFoodLog(log: Pick<FoodLog, "id" | "estimated_food_name">, undo = false) {
    if (deletingFoodLogId || saveLockRef.current) return;
    if (!undo && !await confirmRemoval(`Remove “${log.estimated_food_name}” from your meal history? This cannot be undone.`)) return;
    setRemovalMessage("");

    setDeletingFoodLogId(log.id);
    try {
      await deleteFoodLog(log.id);
      foodLogsRequestRef.current += 1;
      setFoodLogs((current) => current.filter((item) => item.id !== log.id));
      setHistoryLogs((current) => current.filter((item) => item.id !== log.id));
      forgetDashboardRecord("food", log.id);
      setSavedMeal((current) => current?.id === log.id ? null : current);
      if (undo) void iosFeedback("light");
      setRemovalMessage(undo ? "Meal undone. Your totals have been updated." : "Meal removed. Your daily totals have been updated.");
    } catch (error) {
      setRemovalMessage(error instanceof Error ? error.message : "Could not remove this meal. Please try again.");
    } finally {
      setDeletingFoodLogId(null);
    }
  }

  const estimateFoodWithRetry = useCallback(async (imageDataUrl: string, trace?: FrontendFoodAiTrace | null) => {
    let lastError: unknown;

    for (let attempt = 0; attempt < 1; attempt += 1) {
      try {
        if (attempt > 0) {
          setStatus("AI is taking another look at the same photo...");
          await sleep(1200 * attempt);
        }
        markFrontendStage(trace ?? null, "API request starts", { attempt: attempt + 1 });
        const response = await timeFrontendStage(trace ?? null, "API request to /food-logs/estimate-data-url", () => estimateFoodFromDataUrl(imageDataUrl), {
          attempt: attempt + 1
        });
        markFrontendStage(trace ?? null, "API response received", { attempt: attempt + 1 });
        if (response.performance && trace) trace.backend = response.performance;
        if (response.allowance) setAllowance(response.allowance);
        return response;
      } catch (error) {
        lastError = error;
        if (!shouldRetryEstimate(error) || attempt === 0) break;
      }
    }

    throw lastError instanceof Error ? lastError : new Error("AI estimate failed.");
  }, []);

  function startManualEntry(barcodeEstimate?: FoodEstimate) {
    setShowBarcode(false);
    setBarcodeMeal(Boolean(barcodeEstimate));
    setManualMode(true);
    setAiFailed(false);
    setPreviewUrl(null);
    setSelectedImageDataUrl(null);
    setSelectedFile(null);
    setManualMealText("");
    setSaveError("");
    setWasEdited(!barcodeEstimate);
    setEstimate(barcodeEstimate ?? { ...manualEstimate(), notes: "" });
    setShowEstimateEditor(true);
    window.requestAnimationFrame(() => foodNameInputRef.current?.focus());
  }

  const beginSelectedFileFlow = useCallback((file: File | null, traceSource = "image-selected-auto-analysis") => {
    const trace = createFrontendFoodAiTrace(traceSource, user);
    if (!file) return;
    setSaveError("");
    setManualMode(false);
    markFrontendStage(trace, "Image selected", { sizeBytes: file.size, type: file.type });

    mealSpeechRequestRef.current += 1;
    cancelMealSpeechRecognition().catch(() => undefined);
    mealSpeechLockRef.current = false;
    setIsListeningForMeal(false);
    setMealSpeechMessage("");

    setPreviewUrl(URL.createObjectURL(file));
    setSelectedFile(file);
    setEstimate(null);
    setManualMealText("");
    setWasEdited(false);
    setAiFailed(false);
    setSavedMeal(null);
    setShareError("");
    setShowEstimateEditor(false);
    setShowPortionEditor(false);
    setShowPortionDiagnostics(false);
    setShowManualEntry(false);
    setStatus("Photo selected. Estimating calories and macros...");
    setIsEstimating(true);

    markFrontendStage(trace, "Image compression starts");
    timeFrontendStage(trace, "Image preprocessing/compression", () => resizeImageToDataUrl(file), {
      sourceSizeBytes: file.size
    })
      .then(async (imageDataUrl) => {
        markFrontendStage(trace, "Image compression ends", { dataUrlLength: imageDataUrl.length });
        setSelectedImageDataUrl(imageDataUrl);
        return estimateFoodWithRetry(imageDataUrl, trace);
      })
      .then((response) => {
        setEstimate(response.estimate);
        setAiFailed(false);
        setShowEstimateEditor(false);
        setStatus("AI estimate ready. Review, edit if needed, then save.");
        window.setTimeout(() => {
          markFrontendStage(trace, "Result rendered to user");
          logFrontendFoodAiReport(trace);
        }, 0);
      })
      .catch((error) => {
        setEstimate(manualEstimate());
        setWasEdited(true);
        setAiFailed(true);
        setShowEstimateEditor(true);
        setStatus(estimateFailureMessage(error));
        loadAllowance().catch(() => {});
        window.setTimeout(() => {
          markFrontendStage(trace, "Result rendered to user", { state: "manual_fallback" });
          logFrontendFoodAiReport(trace);
        }, 0);
      })
      .finally(() => setIsEstimating(false));
  }, [user, estimateFoodWithRetry, loadAllowance]);

  useEffect(() => {
    if (!ios || !initialEntry || entryHandled.current || initialView !== "log") return;
    entryHandled.current = true;
    if (initialEntry === "manual") startManualEntry();
    else if (initialEntry === "describe") {
      setShowManualEntry(true);
      window.requestAnimationFrame(() => document.getElementById("manual-meal-text")?.focus());
    } else {
      const photo = takeMealPhoto();
      if (photo) beginSelectedFileFlow(photo);
      captureRef.current?.scrollIntoView?.({ block: "center" });
    }
  }, [ios, initialEntry, initialView, beginSelectedFileFlow]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    beginSelectedFileFlow(file);
  }

  async function openCameraPicker() {
    if (isEstimating || isSaving) return;
    setShowBarcode(false);
    try {
      const nativeFile = await pickNativeImage("camera");
      if (nativeFile) {
        beginSelectedFileFlow(nativeFile, "native-camera-auto-analysis");
        return;
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Camera could not open yet. Try again.");
      return;
    }
    cameraInputRef.current?.click();
  }

  async function openGalleryPicker() {
    if (isEstimating || isSaving) return;
    setShowBarcode(false);
    try {
      const nativeFile = await pickNativeImage("gallery");
      if (nativeFile) {
        beginSelectedFileFlow(nativeFile, "native-gallery-auto-analysis");
        return;
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Photo library could not open yet. Try again.");
      return;
    }
    galleryInputRef.current?.click();
  }

  async function handleEstimate() {
    if (!selectedFile) return;
    const trace = createFrontendFoodAiTrace("manual-analyze-button", user);
    markFrontendStage(trace, "User taps Analyze", { sizeBytes: selectedFile.size, type: selectedFile.type });
    setIsEstimating(true);
    setAiFailed(false);
    setEstimate(null);
    setStatus("Estimating food, calories, protein, carbs, and fat...");
    setSavedMeal(null);
    setShareError("");
    setShowEstimateEditor(false);

    try {
      markFrontendStage(trace, "Image compression starts");
      const imageDataUrl = await timeFrontendStage(trace, "Image preprocessing/compression", () => resizeImageToDataUrl(selectedFile), {
        sourceSizeBytes: selectedFile.size
      });
      markFrontendStage(trace, "Image compression ends", { dataUrlLength: imageDataUrl.length });
      setSelectedImageDataUrl(imageDataUrl);
      const response = await estimateFoodWithRetry(imageDataUrl, trace);
      setEstimate(response.estimate);
      setAiFailed(false);
      setShowEstimateEditor(false);
      setShowPortionEditor(false);
      setShowPortionDiagnostics(false);
      setStatus("AI estimate ready. Review, edit if needed, then save.");
      window.setTimeout(() => {
        markFrontendStage(trace, "Result rendered to user");
        logFrontendFoodAiReport(trace);
      }, 0);
    } catch (error) {
      if (selectedFile) {
        setEstimate(manualEstimate());
        setWasEdited(true);
        setAiFailed(true);
        setShowEstimateEditor(true);
        setStatus(estimateFailureMessage(error));
        loadAllowance().catch(() => {});
        window.setTimeout(() => {
          markFrontendStage(trace, "Result rendered to user", { state: "manual_fallback" });
          logFrontendFoodAiReport(trace);
        }, 0);
      }
    } finally {
      setIsEstimating(false);
    }
  }

  async function handleTextEstimate() {
    const description = manualMealText.trim();
    setSaveError("");
    if (description.length < 2) {
      setStatus("Type what you ate first, for example chicken rice or 2 eggs and toast.");
      return;
    }
    setShowBarcode(false);
    setIsEstimating(true);
    setAiFailed(false);
    setEstimate(null);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSelectedImageDataUrl(null);
    setWasEdited(false);
    setSavedMeal(null);
    setShareError("");
    setShowEstimateEditor(false);
    setShowPortionEditor(false);
    setShowPortionDiagnostics(false);
    setStatus("Analysing your meal description...");

    try {
      const response = await estimateFoodFromText(description);
      setEstimate(response.estimate);
      if (response.allowance) setAllowance(response.allowance);
      setShowEstimateEditor(false);
      setShowPortionEditor(false);
      setShowPortionDiagnostics(false);
      setStatus("Meal estimate ready. Review, edit if needed, then save.");
    } catch (error) {
      setEstimate({
        foodName: description,
        confidence: 0,
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        notes: "AI could not estimate this text reliably. Please add the calories and macros before saving."
      });
      setWasEdited(true);
      setAiFailed(true);
      setShowEstimateEditor(true);
      setStatus(estimateFailureMessage(error));
      loadAllowance().catch(() => {});
    } finally {
      setIsEstimating(false);
    }
  }

  async function handleMealSpeech() {
    setShowBarcode(false);
    if (isListeningForMeal) {
      setMealSpeechMessage("Finishing your meal description...");
      await stopMealSpeechRecognition().catch(() => {
        setMealSpeechMessage("I could not finish listening. Try again or type the meal instead.");
      });
      return;
    }
    if (mealSpeechLockRef.current || isEstimating || isSaving) return;

    mealSpeechLockRef.current = true;
    const requestId = ++mealSpeechRequestRef.current;
    setShowManualEntry(true);
    setIsListeningForMeal(true);
    setMealSpeechMessage("Listening... say everything you ate, then pause.");

    try {
      const result = await startMealSpeechRecognition();
      if (mealSpeechRequestRef.current !== requestId) return;
      const transcript = result.transcript.trim();
      setManualMealText(transcript);
      setMealSpeechMessage(`I heard: “${transcript}” Review it, then analyse your meal.`);
      setStatus("Voice description ready. Review it, then analyse your meal.");
    } catch (error) {
      if (mealSpeechRequestRef.current !== requestId || isMealSpeechCancellation(error)) return;
      setMealSpeechMessage(mealSpeechErrorMessage(error));
    } finally {
      if (mealSpeechRequestRef.current === requestId) {
        setIsListeningForMeal(false);
        mealSpeechLockRef.current = false;
      }
    }
  }

  function updateEstimate<K extends keyof FoodEstimate>(key: K, value: FoodEstimate[K]) {
    if (!estimate) return;
    const next = { ...estimate, [key]: value };
    if (estimate.analysisVersion === "portion_aware_v1" && ["calories", "proteinG", "carbsG", "fatG"].includes(String(key))) {
      next.analysisVersion = undefined;
      next.items = undefined;
      next.portionFallback = undefined;
    }
    setEstimate(next);
    setWasEdited(true);
  }

  function updatePortionItemQuantity(itemId: string, quantity: number) {
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    setEstimate((current) => {
      if (current?.analysisVersion !== "portion_aware_v1" || !current.items?.length) return current;
      const items = current.items.map((item) => item.id === itemId ? recalculatePortionItem(item, quantity) : item);
      const totals = aggregatePortionNutrition(items);
      return {
        ...current,
        items,
        calories: Math.round(totals.calories),
        proteinG: Math.round(totals.proteinG * 10) / 10,
        carbsG: Math.round(totals.carbsG * 10) / 10,
        fatG: Math.round(totals.fatG * 10) / 10
      };
    });
    setWasEdited(true);
  }

  async function handleSave() {
    if (saveLockRef.current || deletingFoodLogId || savedMeal) return;
    if (!estimate || !canSaveEstimate) {
      setStatus("Please add the food name and calories before saving.");
      return;
    }

    saveLockRef.current = true;
    setIsSaving(true);
    setSaveError("");
    setRemovalMessage("");

    const savedLog = {
      id: `food-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      imagePreviewUrl: previewUrl,
      mealType,
      estimatedFoodName: estimate.foodName,
      calories: estimate.calories,
      proteinG: estimate.proteinG,
      carbsG: estimate.carbsG,
      fatG: estimate.fatG,
      aiEstimateRaw: manualMode ? undefined : estimate,
      wasEditedByUser: wasEdited,
      loggedAt: new Date().toISOString()
    };

    try {
      let imageS3Key: string | null = null;
      if (selectedImageDataUrl) {
        try {
          const upload = await uploadFoodPhotoDataUrl(selectedImageDataUrl);
          imageS3Key = upload.storageConfigured === false ? null : upload.key;
        } catch {
          imageS3Key = null;
        }
      }

      const response = await saveFoodLog({
        imageS3Key: imageS3Key ?? undefined,
        mealType: savedLog.mealType,
        description: manualMealText.trim() || undefined,
        estimatedFoodName: savedLog.estimatedFoodName,
        calories: savedLog.calories,
        proteinG: savedLog.proteinG,
        carbsG: savedLog.carbsG,
        fatG: savedLog.fatG,
        aiEstimateRaw: savedLog.aiEstimateRaw,
        portionAnalysis: estimate.analysisVersion === "portion_aware_v1" ? estimate : undefined,
        wasEditedByUser: wasEdited
      });
      foodLogsRequestRef.current += 1;
      rememberSavedFoodLog({
        ...response.foodLog,
        image_url: null
      });
      setFoodLogs((current) => [
        {
          ...response.foodLog,
          image_url: previewUrl
        },
        ...current.filter((log) => log.id !== response.foodLog.id)
      ]);
      setHistoryLogs((current) => [
        {
          ...response.foodLog,
          image_url: previewUrl
        },
        ...current.filter((log) => log.id !== response.foodLog.id)
      ]);
      loadFoodLogs().catch(() => {});
      void iosFeedback("success");
      if (ios && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        // The write is complete. Keep the same button in place for its checkmark.
        setConfirmed(true);
        await sleep(380);
        setConfirmed(false);
      }
      setSavedMeal({
        id: response.foodLog.id,
        foodName: savedLog.estimatedFoodName,
        calories: savedLog.calories,
        proteinG: savedLog.proteinG,
        carbsG: savedLog.carbsG,
        fatG: savedLog.fatG,
        imagePreviewUrl: previewUrl
      });
      setPreviewUrl(null);
      setManualMode(false);
      setEstimate(null);
      setSelectedFile(null);
      setSelectedImageDataUrl(null);
      setWasEdited(false);
      setAiFailed(false);
      setShowManualEntry(false);
      setShowPortionEditor(false);
      setShowPortionDiagnostics(false);
      setManualMealText("");
      setMealSpeechMessage("");
      setStatus(selectedImageDataUrl && !imageS3Key ? "Meal saved without the photo. Photo storage is temporarily unavailable." : "");
      markInstallEligible("first_action");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save food log. Please check your connection and try again.");
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <main className="ascend-page px-4 py-3 text-white sm:py-5">
      <div className="ascend-member-frame">
        <TrackingPageHeader eyebrow="Food & nutrition" title={view === "history" ? "Meal history" : "Log a meal"} disabled={isSaving} />

        <div className="ascend-surface mt-2 grid grid-cols-2 gap-1 p-1">
          <button
            type="button"
            onClick={() => setView("log")}
            className={`ascend-pressable h-11 rounded-[0.65rem] text-sm font-semibold ${view === "log" ? "bg-lime text-ink" : "text-zinc-300"}`}
          >
            Log Food
          </button>
          <button
            type="button"
            onClick={() => { setShowBarcode(false); setView("history"); }}
            className={`ascend-pressable h-11 rounded-[0.65rem] text-sm font-semibold ${view === "history" ? "bg-lime text-ink" : "text-zinc-300"}`}
          >
            Meal History
          </button>
        </div>

        <section className="ascend-surface mt-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Today's meals</p>
              <p className="mt-1 text-sm text-zinc-400">
                {todaysFoodLogs.length ? `${todaysFoodLogs.length} ${todaysFoodLogs.length === 1 ? "meal" : "meals"} logged` : "Your first meal today will appear here."}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold">{todaysTotals.calories}</p>
              <p className="text-xs text-zinc-400">of {effectiveNutritionTargets.calorieTarget.toLocaleString()} kcal</p>
            </div>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-ink">
            <div
              className="h-full rounded-full bg-lime"
              style={{ width: `${Math.min(100, Math.round((todaysTotals.calories / effectiveNutritionTargets.calorieTarget) * 100))}%` }}
            />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="ascend-inset p-2.5">
              <p className="text-[10px] uppercase text-zinc-500">Protein</p>
              <p className="mt-1 text-sm font-semibold">{Math.round(todaysTotals.proteinG)} / {effectiveNutritionTargets.proteinTargetG}g</p>
            </div>
            <div className="ascend-inset p-2.5">
              <p className="text-[10px] uppercase text-zinc-500">Carbs</p>
              <p className="mt-1 text-sm font-semibold">{Math.round(todaysTotals.carbsG)} / {effectiveNutritionTargets.carbsTargetG}g</p>
            </div>
            <div className="ascend-inset p-2.5">
              <p className="text-[10px] uppercase text-zinc-500">Fat</p>
              <p className="mt-1 text-sm font-semibold">{Math.round(todaysTotals.fatG)} / {effectiveNutritionTargets.fatTargetG}g</p>
            </div>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            {isStarterNutritionGuide
              ? "Starting guide based on the details available. Complete your profile to personalise it."
              : "Daily guide, not a strict limit. Review portions with your trainer if unsure."}
          </p>

          {todaysFoodLogs.length ? (
            <div className="mt-4 space-y-2">
              {todaysFoodLogs.map((log, index) =>
                index === 0 && log.image_url ? (
                  <article key={log.id} className="overflow-hidden rounded-xl border border-line bg-ink">
                    <div className="relative aspect-[16/7] overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={log.image_url}
                        alt={log.estimated_food_name}
                        className="h-full w-full object-cover"
                        loading="eager"
                        decoding="async"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/15 to-transparent" />
                      <button
                        type="button"
                        disabled={isSaving || !!deletingFoodLogId}
                        onClick={() => handleDeleteFoodLog(log)}
                        className="ascend-pressable absolute right-3 top-3 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm disabled:opacity-60"
                        aria-label={`Remove ${log.estimated_food_name}`}
                        title="Remove meal"
                      >
                        <Trash2 size={17} />
                      </button>
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-lime">Latest meal</p>
                          <p className="mt-1 truncate text-base font-semibold text-white">{log.estimated_food_name}</p>
                          <p className="mt-1 text-xs text-white/70">
                            P {Math.round(Number(log.protein_g))}g / C {Math.round(Number(log.carbs_g))}g / F {Math.round(Number(log.fat_g))}g
                          </p>
                        </div>
                        <p className="shrink-0 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur-sm">
                          {log.calories} kcal
                        </p>
                      </div>
                    </div>
                  </article>
                ) : (
                  <article key={log.id} className="ascend-surface-subtle p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {log.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={log.image_url} alt={log.estimated_food_name} className="h-14 w-14 shrink-0 rounded-lg object-cover" loading="lazy" decoding="async" />
                        ) : null}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{log.estimated_food_name}</p>
                          <p className="mt-1 text-xs text-zinc-400">
                            P {Math.round(Number(log.protein_g))}g / C {Math.round(Number(log.carbs_g))}g / F{" "}
                            {Math.round(Number(log.fat_g))}g
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <p className="text-sm font-semibold">{log.calories} kcal</p>
                        <button
                          type="button"
                          disabled={isSaving || !!deletingFoodLogId}
                          onClick={() => handleDeleteFoodLog(log)}
                          className="ascend-pressable grid h-11 w-11 place-items-center rounded-xl border border-red-400/30 bg-red-500/10 text-red-300 disabled:opacity-60"
                          aria-label={`Remove ${log.estimated_food_name}`}
                          title="Remove meal"
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  </article>
                )
              )}
            </div>
          ) : null}
        </section>

        {removalMessage && (!savedMeal || view === "history") && <p role="status" className="mt-3 text-sm text-zinc-200">{removalMessage}</p>}
        {view === "history" ? (
          <>
            <section className="ascend-surface mt-3 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="text-lime" size={19} />
                  <h2 className="text-base font-semibold">Meal history filters</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setView("log")}
                  className="ascend-pressable rounded-xl bg-lime px-3 py-2.5 text-sm font-semibold text-ink"
                >
                  Add meal
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {rangeOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setHistoryRange(option.value)}
                    className={`ascend-pressable h-11 rounded-xl border px-2 text-sm font-semibold ${
                      historyRange === option.value ? "border-lime bg-lime text-ink" : "border-line bg-ink text-zinc-300"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setHistoryOrder((current) => current === "newest" ? "oldest" : "newest")}
                className="ascend-pressable mt-3 h-11 w-full rounded-xl border border-line bg-ink text-sm font-semibold text-zinc-200"
              >
                {historyOrder === "newest" ? "Newest First" : "Oldest First"}
              </button>
            </section>

            {historyStatus ? <p className="ascend-surface-subtle mt-3 p-3 text-sm text-zinc-300">{historyStatus}</p> : null}

            <section className="mt-3 space-y-4">
              {groupedHistoryDays.map((day) => (
                <article key={day.dateKey} className="ascend-surface p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">{dateLabel(day.dateKey)}</h2>
                      <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                        day.status.tone === "success"
                          ? "bg-lime text-ink"
                          : day.status.tone === "warning"
                            ? "bg-amber/20 text-amber"
                            : "bg-red-500/15 text-red-300"
                      }`}>
                        {day.status.label}
                      </p>
                    </div>
                    <span className="ascend-inset px-3 py-2 text-sm font-semibold text-lime">{day.logs.length} meals</span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    {[
                      ["Calories", `${Math.round(day.totals.calories).toLocaleString()} kcal`],
                      ["Protein", `${Math.round(day.totals.proteinG)}g`],
                      ["Carbs", `${Math.round(day.totals.carbsG)}g`],
                      ["Fat", `${Math.round(day.totals.fatG)}g`]
                    ].map(([label, value]) => (
                      <div key={label} className="ascend-inset p-3">
                        <p className="text-xs uppercase text-zinc-500">{label}</p>
                        <p className="mt-1 text-lg font-semibold">{value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="ascend-inset mt-4 p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-lime">Daily notes</p>
                    <div className="mt-2 space-y-1">
                      {day.observations.map((observation) => (
                        <p key={observation} className="text-sm leading-6 text-zinc-300">{observation}</p>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    {day.logs.map((log) => {
                      const ai = parseAiEstimate(log.ai_estimate_raw);
                      return (
                        <div key={log.id} className="ascend-surface-subtle p-3">
                          <div className="flex items-start gap-3">
                            {log.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={log.image_url} alt={log.estimated_food_name} className="h-16 w-16 shrink-0 rounded-lg object-cover" loading="lazy" decoding="async" />
                            ) : (
                              <div className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-surface text-zinc-500">
                                <Utensils size={18} />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold">{log.estimated_food_name}</p>
                                  <p className="mt-1 text-xs text-zinc-500">{formatHistoryTime(log.logged_at)}</p>
                                </div>
                                <p className="shrink-0 text-sm font-semibold">{Math.round(asNumber(log.calories))} kcal</p>
                              </div>
                              <p className="mt-2 text-xs text-zinc-400">
                                P {Math.round(asNumber(log.protein_g))}g / C {Math.round(asNumber(log.carbs_g))}g / F {Math.round(asNumber(log.fat_g))}g
                              </p>
                              {ai.confidence !== undefined ? (
                                <p className="mt-2 text-xs text-zinc-500">AI confidence: {Math.round(ai.confidence * 100)}%</p>
                              ) : null}
                              {ai.notes || log.description ? (
                                <p className="mt-2 text-xs leading-5 text-zinc-400">{ai.notes ?? log.description}</p>
                              ) : null}
                              <button
                                type="button"
                                disabled={isSaving || !!deletingFoodLogId}
                                onClick={() => handleDeleteFoodLog(log)}
                                className="ascend-pressable mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-3 text-sm font-semibold text-red-300 disabled:opacity-60"
                              >
                                <Trash2 size={16} />
                                {deletingFoodLogId === log.id ? "Removing..." : "Remove meal"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}

              {!groupedHistoryDays.length && !historyStatus ? (
                <article>
                  <DelightEmptyState
                    tone="teal"
                    title="Your meal story starts with one photo."
                    body="No meals match this view yet. Try another range or log your next meal when you're ready."
                    action={
                      <button
                        type="button"
                        onClick={() => setView("log")}
                        className="ascend-pressable flex h-11 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink"
                      >
                        Log your first meal
                      </button>
                    }
                  />
                </article>
              ) : null}
            </section>

            {historyNextOffset !== null ? (
              <button
                type="button"
                disabled={isLoadingHistoryMore}
                onClick={loadMoreHistory}
                className="ascend-pressable mt-4 h-12 w-full rounded-xl border border-lime/40 bg-lime/10 font-semibold text-lime disabled:opacity-60"
              >
                {isLoadingHistoryMore ? "Loading..." : "Load more meals"}
              </button>
            ) : null}
          </>
        ) : (
          <>
        <input
          ref={cameraInputRef}
          accept="image/*"
          capture="environment"
          className="hidden"
          type="file"
          onChange={handleFileChange}
          disabled={isEstimating || isSaving}
        />
        <input
          ref={galleryInputRef}
          accept="image/*"
          className="hidden"
          type="file"
          onChange={handleFileChange}
          disabled={isEstimating || isSaving}
        />

        {savedMeal ? (
          <section className="ascend-food-result mt-3 overflow-hidden rounded-2xl border border-lime/35 bg-surface" aria-live="polite">
            {savedMeal.imagePreviewUrl ? (
              <div className="relative aspect-[16/8] overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={savedMeal.imagePreviewUrl} alt={savedMeal.foodName} className="h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4 text-left">
                  {ios ? <FeedbackRing tone="fuel" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-lime text-ink shadow-[0_0_32px_rgba(53,242,208,0.28)]"><Check size={24} strokeWidth={2.5} /></span>}
                  <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime">Meal saved</p><h2 className="mt-1 text-xl font-semibold text-white">{savedMeal.foodName}</h2></div>
                </div>
              </div>
            ) : (
              <div className="px-5 pt-5 text-center">
                {ios ? <div className="flex justify-center"><FeedbackRing tone="fuel" /></div> : <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-lime text-ink shadow-[0_0_32px_rgba(53,242,208,0.28)]"><Check size={28} strokeWidth={2.5} /></div>}
                <p className="mt-4 text-xs font-semibold uppercase tracking-[0.18em] text-lime">Meal saved</p>
                <h2 className="mt-2 break-words text-xl font-semibold">{savedMeal.foodName}</h2>
              </div>
            )}
            <div className="p-5 text-center">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-ink p-3"><p className="text-xs uppercase tracking-[0.12em] text-zinc-500">Calories</p><p className="mt-1 font-semibold text-white">{Math.round(savedMeal.calories)} kcal</p></div>
              <div className="rounded-xl bg-ink p-3"><p className="text-xs uppercase tracking-[0.12em] text-zinc-500">Protein</p><p className="mt-1 font-semibold text-white">{Math.round(savedMeal.proteinG)}g</p></div>
            </div>
            {ios ? (
              <div className="mt-3 flex items-center justify-between gap-2 text-left text-sm">
                <div><p className="ascend-fuel-text font-semibold">Fuel updated</p>
                  <p className="text-zinc-300">{Math.max(0, Math.round(effectiveNutritionTargets.proteinTargetG - todaysTotals.proteinG))} g protein left today</p>
                </div>
                <button type="button" className="ascend-pressable ascend-fuel-text min-h-11 min-w-14 font-semibold underline" disabled={Boolean(deletingFoodLogId)}
                  onClick={() => handleDeleteFoodLog({ id: savedMeal.id, estimated_food_name: savedMeal.foodName }, true)}>
                  {deletingFoodLogId === savedMeal.id ? "Removing…" : "Undo"}
                </button>
              </div>
            ) : <p className="mt-4 text-sm leading-6 text-zinc-300">Your daily progress has been updated.</p>}
            {removalMessage && <p role="status" className="mt-2 text-sm text-zinc-200">{removalMessage}</p>}
            {status.startsWith("Meal saved without") && <p className="mt-2 text-sm text-amber">{status}</p>}
            {foodShareEnabled ? (
              <>
                <button type="button" disabled={isPreparingShareCard} onClick={() => openFoodShareCard({ foodName: savedMeal.foodName, calories: savedMeal.calories, proteinG: savedMeal.proteinG, carbsG: savedMeal.carbsG, fatG: savedMeal.fatG, imageUrl: savedMeal.imagePreviewUrl })} className="ascend-pressable mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7950c9] to-[#087f79] font-semibold text-white disabled:opacity-60">
                  <Share2 size={19} />{isPreparingShareCard ? "Preparing your card..." : "Share meal"}
                </button>
                {shareError ? <p className="mt-2 text-sm text-amber" role="alert">{shareError}</p> : null}
              </>
            ) : null}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Link href="/dashboard" className="ascend-pressable flex h-12 items-center justify-center rounded-xl border border-lime/30 bg-ink font-semibold text-lime">
                Back to Today
              </Link>
              <button type="button" onClick={() => setView("history")} className="ascend-pressable h-12 rounded-xl border border-line bg-ink font-semibold text-white">
                Meal history
              </button>
              <button type="button" onClick={() => setSavedMeal(null)} className="ascend-pressable col-span-2 h-12 rounded-xl bg-lime font-semibold text-ink">
                Log another
              </button>
            </div>
            </div>
          </section>
        ) : !estimate ? (
          <section ref={captureRef} className="ascend-surface mt-3 overflow-hidden">
            <div className="relative aspect-[4/3] overflow-hidden bg-ink">
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewUrl} alt="Selected meal" className="h-full w-full object-cover" />
              ) : (
                <button type="button" onClick={openCameraPicker} disabled={isEstimating || isSaving || isListeningForMeal} className="grid h-full w-full place-items-center p-6 text-center disabled:opacity-60">
                  <span>
                    <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-lime/30 bg-lime/10 text-lime shadow-[0_0_32px_rgba(53,242,208,0.12)]">
                      <Camera size={30} />
                    </span>
                    <span className="mt-4 block text-lg font-semibold text-white">Photograph your meal</span>
                    <span className="mt-2 block text-sm text-zinc-400">Ascend reads the food and prepares an estimate.</span>
                  </span>
                </button>
              )}

              <span className="pointer-events-none absolute left-4 top-4 h-7 w-7 border-l-2 border-t-2 border-lime" />
              <span className="pointer-events-none absolute right-4 top-4 h-7 w-7 border-r-2 border-t-2 border-lime" />
              <span className="pointer-events-none absolute bottom-4 left-4 h-7 w-7 border-b-2 border-l-2 border-lime" />
              <span className="pointer-events-none absolute bottom-4 right-4 h-7 w-7 border-b-2 border-r-2 border-lime" />

              {isEstimating ? (
                <div className="absolute inset-0 grid place-items-center bg-black/65 px-6 text-center" aria-live="polite">
                  <div>
                    <Sparkles className="mx-auto text-lime" size={30} />
                    <p className="mt-3 text-lg font-semibold text-white">Reading your meal</p>
                    <p className="mt-2 text-sm text-zinc-300">Identifying foods and estimating portions...</p>
                  </div>
                  <div className="ascend-food-scan-line absolute left-4 right-4 h-px bg-lime shadow-[0_0_14px_rgba(53,242,208,0.95)]" />
                </div>
              ) : null}
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">AI meal estimate</p>
                  <p className="mt-1 text-xs text-zinc-500">{allowance?.label ?? "Food photo analysis"}</p>
                </div>
                <span className="rounded-full border border-lime/30 bg-lime/10 px-3 py-1 text-xs font-semibold text-lime">{allowanceText(allowance)}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button type="button" onClick={openCameraPicker} disabled={isEstimating || isSaving || isListeningForMeal} className="ascend-pressable flex h-12 items-center justify-center rounded-xl bg-lime font-semibold text-ink disabled:opacity-60">
                  <Camera className="mr-2" size={18} />
                  {previewUrl ? "Retake" : "Take photo"}
                </button>
                <button type="button" onClick={openGalleryPicker} disabled={isEstimating || isSaving || isListeningForMeal} className="ascend-pressable flex h-12 items-center justify-center rounded-xl border border-line bg-ink font-semibold text-white disabled:opacity-60">
                  <ImagePlus className="mr-2" size={18} />
                  Gallery
                </button>
              </div>

              {user?.is_platform_owner && !showBarcode ? (
                <button type="button" onClick={() => setShowBarcode(true)} disabled={isEstimating || isSaving || isListeningForMeal}
                  className="ascend-pressable mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold text-white disabled:opacity-50">
                  <Barcode size={18} /> Scan barcode
                </button>
              ) : null}
              {user?.is_platform_owner && showBarcode ? (
                <FoodBarcodePanel onUse={startManualEntry} onClose={() => setShowBarcode(false)} />
              ) : null}

              <div className={`mt-3 grid gap-2 ${mealSpeechAvailable ? "grid-cols-2" : "grid-cols-1"}`}>
                <button
                  type="button"
                  disabled={isListeningForMeal}
                  onClick={() => { setShowBarcode(false); setShowManualEntry((current) => !current); }}
                  className="ascend-pressable flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-zinc-300 disabled:opacity-50"
                >
                  <Utensils size={17} />
                  {ios ? "Describe meal" : "Type meal"}
                  {showManualEntry ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {mealSpeechAvailable ? (
                  <button
                    type="button"
                    aria-pressed={isListeningForMeal}
                    disabled={isEstimating || isSaving}
                    onClick={() => void handleMealSpeech()}
                    className={`ascend-pressable flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition disabled:opacity-50 ${
                      isListeningForMeal ? "border-lime/50 bg-lime/15 text-lime" : "border-line bg-ink text-zinc-200"
                    }`}
                  >
                    {isListeningForMeal ? <Square size={15} fill="currentColor" /> : <Mic size={17} />}
                    {isListeningForMeal ? "Finish" : manualMealText.trim() ? "Speak again" : "Speak meal"}
                  </button>
                ) : null}
              </div>

              {ios && <button type="button" onClick={() => startManualEntry()} disabled={isEstimating || isListeningForMeal || isSaving}
                className="ascend-pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold">
                <Pencil size={16} /> Manual entry
              </button>}
              {showManualEntry ? (
                <div className="ascend-inset ascend-soft-enter mt-2 p-3">
                  <label className="text-sm font-semibold text-zinc-100" htmlFor="manual-meal-text">What did you eat?</label>
                  <textarea
                    id="manual-meal-text"
                    value={manualMealText}
                    onChange={(event) => setManualMealText(event.target.value)}
                    disabled={isEstimating || isSaving}
                    rows={2}
                    className="mt-3 w-full resize-none rounded-xl border border-line bg-surface px-4 py-3 text-base text-white outline-none transition focus:border-lime disabled:opacity-60"
                    placeholder="Chicken rice, protein shake..."
                  />
                  {mealSpeechMessage ? (
                    <div className="mt-2" aria-live="polite">
                      <p className={`text-xs leading-5 ${isListeningForMeal ? "text-lime" : "text-zinc-400"}`}>{mealSpeechMessage}</p>
                      <p className="mt-1 text-[11px] leading-5 text-zinc-500">Voice is used only while listening. Ascend keeps the text, not the recording.</p>
                    </div>
                  ) : null}
                  <button type="button" disabled={isEstimating || isListeningForMeal || manualMealText.trim().length < 2} onClick={handleTextEstimate} className="ascend-pressable mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink disabled:opacity-50">
                    {ios && isEstimating ? <span className="mr-2"><BusyIcon /></span> : <Sparkles className="mr-2" size={18} />}
                    {isEstimating ? "Analysing..." : "Analyse meal"}
                  </button>
                </div>
              ) : null}

              {previewUrl && !isEstimating ? (
                <button type="button" onClick={handleEstimate} className="ascend-pressable mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-lime font-semibold text-ink">
                  <Sparkles className="mr-2" size={18} />
                  Analyse meal
                </button>
              ) : null}
              <p className="mt-3 text-center text-[11px] leading-5 text-zinc-500">Estimates can be reviewed before anything is saved.</p>
            </div>
          </section>
        ) : (
          <form onSubmit={(event) => event.preventDefault()} className="ascend-food-result ascend-surface mt-3 overflow-hidden">
            {previewUrl ? (
              <div className="relative aspect-[16/9] overflow-hidden bg-ink">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt={estimate.foodName || "Analysed meal"} className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-4 pb-4 pt-12">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime">{manualMode ? "Manual entry" : aiFailed ? "Meal details needed" : "Meal identified"}</p>
                  <h2 className="mt-1 text-xl font-semibold text-white">{estimate.foodName || (aiFailed || manualMode ? "Add meal details" : "Review this meal")}</h2>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 border-b border-line p-4">
                <div className="grid h-11 w-11 place-items-center rounded-lg bg-lime/10 text-lime"><Utensils size={21} /></div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime">{manualMode ? barcodeMeal ? "Barcode match" : "Manual entry" : aiFailed ? "Meal details needed" : "Meal identified"}</p>
                  <h2 className="mt-1 break-words text-lg font-semibold">{estimate.foodName || (manualMode || aiFailed ? "Add meal details" : "Review this meal")}</h2>
                </div>
              </div>
            )}

            <fieldset disabled={isSaving} className="min-w-0 p-4">
              {!manualMode && (!aiFailed || canSaveEstimate) ? <div className="flex items-center gap-5">
                <div
                  className="grid h-28 w-28 shrink-0 place-items-center rounded-full p-[7px] shadow-[0_0_34px_rgba(53,242,208,0.13)]"
                  style={{ background: `conic-gradient(rgb(53 242 208) ${progressPercent(estimate.calories, effectiveNutritionTargets.calorieTarget) * 3.6}deg, rgba(113,113,122,0.2) 0deg)` }}
                >
                  <div className="grid h-full w-full place-items-center rounded-full bg-ink text-center">
                    <span>
                      <strong className="block text-2xl font-semibold text-white">{Math.round(estimate.calories)}</strong>
                      <span className="text-xs text-zinc-400">kcal</span>
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">{aiFailed || manualMode ? "Manually entered nutrition" : "Estimated nutrition"}</p>
                  <p className="mt-2 text-sm leading-6 text-zinc-300">{aiFailed || manualMode ? "Review your entries, then save them to today." : "Review the estimate, then save it to today."}</p>
                  {portionAwareEstimate ? (
                    <p className="mt-2 text-xs leading-5 text-zinc-500">{portionAwareEstimate.notes.startsWith("Identified from the package") ? "Identified from the package; check the nutrition label." : "Estimated from your photo, not measured."}</p>
                  ) : !aiFailed && !manualMode ? (
                    <p className="mt-2 text-xs text-zinc-500">{Math.round(estimate.confidence * 100)}% AI confidence</p>
                  ) : null}
                </div>
              </div> : null}

              {!manualMode && (!aiFailed || canSaveEstimate) ? <div className="ascend-inset mt-5 space-y-4 p-4">
                <MacroProgress label="Protein" value={estimate.proteinG} target={effectiveNutritionTargets.proteinTargetG} />
                <MacroProgress label="Carbohydrates" value={estimate.carbsG} target={effectiveNutritionTargets.carbsTargetG} />
                <MacroProgress label="Fat" value={estimate.fatG} target={effectiveNutritionTargets.fatTargetG} />
              </div> : null}

              {portionAwareEstimate ? (
                <section className="ascend-inset mt-4 p-4" aria-label="Estimated meal portions">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime">Zoe analysed your meal</p>
                      <p className="mt-2 text-sm font-semibold text-white">Estimated portion: {portionLabel(portionAwareEstimate.visiblePortionLabel)}</p>
                      <p className="mt-1 text-xs text-zinc-500">{portionAwareEstimate.notes.startsWith("Identified from the package") ? "Packaged food estimate. Check the label before saving." : "Estimated from your photo, not measured."}</p>
                    </div>
                    {portionAwareEstimate.portionFallback ? (
                      <span className="rounded-full border border-amber/30 bg-amber/10 px-2.5 py-1 text-[11px] font-semibold text-amber">Some amounts unclear</span>
                    ) : null}
                  </div>

                  <div className="mt-4 divide-y divide-line/70">
                    {portionAwareEstimate.items!.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-zinc-100">{item.name}</p>
                          <p className="mt-1 text-xs text-zinc-500">
                            {item.nutritionSource === "ascend_database" ? "Ascend nutrition data" : item.nutritionSource === "standard_serving_fallback" ? "Standard-serving fallback" : "AI nutrition estimate"}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold text-zinc-200">~{formatPortionItemQuantity(item)}</span>
                      </div>
                    ))}
                  </div>

                  {portionAwareEstimate.clarificationRequired && portionAwareEstimate.clarification ? (
                    <p className="mt-3 rounded-lg border border-amber/25 bg-amber/10 px-3 py-2 text-xs leading-5 text-amber">{portionAwareEstimate.clarification}</p>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setShowPortionEditor((current) => !current)}
                    className="ascend-pressable mt-4 flex h-11 w-full items-center justify-between rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-zinc-200"
                  >
                    <span className="flex items-center gap-2"><SlidersHorizontal size={17} /> Adjust portions</span>
                    {showPortionEditor ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                  </button>

                  {showPortionEditor ? (
                    <div className="ascend-soft-enter mt-3 space-y-3">
                      {portionAwareEstimate.items!.map((item) => {
                        const estimatedBase = item.estimatedQuantity ?? item.nutritionBasis.amount;
                        return (
                          <div key={item.id} className="rounded-xl border border-line bg-surface p-3">
                            <div className="flex items-center justify-between gap-3">
                              <label className="min-w-0 truncate text-sm font-semibold text-zinc-100" htmlFor={`portion-${item.id}`}>{item.name}</label>
                              <div className="flex items-center gap-2">
                                <PortionQuantityInput item={item} onCommit={(quantity) => updatePortionItemQuantity(item.id, quantity)} />
                                <span className="w-12 text-xs text-zinc-500">{item.unit}</span>
                              </div>
                            </div>
                            {item.unit === "piece" || item.unit === "slice" ? (
                              <p className="mt-3 text-xs leading-5 text-zinc-500">Use the quantity field for countable foods so whole pieces stay clear.</p>
                            ) : (
                              <div className="mt-3 grid grid-cols-3 gap-2">
                                {[
                                  { label: "Smaller", multiplier: 0.75 },
                                  { label: "Estimated", multiplier: 1 },
                                  { label: "Larger", multiplier: 1.25 }
                                ].map((option) => (
                                  <button
                                    key={option.label}
                                    type="button"
                                    onClick={() => updatePortionItemQuantity(item.id, estimatedBase * option.multiplier)}
                                    className="ascend-pressable h-9 rounded-lg border border-line bg-ink text-xs font-semibold text-zinc-300"
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <p className="text-xs leading-5 text-zinc-500">Nutrition updates immediately. Adjusting a portion does not run AI again.</p>
                    </div>
                  ) : null}

                  {user?.is_platform_owner ? (
                    <div className="mt-3 border-t border-line/70 pt-3">
                      <button
                        type="button"
                        onClick={() => setShowPortionDiagnostics((current) => !current)}
                        className="ascend-pressable flex min-h-10 w-full items-center justify-between rounded-lg px-1 text-left text-xs font-semibold text-zinc-500"
                      >
                        <span>Owner pilot diagnostics</span>
                        {showPortionDiagnostics ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                      {showPortionDiagnostics ? (
                        <div className="ascend-soft-enter mt-2 space-y-2" data-testid="owner-portion-diagnostics">
                          <p className="text-[11px] text-zinc-500">Analysis version: {portionAwareEstimate.analysisVersion}</p>
                          {portionAwareEstimate.items!.map((item) => (
                            <div key={item.id} className="rounded-lg border border-dashed border-line bg-ink/45 p-3 text-[11px] leading-5 text-zinc-400">
                              <p className="font-semibold text-zinc-200">{item.name}</p>
                              <p>AI quantity: {item.estimatedQuantity === null ? "Unavailable" : `${item.estimatedQuantity} ${item.unit}`}</p>
                              <p>Final quantity: {item.finalQuantity === null ? "Unavailable" : `${item.finalQuantity} ${item.unit}`}</p>
                              <p>Food confidence: {Math.round(item.foodConfidence * 100)}% · Portion confidence: {Math.round(item.portionConfidence * 100)}%</p>
                              <p>Nutrition source: {item.nutritionSource}</p>
                              <p>Scalable database density: {item.nutritionSource === "ascend_database" ? "Available" : "Unavailable"}</p>
                              <p>AI nutrition fallback: {item.nutritionSource === "ai_estimate" ? "Yes" : "No"} · Standard-serving fallback: {item.portionSource === "standard_serving_fallback" ? "Yes" : "No"}</p>
                              <p>Basis: {item.nutritionBasis.amount} {item.nutritionBasis.unit} · Final: {Math.round(item.nutrition.calories)} kcal / P {Math.round(item.nutrition.proteinG)}g / C {Math.round(item.nutrition.carbsG)}g / F {Math.round(item.nutrition.fatG)}g</p>
                              {item.fallbackReason ? <p>Fallback reason: {item.fallbackReason}</p> : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {currentMealInsight ? (
                <div className="mt-4 rounded-lg border border-lime/25 bg-lime/10 p-3">
                  <p className="text-sm font-semibold text-lime">{currentMealInsight.title}</p>
                  <p className="mt-1 text-sm leading-6 text-zinc-200">{currentMealInsight.detail}</p>
                </div>
              ) : null}

              {aiFailed ? (
                <div className="mt-4 rounded-lg border border-amber/40 bg-amber/10 p-3">
                  <p className="text-sm leading-6 text-amber">{status}</p>
                  {status.startsWith("AI data sharing is off.") ? (
                    <Link href="/ai-privacy" className="ascend-pressable mt-3 flex min-h-11 w-full items-center justify-center rounded-xl bg-amber font-semibold text-ink">
                      Open AI privacy
                    </Link>
                  ) : (
                    <button className="ascend-pressable mt-3 flex h-11 w-full items-center justify-center rounded-xl bg-amber font-semibold text-ink disabled:opacity-60" disabled={isEstimating} onClick={selectedFile ? handleEstimate : handleTextEstimate} type="button">
                      <Sparkles className="mr-2" size={18} />
                      {isEstimating ? "Trying again..." : "Try AI again"}
                    </button>
                  )}
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setShowEstimateEditor((current) => !current);
                  window.setTimeout(() => foodNameInputRef.current?.focus(), 0);
                }}
                className="ascend-pressable mt-4 flex h-11 w-full items-center justify-between rounded-xl border border-line bg-ink px-4 text-sm font-semibold text-zinc-200"
              >
                <span className="flex items-center gap-2"><Pencil size={17} /> {manualMode ? "Meal details" : "Edit estimate"}</span>
                {showEstimateEditor ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </button>

              {showEstimateEditor ? (
                <div className="ascend-inset ascend-soft-enter mt-3 space-y-4 p-4">
                  <Field label={manualMode ? "Food name" : "Detected foods"}><input ref={foodNameInputRef} className={inputClass} value={estimate.foodName} onChange={(event) => updateEstimate("foodName", event.target.value)} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Calories"><input className={inputClass} type="number" min="1" step="1" inputMode="numeric" onFocus={(e) => e.currentTarget.select()} value={estimate.calories} onChange={(event) => updateEstimate("calories", Number(event.target.value))} /></Field>
                    <Field label="Protein"><input className={inputClass} type="number" min="0" step="any" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} value={estimate.proteinG} onChange={(event) => updateEstimate("proteinG", Number(event.target.value))} /></Field>
                    <Field label="Carbs"><input className={inputClass} type="number" min="0" step="any" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} value={estimate.carbsG} onChange={(event) => updateEstimate("carbsG", Number(event.target.value))} /></Field>
                    <Field label="Fat"><input className={inputClass} type="number" min="0" step="any" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} value={estimate.fatG} onChange={(event) => updateEstimate("fatG", Number(event.target.value))} /></Field>
                  </div>
                  <p className="text-xs leading-5 text-zinc-500">Macro calories: {macroTotal} kcal. {estimate.notes}</p>
                </div>
              ) : null}

              <label className="mt-4 block text-sm text-zinc-300">Meal category
                <select aria-label="Meal category" value={mealType} onChange={event => setMealType(event.target.value)} className={`${inputClass} mt-2`}>
                  <option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option>
                </select>
              </label>
              {saveError && <p role="alert" className="mt-3 text-sm text-red-300">{saveError} Your entries are still here.</p>}
              {!canSaveEstimate && <p className="mt-3 text-sm text-zinc-300" role="status">
                {!validMacros ? "Enter zero or more grams for each nutrient." : "Enter a food name and a positive whole number of calories."}
              </p>}
              <button type="button" aria-busy={isSaving && !confirmed} aria-live="polite"
                data-phase={confirmed ? "saved" : isSaving ? "saving" : "idle"}
                disabled={isSaving || !!deletingFoodLogId || !canSaveEstimate} onClick={handleSave}
                className={`${ios ? "ascend-meal-submit" : ""} ascend-pressable mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-lime text-base font-semibold text-ink shadow-[0_12px_30px_rgba(53,242,208,0.16)] disabled:cursor-not-allowed disabled:opacity-60`}>
                {confirmed ? <Check size={21} /> : ios && isSaving ? <BusyIcon /> : <Save size={19} />}
                <span className="ascend-meal-label ml-2">{confirmed ? "Meal saved" : isSaving ? "Saving meal..." : saveError ? "Retry save" : "Save meal"}</span>
              </button>
              {foodShareEnabled ? (
                <>
                  <button type="button" disabled={isPreparingShareCard || !canSaveEstimate || isSaving} onClick={() => estimate && openFoodShareCard({ foodName: estimate.foodName, calories: estimate.calories, proteinG: estimate.proteinG, carbsG: estimate.carbsG, fatG: estimate.fatG, imageUrl: previewUrl })} className="ascend-pressable mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-lime/35 bg-lime/10 font-semibold text-lime disabled:opacity-50">
                    <Share2 size={18} />{isPreparingShareCard ? "Preparing your card..." : "Share result"}
                  </button>
                  {shareError ? <p className="mt-2 text-sm text-amber" role="alert">{shareError}</p> : null}
                </>
              ) : null}
              <button type="button" onClick={previewUrl ? openCameraPicker : () => { setEstimate(null); setSaveError(""); setShowManualEntry(!manualMode); setManualMode(false); }} disabled={isSaving} className="ascend-pressable mt-2 h-11 w-full rounded-xl text-sm font-semibold text-zinc-400 disabled:opacity-60">
                {previewUrl ? "Retake photo" : manualMode ? "Other entry methods" : "Change description"}
              </button>
              {!aiFailed && status.startsWith("Could not") ? <p className="mt-3 text-center text-sm text-red-300">{status}</p> : null}
            </fieldset>
          </form>
        )}
          </>
        )}
      </div>
      {shareCard ? <FoodSharePreview blob={shareCard.blob} previewUrl={shareCard.previewUrl} foodName={shareCard.data.foodName} format={shareCard.format} hasPhoto={Boolean(shareCard.data.imageUrl)} isPreparing={isPreparingShareCard} renderError={shareError} onFormatChange={changeFoodShareFormat} onClose={() => setShareCard(null)} /> : null}
      {removalDialog}
    </main>
  );
}
