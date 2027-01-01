import type { PoseFrame, PoseReply, PoseRequest } from "./poseReplayTypes";

export const maxReplaySeconds = 12;
export const minReplaySeconds = .5;
const workerPath = "/pose-replay/v1/worker.js";
const compatibilityPath = "/pose-replay/v1/compatibility.html";

type Tracker = {
  compatibility: boolean;
  exchange: (request: PoseRequest, transfers?: Transferable[]) => Promise<PoseReply>;
  dispose: () => void;
};

class ReplayInputError extends Error {}

export function replayErrorMessage(error: unknown) {
  if (error instanceof ReplayInputError) return error.message;
  return "3D tracking could not open on this device. You can keep comparing your video.";
}

function exchange(
  send: (request: PoseRequest, transfers: Transferable[]) => void,
  receiver: EventTarget,
  belongsToTracker: (event: MessageEvent<PoseReply>) => boolean,
  request: PoseRequest,
  signal: AbortSignal,
  transfers: Transferable[] = [],
) {
  signal.throwIfAborted();
  return new Promise<PoseReply>((resolve, reject) => {
    const handlesWorkerErrors = typeof Worker !== "undefined" && receiver instanceof Worker;
    const timeout = window.setTimeout(() => finish(new Error("Pose worker timed out")), request.type === "start" ? 45000 : 5000);
    function finish(error: unknown, reply?: PoseReply) {
      window.clearTimeout(timeout);
      receiver.removeEventListener("message", receive);
      receiver.removeEventListener("messageerror", failed);
      if (handlesWorkerErrors) receiver.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
      if (reply && reply.type !== "failed") resolve(reply);
      else reject(error ?? new Error("Pose worker failed"));
    }
    const receive = (event: Event) => {
      const message = event as MessageEvent<PoseReply>;
      if (belongsToTracker(message)) finish(undefined, message.data);
    };
    const failed = () => finish(new Error("Pose worker failed"));
    const aborted = () => finish(signal.reason);
    receiver.addEventListener("message", receive);
    receiver.addEventListener("messageerror", failed, { once: true });
    if (handlesWorkerErrors) receiver.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", aborted, { once: true });
    try { send(request, transfers); } catch (error) { finish(error); }
  });
}

async function compatibilityTracker(signal: AbortSignal): Promise<Tracker> {
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.src = compatibilityPath;
  frame.title = "Local 3D pose tracking";
  frame.hidden = true;
  frame.sandbox.add("allow-same-origin", "allow-scripts");
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error("Compatibility frame timed out")), 12000);
      const loaded = () => finish();
      const aborted = () => finish(signal.reason);
      function finish(error?: unknown) {
        clearTimeout(timeout);
        signal.removeEventListener("abort", aborted);
        frame.removeEventListener("load", loaded);
        if (error) reject(error);
        else resolve();
      }
      frame.addEventListener("load", loaded, { once: true });
      signal.addEventListener("abort", aborted, { once: true });
      document.body.append(frame);
    });
    const target = frame.contentWindow;
    if (!target) throw new Error("Compatibility frame unavailable");
    const origin = window.location.origin;
    const tracker: Tracker = {
      compatibility: true,
      exchange: (request, transfers) => exchange(
        (message, outgoing) => target.postMessage(message, origin, outgoing),
        window,
        event => event.source === target && event.origin === origin,
        request, signal, transfers,
      ),
      dispose: () => frame.remove(),
    };
    if ((await tracker.exchange({ type: "start" })).type !== "ready") throw new Error("Could not initialize compatible tracking");
    return tracker;
  } catch (error) {
    frame.remove();
    throw error;
  }
}

async function initializeTracker(signal: AbortSignal): Promise<Tracker> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return compatibilityTracker(signal);
  const worker = new Worker(workerPath, { name: "Ascend pose replay" });
  const tracker: Tracker = {
    compatibility: false,
    exchange: (request, transfers) => exchange(
      (message, outgoing) => worker.postMessage(message, outgoing),
      worker,
      () => true,
      request, signal, transfers,
    ),
    dispose: () => worker.terminate(),
  };
  try {
    if ((await tracker.exchange({ type: "start" })).type !== "ready") throw new Error("Could not initialize worker tracking");
    return tracker;
  } catch {
    tracker.dispose();
    signal.throwIfAborted();
    return compatibilityTracker(signal);
  }
}

function waitForFrame(video: HTMLVideoElement, event: "seeked" | "loadeddata", signal: AbortSignal, trigger?: () => void) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(failed, 4500);
    const ready = () => finish();
    const aborted = () => finish(signal.reason);
    function failed() {
      finish(new ReplayInputError("A frame could not be read. Try a short MP4 or a new recording."));
    }
    function finish(error?: unknown) {
      window.clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
      if (error) reject(error);
      else resolve();
    }
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", aborted, { once: true });
    try { trigger?.(); } catch (error) { finish(error); }
  });
}

function reliableSequence(frames: PoseFrame[], samples: number, duration: number) {
  if (frames.length < Math.ceil(samples * .67)) return false;
  const maxGap = Math.max(.4, Math.min(.9, duration * .16));
  if (frames[0].time > maxGap || duration - frames[frames.length - 1].time > maxGap) return false;
  return frames.slice(1).every((frame, index) => frame.time - frames[index].time <= maxGap);
}

export async function buildPoseReplay(video: HTMLVideoElement, signal: AbortSignal, onProgress: (progress: number) => void) {
  const { duration, videoWidth, videoHeight } = video;
  if (!Number.isFinite(duration) || duration < minReplaySeconds || duration > maxReplaySeconds || !videoWidth || !videoHeight) {
    throw new ReplayInputError("Choose a clip between half a second and 12 seconds to build a replay.");
  }
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 512 / Math.max(videoWidth, videoHeight));
  const width = canvas.width = Math.max(1, Math.round(videoWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(videoHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Video frame capture unavailable");

  let tracker = await initializeTracker(signal);
  try {
    const samples = Math.max(6, Math.ceil(duration * 10));
    const frames: PoseFrame[] = [];
    for (let index = 0; index < samples; index++) {
      const time = .02 + (duration - .06) * index / (samples - 1);
      if (video.seeking || Math.abs(video.currentTime - time) >= .008) {
        await waitForFrame(video, "seeked", signal, () => { video.currentTime = time; });
      }
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await waitForFrame(video, "loadeddata", signal);
      signal.throwIfAborted();
      context.drawImage(video, 0, 0, width, height);
      // The transferable stays in this browser. Only model/runtime assets are fetched.
      const submit = () => {
        const { buffer } = context.getImageData(0, 0, width, height).data;
        return tracker.exchange({ type: "frame", time, width, height, rgba: buffer as ArrayBuffer }, [buffer]);
      };
      let result: PoseReply;
      try {
        result = await submit();
      } catch (error) {
        if (index > 0 || tracker.compatibility || signal.aborted) throw error;
        tracker.dispose();
        tracker = await compatibilityTracker(signal);
        result = await submit();
      }
      if (result.type === "frame" && result.frame) frames.push(result.frame);
      onProgress((index + 1) / samples);
    }
    if (!reliableSequence(frames, samples, duration)) {
      throw new ReplayInputError("Tracking lost sight of your body. Try a brighter clip with one person fully in frame.");
    }
    return frames;
  } finally {
    tracker.dispose();
    canvas.width = 0;
    canvas.height = 0;
  }
}
