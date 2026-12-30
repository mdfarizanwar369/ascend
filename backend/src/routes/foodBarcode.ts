import { normalizeFoodBarcode } from "@ascend/shared";
import { Router } from "express";
import { z } from "zod";
import { readFoodNutritionLabel } from "../integrations/openai";
import { requireAiConsent } from "../middleware/aiConsent";
import { requireAuth, requirePlatformOwner } from "../middleware/auth";
import { aiRateLimit, foodBarcodeRateLimit } from "../middleware/rateLimits";
import { AiConsentRequiredError } from "../services/aiConsentService";
import { FoodAiLimitError } from "../services/aiUsageService";
import { AiWorkBusyError } from "../services/aiWorkLeaseService";
import { lookupFoodBarcode } from "../services/foodBarcodeService";
import { findOwnerBarcodeLabel, saveOwnerBarcodeLabel } from "../services/ownerBarcodeLabels";
import { imageDataUrlSchema } from "../utils/images";

export const foodBarcodeRouter = Router();

const ownerLabelSchema = z.object({
  barcode: z.string().max(24).transform(normalizeFoodBarcode).pipe(z.string()),
  name: z.string().trim().min(1).max(180),
  basisAmount: z.number().min(0.1).max(2000),
  basisUnit: z.enum(["g", "ml", "serving"]),
  nutrition: z.object({
    calories: z.number().nonnegative().max(20_000),
    proteinG: z.number().nonnegative().max(2000),
    carbsG: z.number().nonnegative().max(2000),
    fatG: z.number().nonnegative().max(2000)
  })
}).refine((label) => label.basisUnit !== "serving" || label.basisAmount === 1);

const labelPhotoSchema = z.object({
  imageDataUrl: imageDataUrlSchema,
  timezoneOffsetMinutes: z.number().int().min(-840).max(840).default(0),
  findPanel: z.boolean().optional(),
  cropped: z.boolean().optional()
});

foodBarcodeRouter.post("/food-logs/barcode", requireAuth, requirePlatformOwner, foodBarcodeRateLimit, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const barcode = typeof req.body?.barcode === "string" ? normalizeFoodBarcode(req.body.barcode) : null;
  if (!barcode) return res.status(400).json({ error: "Check the numbers printed beneath the barcode." });
  try {
    const label = await findOwnerBarcodeLabel(req.user!.id, barcode);
    if (label) return res.json({ status: "saved_label", label });
    return res.json(await lookupFoodBarcode(barcode));
  } catch {
    return res.status(503).json({ error: "Barcode lookup is temporarily unavailable. Try again or use a meal photo or text." });
  }
});

foodBarcodeRouter.put("/food-logs/barcode/label", requireAuth, requirePlatformOwner, foodBarcodeRateLimit, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = ownerLabelSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Check the product name, serving basis, and nutrition values before saving." });
  try {
    const label = await saveOwnerBarcodeLabel(req.user!.id, parsed.data);
    return res.json({ label });
  } catch (error) {
    next(error);
  }
});

foodBarcodeRouter.post("/food-logs/barcode/label/read", requireAuth, requirePlatformOwner, requireAiConsent, aiRateLimit, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = labelPhotoSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose a valid label photo under 5 MB." });
  try {
    const reading = await readFoodNutritionLabel(parsed.data.imageDataUrl, {
      userId: req.user!.id,
      gymId: req.user!.gymId,
      timezoneOffsetMinutes: parsed.data.timezoneOffsetMinutes,
      findPanel: parsed.data.findPanel,
      cropped: parsed.data.cropped
    });
    return res.json({ reading });
  } catch (error) {
    if (error instanceof AiConsentRequiredError || error instanceof AiWorkBusyError) return next(error);
    if (error instanceof FoodAiLimitError) return res.status(429).json({ error: error.message });
    return res.status(503).json({ error: "Zoe couldn’t read this photo right now. You can still enter the label numbers." });
  }
});
