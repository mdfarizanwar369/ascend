import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { PILOT_EXERCISE_VISUALS, resolveExerciseVisual, resolveV2WorkoutExerciseVisual } from "@ascend/shared";
import { expect, it } from "vitest";
import { exercise3DAssetRoot } from "@/lib/exercise3DAssets";
import { exercise3DOwnerVisuals } from "@/lib/exercise3DOwnerVisuals";
import ownerExerciseIllustrations from "@/lib/ownerExerciseIllustrations.json";
import {
  defaultComparisonExerciseId, exercise3DPilotVisuals, exerciseComparisonOptions, getExerciseComparisonOption,
  resolveExercise3D, resolveOwnerExercise3DVisual
} from "@/lib/exercise3DPilot";
import { Asset, readClip, type RigHeader } from "@/vendor/talktofit/asset";
import pilotCatalog from "@/vendor/talktofit/pilotCatalog.json";
import { Skin } from "@/vendor/talktofit/skin";

const assetFolder = path.join(process.cwd(), "public", exercise3DAssetRoot);
const rigs = new Map<string, Asset<RigHeader>>();
const readBytes = (filename: string) => Uint8Array.from(readFileSync(path.join(assetFolder, filename))).buffer;

it("provides a distinct clip for each mapped Ascend movement and its reviewed wide-grip variant", () => {
  const canonicalClips = exercise3DPilotVisuals.map(visual => resolveExercise3D(visual.canonicalName, visual.id));
  expect(exercise3DPilotVisuals.map(visual => visual.id)).toEqual(
    [...PILOT_EXERCISE_VISUALS, ...exercise3DOwnerVisuals].map(visual => visual.id),
  );
  expect(canonicalClips.filter(clip => clip?.startsWith("ascend-v1-"))).toHaveLength(58);
  expect(new Set([...canonicalClips, "wide-grip-lat-pulldown"])).toEqual(new Set(Object.keys(pilotCatalog)));
});

it("makes every existing Zoe demo selectable in the owner comparison", () => {
  expect(exerciseComparisonOptions.map(exercise => exercise.id).sort()).toEqual(Object.keys(pilotCatalog).sort());
  expect(getExerciseComparisonOption(defaultComparisonExerciseId)?.name).toBe("Bodyweight Squat");
  expect(getExerciseComparisonOption("wide-grip-lat-pulldown")?.name).toMatch(/wide.grip/i);
  expect(getExerciseComparisonOption("an-unmapped-exercise")).toBeUndefined();
});

it.each(exercise3DOwnerVisuals)("keeps $canonicalName and its movement clip in the owner pilot", visual => {
  const clip = resolveExercise3D(visual.canonicalName, visual.id);
  expect(clip).toBeTruthy();
  for (const name of [visual.canonicalName, ...visual.aliases]) {
    expect(resolveExerciseVisual(name).status).not.toBe("resolved");
    expect(resolveV2WorkoutExerciseVisual(name).status).not.toBe("resolved");
    expect(resolveOwnerExercise3DVisual(name)).toBe(visual);
    expect(resolveExercise3D(name, visual.id)).toBe(clip);
  }
});

it("uses only reviewed Ascend stills while leaving the motion available for every owner exercise", () => {
  const illustrated = exercise3DOwnerVisuals.filter(visual => visual.images);
  expect(new Set(illustrated.map(visual => visual.id))).toEqual(new Set(ownerExerciseIllustrations));
  for (const visual of illustrated) {
    const src = visual.images!.main;
    expect(src).toBe(`/exercise-visuals/ascend-original-v10/${visual.id}-main.webp`);
    const bytes = readFileSync(path.join(process.cwd(), "public", src));
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
  }
});

it.each(Object.entries(pilotCatalog))("ships complete, playable assets for both %s models", (exercise, entry) => {
  for (const model of ["male", "female"] as const) {
    const clip = readClip(readBytes(`clips/${exercise}-${model}.bin`));
    const { rig, prop, stationary, pieces = [], rigid = [] } = clip.header;
    const dependencies = [...new Set([prop, stationary, ...pieces.map(([name]) => name), ...rigid].filter(Boolean))];
    expect(entry.assets[model]).toEqual({ rig, equipment: dependencies });
    for (const name of dependencies) {
      for (const extension of ["bin", "json"]) {
        expect(statSync(path.join(assetFolder, `equipment/${name}.${extension}`)).size).toBeGreaterThan(0);
      }
    }

    let bones = rigs.get(rig);
    if (!bones) {
      const header = JSON.parse(readFileSync(path.join(assetFolder, `rigs/${rig}.json`), "utf8")) as RigHeader;
      bones = new Asset(header, readBytes(`rigs/${rig}.bin`));
      rigs.set(rig, bones);
    }
    const skin = new Skin(clip, bones);
    if (exercise.startsWith("ascend-v1-")) {
      expect(Object.keys(clip.header.paths)).toEqual(["good"]);
      skin.pose(0, { good: 1 });
      const startingPose = skin.points.slice();
      expect(startingPose.every(Number.isFinite)).toBe(true);
      let moves = false;
      for (const time of [0.23, 0.46, 0.69, 0.88]) {
        skin.pose(Math.floor(skin.frames * time), { good: 1 });
        expect(skin.points.every(Number.isFinite)).toBe(true);
        moves ||= skin.points.some((point, i) => Math.abs(point - startingPose[i]) > 0.004);
      }
      expect(moves).toBe(true);
    }
    for (const form of ["good", ...entry.mistakes.map(mistake => mistake.id)]) {
      skin.pose(Math.floor(skin.frames / 2), { [form]: 1 });
      expect(skin.points.every(Number.isFinite)).toBe(true);
    }
  }
});
