const { cpSync, mkdirSync } = require("node:fs");
const path = require("node:path");
const { buildSync } = require("esbuild");

const frontend = path.resolve(__dirname, "..");
const output = path.join(frontend, "public/pose-replay/v1");
const packageDirectory = path.dirname(require.resolve("@mediapipe/tasks-vision"));
mkdirSync(output, { recursive: true });
cpSync(path.join(packageDirectory, "wasm"), path.join(output, "wasm"), { recursive: true });
buildSync({
  entryPoints: [path.join(frontend, "src/lib/poseReplayWorker.ts")],
  outfile: path.join(output, "worker.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  minify: true,
  target: ["safari16.4", "chrome108"],
  legalComments: "eof",
});
