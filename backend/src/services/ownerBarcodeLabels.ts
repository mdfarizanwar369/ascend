import type { SavedFoodBarcodeLabel } from "@ascend/shared";
import { query } from "../db/pool";

type LabelRow = {
  name: string;
  basis_amount: string;
  basis_unit: SavedFoodBarcodeLabel["basisUnit"];
  calories: string;
  protein_g: string;
  carbs_g: string;
  fat_g: string;
};

function asSavedLabel(barcode: string, row: LabelRow): SavedFoodBarcodeLabel {
  return {
    barcode,
    name: row.name,
    basisAmount: Number(row.basis_amount),
    basisUnit: row.basis_unit,
    nutrition: { calories: Number(row.calories), proteinG: Number(row.protein_g), carbsG: Number(row.carbs_g), fatG: Number(row.fat_g) }
  };
}

export async function findOwnerBarcodeLabel(userId: string, barcode: string): Promise<SavedFoodBarcodeLabel | null> {
  const { rows: [row] } = await query<LabelRow>(`
    select name, basis_amount, basis_unit, calories, protein_g, carbs_g, fat_g
    from owner_barcode_labels
    where user_id = $1 and barcode = $2
  `, [userId, barcode.padStart(14, "0")]);
  return row ? asSavedLabel(barcode, row) : null;
}

export async function saveOwnerBarcodeLabel(userId: string, label: SavedFoodBarcodeLabel) {
  const { rows: [row] } = await query<LabelRow>(`
    insert into owner_barcode_labels (user_id, barcode, name, basis_amount, basis_unit, calories, protein_g, carbs_g, fat_g)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    on conflict (user_id, barcode) do update set
      name = excluded.name,
      basis_amount = excluded.basis_amount,
      basis_unit = excluded.basis_unit,
      calories = excluded.calories,
      protein_g = excluded.protein_g,
      carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g,
      updated_at = now()
    returning name, basis_amount, basis_unit, calories, protein_g, carbs_g, fat_g
  `, [userId, label.barcode.padStart(14, "0"), label.name, label.basisAmount, label.basisUnit,
    label.nutrition.calories, label.nutrition.proteinG, label.nutrition.carbsG, label.nutrition.fatG]);
  return asSavedLabel(label.barcode, row);
}
