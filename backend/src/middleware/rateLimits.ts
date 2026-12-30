import rateLimit from "express-rate-limit";

function createLimiter(windowMs: number, limit: number, message: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: message }
  });
}

export const authRateLimit = createLimiter(15 * 60_000, 30, "Too many account requests. Please try again shortly.");
export const aiRateLimit = createLimiter(60_000, 20, "Too many AI requests. Please wait a moment and try again.");
export const foodBarcodeRateLimit = createLimiter(60_000, 10, "Too many barcode lookups. Try again in a moment.");
export const voiceTtsRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 6,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Voice has been used several times. Please wait a moment before asking again." }
});
export const voiceTtsDailyRateLimit = rateLimit({
  windowMs: 24 * 60 * 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Today's voice beta limit has been reached. Please try again tomorrow." }
});
export const siriSessionRateLimit = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Siri setup has been refreshed several times. Please try again later." }
});
export const todayPriorityRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Today's coaching is refreshing too often. Please wait a moment and try again." }
});
export const workoutDebriefRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Coach Zoe is reviewing several workouts. Please wait a moment before trying again." }
});
export const uploadRateLimit = createLimiter(60_000, 20, "Too many upload requests. Please wait a moment and try again.");
export const introductoryBodyScanRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 6,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "authenticated-user",
  message: { error: "Body Scan has been retried several times. Please wait a few minutes before reading another photo." }
});
export const waitlistRateLimit = createLimiter(15 * 60_000, 10, "Too many requests. Please try again later.");
