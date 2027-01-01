export type PosePoint = [number, number, number];

export type PoseFrame = {
  time: number;
  points: PosePoint[];
  imageHip: [number, number];
  translationScale: number;
};

export type PoseRequest =
  | { type: "start" }
  | { type: "frame"; time: number; width: number; height: number; rgba: ArrayBuffer };

export type PoseReply =
  | { type: "ready" }
  | { type: "frame"; frame: PoseFrame | null }
  | { type: "failed" };
