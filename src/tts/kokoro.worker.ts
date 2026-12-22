/// <reference lib="webworker" />
// English voice: Kokoro-82M (StyleTTS2) via transformers.js. WebGPU when available, WASM otherwise.
import { KokoroTTS, env } from "kokoro-js";
import { normalizeEnglish } from "./normalize-en.ts";

declare const self: DedicatedWorkerGlobalScope;

let tts: KokoroTTS | null = null;
const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

async function hasWebGPU(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!gpu && !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

function trim(pcm: Float32Array, sr: number): Float32Array {
  const thr = 0.003;
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < thr) a++;
  while (b > a && Math.abs(pcm[b]) < thr) b--;
  a = Math.max(0, a - Math.round(sr * 0.01));
  b = Math.min(pcm.length - 1, b + Math.round(sr * 0.04));
  return pcm.slice(a, b + 1);
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === "init") {
      env.wasmPaths = msg.wasmPaths;
      const gpu = msg.allowGPU !== false && (await hasWebGPU());
      const device = gpu ? "webgpu" : "wasm";
      // fp32 on GPU gives the cleanest sound; q8 keeps CPU inference fast on phones.
      const dtype = gpu ? "fp32" : (msg.quality === "high" ? "fp32" : "q8");
      const files = new Map<string, { loaded: number; total: number }>();
      tts = await KokoroTTS.from_pretrained(MODEL_ID, {
        dtype, device,
        progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status === "progress" && p.file) {
            files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
            let loaded = 0, total = 0;
            for (const f of files.values()) { loaded += f.loaded; total += f.total; }
            self.postMessage({ type: "progress", loaded, total });
          }
        },
      });
      await tts.generate("Hi.", { voice: msg.voice ?? "af_heart" });
      self.postMessage({ type: "ready", device, dtype, sampleRate: 24000 });
    } else if (msg.type === "synth") {
      const t0 = performance.now();
      const text = normalizeEnglish(msg.text);
      const audio = await tts!.generate(text, { voice: msg.voice, speed: msg.speed ?? 1 });
      const pcm = trim(audio.audio as Float32Array, audio.sampling_rate);
      self.postMessage({ type: "audio", id: msg.id, pcm, sampleRate: audio.sampling_rate, ms: performance.now() - t0 }, [pcm.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: "error", id: msg.id, error: String((err as Error)?.message ?? err) });
  }
};
