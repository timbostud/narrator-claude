// A single virtual light source for every glass surface. Specular rims and
// highlights rotate with the pointer on desktop and with device tilt on phones.
import { Spring, SPRINGS } from "./spring.ts";

export function initLight() {
  const root = document.documentElement;
  const sx = new Spring(-0.35, SPRINGS.gentle);
  const sy = new Spring(-0.8, SPRINGS.gentle);
  const write = () => {
    const x = sx.value, y = sy.value;
    // angle of the light coming *from* (x, y)
    const angle = (Math.atan2(y, x) * 180) / Math.PI + 90;
    root.style.setProperty("--light-x", x.toFixed(3));
    root.style.setProperty("--light-y", y.toFixed(3));
    root.style.setProperty("--light-angle", `${angle.toFixed(1)}deg`);
  };
  sx.onChange(write);
  sy.onChange(write);
  write();

  let tiltActive = false;
  window.addEventListener("pointermove", (e) => {
    if (tiltActive || e.pointerType === "touch") return;
    const x = (e.clientX / innerWidth) * 2 - 1;
    const y = (e.clientY / innerHeight) * 2 - 1;
    // light sits "above" the pointer, softly
    sx.to(x * 0.9);
    sy.to(-0.6 + y * 0.4);
  }, { passive: true });

  const onTilt = (e: DeviceOrientationEvent) => {
    if (e.gamma == null || e.beta == null) return;
    tiltActive = true;
    const x = Math.max(-1, Math.min(1, e.gamma / 35));
    const y = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
    sx.to(-x);
    sy.to(-0.4 - y * 0.6);
  };
  window.addEventListener("deviceorientation", onTilt, { passive: true });
}
