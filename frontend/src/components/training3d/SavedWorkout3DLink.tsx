import Link from "next/link";
import { ArrowRight, Box } from "lucide-react";

export function SavedWorkout3DLink({ workoutId, from }: { workoutId?: string; from: "coach" | "log" | "activity" }) {
  if (!workoutId) return null;
  return (
    <Link prefetch={false} href={`/training-3d?${new URLSearchParams({ workout: workoutId, from })}`}
      className="ascend-pressable mt-3 flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[#42725d] bg-[#162d24] px-3 text-sm font-semibold text-[#bcf8d7]">
      <span className="flex min-w-0 items-center gap-2"><Box size={17} className="shrink-0" aria-hidden="true" />{from === "activity" ? "See this activity in 3D" : "See this workout in 3D"}</span>
      <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
    </Link>
  );
}
