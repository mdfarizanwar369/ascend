"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import Image from "next/image";
import { Camera, Pencil } from "lucide-react";
import type { SavedFoodBarcodeLabel } from "@ascend/shared";
import { readFoodNutritionLabel, saveFoodBarcodeLabel } from "@/lib/ascendApi";
import { emptyLabelDraft, parseNutritionLabelText, preferCroppedFoodLabelReading, readLabelNumber } from "@/lib/nutritionLabel";

const fieldClass = "min-h-11 w-full rounded-xl border border-line bg-ink px-3 text-base text-white outline-none focus:border-lime";
const buttonClass = "ascend-pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-white disabled:opacity-50";
const photoDisclosure = "Ascend sends the label photo to its AI provider so Zoe can read it automatically.";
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
  const [readerStatus, setReaderStatus] = useState<"device" | "zoe" | "failed" | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [croppedPreview, setCroppedPreview] = useState("");
  const [asPrepared, setAsPrepared] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [editing]);

  const reading = readerStatus === "device" || readerStatus === "zoe";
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

  function openPhotoLibrary() {
    setEditing(true);
    uploadRef.current?.click();
  }

  function closeEditor() {
    operation.current?.abort();
    operation.current = null;
    setReaderStatus(null);
    setEditing(false);
    setPhoto(null);
    setPreview("");
    setCroppedPreview("");
    setMessage("");
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || operation.current) return;
    setPhoto(file);
    setCroppedPreview("");
    void readLabel(file, "zoe");
  }

  async function readLabel(file: File, reader: "zoe" | "device") {
    if (operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setReaderStatus(reader);
    setMessage(reader === "zoe" ? "Zoe is reading the nutrition panel…" : "Reading the label on your phone…");
    let offerDeviceRead = false;
    try {
      const { getFoodLabelCrop, prepareFoodLabelPhoto, readFoodLabelPhoto } = await import("@/lib/foodLabelOcr");
      if (request.signal.aborted) return;
      if (reader === "device") {
        const text = await readFoodLabelPhoto(file, request.signal);
        if (request.signal.aborted) return;
        const detected = parseNutritionLabelText(text);
        if (detected.basisUnit && fields.some(({ key }) => detected[key])) {
          setDraft(detected);
          setAsPrepared(false);
          setMessage("Check the detected values and fill in anything missing.");
        } else {
          setMessage("Your phone couldn’t read the panel clearly. Retake the photo or enter the values below.");
        }
        return;
      }
      const imageDataUrl = await prepareFoodLabelPhoto(file);
      if (request.signal.aborted) return;
      const { reading: full } = await readFoodNutritionLabel(imageDataUrl, request.signal, { findPanel: true });
      if (request.signal.aborted) return;
      let result = full;
      const crop = full.panelBox ? getFoodLabelCrop(full.panelBox) : null;
      if (crop) {
        setMessage("Zoe is zooming in on the nutrition panel…");
        try {
          const croppedImageDataUrl = await prepareFoodLabelPhoto(file, crop);
          if (request.signal.aborted) return;
          const { reading: cropped } = await readFoodNutritionLabel(croppedImageDataUrl, request.signal, { cropped: true });
          if (request.signal.aborted) return;
          if (preferCroppedFoodLabelReading(full, cropped)) {
            result = cropped;
            setCroppedPreview(croppedImageDataUrl);
          }
        } catch {
          if (request.signal.aborted) return;
          // A failed zoom must not discard the full-photo draft.
        }
      }
      if (!result.basisUnit || fields.every(({ key }) => result[key] === null)) {
        offerDeviceRead = true;
        setMessage("Zoe couldn’t identify the numbers and serving basis clearly. Try another photo or enter them below.");
        return;
      }
      const display = (value: number | null) => value === null ? "" : String(value);
      setDraft({
        basisUnit: result.basisUnit,
        basisAmount: display(result.basisAmount),
        calories: display(result.calories),
        proteinG: display(result.proteinG),
        carbsG: display(result.carbsG),
        fatG: display(result.fatG)
      });
      setAsPrepared(result.asPrepared);
      setMessage(result.asPrepared
        ? "These values are for the prepared food. Check the label before saving."
        : "Check Zoe’s reading against the package and fill in anything missing.");
    } catch (error) {
      if (!request.signal.aborted) {
        offerDeviceRead = reader === "zoe";
        setMessage(error instanceof Error && reader === "zoe" ? error.message : "The photo couldn’t be read. Retake it or enter the values below.");
      }
    } finally {
      if (operation.current === request) {
        operation.current = null;
        setReaderStatus(offerDeviceRead ? "failed" : null);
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
      const suffix = " (as prepared)";
      const product = name.trim();
      const labelName = asPrepared && !product.toLowerCase().endsWith(suffix)
        ? product.slice(0, 180 - suffix.length).trimEnd() + suffix
        : product;
      const result = await saveFoodBarcodeLabel({ barcode, name: labelName, basisAmount, basisUnit: draft.basisUnit, nutrition }, request.signal);
      if (!request.signal.aborted) {
        setEditing(false);
        setPhoto(null);
        setPreview("");
        setCroppedPreview("");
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
      <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Nutrition label photo" onChange={selectPhoto} />
      <input ref={uploadRef} type="file" accept="image/*" className="hidden" aria-label="Nutrition label photo library" onChange={selectPhoto} />
      {!editing && savedLabel ? (
        <button type="button" className={buttonClass} onClick={() => setEditing(true)}><Pencil size={16} /> Edit saved label</button>
      ) : null}
      {!editing && !savedLabel ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} aria-describedby={`${id}-photo-disclosure`} onClick={openCamera}><Camera size={16} /> Scan nutrition label</button>
            <button type="button" className={buttonClass} onClick={() => setEditing(true)}>Enter label numbers</button>
          </div>
          <p id={`${id}-photo-disclosure`} className="text-xs text-zinc-400">{photoDisclosure}</p>
        </div>
      ) : null}
      {editing ? (
        <form ref={editorRef} aria-label="Review nutrition label" onSubmit={confirmLabel} className="space-y-3 rounded-xl border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-white">Review nutrition label</h3>
            <button type="button" className={buttonClass} disabled={saving} onClick={closeEditor}>Cancel</button>
          </div>
          <p className="text-xs leading-5 text-zinc-400">Photograph one nutrition panel close up. Check its serving basis and all four numbers before saving.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} aria-describedby={`${id}-photo-disclosure`} disabled={reading || saving} onClick={openCamera}><Camera size={16} /> {photo ? "Retake label photo" : "Take label photo"}</button>
            <button type="button" className={buttonClass} aria-describedby={`${id}-photo-disclosure`} disabled={reading || saving} onClick={openPhotoLibrary}>Choose photo</button>
          </div>
          <p id={`${id}-photo-disclosure`} className="text-xs text-zinc-400">{photoDisclosure}</p>
          {photo && preview ? (
            <Image src={croppedPreview || preview} alt={croppedPreview ? "Cropped nutrition panel" : "Your nutrition label"} unoptimized width={300} height={200}
              className="max-h-48 w-auto rounded-lg object-contain" />
          ) : null}
          {message ? <p role="status" className="text-sm text-zinc-300">{message}</p> : null}
          {readerStatus === "failed" && photo ? (
            <button type="button" className={buttonClass} disabled={saving} onClick={() => void readLabel(photo, "device")}>Try reading on this phone</button>
          ) : null}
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
      ) : null}
    </div>
  );
}
