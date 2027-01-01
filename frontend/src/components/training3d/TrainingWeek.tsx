"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TrainingWeek3D } from "@ascend/shared";
import { getTrainingWeek3D } from "@/lib/ascendApi";
import { TrainingRecap } from "./TrainingRecap";
import { shiftTrainingDay, trainingDayLabel } from "./trainingWeekDates";

const weekArrow = "ascend-pressable inline-grid size-11 place-items-center rounded-xl border border-[#344343] bg-[#161d1e] text-[#ddf7e8] transition-colors hover:border-[#83f5bb] disabled:opacity-40";

export function TrainingWeek() {
  const [week, setWeek] = useState<TrainingWeek3D | null>(null);
  const [request, setRequest] = useState({ day: undefined as string | undefined });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getTrainingWeek3D(request.day, controller.signal).then(data => {
      if (!controller.signal.aborted) setWeek(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [request]);

  function goTo(day: string | undefined) {
    setLoading(true);
    setFailed(false);
    setRequest({ day });
  }

  return (
    <section className="grid gap-3 text-[#eff7f3]">
      <header className="border-b border-[#2f3839] pb-2.5">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h1 className="text-[clamp(1.7rem,7.3vw,2.7rem)] font-semibold leading-tight tracking-[-0.045em]">Your Week in 3D</h1>
          {week ? (
            <div role="group" aria-label="Training week" className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-center sm:w-auto">
              <button type="button" className={weekArrow} disabled={loading || week.weekStart <= "2000-01-03"} aria-label="Previous week" onClick={() => goTo(shiftTrainingDay(week.weekStart, -7))}>
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
              <p className="text-sm font-semibold tabular-nums text-[#d6e7df] sm:min-w-[8.5rem]">
                {trainingDayLabel(week.weekStart)} – {trainingDayLabel(shiftTrainingDay(week.weekStart, 6))}
              </p>
              <button type="button" className={weekArrow} disabled={loading || week.weekStart >= week.currentWeekStart} aria-label="Next week" onClick={() => goTo(shiftTrainingDay(week.weekStart, 7))}>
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
          <button type="button" className="ascend-pressable mt-2 min-h-11 rounded-xl bg-[#83f5bb] px-3 text-sm font-semibold text-[#102821]" onClick={() => goTo(request.day)}>Retry loading workouts</button>
        </div>
      ) : null}
      {week ? <div hidden={loading || failed}><TrainingRecap key={week.weekStart} week={week} /></div> : null}
    </section>
  );
}
