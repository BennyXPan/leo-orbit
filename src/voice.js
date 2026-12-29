import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const START = "我在，你说。";
const WAIT = "让我想想。";
const shortWav = new Set(["start", "hello", "ready", "lookup", "wait"]);
const prompts = new Map([
  ["我还不知道你的名字。可以说「叫我小林」，也可以自己设置称呼。", "guest"],
  ["黑洞是一片引力极强的时空区域。一旦越过它的边界，连光也逃不出来。", "hole"],
  [
    "事件视界就是黑洞的单向边界。外面的东西可以落进去，里面的光却没法再传出来。",
    "edge",
  ],
  [
    "因为空气分子更容易把蓝光散射到四面八方。你看向天空时，这些蓝光就从各个方向进入眼睛。",
    "sky",
  ],
  [
    "人工智能就是让计算机学会识别、推理和生成内容等能力。比如把你说的话转成文字，再根据问题组织回答。",
    "ai",
  ],
  [
    "智能体能围绕一个目标，选择工具、执行动作，再根据结果决定下一步。比如先查日历，再找出大家都有空的时段。",
    "agent",
  ],
  [
    "大语言模型通过大量文本学会语言规律。回答时，它根据上下文一步步预测接下来要写的内容。",
    "llm",
  ],
  [
    "植物用阳光提供的能量，把水和二氧化碳变成糖，同时释放氧气。这个过程就叫光合作用。",
    "plant",
  ],
  [
    "检索增强生成，就是先查资料再回答。比如先找到项目文档里的原话，再用它来回答进度问题。",
    "rag",
  ],
  [
    "先用一分钟说说，你为谁解决了什么问题？再给出一个能证明效果的指标。",
    "interview",
  ],
  [
    "如果这个指标提高了，你怎么判断是产品改动带来的？想想对照组、样本和观察周期。",
    "followup",
  ],
  [
    "A B 测试把用户随机分组，让不同组体验不同版本，再比较事先选好的指标，判断改动是否有效。",
    "experiment",
  ],
  [
    "先选一个反复发生的小任务。用已有办法做对照，再做一条能完成任务的最短流程。比较成功率、用时和出错后的代价。",
    "product",
  ],
  ["本地还没有这个词条。要查一下维基百科吗？", "search"],
  ["还没记下你的近况。试试说，记住我在准备产品面试。", "blank"],
  ["这题我暂时答不上来。可以问我一个概念，或试试面试练习。", "unknown"],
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
      const ext = shortWav.has(name) ? ".wav" : ".m4a";
      const promise = fetch("./voice/" + name + ext, {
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
        // Prefer the fixed male voice, but never queue speech behind a stalled download.
        let timer;
        const expire = new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), 550);
        });
        const bytes = await Promise.race([load(name), expire]);
        clearTimeout(timer);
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
      for (const name of ["start", "about", "guest", "hole"]) load(name);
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
    prime: (words) => {
      if (!downloads || downloads.signal.aborted) return;
      for (const word of words) {
        const key = prompts.get(word);
        if (key) load(key);
      }
    },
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
  return { level, phase, unlock, stop, speak, listen, ack, prime: voice.prime };
}
