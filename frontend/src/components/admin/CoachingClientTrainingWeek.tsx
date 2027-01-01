"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { trainingMuscles, type CoachingClientTrainingWeek, type TrainingWeek3D } from "@ascend/shared";
import { getCoachingClientTrainingDetail, getCoachingClientTrainingWeek } from "@/lib/ascendApi";
import { TrainingRecap } from "@/components/training3d/TrainingRecap";
import { TrainingCoverageAtlas } from "@/components/training3d/TrainingCoverageAtlas";
import { shiftTrainingDay, trainingDayLabel } from "@/components/training3d/trainingWeekDates";

type Client = CoachingClientTrainingWeek["clients"][number];
type WeekRequest = { weekStart?: string; page: number; search: string };
const control = "ascend-pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-white disabled:opacity-40";
const stageBackground = "bg-[radial-gradient(ellipse_at_50%_48%,#344443_0%,#1d2727_42%,#121819_85%)]";

function ClientCard({ client, onOpen }: { client: Client; onOpen: () => void }) {
  const strongest = trainingMuscles.filter(({ id }) => client.muscles[id] > 0)
    .sort((left, right) => client.muscles[right.id] - client.muscles[left.id]).slice(0, 3);

  return (
    <button id={`weekly-3d-client-${client.id}`} type="button" onClick={onOpen} aria-label={`View ${client.name} in 3D`}
      className="ascend-pressable group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#344042] bg-[#151c1d] text-left transition-colors hover:border-[#83f5bb] focus-visible:border-[#83f5bb]">
      <span className={`relative flex min-h-28 w-full items-end justify-center px-0.5 pt-1 sm:min-h-36 ${stageBackground}`}>
        <TrainingCoverageAtlas counts={client.muscles} />
      </span>
      <span className="flex w-full flex-1 flex-col border-t border-[#344042] px-2.5 pb-2.5 pt-2 sm:px-3.5">
        <span className="flex items-center justify-between gap-1">
          <span className="min-w-0 break-words text-sm font-semibold leading-tight text-[#f0f8f4]">{client.name}</span>
          <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-[#9ab1a8]" />
        </span>
        <span className="mt-1 tabular-nums text-[11px] leading-4 text-[#bfcfc8]">
          {client.workouts ? `${client.workouts} ${client.workouts === 1 ? "workout" : "workouts"} · ${client.sets} sets` : "No detailed workouts logged"}
        </span>
        {strongest.length ? <span className="mt-1 text-[11px] font-medium leading-4 text-[#99edbe]">{strongest.map(({ name }) => name).join(" · ")}</span> : null}
        {client.latestWorkoutDay ? <span className="mt-0.5 text-[11px] text-[#bfcfc8]">Last logged {trainingDayLabel(client.latestWorkoutDay)}</span> : null}
      </span>
    </button>
  );
}

function ClientCoverage({ gymId, weekStart, client, onBack }: {
  gymId: string; weekStart: string; client: Client; onBack: () => void;
}) {
  const [week, setWeek] = useState<TrainingWeek3D | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getCoachingClientTrainingDetail(client.id, { gymId, weekStart }, controller.signal).then(detail => {
      if (!controller.signal.aborted) setWeek(detail);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [gymId, client.id, weekStart, attempt]);

  return (
    <div className="grid min-w-0 gap-3">
      <header className="border-b border-[#2f3839] pb-2.5">
        <button type="button" onClick={onBack} aria-label="Back to clients"
          className="ascend-pressable inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[#c7dbd2]">
          <ArrowLeft size={16} aria-hidden="true" />Clients
        </button>
        <h3 ref={heading} tabIndex={-1} className="scroll-mt-36 break-words text-[clamp(1.7rem,7.3vw,2.6rem)] font-semibold leading-tight tracking-[-0.04em] text-[#eff7f3]">{client.name}</h3>
        <p className="mt-1 text-sm text-[#bbcbc6]">{trainingDayLabel(weekStart)} – {trainingDayLabel(shiftTrainingDay(weekStart, 6))}</p>
      </header>
      {failed ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert" className="text-[#c5d7ce]">Couldn’t load this client’s daily workouts.</p>
          <button type="button" className={control} onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Try again</button>
        </div>
      ) : !week ? <p role="status" className="text-sm text-[#c5d7ce]">Loading daily workouts…</p> : null}
      {(week?.sessions.length ?? client.workouts) ? <TrainingRecap week={week} preview={client} />
        : <p className="rounded-xl border border-[#344343] bg-[#161d1e] p-3 text-sm text-[#bacbc3]">No workouts with exercise details were logged this week.</p>}
    </div>
  );
}

export function CoachingClientTrainingWeekView({ gymId }: { gymId: string }) {
  const [request, setRequest] = useState<WeekRequest>({ page: 1, search: "" });
  const [search, setSearch] = useState("");
  const [week, setWeek] = useState<CoachingClientTrainingWeek | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<{ clientId: string; scrollY: number } | null>(null);
  const selected = week?.clients.find(client => client.id === clientId);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

  useLayoutEffect(() => {
    if (clientId || !returnTo.current) return;
    document.getElementById(`weekly-3d-client-${returnTo.current.clientId}`)?.focus({ preventScroll: true });
    window.scrollTo({ top: returnTo.current.scrollY, behavior: "instant" });
    returnTo.current = null;
  }, [clientId]);

  useEffect(() => {
    const controller = new AbortController();
    void getCoachingClientTrainingWeek(gymId, request, controller.signal).then(data => {
      if (!controller.signal.aborted) setWeek(data);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setWeek(null);
        setFailed(true);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [gymId, request]);

  function load(next: WeekRequest) {
    setLoading(true);
    setFailed(false);
    setClientId(null);
    setRequest(next);
  }

  if (!loading && week && selected) {
    return <ClientCoverage key={`${gymId}:${week.weekStart}:${selected.id}`} gymId={gymId} weekStart={week.weekStart} client={selected}
      onBack={() => setClientId(null)} />;
  }

  return (
    <section aria-labelledby="coaching-weekly-3d" aria-busy={loading} className="grid min-w-0 gap-3 sm:gap-4">
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-2 border-b border-[#2f3839] pb-2.5">
        <div>
          <h2 id="coaching-weekly-3d" ref={heading} tabIndex={-1} className="scroll-mt-28 text-[clamp(1.5rem,6.6vw,2.6rem)] font-semibold leading-tight tracking-[-0.04em] text-[#eff7f3]">Weekly client training</h2>
        </div>
        {week ? <div className="flex items-center gap-1.5 rounded-xl border border-[#365b52] bg-[#0c1c22]/70 p-0.5">
          <button type="button" className="ascend-pressable grid size-11 place-items-center rounded-lg text-[#ddf7ee] disabled:opacity-40" aria-label="Previous week" disabled={loading || week.weekStart <= "2000-01-03"}
            onClick={() => load({ ...request, weekStart: shiftTrainingDay(week.weekStart, -7), page: 1 })}><ChevronLeft size={16} /></button>
          <span className="min-w-24 text-center text-sm font-semibold tabular-nums text-[#effff8]">{trainingDayLabel(week.weekStart)} – {trainingDayLabel(shiftTrainingDay(week.weekStart, 6))}</span>
          <button type="button" className="ascend-pressable grid size-11 place-items-center rounded-lg text-[#ddf7ee] disabled:opacity-40" aria-label="Next week" disabled={loading || week.weekStart >= week.currentWeekStart}
            onClick={() => load({ ...request, weekStart: shiftTrainingDay(week.weekStart, 7), page: 1 })}><ChevronRight size={16} /></button>
        </div> : null}
      </header>

      {loading ? <p role="status" className="text-sm text-zinc-300">Loading client workouts…</p> : null}
      {failed ? <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-zinc-300">Could not load the client training week.</p>
        <button type="button" className={control} onClick={() => load({ ...request })}>Try again</button>
      </div> : null}
      {!loading && week ? <>
          <form className="flex w-full max-w-sm gap-2" onSubmit={event => {
            event.preventDefault();
            load({ ...request, search: search.trim(), page: 1 });
          }}>
            <input aria-label="Search clients" type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)}
              placeholder="Search clients" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-ink px-3 text-base text-white" />
            <button type="submit" aria-label="Find clients" className={control}><Search size={16} aria-hidden="true" /></button>
          </form>
          {week.clients.length ? <ul aria-label="Weekly client cards" className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
            {week.clients.map(client => <li key={client.id} className="grid min-w-0"><ClientCard client={client} onOpen={() => {
              returnTo.current = { clientId: client.id, scrollY: window.scrollY };
              setClientId(client.id);
            }} /></li>)}
          </ul> : <p className="text-sm text-zinc-400">{request.search ? "No clients match your search." : "No active clients in this gym."}</p>}
          {week.page > 1 || week.hasMore ? <nav aria-label="Client pages" className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className={control} disabled={week.page <= 1}
              onClick={() => load({ ...request, page: week.page - 1 })}>Previous clients</button>
            <span className="text-xs tabular-nums text-zinc-400">Page {week.page}</span>
            <button type="button" className={control} disabled={!week.hasMore}
              onClick={() => load({ ...request, page: week.page + 1 })}>More clients</button>
          </nav> : null}
        </> : null}
    </section>
  );
}
