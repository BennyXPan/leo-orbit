import { lookupArticle } from "../api/ask.js";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Mic,
  Keyboard,
  Volume2,
  VolumeX,
  X,
  Menu,
  AudioLines,
  PhoneOff,
  ArrowUpRight,
  ArrowRight,
  Square,
  Globe2,
  ChevronRight,
} from "lucide-react";
import { respond, appendTurn } from "./dialogue.js";
import { deviceChat } from "./deviceChat.js";
import { createMacLink, macEntry } from "./macLink.js";
import { getSource, syncSource } from "./sources.js";
import Panel from "./panel.jsx";
import { Cinema } from "./cinema.jsx";
import { Signal } from "./signal";
import { Composer } from "./composer.jsx";
import { readAll, save, remove } from "./vault.js";
import { answerFor, examples } from "./answers.js";
import { useVoice } from "./voice.js";
import "./styles.css";
const greeting = () => {
  const h = new Date().getHours();
  return h < 5
    ? "夜深了"
    : h < 11
      ? "早上好"
      : h < 14
        ? "中午好"
        : h < 18
          ? "下午好"
          : "晚上好";
};
const storeError = "浏览器存储不可用，请检查隐私设置。";

function preference(key, def) {
  try {
    return localStorage.getItem("leo.pref." + key) || def;
  } catch {
    return def;
  }
}
function rememberPref(key, val) {
  try {
    localStorage.setItem("leo.pref." + key, String(val));
  } catch {}
}
function App() {
  const [rows, setRows] = useState([]),
    [entry, setEntry] = useState(false),
    [text, setText] = useState(""),
    [reply, setReply] = useState(null),
    [panel, setPanel] = useState(() => (macEntry() ? "mac" : false)),
    [notice, setNotice] = useState(""),
    [pace, newPace] = useState(() => {
      const p = Number(preference("pace", 1));
      return [0.94, 1, 1.08].includes(p) ? p : 1;
    }),
    [source, setSource] = useState(null),
    [pause, setPause] = useState(() => Number(preference("pause", "1")) || 1),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [storageError, setStorageError] = useState("");
  const [sound, setSound] = useState(true),
    input = useRef(),
    serial = useRef(0),
    turns = useRef([]),
    request = useRef(),
    scroll = useRef(),
    dbReady = useRef();
  const name = rows.find((n) => n.id === "name")?.text || "";
  const notes = rows.filter((n) => n.id !== "name");
  const voice = useVoice({
    pace,
    pause,
    onText: (q) => ask(q, true),
    onError: (msg, micFailure) => {
      setNotice(msg);
      if (micFailure) setEntry(true);
    },
  });
  const [macView, setMacView] = useState(() => ({
    state: macEntry() ? "intro" : "public",
  }));
  const [mac] = useState(() =>
    createMacLink((next) => {
      // Stop both directions before changing mode. The public thread and
      // its stored notes never receive anything that came from the port.
      cancel();
      turns.current = [];
      setText("");
      setEntry(false);
      setReply(null);
      setPanel(
        next.state === "connected" || next.state === "public" ? false : "mac",
      );
      setMacView(next);
    }),
  );
  const privateMode = macView.state !== "public";
  const locked = privateMode && macView.state !== "connected";
  useEffect(() => {
    const leave = () => mac.disconnect();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      mac.release();
    };
  }, [mac]);
  const setPace = (value) => {
    voice.hush();
    newPace(value);
    rememberPref("pace", value);
  };
  const sourceSeq = useRef(0);
  const sourceBusy = useRef(false);
  const sourceData = useRef(null);
  const sourceChange = async (op, automatic = false) => {
    if (automatic && sourceBusy.current) return;
    const key = ++sourceSeq.current;
    sourceBusy.current = true;
    try {
      const result = await op();
      if (key !== sourceSeq.current) return;
      const previous = sourceData.current;
      sourceData.current = result;
      if (!previous && !result) return;
      setSource(result);
      if (
        previous &&
        previous.docs.some(
          (d) =>
            !result?.docs.some((r) => r.id === d.id && r.updated === d.updated),
        )
      ) {
        setHistory((rows) => rows.filter((r) => !r.evidence));
        setReply((row) => (row?.evidence ? null : row));
        if (turns.current.some((t) => t.evidence)) turns.current = [];
        if (!automatic) voice.hush();
      }
    } finally {
      if (key === sourceSeq.current) sourceBusy.current = false;
    }
  };
  useEffect(() => {
    if (privateMode) return;
    const refreshSource = () => {
      if (document.hidden) return;
      sourceChange(() => syncSource(false), true).catch(() => {});
    };
    sourceChange(getSource, true)
      .then(() => {
        if (sourceData.current && !sourceData.current.manual) refreshSource();
      })
      .catch(() => {});
    const interval = setInterval(refreshSource, 60000);
    document.addEventListener("visibilitychange", refreshSource);
    return () => {
      ++sourceSeq.current;
      sourceBusy.current = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshSource);
    };
  }, [privateMode]);
  const setDelay = (value) => {
    setPause(value);
    rememberPref("pause", value);
  };
  const { phase } = voice;
  async function refresh() {
    try {
      let list = await readAll();
      setRows(list);
      setStorageError("");
      return list;
    } catch {
      setStorageError(storeError);
      return [];
    }
  }
  useEffect(() => {
    if (mac.state === "public") dbReady.current = refresh();
    const update = () => {
      if (!document.hidden) {
        if (mac.state === "public") dbReady.current = refresh();
      } else {
        cancel();
      }
    };
    const resize = () => {
      document.documentElement.style.setProperty(
        "--vh",
        (window.visualViewport?.height || innerHeight) + "px",
      );
    };
    resize();
    window.visualViewport?.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", update);
    };
  }, [privateMode, mac]);
  useEffect(() => {
    if (scroll.current)
      scroll.current.scrollTop = voice.caption
        ? scroll.current.scrollHeight
        : 0;
  }, [reply, voice.caption]);
  useEffect(() => {
    function key(e) {
      if (
        panel ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "Escape") {
        home();
        return;
      }
      if (entry || e.target.closest("button,input,textarea,a,h1.reading"))
        return;
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) mic();
      } else if (e.key === "Enter" || e.key === "/") {
        e.preventDefault();
        type();
      }
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  async function mutate({ id, value }) {
    if (id) {
      turns.current = [];
      setReply(null);
      setHistory([]);
    }
    if (!value) await remove(id);
    else await save(value, id);
    dbReady.current = refresh();
    await dbReady.current;
  }
  function cancel(keep = false) {
    ++serial.current;
    request.current?.abort();
    if (keep) voice.hush();
    else voice.stop();
    setNotice("");
    setBusy(false);
  }
  function home() {
    cancel();
    mac.reset();
    turns.current = [];
    setEntry(false);
    setText("");
    setReply(null);
  }
  function type() {
    if (locked) return settings();
    cancel();
    voice.unlock();
    setEntry(true);
  }
  function settings(page = "menu") {
    cancel();
    setEntry(false);
    setPanel(mac.state === "public" ? page : "mac");
  }
  const dismiss = () => {
    voice.hush();
    setPanel(false);
    setNotice("");
  };
  function mic() {
    if (locked) return settings();
    if (voice.running || busy) {
      cancel();
      return;
    }
    // Changing input methods continues the current thread.
    cancel();
    setEntry(false);
    setText("");
    setReply(null);
    voice.listen(sound);
  }
  function hole() {
    if (voice.running && voice.caption) {
      voice.finish();
      return;
    }
    if (voice.running && phase !== "listening") {
      voice.hush();
      return;
    }
    mic();
  }
  function show(result, q) {
    if (mac.state !== "public") return;
    if (sound)
      voice.speak(result.change?.value ? "好的，我记住了。" : result.answer);
    if (sound && result.followup)
      voice.prime([answerFor(result.followup).answer]);
    if (sound && result.action === "search") voice.prime(["我帮你查一下。"]);
    const item = { ...result, question: q, updated: Date.now() };
    turns.current = appendTurn(turns.current, item);
    setReply(item);
    setHistory((rows) => [item, ...rows].slice(0, 30));
  }
  async function ask(raw, inCall = false) {
    // Ignore callbacks from an input mounted in a different mode.
    if (macView.state !== mac.state) return;
    const q = raw.trim();
    if (!q) return;
    cancel(inCall === true || voice.running);
    voice.unlock();
    setEntry(false);
    setText("");
    const id = serial.current;
    if (mac.state !== "public") {
      if (mac.state !== "connected") return settings();
      const controller = new AbortController();
      request.current = controller;
      setBusy("chat");
      setReply(null);
      try {
        const response = await mac.ask(q, controller.signal);
        if (
          id !== serial.current ||
          controller.signal.aborted ||
          mac.state !== "connected"
        )
          return;
        setReply({ ...response, question: q, personal: true });
        if (sound) voice.speak(response.answer);
      } catch (error) {
        if (
          id === serial.current &&
          !controller.signal.aborted &&
          mac.state === "connected"
        )
          setNotice(error.message || "Mac 暂时无法回答，请重试。");
      } finally {
        if (id === serial.current) setBusy(false);
      }
      return;
    }
    const list = (await dbReady.current) || rows;
    if (id !== serial.current) return;
    const controller = new AbortController();
    request.current = controller;
    const result = await respond({
      q,
      turns: turns.current,
      name: list.find((n) => n.id === "name")?.text || "",
      notes: list.filter((n) => n.id !== "name"),
      docs: sourceData.current?.docs || [],
      deviceChat,
      signal: controller.signal,
      onThinking: () => setBusy("chat"),
    });
    if (id !== serial.current || controller.signal.aborted) return;
    setBusy(false);
    if (result.redact) return show(result, "已隐藏敏感信息");
    if (result.change) {
      setReply({ question: q, answer: "正在保存…" });
      try {
        await mutate(result.change);
      } catch {
        if (id === serial.current) show({ answer: storeError }, q);
        return;
      }
    }
    if (id === serial.current) show(result, q);
  }
  async function search() {
    if (mac.state !== "public") return;
    cancel(voice.running);
    voice.unlock();
    const { term, question } = reply,
      id = serial.current;
    const controller = new AbortController();
    request.current = controller;
    setBusy("search");
    if (sound) voice.speak("我帮你查一下。");
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const article = await lookupArticle(term, controller.signal);
      if (id !== serial.current) return;
      if (!article) {
        show(
          { answer: "没有找到准确的词条。换一个更具体的名字试试。" },
          question,
        );
        return;
      }
      const { answer, source, title } = article;
      if (
        !answer ||
        !/^https:\/\/(?:zh|en)\.wikipedia\.org\/(?:wiki|zh-cn)\//.test(source)
      )
        throw Error();
      if (id === serial.current) show({ answer, source, title }, question);
    } catch {
      if (id === serial.current)
        show({ ...reply, answer: "百科暂时连不上，稍后可以重试。" }, question);
    } finally {
      clearTimeout(timer);
      if (id === serial.current) setBusy(false);
    }
  }
  const engaged = !!(reply || entry || phase !== "idle" || busy);
  const capturing = voice.running;
  const caption = voice.caption;
  const heading =
    caption ||
    (busy === "chat"
      ? "正在想"
      : busy
        ? "正在查百科"
        : reply
          ? reply.answer
          : capturing
            ? "我在听"
            : locked
              ? "连接我的 Mac"
              : greeting() + (!privateMode && name ? "，" + name : ""));
  const reading =
    !!reply &&
    !busy &&
    !caption &&
    (heading.length > 96 || heading.includes("\n"));
  const toggleSound = () => {
    if (sound) voice.hush();
    else if (!capturing) voice.speak("我在。");
    setSound(!sound);
    setNotice("");
  };
  const liveState =
    voice.status ||
    (voice.preparing
      ? "正在准备语音"
      : phase === "speaking"
        ? "正在回答"
        : phase === "thinking"
          ? "正在准备回答"
          : caption
            ? "正在听"
            : "持续聆听中");
  return (
    <main
      className={
        "encounter" +
        (engaged ? " active" : "") +
        (entry ? " typing" : "") +
        (reply ? " answered" : "")
      }
    >
      <Cinema
        scene="talk"
        compact={entry || (!!reply && !capturing)}
        phase={caption ? "listening" : busy ? "thinking" : phase}
        level={voice.level}
        typing={entry}
        engaged={engaged}
      />
      <header className="mast">
        <button className="brand" onClick={home} aria-label="Leo 首页">
          <img alt="" src="./leo.svg" />
          <span>LEO</span>
        </button>
        {privateMode && (
          <button
            className="macBadge"
            onClick={() => settings()}
            aria-label="Mac 连接状态"
          >
            {macView.state === "connected"
              ? "Mac 个人模式"
              : macView.state === "pending"
                ? "等待授权"
                : "Mac 未连接"}
          </button>
        )}
        <button
          className="visitor"
          onClick={() => settings()}
          aria-label="打开菜单"
          aria-haspopup="dialog"
          aria-expanded={!!panel}
          title="菜单"
        >
          <Menu size={21} />
        </button>
      </header>
      <button
        className="hotspot"
        tabIndex={-1}
        aria-label="轻触黑洞"
        onClick={hole}
      />
      <section className="console">
        {entry ? (
          <>
            <div className="prompt" aria-live="polite">
              {notice || (privateMode ? "向我的 Mac 提问" : "想问点什么？")}
            </div>
            <Composer
              input={input}
              pending={false}
              value={text}
              setValue={setText}
              close={() => {
                setEntry(false);
                setNotice("");
              }}
              privateMode={privateMode}
              send={ask}
              suggestions={
                privateMode
                  ? ["我最近在做什么？", "我今天有哪些待办？", "我是谁？"]
                  : examples
              }
            />
          </>
        ) : (
          <>
            <div
              className="speech"
              aria-live="polite"
              key={reply?.question || "greeting"}
            >
              {reply && !caption && (
                <div className="question">
                  <span>{reply.question}</span>
                  <button onClick={home} aria-label="结束对话">
                    <X size={16} />
                  </button>
                </div>
              )}
              <h1
                ref={scroll}
                className={
                  reading ? "prose reading" : heading.length > 23 ? "prose" : ""
                }
                tabIndex={reading ? 0 : undefined}
              >
                {heading}
              </h1>
              <div className="sub">
                {busy === "chat" ? (
                  "随时可以打断"
                ) : busy ? (
                  "正在核对词条"
                ) : caption ? (
                  <button onClick={() => voice.finish()}>
                    说完了 <ArrowRight size={14} />
                  </button>
                ) : capturing && !reply ? (
                  "停顿后自动回答，可连续提问"
                ) : locked ? (
                  <button onClick={() => settings()}>
                    选择对话模式 <ChevronRight size={16} />
                  </button>
                ) : !reply ? (
                  "轻触黑洞，直接说话"
                ) : reply.personal ? (
                  <span className="macOrigin">
                    {reply.title
                      ? "出自 · " + reply.title
                      : reply.cloud
                        ? "GPT‑6.3 Astra · 仅本次可见"
                        : "本机回答 · 仅本次可见"}
                  </span>
                ) : reply.source ? (
                  <a
                    href={reply.source}
                    target="_blank"
                    rel="noreferrer"
                    title={reply.title}
                  >
                    维基百科 · 摘编 · CC BY-SA 4.0 <ArrowUpRight size={14} />
                  </a>
                ) : reply.action === "search" ? (
                  <button className="nextQuery" onClick={search}>
                    <Globe2 size={15} /> 查百科 <ArrowUpRight size={15} />
                  </button>
                ) : reply.action ? (
                  <button
                    className="nextQuery"
                    onClick={() =>
                      settings(
                        reply.evidence
                          ? "doc"
                          : reply.action === "notes"
                            ? "notes"
                            : "settings",
                      )
                    }
                  >
                    {reply.evidence
                      ? "出自 · " + reply.evidence.title
                      : reply.action === "notes"
                        ? "查看资料"
                        : "打开设置"}
                    <ChevronRight size={16} />
                  </button>
                ) : reply.followup ? (
                  <button
                    className="nextQuery"
                    onClick={() => ask(reply.followup)}
                  >
                    {reply.followup} <ArrowRight size={14} />
                  </button>
                ) : (
                  "继续说，或用键盘提问"
                )}
              </div>
            </div>
            <div className="talkControls">
              <button onClick={type} aria-label="键盘输入" title="键盘输入">
                <Keyboard />
              </button>
              <button
                className={"speakNow" + (capturing ? " hangup" : "")}
                onClick={mic}
                aria-label={capturing ? "挂断" : busy ? "取消查询" : "开始说话"}
                title={capturing ? "挂断" : "开始说话"}
              >
                {capturing ? (
                  <PhoneOff size={23} />
                ) : busy ? (
                  <Square size={19} fill="currentColor" />
                ) : (
                  <Mic size={25} />
                )}
                <Signal
                  level={voice.level}
                  source={
                    phase === "speaking"
                      ? "output"
                      : capturing && phase === "listening"
                        ? "input"
                        : null
                  }
                />
              </button>
              <button
                onClick={toggleSound}
                aria-label={sound ? "关闭朗读" : "打开朗读"}
                title={sound ? "关闭朗读" : "打开朗读"}
              >
                {sound ? <Volume2 /> : <VolumeX />}
              </button>
            </div>
            {(notice || capturing || voice.preparing) && !panel && (
              <p
                className={
                  notice || voice.status || voice.preparing
                    ? "notice"
                    : "notice autoSignal"
                }
                role="status"
              >
                {!notice && <AudioLines size={15} />} {notice || liveState}
              </p>
            )}
          </>
        )}
      </section>
      {panel && (
        <Panel
          key={panel}
          mac={mac}
          macView={macView}
          initial={name}
          notes={notes}
          storageError={storageError}
          mutate={mutate}
          section={panel}
          voice={voice}
          pace={pace}
          setPace={setPace}
          source={source}
          sourceChange={sourceChange}
          activeEvidence={reply?.evidence}
          launch={(q) => {
            dismiss();
            if (q) ask(q);
            else mic();
          }}
          pause={pause}
          setDelay={setDelay}
          notice={notice}
          history={history}
          clear={() => {
            turns.current = [];
            setHistory([]);
            setReply(null);
          }}
          restore={(row) => {
            dismiss();
            turns.current = [row];
            setReply(row);
          }}
          dismiss={dismiss}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
