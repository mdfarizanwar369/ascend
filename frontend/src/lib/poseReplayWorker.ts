import { FilesetResolver, PoseLandmarker, type PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import type { PoseFrame, PoseReply, PoseRequest } from "./poseReplayTypes";

let detector: PoseLandmarker | undefined;

function confirmedPose(result: PoseLandmarkerResult, time: number, aspect: number): PoseFrame | null {
  const world = result.worldLandmarks[0];
  const image = result.landmarks[0];
  if (world?.length !== 33 || image?.length !== 33) return null;
  const visible = (id: number) => image[id].visibility >= .35;
  const torso = visible(11) && visible(23) || visible(12) && visible(24);
  const leg = [23, 25, 27].every(visible) || [24, 26, 28].every(visible);
  const arm = [11, 13, 15].every(visible) || [12, 14, 16].every(visible);
  if (!torso || !leg || !arm || !world.every(({ x, y, z }) => [x, y, z].every(Number.isFinite))) return null;
  const imageCenter = (a: number, b: number) => [(image[a].x + image[b].x) * aspect / 2, (image[a].y + image[b].y) / 2] as [number, number];
  const imageHip = imageCenter(23, 24);
  const imageShoulder = imageCenter(11, 12);
  const imageSpan = Math.hypot(imageShoulder[0] - imageHip[0], imageShoulder[1] - imageHip[1]);
  if (!imageHip.every(Number.isFinite) || !Number.isFinite(imageSpan) || imageSpan < .045) return null;
  const worldSpan = Math.hypot(
    (world[11].x + world[12].x - world[23].x - world[24].x) / 2,
    (world[11].y + world[12].y - world[23].y - world[24].y) / 2,
    (world[11].z + world[12].z - world[23].z - world[24].z) / 2,
  );
  return {
    time, imageHip,
    translationScale: Math.max(.7, Math.min(5, worldSpan / imageSpan)),
    points: world.map(({ x, y, z }) => [x, -y, -z]),
  };
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PoseRequest>) => void) | null;
  postMessage: (message: PoseReply) => void;
};
const isFrame = typeof document !== "undefined";
const send = (message: PoseReply) => {
  if (isFrame) window.parent.postMessage(message, window.location.origin);
  else scope.postMessage(message);
};

scope.onmessage = async ({ data, origin, source }) => {
  if (isFrame && (window.parent === window || source !== window.parent || origin !== window.location.origin)) return;
  try {
    if (data.type === "start") {
      const assets = new URL(".", self.location.href);
      const vision = await FilesetResolver.forVisionTasks(new URL("wasm", assets).href);
      detector = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: new URL("pose_landmarker_full.task", assets).href,
          delegate: "CPU",
        },
        canvas: isFrame ? document.createElement("canvas") : new OffscreenCanvas(1, 1),
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: .5,
        minPosePresenceConfidence: .5,
        minTrackingConfidence: .5,
      });
      send({ type: "ready" });
      return;
    }
    if (!detector) throw new Error("Tracking was not initialized");
    const { time, width, height, rgba } = data;
    const image = new ImageData(new Uint8ClampedArray(rgba), width, height);
    const detected = detector.detectForVideo(image, Math.round(time * 1000));
    send({ type: "frame", frame: confirmedPose(detected, time, width / height) });
  } catch {
    detector?.close();
    detector = undefined;
    send({ type: "failed" });
  }
};
