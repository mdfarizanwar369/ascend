"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Camera, Pencil } from "lucide-react";
import type { SavedFoodBarcodeLabel } from "@ascend/shared";
import { saveFoodBarcodeLabel } from "@/lib/ascendApi";
import { emptyLabelDraft, parseNutritionLabelText, readLabelNumber } from "@/lib/nutritionLabel";

const fieldClass = "min-h-11 w-full rounded-xl border border-line bg-ink px-3 text-base text-white outline-none focus:border-lime";
const buttonClass = "ascend-pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-white disabled:opacity-50";
const fields = [
  { key: "calories", title: "Label calories (kcal)", maximum: 20_000 },
  { key: "proteinG", title: "Label protein (g)", maximum: 2000 },
  { key: "carbsG", title: "Label carbs (g)", maximum: 2000 },
  { key: "fatG", title: "Label fat (g)", maximum: 2000 }
] as const;

export function FoodNutritionLabelEditor({ barcode, productName, savedLabel, onSave }: {
  barcode: string;
  productName?: string;
  savedLabel?: SavedFoodBarcodeLabel;
  onSave: (label: SavedFoodBarcodeLabel) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(savedLabel?.name ?? productName ?? "");
  const [draft, setDraft] = useState(savedLabel ? {
    basisAmount: String(savedLabel.basisAmount),
    basisUnit: savedLabel.basisUnit,
    calories: String(savedLabel.nutrition.calories),
    proteinG: String(savedLabel.nutrition.proteinG),
    carbsG: String(savedLabel.nutrition.carbsG),
    fatG: String(savedLabel.nutrition.fatG)
  } : { ...emptyLabelDraft });
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [editing]);

  const basisAmount = draft.basisUnit === "serving" ? 1 : readLabelNumber(draft.basisAmount);
  const nutrition = {
    calories: readLabelNumber(draft.calories),
    proteinG: readLabelNumber(draft.proteinG),
    carbsG: readLabelNumber(draft.carbsG),
    fatG: readLabelNumber(draft.fatG)
  };
  const canSave = name.trim().length > 0 && draft.basisUnit && basisAmount >= 0.1 && basisAmount <= 2000
    && fields.every(({ key, maximum }) => nutrition[key] >= 0 && nutrition[key] <= maximum);

  function openCamera() {
    setEditing(true);
    inputRef.current?.click();
  }

  function closeEditor() {
    operation.current?.abort();
    operation.current = null;
    setReading(false);
    setEditing(false);
    setMessage("");
  }

  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setReading(true);
    setMessage("Reading the label on your phone…");
    try {
      const { readFoodLabelPhoto } = await import("@/lib/foodLabelOcr");
      const text = await readFoodLabelPhoto(file, request.signal);
      if (request.signal.aborted) return;
      const detected = parseNutritionLabelText(text);
      setDraft(detected);
      setMessage(fields.some(({ key }) => detected[key])
        ? "Check the detected values and fill in anything missing."
        : "No clear values found. Retake the photo or enter the numbers from the package.");
    } catch {
      if (!request.signal.aborted) setMessage("The label couldn’t be read. Retake the photo or enter the numbers.");
    } finally {
      if (operation.current === request) {
        operation.current = null;
        setReading(false);
      }
    }
  }

  async function confirmLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || !draft.basisUnit || operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setSaving(true);
    setMessage("");
    try {
      const result = await saveFoodBarcodeLabel({ barcode, name: name.trim(), basisAmount, basisUnit: draft.basisUnit, nutrition }, request.signal);
      if (!request.signal.aborted) {
        setEditing(false);
        onSave(result.label);
      }
    } catch {
      if (!request.signal.aborted) setMessage("Couldn’t save these values. Your entries are still here. Try again.");
    } finally {
      if (operation.current === request) {
        operation.current = null;
        setSaving(false);
      }
    }
  }

  return (
    <div className="space-y-3">
      <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Nutrition label photo" onChange={readPhoto} />
      {!editing ? <div className="flex flex-wrap gap-2">
        {savedLabel ? (
          <button type="button" className={buttonClass} onClick={() => setEditing(true)}><Pencil size={16} /> Edit saved label</button>
        ) : (
          <>
            <button type="button" className={buttonClass} onClick={openCamera}><Camera size={16} /> Scan nutrition label</button>
            <button type="button" className={buttonClass} onClick={() => setEditing(true)}>Enter label numbers</button>
          </>
        )}
      </div> : (
        <form ref={editorRef} aria-label="Review nutrition label" onSubmit={confirmLabel} className="space-y-3 rounded-xl border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-white">Review nutrition label</h3>
            <button type="button" className={buttonClass} disabled={saving} onClick={closeEditor}>Cancel</button>
          </div>
          <p className="text-xs leading-5 text-zinc-400">Photograph one nutrition panel close up. Check its serving basis and all four numbers before saving.</p>
          <button type="button" className={buttonClass} disabled={reading || saving} onClick={openCamera}><Camera size={16} /> Take label photo</button>
          {message ? <p role="status" className="text-sm text-zinc-300">{message}</p> : null}
          <fieldset disabled={reading || saving} className="space-y-3">
            <label className="block space-y-1 text-sm text-zinc-200" htmlFor={`${id}-name`}>
              <span>Product name</span>
              <input id={`${id}-name`} className={fieldClass} maxLength={180} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1 text-sm text-zinc-200" htmlFor={`${id}-basis-unit`}>
                <span>Numbers are per</span>
                <select id={`${id}-basis-unit`} className={fieldClass} value={draft.basisUnit}
                  onChange={(event) => {
                    const basisUnit = event.target.value as typeof draft.basisUnit;
                    setDraft({ ...draft, basisUnit, basisAmount: basisUnit === "serving" ? "1" : draft.basisUnit === "serving" ? "" : draft.basisAmount });
                  }}>
                  <option value="">Choose basis</option>
                  <option value="g">Grams (g)</option>
                  <option value="ml">Millilitres (ml)</option>
                  <option value="serving">One serving</option>
                </select>
              </label>
              {draft.basisUnit && draft.basisUnit !== "serving" ? (
                <label className="block space-y-1 text-sm text-zinc-200" htmlFor={`${id}-basis-amount`}>
                  <span>Label amount ({draft.basisUnit})</span>
                  <input id={`${id}-basis-amount`} className={fieldClass} inputMode="decimal" value={draft.basisAmount}
                    onChange={(event) => setDraft({ ...draft, basisAmount: event.target.value })} />
                </label>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {fields.map(({ key, title }) => (
                <label key={key} className="block space-y-1 text-sm text-zinc-200" htmlFor={`${id}-${key}`}>
                  <span>{title}</span>
                  <input id={`${id}-${key}`} className={fieldClass} inputMode="decimal" value={draft[key]}
                    onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
                </label>
              ))}
            </div>
            <button className="ascend-pressable min-h-11 w-full rounded-xl bg-lime font-semibold text-ink disabled:opacity-50"
              type="submit" disabled={!canSave}>{saving ? "Saving…" : "Confirm and save label"}</button>
          </fieldset>
        </form>
      )}
    </div>
  );
}
