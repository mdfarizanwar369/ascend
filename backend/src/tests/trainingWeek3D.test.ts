import { afterEach, describe, expect, it, vi } from "vitest";
import { summarizeTrainingCoverage, trainingActivityFromText } from "@ascend/shared";
import { env } from "../config/env";
import { getTraining3DWorkoutId, getTrainingWeek3D, isMonday, summarizeTrainingSessions, training3DAccess } from "../services/trainingWeek3DService";
import { canViewWeeklyClientTraining3D, getCoachingClientTrainingDetail, getGymClientTrainingWeek } from "../services/coachingOverviewService";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../db/pool", () => ({ query }));

const today = "2026-12-28";
const row = (id: string, metadata: Record<string, unknown>) => ({ id, day: today, metadata });
const owner = { isPlatformOwner: true, roles: ["owner" as const] };
const gymAdmin = { isPlatformOwner: false, roles: ["admin" as const] };
const member = { isPlatformOwner: false, roles: ["client" as const] };
const trainer = { isPlatformOwner: false, roles: ["trainer" as const], trainerId: "trainer-id" };
const ownerScope = { gymIds: null, isPlatformOwner: true, trainerId: null };

afterEach(() => query.mockReset());

describe("3D access", () => {
  it("opens the personal features when the public flag is set and honors the individual switches", () => {
    const previous = [env.TRAINING_3D_PUBLIC, env.TRAINING_WEEK_3D_OWNER_PILOT, env.SQUAT_COMPARISON_OWNER_PILOT, env.TRAINING_POSE_REPLAY_OWNER_PILOT] as const;
    try {
      env.TRAINING_3D_PUBLIC = false;
      env.TRAINING_WEEK_3D_OWNER_PILOT = true;
      env.SQUAT_COMPARISON_OWNER_PILOT = true;
      env.TRAINING_POSE_REPLAY_OWNER_PILOT = true;
      expect(training3DAccess(false)).toEqual({ week: false, squat: false, replay: false });
      expect(training3DAccess(true)).toEqual({ week: true, squat: true, replay: true });
      env.TRAINING_3D_PUBLIC = true;
      expect(training3DAccess(false)).toEqual({ week: true, squat: true, replay: true });
      env.SQUAT_COMPARISON_OWNER_PILOT = false;
      expect(training3DAccess(false)).toEqual({ week: true, squat: false, replay: false });
      env.SQUAT_COMPARISON_OWNER_PILOT = true;
      env.TRAINING_POSE_REPLAY_OWNER_PILOT = false;
      expect(training3DAccess(true)).toEqual({ week: true, squat: true, replay: false });
    } finally {
      [env.TRAINING_3D_PUBLIC, env.TRAINING_WEEK_3D_OWNER_PILOT, env.SQUAT_COMPARISON_OWNER_PILOT, env.TRAINING_POSE_REPLAY_OWNER_PILOT] = previous;
    }
  });
});

describe("training recap", () => {
  it("keeps logged activities and estimated coverage separate from recorded sets", () => {
    const swim = row("swim", { activityType: "Pool Swimming", durationMinutes: 30, caloriesBurned: 400 });
    const run = row("run", { activityType: "Running", durationMinutes: 22 });
    const custom = row("custom", { activityType: "Curling", durationMinutes: 50 });
    const gym = row("gym", { activityType: "Strength training", source: "ai_workout_capture",
      exercises: [{ name: "Push-Up", completedSets: 3 }] });
    const sessions = summarizeTrainingSessions([swim, run, custom, gym], true);
    expect(sessions.map(session => session.id)).toEqual(["swim", "run", "custom", "gym"]);
    expect(sessions[0]).toMatchObject({ exercises: [], activity: { minutes: 30, muscles: ["shoulders", "back", "chest", "core", "glutes"] } });
    expect(sessions[2].activity).toEqual({ minutes: 50, muscles: [] });
    expect(summarizeTrainingCoverage(sessions)).toMatchObject({
      sets: 3, activities: 3, activityMinutes: 102,
      muscles: { chest: 3, quads: 0, back: 0 }, activityMuscles: { chest: 1, back: 1, quads: 1, glutes: 2 },
    });
    expect(summarizeTrainingSessions([swim, run, gym]).map(session => session.id)).toEqual(["gym"]);
  });

  it("recognizes a swimming log from a phrase and leaves ambiguous activities for review", () => {
    expect(trainingActivityFromText("I went swimming for 30 minutes")).toMatchObject({ label: "Swimming" });
    expect(trainingActivityFromText("I swam and ran today")).toBeUndefined();
    expect(trainingActivityFromText("Single-arm dumbbell row")).toBeUndefined();
  });

  it("counts completed evidence, excludes warm-ups, and keeps planned or unmapped entries visible", () => {
    const workout = {
      source: "ai_workout_capture", workoutCompletionKey: "same", exercises: [
        { name: "Bodyweight Squat", sets: 8, completedSets: 3, setDetails: [
          { setType: "warmup", reps: "8" }, { setType: "working", reps: "8" }, { setType: "working", reps: "8" },
        ] },
        { name: "Unmapped strength movement", completedSets: 2 },
      ],
    };
    const workouts = summarizeTrainingSessions([
      row("current", workout),
      row("older duplicate", workout),
      row("completed plan", { source: "coach_zoe_workout_planner", exercises: [{ name: "Push-Up", sets: 4 }] }),
      row("activity only", { activityType: "Apple Health" }),
    ]);
    expect(workouts.map(session => session.id)).toEqual(["current", "completed plan"]);
    expect(workouts[0].exercises).toEqual([
      { name: "Bodyweight Squat", sets: 2, muscles: ["quads", "glutes"] },
      { name: "Unmapped strength movement", sets: 2, muscles: [] },
    ]);
    expect(workouts[1].exercises[0].sets).toBeNull();
  });

  it("uses the owner's reporting timezone and bounds the query by account and week", async () => {
    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur" }] }).mockResolvedValueOnce({ rows: [] });
    const week = await getTrainingWeek3D("owner-id", undefined, new Date("2026-12-27T16:05:00Z"));
    expect(week?.weekStart).toBe(today);
    expect(query.mock.calls[1][0]).toContain("where user_id = $1");
    expect(query.mock.calls[1][1]).toEqual(["owner-id", today, "Asia/Kuala_Lumpur", 301]);
    expect(isMonday("2026-02-30")).toBe(false);
    expect(isMonday("2026-12-27")).toBe(false);
  });

  it("offers the saved-workout entry to eligible accounts with mapped working sets", () => {
    const previous = [env.TRAINING_3D_PUBLIC, env.TRAINING_WEEK_3D_OWNER_PILOT] as const;
    try {
      env.TRAINING_3D_PUBLIC = false;
      env.TRAINING_WEEK_3D_OWNER_PILOT = true;
      const qualified = row("saved", { source: "ai_workout_capture", exercises: [{ name: "Push-Up", completedSets: 3 }] });
      expect(getTraining3DWorkoutId(true, qualified)).toBe("saved");
      expect(getTraining3DWorkoutId(false, qualified)).toBeUndefined();
      env.TRAINING_3D_PUBLIC = true;
      expect(getTraining3DWorkoutId(false, qualified)).toBe("saved");
      expect(getTraining3DWorkoutId(false, row("planned", {
        source: "coach_zoe_workout_planner", exercises: [{ name: "Push-Up", sets: 3 }],
      }))).toBeUndefined();
    } finally {
      [env.TRAINING_3D_PUBLIC, env.TRAINING_WEEK_3D_OWNER_PILOT] = previous;
    }
  });

  it("selects the exact saved workout alongside the rest of its week and never looks up another user's workout", async () => {
    const workout = row("saved", { source: "ai_workout_capture", workoutTitle: "Push workout", exercises: [{ name: "Push-Up", completedSets: 3 }] });
    const other = row("other", { source: "ai_workout_capture", exercises: [{ name: "Bodyweight Squat", completedSets: 5 }] });
    const now = new Date("2026-12-28T17:05:00Z");
    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur" }] })
      .mockResolvedValueOnce({ rows: [workout] }).mockResolvedValueOnce({ rows: [other, workout] });
    const detail = await getTrainingWeek3D("owner-id", undefined, now, "saved");
    expect(detail).toMatchObject({ weekStart: today, selectedDay: today,
      selectedWorkout: { id: "saved", title: "Push workout", exercises: [{ name: "Push-Up", sets: 3 }] },
    });
    expect(detail?.sessions.map(session => session.id)).toEqual(["other", "saved"]);
    expect(query.mock.calls[1][0]).toContain("where user_id = $1 and id = $2");
    expect(query.mock.calls[1][1]).toEqual(["owner-id", "saved", "Asia/Kuala_Lumpur", now.toISOString()]);
    query.mockReset();
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    expect(await getTrainingWeek3D("owner-id", undefined, now, "another-workout")).toBeNull();
    expect(query).toHaveBeenCalledTimes(2);
  });
});

describe("weekly client training in Coaching Overview", () => {
  it("opens coaching views only to coaching roles after the public flag is enabled", () => {
    const previous = [env.TRAINING_3D_PUBLIC, env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT] as const;
    try {
      env.TRAINING_3D_PUBLIC = false;
      env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT = true;
      expect(canViewWeeklyClientTraining3D(owner)).toBe(true);
      expect(canViewWeeklyClientTraining3D(trainer)).toBe(false);
      expect(canViewWeeklyClientTraining3D(gymAdmin)).toBe(false);
      env.TRAINING_3D_PUBLIC = true;
      expect(canViewWeeklyClientTraining3D(trainer)).toBe(true);
      expect(canViewWeeklyClientTraining3D(gymAdmin)).toBe(true);
      expect(canViewWeeklyClientTraining3D(member)).toBe(false);
      env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT = false;
      expect(canViewWeeklyClientTraining3D(owner)).toBe(false);
    } finally {
      [env.TRAINING_3D_PUBLIC, env.COACHING_CLIENT_TRAINING_WEEK_3D_OWNER_PILOT] = previous;
    }
  });

  it("summarizes each client independently using the gym week and counted sets", async () => {
    const workout = (id: string, name: string, sets: number) => row(id, {
      source: "ai_workout_capture", exercises: [{ name, completedSets: sets }],
    });
    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur" }] }).mockResolvedValueOnce({ rows: [
      { id: "a", name: "Alice", workouts: [workout("one", "Bodyweight Squat", 4)] },
      { id: "b", name: "Ben", workouts: [workout("two", "Push-Up", 2)] },
      { id: "c", name: "Cara", workouts: [] },
    ] });
    const week = await getGymClientTrainingWeek(ownerScope, "gym-id", undefined, 1, "", new Date("2026-12-27T16:05:00Z"));
    expect(week).toMatchObject({
      weekStart: today,
      hasMore: false,
      clients: [
        { id: "a", workouts: 1, sets: 4, muscles: { quads: 4, chest: 0 } },
        { id: "b", workouts: 1, sets: 2, muscles: { quads: 0, chest: 2 } },
        { id: "c", workouts: 0, sets: 0, latestWorkoutDay: null },
      ],
    });
    expect(query.mock.calls[1][1].slice(0, 7)).toEqual(["gym-id", today, "Asia/Kuala_Lumpur", "", 17, 0, 301]);
  });

  it("only reads a selected active client in the requested gym", async () => {
    const now = new Date("2026-12-28T16:05:00Z");
    query.mockResolvedValueOnce({ rows: [] });
    expect(await getCoachingClientTrainingDetail(ownerScope, "wrong-gym", "a", today, now)).toBe("client-not-found");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual(["wrong-gym", "a", true, null, null]);

    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur", gym_id: "right-gym", full_name: "Alice" }] }).mockResolvedValueOnce({ rows: [
      row("one", { source: "ai_workout_capture", exercises: [{ name: "Push-Up", completedSets: 2 }] }),
    ] });
    const detail = await getCoachingClientTrainingDetail({ ...ownerScope, trainerId: "trainer-id" }, "right-gym", "a", today, now);
    expect(detail).toMatchObject({ clientName: "Alice", weekStart: today, sessions: [{ id: "one", day: today, exercises: [{ name: "Push-Up", sets: 2 }] }] });
    expect(query.mock.calls[2][0]).toContain("member.gym_id is not distinct from $6::uuid");
    expect(query.mock.calls[1][1]).toEqual(["right-gym", "a", true, null, "trainer-id"]);
    expect(query.mock.calls[2][0]).toContain("member.assigned_trainer_id = $7");
    expect(query.mock.calls[2][1]).toEqual(["a", today, "Asia/Kuala_Lumpur", 301, now.toISOString(), "right-gym", "trainer-id"]);
  });

  it("opens the current week of a client directly, without a roster or gym selection", async () => {
    const now = new Date("2026-12-27T16:05:00Z");
    query.mockResolvedValueOnce({ rows: [{ timezone: null, gym_id: null, full_name: "Evan" }] }).mockResolvedValueOnce({ rows: [] });
    expect(await getCoachingClientTrainingDetail(ownerScope, undefined, "a", undefined, now)).toMatchObject({
      clientName: "Evan", weekStart: today, currentWeekStart: today, sessions: [],
    });
    expect(query.mock.calls[0][1]).toEqual([null, "a", false, null, null]);
    expect(query.mock.calls[1][1]).toEqual(["a", today, "Asia/Kuala_Lumpur", 301, now.toISOString(), null, null]);
  });
});
