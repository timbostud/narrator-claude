// Voice registry + promise-based client for the synthesis workers.
import type { Lang } from "./segment.ts";

export interface VoiceInfo {
  id: string;
  lang: Lang;
  name: string;
  description: string;
  engine: "kokoro" | "piper";
  /** engine specific voice key (Kokoro voice name or Piper model path) */
  key: string;
  sizeMB: number;
}

const PIPER_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE/";

export const VOICES: VoiceInfo[] = [
  { id: "en-heart", lang: "en", name: "Aria", description: "Warm, expressive American English", engine: "kokoro", key: "af_heart", sizeMB: 92 },
  { id: "en-bella", lang: "en", name: "Bella", description: "Bright, lively American English", engine: "kokoro", key: "af_bella", sizeMB: 92 },
  { id: "en-michael", lang: "en", name: "Michael", description: "Calm American English", engine: "kokoro", key: "am_michael", sizeMB: 92 },
  { id: "en-emma", lang: "en", name: "Emma", description: "Clear British English", engine: "kokoro", key: "bf_emma", sizeMB: 92 },
  { id: "de-thorsten-high", lang: "de", name: "Thorsten", description: "Natürliche deutsche Stimme · höchste Qualität", engine: "piper", key: PIPER_BASE + "thorsten/high/de_DE-thorsten-high.onnx", sizeMB: 109 },
  { id: "de-thorsten-medium", lang: "de", name: "Thorsten Kompakt", description: "Deutsch · schneller auf älteren Handys", engine: "piper", key: PIPER_BASE + "thorsten/medium/de_DE-thorsten-medium.onnx", sizeMB: 61 },
];

export const DEFAULT_VOICE: Record<Lang, string> = { en: "en-heart", de: "de-thorsten-high" };

export function voiceById(id: string): VoiceInfo {
  return VOICES.find((v) => v.id === id) ?? VOICES[0];
}

export interface SynthResult { pcm: Float32Array; sampleRate: number; ms: number }

type Status = "idle" | "loading" | "ready" | "error";

/** One worker per engine/model. Requests are serialised inside the worker. */
export class VoiceClient {
  status: Status = "idle";
  progress = 0;
  device = "";
  error = "";
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: SynthResult) => void; reject: (e: Error) => void }>();
  private readyPromise: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private modelKey: string;

  constructor(readonly engine: "kokoro" | "piper", modelKey: string, private quality: "auto" | "high" = "auto") {
    this.modelKey = modelKey;
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { this.listeners.forEach((f) => f()); }

  load(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.status = "loading";
    this.emit();
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    this.worker = this.engine === "kokoro"
      ? new Worker(new URL("./kokoro.worker.ts", import.meta.url), { type: "module" })
      : new Worker(new URL("./piper.worker.ts", import.meta.url), { type: "module" });

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.worker!.onmessage = (e) => {
        const m = e.data;
        if (m.type === "progress") {
          this.progress = m.total ? m.loaded / m.total : 0;
          this.emit();
        } else if (m.type === "ready") {
          this.status = "ready";
          this.device = m.device ?? "wasm";
          this.progress = 1;
          this.emit();
          resolve();
        } else if (m.type === "audio") {
          const p = this.pending.get(m.id);
          this.pending.delete(m.id);
          p?.resolve({ pcm: m.pcm, sampleRate: m.sampleRate, ms: m.ms });
        } else if (m.type === "error") {
          if (m.id != null && this.pending.has(m.id)) {
            this.pending.get(m.id)!.reject(new Error(m.error));
            this.pending.delete(m.id);
          } else {
            this.status = "error";
            this.error = m.error;
            this.readyPromise = null;
            this.emit();
            reject(new Error(m.error));
          }
        }
      };
      this.worker!.onerror = (ev) => {
        this.status = "error";
        this.error = ev.message || "Worker crashed";
        this.readyPromise = null;
        this.emit();
        reject(new Error(this.error));
      };
      this.worker!.postMessage({
        type: "init",
        modelUrl: this.modelKey,
        voice: this.modelKey,
        quality: this.quality,
        assetBase: base,
        wasmPaths: base + (this.engine === "kokoro" ? "ort/kokoro/" : "ort/piper/"),
      });
    });
    return this.readyPromise;
  }

  async synth(text: string, opts: { voice?: string; speed?: number } = {}): Promise<SynthResult> {
    await this.load();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ type: "synth", id, text, voice: opts.voice, speed: opts.speed });
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.status = "idle";
    for (const p of this.pending.values()) p.reject(new Error("disposed"));
    this.pending.clear();
  }
}

/** Keeps one client per engine/model and hands out the right one per voice. */
export class VoiceBank {
  private clients = new Map<string, VoiceClient>();
  constructor(private quality: () => "auto" | "high") {}

  clientFor(v: VoiceInfo): VoiceClient {
    const key = v.engine === "kokoro" ? "kokoro" : v.key;
    let c = this.clients.get(key);
    if (!c) {
      c = new VoiceClient(v.engine, v.key, this.quality());
      this.clients.set(key, c);
    }
    return c;
  }

  synth(v: VoiceInfo, text: string, speed: number) {
    return this.clientFor(v).synth(text, { voice: v.engine === "kokoro" ? v.key : undefined, speed });
  }

  reset() {
    for (const c of this.clients.values()) c.dispose();
    this.clients.clear();
  }
}
