import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { summarizeTrainingCoverage, trainingMuscles } from "@ascend/shared";
import { activityDetailsFromText, isActivityVolume, resolveTrainingActivity, trainingActivities, trainingActivityFromText } from "../services/trainingActivityCatalog";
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
    const sessions = summarizeTrainingSessions([swim, run, custom, gym]);
    expect(sessions.map(session => session.id)).toEqual(["swim", "run", "custom", "gym"]);
    expect(sessions[0]).toMatchObject({ exercises: [], activity: { minutes: 30, muscles: ["shoulders", "back", "chest", "core", "quads", "hamstrings"] } });
    expect(sessions[2].activity).toEqual({ minutes: 50, muscles: [] });
    expect(summarizeTrainingCoverage(sessions)).toMatchObject({
      sets: 3, activities: 3, activityMinutes: 102,
      muscles: { chest: 3, quads: 0, back: 0 }, activityMuscles: { chest: 1, back: 1, quads: 2, glutes: 1 },
    });
  });

  it("recognizes a swimming log from a phrase and leaves ambiguous activities for review", () => {
    expect(trainingActivityFromText("I went swimming for 30 minutes")).toMatchObject({ label: "Swimming" });
    expect(trainingActivityFromText("I swam and ran today")).toBeUndefined();
    expect(trainingActivityFromText("Single-arm dumbbell row")).toBeUndefined();
  });

  it("maps every selectable label to valid, nonduplicated regions and an explanation", () => {
    expect(trainingActivities.length).toBeGreaterThan(100);
    const valid = new Set(trainingMuscles.map(({ id }) => id));
    for (const activity of trainingActivities) {
      expect(resolveTrainingActivity(activity.label)).toBe(activity);
      expect(trainingActivityFromText(activity.label)).toBe(activity);
      expect(trainingActivityFromText("I did " + activity.label + " for 30 minutes")).toBe(activity);
      expect(activity.movement).toBeTruthy();
      expect(activity.muscles.length).toBeGreaterThan(0);
      expect(new Set(activity.muscles).size).toBe(activity.muscles.length);
      expect(activity.muscles.every(id => valid.has(id))).toBe(true);
    }
  });

  it("keeps each displayed activity map and explanation paired with its sources", () => {
    const rows = readFileSync(resolve(process.cwd(), "../docs/activity-muscle-evidence.md"), "utf8")
      .split(/\r?\n/).filter(line => line.startsWith("| ") && line.includes("](https://"));
    expect(rows).toHaveLength(trainingActivities.length);
    for (const { label, muscles, movement } of trainingActivities) {
      const regions = muscles.map(id => id === "adductors" ? "inner thighs" : id).join(", ");
      expect(movement).not.toMatch(/[a-z]\.\d/i);
      expect(rows.filter(row => row.startsWith(`| ${label} | ${regions} | ${movement} | [`)), label).toHaveLength(1);
    }
  });

  it("preserves a stroke and lap count without assuming a distance, duration, set count or individual effort", () => {
    const details = activityDetailsFromText("I went swimming using breast stroke for 10 laps")!;
    expect(details.activity.label).toBe("Swimming · Breaststroke");
    expect(details.volume).toEqual({ unit: "lap", value: 10 });
    expect(details.minutes).toBeUndefined();
    const swim = row("swim", { activityType: details.activity.label, activityVolume: details.volume });
    const run = row("run", { activityType: "Running", durationMinutes: 15 });
    const sessions = summarizeTrainingSessions([swim, swim, run]);
    expect(sessions[0].activity).toMatchObject({ minutes: null, volume: details.volume });
    expect(summarizeTrainingCoverage(sessions)).toMatchObject({ activities: 2, activityMinutes: 15, sets: 0,
      activityMuscles: { adductors: 1, quads: 2, hamstrings: 2, back: 1, chest: 1, biceps: 1, glutes: 1 } });
    expect(summarizeTrainingSessions([row("bad", { activityType: "Rowing", activityVolume: { value: -1, unit: "m" } })])).toHaveLength(0);
    expect(isActivityVolume({ unit: "lap", value: 1.5 }, details.activity.label)).toBe(false);
    expect(isActivityVolume({ unit: "length", value: 10 }, "Cycling")).toBe(false);
    expect(isActivityVolume(details.volume, "Strength training")).toBe(false);
  });

  it.each([
    ["swam 10 laps breaststroke in a 25m pool", "Swimming · Breaststroke", 10, "lap", undefined],
    ["I swam ten laps of breast stroke", "Swimming · Breaststroke", 10, "lap", undefined],
    ["berenang gaya dada 10 pusingan 15 minit", "Swimming · Breaststroke", 10, "lap", 15],
    ["12 lengths front crawl", "Swimming · Freestyle", 12, "length", undefined],
    ["I swam freestyle 1,500 metres in 40 min", "Swimming · Freestyle", 1500, "m", 40],
    ["back stroke 500 yards in 15 minutes", "Swimming · Backstroke", 500, "yd", 15],
    ["Swam 4 laps butterfly", "Swimming · Butterfly", 4, "lap", undefined],
    ["ran 5k in 25min", "Running", 5, "km", 25],
    ["I cycled 20.5 km for 1h 15min", "Cycling", 20.5, "km", 75],
    ["hiked 4 miles", "Hiking", 4, "mi", undefined],
    ["rowed 2000m", "Rowing", 2000, "m", undefined],
    ["I played badminton doubles for 3 games in an hour", "Badminton · Doubles", 3, "game", 60],
    ["I boxed five rounds", "Boxing", 5, "round", undefined],
    ["Played 18 holes of golf", "Golf", 18, "hole", undefined],
    ["Played table tennis for two hours and 3 sets", "Table tennis", 3, "set", 120],
    ["swam 10 laps breaststroke kick", "Swimming · Breaststroke kick", 10, "lap", undefined],
  ] as const)("reads %s", (text, label, value, unit, minutes) => {
    const details = activityDetailsFromText(text);
    expect(details?.activity.label).toBe(label);
    expect(details?.volume).toEqual({ unit, value });
    expect(details?.minutes).toBe(minutes);
  });

  it.each(["swam freestyle and breaststroke", "walking lunges", "butterfly stretch",
    "American football", "didn't swim today", "swam using a kickboard", "I swam breaststroke and ran 3 km"])(
    "does not assume a whole sport or stroke for %s", text => expect(trainingActivityFromText(text)).toBeUndefined());

  it("does not read pool dimensions, ranges or repeated intervals as totals", () => {
    for (const text of ["swam in a 25m pool", "swam 5-10 laps", "swam 4 x 100m", "swam 1.5 laps", "swam -10 laps", "swam twenty-five laps", "swam 5 laps then 3 laps"]) {
      expect(activityDetailsFromText(text)?.volume).toBeUndefined();
    }
    expect(activityDetailsFromText("ran 1.5 km at 5 min/km")?.minutes).toBeUndefined();
    expect(resolveTrainingActivity("Freestyle swimming")?.muscles).toContain("triceps");
    expect(resolveTrainingActivity("Table tennis")?.label).toBe("Table tennis");
  });

  it("includes the member's sports in their personal week and exact saved recap", async () => {
    const swim = row("swim", { activityType: "Swimming · Breaststroke", activityVolume: { unit: "lap", value: 10 } });
    const now = new Date("2026-12-28T17:05:00Z");
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [swim] });
    const week = await getTrainingWeek3D("member", undefined, now);
    expect(week).toMatchObject({ sports: true, sessions: [{ id: "swim", exercises: [], activity: {
      minutes: null, volume: { unit: "lap", value: 10 }, muscles: expect.arrayContaining(["adductors"])
    } }] });
    expect(query.mock.calls[1][0]).toContain("activityVolume");
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [swim] }).mockResolvedValueOnce({ rows: [swim] });
    expect((await getTrainingWeek3D("member", undefined, now, "swim"))?.selectedWorkout).toEqual(week?.sessions[0]);
    expect(query.mock.calls[3][0]).toContain("where user_id = $1 and id = $2");
    expect(query.mock.calls[3][1].slice(0, 2)).toEqual(["member", "swim"]);
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    expect(await getTrainingWeek3D("other", undefined, now, "swim")).toBeNull();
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
      const swim = row("swim", { activityType: "Swimming", durationMinutes: 30 });
      expect(getTraining3DWorkoutId(true, swim)).toBe("swim");
      expect(getTraining3DWorkoutId(false, swim)).toBeUndefined();
      expect(getTraining3DWorkoutId(true, qualified)).toBe("saved");
      expect(getTraining3DWorkoutId(false, qualified)).toBeUndefined();
      env.TRAINING_3D_PUBLIC = true;
      expect(getTraining3DWorkoutId(false, qualified)).toBe("saved");
      expect(getTraining3DWorkoutId(false, swim)).toBe("swim");
      expect(getTraining3DWorkoutId(false, row("custom", { activityType: "Unknown sport", durationMinutes: 5 }))).toBeUndefined();
      expect(getTraining3DWorkoutId(false, row("planned", {
        source: "coach_zoe_workout_planner", exercises: [{ name: "Push-Up", sets: 3 }],
      }))).toBeUndefined();
      env.TRAINING_WEEK_3D_OWNER_PILOT = false;
      expect(getTraining3DWorkoutId(false, swim)).toBeUndefined();
      expect(getTraining3DWorkoutId(true, swim)).toBeUndefined();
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

  it("shows sports-only and mixed weeks without counting laps or minutes as lifting sets", async () => {
    const swim = row("swim", { activityType: "Swimming · Breaststroke", activityVolume: { unit: "lap", value: 10 }, notes: "private" });
    const run = row("run", { activityType: "Running", durationMinutes: 20 });
    const gym = row("gym", { source: "ai_workout_capture", exercises: [{ name: "Bodyweight Squat", completedSets: 4 }] });
    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur" }] }).mockResolvedValueOnce({ rows: [
      { id: "a", name: "Alice", workouts: [swim, swim] },
      { id: "b", name: "Ben", workouts: [run, { ...run, id: "run2" }, swim, row("cycle", { activityType: "Cycling", durationMinutes: 5 }), gym] },
    ] });
    const week = await getGymClientTrainingWeek(ownerScope, "gym-id", today, 1, "", new Date("2026-12-29T00:00:00Z"));
    expect(query.mock.calls[1][0]).toContain("activityVolume");
    expect(week).toMatchObject({ clients: [
      { workouts: 0, sets: 0, activities: 1, activityMinutes: 0, latestWorkoutDay: null, latestTrainingDay: today,
        activityNames: ["Swimming · Breaststroke"], moreActivityNames: 0, muscles: { quads: 0 }, activityMuscles: { adductors: 1, quads: 1 } },
      { workouts: 1, sets: 4, activities: 4, activityMinutes: 45, latestWorkoutDay: today,
        activityNames: ["Running", "Swimming · Breaststroke"], moreActivityNames: 1, muscles: { quads: 4 }, activityMuscles: { quads: 4 } },
    ] });
    expect(JSON.stringify(week)).not.toContain("private");
  });

  it("only reads a selected active client in the requested gym", async () => {
    const now = new Date("2026-12-28T16:05:00Z");
    query.mockResolvedValueOnce({ rows: [] });
    expect(await getCoachingClientTrainingDetail(ownerScope, "wrong-gym", "a", today, now)).toBe("client-not-found");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual(["wrong-gym", "a", true, null, null]);

    query.mockResolvedValueOnce({ rows: [{ timezone: "Asia/Kuala_Lumpur", gym_id: "right-gym", full_name: "Alice" }] }).mockResolvedValueOnce({ rows: [
      row("one", { source: "ai_workout_capture", exercises: [{ name: "Push-Up", completedSets: 2 }] }),
      row("swim", { activityType: "Swimming · Breaststroke", activityVolume: { unit: "lap", value: 10 }, notes: "private", caloriesBurned: 180 }),
      row("unknown", { activityType: "Custom game", durationMinutes: 30 }),
    ] });
    const detail = await getCoachingClientTrainingDetail({ ...ownerScope, trainerId: "trainer-id" }, "right-gym", "a", today, now);
    expect(query.mock.calls[2][0]).toContain("activityVolume");
    expect(detail).toMatchObject({ clientName: "Alice", weekStart: today, sports: true, sessions: [
      { id: "one", day: today, exercises: [{ name: "Push-Up", sets: 2 }] },
      { id: "swim", title: "Swimming · Breaststroke", activity: { minutes: null, volume: { unit: "lap", value: 10 },
        muscles: expect.arrayContaining(["adductors", "quads"]), movement: expect.any(String) } },
      { id: "unknown", activity: { minutes: 30, muscles: [] } },
    ] });
    expect(JSON.stringify(detail)).not.toMatch(/private|caloriesBurned/);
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
