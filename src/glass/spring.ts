// Critically tuned spring physics (the motion model behind every Liquid Glass
// interaction). Velocity is carried over from gestures so releases feel physical.

export interface SpringConfig {
  /** stiffness (k) */
  stiffness?: number;
  /** damping (c) */
  damping?: number;
  mass?: number;
  /** stop threshold */
  precision?: number;
}

export const SPRINGS = {
  /** snappy UI response, almost no overshoot */
  snappy: { stiffness: 520, damping: 42 },
  /** default iOS-like spring with a little life */
  smooth: { stiffness: 300, damping: 26 },
  /** jelly: visible wobble, used for squeeze release */
  bouncy: { stiffness: 380, damping: 14 },
  /** slow, soft settle for big surfaces (sheets) */
  gentle: { stiffness: 170, damping: 24 },
} satisfies Record<string, SpringConfig>;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  private k: number;
  private c: number;
  private m: number;
  private eps: number;
  private raf = 0;
  private last = 0;
  private listeners = new Set<(v: number, s: Spring) => void>();
  private restListeners = new Set<() => void>();

  constructor(initial = 0, cfg: SpringConfig = SPRINGS.smooth) {
    this.value = this.target = initial;
    this.k = cfg.stiffness ?? 300;
    this.c = cfg.damping ?? 26;
    this.m = cfg.mass ?? 1;
    this.eps = cfg.precision ?? 0.001;
  }

  configure(cfg: SpringConfig) {
    this.k = cfg.stiffness ?? this.k;
    this.c = cfg.damping ?? this.c;
    this.m = cfg.mass ?? this.m;
    return this;
  }

  onChange(fn: (v: number, s: Spring) => void) { this.listeners.add(fn); return this; }
  onRest(fn: () => void) { this.restListeners.add(fn); return this; }

  /** Jump without animation (e.g. while a finger is dragging). */
  set(v: number, velocity = 0) {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.value = this.target = v;
    this.velocity = velocity;
    this.listeners.forEach((f) => f(v, this));
  }

  to(target: number, velocity?: number) {
    this.target = target;
    if (velocity !== undefined) this.velocity = velocity;
    if (reducedMotion()) { this.set(target); this.restListeners.forEach((f) => f()); return this; }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
    return this;
  }

  get animating() { return this.raf !== 0; }

  private step = (now: number) => {
    let dt = Math.min(0.064, (now - this.last) / 1000);
    this.last = now;
    // fixed sub-steps keep stiff springs stable at low frame rates
    const sub = Math.max(1, Math.ceil(dt / 0.004));
    dt /= sub;
    for (let i = 0; i < sub; i++) {
      const f = -this.k * (this.value - this.target) - this.c * this.velocity;
      this.velocity += (f / this.m) * dt;
      this.value += this.velocity * dt;
    }
    const done = Math.abs(this.velocity) < this.eps * 10 && Math.abs(this.value - this.target) < this.eps;
    if (done) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.listeners.forEach((f) => f(this.value, this));
      this.restListeners.forEach((f) => f());
      return;
    }
    this.listeners.forEach((f) => f(this.value, this));
    this.raf = requestAnimationFrame(this.step);
  };

  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
}

/** Apple's rubber-band function: resistance grows the further you pull. */
export function rubberband(offset: number, dimension: number, constant = 0.55): number {
  const sign = Math.sign(offset);
  const x = Math.abs(offset);
  return sign * (1 - 1 / ((x * constant) / dimension + 1)) * dimension;
}

/** Tracks pointer velocity (px/s) over the last ~80 ms. */
export class VelocityTracker {
  private samples: { t: number; x: number; y: number }[] = [];
  add(x: number, y: number) {
    const t = performance.now();
    this.samples.push({ t, x, y });
    while (this.samples.length > 2 && t - this.samples[0].t > 80) this.samples.shift();
  }
  get(): { vx: number; vy: number } {
    const s = this.samples;
    if (s.length < 2) return { vx: 0, vy: 0 };
    const a = s[0], b = s[s.length - 1];
    const dt = (b.t - a.t) / 1000 || 1 / 60;
    return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
  }
  reset() { this.samples = []; }
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
