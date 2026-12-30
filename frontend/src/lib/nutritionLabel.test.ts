import { describe, expect, it } from "vitest";
import { parseNutritionLabelText } from "./nutritionLabel";

describe("nutrition label photos", () => {
  it("keeps a per-serving label with kcal in the heading, Malay macros and real zeroes", () => {
    expect(parseNutritionLabelText(`
      Fakta Pemakanan
      Setiap hidangan
      Tenaga (kcal) 95
      Protein 2.1 g
      Karbohidrat 20,5 g
      Lemak 0 g
      Lemak Tepu 0 g
    `)).toEqual({ basisAmount: "1", basisUnit: "serving", calories: "95", proteinG: "2.1", carbsG: "20.5", fatG: "0" });
  });

  it("chooses the 100 ml column without taking the per-serving numbers or percentage", () => {
    expect(parseNutritionLabelText(`
      Per serving   Per 100 ml
      Energy 180 kcal 90 kcal
      Protein 6 g 3 g 11%
      Carbohydrate 24 g 12 g
      Total fat 4 g 2 g
    `)).toEqual({ basisAmount: "100", basisUnit: "ml", calories: "90", proteinG: "3", carbsG: "12", fatG: "2" });
  });

  it("does not invent values when a column or value was missed", () => {
    expect(parseNutritionLabelText(`
      Per 100 g     Per serving
      Energy 420 kcal 126 kcal
      Protein 7 g
      Carbohydrate 70 g 21 g
      Fat < 1 g 0.2 g
    `)).toEqual({ basisAmount: "100", basisUnit: "g", calories: "420", proteinG: "", carbsG: "70", fatG: "" });
  });

  it("reads a single Malay serving and ignores the calories-from-fat row", () => {
    expect(parseNutritionLabelText(`
      Saiz Hidangan: 63g (2 keping)
      Tenaga 179%cal
      | Tenaga Dari Lemak 21kcal
      Jumlah Llemak 2.3g
      Karbohidrat 331g
      Protein 5.8g
    `)).toEqual({ basisAmount: "63", basisUnit: "g", calories: "179", proteinG: "5.8", carbsG: "", fatG: "2.3" });
  });

  it("leaves a prepared label to review rather than assigning dry-food values", () => {
    const draft = parseNutritionLabelText(`
      Average values (after preparation)
      Per 100g
      Energy 78 kcal
      Protein 1.8g
    `);
    expect(draft.basisUnit).toBe("");
    expect(draft.calories).toBe("");
  });
});
