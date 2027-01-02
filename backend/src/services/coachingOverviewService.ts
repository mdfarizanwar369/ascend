import {
  COACHING_FOLLOW_UP_DAYS, COACHING_FOLLOW_UP_SESSIONS_LEFT, summarizeTrainingCoverage,
  type CoachingClientTrainingWeek, type CoachingOverview, type CoachingOverviewClient, type CoachingOverviewGym, type CoachingOverviewTrainer,
  type TrainerSessionWorksheet
} from "@ascend/shared";
import { env } from "../config/env";
import { query } from "../db/pool";
import { getAdminGymScope, listAdminGyms, scopeAllowsGym, type AdminGymScope } from "./adminScopeService";
import type { AuthUser } from "../middleware/auth";
import { getTrainingWeekPeriod, maxTrainingWeekSessions, readTrainingWeekSessions, summarizeTrainingSessions, trainingLogPredicate, type TrainingWorkoutRow } from "./trainingWeek3DService";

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

type ClientTrainingScope = AdminGymScope & { trainerId: string | null };

export function canViewWeeklyClientTraining3D(user: Pick<AuthUser, "isPlatformOwner" | "roles" | "trainerId">) {
  const hasCoachingRole = user.roles.includes("admin") || user.roles.includes("owner") ||
    (user.roles.includes("trainer") && Boolean(user.trainerId));
  return env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT && (user.isPlatformOwner || (env.TRAINING_3D_PUBLIC && hasCoachingRole));
}

export async function getClientTrainingScope(user: AuthUser): Promise<ClientTrainingScope | null> {
  if (!canViewWeeklyClientTraining3D(user)) return null;
  if (user.isPlatformOwner || user.roles.some(role => role === "owner" || role === "admin")) {
    return { ...(await getAdminGymScope(user)), trainerId: null };
  }
  if (!user.trainerId) return null;
  const { rows } = await query("select id from trainers where id = $1 and user_id = $2 and status = 'active'", [user.trainerId, user.id]);
  return rows.length ? { gymIds: null, isPlatformOwner: false, trainerId: user.trainerId } : null;
}

export async function getClientTrainingGyms(scope: ClientTrainingScope) {
  if (!scope.trainerId) return listAdminGyms(scope);
  const { rows } = await query<CoachingOverviewGym>(`
    select distinct coalesce(gym.id::text, 'independent') as id, coalesce(gym.name, 'Independent clients') as name,
      coalesce(gym.timezone, 'Asia/Kuala_Lumpur') as "timeZone"
    from users member
    join trainers trainer on trainer.id = member.assigned_trainer_id and trainer.status = 'active'
    left join gyms gym on gym.id = member.gym_id
    where member.assigned_trainer_id = $1 and member.primary_role = 'client' and member.status = 'active'
    order by name, id
  `, [scope.trainerId]);
  return rows;
}

export async function getCoachingClientTrainingDetail(scope: ClientTrainingScope, gymId: string | null | undefined, clientId: string, requestedWeek?: string, now = new Date()) {
  const { rows: [member] } = await query<{ gym_id: string | null; full_name: string; timezone: string | null }>(`
    select member.gym_id, member.full_name, coalesce(gym.timezone, settings.timezone) as timezone
    from users member
    left join gyms gym on member.gym_id = gym.id
    left join health_activity_settings settings on settings.user_id = member.id
    where (not $3::boolean or member.gym_id is not distinct from $1::uuid)
      and member.id = $2 and member.primary_role = 'client' and member.status = 'active'
      and ($4::uuid[] is null or member.gym_id = any($4))
      and ($5::uuid is null or (member.assigned_trainer_id = $5 and exists (
        select 1 from trainers trainer where trainer.id = $5 and trainer.status = 'active'
      )))
  `, [gymId ?? null, clientId, gymId !== undefined, scope.gymIds, scope.trainerId]);
  if (!member) return "client-not-found";
  const timezone = validTimeZone((gymId === null ? undefined : member.timezone) ?? "");
  const period = getTrainingWeekPeriod(timezone, requestedWeek, now);
  if (!period) return "invalid-week";
  const week = await readTrainingWeekSessions(clientId, timezone, period, { through: now, gymId: member.gym_id, trainerId: scope.trainerId });
  return { ...week, clientName: member.full_name };
}

export async function getGymClientTrainingWeek(
  scope: ClientTrainingScope, gymId: string | null, requestedWeek: string | undefined, page: number, search: string, now = new Date()
): Promise<CoachingClientTrainingWeek | "gym-not-found" | "invalid-week"> {
  if (!scopeAllowsGym(scope, gymId) || (!gymId && !scope.trainerId)) return "gym-not-found";
  const gym = gymId ? (await query<{ timezone: string }>(`
    select gym.timezone from gyms gym where gym.id = $1 and ($2::uuid is null or exists (
      select 1 from users member join trainers trainer on trainer.id = member.assigned_trainer_id and trainer.status = 'active'
      where member.gym_id = gym.id and member.assigned_trainer_id = $2 and member.primary_role = 'client' and member.status = 'active'
    ))
  `, [gymId, scope.trainerId])).rows[0] : { timezone: "Asia/Kuala_Lumpur" };
  if (!gym) return "gym-not-found";
  const timezone = validTimeZone(gym.timezone);
  const period = getTrainingWeekPeriod(timezone, requestedWeek, now);
  if (!period) return "invalid-week";

  const { rows } = await query<{ id: string; name: string; workouts: TrainingWorkoutRow[] }>(`
    select client.id, client.full_name as name, coalesce(workouts.entries, '[]'::jsonb) as workouts
    from (
      select member.id, member.full_name
      from users member
      where (member.gym_id = $1::uuid or ($1::uuid is null and member.gym_id is null))
        and member.primary_role = 'client' and member.status = 'active'
        and ($9::uuid is null or (member.assigned_trainer_id = $9 and exists (
          select 1 from trainers trainer where trainer.id = $9 and trainer.status = 'active'
        )))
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
          and ${trainingLogPredicate}
        order by event.created_at desc, event.id desc
        limit $7
      ) log
    ) workouts on true
    order by client.full_name, client.id
  `, [gymId, period.weekStart, timezone, search, trainingClientsPerPage + 1,
    (page - 1) * trainingClientsPerPage, maxTrainingWeekSessions + 1, now.toISOString(), scope.trainerId]);

  return {
    ...period, page, hasMore: rows.length > trainingClientsPerPage,
    clients: rows.slice(0, trainingClientsPerPage).map(({ id, name, workouts }) => {
      const sessions = summarizeTrainingSessions(workouts.slice(0, maxTrainingWeekSessions));
      const coverage = summarizeTrainingCoverage(sessions);
      const activityNames = [...new Set(sessions.filter(session => session.activity).map(session => session.title))];
      return {
        id, name, workouts: sessions.length - coverage.activities,
        latestWorkoutDay: sessions.find(session => !session.activity)?.day ?? null,
        latestTrainingDay: sessions[0]?.day ?? null,
        activityNames: activityNames.slice(0, 2), moreActivityNames: Math.max(0, activityNames.length - 2),
        truncated: workouts.length > maxTrainingWeekSessions,
        ...coverage,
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
  return { gyms, gym, trainers, clients };
}
