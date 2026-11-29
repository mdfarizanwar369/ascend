"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import type { TrainerSessionActivitySummary } from "@ascend/shared";
import { PtWellbeingSummary } from "@/components/bookings/PtWellbeingCheckIn";
import { getWorksheetSessionCheckIn } from "@/lib/ascendApi";

type CheckIn = Awaited<ReturnType<typeof getWorksheetSessionCheckIn>>["checkIn"];

export function WorksheetActivitySummary({ activity, clientId, bookingId }: {
  activity: TrainerSessionActivitySummary | null;
  clientId: string;
  bookingId?: string;
}) {
  const [checkIn, setCheckIn] = useState<CheckIn>(null);

  useEffect(() => {
    const appointmentId = bookingId;
    if (!appointmentId) return;
    let request: AbortController | undefined;
    let hasCheckIn = false;
    let expires: number | undefined;
    function show(value: CheckIn) {
      window.clearTimeout(expires);
      const remaining = value ? new Date(value.expiresAt).getTime() - Date.now() : 0;
      hasCheckIn = remaining > 0;
      setCheckIn(hasCheckIn ? value : null);
      if (hasCheckIn) expires = window.setTimeout(() => show(null), remaining);
    }
    const refresh = () => {
      request?.abort();
      if (document.hidden) {
        show(null);
        return;
      }
      const next = new AbortController();
      request = next;
      void getWorksheetSessionCheckIn(clientId, appointmentId, next.signal)
        .then(({ checkIn: latest }) => { if (!next.signal.aborted) show(latest); })
        .catch(() => { if (!next.signal.aborted) show(null); });
    };
    refresh();
    const poll = window.setInterval(() => { if (hasCheckIn) refresh(); }, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request?.abort();
      window.clearTimeout(expires);
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [bookingId, clientId]);

  if (!activity && !checkIn) return null;
  const dailyWater = activity?.waterLoggedDays ? activity.waterTotalMl / activity.waterLoggedDays : 0;
  const water = dailyWater >= 1000 ? `${(dailyWater / 1000).toFixed(1)} L` : `${Math.round(dailyWater)} ml`;
  const metrics = activity ? [
    { label: "Workouts", value: activity.workoutCount ? `${activity.workoutCount} logged` : "No log" },
    { label: "Food", value: activity.foodLoggedDays ? `${activity.foodLoggedDays} ${activity.foodLoggedDays === 1 ? "day" : "days"} logged` : "No log" },
    { label: "Water", value: activity.waterLoggedDays ? water : "No log", detail: activity.waterLoggedDays ? "Avg on logged days" : undefined }
  ] : [];

  return (
    <section aria-labelledby="worksheet-activity-title" className="ascend-workspace-section border-lime/25 p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-lime/10 text-lime"><Activity size={17} aria-hidden /></span>
        <h2 id="worksheet-activity-title" className="flex-1 text-base font-semibold">{activity ? "Since last session" : "Before your session"}</h2>
        {activity ? <time dateTime={activity.since} className="text-xs text-zinc-400">
          {new Date(activity.since).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </time> : null}
      </div>
      {activity ? <dl className="mt-3 grid grid-cols-3 gap-2">
        {metrics.map(({ label, value, detail }) => (
          <div key={label} className="min-w-0 rounded-lg border border-line bg-ink/70 px-2.5 py-2">
            <dt className="text-xs text-zinc-400">{label}</dt>
            <dd className="mt-1 text-sm font-semibold leading-5 tabular-nums text-white">
              {value}{detail ? <span className="block text-[11px] font-normal leading-4 text-zinc-400">{detail}</span> : null}
            </dd>
          </div>
        ))}
      </dl> : null}
      {checkIn ? <div className="mt-3"><PtWellbeingSummary value={checkIn} trainer /></div> : null}
    </section>
  );
}
