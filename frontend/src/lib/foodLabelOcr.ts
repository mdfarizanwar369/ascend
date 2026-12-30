import type { Worker } from "tesseract.js";

async function labelImage(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1900 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo processing is unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareFoodLabelPhoto(file: File) {
  return (await labelImage(file)).toDataURL("image/jpeg", 0.9);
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
