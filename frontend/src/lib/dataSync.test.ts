import { afterEach, expect, it, vi } from "vitest";
import { clearDashboardRecord, DASHBOARD_RECORD_EVENT, forgetDashboardRecord, readDashboardRecord, readRecentDashboardAction, rememberDashboardRecord } from "./dataSync";

const auth = vi.hoisted(() => ({ currentUser: { uid: "member" } }));
vi.mock("@/lib/firebase", () => ({ getFirebaseClientAuth: () => auth }));

afterEach(() => {
  auth.currentUser.uid = "member";
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it("clears the undone entry and its celebration before notifying Today", () => {
  rememberDashboardRecord("water", { id: "first" });
  rememberDashboardRecord("water", { id: "second" });
  forgetDashboardRecord("water", "first");
  expect(readDashboardRecord("water")).toEqual({ id: "second" });
  expect(readRecentDashboardAction()?.type).toBe("water");

  const refresh = vi.fn(() => [readDashboardRecord("water"), readRecentDashboardAction()]);
  window.addEventListener(DASHBOARD_RECORD_EVENT, refresh, { once: true });
  forgetDashboardRecord("water", "second");
  expect(refresh).toHaveReturnedWith([null, null]);
});

it("keeps a synced celebration unless its owner removes that record", () => {
  rememberDashboardRecord("food", { id: "lunch" });
  clearDashboardRecord("food", "lunch");
  expect(readRecentDashboardAction()?.type).toBe("food");
  auth.currentUser.uid = "other";
  forgetDashboardRecord("food", "lunch");
  auth.currentUser.uid = "member";
  expect(readRecentDashboardAction()?.type).toBe("food");
  forgetDashboardRecord("food", "lunch");
  expect(readRecentDashboardAction()).toBeNull();
});
