import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WaterLogClient } from "./WaterLogClient";

const api = vi.hoisted(() => ({
  getWaterLogs: vi.fn(), saveWaterLog: vi.fn(), deleteWaterLog: vi.fn(),
  forgetDashboardRecord: vi.fn(), rememberDashboardRecord: vi.fn(), iosFeedback: vi.fn()
}));
vi.mock("@/lib/ascendApi", () => api);
vi.mock("@/lib/dataSync", () => api);
vi.mock("@/lib/iosFeedback", () => api);
vi.mock("@/lib/appEdition", () => ({ useIosApp: () => true, isIosApp: () => true }));
vi.mock("@/lib/installAscend", () => ({ markInstallEligible: vi.fn() }));
vi.mock("@/components/BackButton", () => ({ BackButton: () => null }));

function water(id: string, amount_ml: number) {
  return { id, amount_ml, logged_at: new Date().toISOString() };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getWaterLogs.mockResolvedValue({ waterLogs: [water("prior", 750)] });
});
afterEach(cleanup);

it("updates the ring after a confirmed write and undoes only the latest identical amount", async () => {
  render(<WaterLogClient />);
  await screen.findByText("30%");
  const button = screen.getByRole("button", { name: "+250ml" });
  api.saveWaterLog.mockResolvedValueOnce({ waterLog: water("first", 250) })
    .mockResolvedValueOnce({ waterLog: water("second", 250) });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  await screen.findByText("40%");
  expect(api.saveWaterLog).toHaveBeenCalledTimes(1);
  expect(api.iosFeedback).toHaveBeenCalledWith("light");
  fireEvent.click(button);
  await screen.findByText("50%");
  const undo = screen.getByRole("button", { name: /Undo 250/ });
  api.deleteWaterLog.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(undo);
  await screen.findByText("Offline");
  expect(screen.getByText("50%")).toBeVisible();
  expect(api.forgetDashboardRecord).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Undo 250/ }));
  await screen.findByText("40%");
  expect(api.deleteWaterLog).toHaveBeenLastCalledWith("second");
  expect(api.forgetDashboardRecord).toHaveBeenCalledWith("water", "second");
  expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
});

it("only celebrates crossing the guide and keeps failed saves out of the total", async () => {
  api.getWaterLogs.mockResolvedValue({ waterLogs: [water("prior", 2250)] });
  api.saveWaterLog.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ waterLog: water("last", 250) });
  render(<WaterLogClient />);
  await screen.findByText("90%");
  fireEvent.click(screen.getByText("+250ml"));
  await screen.findByText(/Could not save water/);
  expect(api.iosFeedback).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("+250ml"));
  await waitFor(() => expect(api.iosFeedback).toHaveBeenCalledWith("success"));
  expect(screen.getByText("100%")).toBeVisible();
});
