"use client";

import { ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import type { TrainerBodyScanSummary } from "@ascend/shared";
import { getWorksheetBodyScanSummaries } from "@/lib/ascendApi";

const metrics = [
  { label: "Weight", key: "weightKg", unit: " kg" },
  { label: "Body fat", key: "bodyFatPercent", unit: "%" },
  { label: "Skeletal muscle", key: "skeletalMuscleMassKg", unit: " kg" }
] as const;

export function WorksheetBodyScanSummary({ clientId }: { clientId: string }) {
  const [scans, setScans] = useState<TrainerBodyScanSummary[]>([]);

  useEffect(() => {
    let request: AbortController | undefined;
    let hasSummary = false;
    function refresh() {
      request?.abort();
      if (document.hidden) {
        hasSummary = false;
        setScans([]);
        return;
      }
      const next = new AbortController();
      request = next;
      const show = (value: TrainerBodyScanSummary[]) => {
        if (next.signal.aborted) return;
        hasSummary = value.length > 0;
        setScans(value);
      };
      void getWorksheetBodyScanSummaries(clientId, next.signal).then(({ scans }) => show(scans)).catch(() => show([]));
    }
    refresh();
    const timer = window.setInterval(() => { if (hasSummary) refresh(); }, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [clientId]);

  const [latest, previous] = scans;
  if (!latest) return null;
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
  const scanDate = (date: string) => <time dateTime={date}>{dates.format(new Date(date + "T00:00:00Z"))}</time>;
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const valueText = (value: number | null, unit: string) => value === null
    ? <span aria-label="No measurement" className="text-zinc-400">—</span>
    : number.format(value) + unit;
  return (
    <section aria-labelledby="worksheet-body-scan-title" className="ascend-workspace-section border-calm/25 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-calm/10 text-calm"><ScanLine size={19} aria-hidden /></span>
        <div>
          <h2 id="worksheet-body-scan-title" className="text-base font-semibold">Shared Body Scan</h2>
          <p className="mt-0.5 text-xs text-zinc-400">Shared by client{previous ? null : <> · {scanDate(latest.scanDate)}</>}</p>
        </div>
      </div>
      {previous ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-line bg-ink/70">
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Previous and latest shared Body Scans</caption>
            <thead className="border-b border-line">
              <tr>
                <th scope="col" className="w-[38%] p-2.5 text-left"><span className="sr-only">Measurement</span></th>
                <th scope="col" className="px-1.5 py-2.5 text-left text-xs font-medium text-zinc-300">
                  Previous <span className="mt-0.5 block text-zinc-400">{scanDate(previous.scanDate)}</span>
                </th>
                <th scope="col" className="bg-lime/5 px-1.5 py-2.5 text-left text-xs font-semibold text-white">
                  Latest <span className="mt-0.5 block font-medium text-zinc-300">{scanDate(latest.scanDate)}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {metrics.filter(({ key }) => previous[key] !== null || latest[key] !== null).map(({ label, key, unit }) => (
                <tr key={key}>
                  <th scope="row" className="p-2.5 text-left text-xs font-medium text-zinc-300">{label}</th>
                  <td className="px-1.5 py-2.5 tabular-nums text-zinc-300">{valueText(previous[key], unit)}</td>
                  <td className="bg-lime/5 px-1.5 py-2.5 font-semibold tabular-nums text-white">{valueText(latest[key], unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {metrics.map(({ label, key, unit }) => latest[key] !== null && (
            <div key={key} className="flex min-w-0 flex-col justify-between gap-1 rounded-lg border border-line bg-ink/70 p-2.5">
              <dt className="text-xs leading-4 text-zinc-400">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums text-white">{valueText(latest[key], unit)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
