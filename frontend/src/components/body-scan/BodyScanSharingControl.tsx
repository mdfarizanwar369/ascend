"use client";

import { LockKeyhole, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { TrainerBodyScanSharing } from "@ascend/shared";
import { getTrainerBodyScanSharing, setTrainerBodyScanSharing } from "@/lib/ascendApi";

export function BodyScanSharingControl({ scanId }: { scanId: string }) {
  const [sharing, setSharing] = useState<TrainerBodyScanSharing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void getTrainerBodyScanSharing(controller.signal).then((value) => {
      if (!controller.signal.aborted) setSharing(value);
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  if (!sharing?.trainer) return null;
  const { trainer, scans } = sharing;
  const current = scans.find(({ id }) => id === scanId);
  const otherScans = scans.filter(({ id }) => id !== scanId);
  if (!current && !otherScans.length) return null;
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
  const formatDate = (date: string) => dates.format(new Date(date + "T00:00:00Z"));

  async function change(scanId: string, trainerId: string | null) {
    setBusy(true);
    setError("");
    try {
      setSharing(await setTrainerBodyScanSharing(scanId, trainerId));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not update sharing.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="PT worksheet sharing" className="rounded-xl border border-line bg-ink/70 p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-calm/10 text-calm">
          {current?.shared ? <Share2 size={16} aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white">PT worksheet sharing</h3>
          <p aria-live="polite" className="mt-1 text-xs leading-5 text-zinc-400">
            {current?.shared
              ? <><time dateTime={current.date}>{formatDate(current.date)}</time> · Shared with {trainer.name}</>
              : current
                ? `Share this scan’s date, weight, body fat and skeletal muscle with ${trainer.name}.`
                : `Choose a saved scan to share with ${trainer.name}.`}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4">
        {current && !current.shared ? <button type="button" disabled={busy} onClick={() => void change(scanId, trainer.id)}
          className="ascend-pressable min-h-11 rounded-lg border border-calm/40 bg-calm/10 px-3 text-sm font-semibold text-white disabled:opacity-50">
          Share with my trainer
        </button> : null}
        {current?.shared ? <button type="button" disabled={busy} onClick={() => void change(scanId, null)}
          className="min-h-11 px-2 text-sm font-semibold text-white underline decoration-zinc-500 underline-offset-4 hover:decoration-white disabled:opacity-50">
          Stop sharing
        </button> : null}
      </div>
      {otherScans.length ? (
        <details className="mt-3 border-t border-line pt-2">
          <summary className="min-h-10 cursor-pointer py-2.5 text-sm font-semibold text-white">Other saved scans</summary>
          <p className="text-xs leading-5 text-zinc-400">Your trainer sees the two most recent scans you share.</p>
          <ul className="mt-2 divide-y divide-line">
            {otherScans.map(({ id, date, shared }) => {
              const label = formatDate(date);
              return (
                <li key={id} className="flex items-center justify-between gap-3 py-1">
                  <time dateTime={date} className="text-sm text-zinc-200">{label}</time>
                  <button type="button" disabled={busy} onClick={() => void change(id, shared ? null : trainer.id)}
                    aria-label={`${shared ? "Stop sharing" : "Share"} scan from ${label}`}
                    className="min-h-11 px-2 text-sm font-semibold text-white underline decoration-zinc-500 underline-offset-4 hover:decoration-white disabled:opacity-50">
                    {shared ? "Stop sharing" : "Share scan"}
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-xs text-amber">{error}</p> : null}
    </section>
  );
}
