"use client";

import { useEffect, useRef, useState } from "react";
import { Rotate3D, X } from "lucide-react";
import { trainingMuscles, type TrainingMuscle } from "@ascend/shared";
import { exercise3DLibrary } from "@/lib/exercise3DAssets";
import type { ExercisePlayer } from "@/vendor/talktofit";
import { readCoverageModel } from "@/vendor/talktofit/asset";
import { coverageLabelPoints, createCoveragePaint, muscleCoverageLabel, pickTrainingMuscle, trainingCoverageModel } from "./trainingCoverageRegions";
import { TrainingCoverageAtlas } from "./TrainingCoverageAtlas";

const modelURL = "/training-coverage/neutral-male-v1.bin";

export function TrainingCoverage3D({ counts, activityCounts, muscle, angle, onAngleChange, onMuscleChange, coaching, periodTitle }: {
  counts: Record<TrainingMuscle, number>;
  activityCounts?: Record<TrainingMuscle, number>;
  muscle: TrainingMuscle | null;
  angle: "front" | "back";
  onAngleChange: (angle: "front" | "back") => void;
  onMuscleChange: (muscle: TrainingMuscle | null) => void;
  coaching?: boolean;
  periodTitle?: string | null;
}) {
  const [body, setBody] = useState<"loading" | "ready" | "unavailable">("loading");
  const [aligned, setAligned] = useState(true);
  const [labels, setLabels] = useState<{ name: string; left: number; top: number }[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ExercisePlayer>();
  const handlePick = useRef(onMuscleChange);
  useEffect(() => { handlePick.current = onMuscleChange; }, [onMuscleChange]);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => {
      if (!active) return;
      active = false;
      player.current?.dispose();
      player.current = undefined;
      setBody("unavailable");
    };
    const timeout = window.setTimeout(unavailable, 15000);
    target.addEventListener("webglcontextlost", unavailable);
    void Promise.all([
      import("@/vendor/talktofit"), readCoverageModel(modelURL), exercise3DLibrary.skin(trainingCoverageModel),
    ]).then(async ([{ ExercisePlayer }]) => {
      if (!active) return;
      const instance = new ExercisePlayer(target, {
        library: exercise3DLibrary, accent: 0x93ffd0, graphite: true,
        onSurfacePick: (x, y, z) => handlePick.current(pickTrainingMuscle(x, y, z)),
      });
      player.current = instance;
      instance.pause();
      if (await instance.loadCoverageModel(modelURL, trainingCoverageModel) && active) setBody("ready");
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
    if (body === "ready") player.current?.setCoverage(createCoveragePaint(counts, muscle, activityCounts));
  }, [body, counts, muscle, activityCounts]);
  useEffect(() => {
    if (body !== "ready") return;
    player.current?.showFrom([0, 0.07, angle === "front" ? 1 : -1]);
    setAligned(true);
  }, [body, angle]);
  useEffect(() => {
    const instance = player.current;
    const target = canvas.current;
    if (body !== "ready" || !aligned || !instance || !target) return;
    const visible = trainingMuscles.filter(({ id, view }) => view === angle && (counts[id] > 0 || (activityCounts?.[id] ?? 0) > 0))
      .sort((a, b) => {
        if (!coaching && angle === "front") {
          const emphasis = (id: TrainingMuscle) => activityCounts?.adductors && !counts[id]
            ? Number(id === "adductors" || id === "quads") * 2
            : Number(id === "core" || id === "quads");
          return emphasis(b.id) - emphasis(a.id) || counts[b.id] - counts[a.id] || (activityCounts?.[b.id] ?? 0) - (activityCounts?.[a.id] ?? 0);
        }
        return counts[b.id] - counts[a.id] || (activityCounts?.[b.id] ?? 0) - (activityCounts?.[a.id] ?? 0);
      }).slice(0, 2);
    const update = () => setLabels(visible.map(({ id, name }) => ({ name, ...instance.projectCoveragePoint(coverageLabelPoints[id]) })));
    update();
    const size = new ResizeObserver(update);
    size.observe(target);
    return () => size.disconnect();
  }, [body, aligned, angle, counts, activityCounts, coaching]);

  function look(view: "front" | "back") {
    if (view === angle) player.current?.showFrom([0, .07, view === "front" ? 1 : -1]);
    setAligned(true);
    onAngleChange(view);
  }

  const focused = trainingMuscles.find(({ id }) => id === muscle);
  const hasActivityCoverage = Boolean(activityCounts && Object.values(activityCounts).some(count => count > 0));
  const hasSetCoverage = Object.values(counts).some(count => count > 0);
  const angleButtons = (
    <div role="group" aria-label="Body angle" className="flex w-fit rounded-full border border-[#3b4847] bg-[#141a1a]/95 p-0.5">
      {(["front", "back"] as const).map(view => (
        <button key={view} type="button" onClick={() => look(view)} aria-pressed={angle === view}
          className={`ascend-pressable min-h-11 rounded-full px-3 text-xs font-semibold ${angle === view ? "bg-[#83f5bb] text-[#10281e]" : "text-[#d1e1db]"}`}>
          {view === "front" ? "Front" : "Back"}
        </button>
      ))}
    </div>
  );
  return (
    <section aria-label="Training coverage" className="min-w-0 overflow-hidden rounded-2xl bg-[#101516]">
      <div className="relative isolate h-[clamp(18rem,89vw,25rem)] bg-[radial-gradient(ellipse_at_50%_53%,#344442_0%,#1b2425_43%,#101516_82%)] sm:h-[25rem]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-2 h-[32%] overflow-hidden [mask-image:radial-gradient(ellipse_at_50%_57%,black,transparent_76%)]">
          <div className="absolute inset-x-[-25%] inset-y-[-90%] bg-[linear-gradient(#a0ebcb35_1px,transparent_1px),linear-gradient(90deg,#a0ebcb35_1px,transparent_1px)] [background-size:32px_20px] [transform:perspective(150px)_rotateX(58deg)]" />
        </div>
        {body !== "ready" ? (
          <div role="img" aria-label={angle === "front" ? "Front view of training coverage" : "Back view of training coverage"}
            className="pointer-events-none absolute inset-x-10 inset-y-5 flex items-center justify-center">
            <TrainingCoverageAtlas counts={counts} activityCounts={activityCounts} view={angle} muscle={muscle} />
          </div>
        ) : null}
        <canvas ref={canvas} role={body === "ready" ? "img" : undefined}
          aria-label={body === "ready" ? "Rotatable body highlighting training coverage" : undefined}
          onPointerMove={event => { if (aligned && event.buttons) setAligned(false); }}
          onWheel={() => { if (aligned) setAligned(false); }}
          className={`relative block h-full w-full ${body === "ready" ? "touch-none" : "pointer-events-none opacity-0"}`} />
        {coaching ? (
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
            {periodTitle ? <h2 className="line-clamp-2 min-w-0 pt-1 text-base font-semibold leading-tight">{periodTitle}</h2> : <span />}
            <div className="pointer-events-auto shrink-0">{angleButtons}</div>
          </div>
        ) : null}
        {body === "ready" && aligned && !focused ? labels.map(label => (
          <span key={label.name} aria-hidden="true" style={{ left: `${label.left}%`, top: `${label.top}%` }}
            className={`pointer-events-none absolute flex -translate-y-1/2 items-center whitespace-nowrap text-[11px] font-semibold leading-none text-[#f1fcf7] [text-shadow:0_1px_4px_#101516] ${label.left < 50 ? "-translate-x-full flex-row-reverse" : ""}`}>
            <span className="size-1.5 rounded-full bg-[#dcffeb]" />
            <span className="h-px w-4 bg-[#d4eee2] min-[380px]:w-6" />
            <span className="px-1">{label.name}</span>
          </span>
        )) : null}
        {focused ? (
          <div className={`absolute flex items-center rounded-full border border-[#5a826f] bg-[#101918]/95 text-xs font-semibold text-[#e1faeb] ${coaching ? "bottom-3 left-2" : "left-3 top-3"}`}>
            <p role="status" className="px-3">{focused.name} · {muscleCoverageLabel(counts[focused.id], activityCounts?.[focused.id] ?? 0)}</p>
            <button type="button" onClick={() => onMuscleChange(null)} aria-label="Clear muscle selection" className="grid size-11 place-items-center rounded-full"><X size={15} aria-hidden="true" /></button>
          </div>
        ) : null}
        <span className="pointer-events-none absolute bottom-3 right-2 flex items-center gap-1 rounded-full bg-[#0d1415]/95 px-2 py-1 text-xs text-[#d5e3df]">
          {body === "ready" ? <><Rotate3D size={14} aria-hidden="true" />Drag to rotate</>
            : <span role="status">{body === "loading" ? "Loading 3D body…" : "Static preview"}</span>}
        </span>
      </div>
      <div className={`flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-1.5 ${coaching ? "border-t border-[#303939]" : ""}`}>
        {!coaching ? angleButtons : null}
        {(!hasActivityCoverage || hasSetCoverage) ? <span className="flex items-center gap-1.5 text-xs text-[#acc1b9]">
          <span aria-hidden="true" className="h-1 w-5 rounded-full bg-gradient-to-r from-[#395b4e] to-[#9dffca]" />
          {hasActivityCoverage ? "Logged sets" : "Brighter means more sets"}
        </span> : null}
        {hasActivityCoverage ? <span className="flex items-center gap-1.5 text-xs text-[#bcdeef]">
          <span aria-hidden="true" className="h-1 w-5 rounded-full bg-[#80d9ff]" />
          Estimated muscle use
        </span> : null}
      </div>
    </section>
  );
}
