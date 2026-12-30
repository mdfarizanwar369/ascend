import type { FoodBarcodeNutrition, FoodNutritionLabelReading, SavedFoodBarcodeLabel } from "@ascend/shared";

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
  calories: /^(?:energy|tenaga|calories|kalori)\b(?!\s*(?:from|dari|daripada)\s+(?:fat|lemak))/i,
  proteinG: /^protein\b/i,
  carbsG: /^(?:(?:total\s+)?carbohydrates?|(?:jumlah\s+)?karbohidrat)\b/i,
  fatG: /^(?:(?:total\s*)?fat|(?:jumlah\s*)?l?lemak)\b(?!\s*(?:saturated|trans|tepu|tak\s+tepu|monounsaturated|polyunsaturated))/i
};

export function preferCroppedFoodLabelReading(full: FoodNutritionLabelReading, cropped: FoodNutritionLabelReading) {
  if (!cropped.basisUnit || !cropped.basisAmount) return false;
  if (full.basisUnit && (full.basisUnit !== cropped.basisUnit || full.basisAmount !== cropped.basisAmount
    || full.asPrepared !== cropped.asPrepared)) return false;
  const fields = Object.keys(rowNames) as NutritionField[];
  const cropCount = fields.filter((field) => cropped[field] !== null).length;
  return cropCount > 0 && cropCount >= fields.filter((field) => full[field] !== null).length;
}

export function readLabelNumber(value: string) {
  const text = value.trim();
  return /^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

function readBases(text: string) {
  const bases: Array<{ amount: number; unit: SavedFoodBarcodeLabel["basisUnit"] }> = [];
  const pattern = /\b(?:per|setiap)\s*(?:([0-9]+(?:[.,][0-9]+)?)\s*(ml|g)\b|(serving|hidangan|sajian)\b)/gi;
  for (const match of text.matchAll(pattern)) {
    const unit = match[3] ? "serving" : match[2].toLowerCase() as "g" | "ml";
    const amount = match[3] ? 1 : readLabelNumber(match[1]);
    if (amount >= 0.1 && amount <= 2000 && !bases.some((existing) => existing.amount === amount && existing.unit === unit)) {
      bases.push({ amount, unit });
    }
  }
  return bases;
}

function readServingSize(lines: string[]) {
  const sizes = lines.flatMap((line) => {
    const match = line.match(/\b(?:serving\s*size|saiz\s*hidangan)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(ml|g)\b/i);
    if (!match) return [];
    const amount = readLabelNumber(match[1]);
    return amount >= 0.1 && amount <= 2000 ? [{ amount, unit: match[2].toLowerCase() as "ml" | "g" }] : [];
  });
  return sizes[0] && sizes.every((size) => size.amount === sizes[0].amount && size.unit === sizes[0].unit) ? sizes[0] : undefined;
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
  if (/\b(?:as prepared|after preparation|selepas disediakan)\b/i.test(text)) return { ...emptyLabelDraft };
  const lines = text.split(/\r?\n/)
    .map((line) => line.trim().replace(/^[|¦'’"\s]+/, "").replace(/(?<=\d)%cal\b/gi, "kcal"))
    .filter(Boolean);
  const servingSize = readServingSize(lines);
  // Keep headings in their left-to-right order. Bilingual translations can repeat on adjacent lines.
  const firstRow = lines.findIndex((line) => Object.values(rowNames).some((row) => row.test(line)));
  if (firstRow < 0) return { ...emptyLabelDraft };
  const headings = lines.slice(0, firstRow);
  const bases = readBases(headings.join("\n"));
  if (bases.length === 2 && !headings.some((line) => {
    const rowBases = readBases(line);
    return rowBases.length === 2 && rowBases[0].unit === bases[0].unit && rowBases[0].amount === bases[0].amount;
  })) return { ...emptyLabelDraft };
  if (!bases.length && servingSize) bases.push(servingSize);
  const chosen = bases.findIndex((basis) => basis.unit !== "serving");
  const index = chosen < 0 ? 0 : chosen;
  const basis = bases[index];
  if (!basis || bases.length > 2) return { ...emptyLabelDraft };

  const measure = basis.unit === "serving" && servingSize ? servingSize : basis;
  const draft: LabelDraft = { ...emptyLabelDraft, basisAmount: String(measure.amount), basisUnit: measure.unit };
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
    if (normalized <= (field === "calories" ? 20000 : measure.unit === "g" ? measure.amount : 2000)) {
      draft[field] = String(normalized);
    }
  }
  return draft;
}
