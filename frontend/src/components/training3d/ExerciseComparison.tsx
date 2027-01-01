"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { exercise3DLibrary, prepareExercise3D, type Exercise3DId } from "@/lib/exercise3DAssets";
import { defaultComparisonExerciseId, exerciseComparisonOptions, getExerciseComparisonOption } from "@/lib/exercise3DPilot";
import { buildPoseReplay, maxReplaySeconds, minReplaySeconds, replayErrorMessage } from "@/lib/poseReplay";
import type { PoseReplayRenderer } from "@/lib/poseReplayRenderer";
import type { ExercisePlayer } from "@/vendor/talktofit";
import pilotCatalog from "@/vendor/talktofit/pilotCatalog.json";

const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40";
const privateNote = "Your video stays on this device.";

export function ExerciseComparison({ initialExerciseId, replayEnabled }: { initialExerciseId?: string; replayEnabled: boolean }) {
  const [selected, setSelected] = useState(() =>
    getExerciseComparisonOption(initialExerciseId) ?? getExerciseComparisonOption(defaultComparisonExerciseId)!);
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const options = exerciseComparisonOptions.filter(exercise => exercise.name.toLowerCase().includes(search));
  const selectedInResults = options.some(exercise => exercise.id === selected.id);
  return (
    <section>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Compare with Zoe</h1>
      <p className="mb-4 mt-2 text-sm text-zinc-300">Film a short clip of the same movement. Keep your body and any equipment in frame.</p>
      <div className="mb-4 grid gap-2 rounded-2xl border border-line bg-surface p-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm text-zinc-300">
          Search exercises
          <input type="search" className="min-h-11 min-w-0 rounded-lg border border-line bg-ink px-3 text-base text-white"
            placeholder="Squat, row, stretch…" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1 text-sm text-zinc-300">
          Exercise to compare
          <select className="min-h-11 min-w-0 rounded-lg border border-line bg-ink px-3 text-base text-white"
            value={selectedInResults ? selected.id : ""} onChange={event => {
              const next = getExerciseComparisonOption(event.target.value);
              if (next) setSelected(next);
            }}>
            {!selectedInResults ? <option value="" disabled>{options.length ? "Choose a matching exercise" : "No matching 3D demos"}</option> : null}
            {options.map(exercise => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}
          </select>
        </label>
      </div>
      <ExerciseComparisonPlayer key={`${selected.id}:${replayEnabled}`} id={selected.id} name={selected.name} replayEnabled={replayEnabled} />
    </section>
  );
}

function ExerciseComparisonPlayer({ id, name, replayEnabled }: { id: Exercise3DId; name: string; replayEnabled: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const replayCanvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ExercisePlayer>();
  const replay = useRef<PoseReplayRenderer>();
  const analysis = useRef<AbortController>();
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
  const [sideView, setSideView] = useState(id === defaultComparisonExerciseId);
  const [analysisProgress, setAnalysisProgress] = useState<number | null>(null);
  const [replayReady, setReplayReady] = useState(false);
  const [showReplay, setShowReplay] = useState(false);
  const duration = clipDuration || referenceDuration;
  const analyzing = analysisProgress !== null;
  const validReplayDuration = clipDuration >= minReplaySeconds && clipDuration <= maxReplaySeconds;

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
    if (replayCanvas.current && !replayCanvas.current.hidden) replay.current?.seek(elapsed);
    setPosition(elapsed);
  }, []);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => { if (active) { setReady("unavailable"); setReferenceDuration(0); stop(); } };
    const timeout = window.setTimeout(unavailable, 15000);
    target.addEventListener("webglcontextlost", unavailable);
    void prepareExercise3D(id, "female").then(async ({ ExercisePlayer }) => {
      if (!active) return;
      const reference = new ExercisePlayer(target, { library: exercise3DLibrary, accent: 0xc4f584 });
      player.current = reference;
      reference.pause();
      if (await reference.load(id, "female", pilotCatalog[id].muscleWeights) && active) {
        if (id === defaultComparisonExerciseId) reference.showFrom([1, .06, 0]);
        setReferenceDuration((reference.frames - 1) / reference.fps);
        setReady("ready");
      }
    }).catch(unavailable).finally(() => window.clearTimeout(timeout));
    const visibility = () => {
      if (!document.hidden) return;
      stop();
      analysis.current?.abort();
    };
    document.addEventListener("visibilitychange", visibility);
    const clipElement = video.current;
    return () => {
      active = false;
      cancelPlayback();
      window.clearTimeout(timeout);
      target.removeEventListener("webglcontextlost", unavailable);
      document.removeEventListener("visibilitychange", visibility);
      clipElement?.pause();
      analysis.current?.abort();
      analysis.current = undefined;
      replay.current?.dispose();
      replay.current = undefined;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = undefined;
      player.current?.dispose();
      player.current = undefined;
    };
  }, [cancelPlayback, id, stop]);

  function removeClip() {
    stop();
    analysis.current?.abort();
    analysis.current = undefined;
    replay.current?.dispose();
    replay.current = undefined;
    setAnalysisProgress(null);
    setShowReplay(false);
    setReplayReady(false);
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
    if (clip && clipDuration && !showReplay && Math.abs(clip.currentTime - value) > .01) clip.currentTime = value;
    draw(value, duration);
  }

  function togglePlay() {
    if (playing) { stop(); return; }
    if (!duration) return;
    if (clock.current >= duration - .02) seek(0);
    const playback = ++runId.current;
    const clip = video.current;
    const usesClip = Boolean(clip && clipDuration && !showReplay);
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

  function chooseView(nextReplay: boolean) {
    stop();
    if (nextReplay) replay.current?.seek(clock.current);
    else if (video.current && clipDuration) video.current.currentTime = clock.current;
    setShowReplay(nextReplay);
  }

  async function buildReplay() {
    const clip = video.current;
    const target = replayCanvas.current;
    if (!replayEnabled || !clip || !target || !validReplayDuration || analysis.current) return;
    stop();
    const resumeAt = clock.current;
    const run = new AbortController();
    analysis.current = run;
    setAnalysisProgress(0);
    setMessage(privateNote);
    try {
      const frames = await buildPoseReplay(clip, run.signal, setAnalysisProgress);
      const { PoseReplayRenderer } = await import("@/lib/poseReplayRenderer");
      run.signal.throwIfAborted();
      replay.current?.dispose();
      replay.current = new PoseReplayRenderer(target, frames);
      replay.current.seek(resumeAt);
      setReplayReady(true);
      setShowReplay(true);
    } catch (error) {
      if (analysis.current === run) setMessage(run.signal.aborted ? privateNote : replayErrorMessage(error));
    } finally {
      if (analysis.current === run) {
        analysis.current = undefined;
        setAnalysisProgress(null);
        clip.currentTime = resumeAt;
        draw(resumeAt, clipDuration);
      }
    }
  }

  return (
    <section aria-label={`${name} comparison`}>
      <h2 className="mb-3 text-xl font-semibold">{name}</h2>
      <section aria-label="Your clip" className="mb-3 rounded-2xl border border-line bg-surface p-3">
        <h3 className="text-sm font-semibold">Your clip</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          <label className={`${button} cursor-pointer bg-lime text-ink focus-within:ring-2 focus-within:ring-white`}>
            Record video<input type="file" accept="video/*" capture="environment" className="sr-only" aria-label="Record video" onChange={choose} />
          </label>
          <label className={`${button} cursor-pointer bg-ink focus-within:ring-2 focus-within:ring-white`}>
            Choose video<input type="file" accept="video/*" className="sr-only" aria-label="Choose video" onChange={choose} />
          </label>
          {source ? <button type="button" className="min-h-11 px-2 text-xs font-semibold text-zinc-300" onClick={removeClip}>Remove clip</button> : null}
        </div>
        {replayEnabled && clipDuration > 0 ? <div className="mt-2 border-t border-line pt-2">
          {replayReady ? <div className="flex flex-wrap gap-2" role="group" aria-label="Your movement view">
            <button type="button" className={`${button} ${showReplay ? "" : "bg-lime/15 text-lime"}`}
              aria-pressed={!showReplay} onClick={() => chooseView(false)}>Video</button>
            <button type="button" className={`${button} ${showReplay ? "bg-lime/15 text-lime" : ""}`}
              aria-pressed={showReplay} onClick={() => chooseView(true)}>3D replay</button>
          </div> : analyzing ? (
            <button type="button" className={button} onClick={() => analysis.current?.abort()}>Cancel replay</button>
          ) : (
            <button type="button" className={`${button} bg-lime/15 text-lime`} disabled={!validReplayDuration} onClick={() => void buildReplay()}>Build 3D replay</button>
          )}
          {!validReplayDuration ? <p className="mt-2 text-xs text-zinc-400">Use a clip between half a second and 12 seconds for 3D replay.</p> : null}
          {showReplay ? <p className="mt-2 text-xs text-zinc-400">Estimated from your video. Drag the 3D replay to rotate it.</p> : null}
        </div> : null}
        <p role="status" className="mt-2 text-xs text-zinc-400">{message}</p>
      </section>
      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
          <h3 className="px-3 py-3 text-sm font-semibold">Zoe’s demo</h3>
          <div className="relative h-[clamp(196px,59vw,380px)] bg-[radial-gradient(ellipse_at_50%_35%,#314d39,#111a17_78%)]">
            <canvas ref={canvas} role="img" aria-label={`Zoe’s rotatable ${name} demonstration`} className="block h-full w-full touch-none" />
            {ready !== "ready" ? <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-3 text-center text-xs text-zinc-200">
              {ready === "loading" ? "Loading Zoe…" : "Zoe’s 3D demo could not open."}
            </p> : null}
          </div>
          <button type="button" disabled={ready !== "ready"} onClick={() => {
            if (sideView) player.current?.resetView();
            else player.current?.showFrom([1, .06, 0]);
            setSideView(!sideView);
          }} className="min-h-11 px-3 text-xs font-semibold text-lime disabled:opacity-40">{sideView ? "Default angle" : "Side view"}</button>
        </div>
        <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
          <h3 className="px-3 py-3 text-sm font-semibold">{showReplay ? "Your 3D replay" : "Your video"}</h3>
          <div className="relative h-[clamp(196px,59vw,380px)] bg-ink">
            <video ref={video} src={source} muted playsInline preload="metadata" aria-label="Your locally played exercise video"
              className={`absolute inset-0 h-full w-full object-contain ${clipDuration && !showReplay ? "" : "invisible"}`}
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
            {replayEnabled ? <canvas ref={replayCanvas} hidden={!showReplay} role="img"
              aria-label="Your rotatable 3D movement replay"
              className={`absolute inset-0 h-full w-full touch-none ${showReplay ? "bg-[radial-gradient(ellipse_at_50%_35%,#314d39,#111a17_78%)]" : "hidden"}`} /> : null}
            {analyzing ? <p className="pointer-events-none absolute inset-0 grid place-items-center bg-ink/80 px-3 text-center text-xs text-zinc-200">
              {analysisProgress > 0 ? `Tracking movement… ${Math.round(analysisProgress * 100)}%` : "Loading body tracking…"}
            </p> : null}
            {!clipDuration ? <div className="pointer-events-none absolute inset-0 grid place-items-center px-3 text-center text-xs text-zinc-400">{source ? "Opening clip…" : "Add your video"}</div> : null}
          </div>
        </div>
      </div>
      <div className="mt-3 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!duration || analyzing} onClick={togglePlay} className={`${button} min-w-20 bg-lime text-ink`}>{playing ? "Pause" : "Play"}</button>
          {[0.5, 1].map(value => <button type="button" key={value} aria-pressed={value === speed}
            className={`${button} ${value === speed ? "bg-lime/15 text-lime" : ""}`}
            onClick={() => { stop(); setSpeed(value); }}>{value}×</button>)}
          <span className="ml-auto text-xs tabular-nums text-zinc-300">{position.toFixed(1)} / {duration.toFixed(1)} s</span>
        </div>
        <input type="range" aria-label="Playback position" aria-valuetext={`${position.toFixed(1)} seconds`}
          disabled={!duration || analyzing} min={0} max={duration || 1} step={0.01} value={Math.min(position, duration)}
          className="mt-2 h-8 w-full accent-lime" onChange={event => { stop(); seek(Number(event.target.value)); }} />
        <p className="text-xs text-zinc-400">{clipDuration ? "Zoe’s demo is timed to your clip for comparison." : "Drag Zoe’s 3D demo to change the angle."}</p>
      </div>
    </section>
  );
}
