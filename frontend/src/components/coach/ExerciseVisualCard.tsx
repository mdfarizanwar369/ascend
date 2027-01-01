"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { ExerciseVisual } from "@ascend/shared";
import { recordWorkoutVisualEvent } from "@/lib/ascendApi";
import { prepareExercise3D, type Exercise3DId } from "@/lib/exercise3DAssets";
import { Exercise3DPlayer, type Exercise3DState } from "./Exercise3DPlayer";

type Props = {
  exercise: Omit<ExerciseVisual, "images"> & { images?: ExerciseVisual["images"] };
  variationOf?: string;
  reportingEnabled?: boolean;
  exercise3D?: Exercise3DId;
  comparisonEnabled?: boolean;
  comparisonSource?: "library" | number;
  restoreFocus?: boolean;
};

export function ExerciseVisualCard({ exercise, variationOf, reportingEnabled = true, exercise3D, comparisonEnabled = false, comparisonSource, restoreFocus = false }: Props) {
  const [failed, setFailed] = useState(false);
  const [reported, setReported] = useState(false);
  const [state3D, setState3D] = useState<Exercise3DState>("closed");
  const failureReported = useRef(false);
  const watchButton = useRef<HTMLButtonElement>(null);
  const compareLink = useRef<HTMLAnchorElement>(null);
  const show3D = Boolean(exercise3D) && state3D === "ready";
  const loading3D = Boolean(exercise3D) && state3D === "loading";
  const demoSource = exercise3D?.startsWith("ascend-v1-") ? "Ascend" : "TalktoFit";
  const comparisonQuery = new URLSearchParams({ view: "compare", exercise: exercise3D ?? "" });
  if (comparisonSource === "library") comparisonQuery.set("from", "library");
  if (typeof comparisonSource === "number") {
    comparisonQuery.set("from", "workout");
    comparisonQuery.set("step", String(comparisonSource));
  }

  useEffect(() => {
    if (!restoreFocus || !compareLink.current) return;
    compareLink.current.focus({ preventScroll: true });
    compareLink.current.scrollIntoView({ block: "center" });
  }, [restoreFocus]);

  useEffect(() => {
    if (!exercise3D || !watchButton.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void prepareExercise3D(exercise3D).catch(() => undefined);
    }, { rootMargin: "160px" });
    observer.observe(watchButton.current);
    return () => observer.disconnect();
  }, [exercise3D]);

  function handleError() {
    setFailed(true);
    if (reportingEnabled && !failureReported.current) {
      failureReported.current = true;
      void recordWorkoutVisualEvent("image_load_failure", exercise.id).catch(() => undefined);
    }
  }

  const images = exercise.images?.kind === "pair"
    ? [{ src: exercise.images.start, label: "Start" }, { src: exercise.images.peak, label: "Peak" }]
    : exercise.images ? [{ src: exercise.images.main, label: "Position" }] : [];

  return (
    <div className="mt-3 rounded-xl border border-line bg-surface/80 p-2.5 text-zinc-200">
      {!show3D && images.length > 0 ? (failed ? <p role="status" className="text-xs text-zinc-400">Illustration unavailable. Follow the instructions below.</p> : <div className={`grid gap-2 ${images.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
        {images.map(({ src, label }) => (
          <figure key={src} className="min-w-0 overflow-hidden rounded-lg bg-surface">
            <div className="relative aspect-square">
            <Image src={src} alt={`${exercise.canonicalName}${label === "Position" ? " position" : `: ${label.toLowerCase()} position`}`} width={512} height={512}
              sizes={images.length === 2 ? "(max-width: 480px) 38vw, 180px" : "(max-width: 480px) 76vw, 360px"}
              className="mx-auto aspect-square max-h-64 w-full object-contain"
              loading="lazy" unoptimized onError={handleError} />
            </div>
            <figcaption className="bg-surface px-2 py-1 text-center text-[10px] font-bold uppercase tracking-widest text-zinc-400">{label}</figcaption>
          </figure>
        ))}
      </div>) : null}
      {exercise3D && (loading3D || show3D) ? <Exercise3DPlayer id={exercise3D} name={exercise.canonicalName} ready={show3D} onStateChange={setState3D} /> : null}
      {exercise3D ? <div className="mt-2">
        {loading3D ? <p role="status" className="text-xs text-zinc-400">Loading 3D demo…</p> : null}
        {state3D === "unavailable" ? <p role="status" className="text-xs text-zinc-400">3D demo unavailable. {failed || !images.length ? "Follow the instructions below." : "Showing the illustrations."}</p> : null}
        <button ref={watchButton} type="button" className="min-h-11 rounded-lg border border-line px-3 text-xs font-semibold text-zinc-100" onClick={() => setState3D(show3D || loading3D ? "closed" : "loading")}>
          {show3D ? "Show illustrations" : loading3D ? "Cancel 3D" : state3D === "unavailable" ? "Retry 3D" : "Watch in 3D"}
        </button>
        {comparisonEnabled ? <Link ref={compareLink} href={`/training-3d?${comparisonQuery}`} prefetch={false}
          className="ml-2 inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-xs font-semibold text-lime">
          Compare with Zoe
        </Link> : null}
      </div> : null}
      <div className="mt-2 text-xs leading-5 text-zinc-300">
        {variationOf && variationOf.toLocaleLowerCase("en-US") !== exercise.canonicalName.toLocaleLowerCase("en-US") ? <p className="mb-1 text-zinc-400">Illustrated variation: {exercise.canonicalName}</p> : null}
        <p><span className="font-semibold text-zinc-100">Equipment:</span> {exercise.equipment} · <span className="font-semibold text-zinc-100">Targets:</span> {exercise.targetMuscles}</p>
        <p className="mt-1">{exercise.instructions}</p>
        <p className="mt-1 text-zinc-400"><span className="font-semibold text-zinc-100">Form cue:</span> {exercise.cue}</p>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-[11px]">
        <span className="text-zinc-400">{show3D ? `${demoSource} 3D demonstration` : failed || !images.length ? "Ascend exercise coaching" : "Original Ascend exercise visual"}</span>
        {reportingEnabled && !failed && images.length > 0 ? <button type="button" disabled={reported} className="text-zinc-400 underline underline-offset-2 disabled:no-underline" onClick={() => {
          void recordWorkoutVisualEvent("incorrect_mapping_report", exercise.id).then(() => setReported(true)).catch(() => undefined);
        }}>{reported ? "Report sent" : "Report incorrect visual"}</button> : null}
      </div>
    </div>
  );
}
