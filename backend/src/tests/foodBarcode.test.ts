import { normalizeFoodBarcode } from "@ascend/shared";
import express from "express";
import type { RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFoodBarcodeProduct } from "../services/foodBarcodeService";
import { validateFoodLabelPanelReading } from "../integrations/foodLabelVision";

const upstream = vi.hoisted(() => vi.fn());
const savedLabels = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
const readLabel = vi.hoisted(() => vi.fn());
vi.mock("../integrations/openai", () => ({ readFoodNutritionLabel: readLabel }));
vi.mock("../middleware/aiConsent", () => ({
  requireAiConsent: ((req, res, next) => req.header("x-test-consent") ? next() : res.sendStatus(403)) satisfies RequestHandler
}));
vi.mock("../services/foodBarcodeService", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/foodBarcodeService")>(),
  lookupFoodBarcode: upstream
}));
vi.mock("../services/ownerBarcodeLabels", () => ({
  findOwnerBarcodeLabel: savedLabels.read,
  saveOwnerBarcodeLabel: savedLabels.save
}));
vi.mock("../middleware/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../middleware/auth")>();
  const requireAuth: RequestHandler = (req, res, next) => {
    const role = req.header("x-test-role");
    if (!role) return res.sendStatus(401);
    req.user = {
      id: "test-account", firebaseUid: "test-uid", email: "test@example.invalid",
      primaryRole: "client", roles: ["client"], isPlatformOwner: role === "owner"
    };
    next();
  };
  return { ...actual, requireAuth };
});

const code = "9556001317254";

describe("barcode data", () => {
  it("checks the retail barcode checksum and preserves leading zeros", () => {
    expect(normalizeFoodBarcode(" 012345678905 ")).toBe("012345678905");
    expect(normalizeFoodBarcode(code)).toBe(code);
    expect(normalizeFoodBarcode("9556001317255")).toBeNull();
    expect(normalizeFoodBarcode("0000000000000")).toBeNull();
  });

  it("reads the unprepared nutrition and a volume serving", () => {
    expect(readFoodBarcodeProduct(code, { status: 1, code, product: {
      product_name: "Test drink", serving_size: "1 cup (250 ml)", quantity: "1 L",
      nutriments: { "energy-kcal_100g": 40, proteins_100g: 0, carbohydrates_100g: 10, fat_100g: 0, "energy-kcal_prepared_100g": 1 }
    } })).toMatchObject({
      status: "found", product: { unit: "ml", servingAmount: 250, per100: { calories: 40, proteinG: 0, carbsG: 10, fatG: 0 } }
    });
  });

  it("leaves missing nutrients and mismatched barcodes for the fallback flow", () => {
    const product = { product_name: "Test snack", nutriments: { "energy-kcal_100g": 250, proteins_100g: 4 } };
    expect(readFoodBarcodeProduct(code, { status: 1, code, product })).toEqual({ status: "incomplete", productName: "Test snack" });
    expect(readFoodBarcodeProduct(code, { status: 1, code: "012345678905", product })).toEqual({ status: "incomplete" });
    expect(readFoodBarcodeProduct(code, { status: 0 })).toEqual({ status: "not_found" });
  });

  it("keeps a valid panel when the numbers are unreadable, and ignores invalid bounds", () => {
    const blank = { basisAmount: null, basisUnit: null, calories: null, proteinG: null, carbsG: null, fatG: null, asPrepared: false };
    expect(validateFoodLabelPanelReading({ ...blank, panelBox: [300, 100, 550, 400] }))
      .toEqual({ ...blank, panelBox: [300, 100, 550, 400] });
    expect(validateFoodLabelPanelReading({ ...blank, panelBox: [550, 100, 300, 400] })).toEqual(blank);
    expect(validateFoodLabelPanelReading({ ...blank, panelBox: [0, 0, 1100, 400] })).toEqual(blank);
  });
});

describe("barcode lookup access", () => {
  let url = "";
  let close: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    const { foodBarcodeRouter } = await import("../routes/foodBarcode");
    const app = express();
    app.use(express.json(), foodBarcodeRouter);
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/food-logs/barcode`;
    close = () => new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    savedLabels.read.mockResolvedValue(null);
  });
  afterAll(async () => close?.());

  function lookup(role?: string, barcode = code) {
    return fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", ...(role ? { "x-test-role": role } : {}) },
      body: JSON.stringify({ barcode })
    });
  }

  it("rejects anonymous users, members, and invalid owner input before any upstream request", async () => {
    expect((await lookup()).status).toBe(401);
    expect((await lookup("member")).status).toBe(403);
    expect((await lookup("owner", "9556001317255")).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("allows owner lookups and sends a retryable fallback when the source is unavailable", async () => {
    upstream.mockResolvedValueOnce({ status: "not_found" }).mockRejectedValueOnce(new Error("Provider unavailable"));
    const result = await lookup("owner");
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ status: "not_found" });
    expect(upstream).toHaveBeenCalledWith(code);
    const unavailable = await lookup("owner");
    expect(unavailable.status).toBe(503);
    expect((await unavailable.json()).error).toMatch(/meal photo or text/);
  });

  it("saves an owner-confirmed label and returns it on the next scan before the external lookup", async () => {
    const label = { barcode: code, name: "Pilot snack", basisAmount: 1, basisUnit: "serving",
      nutrition: { calories: 150, proteinG: 2, carbsG: 20, fatG: 7 } };
    function save(role?: string, body: unknown = label) {
      return fetch(`${url}/label`, {
        method: "PUT", headers: { "Content-Type": "application/json", ...(role ? { "x-test-role": role } : {}) },
        body: JSON.stringify(body)
      });
    }
    expect((await save()).status).toBe(401);
    expect((await save("member")).status).toBe(403);
    expect((await save("owner", { ...label, basisAmount: 100 })).status).toBe(400);
    expect(savedLabels.save).not.toHaveBeenCalled();
    savedLabels.save.mockResolvedValueOnce(label);
    expect(await (await save("owner")).json()).toEqual({ label });
    expect(savedLabels.save).toHaveBeenCalledWith("test-account", label);

    upstream.mockClear();
    savedLabels.read.mockResolvedValueOnce(label);
    expect(await (await lookup("owner")).json()).toEqual({ status: "saved_label", label });
    expect(savedLabels.read).toHaveBeenLastCalledWith("test-account", code);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("only reads a valid photo with owner access and AI consent, and returns an unsaved draft", async () => {
    const imageDataUrl = "data:image/jpeg;base64,/9j/";
    function read(role?: string, consent = true, image = imageDataUrl, cropped = false) {
      return fetch(`${url}/label/read`, {
        method: "POST", headers: { "Content-Type": "application/json",
          ...(role ? { "x-test-role": role } : {}), ...(consent ? { "x-test-consent": "yes" } : {}) },
        body: JSON.stringify({ imageDataUrl: image, timezoneOffsetMinutes: -480, ...(cropped ? { cropped: true } : { findPanel: true }) })
      });
    }
    expect((await read()).status).toBe(401);
    expect((await read("member")).status).toBe(403);
    expect((await read("owner", false)).status).toBe(403);
    expect((await read("member", true, imageDataUrl, true)).status).toBe(403);
    expect((await read("owner", true, "invalid")).status).toBe(400);
    expect(readLabel).not.toHaveBeenCalled();

    const reading = { basisAmount: 63, basisUnit: "g", calories: 179, proteinG: 5.8, carbsG: 33.1, fatG: 2.3, asPrepared: false };
    readLabel.mockResolvedValueOnce(reading);
    savedLabels.save.mockClear();
    const response = await read("owner");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reading });
    expect(readLabel).toHaveBeenCalledWith(imageDataUrl, { userId: "test-account", gymId: undefined, timezoneOffsetMinutes: -480, findPanel: true, cropped: undefined });

    readLabel.mockResolvedValueOnce(reading);
    const croppedResponse = await read("owner", true, imageDataUrl, true);
    expect(croppedResponse.status).toBe(200);
    expect(await croppedResponse.json()).toEqual({ reading });
    expect(readLabel).toHaveBeenLastCalledWith(imageDataUrl, { userId: "test-account", gymId: undefined, timezoneOffsetMinutes: -480, findPanel: undefined, cropped: true });
    expect(savedLabels.save).not.toHaveBeenCalled();
  });
});
