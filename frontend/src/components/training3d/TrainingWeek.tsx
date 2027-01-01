"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TrainingWeek3D } from "@ascend/shared";
import { getTrainingWeek3D } from "@/lib/ascendApi";
import { TrainingRecap } from "./TrainingRecap";
import { shiftTrainingDay, trainingDayLabel } from "./trainingWeekDates";

const weekArrow = "ascend-pressable inline-grid size-11 place-items-center rounded-xl border border-[#344343] bg-[#161d1e] text-[#ddf7e8] transition-colors hover:border-[#83f5bb] disabled:opacity-40";

function emptyTrainingWeek(): TrainingWeek3D {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const monday = shiftTrainingDay(date, -((now.getUTCDay() + 6) % 7));
  return { weekStart: monday, currentWeekStart: monday, timezone: "UTC", truncated: false, sessions: [] };
}

type WeekRequest = { day?: string; workoutId?: string };

export function TrainingWeek({ workoutId, emptyPreview = false }: { workoutId?: string; emptyPreview?: boolean }) {
  const [week, setWeek] = useState<TrainingWeek3D | null>(() => emptyPreview ? emptyTrainingWeek() : null);
  const [request, setRequest] = useState<WeekRequest>({ workoutId });
  const [loading, setLoading] = useState(!emptyPreview);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (emptyPreview) return;
    const controller = new AbortController();
    void getTrainingWeek3D(request.day, controller.signal, request.workoutId).then(data => {
      if (!controller.signal.aborted) setWeek(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [emptyPreview, request]);

  function load(next: WeekRequest) {
    setLoading(true);
    setFailed(false);
    setRequest(next);
  }

  return (
    <section className="grid gap-3 text-[#eff7f3]">
      <header className="border-b border-[#2f3839] pb-2.5">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h1 className="text-[clamp(1.7rem,7.3vw,2.7rem)] font-semibold leading-tight tracking-[-0.045em]">Your Week in 3D</h1>
          {week && !emptyPreview ? (
            <div role="group" aria-label="Training week" className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-center sm:w-auto">
              <button type="button" className={weekArrow} disabled={loading || week.weekStart <= "2000-01-03"} aria-label="Previous week" onClick={() => load({ day: shiftTrainingDay(week.weekStart, -7) })}>
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
              <p className="text-sm font-semibold tabular-nums text-[#d6e7df] sm:min-w-[8.5rem]">
                {trainingDayLabel(week.weekStart)} – {trainingDayLabel(shiftTrainingDay(week.weekStart, 6))}
              </p>
              <button type="button" className={weekArrow} disabled={loading || week.weekStart >= week.currentWeekStart} aria-label="Next week" onClick={() => load({ day: shiftTrainingDay(week.weekStart, 7) })}>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </header>
      {loading ? <p role="status" className="text-sm text-[#c0d3ca]">Loading workouts…</p> : null}
      {failed ? (
        <div className="rounded-xl border border-[#344343] bg-[#161d1e] p-3">
          <p role="status" className="text-sm text-[#c0d3ca]">Couldn’t load your workouts.</p>
          <button type="button" className="ascend-pressable mt-2 min-h-11 rounded-xl bg-[#83f5bb] px-3 text-sm font-semibold text-[#102821]" onClick={() => load({ ...request })}>Retry loading workouts</button>
          {request.workoutId ? <button type="button" onClick={() => load({})} className="ml-3 min-h-11 text-sm text-[#a5efc5]">View current week</button> : null}
        </div>
      ) : null}
      {week && !loading && !failed && week.sessions.length === 0 && !week.selectedWorkout ? (
        <div className="rounded-xl border border-[#344343] bg-[#161d1e] p-4">
          {emptyPreview ? <p className="mb-2 text-xs font-medium text-[#a5efc5]">Empty-week preview</p> : null}
          <h2 className="font-semibold">No workouts logged this week</h2>
          <p className="mt-1 text-sm text-[#c0d3ca]">Log an exercise with completed sets to see where you trained.</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link href="/burn-log?mode=detailed" prefetch={false}
              className="ascend-pressable inline-flex min-h-11 items-center rounded-xl bg-[#83f5bb] px-3 text-sm font-semibold text-[#102821]">Log a workout</Link>
            {emptyPreview ? <Link href="/training-3d" prefetch={false} className="inline-flex min-h-11 items-center text-sm text-[#a5efc5]">View my week</Link> : null}
          </div>
        </div>
      ) : null}
      {week ? <div hidden={loading || failed}><TrainingRecap key={`${week.weekStart}:${week.selectedWorkout?.id ?? "week"}`} week={week} /></div> : null}
    </section>
  );
}
