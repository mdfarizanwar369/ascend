import {
  COACHING_FOLLOW_UP_DAYS, COACHING_FOLLOW_UP_SESSIONS_LEFT,
  type CoachingOverview, type CoachingOverviewClient, type CoachingOverviewTrainer, type TrainerSessionWorksheet
} from "@ascend/shared";
import { query } from "../db/pool";
import { listAdminGyms, type AdminGymScope } from "./adminScopeService";

type ClientRow = {
  id: string;
  name: string;
  assignedTrainerId: string | null;
  worksheet: TrainerSessionWorksheet | null;
  completedAt: Date | null;
  daysSinceSession: number | null;
  nextStartsAt: Date | null;
  nextStatus: "pending" | "confirmed" | null;
};

function getPackageProgress(worksheet: TrainerSessionWorksheet | null): CoachingOverviewClient["packageProgress"] {
  const { sessionNumber, sessionsPurchased } = worksheet ?? {};
  if (typeof sessionNumber !== "number" || typeof sessionsPurchased !== "number"
    || !Number.isSafeInteger(sessionNumber) || !Number.isSafeInteger(sessionsPurchased)
    || sessionNumber < 1 || sessionNumber > sessionsPurchased) return null;
  return { sessionNumber, sessionsPurchased };
}

function validTimeZone(value: string) {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return "Asia/Kuala_Lumpur";
  }
}

export async function getGymCoachingOverview(
  scope: AdminGymScope, requestedGymId?: string, homeGymId?: string | null
): Promise<CoachingOverview> {
  const gyms = await listAdminGyms(scope);
  const selected = (requestedGymId
    ? gyms.find(({ id }) => id === requestedGymId)
    : gyms.find(({ id }) => id === homeGymId) ?? gyms[0]) ?? null;
  if (!selected) return { gyms, gym: null, trainers: [], clients: [] };

  const gym = { ...selected, timeZone: validTimeZone(selected.timeZone) };
  const [trainerResult, clientResult] = await Promise.all([
    query<CoachingOverviewTrainer>(`
      select trainer.id, coach.full_name as name
      from trainers trainer
      join users coach on coach.id = trainer.user_id and coach.status = 'active'
      where trainer.gym_id = $1 and trainer.status = 'active'
      order by coach.full_name, trainer.id
    `, [gym.id]),
    query<ClientRow>(`
      select member.id, member.full_name as name, member.assigned_trainer_id as "assignedTrainerId",
        latest.worksheet, latest.completed_at as "completedAt",
        (now() at time zone $2)::date - (latest.completed_at at time zone $2)::date as "daysSinceSession",
        next_booking.starts_at as "nextStartsAt", next_booking.status as "nextStatus"
      from users member
      left join lateral (
        select session.completed_at, session.worksheet
        from trainer_coaching_sessions session
        where member.assigned_trainer_id is not null and session.client_id = member.id and session.gym_id = $1
          and session.status = 'completed' and session.completed_at <= now()
        order by session.completed_at desc, session.id desc
        limit 1
      ) latest on true
      left join lateral (
        select booking.starts_at, booking.status
        from pt_bookings booking
        where booking.client_id = member.id and booking.trainer_id = member.assigned_trainer_id and booking.gym_id = $1
          and booking.starts_at > now() and booking.status in ('pending', 'confirmed')
        order by booking.starts_at, booking.id
        limit 1
      ) next_booking on true
      where member.gym_id = $1 and member.primary_role = 'client' and member.status = 'active'
      order by member.full_name, member.id
    `, [gym.id, gym.timeZone])
  ]);
  const trainers = trainerResult.rows;
  const activeTrainerIds = new Set(trainers.map(({ id }) => id));
  const clients = clientResult.rows.map((row): CoachingOverviewClient => {
    const { id, name, assignedTrainerId } = row;
    if (!assignedTrainerId || !activeTrainerIds.has(assignedTrainerId)) {
      return { id, name, trainerId: null, packageProgress: null, lastSession: null, nextBooking: null, needsFollowUp: false };
    }
    const packageProgress = getPackageProgress(row.worksheet);
    const lastSession = row.completedAt && row.daysSinceSession !== null
      ? { completedAt: row.completedAt.toISOString(), daysAgo: row.daysSinceSession } : null;
    const nextBooking = row.nextStartsAt && row.nextStatus
      ? { startsAt: row.nextStartsAt.toISOString(), status: row.nextStatus } : null;
    const needsFollowUp = Boolean(lastSession && lastSession.daysAgo > COACHING_FOLLOW_UP_DAYS
      && !nextBooking && packageProgress
      && packageProgress.sessionsPurchased - packageProgress.sessionNumber <= COACHING_FOLLOW_UP_SESSIONS_LEFT);
    return { id, name, trainerId: assignedTrainerId, packageProgress, lastSession, nextBooking, needsFollowUp };
  });
  return { gyms, gym, trainers, clients };
}
