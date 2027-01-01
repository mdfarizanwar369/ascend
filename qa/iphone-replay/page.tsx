"use client";

import { signInWithEmailAndPassword } from "firebase/auth";
import { useEffect, useRef } from "react";
import { getFirebaseClientAuth } from "@/lib/firebase";
import { report } from "./runner";

const identities = {
  owner: "platform-owner@example.test",
  member: "member@example.test",
  gym: "gym-owner@example.test",
} as const;

export default function IPhoneQaPage() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current || location.hostname !== "localhost") return;
    started.current = true;
    const role = new URLSearchParams(location.search).get("as") || "owner";
    sessionStorage.setItem("iphone-qa-role", role);
    void (async () => {
      const email = identities[role as keyof typeof identities];
      if (!email) throw new Error("Unknown fixture identity");
      const user = (await signInWithEmailAndPassword(getFirebaseClientAuth(), email, "local-simulator-only-qa")).user;
      const headers = { Authorization: `Bearer ${await user.getIdToken()}`, "X-Ascend-Edition": "ios-subscriptions-v1" };
      const response = await fetch("/api/v1/me", { headers, cache: "no-store" });
      if (!response.ok) throw new Error(`Profile returned ${response.status}`);
      const { user: profile } = await response.json();
      const owner = role === "owner";
      if (profile.is_platform_owner !== owner || profile.training_3d_access?.replay !== owner) {
        throw new Error(`Unexpected profile replay access for ${role}`);
      }
      const workout = await fetch("/api/v1/me/training-week-3d", { headers });
      if (workout.status !== (owner ? 200 : 403)) throw new Error(`Unexpected workout access for ${role} (${workout.status})`);
      await report({ phase: "profile", role, replay: owner, workout: workout.status });
      location.replace(owner ? "/training-3d" : "/training-3d?view=compare&exercise=push-up");
    })().catch(error => report({ phase: "fatal", role, error: String(error) }));
  }, []);
  return <main className="p-6">Signing into the Ascend iPhone test.</main>;
}
