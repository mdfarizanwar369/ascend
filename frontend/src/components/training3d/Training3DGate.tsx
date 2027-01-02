"use client";

import { onIdTokenChanged } from "firebase/auth";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Training3DAccess } from "@ascend/shared";
import { getMe } from "@/lib/ascendApi";
import { getFirebaseClientAuth } from "@/lib/firebase";

const TrainingWeek = dynamic(() => import("./TrainingWeek").then(module => module.TrainingWeek), { ssr: false });
const ExerciseComparison = dynamic(() => import("./ExerciseComparison").then(module => module.ExerciseComparison), { ssr: false });
type View = "week" | "compare";
type Access = { uid: string; flags: Training3DAccess } | "pending" | "unavailable";

export function Training3DGate({ view, initialExerciseId, workoutId, workoutOrigin, compareOrigin, compareStep, fromOwner = false }: {
  view: View; initialExerciseId?: string; workoutId?: string; workoutOrigin?: "coach" | "log" | "activity";
  compareOrigin?: "workout" | "library"; compareStep?: number; fromOwner?: boolean;
}) {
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
          setAccess(user.training_3d_access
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

  const enabled = typeof access === "object" && (view === "week" ? access.flags.week : access.flags.squat);
  const fromCoach = view === "compare" || Boolean(workoutId && workoutOrigin === "coach");
  const fromLog = view === "week" && Boolean(workoutId && workoutOrigin === "log");
  const fromActivity = view === "week" && Boolean(workoutId && workoutOrigin === "activity");
  const returnToExercise = view === "compare" && compareOrigin && initialExerciseId;
  const returnQuery = new URLSearchParams(returnToExercise ? { compareExercise: returnToExercise } : {});
  if (returnToExercise && compareOrigin === "workout" && compareStep !== undefined) returnQuery.set("compareStep", String(compareStep));
  const backHref = fromOwner ? "/admin" : returnToExercise ? `/coach?${returnQuery}` : fromCoach ? "/coach" : fromLog ? "/burn-log?mode=detailed" : fromActivity ? "/burn-log" : "/journey";
  const backLabel = fromOwner ? "Owner workspace" : returnToExercise ? compareOrigin === "library" ? "Exercise library" : "Exercise details"
    : fromCoach ? "Coach Zoe" : fromLog ? "Workout log" : fromActivity ? "Movement" : "Journey";
  return (
    <main className={`min-h-screen px-4 pb-10 text-white ${enabled && view === "week" ? "bg-[#101516] pt-2" : "ascend-page pt-5"}`}>
      <div className="mx-auto max-w-4xl">
        <div className="flex items-center justify-between gap-3">
          <Link className="inline-flex min-h-11 items-center text-sm text-zinc-300" href={backHref}>
            ← {backLabel}
          </Link>
          {enabled && typeof access === "object" && view === "week" && access.flags.squat ? (
            <Link prefetch={false} href="/training-3d?view=compare" className="inline-flex min-h-11 items-center text-sm text-[#a5efc5]">Compare with Zoe</Link>
          ) : null}
        </div>
        {enabled && typeof access === "object" ? <>
          {view === "compare" && access.flags.week && access.flags.squat ? <nav aria-label="3D training views" className="mb-4 flex gap-4 text-sm">
            <Link prefetch={false} href="/training-3d" className="min-h-11 py-3 text-zinc-400">Training week</Link>
            <Link prefetch={false} href="/training-3d?view=compare" aria-current="page" className="min-h-11 py-3 font-semibold text-lime">Compare with Zoe</Link>
          </nav> : null}
          {view === "week" ? <TrainingWeek key={`${access.uid}:${workoutId ?? ""}`} workoutId={workoutId} />
            : <ExerciseComparison key={`${access.uid}:${initialExerciseId ?? ""}`} initialExerciseId={initialExerciseId}
              replayEnabled={access.flags.replay === true} />}
        </> : <p role="status" className="ascend-inset mt-4 p-4 text-sm text-zinc-300">
          {access === "pending" ? "Checking access…" : "This feature is unavailable for this account."}
        </p>}
      </div>
    </main>
  );
}
