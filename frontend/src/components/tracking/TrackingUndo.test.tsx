import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BurnLogClient } from "./BurnLogClient";
import { WeightLogClient } from "./WeightLogClient";

const api = vi.hoisted(() => ({
  getWeightLogs: vi.fn(), saveWeightLog: vi.fn(), deleteWeightLog: vi.fn(),
  getBurnLogs: vi.fn(), saveBurnLog: vi.fn(), deleteBurnLog: vi.fn(),
  getMe: vi.fn(), getMySubscription: vi.fn(), getTrainingActivities: vi.fn(),
  forgetDashboardRecord: vi.fn(), rememberDashboardRecord: vi.fn(), iosFeedback: vi.fn()
}));
vi.mock("@/lib/ascendApi", () => api);
vi.mock("@/lib/dataSync", () => api);
vi.mock("@/lib/iosFeedback", () => api);
vi.mock("@/lib/appEdition", () => ({ useIosApp: () => true, isIosApp: () => true, isIosFreeEdition: () => true }));
vi.mock("@/lib/installAscend", () => ({ markInstallEligible: vi.fn() }));
vi.mock("@/lib/trainerHomeworkFlag", () => ({ trainerHomeworkEnabled: () => false }));
vi.mock("@/lib/trainerSessionFlag", () => ({ trainerSessionCaptureEnabled: () => false }));
vi.mock("@/lib/workoutCaptureFlag", () => ({ workoutCaptureEnabled: () => false }));
vi.mock("@/components/BackButton", () => ({ BackButton: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  api.getMe.mockResolvedValue({ user: { starting_weight_kg: 75 }, roles: [] });
  api.getWeightLogs.mockResolvedValue({ weightLogs: [] });
  api.getMySubscription.mockResolvedValue({ subscription: { plan: "free" } });
  api.getBurnLogs.mockResolvedValue({ burnLogs: [] });
  api.saveBurnLog.mockResolvedValue({
    burnLog: { id: "walk", created_at: new Date().toISOString(), metadata: { activityType: "Walking", caloriesBurned: 80 } }
  });
});
afterEach(cleanup);

it("undoes a weigh-in by ID and restores the starting weight if no older logs remain", async () => {
  api.saveWeightLog.mockResolvedValue({ weightLog: { id: "new", weight_kg: "74", logged_at: new Date().toISOString() } });
  render(<WeightLogClient />);
  const weight = await screen.findByDisplayValue("75.0");
  fireEvent.change(weight, { target: { value: "74" } });
  fireEvent.click(screen.getByRole("button", { name: "Save weight" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Weigh-in undone.")).toBeVisible();
  expect(api.deleteWeightLog).toHaveBeenCalledWith("new");
  expect(api.forgetDashboardRecord).toHaveBeenCalledWith("weight", "new");
  expect(weight).toHaveValue("75.0");
});

async function logWalk() {
  const minutes = screen.getByLabelText("Minutes");
  await waitFor(() => expect(minutes).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "Walking" } });
  fireEvent.change(minutes, { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Save activity" }));
  expect(await screen.findByText("Move updated")).toBeVisible();
}

it("keeps a failed activity Undo available and removes the calories only after a successful retry", async () => {
  api.deleteBurnLog.mockRejectedValueOnce(new Error("Offline"));
  render(<BurnLogClient />);
  await logWalk();
  expect(api.iosFeedback).toHaveBeenCalledWith("success");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Offline");
  expect(api.forgetDashboardRecord).not.toHaveBeenCalled();
  expect(screen.queryByText("Move updated")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Activity undone.")).toBeVisible();
  expect(api.deleteBurnLog).toHaveBeenCalledWith("walk");
  expect(api.forgetDashboardRecord).toHaveBeenCalledWith("burn", "walk");
  expect(screen.getByText("0 kcal")).toBeVisible();
});

it("avoids a one-tap delete for a scheduled workout", async () => {
  render(<BurnLogClient scheduleId="44444444-4444-4444-8444-444444444444" />);
  await logWalk();
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

async function sportsForm(role = "client", platformOwner = false) {
  api.getMe.mockResolvedValue({ user: { is_platform_owner: platformOwner, training_3d_access: { week: true } }, roles: [role] });
  api.getTrainingActivities.mockResolvedValue({ activities: [
    { label: "Swimming · Breaststroke", aliases: ["breaststroke", "breast stroke"], swim: true, distance: true, category: "Water", muscles: ["quads"], caloriesPerMinute: 7 },
    { label: "Swimming · Freestyle", aliases: ["freestyle"], swim: true, distance: true, category: "Water", muscles: ["shoulders"], caloriesPerMinute: 7 },
    { label: "Running", aliases: ["ran"], distance: true, category: "Land", muscles: ["calves"], caloriesPerMinute: 10 },
    { label: "Boxing", aliases: ["boxed"], unit: "round", category: "Combat", muscles: ["shoulders"] },
  ] });
  render(<BurnLogClient />);
  const input = await screen.findByPlaceholderText("Swam 10 laps breaststroke");
  await waitFor(() => expect(input).toBeEnabled());
  return {
    type: (value: string) => fireEvent.change(input, { target: { value } }),
    save: screen.getByRole("button", { name: "Save activity" }),
  };
}

it("saves a typed stroke and laps in one tap without inheriting an earlier duration or estimating on the server", async () => {
  const { type, save } = await sportsForm();
  type("Ran 35 minutes");
  expect(screen.getByText("35 min · ≈ 350 kcal")).toBeVisible();
  type("I went swimming using breast stroke for 10 laps");
  expect(screen.getByText("Swimming · Breaststroke")).toBeVisible();
  expect(screen.getByText("10 laps")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Use activity details|Estimate with AI/ })).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(api.saveBurnLog).not.toHaveBeenCalled();
  fireEvent.click(save);
  await screen.findByText("Move updated");
  expect(api.saveBurnLog).toHaveBeenCalledTimes(1);
  expect(JSON.parse(JSON.stringify(api.saveBurnLog.mock.calls[0][0]))).toEqual({
    sports3D: true, activityType: "Swimming · Breaststroke", activityVolume: { value: 10, unit: "lap" }
  });
  expect(screen.queryByRole("button", { name: "Save activity" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Log another activity" }));
  expect(screen.getByRole("button", { name: "Save activity" })).toBeDisabled();
});

it("fills optional fields, keeps a manual correction and drops it when the sentence changes", async () => {
  const { type, save } = await sportsForm();
  type("I swam 10 laps breaststroke in 20 minutes");
  expect(screen.getByText("10 laps · 20 min · ≈ 140 kcal")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
  expect(screen.getByLabelText("Minutes")).toHaveValue("20");
  expect(screen.getByLabelText("Activity")).toHaveValue("Swimming · Breaststroke");
  expect(screen.getByLabelText("Laps or distance")).toHaveValue("10");
  expect(screen.getByLabelText("Unit")).toHaveValue("lap");
  fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "25" } });
  expect(screen.getByText("10 laps · 25 min · ≈ 175 kcal")).toBeVisible();
  type("I boxed 5 rounds");
  expect(screen.getByText("5 rounds")).toBeVisible();
  expect(screen.queryByText(/175 kcal/)).toBeNull();
  expect(screen.queryByLabelText("Minutes")).toBeNull();
  fireEvent.click(save);
  await screen.findByText("Move updated");
  expect(JSON.parse(JSON.stringify(api.saveBurnLog.mock.calls[0][0]))).toEqual({
    sports3D: true, activityType: "Boxing", activityVolume: { value: 5, unit: "round" }
  });
});

it("blocks stale saves on empty, mixed, unrecognized, incomplete and negated text", async () => {
  const { type, save } = await sportsForm();
  for (const next of ["", "Running", "Something else for 10 minutes", "I swam 5 laps freestyle and 5 laps breaststroke", "I never ran 30 minutes", "I ran and did strength training for 20 min"]) {
    type("Ran 3 km");
    expect(save).toBeEnabled();
    type(next);
    expect(save).toBeDisabled();
    expect(screen.queryByText("3 km")).toBeNull();
  }
  expect(api.saveBurnLog).not.toHaveBeenCalled();
});

it("keeps corrected details for a retry and saves one timed entry", async () => {
  api.saveBurnLog.mockRejectedValueOnce(new Error("Offline"));
  const { type, save } = await sportsForm();
  type("Ran 3 km in 20 minutes");
  fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
  fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "22" } });
  fireEvent.click(save);
  await screen.findByText("Offline");
  expect(screen.getByText("3 km · 22 min · ≈ 220 kcal")).toBeVisible();
  fireEvent.click(save);
  await screen.findByText("Move updated");
  expect(api.saveBurnLog).toHaveBeenLastCalledWith(expect.objectContaining({
    sports3D: true, activityType: "Running", activityVolume: { value: 3, unit: "km" }, durationMinutes: 22, caloriesBurned: 220,
  }));
});

it("keeps manual entry available if a name is unclear and clears stale details on reset", async () => {
  const { type, save } = await sportsForm();
  type("10 minutes outdoors");
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Enter manually" }));
  expect(screen.getByLabelText("Activity")).toHaveValue("");
  expect(screen.getByLabelText("Minutes")).toHaveValue("10");
  fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "Running" } });
  expect(screen.getByText("10 min · ≈ 100 kcal")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Clear activity" }));
  expect(save).toBeDisabled();
  expect(screen.queryByLabelText("Minutes")).toBeNull();
});

it.each([["client", false], ["trainer", false], ["admin", false], ["owner", false], ["owner", true]] as const)(
  "offers one-tap sports to %s (platform owner %s) without a paid plan", async (role, platformOwner) => {
    const { type, save } = await sportsForm(role, platformOwner);
    expect(api.getTrainingActivities).toHaveBeenCalledOnce();
    type("I boxed 5 rounds");
    expect(save).toBeEnabled();
    expect(screen.getByText("5 rounds")).toBeVisible();
    expect(api.saveBurnLog).not.toHaveBeenCalled();
  }
);

it("keeps the original Quick Activity choices when personal Weekly 3D is disabled", async () => {
  api.getMe.mockResolvedValue({ user: { is_platform_owner: false, training_3d_access: { week: false } }, roles: ["owner"] });
  render(<BurnLogClient />);
  await waitFor(() => expect(screen.getByLabelText("Minutes")).toBeEnabled());
  fireEvent.change(screen.getByPlaceholderText("Ran 30 minutes"), { target: { value: "I swam ten laps breaststroke" } });
  expect(api.getTrainingActivities).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Use activity details" })).toBeNull();
  expect(screen.getAllByRole("option")).toHaveLength(5);
});
