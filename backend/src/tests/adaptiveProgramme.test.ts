import { describe, expect, it } from "vitest";
import { exercise3DOwnerVisuals, ownerExerciseEquipment, type AdaptiveProgrammeSetup } from "@ascend/shared";
import { adaptiveWorkout, createAdaptiveProgramme } from "../services/adaptiveProgramme";

const setup = {
  sessionsPerWeek: 4, goal: "strength", timeAvailable: "30", equipment: "Full Gym", experience: "comfortable"
} as const;

async function exampleReply(context: unknown) {
  const { sessions } = context as { sessions: Array<{ slots: Array<{ choices: string[]; maxSets: number }> }> };
  return {
    sessions: sessions.map(session => {
      const used = new Set<string>();
      return { exercises: session.slots.map(slot => {
        const name = slot.choices.find(choice => choice === "Machine Chest Press" && !used.has(choice))
          ?? slot.choices.find(choice => !used.has(choice))!;
        used.add(name);
        return { name, sets: slot.maxSets };
      }) };
    })
  };
}

describe("Zoe adaptive programme", () => {
  it("makes all 77 exercises reachable on a suitable owner plan and preserves timed prescriptions", async () => {
    const plan = await createAdaptiveProgramme({
      ...setup, timeAvailable: "45", ownerExerciseEquipment: ownerExerciseEquipment.map(([id]) => id)
    }, async context => {
      const slots = (context as { sessions: Array<{ slots: Array<{ choices: string[] }> }> }).sessions.flatMap(session => session.slots);
      const choices = new Set(slots.flatMap(slot => slot.choices));
      expect(exercise3DOwnerVisuals).toHaveLength(77);
      for (const visual of exercise3DOwnerVisuals) expect(choices.has(visual.canonicalName), visual.canonicalName).toBe(true);
      return exampleReply(context);
    });
    expect(plan.sessions[3].exercises.at(-1)).toMatchObject({ name: "Stair Climber", duration: "5-8 min", sets: 1 });
    expect(adaptiveWorkout(plan, 3).workout.estimatedDurationMinutes).toBeLessThanOrEqual(45);
  });

  it("keeps advanced and unconfirmed equipment out of a new lifter's programme", async () => {
    await createAdaptiveProgramme({ ...setup, timeAvailable: "45", experience: "new", ownerExerciseEquipment: ["barbell", "pull_up_bar"] },
      async context => {
        expect((context as { eligiblePilotExercises: string[] }).eligiblePilotExercises).toEqual([
          "Reverse Crunch", "Alternating Bodyweight Lateral Lunge", "Fire Hydrant", "Dumbbell Rear Delt Fly",
          "Dumbbell Shrug", "Bicycle Crunch", "Open-Book Rotation", "90/90 Hip Switch"
        ]);
        return exampleReply(context);
      });
  });
  it.each([1, 2, 3, 4] as const)("supports %s gym visits", async sessionsPerWeek => {
    for (const equipment of ["Full Gym", "Dumbbells at Gym"] as const) {
      const plan = await createAdaptiveProgramme({ ...setup, sessionsPerWeek, equipment, timeAvailable: "45" }, exampleReply);
      expect(plan.sessions).toHaveLength(sessionsPerWeek);
      expect(plan.sessions.every(session => session.exercises.length >= 4)).toBe(true);
      if (equipment === "Dumbbells at Gym") {
        expect(plan.sessions.flatMap(session => session.exercises).some(exercise => /machine|cable/i.test(exercise.name))).toBe(false);
      }
    }
  });

  it("rejects an exercise outside the approved slot instead of storing the model output", async () => {
    await expect(createAdaptiveProgramme(setup, async context => {
      const reply = await exampleReply(context);
      reply.sessions[0].exercises[0].name = "Barbell Bench Press";
      return reply;
    })).rejects.toThrow("unsuitable exercise");
  });

  it.each([
    [2, "10, 10", 25, "about_right", "6", "increase from 25 kg"],
    [2, "9, 8", 25, "about_right", "9", "25 kg as a reference"],
    [2, "10, 10", 25, "too_hard", "6", "25 kg as a reference"],
    [1, "10", 25, "too_easy", "6–10", "25 kg as a reference"],
    [2, "10, 10", 25, undefined, "6–10", "25 kg as a reference"],
    [2, "10, 10", null, "too_easy", "6–10", undefined],
    [2, "10, 6", 25, "about_right", "7", "25 kg as a reference"]
  ])("adapts from actual sets, reps, load and effort (%s, %s, %s, %s)", async (sets, reps, load, effort, target, weight) => {
    const plan = await createAdaptiveProgramme(setup, exampleReply);
    const week1 = adaptiveWorkout(plan, 0).workout;
    const week2 = adaptiveWorkout(plan, 4, {
      workout: week1,
      metadata: { evidenceType: "observed_performance", effortRating: effort, exercises: [{ name: week1.exercises[0].name, sets, reps, load, loadUnit: "kg" }] }
    });
    expect(week2.workout.exercises[0].reps).toBe(target);
    expect(week2.workout.exercises[1]).toEqual(week1.exercises[1]);
    if (weight) expect(week2.prescription.targets[0].loadTarget).toContain(weight);
    else expect(week2.prescription.targets[0].loadTarget).toBeUndefined();
  });

  it("carries forward an adjusted rep target when the next attempt has completion-only data", async () => {
    const plan = await createAdaptiveProgramme({ ...setup, goal: "muscle_gain" } satisfies AdaptiveProgrammeSetup, exampleReply);
    const week1 = adaptiveWorkout(plan, 0).workout;
    const week2 = adaptiveWorkout(plan, 4, { workout: week1, metadata: {
      evidenceType: "observed_performance", effortRating: "about_right",
      exercises: [{ name: week1.exercises[0].name, sets: 2, reps: "9, 9", load: 25, loadUnit: "kg" }]
    } }).workout;
    const week3 = adaptiveWorkout(plan, 8, { workout: week2, metadata: { evidenceType: "planned_completion" } });
    expect(week3.workout.exercises[0].reps).toBe("10");
    expect(week3.prescription.targets).toEqual([]);
  });
});
