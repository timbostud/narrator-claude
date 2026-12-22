// Copies the ONNX Runtime WebAssembly binaries into public/ so the app works
// fully offline and never depends on a CDN at runtime.
import { cpSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jobs = [
  // Runtime used by the German (Piper) worker
  { from: "node_modules/onnxruntime-web/dist", to: "public/ort/piper",
    files: ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"] },
  // Runtime bundled inside transformers.js, used by the English (Kokoro) worker
  { from: "node_modules/@huggingface/transformers/dist", to: "public/ort/kokoro",
    files: ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"] },
];
for (const job of jobs) {
  mkdirSync(join(root, job.to), { recursive: true });
  for (const f of job.files) {
    const src = join(root, job.from, f);
    if (!existsSync(src)) { console.warn(`[copy-ort] missing ${src}`); continue; }
    cpSync(src, join(root, job.to, f));
  }
}

// Piper's own phonemizer (eSpeak NG + all language data) – exactly what the voices were trained with.
const piperSrc = join(root, "node_modules/@diffusionstudio/piper-wasm/build");
const piperDst = join(root, "public/piper");
mkdirSync(piperDst, { recursive: true });
cpSync(join(piperSrc, "piper_phonemize.wasm"), join(piperDst, "piper_phonemize.wasm"));
cpSync(join(piperSrc, "piper_phonemize.data"), join(piperDst, "piper_phonemize.data"));
// The Emscripten glue is UMD; append an ES export so module workers can import it.
writeFileSync(join(piperDst, "piper_phonemize.mjs"),
  readFileSync(join(piperSrc, "piper_phonemize.js"), "utf8") + "\nexport default createPiperPhonemize;\n");

console.log("[copy-ort] ONNX runtime + Piper phonemizer ready");
