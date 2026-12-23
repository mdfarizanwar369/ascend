"use client";

import { useConfirmRemoval } from "@/components/tracking/useConfirmRemoval";

import { useEffect, useMemo, useRef, useState } from "react";
import { useIosApp } from "@/lib/appEdition";
import { iosFeedback } from "@/lib/iosFeedback";
import { BusyIcon } from "./ActionFeedback";
import { Droplets, Trash2 } from "lucide-react";
import { deleteWaterLog, getWaterLogs, saveWaterLog } from "@/lib/ascendApi";
import { DelightBadge } from "@/components/Delight";
import { localDateKey } from "@/lib/date";
import { forgetDashboardRecord, rememberDashboardRecord } from "@/lib/dataSync";
import { markInstallEligible } from "@/lib/installAscend";
import { MetricPulse } from "@/components/ExperienceVisuals";
import { TrackingHero, TrackingPageHeader, TrackingStatus } from "@/components/tracking/TrackingVisuals";

const quickAmounts = [250, 500, 750, 1000];
const dailyTargetMl = 2500;

export function WaterLogClient() {
  const ios = useIosApp();
  const [loading, setLoading] = useState(true);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [todayLogs, setTodayLogs] = useState<Array<{ id: string; amount_ml: number; logged_at: string }>>([]);
  const { confirmRemoval, removalDialog } = useConfirmRemoval();
  const [status, setStatus] = useState("Loading today's water...");
  const [savingAmount, setSavingAmount] = useState<number | null>(null);
  const isSaving = savingAmount !== null;
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saveSucceeded, setSaveSucceeded] = useState(false);
  const saveLockRef = useRef(false);
  const busy = loading || isSaving || deletingId !== null;
  const undoEntry = todayLogs.find((entry) => entry.id === lastAdded);
  const todayMl = todayLogs.reduce((sum, log) => sum + log.amount_ml, 0);

  useEffect(() => {
    let isMounted = true;

    async function load() {
      try {
        const logs = await getWaterLogs();
        if (!isMounted) return;

        const today = localDateKey();
        const todaysLogs = logs.waterLogs.filter((log) => localDateKey(log.logged_at) === today);
        setTodayLogs(todaysLogs);
        setStatus("");
      } catch {
        if (isMounted) setStatus("Please log in again if water tracking does not load.");
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    load();
    return () => {
      isMounted = false;
    };
  }, []);

  const progress = useMemo(() => Math.min(100, Math.round((todayMl / dailyTargetMl) * 100)), [todayMl]);

  async function addWater(amountMl: number) {
    if (busy || saveLockRef.current) return;
    saveLockRef.current = true;
    setSavingAmount(amountMl);
    setLastAdded(null);
    setSaveSucceeded(false);
    setStatus(`Saving ${amountMl}ml...`);

    try {
      const saved = await saveWaterLog({ amountMl });
      rememberDashboardRecord("water", saved.waterLog);
      setTodayLogs((current) => [saved.waterLog, ...current]);
      const nextTotal = todayMl + saved.waterLog.amount_ml;
      setLastAdded(saved.waterLog.id);
      void iosFeedback(todayMl < dailyTargetMl && nextTotal >= dailyTargetMl ? "success" : "light");
      const remainingMl = Math.max(dailyTargetMl - nextTotal, 0);
      setStatus(ios ? `+${saved.waterLog.amount_ml} ml · ${remainingMl ? (nextTotal / 1000) + " L today" : "Hydration goal complete"}` : remainingMl ? `${(nextTotal / 1000).toFixed(1)}L today. ${(remainingMl / 1000).toFixed(1)}L to your guide.` : "Hydration goal complete for today.");
      setSaveSucceeded(true);
      markInstallEligible("first_action");
    } catch {
      setSaveSucceeded(false);
      setStatus("Could not save water. Check your connection and try again.");
    } finally {
      saveLockRef.current = false;
      setSavingAmount(null);
    }
  }

  async function removeWater(log: { id: string; amount_ml: number }, undo = false) {
    if (busy || saveLockRef.current) return;
    if (!undo && !await confirmRemoval(`Remove this ${log.amount_ml}ml water entry?`)) return;
    if (saveLockRef.current) return;
    saveLockRef.current = true;
    setDeletingId(log.id);
    setSaveSucceeded(false);
    if (!undo) setLastAdded(null);
    try {
      await deleteWaterLog(log.id);
      setTodayLogs((current) => current.filter((entry) => entry.id !== log.id));
      forgetDashboardRecord("water", log.id);
      if (log.id === lastAdded) setLastAdded(null);
      if (undo) void iosFeedback("light");
      setStatus(undo ? `${log.amount_ml} ml addition undone.` : "Water entry removed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not remove that water entry.");
    } finally {
      saveLockRef.current = false;
      setDeletingId(null);
    }
  }

  return (
    <main className="ascend-page px-4 py-3 text-white sm:py-5">
      <div className="ascend-member-frame">
        <TrackingPageHeader eyebrow="Daily tracking" title="Water" disabled={isSaving || deletingId !== null} />

        <TrackingHero waterRing={ios} icon={Droplets} label="Hydration today" value={<MetricPulse pulseKey={todayMl}>{ios ? todayMl / 1000 : (todayMl / 1000).toFixed(1)}L</MetricPulse>} detail="2.5L daily guide" progress={progress} tone="teal">
          <DelightBadge tone={progress >= 100 ? "lime" : "teal"}>{progress >= 100 ? "Hydration goal complete" : "Every glass moves you forward"}</DelightBadge>
        </TrackingHero>

        <section className="ascend-surface mt-4 p-4">
          <p className="text-base font-semibold">Add water</p>
          <p className="mt-1 text-sm text-zinc-400">Choose the amount you just finished.</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {quickAmounts.map((amount) => (
              <button
                key={amount}
                type="button"
                disabled={busy}
                aria-busy={savingAmount === amount}
                onClick={() => addWater(amount)}
                className="ascend-pressable ascend-inset h-16 text-lg font-semibold text-white hover:border-calm/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {ios && savingAmount === amount ? <span className="flex items-center justify-center gap-2"><BusyIcon /> Saving…</span>
                  : `+${amount >= 1000 ? amount / 1000 + "L" : amount + "ml"}`}
              </button>
            ))}
          </div>
        </section>

        <TrackingStatus message={status} success={saveSucceeded} actionHref="/dashboard"
          undo={ios && undoEntry && !isSaving ? (
            <button type="button" className="ascend-pressable min-h-11 min-w-12 text-left font-semibold underline"
              disabled={busy} onClick={() => removeWater(undoEntry, true)} aria-label={`Undo ${undoEntry.amount_ml} ml addition`}>
              {deletingId === undoEntry.id ? "Removing…" : "Undo"}
            </button>
          ) : null} />

        {todayLogs.length ? (
          <section className="ascend-surface mt-4 p-4">
            <h2 className="text-base font-semibold">Today&apos;s water</h2>
            <div className="mt-3 space-y-2">
              {todayLogs.map((log) => (
                <div key={log.id} className="ascend-inset flex min-h-14 items-center gap-3 px-4 py-3">
                  <div>
                    <p className="font-semibold">{log.amount_ml >= 1000 ? `${log.amount_ml / 1000}L` : `${log.amount_ml}ml`}</p>
                    <p className="mt-0.5 text-xs text-zinc-400">{new Date(log.logged_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                  </div>
                  <button type="button" onClick={() => removeWater(log)} disabled={busy} className="ascend-pressable ml-auto grid h-11 w-11 place-items-center rounded-xl border border-red-400/30 text-red-300 disabled:opacity-50" aria-label={`Remove ${log.amount_ml} millilitre water entry`}>
                    <Trash2 size={18} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {removalDialog}
    </main>
  );
}
