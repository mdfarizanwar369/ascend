"""Render Ascend-authored keyframes with TalktoFit's MIT-licensed motion compiler."""

import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import importlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys


UPSTREAM_REVISION = "61230a8"
MODELS = ("male", "female")
FRONTEND = Path(__file__).resolve().parents[2]
ASSET_ROOT = FRONTEND / "public" / "exercise-visuals" / "talktofit-v2.2.4"
PILOT_CATALOG = FRONTEND / "src" / "vendor" / "talktofit" / "pilotCatalog.json"
compiler = None
movements = None


def initialize(upstream, output):
    global compiler, movements
    os.environ["GOOD"] = "1"
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    sys.path.insert(0, str(upstream / "motions"))
    compiler = importlib.import_module("build")
    compiler.DATA = output
    compiler.Flow = importlib.import_module("poses").AscendFlow
    movements = compiler.lib.ALL
    for category in ("mobility", "strength", "conditioning"):
        importlib.import_module(category).register()


def compile_motion(task):
    index, model = task
    return compiler.build((index, model))


def read_clip(file):
    data = file.read_bytes()
    magic, start = struct.unpack_from("<4sI", data)
    if magic != b"TTF1":
        raise ValueError(f"Invalid clip {file}")
    return json.loads(data[8:start])


def collect_assets(upstream, output, exercises):
    catalog = {}
    for exercise in exercises:
        id_ = exercise["id"]
        clips = {model: output / "clips" / f"{id_}-{model}.bin" for model in MODELS}
        if not all(file.is_file() for file in clips.values()):
            continue
        entry = {"muscleWeights": [share for _, share in exercise["muscles"]], "mistakes": [], "assets": {}}
        for model, clip in clips.items():
            header = read_clip(clip)
            rig = header["rig"]
            equipment = [header.get("prop"), header.get("stationary")]
            equipment += [piece[0] for piece in header.get("pieces", [])] + header.get("rigid", [])
            names = list(dict.fromkeys(name for name in equipment if name))
            for folder, file_ids in (("rigs", [rig]), ("equipment", names)):
                for file_id in file_ids:
                    for suffix in ("bin", "json"):
                        file = output / folder / f"{file_id}.{suffix}"
                        if not file.exists():
                            shutil.copyfile(upstream / "data" / folder / file.name, file)
            if hashlib.sha256((output / "rigs" / f"{rig}.bin").read_bytes()).hexdigest() != header["rigHash"]:
                raise ValueError(f"Rig mismatch for {id_} ({model})")
            entry["assets"][model] = {"rig": rig, "equipment": names}
        catalog[id_] = entry
    return catalog


def install_assets(output, catalog):
    files = set()
    for id_, entry in catalog.items():
        for model, assets in entry["assets"].items():
            files.add(Path("clips") / f"{id_}-{model}.bin")
            for extension in ("bin", "json"):
                files.add(Path("rigs") / f"{assets['rig']}.{extension}")
                files.update(Path("equipment") / f"{name}.{extension}" for name in assets["equipment"])
    for file in sorted(files):
        source, target = output / file, ASSET_ROOT / file
        if target.exists() and target.read_bytes() == source.read_bytes():
            continue
        if target.exists() and not file.name.startswith("ascend-v1-"):
            raise ValueError(f"Shared asset differs from the published version: {file}")
        shutil.copyfile(source, target)

    existing = json.loads(PILOT_CATALOG.read_text(encoding="utf8"))
    existing.update(catalog)
    PILOT_CATALOG.write_text(json.dumps(existing, indent=2, ensure_ascii=False) + "\n", encoding="utf8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--talktofit", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--jobs", default=4, type=int)
    parser.add_argument("--only", nargs="*", help="Ascend exercise IDs without the ascend-v1 prefix")
    parser.add_argument("--install", action="store_true", help="Copy the completed originals into the frontend")
    args = parser.parse_args()
    upstream, output = args.talktofit.resolve(), args.out.resolve()
    revision = subprocess.check_output(["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True).strip()
    if not revision.startswith(UPSTREAM_REVISION):
        parser.error(f"Use TalktoFit v2.2.4 ({UPSTREAM_REVISION})")
    for folder in ("clips", "equipment", "rigs"):
        (output / folder).mkdir(parents=True, exist_ok=True)

    initialize(upstream, output)
    all_ids = [(index, exercise) for index, exercise in enumerate(movements) if exercise["set"] == "ascend"]
    selection = [exercise for exercise in all_ids if not args.only or exercise[1]["id"].removeprefix("ascend-v1-") in args.only]
    if not selection or (args.only and len(selection) != len(set(args.only))):
        parser.error("One or more selected Ascend exercise IDs are unknown")
    for prop in {exercise["prop"] for _, exercise in selection if exercise["prop"]}:
        compiler.lib.HELD[prop]().save(output / "equipment", prop)

    tasks = [(index, model) for index, _ in selection for model in MODELS]
    failed = False
    with ProcessPoolExecutor(args.jobs, initializer=initialize, initargs=(upstream, output)) as executor:
        for result in executor.map(compile_motion, tasks):
            print(result, flush=True)
            failed |= result.startswith("FAIL")
    if failed:
        sys.exit(1)
    catalog = collect_assets(upstream, output, [exercise for _, exercise in all_ids])
    (output / "catalog.json").write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf8")
    print(f"{len(catalog)} Ascend exercises available in both models")
    if args.install:
        if len(catalog) != len(all_ids):
            parser.error("Render both models for every Ascend demo before installing")
        install_assets(output, catalog)


if __name__ == "__main__":
    main()
