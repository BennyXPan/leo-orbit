import React, { useLayoutEffect, useRef } from "react";
import "./signal.css";

// The central sample is current. Its two trails show the last half second.
// Only amplitudes are retained. No second microphone or per-frame React state.
export function Signal({ level, source }) {
  const el = useRef(null);
  useLayoutEffect(() => {
    if (!source) return;
    const canvas = el.current,
      control = canvas.closest(".speakNow");
    if (!control) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = 156,
      H = 34,
      center = W / 2,
      mid = H / 2;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    ctx.scale(ratio, ratio);
    const tint = ctx.createLinearGradient(0, 0, W, 0);
    const input = source === "input";
    (input
      ? ["#70bafa", "#abdcff", "#fffefa", "#ffe1ba", "#efac76"]
      : ["#b39572", "#f6c6a3", "#fff1da", "#ffdabc", "#c8a797"]
    ).forEach((v, i) => tint.addColorStop(i / 4, v));
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const trail = new Float32Array(20);
    let frame,
      last = 0,
      tick = 0,
      env = 0,
      crest = 0,
      prev = -1;
    const draw = (t) => {
      frame = requestAnimationFrame(draw);
      if (last && t - last < (media.matches ? 95 : 15)) return;
      const dt = Math.min(100, t - last || 16);
      last = t;
      const raw = Math.max(0, Math.min(1, Number(level.current) || 0));
      const v = Math.pow(Math.max(0, (raw - 0.045) / 0.955), 0.73);
      env += (v - env) * (1 - Math.exp(-dt / (v > env ? 28 : 112)));
      if (env < 0.005) env = 0;
      if (!env && prev === 0 && !trail.some((value) => value > 0.005)) return;
      prev = env;
      crest = Math.max(crest, v);
      tick += dt;
      if (tick >= 32) {
        trail.copyWithin(1, 0, -1);
        trail[0] = crest;
        crest = 0;
        tick %= 32;
      }
      const strength = media.matches ? Math.round(env * 4) * 0.25 : env;
      control.style.setProperty("--signal-gain", strength.toFixed(3));
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = tint;
      for (let i = -18; i <= 18; i++) {
        const d = Math.abs(i),
          falloff = Math.cos((Math.PI * 0.5 * d) / 20);
        const sample = media.matches
          ? strength
          : d === 0
            ? env
            : trail[d - 1] * (1 - tick / 32) +
              trail[d - 2 < 0 ? 0 : d - 2] * (tick / 32);
        const amp = sample * falloff;
        const h = 2.1 + Math.min(1, amp * 1.25) * (d % 2 ? 16 : 23);
        ctx.globalAlpha =
          (0.41 + 0.54 * falloff) * (0.72 + Math.min(0.28, amp));
        const x = center + i * 4;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 1.05, mid - h * 0.5, 2.1, h, 1.05);
        else ctx.rect(x - 1.05, mid - h * 0.5, 2.1, h);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    draw(performance.now());
    return () => {
      cancelAnimationFrame(frame);
      control.style.removeProperty("--signal-gain");
    };
  }, [level, source]);
  if (!source) return null;
  return (
    <span className="leoSignal" data-source={source} aria-hidden="true">
      <canvas ref={el} />
    </span>
  );
}
