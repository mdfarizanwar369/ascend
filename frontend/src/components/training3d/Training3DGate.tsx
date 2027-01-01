"use client";

import { onIdTokenChanged } from "firebase/auth";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Training3DAccess } from "@ascend/shared";
import { getMe } from "@/lib/ascendApi";
import { getFirebaseClientAuth } from "@/lib/firebase";

const TrainingWeek = dynamic(() => import("./TrainingWeek").then(module => module.TrainingWeek), { ssr: false });
const SquatComparison = dynamic(() => import("./SquatComparison").then(module => module.SquatComparison), { ssr: false });
type View = keyof Training3DAccess;
type Access = { uid: string; flags: Training3DAccess } | "pending" | "unavailable";

export function Training3DGate({ view }: { view: View }) {
  const [access, setAccess] = useState<Access>("pending");
  useEffect(() => {
    let active = true;
    let version = 0;
    let unsubscribe: (() => void) | undefined;
    let refresh = () => {};
    try {
      const auth = getFirebaseClientAuth();
      let previousUid: string | undefined;
      refresh = () => {
        const request = ++version;
        const uid = auth.currentUser?.uid;
        if (uid !== previousUid) {
          previousUid = uid;
          setAccess(uid ? "pending" : "unavailable");
        }
        if (!uid) {
          setAccess("unavailable");
          return;
        }
        void getMe({ fresh: true }).then(({ user }) => {
          if (!active || request !== version || auth.currentUser?.uid !== uid) return;
          setAccess(user.is_platform_owner && user.training_3d_access
            ? { uid, flags: user.training_3d_access } : "unavailable");
        }).catch(() => {
          if (active && request === version) setAccess("unavailable");
        });
      };
      unsubscribe = onIdTokenChanged(auth, refresh);
    } catch {
      setAccess("unavailable");
    }
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", refresh);
    const interval = window.setInterval(onVisible, 30_000);
    return () => {
      active = false;
      unsubscribe?.();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", refresh);
      window.clearInterval(interval);
    };
  }, []);

  const enabled = typeof access === "object" && access.flags[view];
  return (
    <main className="ascend-page min-h-screen px-4 pb-10 pt-5 text-white">
      <div className="mx-auto max-w-4xl">
        <Link className="inline-flex min-h-11 items-center text-sm text-zinc-300" href={view === "squat" ? "/coach" : "/journey"}>← {view === "squat" ? "Coach Zoe" : "Journey"}</Link>
        {enabled && typeof access === "object" ? <>
          {access.flags.week && access.flags.squat ? <nav aria-label="3D preview" className="mb-4 flex gap-4 text-sm">
            <Link prefetch={false} href="/training-3d" aria-current={view === "week" ? "page" : undefined} className={view === "week" ? "min-h-11 py-3 font-semibold text-lime" : "min-h-11 py-3 text-zinc-400"}>Training week</Link>
            <Link prefetch={false} href="/training-3d?view=squat" aria-current={view === "squat" ? "page" : undefined} className={view === "squat" ? "min-h-11 py-3 font-semibold text-lime" : "min-h-11 py-3 text-zinc-400"}>Squat comparison</Link>
          </nav> : null}
          {view === "week" ? <TrainingWeek key={access.uid} /> : <SquatComparison key={access.uid} />}
        </> : <p role="status" className="ascend-inset mt-4 p-4 text-sm text-zinc-300">
          {access === "pending" ? "Checking access…" : "This preview is unavailable for this account."}
        </p>}
      </div>
    </main>
  );
}
