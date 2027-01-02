"use client";

import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AscendDNAService, AscendDnaEvent, buildCoachZoeProactiveInsight, calculateAdaptiveNutritionTargets, calculateTodayRecoverySignal, CoachingMode, combineTodayActivityCalories, formatActivityVolume } from "@ascend/shared";
import { Activity, ArrowRight, Beef, CalendarDays, Check, ChevronDown, Droplets, Flame, HeartPulse, Home, Plus, Scale, Sparkles, Target, Trophy, UserRound, X, Zap } from "lucide-react";
import { ptBookingEnabled } from "@/lib/ptBookingFlag";
import { useMonthlyChallengesAvailable } from "@/lib/useMonthlyChallengesAvailable";
import {
  acknowledgeGoalMilestone,
  clearAscendResponseCache,
  completeMission,
  getAscendMemory,
  getBurnLogs,
  getCoachPresence,
  getComplianceToday,
  getTodayRecoveryCheckin,
  getHabitLogs,
  getHabits,
  getAthleteDashboard,
  getFoodLogs,
  getHealthSyncStatus,
  getLatestRecognition,
  getMe,
  getMyNutritionTargets,
  getMyProgressComparison,
  getGoalStatus,
  getMyStreak,
  getProgressPhotos,
  getTodayMission,
  getTodayPriorityRecommendation,
  getTodayWorkout,
  getWaterLogs,
  getWeightLogs,
  saveRecoveryCheckin,
  AthleteDashboard,
  AscendMemoryResponse,
  CoachPresenceSettings,
  CoachPresenceMessage,
  DailyCoachingDecisionInsight,
  TodayPriorityRecommendation,
  DailyWorkout
} from "@/lib/ascendApi";
import { AccountBar } from "@/components/AccountBar";
import { BrandMark } from "@/components/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { localDateKey } from "@/lib/date";
import { useLocalDateKey } from "@/lib/useLocalDateKey";
import { clearDashboardRecord, DASHBOARD_RECORD_EVENT, DashboardActionType, readDashboardRecord, readRecentDashboardAction } from "@/lib/dataSync";
import { cacheAccountProfile, getCachedAccountProfile, loadAccountPlan } from "@/lib/accountSession";
import { AccountBarSkeleton, SectionShell, SkeletonBlock, SkeletonCardList, SkeletonStatGrid, SkeletonText } from "@/components/PerceivedLoading";
import { ZoeAvatar } from "@/components/ExperienceVisuals";
import { AscendRiseMomentum } from "@/components/dashboard/AscendRiseMomentum";
import { getAscendMorphV22Timing, useAscendLaunchMorphV22 } from "@/components/dashboard/AscendLaunchMorphV22";
import { claimTodayEssentialsColdLaunch } from "@/lib/todayEssentialsLaunch";
import { isIosApp, isIosFreeEdition, useIosApp } from "@/lib/appEdition";
import { iosFeedback } from "@/lib/iosFeedback";
import { MealActions } from "@/components/food/MealActions";
import { AppleHealthInvitation,AppleHealthReminder,useAppleHealthInvitation } from "@/components/dashboard/AppleHealthInvitation";
import type { AdaptiveProgrammeProgress } from "@ascend/shared";
import { TodayWorkoutCard } from "@/components/dashboard/TodayWorkoutCard";
import { ThemedDashboardHero } from "@/components/dashboard/ThemedDashboardHero";
import { getFirebaseClientAuth, waitForFirebasePersistence } from "@/lib/firebase";
import { readWorkoutSessionDraft, type WorkoutSessionDraft } from "@/lib/workoutSessionDraft";
import { consumeDashboardPanelLaunch } from "@/lib/dashboardPanelLaunch";

type DashboardUser = Awaited<ReturnType<typeof getMe>>["user"];
type FoodLog = Awaited<ReturnType<typeof getFoodLogs>>["foodLogs"][number];
type WeightLog = Awaited<ReturnType<typeof getWeightLogs>>["weightLogs"][number];
type WaterLog = Awaited<ReturnType<typeof getWaterLogs>>["waterLogs"][number];
type Habit = Awaited<ReturnType<typeof getHabits>>["habits"][number];
type HabitLog = Awaited<ReturnType<typeof getHabitLogs>>["habitLogs"][number];
type BurnLog = Awaited<ReturnType<typeof getBurnLogs>>["burnLogs"][number];
type DailyMission = Awaited<ReturnType<typeof getTodayMission>>["mission"];
type LatestRecognition = Awaited<ReturnType<typeof getLatestRecognition>>["recognition"];
type Streak = Awaited<ReturnType<typeof getMyStreak>>["streak"];
type GoalStatus = Awaited<ReturnType<typeof getGoalStatus>>["goalStatus"];
type ProgressComparison = Awaited<ReturnType<typeof getMyProgressComparison>>["comparison"];
type ProgressPhoto = Awaited<ReturnType<typeof getProgressPhotos>>["progressPhotos"][number];
type ResolvedNutritionTargets = Awaited<ReturnType<typeof getMyNutritionTargets>>["targets"];
type TodayPriority = TodayPriorityRecommendation;
type HealthSyncStatus = Awaited<ReturnType<typeof getHealthSyncStatus>>["status"];
type MomentumSignalKey = "fuel" | "move" | "recover";
type MomentumSignal = {
  key: MomentumSignalKey;
  label: string;
  icon: typeof Beef;
  summary: string;
  detail: string;
  done: boolean;
  progress: number;
  href: string | null;
};
type CollapsibleKey =
  | "todaysNumbers";

const momentumSignalFallbackOrder: MomentumSignalKey[] = ["fuel", "move", "recover"];

function earlierDashboardEssentialsEnabled(isPlatformOwner = false) {
  return process.env.NEXT_PUBLIC_DASHBOARD_ESSENTIALS_PUBLIC === "true"
    || (process.env.NEXT_PUBLIC_DASHBOARD_ESSENTIALS_OWNER_PILOT === "true" && isPlatformOwner);
}

async function settleDashboardReads<Reads extends Record<string, Promise<unknown>>>(reads: Reads) {
  const entries = Object.entries(reads);
  const results = await Promise.allSettled(entries.map(([, request]) => request));
  return Object.fromEntries(entries.map(([key], index) => [key, results[index]])) as {
    [Key in keyof Reads]: PromiseSettledResult<Awaited<Reads[Key]>>;
  };
}

function sameMomentumSignalOrder(left: MomentumSignalKey[], right: MomentumSignalKey[]) {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

function buildMomentumSignalOrder(
  signals: Array<Pick<MomentumSignal, "key" | "done">>,
  priorityKey: MomentumSignalKey | null,
  currentOrder: MomentumSignalKey[] = momentumSignalFallbackOrder
) {
  const signalsByKey = new Map(signals.map((signal) => [signal.key, signal]));
  const stableOrder = [
    ...currentOrder.filter((key) => signalsByKey.has(key)),
    ...momentumSignalFallbackOrder.filter((key) => signalsByKey.has(key) && !currentOrder.includes(key))
  ];
  const incomplete = stableOrder.filter((key) => !signalsByKey.get(key)?.done);
  const completed = stableOrder.filter((key) => signalsByKey.get(key)?.done);
  const activePriority = priorityKey && incomplete.includes(priorityKey) ? priorityKey : incomplete[0] ?? null;

  return activePriority
    ? [activePriority, ...incomplete.filter((key) => key !== activePriority), ...completed]
    : [...incomplete, ...completed];
}

const goalCelebrationMessages = [
  "This is what consistency looks like.",
  "You earned this moment, one check-in at a time.",
  "Small wins stacked into a real result.",
  "Proof that showing up works.",
  "Celebrate this, then choose the next climb."
];

function formatGoal(goal?: string | null) {
  if (goal === "fat_loss") return "Fat loss";
  if (goal === "muscle_gain") return "Muscle gain";
  if (goal === "maintenance") return "Maintenance";
  return "Goal not set";
}

function effectiveCoachingMode(user: DashboardUser | null): CoachingMode {
  if (user?.assigned_trainer_id) return "human_coach";
  if (user?.coaching_mode === "ai_coach" || user?.coaching_mode === "human_coach" || user?.coaching_mode === "self_coached") return user.coaching_mode;
  return "self_coached";
}

function coachingLabel(mode: CoachingMode) {
  if (mode === "human_coach") return "Human Coach";
  if (mode === "ai_coach") return "AI Coach";
  return "Self-Coached";
}

function asNumber(value: string | number | null | undefined) {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

function clamp(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

export function SignalProgressRing({
  progress,
  done,
  priority,
  tone,
  children
}: {
  progress: number;
  done: boolean;
  priority: boolean;
  tone: MomentumSignalKey;
  children: ReactNode;
}) {
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const visibleProgress = done ? 100 : clamp(progress);
  const toneColor = tone === "fuel" ? "#a484ff" : tone === "move" ? "#35f2d0" : "#63a2ff";

  return (
    <span
      className="ascend-signal-ring relative grid h-24 w-24 shrink-0 place-items-center"
      data-state={done ? "done" : priority ? "priority" : "open"}
      data-tone={tone}
      aria-hidden="true"
    >
      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 96 96">
        <circle className="ascend-signal-ring-track" cx="48" cy="48" r={radius} fill="none" strokeWidth="5" />
        <circle
          className="ascend-signal-ring-progress transition-[stroke-dasharray] duration-700"
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={toneColor}
          strokeDasharray={`${(visibleProgress / 100) * circumference} ${circumference}`}
          style={{
            "--ascend-v2-ring-length": `${(visibleProgress / 100) * circumference}`,
            "--ascend-v2-ring-circumference": `${circumference}`
          } as CSSProperties}
          strokeLinecap="round"
          strokeWidth="5"
        />
      </svg>
      <span className="ascend-signal-ring-core relative flex h-[4.25rem] w-[4.25rem] flex-col items-center justify-center rounded-full border">
        <span className="ascend-signal-ring-icon grid h-7 place-items-center">{children}</span>
        <span className="ascend-signal-ring-value mt-0.5 text-[10px] font-bold tracking-[0.08em]">
          {done ? "DONE" : `${Math.round(visibleProgress)}%`}
        </span>
      </span>
    </span>
  );
}

function progressCopy(goal?: string | null) {
  if (goal === "fat_loss") return "toward your weight-loss goal";
  if (goal === "muscle_gain") return "toward your muscle-gain goal";
  if (goal === "maintenance") return "toward your maintenance range";
  return "after you set a goal";
}

function lastSevenDateKeys(today: string) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - (6 - index));
    return localDateKey(date.toISOString());
  });
}

function uniqueDays<T>(items: T[], getDate: (item: T) => string) {
  return new Set(items.map((item) => localDateKey(getDate(item))));
}

function toDnaAction(type: DashboardActionType): "food" | "water" | "weight" | "habit" | "activity" | "progress_photo" {
  return type === "burn" ? "activity" : type;
}

function formatShortDate(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date);
}

function recentDateKeys(days: number) {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - index);
    return localDateKey(date.toISOString());
  });
}

function summarizeRecentFoodDays(logs: FoodLog[], days = 3) {
  const keys = new Set(recentDateKeys(days));
  const stats = new Map<string, { calories: number; protein: number; count: number }>();

  for (const log of logs) {
    const key = localDateKey(log.logged_at);
    if (!keys.has(key)) continue;
    const current = stats.get(key) ?? { calories: 0, protein: 0, count: 0 };
    current.calories += asNumber(log.calories);
    current.protein += asNumber(log.protein_g);
    current.count += 1;
    stats.set(key, current);
  }

  return recentDateKeys(days).map((key) => ({
    key,
    calories: stats.get(key)?.calories ?? 0,
    protein: stats.get(key)?.protein ?? 0,
    count: stats.get(key)?.count ?? 0
  }));
}

function snapshotIcon(label: string) {
  if (label === "Calories") return Flame;
  if (label === "Protein") return Beef;
  if (label === "Water") return Droplets;
  if (label === "Calories Burned") return Activity;
  return Zap;
}

const snapshotTone = {
  calories: { icon: "bg-amber/12 text-amber", bar: "bg-amber", glow: "shadow-[0_0_16px_rgba(245,180,72,0.18)]" },
  protein: { icon: "bg-purple-400/12 text-purple-200", bar: "bg-purple-400", glow: "shadow-[0_0_16px_rgba(139,92,246,0.18)]" },
  water: { icon: "bg-calm/12 text-calm", bar: "bg-calm", glow: "shadow-[0_0_16px_rgba(61,230,209,0.18)]" },
  activity: { icon: "bg-sky-400/12 text-sky-200", bar: "bg-sky-300", glow: "shadow-[0_0_16px_rgba(125,211,252,0.16)]" },
  momentum: { icon: "bg-lime/12 text-lime", bar: "bg-lime", glow: "shadow-[0_0_16px_rgba(163,255,70,0.16)]" }
} as const;

function sectionAccent(tone: "teal" | "purple" | "lime") {
  if (tone === "purple") {
    return {
      shell: "border-purple-400/25 bg-[linear-gradient(180deg,rgba(139,92,246,0.08),rgba(18,23,33,0.98))]",
      icon: "border-purple-400/20 bg-purple-400/10 text-purple-200",
      title: "text-purple-100",
      preview: "text-zinc-400"
    };
  }
  if (tone === "lime") {
    return {
      shell: "border-lime/25 bg-[linear-gradient(180deg,rgba(163,255,70,0.06),rgba(18,23,33,0.98))]",
      icon: "border-lime/20 bg-lime/10 text-lime",
      title: "text-lime-50",
      preview: "text-zinc-400"
    };
  }
  return {
    shell: "border-calm/25 bg-[linear-gradient(180deg,rgba(61,230,209,0.07),rgba(18,23,33,0.98))]",
    icon: "border-calm/20 bg-calm/10 text-calm",
    title: "text-white",
    preview: "text-zinc-400"
  };
}

function CollapsibleSection({
  title,
  icon,
  tone = "teal",
  preview,
  previewVisual,
  children,
  isOpen,
  onToggle
}: {
  title: string;
  icon?: ReactNode;
  tone?: "teal" | "purple" | "lime";
  preview: string;
  previewVisual?: ReactNode;
  children: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const accent = sectionAccent(tone);
  return (
    <section className="ascend-today-support ascend-today-numbers mt-1 border-b border-white/[0.07]">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 py-4 text-left"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {icon ? (
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border ${accent.icon}`}>
                {icon}
              </span>
            ) : null}
            <h2 className={`text-base font-semibold ${accent.title}`}>{title}</h2>
          </div>
          <p className={`mt-1 truncate text-sm ${accent.preview}`}>{preview}</p>
          {previewVisual ? <div className="mt-2">{previewVisual}</div> : null}
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.035] text-zinc-200">
          <ChevronDown className={`transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} size={18} />
        </span>
      </button>
      <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="overflow-hidden">
          <div className="pb-5 pt-2">{children}</div>
        </div>
      </div>
    </section>
  );
}

function TodayLogAction({ href, openMeals, className, children }: {
  href: string;
  openMeals?: () => void;
  className: string;
  children: ReactNode;
}) {
  if (openMeals && href === "/food-log") {
    return <button type="button" aria-haspopup="dialog" aria-controls="meal-action-sheet"
      onClick={openMeals} className={`${className} w-full`}>{children}</button>;
  }
  return <Link href={href} className={className}>{children}</Link>;
}

export function ClientDashboard() {
  const monthlyChallengesEnabled = useMonthlyChallengesAvailable();
  const launchMorphV22 = useAscendLaunchMorphV22();
  const today = useLocalDateKey();
  const loadedDayRef = useRef(today);
  const [user, setUser] = useState<DashboardUser | null>(null);
  const [foodLogs, setFoodLogs] = useState<FoodLog[]>([]);
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([]);
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [habitLogs, setHabitLogs] = useState<HabitLog[]>([]);
  const [burnLogs, setBurnLogs] = useState<BurnLog[]>([]);
  const [dailyMission, setDailyMission] = useState<DailyMission>(null);
  const [latestRecognition, setLatestRecognition] = useState<LatestRecognition>(null);
  const [streak, setStreak] = useState<Streak | null>(null);
  const [goalStatus, setGoalStatus] = useState<GoalStatus | null>(null);
  const [progressComparison, setProgressComparison] = useState<ProgressComparison | null>(null);
  const [progressPhotos, setProgressPhotos] = useState<ProgressPhoto[]>([]);
  const [resolvedNutritionTargets, setResolvedNutritionTargets] = useState<ResolvedNutritionTargets | null>(null);
  const [healthSyncStatus, setHealthSyncStatus] = useState<HealthSyncStatus | null>(null);
  const [athleteDashboard, setAthleteDashboard] = useState<AthleteDashboard | null>(null);
  const [coachPresence, setCoachPresence] = useState<{
    latest: CoachPresenceMessage | null;
    history: CoachPresenceMessage[];
    settings: CoachPresenceSettings;
  }>({ latest: null, history: [], settings: { style: "balanced", paused: false, pauseUntil: null } });
  const [ascendMemory, setAscendMemory] = useState<AscendMemoryResponse | null>(null);
  const [momentumScore, setMomentumScore] = useState<number | null>(null);
  const [sleepQuality, setSleepQuality] = useState<"poor" | "okay" | "good" | null>(null);
  const [savingSleep, setSavingSleep] = useState(false);
  const [logMenuOpen, setLogMenuOpen] = useState(false);
  const iosApp = useIosApp();
  const [mealSheetOpen, setMealSheetOpen] = useState(false);
  const [recoverySheetOpen, setRecoverySheetOpen] = useState(false);
  const [momentumSignalOrder, setMomentumSignalOrder] = useState<MomentumSignalKey[] | null>(null);
  const [settlingMomentumSignal, setSettlingMomentumSignal] = useState<MomentumSignalKey | null>(null);
  const [momentumRewardActive, setMomentumRewardActive] = useState(false);
  const [essentialsInView, setEssentialsInView] = useState(true);
  const [essentialsEntrancePhase, setEssentialsEntrancePhase] = useState<"waiting" | "running" | "settled">("waiting");
  const [essentialsOpeningMode, setEssentialsOpeningMode] = useState<"undecided" | "stagger" | "morphV22">("undecided");
  const [todayPriorityRecommendation, setTodayPriorityRecommendation] = useState<TodayPriority | null>(null);
  const [dailyDecisionInsight, setDailyDecisionInsight] = useState<DailyCoachingDecisionInsight | null>(null);
  const [todayWorkout, setTodayWorkout] = useState<DailyWorkout | null>(null);
  const [adaptiveProgramme, setAdaptiveProgramme] = useState<AdaptiveProgrammeProgress | null>();
  const [workoutSessionDraft, setWorkoutSessionDraft] = useState<WorkoutSessionDraft | null>(null);
  const [workoutCardLoading, setWorkoutCardLoading] = useState(true);
  const [workoutCardError, setWorkoutCardError] = useState<"initial" | "refresh" | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [plan, setPlan] = useState<"free" | "premium" | "trainer_pro" | null>(null);
  const [status, setStatus] = useState("Loading your Ascend profile...");
  const [sectionLoading, setSectionLoading] = useState({ core: true, secondary: true });
  const [essentialsState, setEssentialsState] = useState<"loading" | "ready" | "error" | null>(null);
  const [essentialsLoaded, setEssentialsLoaded] = useState(false);
  const [missionStatus, setMissionStatus] = useState("");
  const [isCompletingMission, setIsCompletingMission] = useState(false);
  const [recentAction, setRecentAction] = useState<ReturnType<typeof readRecentDashboardAction>>(null);
  const [isCelebratingGoal, setIsCelebratingGoal] = useState(false);
  const [hasCelebratedGoal, setHasCelebratedGoal] = useState(false);
  const [goalCelebrationMessage, setGoalCelebrationMessage] = useState(goalCelebrationMessages[0]);
  const [openSections, setOpenSections] = useState<Record<CollapsibleKey, boolean>>({
    todaysNumbers: false
  });
  const appleHealthInvitation = useAppleHealthInvitation(user?.id || null);
  const dashboardRequestRef = useRef(0);
  const dashboardLoadInFlightRef = useRef(false);
  const dashboardDataRefreshQueuedRef = useRef(false);
  const hasLoadedDashboardRef = useRef(false);
  const dashboardMountedRef = useRef(true);
  const workoutCardLoadInFlightRef = useRef(false);
  const workoutCardRefreshQueuedRef = useRef(false);
  const hasLoadedWorkoutCardRef = useRef(false);
  // A cold launch already fetches both surfaces. iOS can then emit pageshow
  // and focus together, so only a later return should start another refresh.
  const lastLifecycleRefreshAtRef = useRef(0);
  const missionLockRef = useRef(false);
  const goalCelebrateLockRef = useRef(false);
  const recoveryCloseRef = useRef<HTMLButtonElement>(null);
  const recoveryDialogRef = useRef<HTMLElement>(null);
  const essentialsObserverRef = useRef<IntersectionObserver | null>(null);
  const essentialsSectionRef = useRef<HTMLElement | null>(null);
  const essentialsVisibleRef = useRef(false);
  const essentialsEntranceStartedRef = useRef(false);
  const essentialsV22StartedRef = useRef(false);
  const essentialsEntranceFrameOneRef = useRef<number | null>(null);
  const essentialsEntranceFrameTwoRef = useRef<number | null>(null);
  const essentialsEntranceTimerRef = useRef<number | null>(null);
  const momentumSignalOrderRef = useRef<MomentumSignalKey[] | null>(null);
  const momentumSignalCardRefs = useRef<Partial<Record<MomentumSignalKey, HTMLElement | null>>>({});
  const momentumSignalBeforeRectsRef = useRef<Partial<Record<MomentumSignalKey, DOMRect>>>({});
  const momentumSignalAnimationsRef = useRef<Partial<Record<MomentumSignalKey, Animation>>>({});
  const previousMomentumDoneRef = useRef<Record<MomentumSignalKey, boolean> | null>(null);
  const previousMomentumPriorityRef = useRef<MomentumSignalKey | null>(null);
  const latestMomentumStateRef = useRef<{
    done: Record<MomentumSignalKey, boolean>;
    priorityKey: MomentumSignalKey | null;
  } | null>(null);
  const momentumHandoffTimerRef = useRef<number | null>(null);
  const momentumRewardTimerRef = useRef<number | null>(null);
  const momentumRewardResetTimerRef = useRef<number | null>(null);
  const progressiveEssentialsEnabled = earlierDashboardEssentialsEnabled(user?.is_platform_owner === true);
  const supportingInsightsLoading = progressiveEssentialsEnabled && sectionLoading.secondary;

  useEffect(() => {
    const launch = consumeDashboardPanelLaunch(new URL(window.location.href));
    if (launch?.panel !== "recovery") return;

    setRecoverySheetOpen(true);
    window.history.replaceState(window.history.state, "", launch.cleanedPath);
  }, []);

  const loadWorkoutCard = useCallback(async function refreshWorkoutCard(): Promise<void> {
    if (workoutCardLoadInFlightRef.current) {
      workoutCardRefreshQueuedRef.current = true;
      return;
    }
    workoutCardLoadInFlightRef.current = true;
    const requestDay = localDateKey();
    if (!hasLoadedWorkoutCardRef.current) setWorkoutCardLoading(true);
    try {
      const [{ dailyWorkout, adaptiveProgramme }] = await Promise.all([
        getTodayWorkout({ timezoneOffsetMinutes: new Date().getTimezoneOffset() }),
        waitForFirebasePersistence().catch(() => undefined)
      ]);
      const ownerUid = getFirebaseClientAuth().currentUser?.uid ?? "";
      if (requestDay !== localDateKey()) return;
      setTodayWorkout(dailyWorkout);
      setAdaptiveProgramme(adaptiveProgramme);
      setWorkoutSessionDraft(ownerUid ? readWorkoutSessionDraft(ownerUid) : null);
      hasLoadedWorkoutCardRef.current = true;
      setWorkoutCardError(null);
    } catch {
      if (requestDay !== localDateKey()) return;
      if (hasLoadedWorkoutCardRef.current) {
        setWorkoutCardError("refresh");
      } else {
        // A local draft alone cannot prove that the server plan is still active.
        setTodayWorkout(null);
        setWorkoutSessionDraft(null);
        setWorkoutCardError("initial");
      }
    } finally {
      setWorkoutCardLoading(false);
      workoutCardLoadInFlightRef.current = false;
      if (workoutCardRefreshQueuedRef.current) {
        workoutCardRefreshQueuedRef.current = false;
        void refreshWorkoutCard();
      }
    }
  }, []);

  useEffect(() => {
    lastLifecycleRefreshAtRef.current = Date.now();
    void loadWorkoutCard();
  }, [loadWorkoutCard]);

  const startEssentialsEntrance = useCallback(() => {
    if (essentialsEntranceStartedRef.current || document.visibilityState === "hidden") return;
    essentialsEntranceStartedRef.current = true;

    // Consume the document's cold-launch marker even when a provider owns the
    // opening morph. Otherwise a later Meals -> Today navigation can claim the
    // stale marker and replay the legacy dashboard entrance.
    claimTodayEssentialsColdLaunch();

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduceMotion) {
      setEssentialsOpeningMode("stagger");
      setEssentialsEntrancePhase("settled");
      return;
    }

    if (launchMorphV22.enabled && launchMorphV22.holdingLaunchGlyph) {
      setEssentialsOpeningMode("morphV22");
      return;
    }

    setEssentialsOpeningMode("stagger");

    essentialsEntranceFrameOneRef.current = window.requestAnimationFrame(() => {
      essentialsEntranceFrameOneRef.current = null;
      essentialsEntranceFrameTwoRef.current = window.requestAnimationFrame(() => {
        essentialsEntranceFrameTwoRef.current = null;
        setEssentialsEntrancePhase("running");
        essentialsEntranceTimerRef.current = window.setTimeout(() => {
          essentialsEntranceTimerRef.current = null;
          setEssentialsEntrancePhase("settled");
        }, 660);
      });
    });
  }, [launchMorphV22.enabled, launchMorphV22.holdingLaunchGlyph]);

  const finishEssentialsOpening = useCallback(() => {
    if (essentialsEntranceTimerRef.current !== null) {
      window.clearTimeout(essentialsEntranceTimerRef.current);
      essentialsEntranceTimerRef.current = null;
    }
    setEssentialsEntrancePhase("settled");
  }, []);

  const observeEssentialsSection = useCallback((section: HTMLElement | null) => {
    essentialsObserverRef.current?.disconnect();
    essentialsObserverRef.current = null;
    essentialsSectionRef.current = section;
    if (!section) return;

    if (typeof IntersectionObserver === "undefined") {
      essentialsVisibleRef.current = true;
      setEssentialsInView(true);
      startEssentialsEntrance();
      return;
    }

    essentialsObserverRef.current = new IntersectionObserver(([entry]) => {
      essentialsVisibleRef.current = entry.isIntersecting;
      setEssentialsInView(entry.isIntersecting);
      if (entry.isIntersecting) startEssentialsEntrance();
    }, { threshold: 0.08 });
    essentialsObserverRef.current.observe(section);
  }, [startEssentialsEntrance]);

  useEffect(() => {
    const startWhenDocumentBecomesVisible = () => {
      if (document.visibilityState === "visible" && essentialsVisibleRef.current) {
        startEssentialsEntrance();
      }
    };
    document.addEventListener("visibilitychange", startWhenDocumentBecomesVisible);
    return () => document.removeEventListener("visibilitychange", startWhenDocumentBecomesVisible);
  }, [startEssentialsEntrance]);

  useEffect(() => () => {
    essentialsObserverRef.current?.disconnect();
    if (essentialsEntranceFrameOneRef.current !== null) window.cancelAnimationFrame(essentialsEntranceFrameOneRef.current);
    if (essentialsEntranceFrameTwoRef.current !== null) window.cancelAnimationFrame(essentialsEntranceFrameTwoRef.current);
    if (essentialsEntranceTimerRef.current !== null) window.clearTimeout(essentialsEntranceTimerRef.current);
    if (momentumHandoffTimerRef.current !== null) window.clearTimeout(momentumHandoffTimerRef.current);
    if (momentumRewardTimerRef.current !== null) window.clearTimeout(momentumRewardTimerRef.current);
    if (momentumRewardResetTimerRef.current !== null) window.clearTimeout(momentumRewardResetTimerRef.current);
    Object.values(momentumSignalAnimationsRef.current).forEach((animation) => animation?.cancel());
  }, []);

  useEffect(() => {
    if (!recoverySheetOpen) return;

    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => recoveryCloseRef.current?.focus());
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRecoverySheetOpen(false);
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        recoveryDialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [recoverySheetOpen]);

  const loadDashboard = useCallback(async function loadDashboardRequest(): Promise<void> {
    if (dashboardLoadInFlightRef.current) return;
    dashboardLoadInFlightRef.current = true;
    if (!hasLoadedDashboardRef.current) {
      setSectionLoading({ core: true, secondary: true });
      setEssentialsState("loading");
    }
    const requestId = ++dashboardRequestRef.current;
    const isCurrent = () => dashboardMountedRef.current && requestId === dashboardRequestRef.current;
    const pendingFoodLog = readDashboardRecord<FoodLog>("food");
    const pendingWeightLog = readDashboardRecord<WeightLog>("weight");
    const pendingWaterLog = readDashboardRecord<WaterLog>("water");
    const pendingBurnLog = readDashboardRecord<BurnLog>("burn");
    const pendingHabitLog = readDashboardRecord<HabitLog>("habit");
    if (pendingFoodLog) setFoodLogs(current => [pendingFoodLog, ...current.filter(log => log.id !== pendingFoodLog.id)]);
    if (pendingWeightLog) setWeightLogs(current => [pendingWeightLog, ...current.filter(log => log.id !== pendingWeightLog.id)]);
    if (pendingWaterLog) setWaterLogs(current => [pendingWaterLog, ...current.filter(log => log.id !== pendingWaterLog.id)]);
    if (pendingBurnLog) setBurnLogs(current => [pendingBurnLog, ...current.filter(log => log.id !== pendingBurnLog.id)]);
    if (pendingHabitLog) setHabitLogs(current => [pendingHabitLog, ...current.filter(log => log.id !== pendingHabitLog.id)]);

    try {
      const deferSupporting = isIosApp();
      const meRequest = getMe();
      const subscriptionRequest = loadAccountPlan().catch(() => "free" as const);
      const dailyLogs = settleDashboardReads({
        foods: getFoodLogs({ range: "30d", order: "newest", limit: 100 }),
        weights: getWeightLogs({ limit: 30 }), waters: getWaterLogs({ limit: 100 }),
        burns: getBurnLogs({ limit: 30 })
      });
      const dailyDetails = settleDashboardReads({
        targets: getMyNutritionTargets(),
        health: getHealthSyncStatus(), recovery: getTodayRecoveryCheckin()
      });
      function loadSupportingReads() {
        void getTodayPriorityRecommendation().then(response => {
          if (isCurrent() && response) {
            setTodayPriorityRecommendation(response.priority);
            setDailyDecisionInsight(response.decision?.active ? response.decision.insight : null);
          }
        }).catch(() => {});
        return {
          comparison: getMyProgressComparison().catch(() => null),
          core: settleDashboardReads({
            habits: getHabits(), habitLogs: getHabitLogs(), compliance: getComplianceToday(),
            mission: getTodayMission(), recognition: getLatestRecognition(), streak: getMyStreak(), goals: getGoalStatus()
          }),
          secondary: settleDashboardReads({
            photos: getProgressPhotos({ limit: 12 }), presence: getCoachPresence(), memory: getAscendMemory()
          })
        };
      }
      const eagerSupporting = deferSupporting ? undefined : loadSupportingReads();
      type SupportingReads = ReturnType<typeof loadSupportingReads>;
      function reconcile<T extends { id: string }>(fetched: T[], pending: T | null, kind: "food" | "weight" | "water" | "burn" | "habit") {
        const includesPending = pending && fetched.some(log => log.id === pending.id);
        if (pending && includesPending) clearDashboardRecord(kind, pending.id);
        return pending && !includesPending ? [pending, ...fetched] : fetched;
      }
      function publishDaily(data: Awaited<typeof dailyLogs>) {
        if (data.foods.status === "fulfilled") setFoodLogs(reconcile(Array.isArray(data.foods.value.foodLogs) ? data.foods.value.foodLogs : [], pendingFoodLog, "food"));
        if (data.weights.status === "fulfilled") setWeightLogs(reconcile(Array.isArray(data.weights.value.weightLogs) ? data.weights.value.weightLogs : [], pendingWeightLog, "weight"));
        if (data.waters.status === "fulfilled") setWaterLogs(reconcile(Array.isArray(data.waters.value.waterLogs) ? data.waters.value.waterLogs : [], pendingWaterLog, "water"));
        if (data.burns.status === "fulfilled") setBurnLogs(reconcile(Array.isArray(data.burns.value.burnLogs) ? data.burns.value.burnLogs : [], pendingBurnLog, "burn"));
      }
      function publishCoreSupporting(data: Awaited<SupportingReads["core"]>) {
        if (data.habits.status === "fulfilled") setHabits(Array.isArray(data.habits.value.habits) ? data.habits.value.habits : []);
        if (data.habitLogs.status === "fulfilled") setHabitLogs(reconcile(Array.isArray(data.habitLogs.value.habitLogs) ? data.habitLogs.value.habitLogs : [], pendingHabitLog, "habit"));
        if (data.mission.status === "fulfilled") setDailyMission(data.mission.value.mission);
        if (data.recognition.status === "fulfilled") setLatestRecognition(data.recognition.value.recognition);
        if (data.streak.status === "fulfilled") setStreak(data.streak.value.streak);
        if (data.goals.status === "fulfilled") setGoalStatus(data.goals.value.goalStatus);
        if (data.compliance.status === "fulfilled") setMomentumScore(data.compliance.value.compliance?.score ?? null);
      }
      function publishSecondarySupporting(data: Awaited<SupportingReads["secondary"]>) {
        if (data.photos.status === "fulfilled") setProgressPhotos(Array.isArray(data.photos.value.progressPhotos) ? data.photos.value.progressPhotos : []);
        if (data.presence.status === "fulfilled") setCoachPresence(data.presence.value);
        if (data.memory.status === "fulfilled") setAscendMemory(data.memory.value);
      }
      const cachedProfile = getCachedAccountProfile();
      // Enabled mode waits for authoritative inputs; cached profile is display-only.
      if (cachedProfile && !earlierDashboardEssentialsEnabled(cachedProfile.isPlatformOwner === true)) {
        setUser(current => current ?? ({ id: "", email: cachedProfile.email, full_name: cachedProfile.fullName, profile_photo_url: cachedProfile.profilePhotoUrl ?? null } as DashboardUser));
        setRoles(cachedProfile.roles);
      }
      const me = await meRequest;
      if (!isCurrent()) return;
      const useEssentialsLoading = earlierDashboardEssentialsEnabled(me.user.is_platform_owner === true);
      setUser(me.user);
      setRoles(Array.isArray(me.roles) ? me.roles : []);
      cacheAccountProfile({ email: me.user.email, fullName: me.user.full_name, roles: Array.isArray(me.roles) ? me.roles : [], profilePhotoUrl: me.user.profile_photo_url, isPlatformOwner: me.user.is_platform_owner === true });
      setStatus("");
      void subscriptionRequest.then(nextPlan => { if (isCurrent()) setPlan(nextPlan); });
      function loadSupporting() {
        const supporting = eagerSupporting ?? loadSupportingReads();
        const athlete = me.user.athlete_mode_enabled ? getAthleteDashboard().catch(() => null) : Promise.resolve(null);
        void athlete.then(response => { if (isCurrent()) setAthleteDashboard(response?.athlete ?? null); });
        void supporting.comparison.then(response => { if (isCurrent() && response) setProgressComparison(response.comparison); });
        return supporting;
      }

      if (useEssentialsLoading) {
        if (!hasLoadedDashboardRef.current) setEssentialsState("loading");
        function refreshSupportingCards() {
          if (!isCurrent() || dashboardDataRefreshQueuedRef.current) return;
          const supporting = loadSupporting();
          void Promise.all([supporting.core, supporting.secondary]).then(([core, secondary]) => {
            if (!isCurrent() || dashboardDataRefreshQueuedRef.current) return;
            publishCoreSupporting(core);
            publishSecondarySupporting(secondary);
            setSectionLoading(current => ({ ...current, secondary: false }));
          }).catch(() => {
            if (isCurrent()) setSectionLoading(current => ({ ...current, secondary: false }));
          });
        }
        if (!deferSupporting) refreshSupportingCards();
        const [logs, details] = await Promise.all([dailyLogs, dailyDetails]);
        const daily = { ...logs, ...details };
        // A write or midnight can invalidate all of these reads together.
        if (!isCurrent() || dashboardDataRefreshQueuedRef.current) return;
        if (daily.foods.status !== "fulfilled" || daily.weights.status !== "fulfilled" || daily.waters.status !== "fulfilled"
          || daily.burns.status !== "fulfilled" || daily.targets.status !== "fulfilled" || daily.health.status !== "fulfilled" || daily.recovery.status !== "fulfilled") {
          setEssentialsState("error");
          setSectionLoading(current => ({ ...current, core: false }));
          setStatus("Your dashboard could not refresh. Please try again.");
          return;
        }
        // React batches this coherent snapshot: intake/targets and manual/Health
        // activity never appear as a half-loaded zero or provisional balance.
        publishDaily(daily);
        setResolvedNutritionTargets(daily.targets.value.targets);
        setHealthSyncStatus(daily.health.value.status);
        setSleepQuality(daily.recovery.value.checkin?.sleep_quality ?? null);
        hasLoadedDashboardRef.current = true;
        setEssentialsLoaded(true);
        setEssentialsState("ready");
        setSectionLoading(current => ({ ...current, core: false }));
        setStatus("");
        if (deferSupporting) {
          // Give the web view a paint before sending the optional request batch.
          window.requestAnimationFrame(() => window.requestAnimationFrame(refreshSupportingCards));
        }
        return;
      }

      // Disabled accounts retain the existing group boundaries.
      const supporting = loadSupporting();
      const [logs, core] = await Promise.all([dailyLogs, supporting.core]);
      if (!isCurrent()) return;
      publishDaily(logs);
      publishCoreSupporting(core);
      hasLoadedDashboardRef.current = true;
      setSectionLoading(current => ({ ...current, core: false }));
      setStatus("");
      void Promise.all([supporting.secondary, dailyDetails]).then(([secondary, details]) => {
        if (!isCurrent()) return;
        publishSecondarySupporting(secondary);
        if (details.targets.status === "fulfilled") setResolvedNutritionTargets(details.targets.value.targets);
        if (details.health.status === "fulfilled") setHealthSyncStatus(details.health.value.status);
        if (details.recovery.status === "fulfilled") setSleepQuality(details.recovery.value.checkin?.sleep_quality ?? null);
        setSectionLoading({ core: false, secondary: false });
      }).catch(() => {
        if (isCurrent()) setSectionLoading({ core: false, secondary: false });
      });
    } catch (error) {
      if (!isCurrent()) return;
      setEssentialsState("error");
      setSectionLoading({ core: false, secondary: false });
      setStatus(error instanceof Error ? error.message : "Log in again if this page does not load your profile.");
    } finally {
      dashboardLoadInFlightRef.current = false;
      if (dashboardDataRefreshQueuedRef.current && dashboardMountedRef.current) {
        dashboardDataRefreshQueuedRef.current = false;
        clearAscendResponseCache();
        void loadDashboardRequest();
      }
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    dashboardMountedRef.current = true;

    loadDashboard().catch(() => {
      if (isMounted) setStatus("Log in again if this page does not load your profile.");
    });

    return () => {
      isMounted = false;
      dashboardMountedRef.current = false;
    };
  }, [loadDashboard]);

  useEffect(() => {
    function handleDashboardRecordUpdate() {
      if (dashboardLoadInFlightRef.current) {
        dashboardDataRefreshQueuedRef.current = true;
        return;
      }
      void loadDashboard();
    }

    window.addEventListener(DASHBOARD_RECORD_EVENT, handleDashboardRecordUpdate);
    return () => {
      window.removeEventListener(DASHBOARD_RECORD_EVENT, handleDashboardRecordUpdate);
    };
  }, [loadDashboard]);

  async function markMissionDone() {
    if (!dailyMission || dailyMission.status === "completed") return;
    if (missionLockRef.current) return;
    missionLockRef.current = true;
    setIsCompletingMission(true);
    setMissionStatus("Saving mission...");

    try {
      const response = await completeMission(dailyMission.id);
      setDailyMission({ ...dailyMission, ...response.mission });
      setMissionStatus("Mission completed. Nice work.");
    } catch {
      setMissionStatus("Could not complete this mission yet. Please try again.");
    } finally {
      missionLockRef.current = false;
      setIsCompletingMission(false);
    }
  }

  async function acknowledgeMilestone() {
    if (!goalStatus?.milestone_id) return;
    if (goalCelebrateLockRef.current) return;
    goalCelebrateLockRef.current = true;
    setHasCelebratedGoal(true);
    setGoalCelebrationMessage(goalCelebrationMessages[Math.floor(Math.random() * goalCelebrationMessages.length)]);
    setIsCelebratingGoal(true);
    if (typeof window !== "undefined" && "navigator" in window) {
      if (isIosApp()) void iosFeedback("success");
      else window.navigator.vibrate?.([18, 30, 18]);
    }
    try {
      await acknowledgeGoalMilestone(goalStatus.milestone_id);
      window.setTimeout(() => {
        setGoalStatus((current) => current ? { ...current, acknowledged_at: new Date().toISOString() } : current);
        setIsCelebratingGoal(false);
      }, 2000);
    } catch {
      goalCelebrateLockRef.current = false;
      setHasCelebratedGoal(false);
      setIsCelebratingGoal(false);
      setStatus("Your milestone is safe, but Ascend could not close this message yet.");
    }
  }

  useEffect(() => {
    function refreshOnReturn() {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastLifecycleRefreshAtRef.current < 1_000) return;
      lastLifecycleRefreshAtRef.current = now;
      void loadWorkoutCard();
      loadDashboard().catch(() => setStatus("Log in again if this page does not load your profile."));
    }

    function refreshAfterHealthUpdate() {
      if (document.visibilityState === "hidden") return;
      if (dashboardLoadInFlightRef.current) {
        dashboardDataRefreshQueuedRef.current = true;
        return;
      }
      loadDashboard().catch(() => setStatus("Log in again if this page does not load your profile."));
    }

    window.addEventListener("focus", refreshOnReturn);
    window.addEventListener("pageshow", refreshOnReturn);
    window.addEventListener("ascend:health-updated", refreshAfterHealthUpdate);

    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      window.removeEventListener("pageshow", refreshOnReturn);
      window.removeEventListener("ascend:health-updated", refreshAfterHealthUpdate);
    };
  }, [loadDashboard, loadWorkoutCard]);

  useEffect(() => {
    setRecentAction(readRecentDashboardAction());
  }, []);

  useEffect(() => {
    if (!recentAction) return;
    const remainingMs = Math.max(0, recentAction.savedAt + 25 * 60_000 - Date.now());
    const timeout = window.setTimeout(() => {
      setRecentAction(readRecentDashboardAction());
    }, remainingMs + 250);
    return () => window.clearTimeout(timeout);
  }, [recentAction]);

  useEffect(() => {
    if (loadedDayRef.current === today) return;
    loadedDayRef.current = today;
    dashboardRequestRef.current += 1;
    if (earlierDashboardEssentialsEnabled(user?.is_platform_owner === true)) {
      hasLoadedDashboardRef.current = false;
      setEssentialsLoaded(false);
      setEssentialsState("loading");
      setSectionLoading({ core: true, secondary: true });
    }
    clearAscendResponseCache();
    setSleepQuality(null);
    setHealthSyncStatus(null);
    setTodayPriorityRecommendation(null);
    setDailyDecisionInsight(null);
    setDailyMission(null);
    setRecentAction(null);
    setStreak(null);
    setMomentumScore(null);
    setGoalStatus(null);
    setTodayWorkout(null);
    setWorkoutSessionDraft(null);
    hasLoadedWorkoutCardRef.current = false;
    setWorkoutCardError(null);
    setWorkoutCardLoading(true);
    void loadWorkoutCard();
    if (dashboardLoadInFlightRef.current) dashboardDataRefreshQueuedRef.current = true;
    else void loadDashboard();
  }, [today, loadDashboard, loadWorkoutCard, user?.is_platform_owner]);

  const weekKeys = useMemo(() => lastSevenDateKeys(today), [today]);
  const todaysFood = foodLogs.filter((log) => localDateKey(log.logged_at) === today);
  const todaysWaterMl = waterLogs.filter((log) => localDateKey(log.logged_at) === today).reduce((total, log) => total + Number(log.amount_ml ?? 0), 0);
  const todaysBurnCalories = burnLogs
    .filter((log) => localDateKey(log.created_at) === today)
    .reduce((total, log) => total + Number(log.metadata?.caloriesBurned ?? 0), 0);
  const latestMealsPreview = foodLogs.slice(0, 3);
  const latestWeight = weightLogs[0];
  const previousWeight = weightLogs[1];
  const currentWeight = asNumber(latestWeight?.weight_kg);
  const startWeight = asNumber(user?.starting_weight_kg);
  const targetWeight = asNumber(user?.target_weight_kg);
  const completedHabitIds = useMemo(
    () =>
      new Set(
        habitLogs.filter((log) => log.completed && localDateKey(log.logged_at) === today).map((log) => log.habit_id)
      ),
    [habitLogs, today]
  );
  const dashboardHabits = habits.slice(0, 3);
  const habitNameById = useMemo(() => new Map(habits.map((habit) => [habit.id, habit.name])), [habits]);
  const dnaEvents = useMemo<AscendDnaEvent[]>(
    () => [
      ...foodLogs.map((log) => ({ type: "food" as const, occurredAt: log.logged_at })),
      ...waterLogs.map((log) => ({ type: "water" as const, occurredAt: log.logged_at })),
      ...weightLogs.map((log) => ({ type: "weight" as const, occurredAt: log.logged_at })),
      ...burnLogs.map((log) => ({ type: "activity" as const, occurredAt: log.created_at })),
      ...progressPhotos.map((photo) => ({ type: "progress_photo" as const, occurredAt: photo.logged_at })),
      ...habitLogs.map((log) => ({
        type: "habit" as const,
        occurredAt: log.logged_at,
        completed: Boolean(log.completed),
        habitName: habitNameById.get(log.habit_id) ?? null
      }))
    ],
    [burnLogs, foodLogs, habitLogs, habitNameById, progressPhotos, waterLogs, weightLogs]
  );
  const calories = todaysFood.reduce((total, log) => total + Number(log.calories), 0);
  const protein = Math.round(todaysFood.reduce((total, log) => total + asNumber(log.protein_g), 0));
  const carbs = Math.round(todaysFood.reduce((total, log) => total + asNumber(log.carbs_g), 0));
  const fat = Math.round(todaysFood.reduce((total, log) => total + asNumber(log.fat_g), 0));
  const athleteBodyComposition = user?.athlete_mode_enabled ? user.body_composition_nutrition ?? null : null;
  const nutritionTargets = calculateAdaptiveNutritionTargets({
    goalType: user?.goal_type,
    sex: user?.gender === "female" || user?.gender === "male" ? user.gender : "prefer_not_to_say",
    ageYears: user?.age_years,
    heightCm: user?.height_cm,
    weightKg: currentWeight || startWeight,
    targetWeightKg: targetWeight,
    activityLevel:
      user?.activity_level === "low" || user?.activity_level === "moderate" || user?.activity_level === "high"
        ? user.activity_level
        : "moderate",
    bodyComposition: athleteBodyComposition ?? undefined
  }, weightLogs.map((log) => ({ weightKg: log.weight_kg, loggedAt: log.logged_at })));
  const calorieTarget = resolvedNutritionTargets?.calories ?? nutritionTargets.calorieTarget;
  const proteinTarget = resolvedNutritionTargets?.proteinG ?? nutritionTargets.proteinTargetG;
  const carbsTarget = resolvedNutritionTargets?.carbsG ?? nutritionTargets.carbsTargetG;
  const fatTarget = resolvedNutritionTargets?.fatG ?? nutritionTargets.fatTargetG;
  const nutritionSourceLabel = resolvedNutritionTargets?.sourceLabel
    ?? (athleteBodyComposition ? "Body Scan + Ascend" : "Ascend Recommendation");
  const nutritionSourceTone = resolvedNutritionTargets?.source === "coach_plan"
    ? "text-calm"
    : resolvedNutritionTargets?.source === "body_scan"
      ? "text-purple-300"
      : "text-lime";
  const proteinLeft = Math.max(proteinTarget - protein, 0);
  const calorieProgress = clamp(Math.round((calories / calorieTarget) * 100));
  const proteinProgress = clamp(Math.round((protein / proteinTarget) * 100));
  const waterProgress = clamp(Math.round((todaysWaterMl / nutritionTargets.waterTargetMl) * 100));
  const needsGuideProfile = !user?.age_years || !user?.height_cm || !user?.activity_level || !user?.gender;
  const profileIncomplete = Boolean(user) && (!user?.goal_type || !user?.age_years || !user?.height_cm || !user?.starting_weight_kg || !user?.activity_level);
  const shouldShowProfileReminder = profileIncomplete;
  const fallbackHealthSummary = healthSyncStatus?.summary ?? null;
  const fallbackSyncedSteps = fallbackHealthSummary?.todaySteps ?? 0;
  const fallbackSyncedWorkoutCompleted = fallbackHealthSummary?.workoutCompletedToday === true;
  const fallbackScore = Math.round(
    Math.min(todaysFood.length / 3, 1) * 40 +
    (todaysBurnCalories > 0 || fallbackSyncedWorkoutCompleted ? 40 : fallbackSyncedSteps >= 5000 ? 28 : fallbackSyncedSteps >= 2500 ? 16 : 0) +
    Math.min(todaysWaterMl / Math.max(nutritionTargets.waterTargetMl, 1), 1) * 20
  );
  const score = momentumScore ?? fallbackScore;
  const currentStreak = Number(streak?.current ?? 0);
  const scoreLabel =
    currentStreak >= 7
      ? `${currentStreak}-day streak`
      : currentStreak >= 2
        ? `${currentStreak}-day rhythm`
        : score >= 80
          ? "Best this month"
          : score >= 60
            ? "Building momentum"
            : "Start today";
  const streakTitle = currentStreak >= 2 ? `${currentStreak}-day consistency streak` : currentStreak === 1 ? "You checked in today" : "Start a streak today";
  const streakCopy =
    currentStreak >= 5
      ? "You are building a strong rhythm between sessions."
      : currentStreak >= 2
        ? "Keep showing up. Small check-ins are adding up."
        : streak?.checkedInToday
          ? "One check-in today counts. Come back tomorrow to build the streak."
          : "Log one thing today to get moving again.";
  const safeRoles = Array.isArray(roles) ? roles : [];
  const canTrain = safeRoles.some((role) => ["trainer", "admin", "owner"].includes(role));
  const canAdmin = safeRoles.some((role) => ["admin", "owner"].includes(role));
  const hasPremiumAccess = plan === "premium" || plan === "trainer_pro" || canAdmin;
  const coachingMode = effectiveCoachingMode(user);

  const weeklyFoodDays = uniqueDays(foodLogs.filter((log) => weekKeys.includes(localDateKey(log.logged_at))), (log) => log.logged_at);
  const weeklyWaterDays = uniqueDays(waterLogs.filter((log) => weekKeys.includes(localDateKey(log.logged_at))), (log) => log.logged_at);
  const weeklyBurnDays = uniqueDays(burnLogs.filter((log) => weekKeys.includes(localDateKey(log.created_at))), (log) => log.created_at);
  const weeklyHabitDays = uniqueDays(
    habitLogs.filter((log) => log.completed && weekKeys.includes(localDateKey(log.logged_at))),
    (log) => log.logged_at
  );
  const proteinConsistency = weekKeys.filter((key) => {
    const dailyProtein = foodLogs
      .filter((log) => localDateKey(log.logged_at) === key)
      .reduce((total, log) => total + asNumber(log.protein_g), 0);
    return dailyProtein >= proteinTarget;
  }).length;
  const recentFoodDayStats = summarizeRecentFoodDays(foodLogs, 3);
  const lowProteinDays3 = recentFoodDayStats.filter((day) => day.count > 0 && day.protein < proteinTarget * 0.6).length;
  const highCaloriesDays3 = recentFoodDayStats.filter((day) => day.count > 0 && day.calories > calorieTarget * 1.1).length;
  const lowCaloriesDays3 = recentFoodDayStats.filter((day) => day.count > 0 && day.calories < calorieTarget * 0.65).length;
  const healthSyncSummary = healthSyncStatus?.summary ?? null;
  const hasSyncedActivity = Boolean(healthSyncSummary?.connected);
  const activitySummary = healthSyncStatus?.activitySummary ?? null;
  const syncedSteps = activitySummary ? activitySummary.steps ?? 0 : healthSyncSummary?.todaySteps ?? 0;
  const syncedActiveCalories = activitySummary ? activitySummary.displayedCalories ?? 0 : healthSyncSummary?.todayActiveCalories ?? 0;
  const syncedWorkoutCompleted = activitySummary ? activitySummary.workoutCount > 0 : healthSyncSummary?.workoutCompletedToday === true;
  const syncedWorkoutCount = healthSyncSummary?.workoutsThisWeek ?? 0;
  const todayActivityCalories = activitySummary ? Math.round(activitySummary.displayedCalories ?? 0) : combineTodayActivityCalories(todaysBurnCalories, syncedActiveCalories);
  const hasActivityCalories = todayActivityCalories > 0;
  const manualMovementLogged = todaysBurnCalories > 0;
  const syncedMovementUnderway = syncedActiveCalories >= 80 || syncedSteps >= 2500 || syncedWorkoutCompleted;

  const goalProgress = (() => {
    if (!startWeight || !targetWeight || !currentWeight || startWeight === targetWeight) return null;
    const totalChangeNeeded = Math.abs(startWeight - targetWeight);
    const progressChange =
      user?.goal_type === "muscle_gain"
        ? currentWeight - startWeight
        : user?.goal_type === "maintenance"
          ? Math.max(0, totalChangeNeeded - Math.abs(currentWeight - targetWeight))
          : startWeight - currentWeight;
    return clamp(Math.round((progressChange / totalChangeNeeded) * 100));
  })();

  const remainingWeight = targetWeight && currentWeight ? Math.abs(currentWeight - targetWeight) : null;

  const navItems = canTrain || canAdmin
    ? [
        { href: "/dashboard", label: "Home", icon: Home, selected: true, show: true },
        { href: "/trainer", label: "Trainer", icon: UserRound, selected: false, show: canTrain },
        { href: "/admin", label: "Admin", icon: Target, selected: false, show: canAdmin }
      ].filter((item) => item.show)
    : [
        { href: "/dashboard", label: "Today", icon: Home, selected: true, show: true },
        { href: "/food-log", label: "Meals", icon: Beef, selected: false, show: true },
        { href: "/coach", label: "Zoe", icon: Sparkles, selected: false, show: true },
        { href: "/journey", label: "Journey", icon: Activity, selected: false, show: true },
        { href: "/profile", label: "Profile", icon: UserRound, selected: false, show: true }
      ];
  const dnaProfile = useMemo(
    () =>
      AscendDNAService.buildProfile({
        now: new Date(),
        events: dnaEvents,
        currentStreak,
        bestStreak: streak?.best ?? currentStreak,
        momentumScores: momentumScore === null ? [] : [{ score: momentumScore, occurredAt: new Date() }]
      }),
    [currentStreak, dnaEvents, momentumScore, streak?.best]
  );
  const recentCelebration = recentAction ? AscendDNAService.getCelebration(toDnaAction(recentAction.type)) : null;
  const goalCompletedToday = Boolean(goalStatus?.milestone_id);
  const yesterday = useMemo(() => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - 1);
    return localDateKey(date.toISOString());
  }, [today]);
  const weightLostFromStart = startWeight && currentWeight && startWeight > currentWeight ? startWeight - currentWeight : 0;
  const latestBurnLog = burnLogs[0];
  const latestWorkoutTitle = typeof latestBurnLog?.metadata?.workoutTitle === "string" ? latestBurnLog.metadata.workoutTitle : null;
  const completedZoeWorkoutToday = burnLogs.find((log) =>
    localDateKey(log.created_at) === today && String(log.metadata?.source ?? "").startsWith("coach_zoe_workout_"));
  const completedWorkoutCard = completedZoeWorkoutToday ? {
    title: completedZoeWorkoutToday.metadata?.workoutTitle ?? "Today’s workout",
    durationMinutes: typeof completedZoeWorkoutToday.metadata?.durationMinutes === "number"
      ? completedZoeWorkoutToday.metadata.durationMinutes
      : null
  } : null;
  const latestWorkoutCompletedToday = Boolean(latestBurnLog && localDateKey(latestBurnLog.created_at) === today);
  const latestWorkoutCompletedYesterday = Boolean(latestBurnLog && localDateKey(latestBurnLog.created_at) === yesterday);
  const isFirstDayState =
    !foodLogs.length &&
    !weightLogs.length &&
    !waterLogs.length &&
    !burnLogs.length &&
    !habits.length &&
    !habitLogs.length &&
    !progressPhotos.length &&
    currentStreak === 0;
  const todayPriority = todayPriorityRecommendation
    ? {
        key: todayPriorityRecommendation.key,
        hero: todayPriorityRecommendation.title,
        reason: todayPriorityRecommendation.reason,
        href: todayPriorityRecommendation.href,
        cta: todayPriorityRecommendation.cta
      }
    : isFirstDayState
      ? {
          key: "Meal" as const,
          hero: "Start with your first meal",
          reason: "One honest check-in is enough to help Ascend begin learning your routine.",
          href: "/food-log",
          cta: "Log Meal"
        }
      : {
          key: null,
          hero: "Keep today simple",
          reason: "Your recent progress is still here. Choose one useful action when you are ready.",
          href: "/progress",
          cta: "View Progress"
        };
  const highlightedTaskKey = recentAction
    ? recentAction.type === "food"
      ? "Food logged"
      : recentAction.type === "water"
        ? "Water completed"
        : recentAction.type === "weight"
          ? "Weight recorded"
          : recentAction.type === "burn"
            ? "Workout completed"
            : "Habit completed"
    : null;
  const todayProgressItems = [
    goalCompletedToday
      ? { label: "Goal", value: "Done", detail: "completed" }
      : { label: "Food", value: `${todaysFood.length}`, detail: todaysFood.length === 1 ? "meal" : "meals" },
    { label: "Water", value: `${(todaysWaterMl / 1000).toFixed(1)}L`, detail: `${(nutritionTargets.waterTargetMl / 1000).toFixed(1)}L guide` },
    { label: "Activity", value: `${todaysBurnCalories}`, detail: "kcal burn" }
  ];
  const weightDelta = latestWeight && previousWeight ? asNumber(latestWeight.weight_kg) - asNumber(previousWeight.weight_kg) : null;
  const latestMemoryMilestone = ascendMemory?.timeline?.[0];
  const historyDayKeys = new Set<string>();
  for (const item of foodLogs) historyDayKeys.add(localDateKey(item.logged_at));
  for (const item of waterLogs) historyDayKeys.add(localDateKey(item.logged_at));
  for (const item of weightLogs) historyDayKeys.add(localDateKey(item.logged_at));
  for (const item of burnLogs) historyDayKeys.add(localDateKey(item.created_at));
  for (const item of habitLogs) historyDayKeys.add(localDateKey(item.logged_at));
  for (const item of progressPhotos) historyDayKeys.add(localDateKey(item.logged_at));
  const totalLoggedActivities =
    foodLogs.length + waterLogs.length + weightLogs.length + burnLogs.length + habitLogs.length + progressPhotos.length;
  const proactiveCoachInsight = buildCoachZoeProactiveInsight({
    goalType: user?.goal_type ?? null,
    currentStreak,
    momentumScore: score,
    previousMomentumScore: progressComparison?.baseline.momentum ?? null,
    todaysFoodCount: todaysFood.length,
    caloriesToday: calories,
    calorieTarget,
    proteinTodayG: protein,
    proteinTargetG: proteinTarget,
    waterTodayMl: todaysWaterMl,
    waterTargetMl: nutritionTargets.waterTargetMl,
    workoutDays7: weeklyBurnDays.size,
    daysSinceWorkout: latestBurnLog ? Math.max(0, Math.floor((Date.now() - new Date(latestBurnLog.created_at).getTime()) / 86_400_000)) : null,
    lowProteinDays3,
    highCaloriesDays3,
    lowCaloriesDays3,
    weightTrendKg: weightDelta,
    latestWorkout: latestBurnLog
      ? {
          title: latestWorkoutTitle,
          type:
            typeof latestBurnLog.metadata?.workoutType === "string"
              ? latestBurnLog.metadata.workoutType
              : typeof latestBurnLog.metadata?.activityType === "string"
                ? latestBurnLog.metadata.activityType
                : null,
          completedToday: latestWorkoutCompletedToday,
          completedYesterday: latestWorkoutCompletedYesterday
        }
      : null,
    healthSync: healthSyncSummary
      ? {
          connected: healthSyncSummary.connected,
          todaySteps: healthSyncSummary.todaySteps,
          averageSteps7d: healthSyncSummary.averageSteps7d,
          todayActiveCalories: healthSyncSummary.todayActiveCalories,
          workoutsThisWeek: healthSyncSummary.workoutsThisWeek,
          workoutCompletedToday: healthSyncSummary.workoutCompletedToday
        }
      : null,
    recentMilestoneTitle: latestMemoryMilestone?.title ?? null,
    historyDaysTracked: historyDayKeys.size,
    totalLoggedActivities
  });
  const weightPreview = latestWeight
    ? `${asNumber(latestWeight.weight_kg).toFixed(1)}kg${weightDelta !== null ? ` / ${weightDelta > 0 ? "+" : ""}${weightDelta.toFixed(1)}kg` : ""}`
    : "Record your first weight check-in";
  const waterPreview = `${(todaysWaterMl / 1000).toFixed(1)}L today / ${weeklyWaterDays.size}/7 days`;
  const workoutPreview = latestBurnLog?.metadata?.activityVolume
    ? `${latestBurnLog.metadata.activityType} · ${formatActivityVolume(latestBurnLog.metadata.activityVolume)}`
    : latestBurnLog?.metadata?.activityType && latestBurnLog.metadata.caloriesBurned == null && !latestBurnLog.metadata.workoutTitle
      ? [latestBurnLog.metadata.activityType, latestBurnLog.metadata.durationMinutes && latestBurnLog.metadata.durationMinutes + " min"].filter(Boolean).join(" / ")
      : latestBurnLog
    ? latestBurnLog.metadata?.workoutTitle
      ? `${latestBurnLog.metadata.workoutTitle} / ${Number(latestBurnLog.metadata?.caloriesBurned ?? 0).toLocaleString()} kcal`
      : `${Number(latestBurnLog.metadata?.caloriesBurned ?? 0).toLocaleString()} kcal / ${formatShortDate(latestBurnLog.created_at)}`
    : syncedWorkoutCompleted
      ? `Workout detected automatically / ${syncedWorkoutCount} this week`
    : "Your first activity log is waiting";
  const weeklyReportPreview = hasPremiumAccess ? "Your weekly reflection is ready" : "Premium unlocks weekly reflections";
  const memoryPreview = latestMemoryMilestone ? `Latest milestone: ${latestMemoryMilestone.title}` : "Your first milestone is waiting";
  const photoPreview = progressPhotos.length ? `${progressPhotos.length} photos / latest ${formatShortDate(progressPhotos[0]?.logged_at)}` : "Take your first progress photo";
  const habitsPreview = dashboardHabits.length ? `${completedHabitIds.size}/${habits.length} habits done today` : "Build your first repeatable habit";
  const bodyScanPreview = user?.athlete_mode_enabled
    ? athleteBodyComposition?.scanCount
      ? `Body fat ${athleteBodyComposition.bodyFatPercent ?? "--"}% / ${athleteBodyComposition.scanCount} scans`
      : "Your first Body Scan is waiting"
    : "Athlete Mode only";
  const trackPreview = calories > 0 || protein > 0 || todaysWaterMl > 0 || currentWeight || todaysBurnCalories > 0
    ? [
        calories > 0 ? `${calories.toLocaleString()} kcal` : null,
        protein > 0 ? `${protein}g protein` : null,
        todaysWaterMl > 0 ? `${(todaysWaterMl / 1000).toFixed(1)}L` : null,
        currentWeight ? `${currentWeight.toFixed(1)}kg` : null,
        todaysBurnCalories > 0 ? `${todaysBurnCalories} kcal` : null,
        syncedSteps > 0 ? `${syncedSteps.toLocaleString()} steps` : null
      ].filter((item): item is string => Boolean(item)).join(" • ")
    : "Today's nutrition, hydration, weight and activity";
  const journeyHighlights = [
    progressPhotos.length ? `Photo ${formatShortDate(progressPhotos[0]?.logged_at)}` : null,
    hasPremiumAccess ? "Weekly reflection ready" : null,
    latestMemoryMilestone ? latestMemoryMilestone.title : null,
    user?.athlete_mode_enabled && athleteBodyComposition?.scanCount ? `${athleteBodyComposition.scanCount} body scans` : null
  ].filter((item): item is string => Boolean(item));
  const journeyPreview = journeyHighlights.length ? journeyHighlights.slice(0, 2).join(" • ") : "Photos, reflections, milestones and scans";
  const habitsGoalHighlights = [
    habits.length ? `${completedHabitIds.size}/${habits.length} habits` : null,
    currentStreak > 0 ? `${currentStreak}-day streak` : null,
    goalProgress !== null ? `${goalProgress}% goal progress` : null,
    scoreLabel
  ].filter((item): item is string => Boolean(item));
  const habitsGoalsPreview = habitsGoalHighlights.slice(0, 2).join(" • ");
  const hasTodaysNumbers =
    calories > 0 ||
    protein > 0 ||
    todaysWaterMl > 0 ||
    syncedSteps > 0 ||
    todayActivityCalories > 0;
  const dailyCoachingMessage = (() => {
    if (dailyDecisionInsight) {
      return {
        label: dailyDecisionInsight.title,
        message: dailyDecisionInsight.body,
        detail: "One clear direction, based on what matters most today."
      };
    }
    if (coachPresence.latest?.message && proactiveCoachInsight.key === "steady") {
      return {
        label: "Coach Presence",
        message: coachPresence.latest.message,
        detail: "A small check-in based on your recent rhythm."
      };
    }
    if (latestRecognition?.message && proactiveCoachInsight.key === "steady") {
      return {
        label: "Trainer noticed",
        message: latestRecognition.message,
        detail: latestRecognition.trainer_name ? `From ${latestRecognition.trainer_name}` : "Your effort was seen."
      };
    }
    if (recentCelebration && proactiveCoachInsight.key === "steady") {
      return {
        label: "Nice work",
        message: recentCelebration.secondary,
        detail: "Take the win before chasing the next task."
      };
    }
    return {
      label: proactiveCoachInsight.title,
      message: proactiveCoachInsight.body,
      detail:
        proactiveCoachInsight.key === "steady"
          ? "Small steady actions still count today."
          : "Coach Zoe noticed something worth your attention."
    };
  })();
  const primaryAction = isIosFreeEdition() && todayPriority.href === "/progress"
    ? { label: "View Journey", href: "/journey" }
    : { label: todayPriority.cta, href: todayPriority.href };
  const heroSupportingCopy = (() => {
    return todayPriority.reason;
  })();
  const coachedFocusMessage = (() => {
    if (dailyMission?.title) {
      return {
        message: dailyMission.title,
        detail: dailyMission.trainer_name ? `Shared by ${dailyMission.trainer_name}.` : "Your trainer is keeping today's focus simple."
      };
    }
    if (latestRecognition?.message) {
      return {
        message: latestRecognition.message,
        detail: latestRecognition.trainer_name ? `From ${latestRecognition.trainer_name}.` : "A note from your coach."
      };
    }
    if (coachPresence.latest?.message) {
      return {
        message: coachPresence.latest.message,
        detail: "Support between sessions, shaped by your recent activity."
      };
    }
    return {
      message: "Your coach wants today's basics to feel easy to complete.",
      detail: "Open your messages when you're ready for the latest note."
    };
  })();
  const athleteTrainingFocus = (() => {
    if (!athleteDashboard) return "Open Athlete Mode to review today's readiness and targets.";
    const todayTarget = athleteDashboard.targets.find((target) => target.cadence === "daily" && target.notes);
    if (todayTarget?.notes) return todayTarget.notes;
    if (athleteDashboard.latestReview?.summary) return athleteDashboard.latestReview.summary;
    if (athleteDashboard.readinessTrend.warningPatterns[0]) return athleteDashboard.readinessTrend.warningPatterns[0];
    return "Use today's check-in to guide training intensity.";
  })();
  const progressPreview = (() => {
    if (weightLostFromStart >= 0.1) {
      return {
        title: "You're lighter than when you started.",
        detail: `${weightLostFromStart.toFixed(1)}kg down. Every small decision is adding up.`
      };
    }
    if (goalCompletedToday) {
      return {
        title: "You hit your goal today.",
        detail: "Take the win in. This came from repetition, not luck."
      };
    }
    if (currentStreak >= 7) {
      return {
        title: "This is one of your best recent stretches.",
        detail: `${currentStreak} steady days. The routine is starting to feel more natural.`
      };
    }
    if (currentStreak >= 2) {
      return {
        title: "Consistency is starting to show up.",
        detail: `${currentStreak} steady days in a row. Keep the chain feeling easy.`
      };
    }
    if (latestMemoryMilestone?.title) {
      return {
        title: latestMemoryMilestone.title,
        detail: "Your recent progress is starting to feel like a real story."
      };
    }
    if (goalProgress !== null) {
      return {
        title: "You're moving closer to your goal.",
        detail: `${goalProgress}% there. Small check-ins are still doing the heavy lifting.`
      };
    }
    return {
      title: "Your journey starts here.",
      detail: "Ascend will remember the small wins that follow."
    };
  })();
  const athleteTodaySummary = (() => {
    if (!user?.athlete_mode_enabled) return null;
    if (!athleteDashboard) {
      return "Open Athlete Mode for today's readiness and event countdown.";
    }
    const parts = [
      athleteDashboard.readiness.status,
      athleteDashboard.countdown ? `${athleteDashboard.countdown.days} days out` : null,
      athleteTrainingFocus
    ].filter((item): item is string => Boolean(item));
    return parts.slice(0, 2).join(" · ");
  })();
  const hasHumanCoachSignal = Boolean(dailyMission?.title || latestRecognition?.message);
  const coachCardTitle = hasHumanCoachSignal
    ? dailyMission?.trainer_name ?? latestRecognition?.trainer_name ?? "Your coach"
    : "Coach Zoe";
  const coachCardMessage = hasHumanCoachSignal ? coachedFocusMessage.message : dailyCoachingMessage.message;
  const coachCardDetail = hasHumanCoachSignal ? coachedFocusMessage.detail : dailyCoachingMessage.detail;
  const completeCoachSentences = coachCardMessage.match(/[^.!?]+[.!?]+/g)?.slice(0, 2).join(" ").trim();
  const coachCardSnippet = isFirstDayState
    ? "I'll learn what helps you as you check in. For now, keep today simple."
    : completeCoachSentences ?? coachCardMessage;
  const fuelDetail = todaysFood.length
    ? proteinTarget > 0 && protein < proteinTarget
      ? `${Math.max(proteinTarget - protein, 0)}g protein left today`
      : proteinTarget > 0
        ? "Protein guide reached"
        : "Meal activity recorded"
    : weeklyFoodDays.size
      ? `Meals logged on ${weeklyFoodDays.size} of 7 days`
      : "Your first meal starts the picture";
  const moveDetail = todaysBurnCalories > 0 || syncedSteps > 0 || syncedWorkoutCompleted
    ? "Movement recorded today"
    : weeklyBurnDays.size
      ? `${weeklyBurnDays.size} active ${weeklyBurnDays.size === 1 ? "day" : "days"} this week`
      : "Nothing recorded today";
  const recoverDetail = todaysWaterMl > 0
    ? sleepQuality
      ? `${(Math.max(nutritionTargets.waterTargetMl - todaysWaterMl, 0) / 1000).toFixed(1)}L water left · ${sleepQuality} sleep`
      : `${(Math.max(nutritionTargets.waterTargetMl - todaysWaterMl, 0) / 1000).toFixed(1)}L water left · sleep optional`
    : sleepQuality
      ? `No water yet · ${sleepQuality} sleep`
      : "No water or sleep check-in yet";
  const recoverySignal = calculateTodayRecoverySignal({
    waterMl: todaysWaterMl,
    waterTargetMl: nutritionTargets.waterTargetMl,
    sleepQuality
  });
  const momentumSignals: MomentumSignal[] = [
    {
      key: "fuel",
      label: "Fuel",
      icon: Beef,
      summary: todaysFood.length ? `${todaysFood.length} ${todaysFood.length === 1 ? "meal" : "meals"}` : "No log yet",
      detail: fuelDetail,
      done: todaysFood.length > 0,
      progress: calorieProgress,
      href: "/food-log"
    },
    {
      key: "move",
      label: "Move",
      icon: Activity,
      summary: todayActivityCalories > 0
        ? `${todayActivityCalories.toLocaleString()} kcal`
        : syncedSteps > 0
          ? `${syncedSteps.toLocaleString()} steps`
          : syncedWorkoutCompleted
            ? "Workout synced"
            : "No log yet",
      detail: moveDetail,
      done: manualMovementLogged || syncedMovementUnderway,
      progress: manualMovementLogged || syncedWorkoutCompleted
        ? 100
        : Math.max(
            syncedSteps > 0 ? clamp(Math.round((syncedSteps / 8000) * 100)) : 0,
            syncedActiveCalories > 0 ? clamp(Math.round((syncedActiveCalories / 300) * 100)) : 0
          ),
      href: "/burn-log"
    },
    {
      key: "recover",
      label: "Recover",
      icon: HeartPulse,
      summary: todaysWaterMl > 0
        ? `${(todaysWaterMl / 1000).toFixed(1)}L water`
        : sleepQuality
          ? `${sleepQuality.charAt(0).toUpperCase()}${sleepQuality.slice(1)} sleep`
          : "Water + sleep",
      detail: recoverDetail,
      done: recoverySignal.done,
      progress: recoverySignal.progress,
      href: null
    }
  ];
  const priorityMomentumKey: MomentumSignalKey | null = todayPriority.key === "Meal"
    ? "fuel"
    : todayPriority.key === "Movement"
      ? "move"
      : todayPriority.key === "Water"
        ? "recover"
        : null;
  const fuelMomentumDone = momentumSignals.find((item) => item.key === "fuel")?.done ?? false;
  const moveMomentumDone = momentumSignals.find((item) => item.key === "move")?.done ?? false;
  const recoverMomentumDone = momentumSignals.find((item) => item.key === "recover")?.done ?? false;
  const derivedMomentumSignalOrder = buildMomentumSignalOrder(momentumSignals, priorityMomentumKey);
  const visibleMomentumSignalOrder = momentumSignalOrder ?? derivedMomentumSignalOrder;
  const momentumSignalsByKey = new Map(momentumSignals.map((item) => [item.key, item]));
  const activeMomentumSignals = visibleMomentumSignalOrder
    .map((key) => momentumSignalsByKey.get(key))
    .filter((item): item is MomentumSignal => Boolean(item));
  const completedMomentumSignals = momentumSignals.filter((item) => item.done).length;
  const momentumSignalProgress = Math.round((completedMomentumSignals / Math.max(momentumSignals.length, 1)) * 100);

  useLayoutEffect(() => {
    if (essentialsOpeningMode !== "morphV22" || essentialsEntrancePhase !== "waiting" || essentialsV22StartedRef.current) return;
    const section = essentialsSectionRef.current;
    if (!section) return;

    essentialsV22StartedRef.current = true;
    setEssentialsEntrancePhase("running");
    essentialsEntranceFrameOneRef.current = window.requestAnimationFrame(() => {
      essentialsEntranceFrameOneRef.current = null;
      const started = launchMorphV22.startDashboardMorph({
        section,
        signals: activeMomentumSignals.map((signal) => ({ key: signal.key, progress: signal.progress, done: signal.done })),
        onComplete: finishEssentialsOpening,
        onAbort: () => {
          setEssentialsOpeningMode("stagger");
          finishEssentialsOpening();
        }
      });

      if (started) return;
      setEssentialsOpeningMode("stagger");
      finishEssentialsOpening();
    });
  }, [activeMomentumSignals, essentialsEntrancePhase, essentialsOpeningMode, finishEssentialsOpening, launchMorphV22]);

  useEffect(() => {
    if (progressiveEssentialsEnabled && (essentialsState !== "ready" || supportingInsightsLoading)) {
      previousMomentumDoneRef.current = null;
      return;
    }
    const nextDone = {
      fuel: fuelMomentumDone,
      move: moveMomentumDone,
      recover: recoverMomentumDone
    };
    latestMomentumStateRef.current = { done: nextDone, priorityKey: priorityMomentumKey };
    const orderingSignals = momentumSignalFallbackOrder.map((key) => ({ key, done: nextDone[key] }));
    const initialOrder = buildMomentumSignalOrder(orderingSignals, priorityMomentumKey);
    const previousDone = previousMomentumDoneRef.current;

    if (!previousDone) {
      previousMomentumDoneRef.current = nextDone;
      previousMomentumPriorityRef.current = priorityMomentumKey;
      momentumSignalOrderRef.current = initialOrder;
      setMomentumSignalOrder(initialOrder);
      return;
    }

    const newlyCompleted = momentumSignalFallbackOrder.filter((key) => !previousDone[key] && nextDone[key]);
    const completionChanged = momentumSignalFallbackOrder.some((key) => previousDone[key] !== nextDone[key]);
    const priorityChanged = previousMomentumPriorityRef.current !== priorityMomentumKey;
    previousMomentumDoneRef.current = nextDone;
    previousMomentumPriorityRef.current = priorityMomentumKey;

    if (!completionChanged && !priorityChanged) return;
    if (!completionChanged && priorityChanged && momentumHandoffTimerRef.current !== null) return;

    if (momentumHandoffTimerRef.current !== null) {
      window.clearTimeout(momentumHandoffTimerRef.current);
      momentumHandoffTimerRef.current = null;
    }
    if (momentumRewardTimerRef.current !== null) {
      window.clearTimeout(momentumRewardTimerRef.current);
      momentumRewardTimerRef.current = null;
    }
    if (momentumRewardResetTimerRef.current !== null) {
      window.clearTimeout(momentumRewardResetTimerRef.current);
      momentumRewardResetTimerRef.current = null;
    }
    setMomentumRewardActive(false);

    const commitPriorityOrder = () => {
      momentumHandoffTimerRef.current = null;
      const latestState = latestMomentumStateRef.current ?? { done: nextDone, priorityKey: priorityMomentumKey };
      const latestOrderingSignals = momentumSignalFallbackOrder.map((key) => ({ key, done: latestState.done[key] }));
      const currentOrder = momentumSignalOrderRef.current ?? initialOrder;
      const nextOrder = buildMomentumSignalOrder(latestOrderingSignals, latestState.priorityKey, currentOrder);
      if (!sameMomentumSignalOrder(currentOrder, nextOrder)) {
        const beforeRects: Partial<Record<MomentumSignalKey, DOMRect>> = {};
        momentumSignalFallbackOrder.forEach((key) => {
          const element = momentumSignalCardRefs.current[key];
          if (element) beforeRects[key] = element.getBoundingClientRect();
        });
        momentumSignalBeforeRectsRef.current = beforeRects;
        momentumSignalOrderRef.current = nextOrder;
        setMomentumSignalOrder(nextOrder);
      }

      setSettlingMomentumSignal(null);
      if (momentumSignalFallbackOrder.every((key) => latestState.done[key])) {
        momentumRewardTimerRef.current = window.setTimeout(() => {
          momentumRewardTimerRef.current = null;
          setMomentumRewardActive(true);
          momentumRewardResetTimerRef.current = window.setTimeout(() => {
            momentumRewardResetTimerRef.current = null;
            setMomentumRewardActive(false);
          }, 950);
        }, 440);
      }
    };

    if (newlyCompleted.length) {
      setSettlingMomentumSignal(newlyCompleted[0]);
      momentumHandoffTimerRef.current = window.setTimeout(commitPriorityOrder, 500);
    } else {
      commitPriorityOrder();
    }
  }, [
    fuelMomentumDone,
    moveMomentumDone,
    recoverMomentumDone,
    priorityMomentumKey,
    progressiveEssentialsEnabled,
    essentialsState,
    supportingInsightsLoading
  ]);

  useLayoutEffect(() => {
    const beforeRects = momentumSignalBeforeRectsRef.current;
    if (!Object.keys(beforeRects).length) return;
    momentumSignalBeforeRectsRef.current = {};

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    momentumSignalFallbackOrder.forEach((key) => {
      const element = momentumSignalCardRefs.current[key];
      const before = beforeRects[key];
      if (!element || !before) return;

      const after = element.getBoundingClientRect();
      const deltaX = before.left - after.left;
      const deltaY = before.top - after.top;
      if (reduceMotion || (Math.abs(deltaX) < 1 && Math.abs(deltaY) < 1)) return;

      momentumSignalAnimationsRef.current[key]?.cancel();
      momentumSignalAnimationsRef.current[key] = element.animate(
        [
          { transform: `translate3d(${deltaX}px, ${deltaY}px, 0)` },
          { transform: "translate3d(0, 0, 0)" }
        ],
        { duration: 430, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
      );
    });
  }, [momentumSignalOrder]);
  const optionalLogActions = [
    { label: "Meal", href: "/food-log", icon: Beef },
    { label: "Water", href: "/water-log", icon: Droplets },
    { label: "Movement", href: "/burn-log", icon: Activity },
    { label: "Weight", href: "/weight-log", icon: Scale },
    { label: "Habits", href: "/habits", icon: Target }
  ];

  function setSectionOpen(key: CollapsibleKey, isOpen: boolean) {
    setOpenSections((current) => ({ ...current, [key]: isOpen }));
  }

  function openMealSheet() {
    void iosFeedback("light");
    setMealSheetOpen(true);
  }

  function openRecoverySheet() {
    void iosFeedback("light");
    setLogMenuOpen(false);
    setRecoverySheetOpen(true);
  }

  async function recordSleepQuality(quality: "poor" | "okay" | "good") {
    setSavingSleep(true);
    try {
      await saveRecoveryCheckin(quality);
      void iosFeedback("success");
      setSleepQuality(quality);
      setLogMenuOpen(false);
      setRecoverySheetOpen(false);
      await loadDashboard();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Sleep check-in could not be saved.");
    } finally {
      setSavingSleep(false);
    }
  }

  const initialEssentialsLoading = progressiveEssentialsEnabled && !essentialsLoaded;
  const showDashboardSkeleton = initialEssentialsLoading || (
    sectionLoading.core &&
    !user &&
    !foodLogs.length &&
    !weightLogs.length &&
    !waterLogs.length &&
    !burnLogs.length &&
    !habits.length);

  if (showDashboardSkeleton) {
    return (
      <main data-dashboard-state={initialEssentialsLoading ? essentialsState === "error" ? "error" : "loading" : undefined} className="ascend-today-canvas min-h-screen bg-ink pb-24 text-white">
        <div className="mx-auto min-h-screen w-full max-w-md px-4 pt-4">
          <header className="flex items-center justify-between py-3">
            <Link href="/" className="flex items-center gap-2">
              <BrandMark size="sm" />
              <span>
                <span className="block text-lg font-semibold leading-5">Ascend</span>
                <span className="text-xs text-zinc-400">Loading your dashboard</span>
              </span>
            </Link>
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-10 w-10 rounded-lg" />
              <SkeletonBlock className="h-10 w-10 rounded-lg" />
            </div>
          </header>

          <AccountBarSkeleton />
          <SectionShell title="Today's essentials">
            <SkeletonBlock className="h-7 w-64" />
            <div className="mt-4 space-y-3">
              <SkeletonBlock className="h-32 w-full rounded-2xl" />
              <SkeletonBlock className="h-32 w-full rounded-2xl" />
              <SkeletonBlock className="h-32 w-full rounded-2xl" />
            </div>
          </SectionShell>
          <SkeletonBlock className="h-28 w-full rounded-2xl" />
          <SectionShell title="Today's focus">
            <SkeletonText lines={2} />
            <SkeletonBlock className="mt-4 h-12 w-full rounded-xl" />
          </SectionShell>
          <SectionShell title="Today's Numbers">
            <SkeletonStatGrid count={4} />
          </SectionShell>
          <SectionShell title="Today's insight">
            <SkeletonCardList count={2} compact />
          </SectionShell>
          <p className="mt-4 rounded-lg border border-line bg-surface p-3 text-sm text-zinc-300">{status}</p>
          {initialEssentialsLoading && essentialsState === "error" ? (
            <button type="button" className="ascend-pressable mt-3 min-h-11 rounded-lg bg-lime px-4 font-semibold text-ink" onClick={() => { void loadDashboard(); }}>Retry dashboard</button>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main data-dashboard-state={progressiveEssentialsEnabled ? "ready" : undefined} className="ascend-today-canvas min-h-screen bg-ink pb-24 text-white">
      <div className="mx-auto min-h-screen w-full max-w-md px-4 pt-4">
        <header className="flex items-center justify-between py-3">
          <Link href="/dashboard" className="flex items-center gap-2">
            <BrandMark size="sm" />
            <span>
              <span className="block text-lg font-semibold leading-5">Ascend</span>
              <span className="text-xs text-zinc-400">{coachingLabel(coachingMode)}</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/coach" className="ascend-pressable grid h-11 w-11 place-items-center rounded-lg border border-line bg-surface text-purple-200" aria-label="Open Coach Zoe">
              <Sparkles size={18} />
            </Link>
          </div>
        </header>

        {status ? <p className="mt-3 overflow-hidden break-words rounded-lg border border-line bg-surface p-3 text-sm text-zinc-300">{status}</p> : null}
        {progressiveEssentialsEnabled && essentialsState === "error" ? (
          <button type="button" className="ascend-pressable mt-3 min-h-11 rounded-lg border border-line px-4 text-sm font-semibold" onClick={() => { void loadDashboard(); }}>Retry dashboard</button>
        ) : null}

        <ThemedDashboardHero
          calorieTarget={calorieTarget}
          caloriesLogged={calories}
          calorieProgress={calorieProgress}
          guideNeedsProfile={needsGuideProfile}
        />

        <AccountBar email={user?.email} fullName={user?.full_name} roles={safeRoles} plan={plan} profilePhotoUrl={user?.profile_photo_url} />
        {ptBookingEnabled && !isIosFreeEdition() && user?.primary_role === "client" && (user.assigned_trainer_id || user.pt_booking_update) ? (
          <Link href="/pt-bookings" prefetch={false} className="ascend-pressable mt-3 flex min-h-12 items-center gap-2 rounded-xl border border-calm/25 bg-calm/5 px-4 text-sm font-semibold text-calm">
            <CalendarDays size={18} aria-hidden="true" /> {user.pt_booking_update ? "You have a PT booking update" : "Book a PT session"} <ArrowRight className="ml-auto" size={16} aria-hidden="true" />
          </Link>
        ) : null}

        {monthlyChallengesEnabled && !isIosFreeEdition() && user?.primary_role === "client" && user.gym_id && (
          <Link href="/challenges" prefetch={false} className="ascend-pressable mt-3 flex min-h-12 items-center gap-2 rounded-xl border border-lime/25 bg-lime/5 px-4 text-sm font-semibold text-lime">
            <Trophy size={18} aria-hidden /> Challenges <ArrowRight className="ml-auto" size={16} aria-hidden />
          </Link>
        )}
        <AppleHealthInvitation state={appleHealthInvitation.state} onPostpone={appleHealthInvitation.postpone} />

        {goalStatus?.milestone_id && !goalStatus.acknowledged_at ? (
          <section className={`relative mt-3 overflow-hidden rounded-2xl border border-lime bg-lime/15 p-4 text-center ${isCelebratingGoal ? "ascend-goal-celebrating" : ""}`}>
            {isCelebratingGoal ? (
              <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                {Array.from({ length: 16 }, (_, index) => (
                  <span
                    key={index}
                    className="ascend-confetti-piece"
                    style={{
                      left: `${8 + ((index * 23) % 84)}%`,
                      animationDelay: `${(index % 5) * 70}ms`,
                      backgroundColor: index % 3 === 0 ? "#35f2d0" : index % 3 === 1 ? "#8b5cf6" : "#f8b84e"
                    }}
                  />
                ))}
              </div>
            ) : null}
            <p className="text-sm font-semibold uppercase text-lime">Goal achieved</p>
            <h1 className="mt-2 text-3xl font-semibold">You reached {Number(goalStatus.milestone_target_weight_kg).toFixed(1)}kg!</h1>
            <p className="mt-2 text-sm leading-6 text-zinc-200">
              {isCelebratingGoal ? goalCelebrationMessage : "This milestone came from consistent work. Celebrate it, then choose whether to maintain your result or begin a new journey."}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={hasCelebratedGoal}
                onClick={acknowledgeMilestone}
                className="h-11 rounded-lg border border-lime/50 bg-ink font-semibold text-lime disabled:cursor-default disabled:opacity-100"
              >
                {hasCelebratedGoal ? "🎉 Celebrated" : "Celebrate"}
              </button>
              <Link href="/profile/guide" className="ascend-pressable flex h-11 items-center justify-center rounded-lg bg-lime font-semibold text-ink">
                Choose next goal
              </Link>
            </div>
          </section>
        ) : null}

        <section
          ref={observeEssentialsSection}
          data-entrance={essentialsEntrancePhase}
          data-opening={essentialsOpeningMode}
          className="ascend-today-essentials mt-3"
          aria-labelledby="today-essentials-title"
        >
          <div className="ascend-essentials-heading">
            <p className="ascend-eyebrow">Today&apos;s essentials</p>
            <h1 id="today-essentials-title" className="mt-1.5 text-[1.65rem] font-semibold leading-tight text-white">
              Your three. Build your momentum.
            </h1>
          </div>
          <div className="ascend-essentials-completion mt-3 flex items-center gap-2" aria-label={`${completedMomentumSignals} of ${activeMomentumSignals.length} essentials complete`}>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
              <div
                className="ascend-opening-path-progress h-full origin-left rounded-full bg-[linear-gradient(90deg,#a484ff,#35f2d0,#63a2ff)] transition-[width] duration-700"
                style={{ width: `${momentumSignalProgress}%` }}
              />
            </div>
            <p className="text-[11px] font-semibold text-zinc-400">{completedMomentumSignals} of {activeMomentumSignals.length}</p>
          </div>
          <nav className="mt-4 grid gap-3" aria-label="Today activity shortcuts">
            {activeMomentumSignals.map((item, index) => {
              const Icon = item.icon;
              const isPriority = index === 0 && !item.done;
              const actionLabel = item.key === "fuel" ? "Log Meal" : item.key === "move" ? "Log Movement" : "Log Recovery";
              const morphV22Timing = getAscendMorphV22Timing(index);
              const cardStyle = {
                "--ascend-essential-entry-delay": `${index * 80}ms`,
                "--ascend-v22-card-delay": `${morphV22Timing.cardDelayMs}ms`,
                "--ascend-v22-ring-delay": `${morphV22Timing.ringDelayMs}ms`,
                "--ascend-v22-content-delay": `${morphV22Timing.contentDelayMs}ms`,
                "--ascend-v22-contact-delay": `${morphV22Timing.contactPulseDelayMs}ms`
              } as CSSProperties;
              const content = (
                <>
                  <SignalProgressRing progress={item.progress} done={item.done} priority={isPriority} tone={item.key}>
                    {item.done ? <Check size={27} strokeWidth={2.7} /> : <Icon size={29} strokeWidth={2} />}
                  </SignalProgressRing>
                  <span className="ascend-essential-copy min-w-0">
                    <span className="block text-xl font-semibold leading-6 text-white">{item.label}</span>
                    <span className={`ascend-essential-status mt-1 block text-[15px] font-semibold leading-5 ${item.done ? "is-done" : isPriority ? "is-priority" : ""}`}>{item.summary}</span>
                    <span className="mt-1.5 line-clamp-1 block text-xs leading-5 text-zinc-500">{item.detail}</span>
                  </span>
                  <span className="ascend-essential-chevron grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-zinc-300" aria-hidden="true">
                    <ArrowRight size={17} />
                  </span>
                  <span className="ascend-essential-action inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold">
                    {actionLabel} <ArrowRight size={15} />
                  </span>
                </>
              );
              const mealAction = iosApp && item.key === "fuel";
              return item.href && !mealAction ? (
                <Link
                  key={item.key}
                  ref={(element) => { momentumSignalCardRefs.current[item.key] = element; }}
                  href={item.href}
                  data-ascend-opening-target={item.key}
                  data-state={item.done ? "done" : isPriority ? "priority" : "open"}
                  data-active={isPriority && essentialsInView && essentialsEntrancePhase === "settled" ? "true" : "false"}
                  data-handoff={settlingMomentumSignal === item.key ? "settling" : "idle"}
                  data-tone={item.key}
                  style={cardStyle}
                  className="ascend-pressable ascend-essential-card ascend-essential-enter"
                  aria-label={`${item.label}: ${item.summary}. ${item.detail}. ${actionLabel}.`}
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={item.key}
                  ref={(element) => { momentumSignalCardRefs.current[item.key] = element; }}
                  type="button"
                  onClick={mealAction ? openMealSheet : openRecoverySheet}
                  data-ascend-opening-target={item.key}
                  data-state={item.done ? "done" : isPriority ? "priority" : "open"}
                  data-active={isPriority && essentialsInView && essentialsEntrancePhase === "settled" ? "true" : "false"}
                  data-handoff={settlingMomentumSignal === item.key ? "settling" : "idle"}
                  data-tone={item.key}
                  style={cardStyle}
                  aria-expanded={mealAction ? mealSheetOpen : recoverySheetOpen}
                  aria-controls={mealAction ? "meal-action-sheet" : "recovery-action-sheet"}
                  aria-haspopup="dialog"
                  className="ascend-pressable ascend-essential-card ascend-essential-enter w-full text-left"
                  aria-label={`${item.label}: ${item.summary}. ${mealAction ? "Log Meal" : "Open recovery options"}.`}
                >
                  {content}
                </button>
              );
            })}
          </nav>
          <AppleHealthReminder state={appleHealthInvitation.state} />
        </section>

        {supportingInsightsLoading ? (
          <section className="ascend-momentum-result mt-3 rounded-2xl border border-white/[0.08] px-4 py-3" aria-label="Loading supporting insights" aria-busy="true">
            <p className="ascend-eyebrow">Your momentum</p>
            <SkeletonBlock className="mt-2 h-8 w-32" />
            <SkeletonBlock className="mt-2 h-4 w-4/5" />
          </section>
        ) : <Link href="/momentum-score" data-ascend-opening-target="momentum" className="ascend-pressable ascend-momentum-result mt-3 flex items-center gap-3 rounded-2xl border border-white/[0.08] px-4 py-3" aria-label={isFirstDayState ? "Your Momentum begins with your first check-in" : `Your Momentum is ${score} out of 100 based on seven-day consistency`}>
          <div className="min-w-0 flex-1">
            <p className="ascend-eyebrow">Your momentum</p>
            <p className="mt-1.5 text-lg font-semibold text-white">{isFirstDayState ? "Ready to build" : `${score}/100`}</p>
            <p className="mt-1 text-xs leading-5 text-zinc-400">Your seven-day consistency, built from Fuel, Move and Recover.</p>
          </div>
          <AscendRiseMomentum compact score={score} label={isFirstDayState ? "Start here" : scoreLabel} isStarting={isFirstDayState} reward={momentumRewardActive} />
          <ArrowRight className="shrink-0 text-purple-200" size={17} />
        </Link>}

        {supportingInsightsLoading ? (
          <section className="ascend-today-focus relative mt-3 min-h-56 overflow-hidden rounded-2xl border px-4 py-5" aria-label="Loading today's focus" aria-busy="true">
            <p className="text-center text-[11px] font-bold uppercase tracking-[0.18em] text-purple-200">Today&apos;s focus</p>
            <SkeletonText className="mt-4" />
            <SkeletonBlock className="mt-4 h-12 w-full" />
          </section>
        ) : <section className="ascend-today-focus relative mt-3 overflow-hidden rounded-2xl border px-4 py-5 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-purple-200">Today&apos;s focus</p>
          <h2 className="mx-auto mt-2 max-w-[21rem] text-2xl font-semibold leading-8 text-white">{todayPriority.hero}</h2>
          <p className="mx-auto mt-2 max-w-[20rem] text-sm leading-6 text-zinc-400">{heroSupportingCopy}</p>
          <TodayLogAction href={primaryAction.href} openMeals={iosApp ? openMealSheet : undefined} className="ascend-pressable ascend-cta-pulse mx-auto mt-4 flex h-[3.25rem] max-w-[21rem] items-center justify-center gap-2 rounded-xl bg-lime text-base font-semibold text-ink shadow-[0_16px_36px_rgba(61,230,209,0.18)]">
            {primaryAction.label} <ArrowRight size={18} />
          </TodayLogAction>
        </section>}

        <TodayWorkoutCard
          dailyWorkout={todayWorkout}
          adaptiveProgramme={adaptiveProgramme}
          draft={workoutSessionDraft}
          completedWorkout={completedWorkoutCard}
          loading={workoutCardLoading}
          errorState={workoutCardError}
          onRetry={() => { void loadWorkoutCard(); }}
        />

        {shouldShowProfileReminder ? (
          <Link href="/onboarding?profile=1" className="ascend-pressable ascend-today-profile-reminder mt-2 flex min-h-16 items-center gap-3 rounded-2xl border border-calm/25 bg-calm/[0.06] px-4 py-3 shadow-soft">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-calm/12 text-calm">
              <UserRound size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">Make coaching more personal</span>
              <span className="mt-0.5 block text-xs leading-5 text-zinc-500">Finish your profile when you&apos;re ready.</span>
            </span>
            <ArrowRight className="shrink-0 text-calm" size={17} />
          </Link>
        ) : null}

        <section className="ascend-today-path ascend-card-rise py-4">
          <button
            type="button"
            onClick={() => setLogMenuOpen((current) => !current)}
            aria-expanded={logMenuOpen}
            aria-controls="today-log-menu"
            className="ascend-pressable ascend-today-secondary-action mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/20 text-sm font-semibold text-zinc-300 hover:border-calm/40 hover:text-calm"
          >
            <Plus size={16} className={`transition-transform duration-200 ${logMenuOpen ? "rotate-45" : ""}`} />
            Log something else
          </button>
          <div aria-hidden={!logMenuOpen} className={`grid overflow-hidden transition-[grid-template-rows,opacity,margin] duration-300 ${logMenuOpen ? "visible mt-3 grid-rows-[1fr] opacity-100" : "invisible mt-0 grid-rows-[0fr] opacity-0"}`}>
              <div className="min-h-0">
              <div id="today-log-menu" className="ascend-today-log-menu rounded-2xl border border-white/[0.07] bg-black/20 p-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {optionalLogActions.map((action) => {
                    const Icon = action.icon;
                    return (
                      <TodayLogAction key={action.label} href={action.href} openMeals={iosApp ? openMealSheet : undefined} className="ascend-pressable ascend-today-log-option flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-1 text-center text-[10px] font-semibold text-zinc-300 hover:border-calm/40 hover:text-calm">
                        <Icon size={16} />
                        <span className="w-full truncate">{action.label}</span>
                      </TodayLogAction>
                    );
                  })}
                </div>
                {!sleepQuality ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                    <div>
                      <p className="text-xs font-semibold text-white">Optional recovery check-in</p>
                      <p className="mt-0.5 text-[10px] text-zinc-500">How did you sleep?</p>
                    </div>
                    <div className="flex gap-1.5">
                      {(["poor", "okay", "good"] as const).map((quality) => (
                        <button key={quality} type="button" disabled={savingSleep} onClick={() => void recordSleepQuality(quality)} className="min-h-11 rounded-full border border-white/10 px-2.5 text-[10px] font-semibold capitalize text-zinc-200 hover:border-calm/50 hover:text-calm disabled:opacity-50">
                          {quality}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 border-t border-white/[0.06] pt-3 text-center text-[11px] text-zinc-500">Sleep recorded as {sleepQuality}.</p>
                )}
              </div>
            </div>
          </div>
        </section>

            <CollapsibleSection
              title="Today's Numbers"
              icon={<Zap size={17} />}
              tone="teal"
              preview={hasTodaysNumbers ? "Your day, at a glance" : "Numbers appear as you check in"}
              previewVisual={hasTodaysNumbers ? (
                <div className="grid grid-cols-3 gap-2" aria-hidden="true">
                  {[
                    { label: "Fuel", value: calorieProgress, color: "bg-amber" },
                    { label: "Protein", value: proteinProgress, color: "bg-purple-400" },
                    { label: "Water", value: waterProgress, color: "bg-calm" }
                  ].map((signal) => (
                    <span key={signal.label} className="min-w-0">
                      <span className="flex items-center justify-between gap-1 text-[10px] font-semibold text-zinc-400">
                        <span>{signal.label}</span><span>{signal.value}%</span>
                      </span>
                      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/[0.06]">
                        <span className={`block h-full rounded-full ${signal.color}`} style={{ width: `${signal.value}%` }} />
                      </span>
                    </span>
                  ))}
                </div>
              ) : undefined}
              isOpen={openSections.todaysNumbers}
              onToggle={() => setSectionOpen("todaysNumbers", !openSections.todaysNumbers)}
            >
              {hasTodaysNumbers ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {[
                    {
                      key: "calories",
                      label: "Calories",
                      value: calories.toLocaleString(),
                      target: `${calorieTarget.toLocaleString()} kcal guide`,
                      progress: calorieProgress
                    },
                    {
                      key: "protein",
                      label: "Protein",
                      value: `${protein}g`,
                      target: `${proteinTarget}g guide`,
                      progress: proteinProgress
                    },
                    {
                      key: "water",
                      label: "Water",
                      value: `${(todaysWaterMl / 1000).toFixed(1)}L`,
                      target: `${(nutritionTargets.waterTargetMl / 1000).toFixed(1)}L guide`,
                      progress: waterProgress
                    },
                    {
                      key: "activity",
                      label: activitySummary?.energyBasis === "mixed_estimate" ? "Estimated Activity" : activitySummary ? "Active Calories" : "Calories Burned",
                      value: activitySummary?.displayedCalories === 0 ? "0 kcal" : hasActivityCalories ? `${todayActivityCalories.toLocaleString()} kcal` : activitySummary ? "No readable energy" : "No activity yet",
                      target: activitySummary
                        ? activitySummary.coverage === "provider_daily" ? `Apple Health · ${activitySummary.observedAt ? new Date(activitySummary.observedAt).toLocaleTimeString([],{ hour:"2-digit",minute:"2-digit" }) : "active energy"}`
                          : activitySummary.coverage === "stale_provider_daily" ? "Last recorded energy · sync pending"
                          : activitySummary.coverage === "workouts_only" ? "Recorded workouts only · partial day"
                          : "Eligible manual estimates"
                        : hasActivityCalories
                        ? hasSyncedActivity && syncedActiveCalories >= todaysBurnCalories
                          ? "Synced active calories"
                          : "Estimated calories burned"
                        : "Movement will appear here",
                      progress: null
                    },
                    {
                      key: "momentum",
                      label: "Momentum",
                      value: supportingInsightsLoading ? "Loading" : scoreLabel,
                      target: supportingInsightsLoading ? "Checking your consistency" : `${score}/100 today`,
                      progress: supportingInsightsLoading ? null : score
                    }
                  ].map((item) => (
                    <div key={item.key} className={`ascend-inset relative overflow-hidden px-3.5 py-3.5 ${item.key === "momentum" ? "col-span-2 sm:col-span-1" : ""}`}>
                      <div className="flex items-start justify-between gap-2">
                        <span className={`grid h-8 w-8 place-items-center rounded-xl ${snapshotTone[item.key as keyof typeof snapshotTone].icon}`}>
                          {(() => {
                            const Icon = snapshotIcon(item.label);
                            return <Icon size={15} />;
                          })()}
                        </span>
                        {item.progress !== null ? <span className="text-[11px] font-semibold text-zinc-500">{item.progress}%</span> : null}
                      </div>
                      <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">{item.label}</p>
                      <p className={`mt-1 font-semibold leading-6 text-white ${item.key === "momentum" || (item.key === "activity" && !hasActivityCalories) ? "text-base" : "text-xl"}`}>{item.value}</p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">{item.target}</p>
                      {item.progress !== null ? (
                        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface">
                          <div
                            className={`h-full rounded-full transition-[width] duration-700 ${snapshotTone[item.key as keyof typeof snapshotTone].bar} ${snapshotTone[item.key as keyof typeof snapshotTone].glow}`}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      ) : (
                        <div className="mt-3 flex h-1.5 gap-1" aria-hidden="true"><span className="w-2/5 rounded-full bg-sky-300/70" /><span className="w-1/5 rounded-full bg-sky-300/30" /><span className="flex-1 rounded-full bg-surface" /></div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-line bg-ink px-4 py-4">
                  <p className="text-sm leading-6 text-zinc-400">
                    We&apos;ll start building your daily numbers as you log meals, workouts and progress.
                  </p>
                </div>
              )}
            </CollapsibleSection>

            {supportingInsightsLoading ? (
              <section className="ascend-today-coach my-5 min-h-56 rounded-2xl border border-purple-400/25 p-5" aria-label="Loading coach insight" aria-busy="true">
                <SkeletonBlock className="h-5 w-28" />
                <SkeletonText className="mt-4" />
              </section>
            ) : <section className="ascend-stagger-enter ascend-branded-surface ascend-today-coach my-5 overflow-hidden rounded-2xl border border-purple-400/25 bg-[linear-gradient(145deg,rgba(139,92,246,0.13),rgba(18,23,33,0.92)_52%,rgba(53,242,208,0.05))] p-5 shadow-[0_18px_42px_rgba(0,0,0,0.22),0_0_30px_rgba(139,92,246,0.08)]" style={{ animationDelay: "90ms" }}>
              <div className="flex items-start gap-3">
                {hasHumanCoachSignal ? (
                  <span className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-purple-400/12 text-purple-200"><Sparkles size={18} /></span>
                ) : <ZoeAvatar className="mt-0.5" />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white">{coachCardTitle}</p>
                    <span className="h-1 w-1 rounded-full bg-purple-300" />
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-purple-200">Noticed today</p>
                  </div>
                  <p className="mt-3 text-lg font-semibold leading-7 text-white">{coachCardSnippet}</p>
                  <p className="mt-1 text-sm leading-6 text-zinc-500">{coachCardDetail}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {hasHumanCoachSignal ? (
                      <Link href="/messages" className="ascend-pressable inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-purple-200">
                        View Coach Note <ArrowRight size={15} />
                      </Link>
                    ) : (
                      <Link href="/coach" className="ascend-pressable inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-purple-200">
                        Talk to Zoe <ArrowRight size={15} />
                      </Link>
                    )}
                    {user?.athlete_mode_enabled ? (
                      <Link href="/athlete" className="ascend-pressable inline-flex min-h-11 items-center justify-center rounded-full border border-sky-400/20 bg-sky-400/5 px-4 text-sm font-semibold text-sky-100">
                        {athleteTodaySummary ?? "Athlete Mode"}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>}

            <section className="ascend-stagger-enter ascend-today-story border-t border-white/[0.07] py-6" style={{ animationDelay: "145ms" }}>
              <Link href="/journey" className="ascend-pressable flex items-center gap-3">
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${goalCompletedToday || weightLostFromStart >= 0.1 ? "bg-amber/12 text-amber" : "bg-calm/10 text-calm"}`}>
                  <Sparkles size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[10px] font-bold uppercase tracking-[0.16em] ${goalCompletedToday || weightLostFromStart >= 0.1 ? "text-amber" : "text-calm"}`}>Your story</p>
                  <h2 className="mt-1 text-lg font-semibold leading-7 text-white">{supportingInsightsLoading ? "Your journey" : progressPreview.title}</h2>
                  {supportingInsightsLoading ? <SkeletonBlock className="mt-2 h-4 w-48" /> : <p className="mt-1 line-clamp-2 text-sm leading-6 text-zinc-500">{progressPreview.detail}</p>}
                </div>
                <ArrowRight className="shrink-0 text-zinc-500" size={18} />
              </Link>
            </section>
      </div>

      {mealSheetOpen && <MealActions close={() => setMealSheetOpen(false)} />}
      {recoverySheetOpen ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            aria-label="Close recovery check-in"
            onClick={() => setRecoverySheetOpen(false)}
          />
          <section
            ref={recoveryDialogRef}
            id="recovery-action-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-action-title"
            className="ascend-card-rise relative z-10 w-full max-w-md rounded-t-3xl border border-sky-300/20 bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-24px_70px_rgba(0,0,0,0.48)] sm:rounded-3xl sm:p-6"
          >
            <span className="mx-auto mb-3 block h-1 w-10 rounded-full bg-white/15 sm:hidden" aria-hidden="true" />
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sky-400/12 text-sky-300">
                <HeartPulse size={21} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="recovery-action-title" className="text-lg font-semibold text-white">Recovery check-in</h2>
                <p className="mt-1 text-sm leading-5 text-zinc-400">Log hydration or how you slept. Either one helps Ascend guide today.</p>
              </div>
              <button
                ref={recoveryCloseRef}
                type="button"
                onClick={() => setRecoverySheetOpen(false)}
                className="ascend-pressable grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 text-zinc-300 hover:border-sky-300/35 hover:text-white"
                aria-label="Close recovery check-in"
              >
                <X size={19} />
              </button>
            </div>

            <Link
              href="/water-log"
              onClick={() => setRecoverySheetOpen(false)}
              className="ascend-pressable mt-5 flex min-h-16 items-center gap-3 rounded-2xl border border-calm/25 bg-calm/10 px-4 text-left"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-calm/15 text-calm"><Droplets size={19} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white">Log water</span>
                <span className="mt-0.5 block text-xs text-zinc-400">
                  {todaysWaterMl > 0 ? `${(todaysWaterMl / 1000).toFixed(1)}L recorded today` : "Add a quick hydration check-in"}
                </span>
              </span>
              <ArrowRight size={18} className="shrink-0 text-calm" />
            </Link>

            <div className="mt-3 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">How did you sleep?</p>
                  <p className="mt-0.5 text-xs text-zinc-500">One tap. You can update it later.</p>
                </div>
                {savingSleep ? <span className="text-xs font-semibold text-sky-300">Saving...</span> : null}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(["poor", "okay", "good"] as const).map((quality) => {
                  const selected = sleepQuality === quality;
                  return (
                    <button
                      key={quality}
                      type="button"
                      disabled={savingSleep}
                      aria-pressed={selected}
                      onClick={() => void recordSleepQuality(quality)}
                      className={`ascend-pressable min-h-12 rounded-xl border px-3 text-sm font-semibold capitalize transition-colors disabled:opacity-50 ${
                        selected
                          ? "border-sky-300/60 bg-sky-300/15 text-sky-200"
                          : "border-white/10 bg-white/[0.025] text-zinc-300 hover:border-sky-300/35 hover:text-white"
                      }`}
                    >
                      {quality}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      ) : null}

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur" aria-label="Primary navigation">
        <div className={`mx-auto grid max-w-md gap-1 ${navItems.length === 5 ? "grid-cols-5" : navItems.length === 1 ? "grid-cols-1" : navItems.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.selected ? "page" : undefined}
              className={`flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold transition-colors ${
                item.selected ? "bg-calm/12 text-calm" : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              <Icon size={18} strokeWidth={item.selected ? 2.4 : 2} />
              {item.label}
            </Link>
            );
          })}
        </div>
      </nav>
    </main>
  );
}
