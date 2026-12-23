"use client";

import { Check, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

export function BusyIcon() {
  return <LoaderCircle size={20} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />;
}

export function FeedbackRing({ tone, percent = 100, children }: {
  tone: "fuel" | "move" | "recover";
  percent?: number;
  children?: ReactNode;
}) {
  const progress = Math.min(100, Math.max(0, percent));
  return (
    <span className="ascend-feedback-ring relative grid h-14 w-14 shrink-0 place-items-center rounded-full bg-ink text-sm font-bold"
      data-tone={tone} aria-hidden="true">
      <svg viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="4" className="absolute inset-0 h-full w-full -rotate-90">
        <circle cx="28" cy="28" r="25" opacity=".16" />
        <circle cx="28" cy="28" r="25" pathLength="100" strokeLinecap="round" strokeDasharray="100"
          strokeDashoffset={100 - progress} className="ascend-feedback-arc" opacity={progress ? 1 : 0} />
      </svg>
      <span className="ascend-feedback-mark" key={progress}>{children ?? <Check size={24} strokeWidth={2.6} />}</span>
    </span>
  );
}
