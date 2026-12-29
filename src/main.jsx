import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Mic,
  Keyboard,
  Volume2,
  VolumeX,
  X,
  UserRound,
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
import { Composer } from "./composer.jsx";
import { readAll, save, remove, clean } from "./vault.js";
import { answerFor, nameOK, examples } from "./answers.js";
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

function Memory({ initial, notes, mutate, dismiss, storageError }) {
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
      className="memory"
      ref={dialog}
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
    >
      <div className="sheet">
        <header>
          <h2 id="memTitle">我的记忆</h2>
          <button aria-label="关闭记忆" onClick={dismiss}>
            <X />
          </button>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = draft.trim();
            if (name && !nameOK(name))
              return setError("请用中文、字母或数字填写称呼。");
            apply("name", name, true);
          }}
        >
          <label htmlFor="nickname">希望 Leo 怎么称呼你？</label>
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
        {!!(error || storageError) && (
          <p role="alert">{error || storageError}</p>
        )}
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
              if (editing.text.trim()) apply(editing.id, editing.text.trim());
            }}
          >
            <textarea
              autoFocus
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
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
                    <button className="danger" onClick={() => apply(n.id, "")}>
                      确认删除
                    </button>
                  </>
                ) : (
                  <>
                    <time>
                      {new Date(n.updated).toLocaleDateString("zh-CN")}
                    </time>
                    <button aria-label="编辑记忆" onClick={() => setEditing(n)}>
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
        <footer>
          称呼和记忆存在此浏览器中。共用设备时，请在离开前删除私密记录。语音识别和朗读由浏览器提供，可能联网。只有选择「查百科」时，Leo
          才会将该问题发往百科查询服务。
        </footer>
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
    [listening, setListening] = useState(false),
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
    onText: (q) => {
      setListening(false);
      ask(q);
    },
    onError: (msg) => {
      setNotice(msg);
      setListening(false);
      if (!msg.includes("朗读")) setEntry(true);
    },
  });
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
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [reply]);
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
    if (!value) await remove(id);
    else await save(value, id);
    dbReady.current = refresh();
    await dbReady.current;
  }
  function cancel() {
    ++serial.current;
    request.current?.abort();
    voice.stop();
    setNotice("");
    setListening(false);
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
    setEntry(true);
  }
  function settings() {
    home();
    setPanel(true);
  }
  function mic() {
    if (listening || busy) {
      cancel();
      return;
    }
    const previous = reply;
    home();
    if (previous?.followup) previousTurn.current = previous;
    voice.unlock();
    setListening(true);
    voice.listen(sound).then(() => setListening(false));
  }
  function show(result, q) {
    if (sound) voice.speak(result.answer);
    if (sound && result.followup)
      voice.prime([answerFor(result.followup).answer]);
    if (sound && result.action === "search") voice.prime(["我帮你查一下。"]);
    setReply({ ...result, question: q });
  }
  async function ask(raw) {
    const q = raw.trim();
    if (!q) return;
    cancel();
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
    cancel();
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
  const capturing =
    listening || phase === "listening" || phase === "recognizing";
  const heading =
    phase === "recognizing"
      ? "听到了"
      : phase === "listening"
        ? "我在听"
        : capturing
          ? "我在，你说"
          : busy
            ? "正在查百科"
            : reply
              ? reply.answer
              : greeting() + (name ? "，" + name : "");
  const toggleSound = () => {
    if (sound) {
      voice.stop();
      setListening(false);
    } else {
      voice.unlock();
      voice.speak("我在。");
    }
    setSound(!sound);
    setNotice("");
  };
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
        compact={entry || !!reply}
        phase={busy ? "thinking" : phase}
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
          onClick={settings}
          aria-label="称呼与记忆"
          title="称呼与记忆"
        >
          <UserRound size={17} />
          <span>{name || "设置称呼"}</span>
        </button>
      </header>
      <button
        className="hotspot"
        tabIndex={-1}
        aria-label="轻触黑洞"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onClick={mic}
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
              {reply && (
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
                ) : capturing ? (
                  "说完自动发送"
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
                  <button className="nextQuery" onClick={settings}>
                    {reply.action === "notes"
                      ? "查看记忆"
                      : reply.action === "name"
                        ? "设置称呼"
                        : "修改称呼"}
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
                className="speakNow"
                onClick={mic}
                aria-label={
                  capturing ? "取消聆听" : busy ? "取消查询" : "开始说话"
                }
                title={capturing ? "取消聆听" : "开始说话"}
              >
                {capturing || busy ? (
                  <Square size={19} fill="currentColor" />
                ) : (
                  <Mic size={25} />
                )}
              </button>
              <button
                onClick={toggleSound}
                aria-label={sound ? "关闭朗读" : "打开朗读"}
                title={sound ? "关闭朗读" : "打开朗读"}
              >
                {sound ? <Volume2 /> : <VolumeX />}
              </button>
            </div>
            {notice && (
              <p className="notice" role="status">
                {notice}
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
          dismiss={() => setPanel(false)}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
