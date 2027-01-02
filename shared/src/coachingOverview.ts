import type { summarizeTrainingCoverage, TrainingWeek3D } from "./trainingWeek3D";

export const COACHING_FOLLOW_UP_DAYS = 14;
export const COACHING_FOLLOW_UP_SESSIONS_LEFT = 2;

export type CoachingOverviewGym = { id: string; name: string; timeZone: string };
export type CoachingOverviewTrainer = { id: string; name: string };

export type CoachingOverviewClient = {
  id: string;
  name: string;
  trainerId: string | null;
  packageProgress: { sessionNumber: number; sessionsPurchased: number } | null;
  lastSession: { completedAt: string; daysAgo: number } | null;
  nextBooking: { startsAt: string; status: "pending" | "confirmed" } | null;
  needsFollowUp: boolean;
};

export type CoachingOverview = {
  gyms: CoachingOverviewGym[];
  gym: CoachingOverviewGym | null;
  trainers: CoachingOverviewTrainer[];
  clients: CoachingOverviewClient[];
  weeklyClientTraining3D?: boolean;
};


export type CoachingClientTrainingWeek = {
  weekStart: string;
  currentWeekStart: string;
  page: number;
  hasMore: boolean;
  clients: (ReturnType<typeof summarizeTrainingCoverage> & {
    id: string;
    name: string;
    workouts: number;
    latestWorkoutDay: string | null;
    latestTrainingDay: string | null;
    activityNames: string[];
    moreActivityNames: number;
    truncated: boolean;
  })[];
};

export type CoachingClientTrainingDetail = TrainingWeek3D & { clientName: string };
