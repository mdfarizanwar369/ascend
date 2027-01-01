"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { exercise3DLibrary, prepareExercise3D } from "@/lib/exercise3DAssets";
import type { ExercisePlayer } from "@/vendor/talktofit";

const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40";
const privateNote = "Your video stays on this device.";

export function SquatComparison() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef<ExercisePlayer>();
  const url = useRef<string>();
  const request = useRef(0);
  const priorFrame = useRef(0);
  const clock = useRef(0);
  const runId = useRef(0);
  const [ready, setReady] = useState<"loading" | "ready" | "unavailable">("loading");
  const [referenceDuration, setReferenceDuration] = useState(0);
  const [clipDuration, setClipDuration] = useState(0);
  const [source, setSource] = useState<string>();
  const [message, setMessage] = useState(privateNote);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [speed, setSpeed] = useState(0.5);
  const [quarter, setQuarter] = useState(false);
  const duration = clipDuration || referenceDuration;

  const cancelPlayback = useCallback(() => {
    runId.current++;
    cancelAnimationFrame(request.current);
    request.current = 0;
    priorFrame.current = 0;
  }, []);

  const stop = useCallback(() => {
    cancelPlayback();
    video.current?.pause();
    setPlaying(false);
  }, [cancelPlayback]);

  const draw = useCallback((elapsed: number, total: number) => {
    clock.current = elapsed;
    const reference = player.current;
    if (reference?.frames && total > 0) {
      const frame = Math.round(elapsed / total * (reference.frames - 1));
      if (frame !== reference.frame) reference.seek(frame);
    }
    setPosition(elapsed);
  }, []);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => { if (active) { setReady("unavailable"); setReferenceDuration(0); stop(); } };
    const timeout = window.setTimeout(unavailable, 15000);
    target.addEventListener("webglcontextlost", unavailable);
    void prepareExercise3D("bodyweight-squat", "female").then(async ({ ExercisePlayer }) => {
      if (!active) return;
      const reference = new ExercisePlayer(target, { library: exercise3DLibrary, accent: 0xc4f584 });
      player.current = reference;
      reference.pause();
      if (await reference.load("bodyweight-squat", "female", [1, .85, .5, .35]) && active) {
        reference.showFrom([1, .06, 0]);
        setReferenceDuration((reference.frames - 1) / reference.fps);
        setReady("ready");
      }
    }).catch(unavailable).finally(() => window.clearTimeout(timeout));
    const visibility = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", visibility);
    const clipElement = video.current;
    return () => {
      active = false;
      cancelPlayback();
      window.clearTimeout(timeout);
      target.removeEventListener("webglcontextlost", unavailable);
      document.removeEventListener("visibilitychange", visibility);
      clipElement?.pause();
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = undefined;
      player.current?.dispose();
      player.current = undefined;
    };
  }, [cancelPlayback, stop]);

  function removeClip() {
    stop();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = undefined;
    setSource(undefined);
    setClipDuration(0);
    setMessage(privateNote);
    draw(0, referenceDuration);
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    removeClip();
    url.current = URL.createObjectURL(file);
    setSource(url.current);
    setMessage("Opening your video…");
  }

  function seek(value: number) {
    const clip = video.current;
    if (clip && clipDuration && Math.abs(clip.currentTime - value) > .01) clip.currentTime = value;
    draw(value, duration);
  }

  function togglePlay() {
    if (playing) { stop(); return; }
    if (!duration) return;
    if (clock.current >= duration - .02) seek(0);
    const playback = ++runId.current;
    const clip = video.current;
    const usesClip = Boolean(clip && clipDuration);
    setPlaying(true);
    if (clip && usesClip) {
      clip.playbackRate = speed;
      void clip.play().catch(() => {
        if (playback === runId.current) {
          stop();
          setMessage("The clip did not start. Tap Play again or choose another video.");
        }
      });
    }
    const tick = (now: number) => {
      if (playback !== runId.current) return;
      const elapsed = clip && usesClip ? clip.currentTime
        : clock.current + (priorFrame.current ? Math.min(.10, (now - priorFrame.current) / 1000) * speed : 0);
      priorFrame.current = now;
      draw(Math.min(elapsed, duration), duration);
      if (elapsed >= duration || clip && usesClip && clip.ended) stop();
      else request.current = requestAnimationFrame(tick);
    };
    request.current = requestAnimationFrame(tick);
  }

  return (
    <section>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Compare your squat</h1>
      <p className="mb-4 mt-2 text-sm text-zinc-300">Film one bodyweight squat from the side. Keep your head and feet in view.</p>
      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
          <h2 className="px-3 py-3 text-sm font-semibold">Zoe’s demo</h2>
          <div className="relative h-[clamp(196px,59vw,380px)] bg-[radial-gradient(ellipse_at_50%_35%,#314d39,#111a17_78%)]">
            <canvas ref={canvas} role="img" aria-label="Zoe’s rotatable bodyweight squat demonstration" className="block h-full w-full touch-none" />
            {ready !== "ready" ? <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-3 text-center text-xs text-zinc-200">
              {ready === "loading" ? "Loading Zoe…" : "Zoe’s 3D demo could not open."}
            </p> : null}
          </div>
          <button type="button" disabled={ready !== "ready"} onClick={() => {
            player.current?.showFrom(quarter ? [1, .06, 0] : [.66, .17, .73]);
            setQuarter(!quarter);
          }} className="min-h-11 px-3 text-xs font-semibold text-lime disabled:opacity-40">{quarter ? "Side view" : "Switch to ¾ view"}</button>
        </div>
        <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
          <h2 className="px-3 py-3 text-sm font-semibold">Your squat</h2>
          <div className="relative h-[clamp(196px,59vw,380px)] bg-ink">
            <video ref={video} src={source} muted playsInline preload="metadata" aria-label="Your locally played squat video"
              className={`absolute inset-0 h-full w-full object-contain ${clipDuration ? "" : "invisible"}`}
              onLoadedMetadata={event => {
                const clip = event.currentTarget;
                if (Number.isFinite(clip.duration) && clip.duration > 0) {
                  stop();
                  setClipDuration(clip.duration);
                  draw(0, clip.duration);
                  clip.playbackRate = speed;
                  if (clip.readyState < HTMLMediaElement.HAVE_CURRENT_DATA && clip.duration > .06) clip.currentTime = .01;
                  setMessage(privateNote);
                } else {
                  setMessage("This video’s duration is unavailable. Try an MP4 or a new recording.");
                }
              }}
              onError={event => {
                if (!source || !event.currentTarget.error) return;
                removeClip();
                setMessage("This clip could not open. Try a new recording or choose an MP4 file.");
              }} />
            {!clipDuration ? <div className="pointer-events-none absolute inset-0 grid place-items-center px-3 text-center text-xs text-zinc-400">{source ? "Opening clip…" : "Add a squat clip"}</div> : null}
          </div>
          {source ? <button type="button" className="min-h-11 px-3 text-xs font-semibold text-zinc-300" onClick={removeClip}>Remove clip</button> : null}
        </div>
      </div>
      <div className="mt-3 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!duration} onClick={togglePlay} className={`${button} min-w-20 bg-lime text-ink`}>{playing ? "Pause" : "Play"}</button>
          {[0.5, 1].map(value => <button type="button" key={value} aria-pressed={value === speed}
            className={`${button} ${value === speed ? "bg-lime/15 text-lime" : ""}`}
            onClick={() => { stop(); setSpeed(value); }}>{value}×</button>)}
          <span className="ml-auto text-xs tabular-nums text-zinc-300">{position.toFixed(1)} / {duration.toFixed(1)} s</span>
        </div>
        <input type="range" aria-label="Playback position" aria-valuetext={`${position.toFixed(1)} seconds`}
          disabled={!duration} min={0} max={duration || 1} step={0.01} value={Math.min(position, duration)}
          className="mt-2 h-8 w-full accent-lime" onChange={event => { stop(); seek(Number(event.target.value)); }} />
        <p className="text-xs text-zinc-400">{clipDuration ? "One Zoe rep is fitted to your clip length." : "Drag Zoe’s 3D demo to change the angle."}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className={`${button} cursor-pointer bg-lime text-ink focus-within:ring-2 focus-within:ring-white`}>
          Record squat<input type="file" accept="video/*" capture="environment" className="sr-only" aria-label="Record squat" onChange={choose} />
        </label>
        <label className={`${button} cursor-pointer bg-surface focus-within:ring-2 focus-within:ring-white`}>
          Choose video<input type="file" accept="video/*" className="sr-only" aria-label="Choose video" onChange={choose} />
        </label>
      </div>
      <p role="status" className="mt-2 text-xs text-zinc-400">{message}</p>
    </section>
  );
}
