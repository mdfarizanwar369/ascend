import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProfileClient } from "./ProfileClient";

vi.mock("@/lib/ascendApi", () => ({
  getMe: async () => ({
    user: {
      full_name: "Test member",
      email: "demo@example.test",
      primary_role: "client",
      gender: "female",
      athlete_mode_enabled: true,
      body_scan_introductory_enabled: true
    },
    roles: ["client"]
  }),
  getMySubscription: async () => ({ subscription: { plan: "free", status: "active" } }),
  cancelSubscription: vi.fn(), getBillingPortal: vi.fn(), removeProfilePhoto: vi.fn(), saveProfilePhoto: vi.fn()
}));
vi.mock("@/components/BackButton", () => ({ BackButton: () => null }));
vi.mock("@/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("@/components/InstallAscendButton", () => ({ InstallAscendButton: () => null }));
vi.mock("@/components/EnableCoachNotificationsButton", () => ({ EnableCoachNotificationsButton: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/profile", useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/lib/cycleTrackingFlag", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/cycleTrackingFlag")>(),
  cycleTrackingEnabled: true
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("does not offer the rejected Health Sync screen on an iOS profile, even before the bridge loads", async () => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla iPad AscendIOS/5 AscendFree/1 Capacitor");
  const { container } = render(<ProfileClient />);
  await screen.findByText("Test member");
  expect(screen.getByText("2 AI meal estimates per day")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Health Sync" })).not.toBeInTheDocument();
  expect(container.textContent).not.toMatch(/android|google play|health connect/i);
});
it.each(["Mozilla AscendAndroid/1 Capacitor", "Mozilla iPhone Safari"])("preserves the existing Health Sync link for %s", async ua => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
  render(<ProfileClient />);
  await screen.findByText("Test member");
  expect(screen.getByRole("link", { name: "Health Sync" })).toHaveAttribute("href", "/profile/health-sync");
});

it.each([
  ["Mozilla iPhone Safari", true],
  ["Mozilla AscendIOS/6 AscendSubscriptions/1 Capacitor", false],
  ["Mozilla AscendIOS/6 AscendSubscriptions/1 AscendCycle/1 Capacitor", true],
  ["Mozilla AscendAndroid/1 Capacitor", false]
])("shows the cycle pilot to the web and supported iPhone build (%s)", async (ua, visible) => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
  render(<ProfileClient />);
  await screen.findByText("Test member");
  if (visible) expect(screen.getByRole("link", { name: "Cycle tracker" })).toHaveAttribute("href", "/profile/cycle");
  else expect(screen.queryByRole("link", { name: "Cycle tracker" })).not.toBeInTheDocument();
});

it("does not expose Body Scan from Profile even when body-scan account flags are enabled", async () => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla AscendAndroid/1 Capacitor");
  render(<ProfileClient />);
  await screen.findByText("Test member");
  expect(screen.queryByRole("link", { name: "Body Scan" })).not.toBeInTheDocument();
});
