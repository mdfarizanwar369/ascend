import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

// The hosted frontend also serves older iPhone binaries without this plugin.
// A missing or unavailable haptic must never turn a successful write into an error.
export async function iosFeedback(kind: "light" | "success") {
  try {
    if (Capacitor.getPlatform() !== "ios" || !Capacitor.isPluginAvailable("Haptics")) return;
    if (kind === "light") await Haptics.impact({ style: ImpactStyle.Light });
    else await Haptics.notification({ type: NotificationType.Success });
  } catch {
    // Some devices and system settings do not support tactile feedback.
  }
}
