// Real refraction for Liquid Glass on the web.
//
// Plain `backdrop-filter: blur()` only gives "glassmorphism". Apple's material
// bends the content behind it like a lens. We reproduce that with an SVG
// displacement map generated per glass shape: inside a "bezel" band along the
// edge, every pixel samples the backdrop from further inside, following the
// slope of a convex squircle surface. Three slightly different displacement
// strengths for R, G and B add the subtle chromatic dispersion of real glass.
//
// Chromium supports SVG filters inside `backdrop-filter`; other engines fall
// back to a frosted material defined in the stylesheet.

export interface GlassShape {
  radius?: number;   // corner radius in px (Infinity → capsule)
  bezel?: number;    // width of the refracting rim in px
  strength?: number; // displacement in px at the very edge
  dispersion?: boolean;
}

const SVG_NS = "http://www.w3.org/2000/svg";
let defs: SVGDefsElement | null = null;
const filterCache = new Map<string, string>();
let counter = 0;

export const supportsRefraction = (() => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const brands = (navigator as unknown as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
  const chromium = brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand)) || (/Chrome\/\d+/.test(ua) && !/Firefox|FxiOS|CriOS/.test(ua));
  return chromium && CSS.supports("backdrop-filter", "blur(1px)");
})();

function ensureDefs(): SVGDefsElement {
  if (defs) return defs;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  defs = document.createElementNS(SVG_NS, "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/** Height profile of a convex squircle rim (0 at the outer edge → 1 flat top). */
const surface = (x: number) => Math.pow(1 - Math.pow(1 - x, 4), 0.25);

function displacementMap(w: number, h: number, radius: number, bezel: number): string {
  // Render at reduced resolution — the map is smooth so this is invisible but 4× faster.
  const scale = Math.min(1, 280 / Math.max(w, h));
  const W = Math.max(8, Math.round(w * scale));
  const H = Math.max(8, Math.round(h * scale));
  const r = Math.min(radius, w / 2, h / 2) * scale;
  const b = Math.max(1, bezel * scale);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const hx = W / 2 - r, hy = H / 2 - r;
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - W / 2, py = y + 0.5 - H / 2;
      const qx = Math.abs(px) - hx, qy = Math.abs(py) - hy;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const outside = Math.hypot(ox, oy);
      const sdf = outside + Math.min(Math.max(qx, qy), 0) - r; // <0 inside
      const dist = -sdf;
      let dx = 0, dy = 0;
      if (dist > 0 && dist < b) {
        // outward normal of the rounded rectangle
        let nx: number, ny: number;
        if (outside > 0) { nx = (ox / outside) * Math.sign(px); ny = (oy / outside) * Math.sign(py); }
        else if (qx > qy) { nx = Math.sign(px); ny = 0; }
        else { nx = 0; ny = Math.sign(py); }
        const t = dist / b;
        // slope of the surface ≈ how strongly light bends here
        const slope = (surface(Math.min(1, t + 0.02)) - surface(Math.max(0, t - 0.02))) / 0.04;
        const mag = Math.min(1, slope / 4);
        dx = -nx * mag; // sample from further inside → magnified, bent rim
        dy = -ny * mag;
      }
      const i = (y * W + x) * 4;
      d[i] = 128 + dx * 127;
      d[i + 1] = 128 + dy * 127;
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function channel(id: string, input: string, scale: number, keep: "r" | "g" | "b" | "all", map: string): string {
  const matrix = {
    r: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
    g: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
    b: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
    all: "",
  }[keep];
  const disp = `<feDisplacementMap in="${input}" in2="${map}" scale="${scale.toFixed(1)}" xChannelSelector="R" yChannelSelector="G" result="${id}d"/>`;
  return keep === "all" ? disp : disp + `<feColorMatrix in="${id}d" type="matrix" values="${matrix}" result="${id}"/>`;
}

/** Returns the id of an SVG filter that refracts like a glass slab of this shape. */
export function refractionFilter(w: number, h: number, shape: GlassShape): string {
  const radius = shape.radius ?? 24;
  const bezel = shape.bezel ?? Math.min(22, Math.min(w, h) * 0.32);
  const strength = shape.strength ?? 38;
  const disp = shape.dispersion ?? true;
  // quantise so tiny layout changes reuse the same filter
  const qw = Math.round(w / 4) * 4, qh = Math.round(h / 4) * 4;
  const key = `${qw}x${qh}|${Math.round(Math.min(radius, 9999))}|${Math.round(bezel)}|${strength}|${disp}`;
  const cached = filterCache.get(key);
  if (cached) return cached;

  const id = `lg-${++counter}`;
  const href = displacementMap(qw, qh, radius, bezel);
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.setAttribute("id", id);
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(qw));
  filter.setAttribute("height", String(qh));
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const body = disp
    ? channel("r", "SourceGraphic", strength, "r", "map") +
      channel("g", "SourceGraphic", strength * 0.92, "g", "map") +
      channel("b", "SourceGraphic", strength * 0.84, "b", "map") +
      `<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>`
    : channel("a", "SourceGraphic", strength, "all", "map");
  filter.innerHTML =
    `<feImage href="${href}" x="0" y="0" width="${qw}" height="${qh}" preserveAspectRatio="none" result="map"/>` + body;
  ensureDefs().appendChild(filter);
  filterCache.set(key, id);
  return id;
}

let refractionEnabled = supportsRefraction;
const tracked = new Set<HTMLElement>();
const shapes = new WeakMap<HTMLElement, GlassShape>();

const ro = typeof ResizeObserver !== "undefined"
  ? new ResizeObserver((entries) => {
      for (const e of entries) apply(e.target as HTMLElement);
    })
  : null;

function apply(el: HTMLElement) {
  if (!refractionEnabled) {
    el.style.removeProperty("--lg-refract");
    el.classList.remove("lg-refracting");
    return;
  }
  const w = el.offsetWidth, h = el.offsetHeight;
  if (w < 8 || h < 8) return;
  const shape = { ...shapes.get(el) };
  if (shape.radius === undefined) {
    const cs = getComputedStyle(el);
    shape.radius = parseFloat(cs.borderTopLeftRadius) || 0;
  }
  const id = refractionFilter(w, h, shape);
  el.style.setProperty("--lg-refract", `url(#${id})`);
  el.classList.add("lg-refracting");
}

/** Turn an element into refracting Liquid Glass (no-op where unsupported). */
export function refract(el: HTMLElement, shape: GlassShape = {}) {
  shapes.set(el, shape);
  tracked.add(el);
  ro?.observe(el);
  requestAnimationFrame(() => apply(el));
}

export function setRefractionEnabled(on: boolean) {
  refractionEnabled = on && supportsRefraction;
  document.documentElement.classList.toggle("lg-no-refraction", !refractionEnabled);
  for (const el of tracked) {
    if (!el.isConnected) { tracked.delete(el); ro?.unobserve(el); continue; }
    apply(el);
  }
}
