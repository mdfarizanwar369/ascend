"use client";

import { useEffect, useRef, useState } from "react";
import type { TrainingMuscle } from "@ascend/shared";
import { exercise3DLibrary, prepareExercise3D } from "@/lib/exercise3DAssets";
import type { ExercisePlayer } from "@/vendor/talktofit";
import { regionCoverage } from "./trainingCoverageRegions";

const button = "min-h-11 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40";

export function TrainingCoverage3D({ counts, muscle, angle, onAngleChange, compact = false }: {
  counts: Record<TrainingMuscle, number>;
  muscle: TrainingMuscle | null;
  angle: "front" | "back";
  onAngleChange: (angle: "front" | "back") => void;
  compact?: boolean;
}) {
  const [body, setBody] = useState<"loading" | "ready" | "unavailable">("loading");
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ExercisePlayer>();

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => { if (active) setBody("unavailable"); };
    const timeout = window.setTimeout(unavailable, 15000);
    target.addEventListener("webglcontextlost", unavailable);
    void prepareExercise3D("bodyweight-squat", "female").then(async ({ ExercisePlayer }) => {
      if (!active) return;
      const instance = new ExercisePlayer(target, { library: exercise3DLibrary, accent: compact ? 0x94ffbc : 0xc4f584 });
      player.current = instance;
      instance.pause();
      if (await instance.load("bodyweight-squat", "female") && active) setBody("ready");
    }).catch(unavailable).finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      target.removeEventListener("webglcontextlost", unavailable);
      player.current?.dispose();
      player.current = undefined;
    };
  }, [compact]);

  useEffect(() => {
    if (body === "ready") player.current?.setCoverage((x, y, z) => regionCoverage(x, y, z, counts, muscle));
  }, [body, counts, muscle]);
  useEffect(() => {
    if (body === "ready") player.current?.showFrom([0, 0.07, angle === "front" ? 1 : -1]);
  }, [body, angle]);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <h2 className="p-4 text-sm font-semibold">Training coverage</h2>
      <div className={`relative ${compact
        ? "h-72 bg-[radial-gradient(ellipse_at_50%_44%,#245d4c,#102822_53%,#0b181e_86%)] sm:h-96"
        : "h-80 bg-[radial-gradient(ellipse_at_50%_35%,#314d39,#111a17_78%)]"}`}>
        {compact ? <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(164,255,207,.06)_1px,transparent_1px),linear-gradient(90deg,rgba(164,255,207,.06)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:linear-gradient(transparent,#000_65%,transparent)]" /> : null}
        <canvas ref={canvas} role="img" aria-label="Rotatable body highlighting training coverage" className="block h-full w-full touch-none" />
        {body !== "ready" ? <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-sm text-zinc-200">
          {body === "loading" ? "Loading 3D body…" : "The muscle list is available below. 3D could not open."}
        </p> : <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-zinc-300">Drag to rotate</p>}
      </div>
      <div className="flex items-center justify-between gap-2 p-3">
        <div className="flex gap-2">
          {(["front", "back"] as const).map(view => <button key={view} type="button" className={button}
            disabled={body !== "ready"} aria-pressed={angle === view} onClick={() => onAngleChange(view)}>{view === "front" ? "Front" : "Back"}</button>)}
        </div>
        <span className="text-xs text-zinc-300">Brighter means more sets</span>
      </div>
    </div>
  );
}
