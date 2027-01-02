"use client";

import { useEffect, useState } from "react";
import { Box, CalendarClock, ChevronDown, Info, UserRoundMinus, UsersRound } from "lucide-react";
import {
  COACHING_FOLLOW_UP_DAYS, COACHING_FOLLOW_UP_SESSIONS_LEFT,
  type CoachingOverview, type CoachingOverviewClient as OverviewMember
} from "@ascend/shared";
import { getAdminCoachingOverview, getWeeklyTrainingGyms } from "@/lib/ascendApi";
import { CoachingClientTrainingWeekView } from "./CoachingClientTrainingWeek";

const panel = "ascend-workspace-section border-line bg-surface";
const rowColumns = "min-[620px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_1rem]";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}

function clientCount(count: number) {
  return `${count} ${count === 1 ? "client" : "clients"}`;
}

function MemberRow({ member, trainerName, date, dateTime }: {
  member: OverviewMember; trainerName?: string; date: Intl.DateTimeFormat; dateTime: Intl.DateTimeFormat;
}) {
  const { packageProgress, lastSession, nextBooking } = member;
  const dayAgo = lastSession?.daysAgo;
  const dayLabel = dayAgo === undefined ? "No session recorded" : dayAgo === 0 ? "Today" : `${dayAgo} ${dayAgo === 1 ? "day" : "days"} ago`;
  const nextLabel = nextBooking?.status === "confirmed" ? "Confirmed" : nextBooking?.status === "pending" ? "Request pending" : "No booking";
  const name = (
    <span className="col-span-3 flex min-w-0 items-center gap-2.5 min-[620px]:col-span-1">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-calm/15 text-xs font-bold text-calm" aria-hidden="true">{initials(member.name)}</span>
      <span className="min-w-0">
        <span className="block break-words text-sm font-semibold text-white">{member.name}</span>
        <span className="block text-xs text-zinc-400">{trainerName ?? "No active trainer assigned"}</span>
      </span>
    </span>
  );

  if (!member.trainerId) return <li className="px-3 py-3 sm:px-4">{name}</li>;

  return (
    <li>
      <details className="group">
        <summary className={`ascend-pressable grid min-h-14 list-none cursor-pointer grid-cols-[repeat(3,minmax(0,1fr))_1.5rem] items-center gap-x-2 gap-y-2.5 px-3 py-3 hover:bg-white/[0.03] sm:px-4 [&::-webkit-details-marker]:hidden ${rowColumns}`}>
          {name}
          <span className="col-start-1 row-start-2 min-[620px]:col-start-2 min-[620px]:row-start-1">
            <span className="block text-[11px] text-zinc-400 min-[620px]:hidden">Package</span>
            {packageProgress ? <>
              <span className="block text-sm font-semibold tabular-nums text-white">{packageProgress.sessionNumber} of {packageProgress.sessionsPurchased}</span>
              <span className="block text-[11px] text-zinc-400">{packageProgress.sessionsPurchased - packageProgress.sessionNumber} left on record</span>
            </> : <span className="text-xs text-zinc-300">Not recorded</span>}
          </span>
          <span className="col-start-2 row-start-2 min-[620px]:col-start-3 min-[620px]:row-start-1">
            <span className="block text-[11px] text-zinc-400 min-[620px]:hidden">Last PT</span>
            <span className={`text-xs ${member.needsFollowUp ? "font-semibold text-amber" : "text-zinc-300"}`}>{dayLabel}</span>
          </span>
          <span className="col-start-3 row-start-2 min-[620px]:col-start-4 min-[620px]:row-start-1">
            <span className="block text-[11px] text-zinc-400 min-[620px]:hidden">Next booking</span>
            <span className={`text-xs ${nextBooking?.status === "confirmed" ? "text-lime" : nextBooking ? "text-amber" : "text-zinc-300"}`}>{nextLabel}</span>
          </span>
          <ChevronDown size={17} aria-hidden="true" className="col-start-4 row-start-1 row-span-2 justify-self-end text-zinc-400 transition-transform group-open:rotate-180 min-[620px]:col-start-5 min-[620px]:row-span-1" />
        </summary>
        <div className="grid gap-2 border-t border-line/70 bg-ink/35 px-3 py-3 text-xs text-zinc-300 sm:px-4">
          <p><span className="font-semibold text-white">Last recorded PT</span> · {lastSession ? date.format(new Date(lastSession.completedAt)) : "No completed worksheet"}</p>
          <p><span className="font-semibold text-white">Next PT</span> · {nextBooking ? `${dateTime.format(new Date(nextBooking.startsAt))} · ${nextLabel}` : "No upcoming booking or pending request"}</p>
        </div>
      </details>
    </li>
  );
}

function CoachingRoster({ data }: { data: CoachingOverview & { gym: NonNullable<CoachingOverview["gym"]> } }) {
  const [trainer, setTrainer] = useState("all");
  const [view, setView] = useState<"follow-up" | "all">("follow-up");
  const assigned = data.clients.filter((member) => member.trainerId !== null);
  const unassigned = data.clients.filter((member) => member.trainerId === null);
  const followUps = assigned.filter((member) => member.needsFollowUp);
  const noTrainer = trainer === "unassigned";
  const selected = data.trainers.find(({ id }) => id === trainer);
  const roster = noTrainer ? unassigned : selected ? assigned.filter((member) => member.trainerId === selected.id) : assigned;
  const followUpOnly = !noTrainer && view === "follow-up";
  const rosterFollowUps = roster.filter((member) => member.needsFollowUp);
  const visible = followUpOnly
    ? rosterFollowUps.sort((left, right) => (right.lastSession?.daysAgo ?? 0) - (left.lastSession?.daysAgo ?? 0))
    : roster;
  const trainerNames = new Map(data.trainers.map(({ id, name }) => [id, name]));
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: data.gym.timeZone });
  const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: data.gym.timeZone });
  const filters = [
    { id: "all", name: "All trainers", count: clientCount(assigned.length), followUps: followUps.length, icon: UsersRound },
    ...data.trainers.map(({ id, name }) => ({
      id, name, count: clientCount(assigned.filter((member) => member.trainerId === id).length),
      followUps: followUps.filter((member) => member.trainerId === id).length, icon: null
    })),
    { id: "unassigned", name: "No trainer", count: `${unassigned.length} ${unassigned.length === 1 ? "member" : "members"}`, followUps: null, icon: UserRoundMinus }
  ];

  return (
    <>
      <section aria-label="Gym totals" className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className={`${panel} flex min-w-0 gap-3 border-lime/25 bg-[radial-gradient(ellipse_at_top_right,rgba(53,242,208,0.13),transparent_72%)] p-3 sm:p-4`}>
          <CalendarClock className="mt-1 hidden shrink-0 text-lime sm:block" size={21} aria-hidden="true" />
          <div><strong className="block text-3xl font-bold tabular-nums text-white sm:text-4xl">{followUps.length}</strong>
            <p className="mt-1 text-sm font-semibold text-white">PT follow-ups</p>
            <p className="mt-0.5 text-xs text-zinc-400">Package ending · no next booking</p></div>
        </div>
        <div className={`${panel} flex min-w-0 gap-3 p-3 sm:p-4`}>
          <UserRoundMinus className="mt-1 hidden shrink-0 text-calm sm:block" size={21} aria-hidden="true" />
          <div><strong className="block text-3xl font-bold tabular-nums text-white sm:text-4xl">{unassigned.length}</strong>
            <p className="mt-1 text-sm font-semibold text-white">Members without a trainer</p>
            <p className="mt-0.5 text-xs text-zinc-400">Across this gym</p></div>
        </div>
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <section aria-labelledby="coaching-trainers" className={`${panel} p-2.5`}>
          <h2 id="coaching-trainers" className="px-2 pb-2 pt-1 text-sm font-semibold text-white">Trainers</h2>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
            {filters.map(({ id, name, count, followUps: countToFollowUp, icon: Icon }) => (
              <button key={id} type="button" onClick={() => setTrainer(id)} aria-pressed={trainer === id}
                className={`ascend-pressable flex min-h-11 min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 text-left ${trainer === id ? "border-lime/30 bg-lime/10" : "border-transparent hover:bg-white/5"}`}>
                <span className="hidden size-7 shrink-0 place-items-center rounded-lg bg-calm/10 text-[10px] font-bold text-calm min-[460px]:grid" aria-hidden="true">{Icon ? <Icon size={15} /> : initials(name)}</span>
                <span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-white">{name}</span>
                  <span className="block text-[11px] text-zinc-400">{count}</span></span>
                {countToFollowUp !== null ? <span aria-label={`${countToFollowUp} to follow up`} className="rounded-md bg-amber/10 px-1.5 text-xs tabular-nums text-amber">{countToFollowUp}</span> : null}
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="coaching-roster" className={`${panel} min-w-0 overflow-hidden`}>
          <header className="flex flex-wrap items-center justify-between gap-2.5 px-3 pb-3 pt-4 sm:px-4">
            <div><h2 id="coaching-roster" className="text-lg font-semibold text-white">{noTrainer ? "No trainer" : selected?.name ?? "All trainers"}</h2>
              <p className="text-xs text-zinc-400" aria-live="polite">{noTrainer
                ? `${unassigned.length} ${unassigned.length === 1 ? "member" : "members"} without a trainer`
                : `${clientCount(roster.length)} · ${rosterFollowUps.length} to follow up`}</p></div>
            {!noTrainer ? <div role="group" aria-label="Client view" className="flex gap-1 rounded-xl border border-line bg-ink p-1">
              <button type="button" aria-pressed={view === "follow-up"} onClick={() => setView("follow-up")} className={`ascend-pressable min-h-9 rounded-lg px-2.5 text-xs font-semibold ${view === "follow-up" ? "bg-lime/15 text-lime" : "text-zinc-300"}`}>Follow-up</button>
              <button type="button" aria-pressed={view === "all"} onClick={() => setView("all")} className={`ascend-pressable min-h-9 rounded-lg px-2.5 text-xs font-semibold ${view === "all" ? "bg-lime/15 text-lime" : "text-zinc-300"}`}>All clients</button>
            </div> : null}
          </header>
          {followUpOnly ? <p className="mx-3 mb-2 flex items-start gap-2 rounded-lg bg-calm/10 p-2.5 text-xs text-zinc-300 sm:mx-4">
            <Info size={15} aria-hidden="true" className="shrink-0 text-calm" />
            {COACHING_FOLLOW_UP_SESSIONS_LEFT} or fewer sessions left on record, last PT over {COACHING_FOLLOW_UP_DAYS} days ago, and no upcoming booking or pending request.
          </p> : null}
          {visible.length ? <>
            {!noTrainer ? <div aria-hidden="true" className={`hidden gap-2 px-4 py-2 text-[11px] font-semibold text-zinc-400 min-[620px]:grid ${rowColumns}`}>
              <span>Client</span><span>Package progress</span><span>Last PT</span><span>Next booking</span>
            </div> : null}
            <ul className="divide-y divide-line border-t border-line" aria-label={noTrainer ? "Unassigned members" : "Trainer clients"}>
              {visible.map((member) => <MemberRow key={member.id} member={member} trainerName={trainerNames.get(member.trainerId ?? "")} date={date} dateTime={dateTime} />)}
            </ul>
          </> : <p className="px-3 pb-4 text-sm text-zinc-400 sm:px-4">{noTrainer ? "All active gym members have a trainer." : followUpOnly ? "No clients meet the follow-up criteria." : "No clients are assigned here."}</p>}
        </section>
      </div>
    </>
  );
}

export function CoachingOverviewClient({ weeklyOnly = false }: { weeklyOnly?: boolean }) {
  const [data, setData] = useState<CoachingOverview | null>(null);
  const [gymId, setGymId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<"roster" | "weekly">("roster");

  useEffect(() => {
    const request = new AbortController();
    const load = weeklyOnly ? getWeeklyTrainingGyms : getAdminCoachingOverview;
    void load(gymId, request.signal).then((overview) => {
      if (!request.signal.aborted) setData(overview);
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load the coaching overview.");
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [attempt, gymId, weeklyOnly]);

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-4 pt-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-lime">{weeklyOnly ? "Trainer workspace" : "Owner workspace"}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white sm:text-4xl">{weeklyOnly ? "Weekly 3D" : "Coaching overview"}</h1>
        </div>
        {data && data.gyms.length > 1 ? <label className="flex max-w-full items-center gap-2 text-sm text-zinc-300">
          Gym <select aria-label="Gym" value={gymId ?? data.gym?.id ?? ""} onChange={(event) => {
            setError(""); setLoading(true); setGymId(event.target.value);
          }} className="min-h-11 min-w-0 rounded-xl border border-line bg-surface px-2.5 text-sm text-white">
            {data.gyms.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label> : data?.gym ? <p className="text-sm text-zinc-400">{data.gym.name}</p> : null}
      </header>
      {loading ? <p role="status" className={`${panel} p-4 text-sm text-zinc-300`}>{weeklyOnly ? "Loading client groups…" : "Loading coaching overview…"}</p>
        : error ? <div role="alert" className={`${panel} flex flex-wrap items-center justify-between gap-3 p-4 text-sm`}>
          <p>{error}</p><button type="button" onClick={() => { setError(""); setLoading(true); setAttempt((value) => value + 1); }}
            className="ascend-pressable min-h-11 rounded-xl border border-line px-3 font-semibold text-calm">Try again</button>
        </div>
          : data?.gym ? <>
            {data.weeklyClientTraining3D && !weeklyOnly ? <div role="group" aria-label="Coaching overview view" className="flex w-fit gap-1 rounded-xl border border-line bg-ink p-1">
              <button type="button" aria-pressed={view === "roster"} onClick={() => setView("roster")}
                className={`ascend-pressable min-h-11 rounded-lg px-3 text-sm font-semibold ${view === "roster" ? "bg-lime/15 text-lime" : "text-zinc-300"}`}>PT roster</button>
              <button type="button" aria-pressed={view === "weekly"} onClick={() => setView("weekly")}
                className={`ascend-pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${view === "weekly" ? "bg-lime/15 text-lime" : "text-zinc-300"}`}>
                <Box size={16} aria-hidden="true" />Weekly 3D
              </button>
            </div> : null}
            {weeklyOnly || (data.weeklyClientTraining3D && view === "weekly")
              ? <CoachingClientTrainingWeekView key={data.gym.id} gymId={data.gym.id} />
              : <CoachingRoster key={data.gym.id} data={{ ...data, gym: data.gym }} />}
          </>
            : <p className={`${panel} p-4 text-sm text-zinc-300`}>{weeklyOnly ? "No client training groups are available for this account." : "No gym is available for this account."}</p>}
    </div>
  );
}
