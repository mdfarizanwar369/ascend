import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BeginnerProgrammeSummary, DailyWorkout } from "@/lib/ascendApi";
import { writeWorkoutSessionDraft } from "@/lib/workoutSessionDraft";

const mocks = vi.hoisted(() => ({ send: vi.fn(), feedback: vi.fn(), ios: true, visuals: false, workoutV2: false, pilot: false, exerciseLibrary: false, programmeEnabled: false, programme: vi.fn(), updateProgramme: vi.fn(), today: vi.fn(), generate: vi.fn(), save: vi.fn(), swap: vi.fn(), dismiss: vi.fn(), persistence: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/appEdition", () => ({ useIosFreeEdition: () => mocks.ios, useIosApp: () => mocks.ios }));
vi.mock("@/components/BackButton", () => ({ BackButton: () => null }));
vi.mock("@/components/ExperienceVisuals", () => ({ ZoeAvatar: () => null, StaggerItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/accountSession", () => ({
  loadAccountProfile: async () => ({ isPlatformOwner: false, roles: [], exerciseVisualsEnabled: false })
}));
vi.mock("@/lib/firebase", () => ({
  getFirebaseClientAuth: () => ({ currentUser: { uid: "member-one" } }),
  waitForFirebasePersistence: () => mocks.persistence()
}));
vi.mock("@/lib/iosFeedback", () => ({ iosFeedback: mocks.feedback }));
vi.mock("@/lib/dataSync", () => ({ rememberDashboardRecord: vi.fn() }));
vi.mock("@/lib/ascendApi", () => ({
  sendCoachMessage: mocks.send,
  getMe: mocks.profile,
  getTodayWorkout: mocks.today, generateTodayWorkout: mocks.generate, saveCompletedWorkout: mocks.save, swapTodayWorkoutExercise: mocks.swap, dismissTodayWorkout: mocks.dismiss,
  getWorkoutVisualAccess: async () => ({ enabled: mocks.visuals, workoutEngineV2Enabled: mocks.workoutV2, planLoggingPilotEnabled: mocks.pilot, exerciseLibraryEnabled: mocks.exerciseLibrary, beginnerProgrammePilotEnabled: mocks.programmeEnabled }),
  getBeginnerProgramme: mocks.programme, updateBeginnerProgramme: mocks.updateProgramme,
  recordWorkoutVisualEvent: vi.fn().mockResolvedValue(undefined),
  getCoachPresence: async () => ({ latest: null }), getMyStreak: async () => ({ streak: { current: 0 } }),
  getBurnLogs: async () => ({ burnLogs: [] }), getFoodLogs: async () => ({ foodLogs: [] }),
  getHealthSyncStatus: async () => ({ status: {} }), getGoalStatus: async () => ({}), getAscendMemory: async () => ({ timeline: [] })
}));
import { CoachHubClient } from "./CoachHubClient";

const daily: DailyWorkout = {
  workoutCompletionKey: "saved-server-key", completed: false, resetsAt: "2026-09-23T16:00:00Z",
  request: { location: "home", timeAvailable: "20", goal: "mobility", equipment: "Bodyweight" },
  workout: {
    title: "Home mobility", intro: "A gentle session.", estimatedDurationMinutes: 20, intensity: "easy", focus: "Mobility",
    warmup: ["Walk gently"], exercises: [{ name: "Gentle walk", duration: "10 minutes" }],
    cooldown: ["Breathe slowly"], coachTip: "Move comfortably.", disclaimer: "Stop if you experience pain."
  }
};
beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks(); mocks.ios = true; mocks.visuals = false; mocks.workoutV2 = false; mocks.pilot = false; mocks.exerciseLibrary = false; mocks.programmeEnabled = false;
  mocks.persistence.mockResolvedValue(undefined);
  mocks.profile.mockResolvedValue({ user: { is_platform_owner: false } });
  mocks.today.mockResolvedValue({ dailyWorkout: null });
  mocks.generate.mockResolvedValue({ workout: daily.workout, dailyWorkout: daily });
  mocks.dismiss.mockResolvedValue({ dismissed: true });
  mocks.programme.mockResolvedValue({ available: true, programme: null });
});

const routine: BeginnerProgrammeSummary = {
  id: "routine-owner", status: "active", completedSessions: 0, nextSessionNumber: 1,
  stage: "foundation", stageLabel: "Build your foundation", nextSessionKind: "A",
  note: "Start with a comfortable session, then build from what you finish.", lastSetup: daily.request,
  anchorExercises: [], lastCompletedAt: null
};
const routineDaily: DailyWorkout = { ...daily, workoutCompletionKey: "routine-session-key", workout: {
  ...daily.workout, title: "Foundation A", experienceVersion: 2,
  exercises: [{ name: "Wall Push-Up", sets: 2, reps: "8", alternatives: [{ name: "Incline Push-Up", sets: 2, reps: "8" }] }],
  beginnerProgramme: {
    programmeId: routine.id, sessionNumber: 1, sessionKind: "A", stage: "foundation",
    stageLabel: routine.stageLabel, note: routine.note, coreExerciseIndexes: [0], supplementary: false
  }
} };

describe("3D exercise owner pilot", () => {
  const squatWorkout: DailyWorkout = {
    ...daily,
    workout: { ...daily.workout, experienceVersion: 2, exercises: [{ name: "Bodyweight Squat", sets: 2, reps: "8" }] }
  };

  it.each([false, true])("exposes workout pilot setup only to the verified owner (%s)", async owner => {
    mocks.profile.mockResolvedValue({ user: { is_platform_owner: owner } });
    render(<CoachHubClient openWorkout />);
    fireEvent.click(await screen.findByRole("button", { name: "Gym" }));
    fireEvent.click(screen.getByRole("button", { name: "45 minutes" }));
    fireEvent.click(screen.getByRole("button", { name: "Strength" }));
    const label = "Include exercises from the expanded library";
    if (owner) {
      fireEvent.click(await screen.findByLabelText(label));
      fireEvent.change(screen.getByLabelText("Training experience"), { target: { value: "comfortable" } });
      fireEvent.click(screen.getByText("Equipment for the new exercises"));
      fireEvent.click(screen.getByLabelText("Barbell and plates"));
      fireEvent.change(screen.getByRole("searchbox", { name: "Find equipment" }), { target: { value: "belt squat" } });
      fireEvent.click(screen.getByLabelText("Belt squat station"));
    } else {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "Full Gym" }));
    expect(mocks.generate).toHaveBeenCalledWith({
      location: "gym", goal: "strength", equipment: "Full Gym", timeAvailable: "45",
      ...(owner ? { ownerExercisePilot: { equipment: ["barbell", "belt_squat"], experience: "comfortable" } } : {})
    });
  });

  it("lets a member on the new iPhone build browse an exercise and set up a programme", async () => {
    mocks.exerciseLibrary = true;
    mocks.programmeEnabled = true;
    mocks.programme.mockResolvedValue({ available: true, adaptiveAvailable: true, programme: null });
    mocks.updateProgramme.mockResolvedValue({ available: true, adaptiveAvailable: true, programme: routine });
    render(<CoachHubClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Exercise library" }));
    const library = screen.getByRole("region", { name: "Exercise library" });
    fireEvent.change(within(library).getByRole("searchbox", { name: "Search exercises" }), { target: { value: "belt squat" } });
    fireEvent.change(within(library).getByRole("combobox", { name: "Exercise" }), { target: { value: "belt-squat" } });
    expect(within(library).getByText("Original Ascend exercise visual")).toBeInTheDocument();
    expect(within(library).getByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
    const programme = await screen.findByRole("form", { name: "My Programme setup" });
    fireEvent.click(within(programme).getByLabelText("Include exercises from the expanded library"));
    fireEvent.click(within(programme).getByRole("button", { name: "Build my programme" }));
    await waitFor(() => expect(mocks.updateProgramme).toHaveBeenCalledWith("start", expect.objectContaining({ ownerExerciseEquipment: [] })));
  });

  it("shows comparison to a member with 3D access without enabling the owner workout setup", async () => {
    mocks.profile.mockResolvedValue({ user: { is_platform_owner: false, training_3d_access: { week: true, squat: true, replay: true } } });
    render(<CoachHubClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Exercise library" }));
    const library = screen.getByRole("region", { name: "Exercise library" });
    expect(await within(library).findByRole("link", { name: "Compare with Zoe" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Include exercises from the expanded library")).not.toBeInTheDocument();
  });

  it("shows 3D in the workout and lets the verified platform owner browse additional demos", async () => {
    mocks.profile.mockResolvedValue({ user: { is_platform_owner: true } });
    mocks.today.mockResolvedValue({ dailyWorkout: squatWorkout });
    render(<CoachHubClient openWorkout />);

    const preview = await screen.findByRole("button", { name: "Exercise library" });
    expect(await screen.findByText("Original Ascend exercise visual")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
    fireEvent.click(preview);
    expect(screen.getAllByRole("option")).toHaveLength(206);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search exercises" }), { target: { value: "romanian deadlift" } });
    expect(screen.getByRole("option", { name: "Dumbbell Romanian Deadlift" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search exercises" }), { target: { value: "front squat" } });
    expect(screen.getByRole("option", { name: "Barbell Front Squat" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Dumbbell Front Squat" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search exercises" }), { target: { value: "hex bar" } });
    expect(screen.getByRole("option", { name: "Trap-Bar Deadlift" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Conventional Barbell Deadlift" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search exercises" }), { target: { value: "stairmill" } });
    expect(screen.getByRole("option", { name: "Stair Climber" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search exercises" }), { target: { value: "face pull" } });
    expect(screen.getByRole("option", { name: "Cable Face Pull" })).toBeInTheDocument();
    const previewRegion = screen.getByRole("region", { name: "Exercise library" });
    expect(within(previewRegion).queryByRole("option", { name: "Bodyweight Squat" })).not.toBeInTheDocument();
    fireEvent.change(within(previewRegion).getByRole("combobox", { name: "Exercise" }), { target: { value: "cable-face-pull" } });
    expect(within(previewRegion).getByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("shows an Ascend still and a separate 3D demo when the owner opens an exercise alias", async () => {
    mocks.profile.mockResolvedValue({ user: { is_platform_owner: true } });
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily,
      workout: { ...daily.workout, experienceVersion: 2, exercises: [{ name: "Incline Dumbbell Press", sets: 2, reps: "8" }] }
    } });
    render(<CoachHubClient openWorkout />);

    const pilot = await screen.findByRole("region", { name: "Exercise library" });
    expect(await screen.findByText("Original Ascend exercise visual")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
    fireEvent.click(within(pilot).getByRole("button", { name: "Exercise library" }));
    fireEvent.change(within(pilot).getByRole("searchbox", { name: "Search exercises" }), { target: { value: "chin ups" } });
    const options = within(pilot).getByRole("combobox", { name: "Exercise" });
    expect(within(options).getByRole("option", { name: "Chin-Up" })).toBeInTheDocument();
    fireEvent.change(options, { target: { value: "chin-up" } });
    expect(within(pilot).getByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
  });

  it("does not show a pilot card for a new exercise in a member workout", async () => {
    mocks.visuals = true;
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily,
      workout: { ...daily.workout, experienceVersion: 2, exercises: [{ name: "Chin-Up", sets: 2, reps: "8" }] }
    } });
    render(<CoachHubClient openWorkout />);

    await screen.findByRole("button", { name: "Mark complete: Chin-Up" });
    expect(screen.queryByRole("button", { name: "Exercise library" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Watch in 3D" })).not.toBeInTheDocument();
    expect(screen.queryByText("TalktoFit exercise illustration")).not.toBeInTheDocument();
  });

  it("keeps a member with illustration access on the existing workout card", async () => {
    mocks.visuals = true;
    mocks.today.mockResolvedValue({ dailyWorkout: squatWorkout });
    render(<CoachHubClient openWorkout />);

    expect(await screen.findByText("Original Ascend exercise visual")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Watch in 3D" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Exercise library" })).not.toBeInTheDocument();
  });

  it("adds a matched machine demo to an older workout without replacing illustrations for broader labels", async () => {
    mocks.profile.mockResolvedValue({ user: { is_platform_owner: true } });
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily,
      workout: { ...daily.workout, exercises: [{ name: "Leg Extension", sets: 2, reps: "8" }, { name: "Leg Press", sets: 2, reps: "10" }] }
    } });
    render(<CoachHubClient openWorkout />);

    await screen.findByRole("button", { name: "Exercise library" });
    expect(await screen.findByRole("button", { name: "Watch in 3D" })).toBeInTheDocument();
    const legPress = screen.getAllByRole("button", { name: /Leg Press/ }).find(button => button.hasAttribute("aria-expanded"))!;
    fireEvent.click(legPress);
    expect(screen.queryByRole("button", { name: "Watch in 3D" })).not.toBeInTheDocument();
  });
});

describe("adaptive Zoe member pilot", () => {
  it("builds a four-day goal-based programme and saves actual performance in the standard workout flow", async () => {
    mocks.ios = false;
    mocks.programmeEnabled = true;
    const setup = { location: "gym", timeAvailable: "45", goal: "strength", equipment: "Full Gym" } as const;
    const programme: BeginnerProgrammeSummary = {
      ...routine, lastSetup: setup, adaptive: {
        week: 2, totalWeeks: 4, sessionsPerWeek: 4, nextSession: "Upper A", goal: "strength", finished: false,
        sessions: ["Upper A", "Lower A", "Upper B", "Lower B"].map(title => ({ title, minutes: 30, exercises: ["Machine Chest Press"] })),
        comparisons: []
      }
    };
    const workout: DailyWorkout = {
      ...routineDaily, request: setup,
      workout: { ...routineDaily.workout, title: "Upper A", exercises: [{ name: "Machine Chest Press", sets: 2, reps: "9" }],
        beginnerProgramme: { ...routineDaily.workout.beginnerProgramme!, adaptive: {
          week: 2, targets: [{ exercise: "Machine Chest Press", lastLogged: "2 sets · 8, 8 reps · 25 kg", reason: "Try one more rep." }]
        } }
      }
    };
    mocks.programme.mockResolvedValue({ available: true, adaptiveAvailable: true, programme: null });
    mocks.updateProgramme.mockResolvedValue({ available: true, adaptiveAvailable: true, programme });
    mocks.generate.mockResolvedValue({ workout: workout.workout, dailyWorkout: workout });
    mocks.save.mockResolvedValue({ burnLog: { id: "burn-id", metadata: {}, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Upper A", durationMinutes: 30, workoutType: "Strength", difficulty: "Moderate", estimatedCaloriesBurned: 120,
        caloriesLabel: "Estimated", coachMessage: "Saved", momentumEarned: 1 }, debrief: null });
    render(<CoachHubClient />);
    fireEvent.change(await screen.findByLabelText("Training goal"), { target: { value: "strength" } });
    expect(screen.queryByLabelText("Include exercises from the expanded library")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Gym visits per week")).toHaveValue("4");
    fireEvent.click(screen.getByRole("button", { name: "Build my programme" }));
    await waitFor(() => expect(mocks.updateProgramme).toHaveBeenCalledWith("start", expect.objectContaining({ goal: "strength", sessionsPerWeek: 4 })));
    fireEvent.click(await screen.findByRole("button", { name: "Start next workout" }));
    expect(await screen.findByText(/Last time.*25 kg/)).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledWith({ ...setup, programmeMode: "routine" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Machine Chest Press" }));
    fireEvent.click(screen.getByRole("button", { name: /Add your actual reps or weight/ }));
    fireEvent.change(screen.getByLabelText("Machine Chest Press sets done"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Machine Chest Press reps done"), { target: { value: "9, 9" } });
    fireEvent.change(screen.getByLabelText("Machine Chest Press weight"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "About right" }));
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      effortRating: "about_right", observedExercises: [{ exerciseIndex: 0, sets: 2, reps: "9, 9", load: 25, loadUnit: "kg" }]
    })));
  });
});

describe("owner-only beginner routine pilot", () => {
  beforeEach(() => {
    mocks.ios = false;
    mocks.programmeEnabled = true;
    mocks.programme.mockResolvedValue({ available: true, programme: routine });
    mocks.updateProgramme.mockImplementation(async (action: string) => ({ available: true,
      programme: { ...routine, status: action === "pause" ? "paused" : action === "leave" ? "ended" : "active" }
    }));
  });

  it("does not add routine UI or programme requests for ordinary accounts", async () => {
    mocks.programmeEnabled = false;
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByRole("button", { name: "Home" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Your Zoe routine")).not.toBeInTheDocument();
    expect(screen.queryByText("Keep building with Zoe")).not.toBeInTheDocument();
    expect(mocks.programme).not.toHaveBeenCalled();
    expect(mocks.updateProgramme).not.toHaveBeenCalled();
    expect(mocks.today).not.toHaveBeenCalled();
  });

  it("starts the optional routine without replacing an existing workout or generating AI", async () => {
    mocks.programme.mockResolvedValue({ available: true, programme: null });
    const page = render(<CoachHubClient />);
    await screen.findByRole("button", { name: "Start my routine" });
    await chooseWorkout();
    await screen.findByRole("heading", { name: "Home mobility" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Gentle walk" }));
    expect(mocks.generate).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Start my routine" }));
    await waitFor(() => expect(mocks.updateProgramme).toHaveBeenCalledWith("start"));
    expect(await screen.findByText(/Finish or dismiss your current workout/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Continue workout" }));
    expect(await screen.findByRole("button", { name: "Keep current workout" })).toBeInTheDocument();
    expect(screen.getByText("1/1 exercises checked")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep current workout" }));
    expect(screen.getByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark incomplete: Gentle walk" })).toBeInTheDocument();
    expect(mocks.today).not.toHaveBeenCalled();
    expect(mocks.generate).toHaveBeenCalledOnce();
    page.unmount();
  });

  it("reuses the previous setup and generates the next session only after an explicit tap", async () => {
    mocks.generate.mockResolvedValue({ workout: routineDaily.workout, dailyWorkout: routineDaily });
    render(<CoachHubClient openWorkout />);
    const generateNext = await screen.findByRole("button", { name: "Generate next workout" });
    expect(screen.queryByRole("button", { name: "Home" })).not.toBeInTheDocument();
    expect(mocks.today).toHaveBeenCalledOnce();
    expect(mocks.generate).not.toHaveBeenCalled();
    fireEvent.click(generateNext);
    await screen.findByRole("heading", { name: "Foundation A" });
    expect(mocks.generate).toHaveBeenCalledWith({ ...daily.request, programmeMode: "routine" });
  });

  it.each(["completed", "dismissed"] as const)("explains the next-day availability of a %s routine without offering generation", async (outcome) => {
    mocks.today.mockResolvedValue({ dailyWorkout: { ...routineDaily,
      completed: outcome === "completed", dismissed: outcome === "dismissed"
    } });
    render(<CoachHubClient openWorkout />);
    expect(await screen.findByText("Next routine session available tomorrow. Your routine keeps its place.")).toBeInTheDocument();
    expect(screen.getByText(/Your next routine session is available tomorrow; your progress is saved/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Today's workout" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate next workout" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Routine options" }));
    expect(screen.queryByRole("button", { name: "Change today's setup" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One-off workout" })).toBeInTheDocument();
    expect(mocks.generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Today's workout" }));
    await waitFor(() => expect(mocks.today).toHaveBeenCalledTimes(2));
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("pauses and resumes without discarding checked progress or calling AI", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: routineDaily });
    render(<CoachHubClient openWorkout />);
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Wall Push-Up" }));
    fireEvent.click(screen.getByRole("button", { name: "Routine options" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause routine" }));
    expect(await screen.findByText("Routine paused · Your place is saved")).toBeInTheDocument();
    expect(screen.getByText("1/1 exercises checked")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Routine options" }));
    fireEvent.click(screen.getByRole("button", { name: "Resume routine" }));
    await waitFor(() => expect(mocks.updateProgramme).toHaveBeenLastCalledWith("resume"));
    expect(screen.getByText("1/1 exercises checked")).toBeInTheDocument();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("protects unfinished progress before a one-off workout or setup change", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: routineDaily });
    render(<CoachHubClient openWorkout />);
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Wall Push-Up" }));
    fireEvent.click(screen.getByRole("button", { name: "Routine options" }));
    fireEvent.click(screen.getByRole("button", { name: "One-off workout" }));
    expect(await screen.findByText(/Finish or dismiss the current workout before changing/)).toBeInTheDocument();
    expect(screen.getByText("1/1 exercises checked")).toBeInTheDocument();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("uses the server session key for web swaps and disables local plan regeneration", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: routineDaily });
    mocks.swap.mockResolvedValue({ dailyWorkout: { ...routineDaily, workout: { ...routineDaily.workout,
      exercises: [{ name: "Incline Push-Up", sets: 2, reps: "8" }]
    } } });
    render(<CoachHubClient openWorkout />);
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Swap exercise" }));
    await screen.findByText("Incline Push-Up");
    expect(mocks.swap).toHaveBeenCalledWith("routine-session-key", 0);
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    expect(screen.queryByRole("button", { name: "Refresh exercises" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss workout" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard workout" }));
    await waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith("routine-session-key"));
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("keeps one-off generation separate from routine progression", async () => {
    render(<CoachHubClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Routine options" }));
    fireEvent.click(screen.getByRole("button", { name: "One-off workout" }));
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    fireEvent.click(screen.getByRole("button", { name: "20 minutes" }));
    fireEvent.click(screen.getByRole("button", { name: "Mobility" }));
    expect(mocks.generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Bodyweight" }));
    await screen.findByRole("heading", { name: "Home mobility" });
    expect(mocks.generate).toHaveBeenCalledWith({ ...daily.request, programmeMode: "one_off" });
    expect(mocks.updateProgramme).not.toHaveBeenCalled();
  });

  it("saves effort with the programme session and refreshes progress without generating the next workout", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: routineDaily });
    mocks.save.mockResolvedValue({
      burnLog: { id: "routine-burn", metadata: { caloriesBurned: 30 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Foundation A", durationMinutes: 20, workoutType: "Strength", difficulty: "Easy",
        estimatedCaloriesBurned: 30, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient openWorkout />);
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Wall Push-Up" }));
    fireEvent.click(screen.getByRole("button", { name: "About right" }));
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      workoutCompletionKey: "routine-session-key", effortRating: "about_right", completedExerciseIndexes: [0]
    })));
    await waitFor(() => expect(mocks.programme).toHaveBeenCalledTimes(2));
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("fails closed if the eligibility flag is present but programme access fails", async () => {
    mocks.programme.mockRejectedValue(new Error("Unavailable"));
    render(<CoachHubClient openWorkout />);
    expect(await screen.findByRole("button", { name: "Home" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Your Zoe routine")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start my routine" })).not.toBeInTheDocument();
    expect(mocks.today).not.toHaveBeenCalled();
  });

  it("keeps a saved routine session completable after the pilot flag is disabled", async () => {
    mocks.programmeEnabled = false;
    writeWorkoutSessionDraft("member-one", {
      workoutCompletionKey: routineDaily.workoutCompletionKey, workout: routineDaily.workout,
      answers: routineDaily.request, checkedExerciseIndexes: [0], observedExercises: {},
      effortRating: "about_right", actualWorkoutMinutes: "15", showWorkoutDetails: false,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    });
    mocks.save.mockResolvedValue({
      burnLog: { id: "routine-burn", metadata: { caloriesBurned: 30 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Foundation A", durationMinutes: 15, workoutType: "Strength", difficulty: "Easy",
        estimatedCaloriesBurned: 30, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient />);
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      workoutCompletionKey: "routine-session-key", completedExerciseIndexes: [0], effortRating: "about_right", actualDurationMinutes: 15
    })));
    expect(mocks.programme).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your Zoe routine")).not.toBeInTheDocument();
  });

  it("uses a returned routine server key after rollback even without a local draft", async () => {
    mocks.programmeEnabled = false;
    mocks.generate.mockResolvedValue({ workout: routineDaily.workout, dailyWorkout: routineDaily });
    mocks.save.mockResolvedValue({
      burnLog: { id: "routine-burn", metadata: { caloriesBurned: 30 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Foundation A", durationMinutes: 15, workoutType: "Strength", difficulty: "Easy",
        estimatedCaloriesBurned: 30, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByRole("heading", { name: "Foundation A" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Wall Push-Up" }));
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      workoutCompletionKey: "routine-session-key", completedExerciseIndexes: [0]
    })));
    expect(mocks.programme).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your Zoe routine")).not.toBeInTheDocument();
  });
});
afterEach(cleanup);

async function chooseWorkout() {
  fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
  fireEvent.click(await screen.findByRole("button", { name: "Home" }));
  fireEvent.click(screen.getByRole("button", { name: "20 minutes" }));
  fireEvent.click(screen.getByRole("button", { name: "Mobility" }));
  fireEvent.click(screen.getByRole("button", { name: "Bodyweight" }));
}
describe("iPhone daily workout builder", () => {
  it("opens the workout planner directly from the Today screen card", async () => {
    render(<CoachHubClient openWorkout />);
    await waitFor(() => expect(mocks.today).toHaveBeenCalledOnce());
    expect(await screen.findByRole("button", { name: "Home" })).toBeInTheDocument();
  });

  it("shows precise equipment choices only when the V2 planner is enabled for this account", async () => {
    const page = render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Hotel" }));
    fireEvent.click(screen.getByRole("button", { name: "20 minutes" }));
    fireEvent.click(screen.getByRole("button", { name: "Mobility" }));
    expect(screen.getByRole("button", { name: "Resistance Bands" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Long Resistance Band" })).not.toBeInTheDocument();
    page.unmount();

    mocks.workoutV2 = true;
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Hotel Room" }));
    fireEvent.click(screen.getByRole("button", { name: "20 minutes" }));
    fireEvent.click(screen.getByRole("button", { name: "Mobility" }));
    expect(screen.getByRole("button", { name: "Long Resistance Band" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resistance Bands" })).not.toBeInTheDocument();
  });
  it("names the limited gym choice for the equipment Zoe can actually prescribe", async () => {
    mocks.workoutV2 = true;
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Gym" }));
    fireEvent.click(screen.getByRole("button", { name: "30 minutes" }));
    fireEvent.click(screen.getByRole("button", { name: "Strength" }));
    expect(screen.getByRole("button", { name: "Dumbbells at Gym" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Limited Gym" })).not.toBeInTheDocument();
  });
  it("creates one daily workout then reopens it from the server without regenerating", async () => {
    const page = render(<CoachHubClient />);
    await chooseWorkout();
    expect(await screen.findByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(screen.getByText(/1 free workout per day/)).toBeInTheDocument();
    expect(screen.getByText("Workout ready")).toBeVisible();
    expect(mocks.feedback).toHaveBeenLastCalledWith("success");
    expect(mocks.generate).toHaveBeenCalledOnce();
    page.unmount();
    mocks.today.mockResolvedValue({ dailyWorkout: daily });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Regenerate" })).not.toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
  });
  it("discards an untouched owner workout without creating another AI plan", async () => {
    mocks.ios = false;
    const key = "55555555-5555-4555-8555-555555555555";
    mocks.generate.mockResolvedValue({ workout: { ...daily.workout, experienceVersion: 2, planCompletionKey: key } });
    render(<CoachHubClient />);
    await chooseWorkout();
    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toContain(key));
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss workout" }));
    expect(screen.getByText("This plan will not count as a completed workout.", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard workout" }));
    await waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith(key));
    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toBeNull());
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByRole("button", { name: "Home" })).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
  });
  it("keeps a dismissed free workout dismissed after reopening without using another generation", async () => {
    const page = render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByRole("heading", { name: "Home mobility" });
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss workout" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard workout" }));
    await waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith("saved-server-key"));
    expect(await screen.findByText(/Today's workout was dismissed/)).toBeInTheDocument();
    page.unmount();
    mocks.today.mockResolvedValue({ dailyWorkout: { ...daily, dismissed: true } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    await waitFor(() => expect(mocks.today).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("heading", { name: "Home mobility" })).not.toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("offers to save checked exercises before discarding a partial workout", async () => {
    mocks.ios = false;
    mocks.generate.mockResolvedValue({ workout: { ...daily.workout, experienceVersion: 2,
      planCompletionKey: "55555555-5555-4555-8555-555555555555", exercises: [
      { name: "Bodyweight Squat", sets: 2, reps: "8" }, { name: "Dumbbell Row", sets: 2, reps: "8" }
    ] } });
    mocks.save.mockResolvedValue({ burnLog: { id: "burn-id", metadata: {}, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Home mobility", durationMinutes: 8, workoutType: "Mobility", difficulty: "Easy", estimatedCaloriesBurned: 20, caloriesLabel: "Estimated", coachMessage: "Saved", momentumEarned: 1 }, debrief: null });
    render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByRole("button", { name: "Mark complete: Dumbbell Row" });
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Dumbbell Row" }));
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss workout" }));
    expect(screen.getByRole("button", { name: "Discard checked progress" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Save what I did" })[0]);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ completedExerciseIndexes: [1] })));
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });
  it("restores an interrupted workout with completed movements and feedback", async () => {
    const resumableDaily: DailyWorkout = { ...daily, workout: {
      ...daily.workout,
      experienceVersion: 2,
      exercises: [
        { name: "Bodyweight Squat", sets: 2, reps: "10" },
        { name: "Dumbbell Row", sets: 2, reps: "10" },
        { name: "Glute Bridge", sets: 2, reps: "12" }
      ]
    } };
    mocks.generate.mockResolvedValue({ workout: resumableDaily.workout, dailyWorkout: resumableDaily });

    const firstVisit = render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByText("Bodyweight Squat");
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Bodyweight Squat" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Dumbbell Row" }));
    fireEvent.change(screen.getByLabelText("Minutes actually spent"), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "About right" }));
    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toContain("Bodyweight Squat"));
    firstVisit.unmount();

    render(<CoachHubClient />);
    expect(await screen.findByText(/Welcome back\. Your workout progress was saved/)).toBeInTheDocument();
    expect(screen.getByText("2/3 exercises checked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark incomplete: Bodyweight Squat" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark incomplete: Dumbbell Row" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark complete: Glute Bridge" })).toBeInTheDocument();
    expect(screen.getByLabelText("Minutes actually spent")).toHaveValue("18");
    expect(screen.getByRole("button", { name: "About right" })).toHaveAttribute("aria-pressed", "true");
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.today).toHaveBeenCalledOnce();
  });
  it("does not overwrite a workout started while account recovery is still loading", async () => {
    const oldWorkout = { ...daily.workout, title: "Old interrupted workout" };
    writeWorkoutSessionDraft("member-one", {
      workoutCompletionKey: "old-plan",
      workout: oldWorkout,
      answers: daily.request,
      checkedExerciseIndexes: [0],
      observedExercises: {},
      effortRating: null,
      actualWorkoutMinutes: "",
      showWorkoutDetails: false,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    });
    let finishRecovery!: () => void;
    mocks.persistence.mockImplementationOnce(() => new Promise<void>((resolve) => { finishRecovery = resolve; }));
    const newDaily = { ...daily, workout: { ...daily.workout, title: "New workout" } };
    mocks.generate.mockResolvedValue({ workout: newDaily.workout, dailyWorkout: newDaily });

    render(<CoachHubClient />);
    await chooseWorkout();
    expect(await screen.findByRole("heading", { name: "New workout" })).toBeInTheDocument();
    finishRecovery();

    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toContain("New workout"));
    expect(screen.queryByRole("heading", { name: "Old interrupted workout" })).not.toBeInTheDocument();
  });
  it("keeps completed server workouts read-only after reopening", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: { ...daily, completed: true } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("This workout is already saved in your activity log.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark incomplete: Gentle walk" })).toBeDisabled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("keeps a failed Zoe prompt available for retry", async () => {
    mocks.send.mockRejectedValueOnce(new Error("Offline"));
    render(<CoachHubClient />);
    const input = screen.getByPlaceholderText("Ask Coach Zoe");
    fireEvent.change(input, { target: { value: "Suggest a recovery session" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByText("Offline");
    expect(input).toHaveValue("Suggest a recovery session");
  });
  it("allows retry after a generation failure", async () => {
    mocks.generate.mockRejectedValueOnce(new Error("Zoe is busy. Please retry."));
    render(<CoachHubClient />);
    await chooseWorkout();
    expect(await screen.findByText("Zoe is busy. Please retry.")).toBeInTheDocument();
    expect(mocks.feedback).not.toHaveBeenCalledWith("success");
    fireEvent.click(screen.getByRole("button", { name: "Bodyweight" }));
    expect(await screen.findByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledTimes(2);
    expect(mocks.feedback).toHaveBeenCalledWith("success");
  });
  it("does not open a new planner if loading today's workout fails", async () => {
    mocks.today.mockRejectedValueOnce(new Error("Connection unavailable"));
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("Connection unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Home" })).not.toBeInTheDocument();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("keeps regeneration available on web and Android", async () => {
    mocks.ios = false;
    render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByRole("heading", { name: "Home mobility" });
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Regenerate" })).toBeInTheDocument());
    expect(mocks.today).not.toHaveBeenCalled();
    expect(screen.queryByText(/1 free workout per day/)).not.toBeInTheDocument();
  });
  it("opens a historical mixed workout with one visual and unchanged text-only exercise", async () => {
    mocks.visuals = true;
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily, workout: { ...daily.workout, exercises: [
        { name: "Glute Bridge", sets: 3, reps: "12", note: "Original saved note" },
        { name: "Goblet Squat", sets: 2, reps: "10", note: "Use a dumbbell" }
      ] }
    } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("Original Ascend exercise visual")).toBeInTheDocument();
    expect(screen.getByText("Original saved note")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Goblet Squat/ }).find(button => button.hasAttribute("aria-expanded"))!);
    expect(screen.getByText("Use a dumbbell")).toBeInTheDocument();
    expect(screen.queryByText("Original Ascend exercise visual")).not.toBeInTheDocument();
  });
  it("keeps exercise visuals hidden for accounts outside the pilot", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily, workout: { ...daily.workout, exercises: [{ name: "Glute Bridge", sets: 3, reps: "12" }] }
    } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByRole("heading", { name: "Home mobility" })).toBeInTheDocument();
    expect(screen.queryByText("Original Ascend exercise visual")).not.toBeInTheDocument();
  });
  it("shows pictures and full instructions for an older saved V2 workout even without the visual pilot", async () => {
    mocks.visuals = false;
    mocks.today.mockResolvedValue({ dailyWorkout: {
      ...daily, workout: { ...daily.workout, experienceVersion: 2, exercises: [
        { name: "Leg Press", sets: 2, reps: "10-12", note: "Do not lock your knees." },
        { name: "Dumbbell Row", sets: 2, reps: "8-12 each side" }
      ] }
    } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("Illustrated variation: 45-Degree Leg Press")).toBeInTheDocument();
    expect(screen.getByText(/Sit in the sled with feet on the platform/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Dumbbell Row/ }).find(button => button.hasAttribute("aria-expanded"))!);
    expect(screen.getByText("Illustrated variation: Single-Arm Dumbbell Row")).toBeInTheDocument();
    expect(screen.getByText(/Pull one dumbbell toward your hip/)).toBeInTheDocument();
  });
  it("shows the V2 roadmap and saves an iPhone swap without generating again", async () => {
    const v2Daily: DailyWorkout = { ...daily, workout: {
      ...daily.workout, experienceVersion: 2, whyToday: "Your last session was lower body.",
      sessionRoadmap: [{ step: "Today", focus: "Upper body" }, { step: "Next", focus: "Lower body" }, { step: "Then", focus: "Recovery" }],
      exercises: [{ name: "Wall Push-Up", sets: 2, reps: "10", alternatives: [{ name: "Incline Push-Up", sets: 2, reps: "8" }] }]
    } };
    mocks.today.mockResolvedValue({ dailyWorkout: v2Daily });
    mocks.swap.mockResolvedValue({ dailyWorkout: { ...v2Daily, workout: { ...v2Daily.workout, exercises: [{ name: "Incline Push-Up", sets: 2, reps: "8", alternatives: [{ name: "Wall Push-Up", sets: 2, reps: "10" }] }] } } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("Your last session was lower body.")).toBeInTheDocument();
    expect(screen.getByLabelText("Training roadmap")).toHaveTextContent("Upper body");
    fireEvent.click(screen.getByRole("button", { name: "Swap exercise" }));
    expect(await screen.findByText("Incline Push-Up")).toBeInTheDocument();
    expect(mocks.swap).toHaveBeenCalledWith("saved-server-key", 0);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("refreshes V2 exercises locally on web without another Gemini request", async () => {
    mocks.ios = false;
    mocks.generate.mockResolvedValue({ workout: { ...daily.workout, experienceVersion: 2, exercises: [{
      name: "Wall Push-Up", sets: 2, reps: "10", alternatives: [{ name: "Incline Push-Up", sets: 2, reps: "8" }]
    }] } });
    render(<CoachHubClient />);
    await chooseWorkout();
    expect(await screen.findByText("Wall Push-Up")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh exercises" }));
    expect(await screen.findByText("Incline Push-Up")).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
  });
  it("reopens a partial daily workout with only the movements actually completed checked", async () => {
    mocks.today.mockResolvedValue({ dailyWorkout: { ...daily, completed: true, completedExerciseIndexes: [1], workout: {
      ...daily.workout, experienceVersion: 2, exercises: [
        { name: "Bodyweight Squat", sets: 2, reps: "10" }, { name: "Dumbbell Row", sets: 2, reps: "10" }
      ]
    } } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    expect(await screen.findByText("1/2 exercises checked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark complete: Bodyweight Squat" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mark incomplete: Dumbbell Row" })).toBeDisabled();
  });
  it("does not choose the same alternative for two refreshed exercises", async () => {
    mocks.ios = false;
    mocks.generate.mockResolvedValue({ workout: { ...daily.workout, experienceVersion: 2, exercises: [
      { name: "First move", sets: 2, reps: "10", alternatives: [{ name: "Shared move", sets: 2, reps: "10" }] },
      { name: "Second move", sets: 2, reps: "10", alternatives: [
        { name: "Shared move", sets: 2, reps: "10" }, { name: "Distinct move", sets: 2, reps: "10" }
      ] }
    ] } });
    render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByText("First move");
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh exercises" }));
    expect(await screen.findByText("Shared move")).toBeInTheDocument();
    expect(screen.getByText("Distinct move")).toBeInTheDocument();
    expect(mocks.generate).toHaveBeenCalledOnce();
  });
  it("lets the owner optionally log actuals with the same Zoe workout key", async () => {
    mocks.ios = false;
    mocks.workoutV2 = true;
    mocks.pilot = true;
    mocks.generate.mockResolvedValue({ workout: {
      ...daily.workout, experienceVersion: 2, planCompletionKey: "55555555-5555-4555-8555-555555555555",
      exercises: [{ name: "Dumbbell Row", sets: 2, reps: "8-12" }]
    } });
    mocks.save.mockResolvedValue({
      burnLog: { id: "burn-id", metadata: { caloriesBurned: 120 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Home mobility", durationMinutes: 20, workoutType: "Strength", difficulty: "Moderate", estimatedCaloriesBurned: 120, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient />);
    await chooseWorkout();
    expect(await screen.findByText("Dumbbell Row")).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toContain("Dumbbell Row"));
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Dumbbell Row" }));
    fireEvent.click(screen.getByRole("button", { name: /Add your actual reps or weight/ }));
    fireEvent.change(screen.getByLabelText("Dumbbell Row sets done"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Dumbbell Row reps done"), { target: { value: "10, 9" } });
    fireEvent.change(screen.getByLabelText("Dumbbell Row weight"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      workoutCompletionKey: "55555555-5555-4555-8555-555555555555",
      observedExercises: [{ exerciseIndex: 0, sets: 2, reps: "10, 9", load: 25, loadUnit: "kg" }]
    })));
    await waitFor(() => expect(window.localStorage.getItem("ascend:zoe-workout-session:v1:member-one")).toBeNull());
  });

  it("lets an owner save an honest partial workout without checking every exercise", async () => {
    mocks.ios = false;
    mocks.workoutV2 = true;
    mocks.pilot = true;
    mocks.generate.mockResolvedValue({ workout: {
      ...daily.workout, experienceVersion: 2, planCompletionKey: "55555555-5555-4555-8555-555555555555",
      exercises: [{ name: "Bodyweight Squat", sets: 2, reps: "8-12" }, { name: "Dumbbell Row", sets: 2, reps: "8-12" }]
    } });
    mocks.save.mockResolvedValue({
      burnLog: { id: "burn-id", metadata: { caloriesBurned: 50 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Home mobility", durationMinutes: 12, workoutType: "Strength", difficulty: "Moderate",
        estimatedCaloriesBurned: 50, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient />);
    await chooseWorkout();
    await screen.findByText("Bodyweight Squat");
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Dumbbell Row" }));
    expect(screen.getByRole("button", { name: "Save what I did" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Minutes actually spent"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save what I did" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      completedExerciseIndexes: [1], actualDurationMinutes: 12
    })));
  });

  it("records seconds for a short bar hold instead of asking for minutes", async () => {
    mocks.workoutV2 = true;
    mocks.pilot = true;
    mocks.today.mockResolvedValue({ dailyWorkout: { ...daily, workout: {
      ...daily.workout, experienceVersion: 2,
      exercises: [{ name: "Short Bar Hang", duration: "5-10 sec", note: "Keep your feet grounded if possible." }]
    } } });
    mocks.save.mockResolvedValue({
      burnLog: { id: "burn-id", metadata: { caloriesBurned: 30 }, created_at: new Date().toISOString() },
      summary: { workoutTitle: "Home mobility", durationMinutes: 8, workoutType: "Strength", difficulty: "Easy",
        estimatedCaloriesBurned: 30, caloriesLabel: "Estimated Calories Burned", coachMessage: "Saved", momentumEarned: 8 },
      debrief: null
    });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    await screen.findByText("Short Bar Hang");
    fireEvent.click(screen.getByRole("button", { name: "Mark complete: Short Bar Hang" }));
    fireEvent.click(screen.getByRole("button", { name: /Add your actual reps or weight/ }));
    expect(screen.queryByLabelText("Short Bar Hang minutes done")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Short Bar Hang seconds done"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Complete & Save Workout" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      observedExercises: [{ exerciseIndex: 0, durationSeconds: 12 }]
    })));
    expect(await screen.findByText("Workout saved · Move updated")).toBeVisible();
    expect(mocks.feedback).toHaveBeenLastCalledWith("success");
  });

  it("offers a real swap when a member cannot use the outdoor bar", async () => {
    mocks.workoutV2 = true;
    const barWorkout = { ...daily, workout: {
      ...daily.workout, experienceVersion: 2, exercises: [
        { name: "Bodyweight Squat", sets: 2, reps: "10" },
        { name: "Short Bar Hang", duration: "5-10 sec", alternatives: [
          { name: "Standing Upper-Back Squeeze", sets: 2, reps: "8-12", note: "Light shoulder-blade movement, not a resisted row." }
        ] }
      ]
    } };
    mocks.today.mockResolvedValue({ dailyWorkout: barWorkout });
    mocks.swap.mockResolvedValue({ dailyWorkout: { ...barWorkout, workout: { ...barWorkout.workout, exercises: [
      barWorkout.workout.exercises[0], { name: "Standing Upper-Back Squeeze", sets: 2, reps: "8-12", alternatives: [
        { name: "Short Bar Hang", duration: "5-10 sec" }
      ] }
    ] } } });
    render(<CoachHubClient />);
    fireEvent.click(screen.getByRole("button", { name: "Generate Today's Workout" }));
    await screen.findByText("Short Bar Hang");
    expect(screen.queryByRole("button", { name: "Skip this move" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Swap exercise" }));
    expect(await screen.findByText("Standing Upper-Back Squeeze")).toBeInTheDocument();
    expect(mocks.swap).toHaveBeenCalledWith("saved-server-key", 1);
  });
});
