import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import type { WorkoutCaptureDraft } from "@ascend/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../middleware/auth";
import { errorHandler } from "../middleware/errors";

const actors = vi.hoisted(() => new Map<string, AuthUser>());
vi.mock("../middleware/auth", async (original) => {
  const middleware = await original<typeof import("../middleware/auth")>();
  const requireAuth: typeof middleware.requireAuth = async (req, res, next) => {
    const user = actors.get(req.header("x-test-actor") ?? "");
    if (!user) return res.status(401).json({ error: "Authentication required" });
    req.user = user;
    next();
  };
  return { ...middleware, requireAuth };
});

const testUrl = process.env.ASCEND_TRAINER_SESSION_TEST_DATABASE_URL;
const client = randomUUID();
const trainer = randomUUID();
const otherTrainer = randomUUID();
const manager = randomUUID();
const otherManager = randomUUID();
const gym = randomUUID();
const otherGym = randomUUID();
const trainerId = randomUUID();
const otherTrainerId = randomUUID();
const workout: WorkoutCaptureDraft = {
  version: "workout_capture_v1", sourceMode: "text", originalInput: "Private draft shorthand",
  title: "Leg day", workoutType: "Strength", difficulty: "moderate", durationMinutes: 45,
  exercises: [{
    name: "Leg press", sets: 3, reps: "10", load: 80, loadUnit: "kg", originalText: "Private raw exercise text",
    durationMinutes: null, restSeconds: null, note: "Private coaching cue", movementPattern: "squat",
    confidence: 1, needsConfirmation: false
  }],
  confidence: 1, requiresReview: true, uncertainties: ["Private interpretation note"]
};
const record = {
  userConfirmed: true,
  draft: workout,
  narratives: {
    trainerNextSessionNote: "Start with slow reps next time.",
    clientRecap: "Your technique looked smoother.",
    betweenSessionFocus: "Practise the tempo."
  },
  worksheet: { focus: "Technique", priority: "Leg press", response: "Average", win: "Steadier foot position", sessionNumber: 2, sessionsPurchased: 10 }
};

describe.skipIf(!testUrl)("trainer worksheet on isolated PostgreSQL", () => {
  let db: typeof import("../db/pool");
  let server: ReturnType<ReturnType<typeof express>["listen"]>;
  let origin: string;
  let firstSession: string;
  const users = [client, trainer, otherTrainer, manager, otherManager];
  const sessionPath = `/trainer/clients/${client}/coaching-sessions`;
  const ownerPath = `/admin/users/${client}/coaching-sessions`;
  const sharePath = "/body-composition/trainer-sharing";
  const trainerScanPath = sessionPath + "/shared-body-scan";

  async function call(actor: string, path: string, body?: unknown, method = body === undefined ? "GET" : "POST", headers: Record<string, string> = {}) {
    const response = await fetch(origin + path, {
      method,
      headers: { "x-test-actor": actor, "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }

  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/ascend_trainer_session_test") {
      throw new Error("Use only the isolated trainer session test database");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TRAINER_SESSION_CAPTURE_V1", "true");
    vi.stubEnv("BODY_SCAN_UNIVERSAL_PUBLIC", "true");
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("WORKOUT_PROGRESSION_INTELLIGENCE_V1", "true");
    vi.stubEnv("WORKOUT_PROGRESSION_INTELLIGENCE_V3", "true");
    db = await import("../db/pool");
    const { trainerSessionsRouter } = await import("../routes/trainerSessions");
    const { bodyCompositionRouter } = await import("../routes/bodyComposition");
    for (const [id, name] of [[gym, "Pilot gym"], [otherGym, "Other gym"]]) {
      await db.query("insert into gyms(id, name, slug, location) values ($1,$2,$3,'Test')", [id, name, id]);
    }
    for (const [id, role, gymId, assignedTrainer] of [
      [client, "client", gym, undefined],
      [trainer, "trainer", gym, trainerId],
      [otherTrainer, "trainer", otherGym, otherTrainerId],
      [manager, "owner", undefined, undefined],
      [otherManager, "admin", otherGym, undefined]
    ] as const) {
      const email = `${id}@example.invalid`;
      await db.query("insert into users(id,firebase_uid,email,full_name,primary_role,gym_id) values($1::uuid,$1::uuid::text,$2,$3,$4,$5)", [id, email, role, role, gymId ?? null]);
      actors.set(id, { id, firebaseUid: id, email, primaryRole: role, roles: [role], gymId, trainerId: assignedTrainer, isPlatformOwner: false });
    }
    await db.query("insert into trainers(id,user_id,gym_id) values($1,$2,$3),($4,$5,$6)", [trainerId, trainer, gym, otherTrainerId, otherTrainer, otherGym]);
    await db.query("update users set assigned_trainer_id=$1 where id=$2", [trainerId, client]);
    await db.query("insert into gym_owner_assignments(user_id,gym_id) values($1,$2)", [manager, gym]);
    await db.query("insert into subscriptions(user_id,plan,provider,status) values($1,'trainer_pro','manual','active'),($2,'trainer_pro','manual','active')", [trainer, otherTrainer]);
    const app = express().use(express.json()).use(trainerSessionsRouter).use(bodyCompositionRouter).use(errorHandler);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (db) {
      await db.query("update users set assigned_trainer_id=null where id=$1", [client]);
      await db.query("delete from users where id=any($1::uuid[])", [users]);
      await db.query("delete from gyms where id=any($1::uuid[])", [[gym, otherGym]]);
      await db.pool.end();
    }
    actors.clear();
    vi.unstubAllEnvs();
  });

  it("shows the two most recent individually shared scans and revokes them on request or reassignment", async () => {
    const [oldestScan, firstScan, nextScan, privateScan, draftScan, foreignScan] = Array.from({ length: 6 }, () => randomUUID());
    await db.query(`
      insert into body_composition_scans
        (id, user_id, scan_date, machine, weight_kg, body_fat_percent, skeletal_muscle_mass_kg, notes, import_source, user_confirmed)
      values ($1,$7,'2026-11-01','InBody',68.2,24.5,27.2,null,'manual_entry',true),
        ($2,$7,'2026-11-22','InBody',68.4,24.1,27.6,'private scan notes','manual_entry',true),
        ($3,$7,'2026-11-28','InBody',69,24,28,null,'manual_entry',true),
        ($4,$7,'2026-11-29','InBody',69,24,28,null,'manual_entry',true),
        ($5,$7,'2026-11-29','InBody',69,24,28,null,'manual_entry',false),
        ($6,$8,'2026-11-29','InBody',69,24,28,null,'manual_entry',true)
    `, [oldestScan, firstScan, nextScan, privateScan, draftScan, foreignScan, client, otherTrainer]);
    await db.query("update body_composition_scans set experience_scope='introductory' where id=$1", [firstScan]);
    const grant = (scan: string, trainerToShareWith = trainerId) => call(client, `${sharePath}/${scan}`, { trainerId: trainerToShareWith }, "PUT");
    const revoke = (scan: string) => call(client, `${sharePath}/${scan}`, undefined, "DELETE");
    const read = (actor = trainer) => call(actor, trainerScanPath);
    const trainerIdentity = { id: trainerId, name: "trainer" };
    const baseline = { scanDate: "2026-11-22", weightKg: 68.4, bodyFatPercent: 24.1, skeletalMuscleMassKg: 27.6 };
    const latest = { scanDate: "2026-11-28", weightKg: 69, bodyFatPercent: 24, skeletalMuscleMassKg: 28 };
    expect((await call(client, "/body-composition/baseline")).body.scan).toMatchObject({ id: firstScan, ...baseline });
    const available = [privateScan, nextScan, firstScan, oldestScan];
    const choices = (body: { scans: { id: string; shared: boolean }[] }) => body.scans.filter(({ shared }) => shared).map(({ id }) => id);
    const before = (await call(client, sharePath)).body;
    expect(before.trainer).toEqual(trainerIdentity);
    expect(before.scans.map(({ id }: { id: string }) => id)).toEqual(available);
    expect(choices(before)).toEqual([]);
    expect((await read()).body).toEqual({ scans: [] });
    expect((await grant(foreignScan)).status).toBe(409);
    expect((await grant(draftScan)).status).toBe(409);
    expect((await grant(firstScan, otherTrainerId)).status).toBe(409);
    expect((await call(manager, `${sharePath}/${firstScan}`, { trainerId }, "PUT")).status).toBe(403);

    expect(choices((await grant(firstScan)).body)).toEqual([firstScan]);
    expect((await read()).body).toEqual({ scans: [baseline] });
    const ios18 = { "user-agent": "AscendIOS/6 AscendSubscriptions/1 AscendHealth/1 AscendPush/1 AscendCycle/1 Capacitor", "x-ascend-edition": "ios-subscriptions-v1" };
    const ios17 = { ...ios18, "user-agent": ios18["user-agent"].replace(" AscendCycle/1", "") };
    expect((await call(trainer, trainerScanPath, undefined, "GET", ios18)).body).toEqual({ scans: [] });
    expect((await call(client, sharePath, undefined, "GET", ios18)).body).toEqual({ trainer: null, scans: [] });
    expect((await call(client, `${sharePath}/${nextScan}`, { trainerId }, "PUT", ios18)).status).toBe(404);
    const { env } = await import("../config/env");
    env.BODY_SCAN_WORKSHEET_IOS_V1 = true;
    try {
      expect((await call(trainer, trainerScanPath, undefined, "GET", ios18)).body).toEqual({ scans: [baseline] });
      expect((await call(trainer, trainerScanPath, undefined, "GET", ios17)).body).toEqual({ scans: [] });
    } finally {
      env.BODY_SCAN_WORKSHEET_IOS_V1 = false;
    }
    expect((await read(otherTrainer)).status).toBe(403);
    expect((await read(manager)).status).toBe(403);
    expect(JSON.stringify((await call(manager, ownerPath)).body)).not.toContain("2026-11-22");

    expect((await Promise.all([grant(nextScan), grant(oldestScan), grant(firstScan)])).map(({ status }) => status)).toEqual([200, 200, 200]);
    expect((await read()).body).toEqual({ scans: [latest, baseline] });
    expect(choices((await call(client, sharePath)).body)).toEqual([nextScan, firstScan, oldestScan]);
    await revoke(privateScan);
    expect((await read()).body).toEqual({ scans: [latest, baseline] });
    await revoke(nextScan);
    expect((await read()).body.scans.map(({ scanDate }: { scanDate: string }) => scanDate)).toEqual([baseline.scanDate, "2026-11-01"]);
    await revoke(oldestScan);
    expect((await read()).body).toEqual({ scans: [baseline] });
    expect(choices((await revoke(firstScan)).body)).toEqual([]);
    expect((await read()).body).toEqual({ scans: [] });

    expect((await grant(firstScan)).status).toBe(200);
    await db.query("update users set assigned_trainer_id=$1 where id=$2", [otherTrainerId, client]);
    try {
      expect((await read()).status).toBe(403);
      expect((await read(otherTrainer)).body).toEqual({ scans: [] });
      expect((await grant(firstScan)).status).toBe(409);
    } finally {
      await db.query("update users set assigned_trainer_id=$1 where id=$2", [trainerId, client]);
    }
    expect((await read()).body).toEqual({ scans: [] });
  });

  it("enforces assignment and saves an unshared recap exactly once", async () => {
    expect((await call(otherTrainer, sessionPath)).status).toBe(403);
    expect((await call(otherTrainer, sessionPath, { mode: "blank" })).status).toBe(403);
    expect((await call(manager, sessionPath, { mode: "blank" })).status).toBe(403);
    expect((await call(client, ownerPath)).status).toBe(403);
    const started = await call(trainer, sessionPath, { mode: "blank" });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    firstSession = started.body.session.id;
    const draftPath = `${sessionPath}/${firstSession}`;
    const complete = `${draftPath}/complete`;
    const partial = {
      version: started.body.session.version, rawInput: "Leg press 80kg 3x10", durationMinutes: 45,
      workoutDraft: { ...record.draft, title: "", exercises: [{ ...record.draft.exercises[0], name: "" }] },
      narratives: record.narratives, worksheet: { ...record.worksheet, sessionNumber: 11 }, shareClientRecap: true
    };
    expect((await call(otherTrainer, draftPath, partial, "PATCH")).status).toBe(403);
    const draftSaved = await call(trainer, draftPath, partial, "PATCH");
    expect(draftSaved.status, JSON.stringify(draftSaved.body)).toBe(200);
    const savedVersion = draftSaved.body.session.version;
    const resumed = await call(trainer, sessionPath);
    expect(resumed.body.activeSession).toMatchObject({
      id: firstSession, rawInput: partial.rawInput, version: savedVersion,
      worksheet: partial.worksheet, narratives: record.narratives, shareClientRecap: true,
      workoutDraft: { title: "", exercises: [{ name: "" }] }
    });
    expect((await call(manager, ownerPath)).body.sessions).toEqual([]);
    expect((await call(client, "/me/coaching-sessions")).body.sessions).toEqual([]);
    expect((await call(trainer, draftPath, partial, "PATCH")).status).toBe(409);
    expect((await call(trainer, complete, { ...record, version: partial.version })).status).toBe(409);
    expect((await call(trainer, `${draftPath}?version=${partial.version}`, undefined, "DELETE")).body.cancelled).toBe(false);
    const interpret = await call(trainer, `${draftPath}/interpret`, {
      version: savedVersion, rawInput: partial.rawInput, durationMinutes: 45
    });
    expect(interpret.status, JSON.stringify(interpret.body)).toBe(200);
    expect(interpret.body).toMatchObject({
      version: savedVersion + 1, draft: { originalInput: partial.rawInput }, narratives: record.narratives
    });
    const invalid = await call(trainer, complete, { ...record, worksheet: { ...record.worksheet, sessionNumber: 11 } });
    expect(invalid.status).toBe(400);
    expect(invalid.body.issues[0]).toMatchObject({ path: ["worksheet", "sessionNumber"] });
    const currentRecord = { ...record, version: interpret.body.version };
    const requests = await Promise.all([call(trainer, complete, currentRecord), call(trainer, complete, currentRecord)]);
    for (const result of requests) expect(result.status, JSON.stringify(result.body)).toBe(200);
    const retry = await call(trainer, complete, { ...currentRecord, shareClientRecap: true });
    expect(retry.body.session.shareClientRecap).toBe(false);
    const receipt = await call(client, "/me/coaching-sessions");
    expect(receipt.body.sessions).toHaveLength(1);
    expect(receipt.body.sessions[0]).toMatchObject({
      clientRecap: null, betweenSessionFocus: null,
      exercises: [{ name: "Leg press", sets: 3, reps: "10", load: 80 }]
    });
    expect(receipt.body.sessions[0]).not.toHaveProperty("packageProgress");
    expect(JSON.stringify(receipt.body)).not.toMatch(/Private|Steadier|slow reps|smoother/);
    const events = await db.query("select metadata from analytics_events where user_id=$1 and event_name='burn_log'", [client]);
    expect(events.rows).toHaveLength(1);
    expect(JSON.stringify(events.rows)).not.toMatch(/Private|Steadier|slow reps|smoother|sessionsPurchased|sessionNumber/);
  });

  it("carries coaching forward and shares only the approved member recap", async () => {
    const overview = await call(trainer, sessionPath);
    expect(overview.body.recentSessions[0]).toMatchObject({ id: firstSession, narratives: { trainerNextSessionNote: record.narratives.trainerNextSessionNote } });
    const managerHistory = await call(manager, ownerPath);
    expect(managerHistory.body.sessions[0]).toMatchObject({
      id: firstSession, worksheet: record.worksheet, shareClientRecap: false,
      exercises: [{ note: "Private coaching cue" }]
    });
    expect((await call(otherManager, ownerPath)).status).toBe(403);
    const repeat = await call(trainer, sessionPath, { mode: "repeat_last" });
    expect(repeat.status, JSON.stringify(repeat.body)).toBe(201);
    expect(repeat.body.session).toMatchObject({ rawInput: "", workoutDraft: { sourceMode: "repeat", exercises: [{ load: 80 }] } });
    expect((await call(manager, ownerPath)).body.sessions).toHaveLength(1);
    const completed = await call(trainer, `${sessionPath}/${repeat.body.session.id}/complete`, {
      ...record, worksheet: { ...record.worksheet, sessionNumber: 1, sessionsPurchased: 6 }, shareClientRecap: true
    });
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);
    const member = await call(client, "/me/coaching-sessions");
    expect(member.body.sessions[0]).toMatchObject({
      clientRecap: record.narratives.clientRecap, betweenSessionFocus: record.narratives.betweenSessionFocus,
      packageProgress: { sessionNumber: 1, sessionsPurchased: 6 }
    });
    expect(JSON.stringify(member.body)).not.toMatch(/Private|Steadier|slow reps/);
  });

  it("supports same-gym handovers and excludes private coaching history after a gym transfer", async () => {
    await db.query("update trainers set gym_id=$1 where id=$2", [gym, otherTrainerId]);
    await db.query("update users set assigned_trainer_id=$1 where id=$2", [otherTrainerId, client]);
    expect((await call(trainer, sessionPath)).status).toBe(403);
    expect((await call(otherTrainer, sessionPath)).body.recentSessions).toHaveLength(2);
    await db.query("update trainers set gym_id=$1 where id=$2", [otherGym, otherTrainerId]);
    await db.query("update users set gym_id=$1, assigned_trainer_id=$2 where id=$3", [otherGym, otherTrainerId, client]);
    expect((await call(trainer, sessionPath)).status).toBe(403);
    expect((await call(manager, ownerPath)).status).toBe(403);
    expect((await call(otherManager, ownerPath)).body.sessions).toEqual([]);
    expect((await call(otherTrainer, sessionPath)).body).toMatchObject({ recentSessions: [], previousWorkout: null });
    const started = await call(otherTrainer, sessionPath, { mode: "blank" });
    const path = `${sessionPath}/${started.body.session.id}`;
    const saved = await call(otherTrainer, path, {
      version: started.body.session.version, rawInput: "", worksheet: { sessionNumber: 1 }, narratives: record.narratives
    }, "PATCH");
    expect((await call(otherTrainer, `${path}?version=${saved.body.session.version}`, undefined, "DELETE")).body.cancelled).toBe(true);
    expect((await call(otherTrainer, sessionPath)).body.activeSession).toBeNull();
    const discarded = await db.query("select trainer_next_session_note, worksheet from trainer_coaching_sessions where id=$1", [started.body.session.id]);
    expect(discarded.rows[0]).toEqual({ trainer_next_session_note: null, worksheet: {} });
  });
});
