import { beforeEach, expect, it, vi } from "vitest";
import { iosFeedback } from "./iosFeedback";

const native = vi.hoisted(() => ({
  getPlatform: vi.fn(), isPluginAvailable: vi.fn(), impact: vi.fn(), notification: vi.fn()
}));
vi.mock("@capacitor/core", () => ({ Capacitor: native }));
vi.mock("@capacitor/haptics", () => ({
  Haptics: native, ImpactStyle: { Light: "LIGHT" }, NotificationType: { Success: "SUCCESS" }
}));

beforeEach(() => {
  vi.clearAllMocks();
  native.getPlatform.mockReturnValue("ios");
  native.isPluginAvailable.mockReturnValue(true);
});

it("uses distinct light and success haptics in the new iOS shell", async () => {
  await iosFeedback("light");
  await iosFeedback("success");
  expect(native.impact).toHaveBeenCalledWith({ style: "LIGHT" });
  expect(native.notification).toHaveBeenCalledWith({ type: "SUCCESS" });
});

it("skips older shells and other platforms, and tolerates bridge rejection", async () => {
  native.isPluginAvailable.mockReturnValueOnce(false);
  await iosFeedback("light");
  native.getPlatform.mockReturnValueOnce("android");
  await iosFeedback("light");
  expect(native.impact).not.toHaveBeenCalled();
  native.notification.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(iosFeedback("success")).resolves.toBeUndefined();
});
