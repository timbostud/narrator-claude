/// <reference lib="webworker" />
// German voice: Piper VITS model (Thorsten) running on ONNX Runtime Web.
// Phonemes come from eSpeak NG compiled to WebAssembly (same front-end Piper was trained with).
import * as ort from "onnxruntime-web/wasm";
import { normalizeGerman } from "./normalize-de.ts";
import { fetchCached } from "./cache.ts";

declare const self: DedicatedWorkerGlobalScope;

interface PiperConfig {
  audio: { sample_rate: number };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  phoneme_id_map: Record<string, number[]>;
  num_speakers: number;
  espeak: { voice: string };
}

let session: ort.InferenceSession | null = null;
let config: PiperConfig | null = null;

let assetBase = "";
type PhonemizeModule = { callMain(args: string[]): void };
let phonemizerData: ArrayBuffer | null = null;
let phonemizerWasm: ArrayBuffer | null = null;

/**
 * Runs Piper's phonemizer (eSpeak NG) and returns the model's phoneme ids.
 * Punctuation is preserved by Piper itself, so questions rise and commas pause.
 */
async function textToIds(text: string): Promise<number[]> {
  const { default: create } = await import(/* @vite-ignore */ assetBase + "piper/piper_phonemize.mjs");
  return new Promise<number[]>((resolve, reject) => {
    let done = false;
    create({
      print: (data: string) => {
        if (done) return;
        try {
          done = true;
          resolve(JSON.parse(data).phoneme_ids as number[]);
        } catch (e) { reject(e); }
      },
      printErr: (m: string) => { if (!done && /error/i.test(m)) { done = true; reject(new Error(m)); } },
      locateFile: (f: string) => assetBase + "piper/" + f,
      wasmBinary: phonemizerWasm ?? undefined,
      getPreloadedPackage: () => phonemizerData,
    }).then((mod: PhonemizeModule) => {
      mod.callMain(["-l", config!.espeak.voice, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"]);
    }).catch(reject);
  });
}

/** Fade the edges and trim the model's leading/trailing near-silence. */
function polish(pcm: Float32Array, sr: number): Float32Array {
  const thr = 0.004;
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < thr) a++;
  while (b > a && Math.abs(pcm[b]) < thr) b--;
  a = Math.max(0, a - Math.round(sr * 0.012));
  b = Math.min(pcm.length - 1, b + Math.round(sr * 0.04));
  const out = pcm.slice(a, b + 1);
  const fade = Math.min(Math.round(sr * 0.006), out.length >> 1);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    out[i] *= g;
    out[out.length - 1 - i] *= g;
  }
  return out;
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === "init") {
      ort.env.wasm.wasmPaths = msg.wasmPaths;
      assetBase = msg.assetBase;
      // Load the phonemizer binaries once; every sentence reuses them from memory.
      [phonemizerWasm, phonemizerData] = await Promise.all([
        fetchCached(assetBase + "piper/piper_phonemize.wasm", "piper", () => {}),
        fetchCached(assetBase + "piper/piper_phonemize.data", "piper", () => {}),
      ]);
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      const base = msg.modelUrl as string;
      const cfgBuf = await fetchCached(base + ".json", "piper", () => {});
      config = JSON.parse(new TextDecoder().decode(cfgBuf));
      const model = await fetchCached(base, "piper", (loaded, total) =>
        self.postMessage({ type: "progress", loaded, total }));
      session = await ort.InferenceSession.create(new Uint8Array(model), {
        executionProviders: ["wasm"], graphOptimizationLevel: "all",
      });
      // warm-up so the first real sentence starts instantly
      await synth("Hallo.", 1);
      self.postMessage({ type: "ready", sampleRate: config!.audio.sample_rate });
    } else if (msg.type === "synth") {
      const t0 = performance.now();
      const pcm = await synth(msg.text, msg.speed ?? 1);
      self.postMessage({ type: "audio", id: msg.id, pcm, sampleRate: config!.audio.sample_rate, ms: performance.now() - t0 }, [pcm.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: "error", id: msg.id, error: String((err as Error)?.message ?? err) });
  }
};

async function synth(text: string, speed: number): Promise<Float32Array> {
  const ids = await textToIds(normalizeGerman(text));
  const inf = config!.inference;
  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
    // noise_scale: expressiveness, length_scale: tempo (higher = slower), noise_w: rhythm variance
    scales: new ort.Tensor("float32", Float32Array.from([inf.noise_scale, inf.length_scale / speed, inf.noise_w]), [3]),
  };
  if (config!.num_speakers > 1) feeds.sid = new ort.Tensor("int64", BigInt64Array.from([0n]), [1]);
  const out = await session!.run(feeds);
  const raw = out[session!.outputNames[0]].data as Float32Array;
  return polish(raw, config!.audio.sample_rate);
}
