import { appEditionMiddleware } from "./services/appEdition";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { env } from "./config/env";
import { adminRouter } from "./routes/admin";
import { aiRouter } from "./routes/ai";
import { aiConsentRouter } from "./routes/aiConsent";
import { authRouter } from "./routes/auth";
import { gymsRouter } from "./routes/gyms";
import { habitsRouter } from "./routes/habits";
import { healthRouter } from "./routes/health";
import { jobsRouter } from "./routes/jobs";
import { logsRouter } from "./routes/logs";
import { foodBarcodeRouter } from "./routes/foodBarcode";
import { meRouter } from "./routes/me";
import { messagesRouter } from "./routes/messages";
import { missionsRouter } from "./routes/missions";
import { notificationsRouter } from "./routes/notifications";
import { progressRouter } from "./routes/progress";
import { referralsRouter } from "./routes/referrals";
import { reportsRouter } from "./routes/reports";
import { subscriptionsRouter } from "./routes/subscriptions";
import { appleSubscriptionsRouter } from "./routes/appleSubscriptions";
import { athleteRouter } from "./routes/athlete";
import { bodyCompositionRouter } from "./routes/bodyComposition";
import { trainerRouter } from "./routes/trainer";
import { waitlistRouter } from "./routes/waitlist";
import { complianceRouter } from "./routes/compliance";
import { coachPresenceRouter } from "./routes/coachPresence";
import { memoryRouter } from "./routes/memory";
import { healthSyncRouter } from "./routes/healthSync";
import { healthActivityRouter } from "./routes/healthActivity";
import { founderRouter } from "./routes/founder";
import { siriRouter } from "./routes/siri";
import { trainerHomeworkRouter } from "./routes/trainerHomework";
import { trainerSessionsRouter } from "./routes/trainerSessions";
import { ptBookingsRouter } from "./routes/ptBookings";
import { monthlyChallengesRouter } from "./routes/monthlyChallenges";
import { trainerOnboardingRouter } from "./routes/trainerOnboarding";
import { clientErrorsRouter } from "./routes/clientErrors";
import { errorHandler } from "./middleware/errors";
import { verifyRuntimeSchema } from "./db/bootstrap";
import { pool } from "./db/pool";
import { startSmartNudgeWorker } from "./services/smartNudgeWorker";
import { startPtBookingWorker } from "./services/ptBookingNotificationWorker";

export const app = express();
const corsOrigins = env.CORS_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean);

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.use(cors({ origin: corsOrigins.length > 1 ? corsOrigins : corsOrigins[0], credentials: true }));
app.use(rateLimit({
  windowMs: 60_000,
  // The dashboard loads several independent resources; active navigation and a shared mobile IP
  // can legitimately exceed 120 requests. Costly and purchase routes retain stricter limits.
  limit: 240,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: req => req.path === "/api/v1/health/ready",
  message: { error: "Too many requests. Please wait a moment and try again." }
}));
app.use(express.json({
  limit: "10mb",
  verify: (req, _res, buffer) => {
    const path = (req.url ?? "").split("?")[0];
    if (["/api/v1/webhooks/stripe", "/api/v1/webhooks/lemonsqueezy"].includes(path)) {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buffer;
    }
  }
}));
app.use(express.urlencoded({ extended: false, limit: "64kb" }));
app.use("/api/v1", (_req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});

app.use("/api/v1", appEditionMiddleware);
app.use("/api/v1", healthRouter);
app.use("/api/v1", jobsRouter);
app.use("/api/v1", authRouter);
app.use("/api/v1", meRouter);
app.use("/api/v1", siriRouter);
app.use("/api/v1", aiConsentRouter);
app.use("/api/v1", messagesRouter);
app.use("/api/v1", missionsRouter);
app.use("/api/v1", notificationsRouter);
app.use("/api/v1", healthSyncRouter);
app.use("/api/v1", healthActivityRouter);
app.use("/api/v1", clientErrorsRouter);
app.use("/api/v1", coachPresenceRouter);
app.use("/api/v1", memoryRouter);
app.use("/api/v1", gymsRouter);
app.use("/api/v1", referralsRouter);
app.use("/api/v1", logsRouter);
app.use("/api/v1", foodBarcodeRouter);
app.use("/api/v1", habitsRouter);
app.use("/api/v1", progressRouter);
app.use("/api/v1", complianceRouter);
app.use("/api/v1", reportsRouter);
app.use("/api/v1", trainerRouter);
app.use("/api/v1", waitlistRouter);
app.use("/api/v1", founderRouter);
app.use("/api/v1", trainerHomeworkRouter);
app.use("/api/v1", trainerSessionsRouter);
app.use("/api/v1", ptBookingsRouter);
app.use("/api/v1", monthlyChallengesRouter);
app.use("/api/v1", trainerOnboardingRouter);
app.use("/api/v1", adminRouter);
app.use("/api/v1", aiRouter);
app.use("/api/v1", subscriptionsRouter);
app.use("/api/v1", appleSubscriptionsRouter);
app.use("/api/v1", athleteRouter);
app.use("/api/v1", bodyCompositionRouter);
app.use(errorHandler);

verifyRuntimeSchema()
  .then(() => {
    const stopNudges = startSmartNudgeWorker();
    const stopBookingWorker = startPtBookingWorker();
    const server = app.listen(env.PORT, () => {
      console.log(`Ascend API listening on ${env.PORT}`);
    });
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      const workersDrained = Promise.all([stopNudges(), stopBookingWorker()]);
      const deadline = setTimeout(() => process.exit(1), 110_000);
      deadline.unref();
      server.close(() => { void workersDrained.then(() => pool.end()).finally(() => process.exit(0)); });
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  })
  .catch(async () => {
    console.error("[startup] database readiness check failed; refusing traffic");
    await pool.end().catch(() => undefined);
    process.exitCode = 1;
  });
