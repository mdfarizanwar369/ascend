"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Barcode, Camera, ImagePlus, X } from "lucide-react";
import {
  normalizeFoodBarcode,
  scaleFoodBarcodeNutrition,
  type FoodBarcodeLookup,
  type FoodEstimate
} from "@ascend/shared";
import { lookupFoodBarcode } from "@/lib/ascendApi";
import { FoodNutritionLabelEditor } from "./FoodNutritionLabelEditor";

async function loadBarcodeReader() {
  const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import("@zxing/browser"),
    import("@zxing/library")
  ]);
  return new BrowserMultiFormatOneDReader(new Map([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.ITF]]
  ]), { delayBetweenScanAttempts: 225 });
}

function BarcodeCamera({ onRead, onStop }: { onRead: (barcode: string) => void; onStop: (message: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onRead, onStop });
  const [starting, setStarting] = useState(true);
  useEffect(() => { callbacks.current = { onRead, onStop }; }, [onRead, onStop]);

  useEffect(() => {
    const video = videoRef.current ?? undefined;
    if (!video) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let stopScanner: (() => void) | undefined;

    function stop() {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timer);
      stopScanner?.();
      stream?.getTracks().forEach((track) => track.stop());
    }
    function close(message: string) {
      if (stopped) return;
      stop();
      callbacks.current.onStop(message);
    }
    function onVisibilityChange() {
      if (document.hidden) close("Camera paused. Open it again when you’re ready.");
    }

    const timer = window.setTimeout(() => close("Camera paused. Try again or enter the barcode numbers."), 45_000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const reader = await loadBarcodeReader();
        if (stopped) return;
        const controls = await reader.decodeFromStream(stream, video, (result) => {
          if (stopped || !result) return;
          const barcode = normalizeFoodBarcode(result.getText());
          if (!barcode) return;
          stop();
          callbacks.current.onRead(barcode);
        });
        stopScanner = () => controls.stop();
        if (stopped) stopScanner();
        else setStarting(false);
      } catch {
        close("Live camera unavailable. Try a barcode photo or enter the numbers.");
      }
    }
    void start();
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stop();
    };
  }, []);

  return (
    <div className="relative aspect-video overflow-hidden rounded-xl bg-ink">
      <video ref={videoRef} muted playsInline autoPlay aria-label="Barcode camera preview" className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-x-[13%] inset-y-[30%] rounded-xl border-2 border-lime/80" />
      {starting ? <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white" role="status">Opening camera…</p> : null}
    </div>
  );
}

const actionClass = "ascend-pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-white disabled:opacity-50";
const inputClass = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-ink px-3 text-base text-white outline-none focus:border-lime";

export function FoodBarcodePanel({ onUse, onClose }: {
  onUse: (estimate: FoodEstimate) => void;
  onClose: () => void;
}) {
  const cameraAvailable = typeof navigator.mediaDevices?.getUserMedia === "function";
  const [cameraOpen, setCameraOpen] = useState(cameraAvailable);
  const [barcode, setBarcode] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<FoodBarcodeLookup | null>(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const lookup = useRef<AbortController | null>(null);
  const photoRequest = useRef(0);
  useEffect(() => () => {
    lookup.current?.abort();
    photoRequest.current += 1;
  }, []);

  async function findProduct(value: string) {
    if (lookup.current) return;
    const normalized = normalizeFoodBarcode(value);
    if (!normalized) {
      setMessage("Check the numbers printed beneath the barcode, then try again.");
      return;
    }
    setCameraOpen(false);
    setResult(null);
    setBarcode(normalized);
    setLoading(true);
    setMessage("Looking up the product…");
    const request = new AbortController();
    lookup.current = request;
    try {
      const result = await lookupFoodBarcode(normalized, request.signal);
      if (request.signal.aborted) return;
      setResult(result);
      if (result.status === "found") {
        setAmount(String(result.product.servingAmount ?? 100));
        setMessage("");
      } else if (result.status === "saved_label") {
        setAmount(String(result.label.basisAmount));
        setMessage("");
      } else {
        setMessage(result.status === "not_found"
          ? "Product not found. Try a meal photo or describe what you ate."
          : "This product is missing usable nutrition data. Try a meal photo or describe what you ate.");
      }
    } catch {
      if (!request.signal.aborted) {
        setResult({ status: "not_found" });
        setMessage("Barcode lookup is unavailable. Scan the nutrition label or use your usual meal entry options.");
      }
    } finally {
      lookup.current = null;
      if (!request.signal.aborted) setLoading(false);
    }
  }

  async function readBarcodePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || lookup.current) return;
    const request = ++photoRequest.current;
    setCameraOpen(false);
    setResult(null);
    setLoading(true);
    setMessage("Reading the barcode photo…");
    const url = URL.createObjectURL(file);
    try {
      const reader = await loadBarcodeReader();
      const result = await reader.decodeFromImageUrl(url);
      if (request === photoRequest.current) await findProduct(result.getText());
    } catch {
      if (request === photoRequest.current) setMessage("No barcode found in this photo. Try a closer photo or enter the numbers.");
    } finally {
      URL.revokeObjectURL(url);
      if (request === photoRequest.current) setLoading(false);
    }
  }

  function submitBarcode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void findProduct(barcode);
  }

  const product = result?.status === "found" ? result.product : null;
  const savedLabel = result?.status === "saved_label" ? result.label : undefined;
  const lookupMissing = result?.status === "not_found" || result?.status === "incomplete";
  const productName = savedLabel?.name ?? product?.name;
  const unit = savedLabel?.basisUnit ?? product?.unit;
  const sourceNutrition = savedLabel?.nutrition ?? product?.per100;
  const quantity = Number(amount.replace(",", "."));
  const nutrition = sourceNutrition && quantity > 0 && quantity <= 2000
    ? scaleFoodBarcodeNutrition(sourceNutrition, quantity, savedLabel?.basisAmount) : null;

  return (
    <section aria-label="Food barcode scanner" className="ascend-inset mt-3 space-y-3 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white"><Barcode size={19} className="text-lime" /> Scan barcode</h2>
        <button className={actionClass} type="button" aria-label="Close barcode scanner" onClick={onClose}><X size={17} /></button>
      </div>
      {cameraOpen ? (
        <>
          <p className="text-sm text-zinc-300">Fit all the bars inside the frame. Only the barcode number is sent for lookup.</p>
          <BarcodeCamera onRead={findProduct} onStop={(text) => { setCameraOpen(false); setMessage(text); }} />
        </>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {cameraOpen ? (
          <button type="button" className={actionClass} onClick={() => setCameraOpen(false)}>Stop camera</button>
        ) : cameraAvailable ? (
          <button type="button" className={actionClass} disabled={loading} onClick={() => { setResult(null); setMessage(""); setCameraOpen(true); }}>
            <Camera size={16} /> Open camera
          </button>
        ) : null}
        <button type="button" className={actionClass} disabled={loading} onClick={() => {
          setCameraOpen(false);
          photoInput.current?.click();
        }}><ImagePlus size={16} /> Barcode photo</button>
        <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={readBarcodePhoto} />
      </div>
      <form onSubmit={submitBarcode} className="space-y-1">
        <label htmlFor="food-barcode-value" className="text-sm font-semibold text-zinc-200">Barcode numbers</label>
        <div className="flex gap-2">
          <input id="food-barcode-value" className={inputClass} inputMode="numeric" autoComplete="off"
            value={barcode} maxLength={14} disabled={loading} onFocus={() => setCameraOpen(false)} onChange={(event) => {
              setBarcode(event.target.value.replace(/\D/g, ""));
              setResult(null);
              setMessage("");
            }} />
          <button type="submit" className={actionClass} disabled={loading || !barcode}>Look up</button>
        </div>
      </form>
      {message ? <p role="status" className="text-sm leading-5 text-zinc-300">{message}</p> : null}
      {productName ? (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
          <div>
            <p className="break-words font-semibold text-white">{productName}</p>
            {product?.brand ? <p className="text-sm text-zinc-400">{product.brand}</p> : null}
          </div>
          <label htmlFor="food-barcode-amount" className="block text-sm text-zinc-200">Amount consumed ({unit === "serving" ? "servings" : unit})</label>
          <input id="food-barcode-amount" className={inputClass} inputMode="decimal" value={amount}
            onChange={(event) => setAmount(event.target.value)} />
          {nutrition ? <p aria-live="polite" className="text-sm text-zinc-200">
            {nutrition.calories} kcal · {nutrition.proteinG} g protein · {nutrition.carbsG} g carbs · {nutrition.fatG} g fat
          </p> : null}
          {product ? <p className="text-xs leading-5 text-zinc-400">
            Source <a className="text-lime underline" href={`https://world.openfoodfacts.org/product/${product.barcode}`} target="_blank" rel="noreferrer">Open Food Facts</a>.
            Check the pack label and the amount you ate.
          </p> : <p className="text-xs leading-5 text-zinc-400">From your saved nutrition label.</p>}
          <button className="ascend-pressable min-h-11 w-full rounded-xl bg-lime font-semibold text-ink disabled:opacity-50" type="button" disabled={!nutrition}
            onClick={() => nutrition && onUse({ foodName: productName, ...nutrition, confidence: 1, notes: "" })}>
            Review meal
          </button>
        </div>
      ) : null}
      {lookupMissing || savedLabel ? (
        <FoodNutritionLabelEditor key={barcode} barcode={barcode} savedLabel={savedLabel}
          productName={lookupMissing ? result.productName : undefined} onSave={(label) => {
            setResult({ status: "saved_label", label });
            setAmount(String(label.basisAmount));
            setMessage("Nutrition label saved for next time.");
          }} />
      ) : null}
    </section>
  );
}
