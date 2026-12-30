import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { prompts, START } from "./phrases.js";
import { startConversation, isPlayback } from "./conversation.js";

// The same speaker is used for bundled phrases and newly generated answers.
// Fixed replies work without downloading the on-demand synthesis model.
const audioURL = (key) =>
  "./mandarin-11/" + key + (key === "start" ? ".wav" : ".m4a");
// Bound individual synthesis jobs, never the total answer. Only the current
// and next job are materialized, so a long reply can be stopped immediately.
export function* fragments(text) {
  let part = "";
  const spoken = text.replace(/https?:\/\/[^\s，。！？；、）】]+/gi, "链接");
  const lexical = /[\p{L}\p{N}]/u;
  for (const [group] of spoken.matchAll(
    /[^。！？；，,、\n]{1,54}[。！？；，,、\n]*|[。！？；，,、\n]+/gu,
  )) {
    if (part && part.length + group.length > 62) {
      if (lexical.test(part)) yield part;
      part = "";
    }
    part += group;
    if (/[。！？\n]$/.test(group) || part.length > 22) {
      if (lexical.test(part)) yield part;
      part = "";
    }
  }
  if (lexical.test(part)) yield part;
}
function engine(callbacks, level, update) {
  const preloads = new Map();
  let ctx,
    task = null,
    call = null,
    lastUtterance = "",
    echoUntil = 0,
    model,
    modelReady = false,
    loading;
  function set(key, value) {
    update((s) => (s[key] === value ? s : { ...s, [key]: value }));
  }
  function phase() {
    set(
      "phase",
      task?.playing
        ? "speaking"
        : task
          ? "thinking"
          : call
            ? "listening"
            : "idle",
    );
  }
  function load(key) {
    if (!preloads.has(key)) {
      const fetchClip = fetch(audioURL(key), {
        mode: "same-origin",
        credentials: "same-origin",
      })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      preloads.set(key, fetchClip);
    }
    return preloads.get(key);
  }
  function warm() {
    if (!loading)
      loading = import("./narrator.js")
        .then(async (lib) => {
          model = lib;
          await lib.prepare();
          modelReady = true;
          return lib;
        })
        .catch(() => {
          loading = null;
          return null;
        });
    return loading;
  }
  function unlock() {
    if (document.hidden) return false;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio && (!ctx || ctx.state === "closed"))
        ctx = new Audio({ latencyHint: "interactive" });
      if (ctx?.state !== "running") ctx?.resume().catch(() => {});
    } catch {}
    return true;
  }
  function prime(words) {
    for (const word of words) {
      const key = prompts.get(word);
      if (key) load(key);
    }
  }
  function hush() {
    const old = task;
    task = null;
    if (old) {
      echoUntil = performance.now() + 650;
      clearTimeout(old.timer);
      old.release?.();
      level.current = 0;
      if (old.generating) model?.cancel?.();
    }
    set("preparing", false);
    phase();
  }
  function stop() {
    const old = call;
    call = null;
    old?.connection?.close();
    if (old?.track) old.track.onended = null;
    old?.stream?.getTracks().forEach((track) => track.stop());
    old?.input?.disconnect();
    old?.meter?.disconnect();
    cancelAnimationFrame(old?.frame);
    set("running", false);
    set("caption", "");
    set("status", "");
    level.current = 0;
    hush();
    lastUtterance = "";
    echoUntil = 0;
  }
  function playBuffer(t, buffer) {
    if (t !== task) return;
    return new Promise((resolve, reject) => {
      const src = ctx.createBufferSource(),
        meter = ctx.createAnalyser();
      src.buffer = buffer;
      src.playbackRate.value = callbacks.current.pace || 1;
      src.connect(meter);
      meter.connect(ctx.destination);
      meter.fftSize = 512;
      const audio = new Float32Array(meter.fftSize);
      let frame;
      function sample() {
        meter.getFloatTimeDomainData(audio);
        let sum = 0;
        for (const v of audio) sum += v * v;
        level.current = Math.min(1, Math.sqrt(sum / audio.length) * 5);
        frame = requestAnimationFrame(sample);
      }
      const end = (stop = false) => {
        src.onended = null;
        cancelAnimationFrame(frame);
        t.release = null;
        if (stop)
          try {
            src.stop();
          } catch {}
        src.disconnect();
        meter.disconnect();
        resolve();
      };
      t.release = () => end(true);
      src.onended = () => end();
      t.playing = true;
      set("preparing", false);
      phase();
      src.start();
      sample();
    });
  }
  async function render(t, text) {
    const name = prompts.get(text);
    if (name) {
      const bytes = await load(name);
      if (t !== task) return;
      if (bytes) {
        try {
          return await ctx.decodeAudioData(bytes.slice(0));
        } catch {}
      }
    }
    if (!modelReady) set("preparing", true);
    const api = await warm();
    if (t !== task) return;
    if (!api) throw Error("请联网完成首次语音下载。");
    t.generating = true;
    const pcm = await api.render(text);
    t.generating = false;
    if (t !== task) return;
    const buffer = ctx.createBuffer(1, pcm.samples.length, pcm.sampleRate);
    buffer.copyToChannel(pcm.samples, 0);
    return buffer;
  }
  async function speak(words) {
    const text = words?.trim();
    if (!text || !unlock()) return;
    hush();
    const t = {};
    task = t;
    phase();
    const failed = (msg) => {
      if (task === t) {
        hush();
        callbacks.current.onError(msg, false);
      }
    };
    function checkpoint() {
      clearTimeout(t.timer);
      t.timer = setTimeout(
        () => failed("语音暂时没有响应，请稍后重试。"),
        125000,
      );
    }
    checkpoint();
    try {
      const parts = prompts.has(text) ? [text].values() : fragments(text);
      if (!ctx) throw Error("此设备未启用音频播放。");
      const prepare = (line) => render(t, line).catch((error) => ({ error }));
      let line = parts.next().value;
      if (!line) return hush();
      let next = prepare(line);
      if (!prompts.has(text) && !modelReady) {
        // Give immediate audible feedback on the first free-form answer.
        const cue = await load("wait-brief");
        if (t !== task) return;
        if (cue && !modelReady) {
          const hold = await ctx
            .decodeAudioData(cue.slice(0))
            .catch(() => null);
          if (hold && t === task && !modelReady) {
            lastUtterance = "我来看看。";
            await playBuffer(t, hold);
            if (t !== task) return;
            t.playing = false;
            set("preparing", true);
            phase();
          }
        }
      }
      while (line) {
        if (t !== task) return;
        const buffer = await next;
        if (t !== task) return;
        if (!buffer || buffer.error)
          throw Error("语音合成暂不可用，请稍后重试。");
        checkpoint();
        lastUtterance = line;
        line = parts.next().value;
        if (line) next = prepare(line);
        await playBuffer(t, buffer);
        if (t !== task) return;
        checkpoint();
      }
      if (t === task) hush();
    } catch (e) {
      failed(e.message || "朗读失败，请检查声音设置。");
    }
  }
  function startMeter(c) {
    if (!ctx || !c.stream) return;
    try {
      c.input = ctx.createMediaStreamSource(c.stream);
      c.meter = ctx.createAnalyser();
      c.meter.fftSize = 1024;
      c.input.connect(c.meter);
      const data = new Float32Array(c.meter.fftSize);
      let floor = 0.008;
      const loop = () => {
        if (c !== call) return;
        c.meter.getFloatTimeDomainData(data);
        let sum = 0;
        for (const n of data) sum += n * n;
        const rms = Math.sqrt(sum / data.length);
        if (rms < floor * 2) floor = Math.max(0.003, floor * 0.99 + rms * 0.01);
        if (!task?.playing) {
          level.current = level.current * 0.64 + Math.min(1, rms * 8) * 0.36;
          if (rms > Math.max(0.033, floor * 3.1)) c.connection?.sound();
        }
        c.frame = requestAnimationFrame(loop);
      };
      loop();
    } catch {}
  }
  async function listen(sound = true) {
    if (document.hidden || call) return;
    const Recognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      callbacks.current.onError("此浏览器不支持语音识别，请用键盘输入。", true);
      return;
    }
    unlock();
    hush();
    const c = {};
    call = c;
    set("running", true);
    phase();
    const fail = (msg) => {
      if (c === call) {
        stop();
        callbacks.current.onError(msg, true);
      }
    };
    if (sound) {
      speak(START);
    }
    // Modern Chromium can feed a persistent echo-cancelled track into each
    // new recognition connection. Other engines own microphone capture.
    const major = Number(
      navigator.userAgent.match(/(?:Chrome|Chromium)\/(\d+)/)?.[1],
    );
    if (major >= 135 && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        });
        if (c !== call) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        c.stream = stream;
        c.track = stream.getAudioTracks()[0];
        if (c.track)
          c.track.onended = () => fail("麦克风连接已中断，请重新连接。");
        startMeter(c);
      } catch (err) {
        return fail(
          err.name === "NotAllowedError"
            ? "麦克风权限未开启，请允许访问或改用键盘。"
            : "麦克风不可用，请检查设备。",
        );
      }
    }
    if (c !== call) return;
    c.connection = startConversation({
      Recognition,
      track: c.track,
      level,
      fail,
      delay: () => callbacks.current.pause,
      status: (msg) => {
        if (c === call) set("status", msg);
      },
      echo: (value) =>
        (task?.playing || performance.now() < echoUntil) &&
        isPlayback(value, lastUtterance),
      interim: (value) => {
        if (c !== call) return;
        if (task && value.trim().length >= 2) hush();
        set("caption", value);
      },
      submit: (value) => {
        if (c !== call) return;
        if (
          /^(?:利奥|leo)?(?:结束通话|挂断(?:电话)?|先休息|停止收音|停止聆听|不用听了|结束对话)$/i.test(
            value.replace(/[\s？！。，,!?]/g, ""),
          )
        ) {
          stop();
          return;
        }
        hush();
        callbacks.current.onText(value);
      },
    });
  }
  function mount() {
    const hide = () => {
      stop();
      ctx?.close().catch(() => {});
      ctx = null;
      preloads.clear();
    };
    const visible = () => {
      if (document.hidden) hide();
      else prime([START, "我是 Leo。", "我在，怎么啦？"]);
    };
    visible();
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", visible);
      hide();
    };
  }
  return {
    mount,
    stop,
    speak,
    listen,
    hush,
    prime,
    unlock,
    warm,
    finish: () => call?.connection?.commit(),
  };
}
export function useVoice(options) {
  const level = useRef(0),
    callbacks = useRef(options);
  const [view, update] = useState({
    phase: "idle",
    running: false,
    caption: "",
    status: "",
    preparing: false,
  });
  useLayoutEffect(() => {
    callbacks.current = options;
  }, [options]);
  const controller = useMemo(() => engine(callbacks, level, update), []);
  useEffect(controller.mount, [controller]);
  return { ...view, ...controller, level };
}
