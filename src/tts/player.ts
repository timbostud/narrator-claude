// Gapless narration engine: synthesises sentences ahead of time, schedules them
// back-to-back on the Web Audio clock with natural pauses, and reports which
// sentence (and roughly which word) is being spoken.
import { segment, type Chunk, type Lang } from "./segment.ts";
import { VoiceBank, voiceById, type VoiceInfo } from "./voices.ts";

export interface PlayerSettings {
  voice: Record<Lang, string>;
  speed: number;
  language: Lang | "auto";
  perParagraphLanguage: boolean;
}

export type PlayerState = "idle" | "loading" | "playing" | "paused" | "ended";

interface Rendered { buffer: AudioBuffer; chunk: Chunk }
interface Scheduled { src: AudioBufferSourceNode; start: number; end: number; chunk: Chunk }

const LOOKAHEAD = 3; // sentences synthesised ahead of playback

export class NarrationPlayer extends EventTarget {
  state: PlayerState = "idle";
  chunks: Chunk[] = [];
  current = -1;
  wordProgress = 0;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private cache = new Map<number, Promise<Rendered>>();
  private scheduled: Scheduled[] = [];
  private nextToSchedule = 0;
  private generation = 0;
  private raf = 0;
  private text = "";
  private cacheKey = "";

  constructor(public bank: VoiceBank, public settings: PlayerSettings) {
    super();
  }

  private emit(type: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  private setState(s: PlayerState) {
    if (this.state === s) return;
    this.state = s;
    this.emit("state", s);
  }

  voiceFor(chunk: Chunk): VoiceInfo {
    return voiceById(this.settings.voice[chunk.lang]);
  }

  private audioCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "playback" });
      // Gentle "broadcast" chain: low-cut, presence lift, soft compression.
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = 70;
      const presence = this.ctx.createBiquadFilter();
      presence.type = "peaking"; presence.frequency.value = 3200; presence.gain.value = 1.5; presence.Q.value = 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.ratio.value = 2.5; comp.attack.value = 0.01; comp.release.value = 0.2; comp.knee.value = 12;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 1.1;
      this.gain.connect(hp).connect(presence).connect(comp).connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Load a document. Keeps already rendered audio if text & settings are unchanged. */
  setText(text: string) {
    const key = JSON.stringify([text, this.settings.voice, this.settings.speed, this.settings.language, this.settings.perParagraphLanguage]);
    if (key === this.cacheKey) return;
    this.stop();
    this.text = text;
    this.cacheKey = key;
    this.chunks = segment(text, { lang: this.settings.language, perParagraphLanguage: this.settings.perParagraphLanguage });
    this.cache.clear();
    this.current = -1;
    this.emit("chunks", this.chunks);
  }

  /** Call after changing voice/speed/language: re-renders from the current sentence. */
  settingsChanged() {
    const wasPlaying = this.state === "playing";
    const at = Math.max(0, this.current);
    this.cacheKey = "";
    this.setText(this.text);
    if (wasPlaying) this.play(at);
    else if (at > 0) { this.current = at; this.emit("position", at); }
  }

  private render(i: number): Promise<Rendered> {
    let p = this.cache.get(i);
    if (!p) {
      const chunk = this.chunks[i];
      const voice = this.voiceFor(chunk);
      p = this.bank.synth(voice, chunk.text, this.settings.speed).then((r) => {
        const ctx = this.audioCtx();
        const buffer = ctx.createBuffer(1, r.pcm.length, r.sampleRate);
        buffer.copyToChannel(r.pcm as Float32Array<ArrayBuffer>, 0);
        return { buffer, chunk };
      });
      p.catch(() => this.cache.delete(i));
      this.cache.set(i, p);
    }
    return p;
  }

  async play(from = this.current < 0 ? 0 : this.current) {
    if (!this.chunks.length) return;
    const ctx = this.audioCtx();
    if (this.state === "paused" && from === this.current) {
      await ctx.resume();
      this.setState("playing");
      return;
    }
    this.clearScheduled();
    const gen = ++this.generation;
    this.current = Math.min(from, this.chunks.length - 1);
    this.nextToSchedule = this.current;
    this.emit("position", this.current);
    this.setState("loading");
    await ctx.resume();
    this.pump(gen);
    this.tick();
  }

  pause() {
    if (this.state !== "playing" && this.state !== "loading") return;
    this.ctx?.suspend();
    this.setState("paused");
  }

  toggle() {
    if (this.state === "playing" || this.state === "loading") this.pause();
    else this.play();
  }

  stop() {
    this.generation++;
    this.clearScheduled();
    cancelAnimationFrame(this.raf);
    this.setState("idle");
  }

  skip(delta: number) {
    const target = Math.max(0, Math.min(this.chunks.length - 1, this.current + delta));
    if (this.state === "playing" || this.state === "loading") this.play(target);
    else { this.current = target; this.emit("position", target); this.prefetch(target); }
  }

  seek(index: number) {
    if (this.state === "playing" || this.state === "loading" || this.state === "paused") this.play(index);
    else { this.current = index; this.emit("position", index); }
  }

  private prefetch(from: number) {
    for (let i = from; i < Math.min(this.chunks.length, from + LOOKAHEAD); i++) this.render(i);
  }

  private clearScheduled() {
    for (const s of this.scheduled) {
      s.src.onended = null;
      try { s.src.stop(); } catch { /* not started */ }
      s.src.disconnect();
    }
    this.scheduled = [];
  }

  /** Keep LOOKAHEAD sentences scheduled on the audio clock. */
  private async pump(gen: number) {
    const ctx = this.audioCtx();
    while (gen === this.generation && this.nextToSchedule < this.chunks.length) {
      const pending = this.scheduled.filter((s) => s.end > ctx.currentTime).length;
      if (pending >= 2) { await new Promise((r) => setTimeout(r, 120)); continue; }
      const i = this.nextToSchedule;
      this.prefetch(i);
      let r: Rendered;
      try {
        r = await this.render(i);
      } catch (err) {
        if (gen !== this.generation) return;
        this.emit("error", err);
        this.nextToSchedule++;
        continue;
      }
      if (gen !== this.generation) return;
      const last = this.scheduled.at(-1);
      const prevChunk = i > 0 ? this.chunks[i - 1] : null;
      const gap = last ? (prevChunk?.pauseAfter ?? 250) / 1000 / Math.sqrt(this.settings.speed) : 0.05;
      const start = Math.max(ctx.currentTime + 0.03, last ? last.end + gap : 0);
      const src = ctx.createBufferSource();
      src.buffer = r.buffer;
      src.connect(this.gain!);
      src.start(start);
      const entry: Scheduled = { src, start, end: start + r.buffer.duration, chunk: r.chunk };
      this.scheduled.push(entry);
      if (this.state === "loading") this.setState("playing");
      if (i === this.chunks.length - 1) {
        src.onended = () => {
          if (gen !== this.generation) return;
          this.setState("ended");
          this.current = this.chunks.length - 1;
        };
      }
      this.nextToSchedule++;
      // drop old cache entries to keep memory flat on long books
      for (const k of this.cache.keys()) if (k < i - 2) this.cache.delete(k);
    }
  }

  /** Track the currently audible sentence and an estimated word position. */
  private tick = () => {
    cancelAnimationFrame(this.raf);
    const ctx = this.ctx;
    if (ctx && this.scheduled.length) {
      const t = ctx.currentTime;
      const playing = this.scheduled.find((s) => t >= s.start - 0.02 && t < s.end + 0.25);
      if (playing) {
        if (playing.chunk.index !== this.current) {
          this.current = playing.chunk.index;
          this.emit("position", this.current);
        }
        this.wordProgress = Math.min(1, Math.max(0, (t - playing.start) / (playing.end - playing.start)));
        this.emit("progress", this.wordProgress);
      }
      this.scheduled = this.scheduled.filter((s) => s.end > t - 1);
    }
    if (this.state !== "idle" && this.state !== "ended") this.raf = requestAnimationFrame(this.tick);
  };

  /** Fraction through the whole document (for the scrubber). */
  get overallProgress(): number {
    if (!this.chunks.length) return 0;
    const total = this.chunks.at(-1)!.end || 1;
    const c = this.chunks[Math.max(0, this.current)];
    return Math.min(1, (c.start + (c.end - c.start) * this.wordProgress) / total);
  }

  /** Render the whole document to a single WAV file. */
  async exportWav(onProgress: (f: number) => void): Promise<Blob> {
    const parts: { pcm: Float32Array; sr: number; pause: number }[] = [];
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const r = await this.bank.synth(this.voiceFor(c), c.text, this.settings.speed);
      parts.push({ pcm: r.pcm, sr: r.sampleRate, pause: c.pauseAfter });
      onProgress((i + 1) / this.chunks.length);
    }
    const sr = 24000;
    const resampled = parts.map((p) => ({ pcm: p.sr === sr ? p.pcm : resample(p.pcm, p.sr, sr), pause: p.pause }));
    const total = resampled.reduce((n, p) => n + p.pcm.length + Math.round((p.pause / 1000) * sr), 0);
    const out = new Float32Array(total);
    let off = 0;
    for (const p of resampled) { out.set(p.pcm, off); off += p.pcm.length + Math.round((p.pause / 1000) * sr); }
    return encodeWav(out, sr);
  }
}

function resample(pcm: Float32Array, from: number, to: number): Float32Array {
  const n = Math.round((pcm.length * to) / from);
  const out = new Float32Array(n);
  const ratio = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * ratio, i0 = Math.floor(x), f = x - i0;
    out[i] = (pcm[i0] ?? 0) * (1 - f) + (pcm[i0 + 1] ?? 0) * f;
  }
  return out;
}

export function encodeWav(pcm: Float32Array, sr: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const dv = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVEfmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([buf], { type: "audio/wav" });
}
