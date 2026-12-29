import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const START = "我在，你说。";
const WAIT = "让我想想。";
const prompts = new Map([
  [START, "start"],
  [WAIT, "wait"],
  ["我在。", "ready"],
  ["我帮你查一下。", "lookup"],
  ["我在，怎么啦？", "hello"],
  ["这句我收到了。你接着说。", "heard"],
  ["嗨，我是利奥，今天想聊点什么？", "audition"],
  ["我是 Leo，你可以叫我利奥。", "about"],
  [
    "我是 Leo，你可以叫我利奥。我能查资料、解答常识，也能帮你回顾项目和练习面试。",
    "abilities",
  ],
]);

const missed = "没听清，可以再说一次或用键盘输入。";
const errors = {
  "not-allowed": "没有麦克风权限。请允许使用麦克风，或用键盘输入。",
  "service-not-allowed": "浏览器未允许语音识别，请用键盘输入。",
  "audio-capture": "麦克风不可用，请检查设备或用键盘输入。",
  "no-speech": missed,
  network: "语音识别暂时连不上，请用键盘输入。",
};

function mandarin(voices) {
  const candidates = voices.filter((v) =>
    /^(?:cmn|zh)(?:[-_](?:CN|Hans|SG)|$)/i.test(v.lang),
  );
  const score = (v) =>
    (/yunxi|云希|yunjian|云健|云扬|yunyang|yunye|云野|eddy|reed|\bmale\b/i.test(
      v.name,
    )
      ? 4
      : 0) +
    (v.localService ? 2 : 0) +
    (/CN/i.test(v.lang) ? 1 : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0];
}

function session(handlers, level, setPhase) {
  const clips = new Map();
  let current,
    context,
    resuming,
    downloads,
    enabled = false;

  // Each operation owns its completion and cleanup, including pending decodes.
  function finish(turn, success = false, error) {
    if (!turn || current !== turn) return;
    current = null;
    clearTimeout(turn.timer);
    turn.release?.();
    level.current = 0;
    setPhase("idle");
    turn.resolve(success);
    if (error) handlers.current.onError?.(error);
  }

  function stop() {
    finish(current);
  }

  function unlock() {
    if (
      document.hidden ||
      !downloads ||
      downloads.signal.aborted ||
      (!enabled && navigator.userActivation?.isActive === false)
    )
      return false;
    enabled = true;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!context && Audio)
        context = new Audio({ latencyHint: "interactive" });
      if (context && context.state !== "running" && !resuming) {
        resuming = context
          .resume()
          .catch(() => {})
          .finally(() => {
            resuming = null;
          });
      }
      window.speechSynthesis?.getVoices();
    } catch {
      // Speech synthesis can still work if Web Audio is unavailable.
    }
    return true;
  }

  function load(name) {
    if (!clips.has(name)) {
      const promise = fetch("./voice/" + name + ".wav", {
        signal: downloads.signal,
        mode: "same-origin",
      })
        .then((response) => (response.ok ? response.arrayBuffer() : null))
        .catch(() => null);
      clips.set(name, promise);
    }
    return clips.get(name);
  }

  function read(turn, text, done, failed) {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return failed();
    try {
      const utterance = new window.SpeechSynthesisUtterance(
        text.replace(/\bleo\b/gi, "利奥"),
      );
      const voice = mandarin(synth.getVoices());
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "zh-CN";
      utterance.rate = 1.09;
      utterance.onstart = () => {
        level.current = 0.45;
      };
      utterance.onboundary = () => {
        level.current = level.current > 0.6 ? 0.4 : 0.8;
      };
      utterance.onend = done;
      utterance.onerror = failed;
      turn.release = () => {
        utterance.onstart =
          utterance.onboundary =
          utterance.onend =
          utterance.onerror =
            null;
        synth.cancel();
      };
      synth.speak(utterance);
    } catch {
      failed();
    }
  }

  async function play(turn, text, done, failed) {
    const name = prompts.get(text);
    const audio = context;
    // A slow response to the greeting may arrive after recognition began.
    const stale = () => current !== turn || turn.recording;
    if (name && audio) {
      try {
        const bytes = await load(name);
        if (stale()) return;
        if (resuming)
          await Promise.race([
            resuming,
            new Promise((resolve) => setTimeout(resolve, 200)),
          ]);
        if (stale()) return;
        if (bytes && audio.state === "running") {
          const buffer = await audio.decodeAudioData(bytes.slice(0));
          if (stale()) return;
          const source = audio.createBufferSource();
          const analyser = audio.createAnalyser();
          source.buffer = buffer;
          source.connect(analyser);
          analyser.connect(audio.destination);
          analyser.fftSize = 512;
          const samples = new Float32Array(analyser.fftSize);
          let frame;
          function measure() {
            analyser.getFloatTimeDomainData(samples);
            let power = 0;
            for (const value of samples) power += value * value;
            level.current = Math.min(1, Math.sqrt(power / samples.length) * 6);
            frame = requestAnimationFrame(measure);
          }
          turn.release = () => {
            cancelAnimationFrame(frame);
            source.onended = null;
            try {
              source.stop();
            } catch {
              /* Not started yet. */
            }
            source.disconnect();
            analyser.disconnect();
          };
          source.onended = done;
          source.start();
          measure();
          return;
        }
      } catch {
        if (stale()) return;
        turn.release?.();
        turn.release = null;
      }
    }
    if (!stale()) read(turn, text, done, failed);
  }

  function recognize(turn) {
    if (current !== turn || turn.recording) return;
    turn.recording = true;
    turn.release?.();
    turn.release = null;
    clearTimeout(turn.timer);
    level.current = 0;
    const Recognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition)
      return finish(turn, false, "此浏览器不支持语音识别，请用键盘输入。");
    try {
      const mic = new Recognition();
      mic.lang = "zh-CN";
      mic.continuous = false;
      mic.interimResults = true;
      setPhase("listening");
      mic.onspeechstart = () => {
        level.current = 0.6;
      };
      mic.onspeechend = () => {
        level.current = 0;
        setPhase("recognizing");
      };
      mic.onresult = (event) => {
        if (current !== turn) return;
        const text = Array.from(event.results)
          .filter((result) => result.isFinal)
          .map((result) => result[0].transcript)
          .join("")
          .trim();
        if (!text) return;
        finish(turn, true);
        handlers.current.onText?.(text);
      };
      mic.onerror = (event) =>
        finish(
          turn,
          false,
          errors[event.error] || "语音识别失败，请用键盘输入。",
        );
      mic.onend = () => finish(turn, false, missed);
      turn.release = () => {
        mic.onspeechstart =
          mic.onspeechend =
          mic.onresult =
          mic.onerror =
          mic.onend =
            null;
        try {
          mic.abort();
        } catch {
          /* Already closed by the browser. */
        }
      };
      turn.timer = setTimeout(() => finish(turn, false, missed), 30000);
      mic.start();
    } catch {
      finish(turn, false, "无法启动语音识别，请用键盘输入。");
    }
  }

  function run(text, listening = false, silent = false) {
    if (listening && navigator.userActivation?.isActive === false)
      return Promise.resolve(false);
    if (!text || !unlock()) return Promise.resolve(false);
    stop();
    const turn = {};
    current = turn;
    setPhase("speaking");
    return new Promise((resolve) => {
      turn.resolve = resolve;
      const done = () => (listening ? recognize(turn) : finish(turn, true));
      const failed = () =>
        listening
          ? recognize(turn)
          : finish(turn, false, "朗读不可用，请查看文字回答。");
      turn.timer = setTimeout(
        failed,
        listening ? 4000 : 10000 + text.length * 600,
      );
      if (silent && listening) done();
      else play(turn, text, done, failed);
    });
  }

  function release() {
    stop();
    enabled = false;
    downloads?.abort();
    clips.clear();
    context?.close().catch(() => {});
    context = null;
    resuming = null;
  }

  function mount() {
    function preload() {
      if (downloads && !downloads.signal.aborted) return;
      downloads = new AbortController();
      // Load fixed bytes only. Microphone and audio output require a gesture.
      for (const name of ["start", "wait", "hello", "ready", "about"])
        load(name);
    }
    const visibility = () => (document.hidden ? release() : preload());
    visibility();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", visibility);
      release();
    };
  }

  return {
    mount,
    unlock,
    stop,
    speak: (text) => run(text?.trim()),
    listen: (sound = true) => run(START, true, !sound),
    ack: () => run(WAIT),
  };
}

export function useVoice({ onText, onError }) {
  const level = useRef(0);
  const handlers = useRef({ onText, onError });
  const [phase, setPhase] = useState("idle");
  useLayoutEffect(() => {
    handlers.current = { onText, onError };
  }, [onText, onError]);
  const voice = useMemo(() => session(handlers, level, setPhase), []);
  useEffect(voice.mount, [voice]);
  const { unlock, stop, speak, listen, ack } = voice;
  return { level, phase, unlock, stop, speak, listen, ack };
}
