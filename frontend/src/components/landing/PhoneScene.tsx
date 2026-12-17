"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight, Rotate3D, RotateCcw } from "lucide-react";
import { AppScreen, ExpandScreen, screens, type ScreenName } from "./AppScreen";
import { useEffect, useRef, useState } from "react";
import { LightTrails } from "./LightTrails";
import p from "./phone.module.css";

// A rigid assembly with independent front, back, rails, lenses and keys.
// All lengths scale together with the scene so the depth stays proportional.
function Handset({ name }: { name: ScreenName }) {
  return (
    <div className={p.handset}>
      {Array.from({ length: 17 }, (_, i) => (
        <i key={i} className={p.rim} style={{ transform: `translateZ(${(i - 8) * 1.75}em)` }} />
      ))}
      <div className={p.back}>
        <div className={p.camera}><i /><i /><i /><b /></div>
        <Image src="/brand/ascend-mark-exact.png" alt="" width={88} height={71} />
      </div>
      <div className={p.left}><i /><i /><i /></div><div className={p.right}><i /></div>
      <div className={p.base}><span /></div><div className={p.cap} />
      <div className={p.front}>
        <div className={p.display} key={name}><AppScreen name={name} priority={name === "today"} /></div>
      </div>
    </div>
  );
}

export function PhoneScene() {
  const scene = useRef<HTMLDivElement>(null);
  const screenButton = useRef<HTMLButtonElement>(null);
  const [turned, setTurned] = useState(false);
  const reset = useRef(() => {});
  const [current, setCurrent] = useState(0);
  const screen = screens[current];

  function step(by: number) {
    reset.current();
    setCurrent(i => (i + by + screens.length) % screens.length);
  }

  useEffect(() => {
    const el = scene.current!;
    const hero = el.closest("section")!;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, visible = true, pointer: number | null = null;
    let travel = 0, lastX = 0, yaw = 0, pitch = 0, drag = 0, tx = 0, ty = 0, progress = 0;

    function draw() {
      frame = 0;
      const target = drag + tx * 10 + progress * 34;
      const incline = -ty * 7 + progress * 9;
      const rate = motion.matches ? 1 : pointer !== null ? .48 : .115;
      yaw += (target - yaw) * rate;
      pitch += (incline - pitch) * rate;
      el.style.setProperty("--yaw", yaw.toFixed(2) + "deg");
      el.style.setProperty("--pitch", pitch.toFixed(2) + "deg");
      el.style.setProperty("--roll", (progress * -13).toFixed(2) + "deg");
      el.style.setProperty("--shine", 44 + Math.sin((yaw - 18) * .04) * 47 + "%");
      if (Math.abs(yaw - target) + Math.abs(pitch - incline) > .05) schedule();
    }
    function schedule() {
      if (visible && !frame) frame = requestAnimationFrame(draw);
    }
    function scroll() {
      if (!visible) return;
      progress = motion.matches ? 0 : Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / hero.offsetHeight));
      schedule();
    }
    function center() {
      tx = ty = 0;
      schedule();
    }
    function turn(delta: number) {
      drag += delta;
      setTurned(Math.abs(drag) > .5);
      schedule();
    }
    function move(e: PointerEvent) {
      if (e.pointerId === pointer) {
        travel += Math.abs(e.clientX - lastX);
        turn((e.clientX - lastX) * 410 / el.offsetWidth);
        lastX = e.clientX;
      } else if (pointer === null && e.pointerType === "mouse" && !motion.matches) {
        const rect = hero.getBoundingClientRect();
        tx = (e.clientX - rect.left) / rect.width * 2 - 1;
        ty = (e.clientY - rect.top) / rect.height * 2 - 1;
        schedule();
      }
    }
    function start(e: PointerEvent) {
      if (e.button !== 0 || pointer !== null) return;
      travel = 0;
      el.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      lastX = e.clientX;
      center();
    }
    function activate(e: PointerEvent) {
      if (pointer !== e.pointerId || travel > 5) return;
      const area = el.getBoundingClientRect();
      const position = (e.clientX - area.left) / area.width;
      if (position > .22 && position < .78) screenButton.current?.click();
    }
    function end(e: PointerEvent) {
      if (pointer !== e.pointerId) return;
      pointer = null;
      if (Math.abs(drag) < 4) restore();
    }
    function restore() {
      // Choose the shortest arc back even after several full turns.
      yaw -= Math.round(yaw / 360) * 360;
      drag = 0;
      setTurned(false);
      center();
    }
    function key(e: KeyboardEvent) {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        turn(e.key === "ArrowRight" ? 30 : -30);
      }
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        screenButton.current?.click();
      }
      if (["Home", "Escape"].includes(e.key)) {
        e.preventDefault();
        restore();
      }
    }
    function preferences() { center(); scroll(); }
    reset.current = restore;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) scroll();
    });
    observer.observe(hero);
    el.addEventListener("pointerdown", start);
    el.addEventListener("pointerup", activate);
    el.addEventListener("lostpointercapture", end);
    el.addEventListener("keydown", key);
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerleave", center);
    motion.addEventListener("change", preferences);
    window.addEventListener("scroll", scroll, { passive: true });
    scroll();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener("pointerdown", start);
      el.removeEventListener("pointerup", activate);
      el.removeEventListener("lostpointercapture", end);
      el.removeEventListener("keydown", key);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", center);
      motion.removeEventListener("change", preferences);
      window.removeEventListener("scroll", scroll);
    };
  }, []);

  return (
    <>
      <LightTrails />
      <div className={p.showcase}>
        <div className={p.scene} ref={scene} role="button" aria-haspopup="dialog" tabIndex={0}
          aria-label="Enlarge Ascend preview. Drag or use arrow keys to rotate. Press Home to reset.">
          <div className={p.model} aria-hidden="true">
            <Handset name={screen.name} />
          </div>
        </div>
        <div className={p.controls} role="group" aria-label="Browse app screens">
          <button type="button" aria-label="Previous app screen" onClick={() => step(-1)}><ChevronLeft size={21} /></button>
          <button type="button" aria-label="Next app screen" onClick={() => step(1)}><ChevronRight size={21} /></button>
        </div>
        <div className={p.hint}>
          <span className={p.caption} aria-live="polite">{screen.label}</span>
          <ExpandScreen name={screen.name} onStep={step} trigger={screenButton} />
          {turned ? (
            <button type="button" onClick={() => { reset.current(); scene.current?.focus({ preventScroll: true }); }}>
              <RotateCcw size={16} /> Reset view
            </button>
          ) : <span><Rotate3D size={18} /> Drag to rotate</span>}
        </div>
      </div>
    </>
  );
}
