import type { FoodBarcodeLookup } from "@ascend/shared";
import { z } from "zod";

const productSchema = z.object({
  code: z.string().optional(),
  product_name: z.string().optional(),
  product_name_en: z.string().optional(),
  brands: z.string().optional(),
  nutrition_data_per: z.string().optional(),
  product_quantity_unit: z.string().optional(),
  serving_size: z.string().optional(),
  quantity: z.string().optional(),
  nutriments: z.record(z.string(), z.unknown()).optional()
});
const responseSchema = z.object({
  status: z.union([z.literal(0), z.literal(1)]),
  code: z.string().optional(),
  product: productSchema.optional()
});
const productFields = Object.keys(productSchema.shape).join(",");

function nutrient(value: unknown, max: number) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= max ? amount : null;
}

function amountWithUnit(label: string) {
  const match = label.match(/(\d+(?:[.,]\d+)?)\s*(mg|kg|g|ml|cl|l|litres?|liters?)\b/i);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  const unit = match[2].toLowerCase();
  if (unit === "mg") return { amount: value / 1000, unit: "g" as const };
  if (unit === "g" || unit === "kg") return { amount: value * (unit === "kg" ? 1000 : 1), unit: "g" as const };
  return { amount: value * (unit === "ml" ? 1 : unit === "cl" ? 10 : 1000), unit: "ml" as const };
}

export function readFoodBarcodeProduct(barcode: string, payload: unknown): FoodBarcodeLookup {
  const { status, product, code } = responseSchema.parse(payload);
  if (status === 0) return { status: "not_found" };
  if (!product) return { status: "incomplete" };
  const upstreamBarcode = product.code ?? code;
  if (upstreamBarcode?.padStart(14, "0") !== barcode.padStart(14, "0")) {
    return { status: "incomplete" };
  }

  const name = (product.product_name_en?.trim() || product.product_name?.trim() || "").slice(0, 180);
  const productName = name && !/^\d+$/.test(name) ? name : undefined;
  const incomplete = { status: "incomplete" as const, productName };
  const brand = product.brands?.trim().slice(0, 100) || null;
  const values = product.nutriments ?? {};
  const energyKj = nutrient(values["energy-kj_100g"] ?? values.energy_100g, 4184);
  const calories = nutrient(values["energy-kcal_100g"], 1000) ?? (energyKj === null ? null : energyKj / 4.184);
  const proteinG = nutrient(values.proteins_100g, 100);
  const carbsG = nutrient(values.carbohydrates_100g, 100);
  const fatG = nutrient(values.fat_100g, 100);
  if (!productName || calories === null || proteinG === null || carbsG === null || fatG === null) {
    return incomplete;
  }
  if (proteinG + carbsG + fatG > 105 || (calories === 0 && proteinG + carbsG + fatG >= 1)) {
    return incomplete;
  }

  const serving = amountWithUnit(product.serving_size ?? "");
  const pack = amountWithUnit(product.quantity ?? "");
  const packageUnit = amountWithUnit(`1 ${product.product_quantity_unit ?? ""}`)?.unit ?? pack?.unit;
  const unit = product.nutrition_data_per === "100ml" ? "ml" : packageUnit ?? serving?.unit ?? "g";
  const maxServing = pack?.unit === unit && pack.amount > 0 ? Math.min(pack.amount, 2000) : 2000;
  const servingAmount = serving?.unit === unit && serving.amount > 0 && serving.amount <= maxServing ? serving.amount : null;
  return { status: "found", product: { barcode, name, brand, unit, servingAmount, per100: { calories, proteinG, carbsG, fatG } } };
}

export async function lookupFoodBarcode(barcode: string): Promise<FoodBarcodeLookup> {
  const url = new URL(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`);
  url.searchParams.set("fields", productFields);
  const response = await fetch(url, {
    headers: { "User-Agent": "Ascend/1.0 (support@getascend.fit)", Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(6500)
  });
  if (response.status === 404) return { status: "not_found" };
  if (!response.ok) throw new Error("Open Food Facts lookup unavailable");
  return readFoodBarcodeProduct(barcode, await response.json());
}
