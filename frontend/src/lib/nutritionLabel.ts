import type { FoodBarcodeNutrition, SavedFoodBarcodeLabel } from "@ascend/shared";

export type LabelDraft = {
  basisAmount: string;
  basisUnit: SavedFoodBarcodeLabel["basisUnit"] | "";
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
};

export const emptyLabelDraft: LabelDraft = {
  basisAmount: "",
  basisUnit: "",
  calories: "",
  proteinG: "",
  carbsG: "",
  fatG: ""
};

type NutritionField = keyof FoodBarcodeNutrition;
const rowNames: Record<NutritionField, RegExp> = {
  calories: /^(?:energy|tenaga|calories|kalori)\b(?!\s*(?:from|daripada)\s+(?:fat|lemak))/i,
  proteinG: /^protein\b/i,
  carbsG: /^(?:(?:total\s+)?carbohydrates?|(?:jumlah\s+)?karbohidrat)\b/i,
  fatG: /^(?:(?:total\s+)?fat|(?:jumlah\s+)?lemak)\b(?!\s*(?:saturated|trans|tepu|tak\s+tepu))/i
};

export function readLabelNumber(value: string) {
  const text = value.trim();
  return /^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

function readBases(text: string) {
  const bases: Array<{ amount: number; unit: SavedFoodBarcodeLabel["basisUnit"] }> = [];
  const pattern = /\b(?:per|setiap)\s+(?:([0-9]+(?:[.,][0-9]+)?)\s*(ml|g)\b|(serving|hidangan|sajian)\b)/gi;
  for (const match of text.matchAll(pattern)) {
    const unit = match[3] ? "serving" : match[2].toLowerCase() as "g" | "ml";
    const amount = match[3] ? 1 : readLabelNumber(match[1]);
    if (amount >= 0.1 && amount <= 2000 && !bases.some((existing) => existing.amount === amount && existing.unit === unit)) {
      bases.push({ amount, unit });
    }
  }
  return bases;
}

function parseRowValues(row: string, field: NutritionField) {
  const fallbackEnergyUnit = /\bkcal\b|^(?:calories|kalori)\b/i.test(row) ? "kcal" : /\bkj\b/i.test(row) ? "kj" : undefined;
  const valuesText = row.replace(rowNames[field], "");
  const values = [...valuesText.matchAll(/([<≤]\s*)?(\d+(?:[.,]\d+)?)\s*(kcal|kj|mg|g|%)?/gi)]
    .filter(([, , , unit]) => unit !== "%")
    .map(([, limit, number, unit]) => ({
      value: limit || /^\d+,\d{3}$/.test(number) ? NaN : readLabelNumber(number),
      unit: unit?.toLowerCase() ?? (field === "calories" ? fallbackEnergyUnit : undefined)
    }));
  if (field !== "calories") return values.filter(({ unit }) => !unit || unit === "g" || unit === "mg");
  const kcal = values.filter(({ unit }) => unit === "kcal");
  const kj = values.filter(({ unit }) => unit === "kj");
  return kcal.length ? kcal : kj;
}

export function parseNutritionLabelText(text: string): LabelDraft {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bases = readBases(lines.join("\n"));
  const chosen = bases.findIndex((basis) => basis.unit !== "serving");
  const index = chosen < 0 ? 0 : chosen;
  const basis = bases[index];
  if (!basis || bases.length > 2) return { ...emptyLabelDraft };

  const draft: LabelDraft = { ...emptyLabelDraft, basisAmount: String(basis.amount), basisUnit: basis.unit };
  for (const field of Object.keys(rowNames) as NutritionField[]) {
    const rows = lines.filter((line) => rowNames[field].test(line));
    const kcalRows = field === "calories" ? rows.filter((row) => /\bkcal\b/.test(row.toLowerCase())) : [];
    const row = rows.length === 1 ? rows[0] : kcalRows.length === 1 ? kcalRows[0] : "";
    const values = parseRowValues(row, field);
    // Only select a column when OCR captured the same number of values as basis headings.
    if (values.length !== bases.length) continue;
    const { value, unit } = values[index];
    if (!Number.isFinite(value)) continue;
    const normalized = unit === "kj" ? Math.round(value / 4.184) : unit === "mg" ? value / 1000 : value;
    if (normalized <= (field === "calories" ? 20000 : 2000)) draft[field] = String(normalized);
  }
  return draft;
}
