import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Mic,
  Keyboard,
  Volume2,
  VolumeX,
  X,
  Menu,
  SlidersHorizontal,
  MessageCircle,
  NotebookPen,
  BookOpen,
  AudioLines,
  Play,
  ArrowLeft,
  PhoneOff,
  ChevronDown,
  ArrowUpRight,
  ArrowRight,
  Trash2,
  Search,
  Check,
  Square,
  Pencil,
  Globe2,
  ChevronRight,
} from "lucide-react";
import { Cinema } from "./cinema.jsx";
import { Signal } from "./signal";
import { Composer } from "./composer.jsx";
import { readAll, save, remove, clean } from "./vault.js";
import { answerFor, nameOK, examples } from "./answers.js";
import { useVoice, deviceVoices } from "./voice.js";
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
function Memory({
  initial,
  notes,
  mutate,
  dismiss,
  storageError,
  section,
  voice,
  speaker,
  choose,
  pause,
  setDelay,
  history,
  restore,
  notice,
  clear,
}) {
  const [page, to] = useState(section),
    [voices, setVoices] = useState(deviceVoices);
  const titles = {
    menu: "Leo",
    settings: "设置",
    notes: "我的记忆",
    history: "本次对话",
  };
  const change = (value) => {
    voice.hush();
    to(value);
  };
  useEffect(() => {
    const changed = () => setVoices(deviceVoices());
    window.speechSynthesis?.addEventListener("voiceschanged", changed);
    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", changed);
  }, []);
  useLayoutEffect(() => {
    dialog.current?.querySelector(".sheet")?.scrollTo(0, 0);
    dialog.current
      ?.querySelector("header button:last-child")
      ?.focus({ preventScroll: true });
  }, [page]);
  const dialog = useRef(null),
    [draft, setDraft] = useState(initial),
    [query, setQuery] = useState(""),
    [editing, setEditing] = useState(null),
    [deleting, setDeleting] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  const filtered = notes.filter((n) => clean(n.text).includes(clean(query)));
  const apply = async (id, value, exit = false) => {
    try {
      await mutate({ id, value });
      setError("");
      setEditing(null);
      setDeleting(null);
      if (exit) dismiss();
    } catch {
      setError(storeError);
    }
  };
  return (
    <dialog
      aria-labelledby="memTitle"
      className={"memory pane-" + page}
      ref={dialog}
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
    >
      <div className="sheet">
        <header>
          {page !== "menu" && (
            <button aria-label="返回菜单" onClick={() => change("menu")}>
              <ArrowLeft size={19} />
            </button>
          )}
          <h2 id="memTitle">
            {page === "menu" && <img src="./leo.svg" alt="" width="32" />}
            {titles[page]}
          </h2>
          <button aria-label="关闭菜单" onClick={dismiss}>
            <X />
          </button>
        </header>
        {page === "menu" && (
          <>
            <div className="microActions">
              <button
                className="sampleBtn"
                onClick={() =>
                  voice.phase !== "idle"
                    ? voice.hush()
                    : voice.speak("嗨，我是 Leo，今天想聊点什么？", speaker)
                }
              >
                {voice.phase !== "idle" ? (
                  <>
                    <Square />
                    停止试听
                  </>
                ) : (
                  <>
                    <Play />
                    试听声音
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  setEditing({ text: "" });
                  change("notes");
                }}
              >
                <NotebookPen />
                记一件事
              </button>
            </div>
            {notice && <p role="status">{notice}</p>}
            <nav className="choices">
              <button onClick={() => change("history")}>
                <MessageCircle />
                本次对话
                <ChevronRight />
              </button>
              <button onClick={() => change("notes")}>
                <BookOpen />
                我的记忆
                <ChevronRight />
              </button>
              <button onClick={() => change("settings")}>
                <SlidersHorizontal />
                设置
                <ChevronRight />
              </button>
            </nav>
          </>
        )}
        {page === "history" && (
          <>
            {!history.length && (
              <p>本次提问和回答会显示在这里，刷新页面后清空。</p>
            )}
            <ul className="recents">
              {history.map((row, i) => (
                <li key={i}>
                  <button onClick={() => restore(row)}>
                    <strong>{row.question}</strong>
                    <span>{row.answer}</span>
                  </button>
                </li>
              ))}
            </ul>
            {!!history.length && (
              <button className="clear" onClick={clear}>
                <Trash2 size={16} />
                清空对话
              </button>
            )}
          </>
        )}
        {page === "settings" && (
          <>
            <section className="soundSettings">
              <h3>语音</h3>
              <label htmlFor="speaker">朗读声音</label>
              <div className="line">
                <div className="pick">
                  <select
                    id="speaker"
                    value={speaker}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="leo">Leo · 普通话男声</option>
                    {voices.length > 0 && (
                      <optgroup label="设备声音">
                        {voices.map((v, i) => (
                          <option key={v.id + i} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {speaker !== "leo" &&
                      !voices.some((v) => v.id === speaker) && (
                        <option value={speaker}>声音不可用</option>
                      )}
                  </select>
                  <ChevronDown size={16} />
                </div>
                <button
                  className="sampleBtn"
                  onClick={() =>
                    voice.phase !== "idle"
                      ? voice.hush()
                      : voice.speak("嗨，我是 Leo，今天想聊点什么？", speaker)
                  }
                >
                  {voice.phase !== "idle" ? (
                    <>
                      <Square size={13} />
                      停止
                    </>
                  ) : (
                    <>
                      <Play size={14} />
                      试听
                    </>
                  )}
                </button>
              </div>
              <p className="micro">
                {notice ||
                  (speaker === "leo"
                    ? "本机合成，首次使用需下载约 16 MB 语音包。"
                    : "使用设备提供的声音，可能需要联网。")}
              </p>
              <label htmlFor="pause">停顿多久再回答</label>
              <div className="line">
                <div className="pick">
                  <select
                    id="pause"
                    value={pause}
                    onChange={(e) => setDelay(Number(e.target.value))}
                  >
                    <option value="1">自然停顿</option>
                    <option value="1.55">多等一会儿</option>
                    <option value="2.2">慢慢说</option>
                  </select>
                  <ChevronDown size={16} />
                </div>
              </div>
            </section>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = draft.trim();
                if (name && !nameOK(name))
                  return setError("请用中文、字母或数字填写称呼。");
                apply("name", name, true);
              }}
            >
              <label htmlFor="nickname">我的称呼</label>
              <div className="line">
                <input
                  id="nickname"
                  autoComplete="off"
                  placeholder="你的称呼（可选）"
                  maxLength={20}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button className="primary" type="submit">
                  保存
                </button>
              </div>
              {initial && (
                <button
                  type="button"
                  className="forget"
                  onClick={() => apply("name", "", true)}
                >
                  清除称呼
                </button>
              )}
            </form>
          </>
        )}
        {!!(error || storageError) && (
          <p role="alert">{error || storageError}</p>
        )}
        {page === "notes" && (
          <>
            <div className="listHead">
              <h3>
                记住的事 <small>{notes.length}</small>
              </h3>
              <button
                onClick={() => {
                  setQuery("");
                  setEditing({ text: "" });
                  setDeleting(null);
                }}
              >
                ＋ 添加
              </button>
            </div>
            {!!notes.length && (
              <div className="filter">
                <Search size={17} />
                <input
                  placeholder="搜索记忆"
                  type="search"
                  aria-label="搜索记忆"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            {editing && (
              <form
                className="editor"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editing.text.trim())
                    apply(editing.id, editing.text.trim());
                }}
              >
                <textarea
                  autoFocus
                  value={editing.text}
                  onChange={(e) =>
                    setEditing({ ...editing, text: e.target.value })
                  }
                  maxLength={500}
                  placeholder="写下想让 Leo 记住的事"
                  aria-label="记忆内容"
                  rows={3}
                />
                <div className="line">
                  <button type="button" onClick={() => setEditing(null)}>
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!editing.text.trim()}
                    className="primary"
                  >
                    <Check size={17} />
                    记住
                  </button>
                </div>
              </form>
            )}
            <ul>
              {filtered.map((n) => (
                <li key={n.id}>
                  <p>{n.text}</p>
                  <div>
                    {deleting === n.id ? (
                      <>
                        <button onClick={() => setDeleting(null)}>取消</button>
                        <button
                          className="danger"
                          onClick={() => apply(n.id, "")}
                        >
                          确认删除
                        </button>
                      </>
                    ) : (
                      <>
                        <time>
                          {new Date(n.updated).toLocaleDateString("zh-CN")}
                        </time>
                        <button
                          aria-label="编辑记忆"
                          onClick={() => setEditing(n)}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          aria-label="删除记忆"
                          onClick={() => setDeleting(n.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {!filtered.length && !editing && (
              <p>
                {notes.length
                  ? "没有匹配的记录。"
                  : "试试说「记住我周五要去面试」。下次就能问「我的面试在什么时候？」"}
              </p>
            )}
          </>
        )}
        {page === "notes" && (
          <footer>
            称呼和记忆仅保存在当前浏览器中。共用设备时，请在离开前删除私密记录。
          </footer>
        )}
        {page === "settings" && (
          <footer>
            浏览器语音识别可能联网。通话会持续到你挂断、切换输入、打开菜单或离开页面。只有点「查百科」才会向百科服务发送该问题。
          </footer>
        )}
      </div>
    </dialog>
  );
}
function App() {
  const [rows, setRows] = useState([]),
    [entry, setEntry] = useState(false),
    [text, setText] = useState(""),
    [hover, setHover] = useState(false),
    [reply, setReply] = useState(null),
    [panel, setPanel] = useState(false),
    [notice, setNotice] = useState(""),
    [speaker, setSpeaker] = useState(() => preference("voice", "leo")),
    [pause, setPause] = useState(() => Number(preference("pause", "1")) || 1),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [storageError, setStorageError] = useState("");
  const [sound, setSound] = useState(true),
    input = useRef(),
    serial = useRef(0),
    previousTurn = useRef(null),
    request = useRef(),
    scroll = useRef(),
    dbReady = useRef();
  const name = rows.find((n) => n.id === "name")?.text || "";
  const notes = rows.filter((n) => n.id !== "name");
  const voice = useVoice({
    speaker,
    pause,
    onText: (q) => ask(q, true),
    onError: (msg, micFailure) => {
      setNotice(msg);
      if (micFailure) setEntry(true);
    },
  });
  const choose = (value) => {
    voice.hush();
    setNotice("");
    setSpeaker(value);
    rememberPref("voice", value);
  };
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
    dbReady.current = refresh();
    const update = () => {
      if (!document.hidden) {
        dbReady.current = refresh();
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
  }, []);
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
      if (entry || e.target.closest("button,input,textarea,a")) return;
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
    previousTurn.current = null;
    setEntry(false);
    setText("");
    setReply(null);
  }
  function type() {
    cancel();
    voice.unlock();
    if (sound && speaker === "leo") voice.warm();
    setEntry(true);
  }
  function settings(page = "menu") {
    cancel();
    setEntry(false);
    setPanel(page);
  }
  const dismiss = () => {
    voice.hush();
    setPanel(false);
    setNotice("");
  };
  function mic() {
    if (voice.running || busy) {
      cancel();
      return;
    }
    const previous = reply;
    home();
    if (previous?.followup) previousTurn.current = previous;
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
    if (sound) voice.speak(result.answer);
    if (sound && result.followup)
      voice.prime([answerFor(result.followup).answer]);
    if (sound && result.action === "search") voice.prime(["我帮你查一下。"]);
    const item = { ...result, question: q };
    setReply(item);
    setHistory((rows) => [item, ...rows].slice(0, 30));
  }
  async function ask(raw, inCall = false) {
    const q = raw.trim();
    if (!q) return;
    cancel(inCall === true || voice.running);
    voice.unlock();
    setEntry(false);
    setText("");
    const id = serial.current;
    const list = (await dbReady.current) || rows;
    if (id !== serial.current) return;
    const result = answerFor(
      q,
      list.find((n) => n.id === "name")?.text || "",
      list.filter((n) => n.id !== "name"),
      reply || previousTurn.current,
    );
    previousTurn.current = null;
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
    cancel(voice.running);
    voice.unlock();
    const { term, question } = reply,
      id = serial.current;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    if (sound) voice.speak("我帮你查一下。");
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch("https://leo-orbit-bxp.vercel.app/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: term }),
        signal: controller.signal,
        referrerPolicy: "no-referrer",
        credentials: "omit",
      });
      if (id !== serial.current) return;
      if (res.status === 404) {
        show(
          { answer: "没有找到准确的词条。换一个更具体的名字试试。" },
          question,
        );
        return;
      }
      if (!res.ok) throw Error();
      const { answer, source, title } = await res.json();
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
    (busy
      ? "正在查百科"
      : reply
        ? reply.answer
        : capturing
          ? "我在听"
          : greeting() + (name ? "，" + name : ""));
  const toggleSound = () => {
    if (sound) voice.hush();
    else if (!capturing) voice.speak("我在。");
    setSound(!sound);
    setNotice("");
  };
  const liveState =
    voice.status ||
    (voice.preparing
      ? "正在准备男声"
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
        hovering={hover}
        typing={entry}
        engaged={engaged}
      />
      <header className="mast">
        <button className="brand" onClick={home} aria-label="Leo 首页">
          <img alt="" src="./leo.svg" />
          <span>LEO</span>
        </button>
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
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onClick={hole}
      />
      <section className="console">
        {entry ? (
          <>
            <div className="prompt" aria-live="polite">
              {notice || "想问点什么？"}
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
              send={ask}
              suggestions={examples}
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
              <h1 ref={scroll} className={heading.length > 23 ? "prose" : ""}>
                {heading}
              </h1>
              <div className="sub">
                {busy ? (
                  "正在核对词条"
                ) : caption ? (
                  <button onClick={() => voice.finish()}>
                    说完了 <ArrowRight size={14} />
                  </button>
                ) : capturing && !reply ? (
                  "停顿后自动回答，可连续提问"
                ) : !reply ? (
                  "轻触黑洞，直接说话"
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
                      settings(reply.action === "notes" ? "notes" : "settings")
                    }
                  >
                    {reply.action === "notes" ? "查看记忆" : "打开设置"}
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
        <Memory
          initial={name}
          notes={notes}
          storageError={storageError}
          mutate={mutate}
          section={panel}
          voice={voice}
          speaker={speaker}
          choose={choose}
          pause={pause}
          setDelay={setDelay}
          notice={notice}
          history={history}
          clear={() => {
            setHistory([]);
            setReply(null);
          }}
          restore={(row) => {
            dismiss();
            setReply(row);
          }}
          dismiss={dismiss}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
