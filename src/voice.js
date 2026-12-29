import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { prompts, START } from "./phrases.js";
import { startConversation, isPlayback } from "./conversation.js";

// The same speaker is used for bundled phrases and newly generated answers.
// A device voice is an explicit, persistent choice, never a per-phrase fallback.
const audioURL = (key) =>
  "./mandarin-9/" + key + (key === "start" ? ".wav" : ".m4a");
const displayVoice = (v) => v.voiceURI || v.name;
export function deviceVoices() {
  const score = (v) =>
    (/yunxi|云希|yunyang|云扬|yunjian|云健|yunze|云泽|yunfeng|云枫/i.test(
      v.name,
    )
      ? 100
      : 0) +
    (/natural|premium|enhanced|增强|精选|neural|Siri/i.test(v.name) ? 30 : 0) +
    (/CN|Hans/i.test(v.lang) ? 10 : 0) -
    (/Grandpa|Eddy|Reed|Rocko|Flo|Shelley|Grandma/i.test(v.name) ? 22 : 0);
  return (window.speechSynthesis?.getVoices() || [])
    .filter((v) => /^(?:cmn|zh)(?:[-_](?:CN|Hans|SG|TW)|$)/i.test(v.lang))
    .sort((a, b) => score(b) - score(a))
    .map((v) => ({ id: displayVoice(v), name: v.name, voice: v }));
}
function fragments(text) {
  const pieces = [];
  let part = "";
  for (const group of text
    .replace(/https?:\/\/\S+/gi, "链接")
    .match(/[^。！？；，,、\n]+[。！？；，,、\n]?/gu) || []) {
    if ((part + group).length > 54 && part) {
      pieces.push(part);
      part = "";
    }
    part += group;
    while (part.length > 75) {
      pieces.push(part.slice(0, 62));
      part = part.slice(62);
    }
    if (/[。！？]$/.test(group) || part.length > 22) {
      pieces.push(part);
      part = "";
    }
  }
  if (part) pieces.push(part);
  return pieces;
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
    if (callbacks.current.speaker !== "leo") return;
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
  }
  function playBuffer(t, buffer) {
    if (t !== task) return;
    return new Promise((resolve, reject) => {
      const src = ctx.createBufferSource(),
        meter = ctx.createAnalyser();
      src.buffer = buffer;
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
    if (!api) throw Error("语音包暂时无法加载，可在设置中选择设备声音。");
    t.generating = true;
    const pcm = await api.render(text.replace(/\bleo\b/gi, "利奥"));
    t.generating = false;
    if (t !== task) return;
    const buffer = ctx.createBuffer(1, pcm.samples.length, pcm.sampleRate);
    buffer.copyToChannel(pcm.samples, 0);
    return buffer;
  }
  function device(t, voice, line) {
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(line.replace(/\bleo\b/gi, "利奥"));
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 1.05;
      u.onstart = () => {
        if (t === task) {
          level.current = 0.45;
          t.playing = true;
          phase();
        }
      };
      u.onboundary = () => {
        if (t === task) level.current = level.current > 0.5 ? 0.3 : 0.7;
      };
      u.onend = () => {
        t.release = null;
        resolve();
      };
      u.onerror = () => reject(Error("所选声音无法朗读，请在设置中更换。"));
      t.release = () => {
        u.onstart = u.onend = u.onerror = u.onboundary = null;
        speechSynthesis.cancel();
        resolve();
      };
      speechSynthesis.speak(u);
    });
  }
  async function speak(words, override) {
    const text = words?.trim();
    if (!text || !unlock()) return;
    hush();
    const t = {};
    task = t;
    phase();
    const choice = override || callbacks.current.speaker;
    const failed = (msg) => {
      if (task === t) {
        hush();
        callbacks.current.onError(msg, false);
      }
    };
    t.timer = setTimeout(
      () => failed("语音响应超时。可在设置中选择设备声音。"),
      Math.max(45000, 10000 + text.length * 570),
    );
    try {
      const parts = prompts.has(text) ? [text] : fragments(text);
      const selected =
        choice === "leo"
          ? null
          : deviceVoices().find((v) => v.id === choice)?.voice;
      if (choice !== "leo" && !selected)
        throw Error("此设备找不到所选声音，请在设置中重新选择。");
      if (!selected && !ctx) throw Error("此设备未启用音频播放。");
      // One sentence of look-ahead, with no late playback after cancellation.
      const prepare = (line) => render(t, line).catch((error) => ({ error }));
      let next = selected ? null : prepare(parts[0] || text);
      for (let i = 0; i < parts.length; i++) {
        if (t !== task) return;
        if (selected) {
          lastUtterance = parts[i];
          await device(t, selected, parts[i]);
          continue;
        }
        const buffer = await next;
        if (t !== task) return;
        if (!buffer || buffer.error)
          throw Error("语音合成暂不可用，点菜单可以更换声音。");
        lastUtterance = parts[i];
        if (i + 1 < parts.length) next = prepare(parts[i + 1]);
        await playBuffer(t, buffer);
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
      if (callbacks.current.speaker === "leo") warm();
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
      else prime([START, "我是 Leo，你可以叫我利奥。", "我在，怎么啦？"]);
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
