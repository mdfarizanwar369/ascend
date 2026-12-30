export type FoodBarcodeNutrition = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};

export type FoodBarcodeProduct = {
  barcode: string;
  name: string;
  brand: string | null;
  unit: "g" | "ml";
  servingAmount: number | null;
  per100: FoodBarcodeNutrition;
};

export type FoodBarcodeLookup =
  | { status: "found"; product: FoodBarcodeProduct }
  | { status: "saved_label"; label: SavedFoodBarcodeLabel }
  | { status: "not_found" | "incomplete"; productName?: string };

export type SavedFoodBarcodeLabel = {
  barcode: string;
  name: string;
  basisAmount: number;
  basisUnit: "g" | "ml" | "serving";
  nutrition: FoodBarcodeNutrition;
};

/** Panel bounds as [top, left, bottom, right] in thousandths of the image. */
export type FoodNutritionLabelPanelBox = [number, number, number, number];

export type FoodNutritionLabelReading = {
  basisAmount: number | null;
  basisUnit: SavedFoodBarcodeLabel["basisUnit"] | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  asPrepared: boolean;
  panelBox?: FoodNutritionLabelPanelBox;
};

export function normalizeFoodBarcode(value: string) {
  const barcode = value.trim();
  if (!/^(?:\d{8}|\d{12,14})$/.test(barcode) || /^0+$/.test(barcode)) return null;
  const digits = [...barcode].reverse().map(Number);
  const total = digits.reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 1 : 3), 0);
  return total % 10 === 0 ? barcode : null;
}

export function scaleFoodBarcodeNutrition(nutrition: FoodBarcodeNutrition, amount: number, basisAmount = 100): FoodBarcodeNutrition {
  const multiplier = amount / basisAmount;
  const grams = (value: number) => Math.round(value * multiplier * 10) / 10;
  return {
    calories: Math.round(nutrition.calories * multiplier),
    proteinG: grams(nutrition.proteinG),
    carbsG: grams(nutrition.carbsG),
    fatG: grams(nutrition.fatG)
  };
}
