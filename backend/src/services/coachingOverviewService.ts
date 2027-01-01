import {
  COACHING_FOLLOW_UP_DAYS, COACHING_FOLLOW_UP_SESSIONS_LEFT, summarizeTrainingCoverage,
  type CoachingClientTrainingWeek, type CoachingOverview, type CoachingOverviewClient, type CoachingOverviewTrainer,
  type TrainerSessionWorksheet
} from "@ascend/shared";
import { env } from "../config/env";
import { query } from "../db/pool";
import { listAdminGyms, type AdminGymScope } from "./adminScopeService";
import { getTrainingWeekPeriod, maxTrainingWeekSessions, readTrainingWeekSessions, summarizeTrainingSessions, type TrainingWorkoutRow } from "./trainingWeek3DService";

const trainingClientsPerPage = 16;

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

export function canViewWeeklyClientTraining3D(isPlatformOwner: boolean) {
  return isPlatformOwner && env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT;
}

export async function getCoachingClientTrainingDetail(gymId: string | undefined, clientId: string, requestedWeek?: string, now = new Date()) {
  const { rows: [member] } = await query<{ gym_id: string | null; full_name: string; timezone: string | null }>(`
    select member.gym_id, member.full_name, coalesce(gym.timezone, settings.timezone) as timezone
    from users member
    left join gyms gym on member.gym_id = gym.id
    left join health_activity_settings settings on settings.user_id = member.id
    where ($1::uuid is null or member.gym_id = $1)
      and member.id = $2 and member.primary_role = 'client' and member.status = 'active'
  `, [gymId ?? null, clientId]);
  if (!member) return "client-not-found";
  const timezone = validTimeZone(member.timezone ?? "");
  const period = getTrainingWeekPeriod(timezone, requestedWeek, now);
  if (!period) return "invalid-week";
  const week = await readTrainingWeekSessions(clientId, timezone, period, { through: now, gymId: member.gym_id });
  return { ...week, clientName: member.full_name };
}

export async function getGymClientTrainingWeek(
  gymId: string, requestedWeek: string | undefined, page: number, search: string, now = new Date()
): Promise<CoachingClientTrainingWeek | "gym-not-found" | "invalid-week"> {
  const gyms = await query<{ timezone: string }>("select timezone from gyms where id = $1", [gymId]);
  const gym = gyms.rows[0];
  if (!gym) return "gym-not-found";
  const timezone = validTimeZone(gym.timezone);
  const period = getTrainingWeekPeriod(timezone, requestedWeek, now);
  if (!period) return "invalid-week";

  const { rows } = await query<{ id: string; name: string; workouts: TrainingWorkoutRow[] }>(`
    select client.id, client.full_name as name, coalesce(workouts.entries, '[]'::jsonb) as workouts
    from (
      select member.id, member.full_name
      from users member
      where member.gym_id = $1 and member.primary_role = 'client' and member.status = 'active'
        and position(lower($4) in lower(member.full_name)) > 0
      order by member.full_name, member.id
      limit $5 offset $6
    ) client
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', log.id, 'day', to_char(log.created_at at time zone $3, 'YYYY-MM-DD'), 'metadata', log.metadata
      ) order by log.created_at desc, log.id desc) as entries
      from (
        select event.id, event.created_at, event.metadata
        from analytics_events event
        where event.user_id = client.id and event.event_name = 'burn_log'
          and event.created_at >= ($2::date::timestamp at time zone $3)
          and event.created_at < (($2::date + 7)::timestamp at time zone $3)
          and event.created_at <= $8::timestamptz
          and jsonb_typeof(event.metadata->'exercises') = 'array'
        order by event.created_at desc, event.id desc
        limit $7
      ) log
    ) workouts on true
    order by client.full_name, client.id
  `, [gymId, period.weekStart, timezone, search, trainingClientsPerPage + 1,
    (page - 1) * trainingClientsPerPage, maxTrainingWeekSessions + 1, now.toISOString()]);

  return {
    ...period, page, hasMore: rows.length > trainingClientsPerPage,
    clients: rows.slice(0, trainingClientsPerPage).map(({ id, name, workouts }) => {
      const sessions = summarizeTrainingSessions(workouts.slice(0, maxTrainingWeekSessions));
      return {
        id, name, workouts: sessions.length, latestWorkoutDay: sessions[0]?.day ?? null,
        truncated: workouts.length > maxTrainingWeekSessions,
        ...summarizeTrainingCoverage(sessions),
      };
    }),
  };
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
  return {
    gyms, gym, trainers, clients,
    ...(canViewWeeklyClientTraining3D(scope.isPlatformOwner) ? { weeklyClientTraining3D: true } : {}),
  };
}
