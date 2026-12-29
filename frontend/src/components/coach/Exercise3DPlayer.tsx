"use client";

import { useEffect, useRef, useState } from "react";
import type { ExercisePlayer, Sex } from "@/vendor/talktofit";
import pilotCatalog from "@/vendor/talktofit/pilotCatalog.json";
import { exercise3DAssetRoot, exercise3DLibrary, prepareExercise3D, type Exercise3DId } from "@/lib/exercise3DAssets";

export type Exercise3DState = "closed" | "loading" | "ready" | "unavailable";

const button = "min-h-11 rounded-lg border border-line px-3 text-xs font-semibold text-zinc-100";
const select = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-2 text-sm text-zinc-100";

export function Exercise3DPlayer({ id, name, ready, onStateChange }: {
  id: Exercise3DId;
  name: string;
  ready: boolean;
  onStateChange: (state: Exercise3DState) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<ExercisePlayer>();
  const [playing, setPlaying] = useState(false);
  const [body, setBody] = useState<Sex>("male");
  const [slow, setSlow] = useState(false);
  const [form, setForm] = useState("");
  const exercise = pilotCatalog[id];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let active = true;
    let player: ExercisePlayer | undefined;
    const unavailable = () => { if (active) onStateChange("unavailable"); };
    const timeout = window.setTimeout(unavailable, 20_000);
    canvas.addEventListener("webglcontextlost", unavailable);

    const load = async () => {
      try {
        const { ExercisePlayer } = await prepareExercise3D(id, body);
        if (!active) return;
        player = new ExercisePlayer(canvas, { library: exercise3DLibrary, background: 0xe8edf2 });
        playerRef.current = player;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduceMotion || document.hidden) player.pause();
        if (await player.load(id, body, exercise.muscleWeights) && active) {
          setPlaying(player.playing);
          onStateChange("ready");
        }
      } catch {
        unavailable();
      } finally {
        window.clearTimeout(timeout);
      }
    };

    function pauseWhenHidden() {
      if (!document.hidden || !player) return;
      player.pause();
      setPlaying(false);
    }

    document.addEventListener("visibilitychange", pauseWhenHidden);
    void load();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      canvas.removeEventListener("webglcontextlost", unavailable);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      playerRef.current = undefined;
      player?.dispose();
    };
  }, [id, body, exercise, onStateChange]);

  return (
    <div hidden={!ready} className="space-y-2">
      <canvas key={body} ref={canvasRef} role="img" aria-label={`${name} 3D demonstration`} className="block h-64 w-full touch-none rounded-lg bg-slate-200 sm:h-80" />
      <p className="text-xs text-zinc-400">Drag to rotate. Pinch or scroll to zoom.</p>
      {name === "Walk Intervals" || name === "Walk-Jog Intervals" ? <p className="text-xs text-zinc-400">Movement preview. Follow the interval times in your workout.</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => {
          const player = playerRef.current;
          if (!player) return;
          if (playing) player.pause();
          else player.play();
          setPlaying(!playing);
        }}>{playing ? "Pause" : "Play"}</button>
        <button type="button" aria-pressed={slow} className={button} onClick={() => {
          if (playerRef.current) playerRef.current.speed = slow ? 1 : 0.5;
          setSlow(!slow);
        }}>Half speed</button>
      </div>
      {exercise.mistakes.length ? <label className="block text-xs text-zinc-300">
        Form
        <select className={select} value={form} onChange={event => {
          const value = event.target.value;
          setForm(value);
          playerRef.current?.compare(exercise.mistakes.find(mistake => mistake.id === value) ?? null);
        }}>
          <option value="">Correct form</option>
          {exercise.mistakes.map(mistake => <option key={mistake.id} value={mistake.id}>Mistake: {mistake.label}</option>)}
        </select>
      </label> : null}
      <label className="block text-xs text-zinc-300">
        Model
        <select className={select} value={body} onChange={event => {
          setForm("");
          setSlow(false);
          onStateChange("loading");
          setBody(event.target.value as Sex);
        }}>
          <option value="male">Male</option>
          <option value="female">Female</option>
        </select>
      </label>
      <p className="flex flex-wrap gap-x-2 text-xs text-zinc-400">
        <a className="underline" href={`${exercise3DAssetRoot}/TALKTOFIT-LICENSE.txt`} target="_blank" rel="noreferrer">TalktoFit MIT license</a>
        <a className="underline" href={`${exercise3DAssetRoot}/GYM3D-LICENSE.txt`} target="_blank" rel="noreferrer">gym3d MIT license</a>
        <a className="underline" href={`${exercise3DAssetRoot}/THREE-LICENSE.txt`} target="_blank" rel="noreferrer">Three.js MIT license</a>
      </p>
    </div>
  );
}
