import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../config/env";
import { getTrainingWeek3D, isMonday, summarizeTrainingSessions, training3DAccess } from "../services/trainingWeek3DService";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../db/pool", () => ({ query }));

const today = "2026-12-28";
const row = (id: string, metadata: Record<string, unknown>) => ({ id, day: today, metadata });

afterEach(() => query.mockReset());

describe("owner 3D access", () => {
  it("requires the platform owner even with both rollout switches on", () => {
    const previous = [env.TRAINING_WEEK_3D_OWNER_PILOT, env.SQUAT_COMPARISON_OWNER_PILOT, env.TRAINING_POSE_REPLAY_OWNER_PILOT] as const;
    try {
      env.TRAINING_WEEK_3D_OWNER_PILOT = true;
      env.SQUAT_COMPARISON_OWNER_PILOT = true;
      env.TRAINING_POSE_REPLAY_OWNER_PILOT = true;
      expect(training3DAccess(false)).toEqual({ week: false, squat: false, replay: false });
      expect(training3DAccess(true)).toEqual({ week: true, squat: true, replay: true });
      env.SQUAT_COMPARISON_OWNER_PILOT = false;
      expect(training3DAccess(true)).toEqual({ week: true, squat: false, replay: false });
      env.SQUAT_COMPARISON_OWNER_PILOT = true;
      env.TRAINING_POSE_REPLAY_OWNER_PILOT = false;
      expect(training3DAccess(true)).toEqual({ week: true, squat: true, replay: false });
    } finally {
      [env.TRAINING_WEEK_3D_OWNER_PILOT, env.SQUAT_COMPARISON_OWNER_PILOT, env.TRAINING_POSE_REPLAY_OWNER_PILOT] = previous;
    }
  });
});

describe("training recap", () => {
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
});
