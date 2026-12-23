"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { isIosApp } from "@/lib/appEdition";
import { iosFeedback } from "@/lib/iosFeedback";

const holdMs = 800;

export function useConfirmRemoval() {
  const [message, setMessage] = useState("");
  const pending = useRef<((approved: boolean) => void) | null>(null);
  useEffect(() => () => { pending.current?.(false); }, []);

  function confirmRemoval(prompt: string) {
    if (!isIosApp() || typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) {
      return Promise.resolve(window.confirm(prompt));
    }
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      setMessage(prompt);
    });
  }

  function finish(approved: boolean) {
    pending.current?.(approved);
    pending.current = null;
    setMessage("");
  }

  return { confirmRemoval, removalDialog: message ? <RemoveDialog message={message} finish={finish} /> : null };
}

function RemoveDialog({ message, finish }: { message: string; finish: (approved: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const holdButton = useRef<HTMLButtonElement>(null);
  const label = useId();
  const description = useId();
  const press = useRef<{ id: number; start: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => setReady(true), holdMs);
    return () => window.clearTimeout(timer);
  }, [holding]);
  const [accessibleConfirm, setAccessibleConfirm] = useState(false);

  function reset() {
    press.current = null;
    setHolding(false);
    setReady(false);
    setAccessibleConfirm(false);
  }

  useEffect(() => {
    const element = dialog.current!;
    const button = holdButton.current!;
    // A successful pointerup closes the dialog before a touch generates its
    // compatibility click. Suppress that click so it can't hit the page below.
    const suppressTap = (event: TouchEvent) => event.preventDefault();
    button.addEventListener("touchstart", suppressTap, { passive: false });
    element.showModal();
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      button.removeEventListener("touchstart", suppressTap);
      element.close();
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);

  function inside(event: PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  function approve() {
    reset();
    void iosFeedback("light");
    finish(true);
  }

  return (
    <dialog ref={dialog} aria-labelledby={label} aria-describedby={description} onCancel={() => finish(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-surface p-5 text-white shadow-soft backdrop:bg-black/70">
      <h2 className="text-lg font-semibold" id={label}>Delete this record?</h2>
      <p className="mt-2 break-words text-sm leading-6 text-zinc-300" id={description}>{message}</p>
      <div className="mt-5 flex gap-2">
        <button type="button" className="min-h-12 rounded-xl border border-line px-4 font-semibold" onClick={() => finish(false)}>Cancel</button>
        <button ref={holdButton} type="button" className="ascend-hold-delete relative min-h-12 flex-1 touch-none select-none overflow-hidden rounded-xl border border-red-400/50 bg-red-400/10 px-2 font-semibold text-red-300"
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || press.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            press.current = { id: event.pointerId, start: performance.now() };
            setAccessibleConfirm(false);
            setHolding(true);
          }}
          onPointerMove={(event) => { if (press.current?.id === event.pointerId && !inside(event)) reset(); }}
          onPointerCancel={reset} onLostPointerCapture={reset} onBlur={reset}
          onPointerUp={(event) => {
            const active = press.current;
            if (!active || event.pointerId !== active.id) return;
            if (inside(event) && performance.now() - active.start >= holdMs) approve();
            else reset();
          }}
          onClick={(event) => {
            // VoiceOver, Switch Control and keyboards can activate without a pointer.
            if (event.detail !== 0) return;
            if (accessibleConfirm) approve();
            else setAccessibleConfirm(true);
          }}>
          {holding && <span aria-hidden="true" className="ascend-hold-fill absolute inset-0 bg-red-400/30" style={{ animationDuration: holdMs + "ms" }} />}
          <span className="relative" aria-live="polite">{accessibleConfirm ? "Confirm delete" : ready ? "Release to delete" : "Hold to delete"}</span>
        </button>
      </div>
    </dialog>
  );
}
