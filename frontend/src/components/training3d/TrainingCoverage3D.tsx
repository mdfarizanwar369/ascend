"use client";

import { useEffect, useRef, useState } from "react";
import { Rotate3D } from "lucide-react";
import { trainingMuscles, type TrainingMuscle } from "@ascend/shared";
import { exercise3DLibrary, prepareExercise3D } from "@/lib/exercise3DAssets";
import type { ExercisePlayer } from "@/vendor/talktofit";
import { regionCoverage } from "./trainingCoverageRegions";
import { TrainingCoverageAtlas } from "./TrainingCoverageAtlas";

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
      const instance = new ExercisePlayer(target, { library: exercise3DLibrary, accent: 0x94ffbc });
      player.current = instance;
      instance.pause();
      if (await instance.load("bodyweight-squat", "female") && active) setBody("ready");
      else unavailable();
    }).catch(unavailable).finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      target.removeEventListener("webglcontextlost", unavailable);
      player.current?.dispose();
      player.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (body === "ready") player.current?.setCoverage((x, y, z) => regionCoverage(x, y, z, counts, muscle));
  }, [body, counts, muscle]);
  useEffect(() => {
    if (body === "ready") player.current?.showFrom([0, 0.07, angle === "front" ? 1 : -1]);
  }, [body, angle]);

  if (!compact) {
    const focused = trainingMuscles.find(({ id }) => id === muscle)?.name;
    return (
      <section className="min-w-0 overflow-hidden rounded-[1.5rem] border border-[#2b4a42] bg-[#0b191e] shadow-[0_18px_45px_rgba(0,0,0,0.28)]">
        <div className="relative isolate h-[19rem] bg-[radial-gradient(ellipse_at_50%_51%,#286551_0%,#153a31_36%,#0b1b21_78%)] sm:h-[26rem]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(164,255,207,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(164,255,207,.08)_1px,transparent_1px)] [background-size:27px_27px] [mask-image:radial-gradient(ellipse_at_center,#000_35%,transparent_86%)]" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-[24%] top-[15%] aspect-square rounded-full border border-[#8bf4c2]/15 shadow-[0_0_45px_rgba(88,235,172,0.14)]" />
          {body !== "ready" ? <div role="img" aria-label={angle === "front" ? "Front view of training coverage" : "Back view of training coverage"}
            className="pointer-events-none absolute inset-x-12 inset-y-7 flex items-center justify-center">
            <TrainingCoverageAtlas counts={counts} view={angle} muscle={muscle} />
          </div> : null}
          <canvas ref={canvas} role={body === "ready" ? "img" : undefined}
            aria-label={body === "ready" ? "Rotatable body highlighting training coverage" : undefined}
            className={`relative block h-full w-full ${body === "ready" ? "touch-none" : "pointer-events-none opacity-0"}`} />
          <h2 className="pointer-events-none absolute left-3 top-3 rounded-full border border-[#6ab69c]/30 bg-[#0c2226]/95 px-2.5 py-1 text-xs font-semibold text-[#e2fff1]">
            {focused ?? "Training coverage"}
          </h2>
          <span className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-[#071719]/95 px-2.5 py-1 text-xs text-[#d0e9df]">
            {body === "ready" ? <><Rotate3D size={14} aria-hidden="true" />Drag to rotate</>
              : <span role="status">{body === "loading" ? "Loading 3D body…" : "Static preview"}</span>}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[#29443d] px-3 py-2">
          <div role="group" aria-label="Body angle" className="flex rounded-xl border border-[#324f47] bg-[#081317] p-0.5">
            {(["front", "back"] as const).map(view => (
              <button key={view} type="button" onClick={() => onAngleChange(view)} aria-pressed={angle === view}
                className={`ascend-pressable min-h-11 rounded-lg px-3 text-xs font-semibold ${angle === view ? "bg-[#a3f8cb] text-[#102821]" : "text-[#c7e1d8]"}`}>
                {view === "front" ? "Front" : "Back"}
              </button>
            ))}
          </div>
          <span className="flex items-center gap-1.5 text-xs text-[#b3cfc6]">
            <span aria-hidden="true" className="h-1.5 w-6 rounded-full bg-gradient-to-r from-[#325c50] to-[#abffcc]" />
            Brighter means more sets
          </span>
        </div>
      </section>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <h2 className="p-4 text-sm font-semibold">Training coverage</h2>
      <div className="relative h-72 bg-[radial-gradient(ellipse_at_50%_44%,#245d4c,#102822_53%,#0b181e_86%)] sm:h-96">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(164,255,207,.06)_1px,transparent_1px),linear-gradient(90deg,rgba(164,255,207,.06)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:linear-gradient(transparent,#000_65%,transparent)]" />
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
