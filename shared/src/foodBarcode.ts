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
  | { status: "not_found" | "incomplete" };

export function normalizeFoodBarcode(value: string) {
  const barcode = value.trim();
  if (!/^(?:\d{8}|\d{12,14})$/.test(barcode) || /^0+$/.test(barcode)) return null;
  const digits = [...barcode].reverse().map(Number);
  const total = digits.reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 1 : 3), 0);
  return total % 10 === 0 ? barcode : null;
}

export function scaleFoodBarcodeNutrition(per100: FoodBarcodeNutrition, amount: number): FoodBarcodeNutrition {
  const multiplier = amount / 100;
  const grams = (value: number) => Math.round(value * multiplier * 10) / 10;
  return {
    calories: Math.round(per100.calories * multiplier),
    proteinG: grams(per100.proteinG),
    carbsG: grams(per100.carbsG),
    fatG: grams(per100.fatG)
  };
}
