const { copyFileSync, mkdirSync } = require("node:fs");
const { dirname, join } = require("node:path");

const enginePackage = dirname(require.resolve("tesseract.js/package.json"));
const corePackage = dirname(require.resolve("tesseract.js-core/package.json", { paths: [enginePackage] }));
const modelPackage = dirname(require.resolve("@tesseract.js-data/eng/package.json"));
const output = join(__dirname, "../public/food-label-ocr/v7");
mkdirSync(output, { recursive: true });

copyFileSync(join(enginePackage, "dist/worker.min.js"), join(output, "worker.min.js"));
copyFileSync(join(enginePackage, "LICENSE.md"), join(output, "tesseract.js-license.md"));
copyFileSync(join(corePackage, "LICENSE"), join(output, "tesseract.js-core-license.txt"));
copyFileSync(join(modelPackage, "4.0.0_best_int/eng.traineddata.gz"), join(output, "eng.traineddata.gz"));
for (const variant of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  for (const extension of ["wasm.js", "wasm"]) {
    const file = `tesseract-core-${variant}.${extension}`;
    copyFileSync(join(corePackage, file), join(output, file));
  }
}
