import React, { useRef, useEffect, useLayoutEffect } from "react";
import { makeHorizon } from "./cosmos";

const approach = (a, b, k) => a + (b - a) * k;
const triggers =
  ".hotspot, .speakNow, .talkControls button, .expandSources, .nextQuery, .sampleBtn, .quickKeys button, .keyboard button[type=submit]";

export function Cinema({
  scene = "talk",
  phase = "idle",
  level,
  compact = false,
  hovering = false,
  angle = 0,
  typing = false,
  engaged = false,
}) {
  const canvas = useRef(),
    live = useRef(),
    refresh = useRef();
  useLayoutEffect(() => {
    live.current = {
      scene,
      phase,
      level,
      compact,
      hovering,
      angle,
      typing,
      engaged,
    };
    refresh.current?.();
  }, [scene, phase, level, compact, hovering, angle, typing, engaged]);

  useEffect(() => {
    const el = canvas.current,
      encounter = el.closest(".encounter"),
      media = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      dirty = true,
      engine = null,
      prev = 0,
      t = 1.01,
      orbit = 0,
      flight = 0,
      receive = 0,
      x = 0,
      y = 0,
      dx = 0,
      dy = 0;
    let map = 0,
      lake = 0,
      pulse = 0,
      heat = 0,
      listen = 0,
      scan = 0,
      twist = 0,
      hover = 0,
      shrink = 0,
      aim = 0,
      depth = 0,
      impulse = 0,
      thrust = 0;
    let slowFrames = 0,
      budget = 1940000,
      accumulator = 0,
      fallback;
    const trace = new Float32Array(32);
    // Reuse the same twelve vectors on every frame, including the head.
    const mousePath = new Float32Array(24);
    const pointer = mousePath.subarray(0, 2);
    let tracking = false,
      seeded = false,
      rest = Infinity,
      lens = 0,
      speed = 0;

    function leave() {
      tracking = false;
      rest = Infinity;
    }

    function follow(dt, enabled, w, h, radius) {
      if (!enabled) {
        leave();
        speed = lens = 0;
        seeded = false;
        return;
      }
      const u = 0.5 + 0.5 * dx,
        v = 0.5 - 0.5 * dy;
      // Only the sky responds. Avoid lighting up captions or other controls.
      const inside = tracking && (w >= 555 && h <= 550 ? u < 0.48 : v > 0.39);
      const presence = inside
        ? Math.max(
            live.current.hovering ? 0.23 : 0,
            Math.min(1, 1.72 - rest * 2.8),
          )
        : 0;
      lens = approach(lens, presence, 1 - Math.exp(-dt * (inside ? 18 : 11)));
      rest += dt;
      if (lens < 0.001 && !presence) {
        lens = speed = 0;
        seeded = false;
        return;
      }
      const jump = Math.hypot((u - pointer[0]) * w, (v - pointer[1]) * h);
      if (inside && (!seeded || jump > 2.5 * radius)) {
        for (let i = 0; i < mousePath.length; i += 2) {
          mousePath[i] = u;
          mousePath[i + 1] = v;
        }
        seeded = true;
      }
      if (inside) {
        const head = 1 - Math.exp(-dt * 53);
        pointer[0] = approach(pointer[0], u, head);
        pointer[1] = approach(pointer[1], v, head);
      }
      // Each link follows the previous one with a 22 ms lag regardless
      // of screen refresh rate. The tail naturally folds into the head.
      const k = dt / (dt + 0.022);
      for (let i = 2; i < mousePath.length; i++) {
        mousePath[i] = approach(mousePath[i], mousePath[i - 2], k);
      }
      const last = mousePath.length - 2;
      speed = Math.min(
        1,
        (Math.hypot(
          (pointer[0] - mousePath[last]) * w,
          (pointer[1] - mousePath[last + 1]) * h,
        ) /
          radius) *
          1.58,
      );
    }

    // A press and a key stroke add angular velocity. No camera shake or
    // displacement. Keyboard/assistive button activations are zero-detail clicks.
    function accelerate(e) {
      if (media.matches || document.hidden) return;
      const key = e.type === "input";
      if (key) {
        if (!e.target.matches("input, textarea, [contenteditable]")) return;
      } else {
        if (
          e.type === "pointerdown"
            ? e.button !== 0 || !e.isPrimary
            : e.detail !== 0
        )
          return;
        const button = e.target.closest(triggers);
        if (!button || button.disabled) return;
      }
      impulse = key ? Math.min(1, impulse + 0.32) : 1;
      if (!engine && !key) {
        fallback?.cancel();
        fallback = el.parentElement.animate?.(
          [{ opacity: 1 }, { opacity: 0.83, offset: 0.38 }, { opacity: 1 }],
          { duration: 780, easing: "ease-in-out" },
        );
      }
      wake();
    }

    function sleep() {
      cancelAnimationFrame(frame);
      frame = 0;
      prev = 0;
      leave();
      seeded = false;
      lens = speed = 0;
      impulse = thrust = 0;
      fallback?.cancel();
    }
    function wake() {
      dirty = true;
      if (media.matches) fallback?.cancel();
      if (!engine) {
        // Keep the CSS poster steady when a GPU is unavailable.
        const fixed = ["listening", "recognizing"].includes(
          live.current?.phase,
        );
        for (const motion of el.parentElement.getAnimations?.({
          subtree: true,
        }) || []) {
          if (
            motion.animationName === "floatSilk" ||
            motion.animationName === "drift"
          ) {
            if (fixed) motion.pause();
            else if (motion.playState === "paused") motion.play();
          }
        }
      }
      if (!frame && engine && !document.hidden)
        frame = requestAnimationFrame(paint);
    }
    function clear() {
      sleep();
      el.style.opacity = "0";
      delete el.dataset.frame;
      engine?.dispose();
      engine = null;
    }
    function unavailable(error) {
      console.warn("图形硬件不可用，使用兼容模式。", error);
      clear();
    }
    function init() {
      try {
        engine = makeHorizon(el);
        wake();
      } catch (error) {
        unavailable(error);
      }
    }
    function paint(stamp) {
      frame = 0;
      if (!engine || document.hidden) return;
      // Leave the poster up and the UI interactive during driver compilation.
      if (!el.dataset.frame) {
        try {
          if (!engine.ready()) {
            frame = requestAnimationFrame(paint);
            return;
          }
        } catch (error) {
          unavailable(error);
          return;
        }
      }
      const a = live.current,
        still = media.matches,
        detail = Number(a.scene === "map"),
        story = Number(a.scene === "time"),
        speaking = a.phase === "speaking",
        hearing =
          !detail &&
          !story &&
          (a.phase === "listening" || a.phase === "recognizing"),
        thinking = a.phase === "thinking",
        active = a.engaged || speaking || hearing || thinking,
        small = Number(a.compact || a.typing);
      // Leave room for the camera to turn further when a draft is sent.
      let focus = active ? 1 : 0;
      if (a.typing && !speaking && !thinking) focus = 0.65;
      if (hearing) focus = depth;
      if (detail) focus = 0.63;
      if (story) focus = 0;
      const moving =
        rest < 0.42 ||
        speed > 0.03 ||
        Math.abs(Number(hearing) - listen) > 0.004 ||
        Math.abs(detail - map) > 0.004 ||
        Math.abs(story - lake) > 0.004 ||
        Math.abs(shrink - small) > 0.004 ||
        Math.abs(depth - focus) > 0.004;
      if (!still) frame = requestAnimationFrame(paint);
      if (
        !dirty &&
        stamp - prev <
          (moving || impulse > 0.03 || speaking || hearing || thinking
            ? 16
            : 32)
      )
        return;

      const elapsed = prev ? (stamp - prev) / 1000 : 1 / 60;
      prev = stamp;
      const dt = Math.min(elapsed, 0.1);
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      // Change the backing texture only after sustained missed frames.
      if (!still && elapsed > 0.052 && elapsed < 0.8) {
        if (++slowFrames === 6) {
          budget = Math.max(760000, budget * 0.69);
          slowFrames = 0;
        }
      } else slowFrames = 0;
      const ratio = Math.min(
        Math.max(1.16, devicePixelRatio || 1),
        2.25,
        Math.sqrt((still ? 3200000 : budget) / (w * h)),
      );
      const W = Math.floor(w * ratio),
        H = Math.floor(h * ratio);
      if (el.width !== W || el.height !== H) {
        el.width = W;
        el.height = H;
      }
      const ease = still ? 1 : 1 - Math.exp(-dt * 5.6);
      x = approach(x, still ? 0 : dx, ease);
      y = approach(y, still ? 0 : dy, ease);
      hover = approach(hover, !still && a.hovering ? 1 : 0, ease);
      map = approach(map, detail, ease);
      lake = approach(lake, story, ease);
      shrink = approach(shrink, small, ease);
      twist = approach(twist, a.angle * 0.65, ease);
      heat = approach(heat, Number(speaking), ease);
      // Decelerate into the receive view once, then lock the horizon.
      // The microphone affects travel along strands, never camera position.
      receive = approach(
        receive,
        Number(hearing),
        still ? 1 : 1 - Math.exp(-dt * 16),
      );
      listen = approach(listen, receive, still ? 1 : 1 - Math.exp(-dt * 9));
      scan = approach(scan, Number(thinking), ease);

      // Two cascaded filters interpolate camera pitch continuously, even if
      // typing turns into listening or playback mid-flight.
      const travel = still ? 1 : 1 - Math.exp(-dt * 8);
      aim = approach(aim, focus, travel);
      depth = approach(depth, aim, travel);
      if (depth < 0.0001) depth = 0;
      if (still) {
        trace.fill(0);
        pulse = thrust = impulse = 0;
      } else {
        pulse = approach(
          pulse,
          Math.min(1, a.level?.current || 0),
          1 - Math.exp(-dt * 12),
        );
        accumulator += dt;
        while (accumulator >= 0.04) {
          trace.copyWithin(1, 0, 31);
          accumulator -= 0.04;
        }
        trace[0] = pulse;
        thrust = approach(thrust, impulse, 1 - Math.exp(-dt * 19));
        impulse *= Math.exp(-dt * 3.45);
        // Separate slow camera drift from fast, continuously integrated
        // orbital motion. Never multiply elapsed wall time by a changing speed.
        t += dt * 0.56;
        flight += dt * listen * (0.59 + 0.87 * pulse);
        orbit +=
          dt *
          (1 - listen) *
          (0.43 +
            depth * 1.12 +
            hover * 0.14 +
            heat * 0.43 +
            scan * 0.58 +
            pulse * 0.76 +
            thrust * 1.34);
      }
      const split = w >= 555 && h <= 550;
      const short = h < 700;
      const centerX = W * ((split ? 0.24 : 0.5) + 0.008 * x * (1 - listen));
      const talkY =
        (short ? 0.367 : w / h < 0.85 ? 0.358 : 0.37) - shrink * 0.066;
      const pos = split
        ? 0.48
        : talkY + (0.47 - talkY) * map + (0.242 - talkY) * lake;
      const centerY = H * (pos + 0.007 * y * (1 - listen));
      const radius =
        Math.min(
          W * (split ? 0.134 : 0.285),
          H * (split ? 0.249 : short ? 0.205 : 0.211),
        ) *
        approach(
          1 - shrink * 0.166 * (1 - map - lake) - map * 0.55 - lake * 0.624,
          0.38,
          listen,
        );
      follow(
        dt,
        !still && !hearing && listen < 0.04 && !detail && !story,
        w,
        h,
        radius / ratio,
      );
      engine.render({
        lens,
        speed,
        pointer,
        mousePath,
        size: [W, H],
        center: [centerX, H - centerY],
        radius,
        trace,
        orbit,
        flight,
        depth,
        split: Number(split),
        compact: shrink,
        field: 1 - 0.76 * map - 0.86 * lake,
        time: t,
        speech: heat,
        level: pulse,
        turn: Math.sin(twist) * 1.95,
        listening: listen,
        thinking: scan,
        openness: map,
        drift: x,
      });
      if (!el.dataset.frame) {
        el.style.opacity = 1;
        el.dataset.frame = "leo";
      }
      dirty = false;
    }
    function lost(e) {
      e.preventDefault();
      clear();
    }
    function move(e) {
      if (
        e.pointerType !== "mouse" ||
        media.matches ||
        !(e.target instanceof Element) ||
        !encounter?.contains(e.target)
      ) {
        leave();
        return;
      }
      dx = (e.clientX / innerWidth) * 2 - 1;
      dy = (e.clientY / innerHeight) * 2 - 1;
      if (
        e.target.closest(
          ".console, .talkConsole, header, dialog, [role=dialog], .dialog",
        )
      ) {
        leave();
        return;
      }
      tracking = true;
      rest = 0;
    }
    const onVisibility = () => (document.hidden ? sleep() : wake());
    const events = ["pointerdown", "click", "input"];
    for (const type of events)
      encounter?.addEventListener(type, accelerate, {
        passive: true,
        capture: true,
      });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", move, { passive: true });
    encounter?.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    media.addEventListener("change", wake);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", init);
    const watch = new ResizeObserver(wake);
    watch.observe(el);
    refresh.current = wake;
    init();
    return () => {
      refresh.current = null;
      watch.disconnect();
      clear();
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", init);
      window.removeEventListener("pointermove", move);
      encounter?.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      media.removeEventListener("change", wake);
      for (const type of events)
        encounter?.removeEventListener(type, accelerate, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return (
    <div className="cosmos" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
