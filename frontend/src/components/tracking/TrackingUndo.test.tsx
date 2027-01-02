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

it("saves a breaststroke lap count without inheriting old minutes or calories", async () => {
  api.getMe.mockResolvedValue({ user: { is_platform_owner: true, training_3d_access: { week: true } }, roles: ["owner"] });
  api.getTrainingActivities.mockResolvedValue({ activities: [{ label: "Swimming · Breaststroke", aliases: ["breast stroke"], swim: true, distance: true, category: "Water", muscles: ["quads"] }] });
  render(<BurnLogClient />);
  const minutes = screen.getByLabelText("Minutes");
  await waitFor(() => expect(minutes).toBeEnabled());
  fireEvent.change(minutes, { target: { value: "35" } });
  fireEvent.change(await screen.findByPlaceholderText("Swam 10 laps breaststroke"), {
    target: { value: "I went swimming using breast stroke for 10 laps" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Use activity details" }));
  expect(minutes).toHaveValue("");
  expect(screen.getByLabelText("Activity")).toHaveValue("Swimming · Breaststroke");
  expect(screen.getByLabelText("Laps or distance")).toHaveValue("10");
  expect(screen.getByLabelText("Unit")).toHaveValue("lap");
  fireEvent.click(screen.getByRole("button", { name: "Save activity" }));
  await screen.findByText("Move updated");
  expect(JSON.parse(JSON.stringify(api.saveBurnLog.mock.calls[0][0]))).toEqual({
    sports3D: true, activityType: "Swimming · Breaststroke", activityVolume: { value: 10, unit: "lap" }
  });
});

it("keeps the original Quick Activity choices for a gym owner", async () => {
  api.getMe.mockResolvedValue({ user: { is_platform_owner: false, training_3d_access: { week: true } }, roles: ["owner"] });
  render(<BurnLogClient />);
  await waitFor(() => expect(screen.getByLabelText("Minutes")).toBeEnabled());
  fireEvent.change(screen.getByPlaceholderText("Ran 30 minutes"), { target: { value: "I swam ten laps breaststroke" } });
  expect(api.getTrainingActivities).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Use activity details" })).toBeNull();
  expect(screen.getAllByRole("option")).toHaveLength(5);
});
