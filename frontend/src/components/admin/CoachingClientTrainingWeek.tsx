"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Box, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { trainingMuscles, type CoachingClientTrainingWeek, type TrainingMuscle } from "@ascend/shared";
import { getCoachingClientTrainingWeek } from "@/lib/ascendApi";
import { TrainingCoverage3D } from "@/components/training3d/TrainingCoverage3D";
import { shiftTrainingDay, trainingDayLabel } from "@/components/training3d/trainingWeekDates";

type Client = CoachingClientTrainingWeek["clients"][number];
type WeekRequest = { weekStart?: string; page: number; search: string };
const control = "ascend-pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-white disabled:opacity-40";
const stageBackground = "bg-[radial-gradient(ellipse_at_50%_44%,#1b4c42_0%,#102c2a_43%,#0b171d_83%)]";
// Two views per row, with the neutral pose first. Rendered from the bundled TalkToFit rig
// under the notices in public/exercise-visuals/talktofit-v2.2.4.
const atlasMuscles = ["quads", "glutes", "hamstrings", "calves", "back", "chest", "shoulders", "biceps", "triceps", "core"] as const;
const atlasStyle = { backgroundImage: "url('/training-coverage/client-muscle-atlas-v1.webp')", backgroundSize: "100% 1100%" };

function ClientMuscleMap({ counts }: { counts: Client["muscles"] }) {
  return (
    <span aria-hidden="true" className="relative block aspect-[330/246] w-full max-w-60">
      <span className="absolute inset-0" style={atlasStyle} />
      {atlasMuscles.map((id, index) => counts[id] > 0 ? (
        <span key={id} className="absolute inset-0"
          style={{ ...atlasStyle, backgroundPositionY: `${(index + 1) * 10}%`, opacity: Math.min(1, .42 + counts[id] * .09) }} />
      ) : null)}
    </span>
  );
}

function ClientCard({ client, onOpen }: { client: Client; onOpen: () => void }) {
  const strongest = trainingMuscles.filter(({ id }) => client.muscles[id] > 0)
    .sort((left, right) => client.muscles[right.id] - client.muscles[left.id]).slice(0, 3);

  return (
    <button type="button" onClick={onOpen} aria-label={`View ${client.name} in 3D`}
      className="ascend-pressable group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#29443f] bg-[#0c191e] text-left shadow-[0_9px_24px_rgba(0,0,0,0.18)] transition-colors hover:border-[#5cd3a6] focus-visible:border-[#97ffcf]">
      <span className={`relative flex min-h-32 w-full items-end justify-center px-1 pt-4 sm:min-h-40 ${stageBackground}`}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(164,255,207,.07)_1px,transparent_1px),linear-gradient(90deg,rgba(164,255,207,.07)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:linear-gradient(transparent,#000_60%,transparent)]" />
        <Box aria-hidden="true" size={16} className="absolute right-2.5 top-2.5 text-[#b3f4d1]" />
        <ClientMuscleMap counts={client.muscles} />
      </span>
      <span className="flex w-full flex-1 flex-col border-t border-[#24423b] px-2.5 pb-3 pt-2.5 sm:px-3.5">
        <span className="min-w-0 break-words text-sm font-semibold leading-tight text-[#ecfff7]">{client.name}</span>
        <span className="mt-1 tabular-nums text-[11px] leading-4 text-[#b1c9c3]">
          {client.workouts ? `${client.workouts} ${client.workouts === 1 ? "workout" : "workouts"} · ${client.sets} sets` : "No detailed workouts logged"}
        </span>
        {strongest.length ? <span className="mt-1.5 text-[11px] font-medium leading-4 text-[#a1f3c8]">{strongest.map(({ name }) => name).join(" · ")}</span> : null}
        {client.latestWorkoutDay ? <span className="mt-1 text-[11px] text-[#b1c9c3]">Last logged {trainingDayLabel(client.latestWorkoutDay)}</span> : null}
      </span>
    </button>
  );
}

function ClientCoverage({ client, onBack }: { client: Client; onBack: () => void }) {
  const [angle, setAngle] = useState<"front" | "back">("front");
  const [muscle, setMuscle] = useState<TrainingMuscle | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trained = trainingMuscles.filter(({ id }) => client.muscles[id] > 0)
    .sort((left, right) => client.muscles[right.id] - client.muscles[left.id]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <div className="grid gap-3">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className={control} onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Back to clients</button>
        <h3 ref={heading} tabIndex={-1} className="scroll-mt-28 break-words text-lg font-semibold text-white">{client.name}</h3>
      </header>
      {client.workouts ? <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <TrainingCoverage3D counts={client.muscles} muscle={muscle} angle={angle} onAngleChange={setAngle} compact />
        <div className="rounded-2xl border border-line bg-ink/40 p-4">
          <div className="grid grid-cols-2 gap-2 text-sm text-zinc-300">
            <p><strong className="block text-xl text-white">{client.workouts}</strong>Logged workouts</p>
            <p><strong className="block text-xl text-white">{client.sets}</strong>Logged sets</p>
          </div>
          {client.latestWorkoutDay ? <p className="mt-2 text-xs text-zinc-400">Last logged this week · {trainingDayLabel(client.latestWorkoutDay)}</p> : null}
          <h4 className="mt-4 text-sm font-semibold text-white">Muscle groups</h4>
          {trained.length ? <ul className="mt-1 divide-y divide-line">
            {trained.map(({ id, name, view }) => (
              <li key={id}>
                <button type="button" aria-pressed={muscle === id}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-sm ${muscle === id ? "bg-lime/15 text-lime" : "text-zinc-200"}`}
                  onClick={() => { setMuscle(muscle === id ? null : id); setAngle(view); }}>
                  <span>{name}</span><span className="tabular-nums">{client.muscles[id]} {client.muscles[id] === 1 ? "set" : "sets"}</span>
                </button>
              </li>
            ))}
          </ul> : <p className="mt-2 text-sm text-zinc-300">No logged sets could be mapped to a muscle group.</p>}
          {client.unmappedSets ? <p className="mt-2 text-xs text-zinc-400">{client.unmappedSets} {client.unmappedSets === 1 ? "set has" : "sets have"} no muscle mapping.</p> : null}
          {client.uncountedExercises ? <p className="mt-2 text-xs text-zinc-400">Some exercise entries have no recorded set count.</p> : null}
          {client.truncated ? <p className="mt-2 text-xs text-zinc-400">This recap is limited to the most recent 300 workout records in the week.</p> : null}
        </div>
      </div> : <p className="rounded-xl border border-line bg-ink/40 p-4 text-sm text-zinc-300">No workouts with exercise details were logged this week.</p>}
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
  const selected = week?.clients.find(client => client.id === clientId);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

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

  return (
    <section aria-labelledby="coaching-weekly-3d" aria-busy={loading} className="grid min-w-0 gap-3 sm:gap-4">
      <header className="relative flex min-w-0 flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border border-[#254b43] bg-[radial-gradient(ellipse_at_100%_0%,#20534a_0%,#10262a_46%,#0b171c_94%)] p-3.5 shadow-[0_14px_42px_rgba(0,0,0,0.22)] sm:p-5">
        <div>
          <h2 id="coaching-weekly-3d" ref={heading} tabIndex={-1} className="scroll-mt-28 text-xl font-semibold tracking-tight text-[#effff8] sm:text-2xl">Weekly client training</h2>
          <p className="mt-0.5 text-sm text-[#b6cec7]">Muscle coverage from logged sets</p>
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
      {!loading && week && (selected
        ? <ClientCoverage key={selected.id} client={selected} onBack={() => setClientId(null)} />
        : <>
          <form className="flex w-full max-w-sm gap-2" onSubmit={event => {
            event.preventDefault();
            load({ ...request, search: search.trim(), page: 1 });
          }}>
            <input aria-label="Search clients" type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)}
              placeholder="Search clients" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-ink px-3 text-base text-white" />
            <button type="submit" aria-label="Find clients" className={control}><Search size={16} aria-hidden="true" /></button>
          </form>
          {week.clients.length ? <ul aria-label="Weekly client cards" className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
            {week.clients.map(client => <li key={client.id} className="grid min-w-0"><ClientCard client={client} onOpen={() => setClientId(client.id)} /></li>)}
          </ul> : <p className="text-sm text-zinc-400">{request.search ? "No clients match your search." : "No active clients in this gym."}</p>}
          {week.page > 1 || week.hasMore ? <nav aria-label="Client pages" className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className={control} disabled={week.page <= 1}
              onClick={() => load({ ...request, page: week.page - 1 })}>Previous clients</button>
            <span className="text-xs tabular-nums text-zinc-400">Page {week.page}</span>
            <button type="button" className={control} disabled={!week.hasMore}
              onClick={() => load({ ...request, page: week.page + 1 })}>More clients</button>
          </nav> : null}
        </>)}
    </section>
  );
}
