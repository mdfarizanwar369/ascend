"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { useRef, type Ref } from "react";
import s from "./landing.module.css";

// Screens captured from the release UI with demo accounts at 414 x 884, @2x.
// Keep the complete viewport available, even when the page shows a tilted detail.
export const screens = [
  { name: "today", label: "Today", description: "The Today dashboard shows Fuel, Move and Recover." },
  { name: "meal", label: "Meals", description: "Meal logging shows daily totals and the meal camera." },
  { name: "workout", label: "Workouts", description: "Zoe’s workout planner asks how much time you have." },
  { name: "coach", label: "Coach Zoe", description: "Zoe’s daily insight and quick coaching actions." },
  { name: "trainer", label: "Trainer", description: "The trainer’s daily queue shows follow-ups and messages." },
  { name: "owner", label: "Gym owner", description: "The owner’s business brief shows club activity." }
] as const;

export type ScreenName = typeof screens[number]["name"];

export function AppScreen({ name, priority = false }: { name: ScreenName; priority?: boolean }) {
  const screen = screens.find(s => s.name === name)!;
  return (
    <Image src={`/landing/${name}.webp`} width={828} height={1768} unoptimized
      priority={priority} alt={screen.description} draggable={false} />
  );
}

export function ExpandScreen({ name, onStep, compact = false, trigger }: {
  name: ScreenName; onStep?: (by: number) => void; compact?: boolean; trigger?: Ref<HTMLButtonElement>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const screen = screens.find(s => s.name === name)!;
  return (
    <>
      <button ref={trigger} type="button" className={compact ? s.zoom : s.expand}
        onClick={() => modal.current?.showModal()}
        aria-label={`Enlarge ${screen.label} screen`} aria-haspopup="dialog">
        <Maximize2 size={16} />{!compact && "View screen"}
      </button>
      <dialog ref={modal} className={s.viewer} aria-label="Ascend screen preview"
        onClick={e => { if (e.target === e.currentTarget) modal.current?.close(); }}
        onKeyDown={e => {
          if (e.key === "ArrowRight") onStep?.(1);
          if (e.key === "ArrowLeft") onStep?.(-1);
        }}>
        <div className={s.viewerContent}>
          <div>
            <span aria-live="polite">{screen.label} <small>Demo data</small></span>
            <button type="button" aria-label="Close preview" onClick={() => modal.current?.close()}><X size={22} /></button>
          </div>
          <AppScreen name={name} />
          {onStep && <div>
            <button type="button" onClick={() => onStep(-1)}><ChevronLeft size={18} />Previous</button>
            <button type="button" onClick={() => onStep(1)}>Next<ChevronRight size={18} /></button>
          </div>}
        </div>
      </dialog>
    </>
  );
}
