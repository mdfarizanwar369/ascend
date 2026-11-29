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
};
