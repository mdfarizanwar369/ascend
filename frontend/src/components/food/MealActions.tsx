"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Camera, MessageSquareText, Pencil, X } from "lucide-react";
import { iosFeedback } from "@/lib/iosFeedback";
import { queueMealPhoto } from "@/lib/mealPhotoHandoff";

const option = "ascend-pressable flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-ink px-4 text-left font-semibold";

export function MealActions({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function select() {
    void iosFeedback("light");
    close();
  }

  return (
    <dialog ref={dialog} id="meal-action-sheet" aria-labelledby="meal-actions-title" onCancel={close}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="ascend-meal-actions mx-auto mb-0 mt-auto w-full max-w-md rounded-t-3xl bg-surface p-0 text-white backdrop:bg-black/65">
      <section className="space-y-3 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between">
          <h2 id="meal-actions-title" className="text-xl font-semibold">Log meal</h2>
          <button type="button" className="grid size-11 place-items-center rounded-full border border-line" aria-label="Close meal options" onClick={close}><X size={18} /></button>
        </div>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          if (!queueMealPhoto(file)) {
            setError("Sign in again to add a meal photo.");
            return;
          }
          close();
          router.push("/food-log?entry=photo");
        }} />
        <button className={option} type="button" onClick={() => { void iosFeedback("light"); camera.current?.click(); }}>
          <Camera className="text-lime" size={21} /> Take photo
        </button>
        {error && <p role="alert" className="text-sm text-amber">{error}</p>}
        <Link href="/food-log?entry=describe" onClick={select} className={option}><MessageSquareText className="text-calm" size={21} /> Describe meal</Link>
        <Link href="/food-log?entry=manual" onClick={select} className={option}><Pencil className="text-purple-300" size={21} /> Manual entry</Link>
      </section>
    </dialog>
  );
}
