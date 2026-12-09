import { query } from "./pool";
import { env } from "../config/env";
import { ensureAiUsageSchema } from "../services/aiUsageService";
import { ensureCoachPresenceSchema } from "../services/coachPresenceService";
import { ensureAscendMemorySchema } from "../services/ascendMemoryService";
import { ensureUserProfileSchema } from "../services/userService";
import { ensureWaitlistSchema } from "../services/waitlistService";
import { ensureSubscriptionSchema } from "../services/subscriptionSchemaService";
import { ensureNotificationSchema } from "../services/notificationService";
import { ensureHealthSyncSchema } from "../services/healthSyncService";
import { ensureClientErrorSchema } from "../services/clientErrorService";

// Run with the migration credential before deployment, never with the HTTP runtime role.
export async function ensureRuntimeSchema() {
  for (const ensure of [ensureAiUsageSchema, ensureUserProfileSchema, ensureWaitlistSchema,
    ensureSubscriptionSchema, ensureNotificationSchema, ensureCoachPresenceSchema,
    ensureAscendMemorySchema, ensureHealthSyncSchema, ensureClientErrorSchema]) await ensure();
}

export async function verifyRuntimeSchema() {
  if (env.TRAINER_SESSION_CAPTURE_V1) {
    await query("select worksheet, share_client_recap from trainer_coaching_sessions limit 0");
  }
  if (env.PT_BOOKING_V1) {
    await query("select version, client_update_id, client_update_read_at from pt_bookings limit 0");
    await query("select trainer_id from pt_calendar_blocks limit 0");
    await query("select id, due_at from pt_booking_notifications limit 0");
    await query("select booking_id, expires_at from pt_session_wellbeing limit 0");
    await query("select provider, apns_environment, token_version from notification_devices limit 0");
  }
  if (env.ZOE_BEGINNER_PROGRAMME_SCHEMA || env.ZOE_BEGINNER_PROGRAMME_OWNER_PILOT) {
    const programme = await query("select filename from schema_migrations where filename=$1", ["047_zoe_beginner_programmes.sql"]);
    if (!programme.rows.length) throw new Error("Zoe's beginner programme requires its additive migration before activation.");
    await query("select id from zoe_beginner_programmes limit 0");
    await query("select completion_key from zoe_beginner_programme_sessions limit 0");
  }
  if (env.ZOE_ADAPTIVE_PROGRAMME_PILOT) {
    if (!env.ZOE_BEGINNER_PROGRAMME_SCHEMA) throw new Error("The adaptive Zoe pilot requires the beginner programme schema.");
    const migration = await query("select filename from schema_migrations where filename=$1", ["057_zoe_adaptive_programme.sql"]);
    if (!migration.rows.length) throw new Error("The adaptive Zoe pilot requires its additive migration before activation.");
    await query("select adaptive_plan from zoe_beginner_programmes limit 0");
  }
  if (env.ZOE_SMART_NUDGES_SCHEMA || env.ZOE_SMART_NUDGES_ENABLED) {
    const nudges = await query("select filename from schema_migrations where filename=$1", ["046_zoe_smart_nudges.sql"]);
    if (!nudges.rows.length) throw new Error("Smart Nudges requires its additive migration before activation.");
  }
  const result = await query("select filename from schema_migrations where filename=$1", ["041_ai_work_leases.sql"]);
  if (!result.rows.length) throw new Error("Required database migration has not been applied.");
  await query("select token from ai_work_leases limit 0");
  await query("select id from client_error_reports limit 0");
  if (env.APPLE_HEALTH_SYNC_V1 || env.DAILY_ACTIVITY_LEDGER_V1) {
    const health = await query("select filename from schema_migrations where filename=$1",["044_apple_health_activity.sql"]);
    if (!health.rows.length) throw new Error("Apple Health requires its additive migration before activation.");
    await query("select workout_rebuild_id,workout_rebuild_since from health_activity_sources limit 0");
    await query("select last_seen_rebuild_id from health_activity_workouts limit 0");
  }
}
