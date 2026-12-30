import { normalizeFoodBarcode } from "@ascend/shared";
import { Router } from "express";
import { requireAuth, requirePlatformOwner } from "../middleware/auth";
import { foodBarcodeRateLimit } from "../middleware/rateLimits";
import { lookupFoodBarcode } from "../services/foodBarcodeService";

export const foodBarcodeRouter = Router();

foodBarcodeRouter.post("/food-logs/barcode", requireAuth, requirePlatformOwner, foodBarcodeRateLimit, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const barcode = typeof req.body?.barcode === "string" ? normalizeFoodBarcode(req.body.barcode) : null;
  if (!barcode) return res.status(400).json({ error: "Check the numbers printed beneath the barcode." });
  try {
    return res.json(await lookupFoodBarcode(barcode));
  } catch {
    return res.status(503).json({ error: "Barcode lookup is temporarily unavailable. Try again or use a meal photo or text." });
  }
});
