import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { PtBookingPage } from "./PtBookingPage";

const api = vi.hoisted(() => ({ getPtBookingWeek: vi.fn(), requestPtBooking: vi.fn(), iosFeedback: vi.fn() }));
vi.mock("@/lib/ascendApi", () => api);
vi.mock("@/lib/iosFeedback", () => api);
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/RoleGate", () => ({ RoleGate: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/appEdition", () => ({ useIosApp: () => true }));
vi.mock("@/lib/ptBookingFlag", () => ({ ptBookingEnabled: true }));
vi.mock("@/lib/useCycleTrackingPilot", () => ({ useCycleTrackingPilot: () => false }));

const startsAt = "2026-12-28T09:45:00Z";
const schedule = {
  enabled: true, gym: { id: "gym", name: "Test Gym", timeZone: "Asia/Kuala_Lumpur" },
  gyms: [], week: "2026-12-28", today: "2026-12-28", trainerId: "pt", trainerName: "Alex",
  bookings: [], slots: [{ startsAt, endsAt: "2026-12-28T10:45:00Z" }]
};
beforeEach(() => {
  vi.clearAllMocks();
  api.getPtBookingWeek.mockResolvedValue(schedule);
  api.requestPtBooking.mockResolvedValue({ id: "request-1" });
});
afterEach(cleanup);

it("explains the missing time and distinguishes a submitted request from a booking", async () => {
  api.getPtBookingWeek.mockResolvedValueOnce(schedule).mockResolvedValue({ ...schedule, slots: [] });
  render(<PtBookingPage role="client" />);
  const request = await screen.findByRole("button", { name: "Request session" });
  expect(request).toBeDisabled();
  expect(request).toHaveAccessibleDescription("Choose a start time first.");
  fireEvent.click(screen.getByRole("button", { name: "5:45 PM" }));
  expect(request).toHaveAccessibleName("Request 5:45 PM");
  fireEvent.click(request);
  expect(request).toBeDisabled();
  fireEvent.click(request);
  await screen.findByText("Request sent for 5:45 PM");
  expect(screen.getByText("Waiting for your trainer to confirm.")).toBeVisible();
  expect(screen.queryByText(/No slots for this day/)).toBeNull();
  expect(api.requestPtBooking).toHaveBeenCalledWith("pt", startsAt);
  expect(api.requestPtBooking).toHaveBeenCalledTimes(1);
  expect(api.iosFeedback).toHaveBeenLastCalledWith("success");
});

it("retains a still-available slot on failure without claiming success", async () => {
  api.requestPtBooking.mockRejectedValueOnce(new Error("Try again later"));
  render(<PtBookingPage role="client" />);
  fireEvent.click(await screen.findByRole("button", { name: "5:45 PM" }));
  const request = screen.getByRole("button", { name: "Request 5:45 PM" });
  fireEvent.click(request);
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again later");
  await waitFor(() => expect(request).toBeEnabled());
  expect(api.iosFeedback).not.toHaveBeenCalledWith("success");
});
