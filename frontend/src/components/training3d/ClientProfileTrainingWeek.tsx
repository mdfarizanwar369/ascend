"use client";

import { useEffect, useState } from "react";
import type { CoachingClientTrainingDetail } from "@ascend/shared";
import { getCoachingClientTrainingDetail } from "@/lib/ascendApi";
import { TrainingRecap } from "./TrainingRecap";
import { shiftTrainingDay, trainingDayLabel } from "./trainingWeekDates";

export function ClientProfileTrainingWeek({ clientId }: { clientId: string }) {
  const [week, setWeek] = useState<CoachingClientTrainingDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void getCoachingClientTrainingDetail(clientId, {}, controller.signal).then(detail => {
      if (!controller.signal.aborted) setWeek(detail);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [clientId, attempt]);

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-4xl gap-3 pt-3 text-[#eff7f3]">
      {week ? (
        <>
          <header className="border-b border-[#2f3839] pb-2.5">
            <p className="text-sm font-semibold text-[#a5efc5]">Weekly 3D</p>
            <h1 className="mt-1 break-words text-[clamp(1.7rem,7.3vw,2.6rem)] font-semibold leading-tight tracking-[-0.04em]">{week.clientName}</h1>
            <p className="mt-1 text-sm text-[#bbcbc6]">
              {trainingDayLabel(week.weekStart)} – {trainingDayLabel(shiftTrainingDay(week.weekStart, 6))}
            </p>
          </header>
          {week.sessions.length ? <TrainingRecap week={week} coaching />
            : <p className="rounded-xl border border-[#344343] bg-[#161d1e] p-3 text-sm text-[#bacbc3]">No workouts with exercise details were logged this week.</p>}
        </>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#344343] bg-[#161d1e] p-3 text-sm">
          <p role="alert" className="text-[#c5d7ce]">Couldn’t load this client’s weekly workouts.</p>
          <button type="button" className="ascend-pressable min-h-11 rounded-lg border border-line px-3 font-semibold"
            onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Try again</button>
        </div>
      ) : <p role="status" className="text-sm text-[#c5d7ce]">Loading weekly workouts…</p>}
    </div>
  );
}
