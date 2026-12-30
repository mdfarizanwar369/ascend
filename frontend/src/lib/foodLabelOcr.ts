import type { Worker } from "tesseract.js";
import type { FoodNutritionLabelPanelBox } from "@ascend/shared";

export function getFoodLabelCrop(panel: FoodNutritionLabelPanelBox): FoodNutritionLabelPanelBox | null {
  if (panel.length !== 4 || panel.some((value) => !Number.isFinite(value) || value < 0 || value > 1000)) return null;
  const [top, left, bottom, right] = panel;
  const width = right - left;
  const height = bottom - top;
  // A close-up already gives the reader detail. Only zoom in when there is
  // significant room around the panel, with padding for its outer rows.
  if (width < 30 || height < 30 || width * height > 380_000) return null;
  const horizontalPadding = Math.max(18, width * 0.22);
  const verticalPadding = Math.max(18, height * 0.22);
  return [
    Math.max(0, top - verticalPadding),
    Math.max(0, left - horizontalPadding),
    Math.min(1000, bottom + verticalPadding),
    Math.min(1000, right + horizontalPadding)
  ];
}

async function labelImage(file: File, crop: FoodNutritionLabelPanelBox = [0, 0, 1000, 1000]) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [top, left, bottom, right] = crop;
    const x = Math.floor(image.naturalWidth * left / 1000);
    const y = Math.floor(image.naturalHeight * top / 1000);
    const width = Math.ceil(image.naturalWidth * right / 1000) - x;
    const height = Math.ceil(image.naturalHeight * bottom / 1000) - y;
    const scale = Math.min(1, 1900 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo processing is unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareFoodLabelPhoto(file: File, crop?: FoodNutritionLabelPanelBox) {
  return (await labelImage(file, crop)).toDataURL("image/jpeg", 0.9);
}

export async function readFoodLabelPhoto(file: File, signal: AbortSignal) {
  const assetRoot = new URL("/food-label-ocr/v7", window.location.href).href;
  let worker: Worker | undefined;
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;

  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(new DOMException("Label scan cancelled", "AbortError"));
    timer = setTimeout(() => reject(new Error("The label scan timed out")), 30_000);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });

  async function recognize() {
    const [{ createWorker, OEM, PSM }, image] = await Promise.all([import("tesseract.js"), labelImage(file)]);
    if (finished) return "";
    const active = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: `${assetRoot}/worker.min.js`,
      workerBlobURL: false,
      corePath: assetRoot,
      langPath: assetRoot,
      cacheMethod: "none"
    });
    if (finished) {
      await active.terminate();
      return "";
    }
    worker = active;
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    return (await worker.recognize(image)).data.text;
  }

  try {
    return await Promise.race([recognize(), interrupted]);
  } finally {
    finished = true;
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    await worker?.terminate();
  }
}
