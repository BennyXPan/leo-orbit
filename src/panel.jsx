import React, { useRef, useState, useEffect, useLayoutEffect } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Play,
  Square,
  X,
  Trash2,
  FolderSync,
  Monitor,
  Library,
  ListChecks,
  MessagesSquare,
  History,
  SlidersHorizontal,
  AudioLines,
  RefreshCw,
  FolderOpen,
  FileText,
  Mic,
  Check,
} from "lucide-react";
import {
  chooseSource,
  importFiles,
  syncSource,
  disconnectSource,
} from "./sources";
import { excerpts } from "./library";
import { nameOK } from "./answers";
import { clean } from "./vault";
import { deviceStatus, prepareDevice } from "./deviceChat";
import { MAC_APP } from "./macLink";
import "./panel.css";

function DeviceModels() {
  const [profile, setProfile] = useState(null);
  const [progress, report] = useState(null);
  const [message, tell] = useState("");
  const task = useRef(null);
  useEffect(() => {
    let mounted = true;
    deviceStatus().then((p) => {
      if (mounted) setProfile(p);
    });
    return () => {
      mounted = false;
      task.current?.abort();
    };
  }, []);
  if (!profile) return null;
  async function install() {
    const { signal } = (task.current = new AbortController());
    tell("");
    report(0);
    try {
      await prepareDevice(profile, signal, report);
      const fresh = await deviceStatus();
      if (!signal.aborted) {
        setProfile(fresh);
        if (fresh && !fresh.ready) tell("继续下载剩余语言包，完成后自动启用。");
      }
    } catch {
      if (!signal.aborted) tell("下载未完成。可以稍后重试，基础对话仍可用。");
    } finally {
      if (!signal.aborted) report(null);
    }
  }
  const next = profile.states.findIndex((s) => s !== "available");
  return (
    <section className="prefsGroup">
      <h3>设备端对话</h3>
      <div className="voiceChoice">
        <div aria-live="polite">
          <strong>
            {profile.ready
              ? "本机模型已就绪"
              : next === 0
                ? "浏览器模型"
                : "中英翻译包"}
          </strong>
          <small>
            {profile.ready
              ? profile.language === "zh"
                ? "直接用中文对话"
                : "在本机翻译并回答"
              : progress === null
                ? "可选下载，建议使用无线网络。模型可能占用数 GB。"
                : "正在下载 " + progress + "%"}
          </small>
        </div>
        {!profile.ready &&
          (progress === null ? (
            <button onClick={install}>下载</button>
          ) : (
            <button
              onClick={() => {
                task.current?.abort();
                report(null);
                tell("已停止等待下载。");
              }}
            >
              取消
            </button>
          ))}
      </div>
      {message && !profile.ready && <small role="status">{message}</small>}
    </section>
  );
}

const headings = {
  menu: "Leo",
  mac: "我的 Mac",
  history: "对话记录",
  notes: "我的资料",
  source: "连接本机资料",
  time: "记忆时间线",
  plan: "计划与练习",
  settings: "设置",
  doc: "资料原文",
};
const asDate = (ms) =>
  new Date(ms).toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
const label = "嗨，我是 Leo，今天想聊点什么？";
function Group({ value, options, change, label }) {
  return (
    <section className="prefsGroup">
      <h3>{label}</h3>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([key, caption]) => (
          <button
            key={key}
            aria-pressed={key === value}
            onClick={() => change(key)}
          >
            {caption}
          </button>
        ))}
      </div>
    </section>
  );
}
function MacConnect({ mac, view, dismiss }) {
  const connected = view.state === "connected";
  const pending = view.state === "pending";
  return (
    <section className="macConnect">
      <div role="status" className="sourceBox">
        <Monitor aria-hidden="true" />
        <div>
          <strong>
            {connected
              ? "已连接个人空间"
              : pending
                ? "等待 Mac 授权"
                : view.state === "intro"
                  ? "在这台 Mac 上使用"
                  : "未连接"}
          </strong>
          <small>
            {view.message ||
              (connected
                ? "关闭授权窗口会断开连接。"
                : pending
                  ? "在新窗口确认连接，并让它保持打开。"
                  : "先在本机启动 Leo，再连接个人空间。")}
          </small>
        </div>
      </div>
      <p>
        提问会交给这台 Mac
        处理。个人回答只在当前页面显示和朗读，不加入公开版记录。浏览器语音识别可能联网。
      </p>
      {connected ? (
        <button className="connect" onClick={dismiss}>
          继续对话
        </button>
      ) : pending ? (
        <button className="connect" onClick={mac.disconnect}>
          取消连接
        </button>
      ) : (
        <button className="connect" onClick={mac.connect}>
          {view.state === "intro" ? "连接我的 Mac" : "重新连接"}
        </button>
      )}
      {connected && <button onClick={mac.disconnect}>断开连接</button>}
      <button onClick={mac.toPublic}>返回公开模式</button>
      {!connected && (
        <a
          className="directMac"
          target="_blank"
          rel="noopener noreferrer"
          href={MAC_APP}
        >
          直接打开本机版 <ArrowRight aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

export default function Panel({
  mac,
  macView,
  initial,
  notes,
  mutate,
  dismiss,
  storageError,
  section,
  voice,
  pause,
  setDelay,
  pace,
  setPace,
  notice,
  history,
  restore,
  clear,
  source,
  sourceChange,
  launch,
  activeEvidence,
}) {
  const dialog = useRef(null),
    sheet = useRef(null),
    fileInput = useRef(null);
  const [page, to] = useState(section),
    [draft, setDraft] = useState(initial),
    [search, setSearch] = useState(""),
    [deleting, willDelete] = useState(null),
    [error, fail] = useState(""),
    [progress, working] = useState(false),
    [current, focus] = useState(null),
    [from, back] = useState("notes");
  const docs = source?.docs || [];
  const canLink = typeof window.showDirectoryPicker === "function";
  const doc = docs.find((d) => d.id === (current || activeEvidence?.id));
  const queue = [...docs, ...notes].sort((a, b) => b.updated - a.updated);
  const preview = voice.phase !== "idle";
  const audition = () => (preview ? voice.hush() : voice.speak(label));
  const change = (p) => {
    voice.hush();
    fail("");
    willDelete(null);
    setSearch("");
    to(p);
  };
  const openDoc = (row) => {
    focus(row.id);
    back(page);
    change("doc");
  };
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    sheet.current.scrollTop = 0;
    sheet.current
      .querySelector("header button:last-child")
      ?.focus({ preventScroll: true });
  }, [page]);
  async function saveName(e) {
    e.preventDefault();
    const name = draft.trim();
    if (name && !nameOK(name)) return fail("请输入不超过 20 个字的称呼。");
    try {
      await mutate({ id: "name", value: name });
      dismiss();
    } catch {
      fail("未能保存称呼，请检查浏览器存储权限。");
    }
  }
  async function manage(op) {
    if (progress) return;
    fail("");
    working(true);
    try {
      await sourceChange(op);
      willDelete(null);
    } catch (e) {
      if (e.name !== "AbortError")
        fail(
          e.name === "NotAllowedError"
            ? "未获得读取权限，请重新连接。"
            : e.message?.length < 70 && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : "暂时读不到资料，请检查文件夹权限。",
        );
    } finally {
      working(false);
    }
  }
  const items = queue.filter((n) =>
    clean((n.title || "") + n.text).includes(clean(search)),
  );
  const plan = page === "plan" ? excerpts(queue, "", true).slice(0, 6) : [];
  const timeline =
    page === "time"
      ? [...queue, ...history.map((t) => ({ ...t, text: t.question }))].sort(
          (a, b) => b.updated - a.updated,
        )
      : [];
  const jump = (id, Icon, detail) => (
    <button
      className="panelRow"
      aria-label={headings[id]}
      onClick={() => change(id)}
    >
      <Icon />
      {headings[id]}
      {detail != null && <small>{detail}</small>}
      <ChevronRight />
    </button>
  );
  const connectMac = (
    <button
      className="panelRow"
      onClick={mac.connect}
      aria-label="连接我的 Mac"
    >
      <Monitor aria-hidden="true" />
      连接我的 Mac
      <ChevronRight aria-hidden="true" />
    </button>
  );
  const link = () => {
    if (canLink) return manage(chooseSource);
    fileInput.current.click();
  };
  return (
    <dialog
      className={"memory pane-" + page}
      aria-labelledby="memTitle"
      ref={dialog}
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
    >
      <div className="sheet" ref={sheet}>
        <header>
          {page !== "menu" && page !== "mac" && (
            <button
              aria-label="返回菜单"
              onClick={() => change(page === "doc" ? from : "menu")}
            >
              <ArrowLeft />
            </button>
          )}
          <h2 id="memTitle">
            {page === "menu" && <img src="./leo.svg" width="34" alt="" />}
            {headings[page]}
          </h2>
          <button aria-label="关闭菜单" onClick={dismiss}>
            <X />
          </button>
        </header>
        {page === "mac" && (
          <MacConnect mac={mac} view={macView} dismiss={dismiss} />
        )}
        {page === "menu" && (
          <>
            <div className="microActions">
              <button
                onClick={() =>
                  launch(docs.length ? "我最近在做什么？" : "黑洞是什么？")
                }
              >
                <Play />
                试问一句
                <small>{docs.length ? "回顾最近进展" : "黑洞是什么？"}</small>
              </button>
              <button onClick={() => launch()}>
                <Mic />
                开始对话<small>连续聆听</small>
              </button>
            </div>
            <nav className="choices">
              {connectMac}
              {jump("time", History)}
              {jump("history", MessagesSquare, history.length || null)}
              {jump(
                "source",
                FolderSync,
                source
                  ? source.needsPermission
                    ? "待授权"
                    : source.manual
                      ? "已导入"
                      : "已连接"
                  : null,
              )}
              {jump("notes", Library, queue.length || null)}
              {jump("plan", ListChecks)}
              {jump("settings", SlidersHorizontal)}
            </nav>
          </>
        )}
        {page === "source" && (
          <div className="dataView">
            <div className="sourceBox">
              <FolderOpen size={26} />
              <div>
                <h3>
                  {source
                    ? source.name
                    : canLink
                      ? "选择一个项目文件夹"
                      : "从设备选择文件"}
                </h3>
                <p>
                  {source
                    ? source.docs.length +
                      " 份文档" +
                      (source.needsPermission
                        ? " · 需重新授权"
                        : source.manual
                          ? " · 一次性导入"
                          : " · 自动更新")
                    : "支持 TXT 和 Markdown"}
                </p>
              </div>
            </div>
            <p>
              {canLink
                ? "首次选择时允许读取。在页面打开且权限有效时，Leo 每分钟检查一次文件变化。"
                : "当前浏览器支持一次性导入。用桌面版 Chrome 或 Edge 可连接文件夹并自动更新。"}
            </p>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept=".md,.txt"
              multiple
              aria-label="选择本机文件"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = "";
                if (files.length) manage(() => importFiles(files));
              }}
            />
            {!source ? (
              <button className="connect" disabled={progress} onClick={link}>
                <FolderSync />
                {canLink ? "连接文件夹" : "选择文件"}
              </button>
            ) : (
              <>
                {!source.manual && (
                  <button
                    className="connect"
                    disabled={progress}
                    onClick={() => manage(() => syncSource(true))}
                  >
                    <RefreshCw />
                    {source.needsPermission ? "恢复授权" : "立即同步"}
                  </button>
                )}
                {source.checked && (
                  <p>
                    上次更新于{" "}
                    {new Date(source.checked).toLocaleString("zh-CN")}
                  </p>
                )}
                {source.skipped > 0 && (
                  <p>
                    已跳过 {source.skipped} 项不支持或可能含敏感信息的内容。
                  </p>
                )}
                {source.truncated && (
                  <p>已达到读取上限，请选择更小的文件夹。</p>
                )}
                {jump("notes", Library)}
                {deleting === "folder" ? (
                  <div className="confirmBox">
                    <p>将移除浏览器中的资料副本，原文件保留。</p>
                    <button onClick={() => willDelete(null)}>取消</button>
                    <button
                      disabled={progress}
                      onClick={() =>
                        manage(async () => {
                          await disconnectSource();
                          return null;
                        })
                      }
                    >
                      确认移除
                    </button>
                  </div>
                ) : (
                  <button
                    className="dangerLink"
                    disabled={progress}
                    onClick={() => willDelete("folder")}
                  >
                    {source.manual ? "移除副本" : "断开并移除副本"}
                  </button>
                )}
              </>
            )}
            {progress && <p role="status">正在读取本机资料…</p>}
            <footer>
              只读，资料保存在此浏览器。建议选择专用目录，避开证件、密码和私人聊天原件。最多
              100 个文件，共 50 万字。
            </footer>
          </div>
        )}
        {page === "notes" && (
          <>
            {queue.length > 0 ? (
              <input
                className="findNote"
                type="search"
                placeholder="搜索资料"
                aria-label="搜索资料"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            ) : (
              <p>连接资料后，你可以直接问「我最近在做什么？」</p>
            )}
            <div className="dataList">
              {items.map((n) =>
                n.title ? (
                  <button
                    key={n.id}
                    className="fileCard"
                    onClick={() => openDoc(n)}
                  >
                    <FileText />
                    <span>
                      <strong>{n.title}</strong>
                      <small>{asDate(n.updated)}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ) : (
                  <div className="memo" key={n.id}>
                    <p>{n.text}</p>
                    {deleting === n.id ? (
                      <div className="confirmBox">
                        <button onClick={() => willDelete(null)}>取消</button>
                        <button
                          aria-label="确认删除"
                          onClick={async () => {
                            try {
                              await mutate({ id: n.id, value: "" });
                              willDelete(null);
                            } catch {
                              fail("删除失败，请重试。");
                            }
                          }}
                        >
                          删除
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => willDelete(n.id)}
                        aria-label="删除记忆"
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                ),
              )}
            </div>
            {queue.length > 0 && !items.length && <p>没有匹配的记录。</p>}
            {jump("source", FolderSync)}
          </>
        )}
        {page === "doc" && (
          <>
            {doc ? (
              <>
                <h3>{doc.title}</h3>
                {activeEvidence?.id === doc.id && (
                  <blockquote>{activeEvidence.excerpt}</blockquote>
                )}
                <article>{doc.text}</article>
              </>
            ) : (
              <p>这份资料已移除。</p>
            )}
          </>
        )}
        {page === "history" && (
          <>
            {!history.length && (
              <p>最近的提问和回答会显示在这里，刷新后清空。</p>
            )}
            <div className="dataList">
              {history.map((row, i) => (
                <button key={i} className="turn" onClick={() => restore(row)}>
                  <strong>{row.question}</strong>
                  <span>{row.answer}</span>
                </button>
              ))}
            </div>
            {!!history.length && (
              <button className="dangerLink" onClick={clear}>
                <Trash2 />
                清空对话
              </button>
            )}
          </>
        )}
        {page === "time" && (
          <>
            {!timeline.length && (
              <p>接入文件或开始对话后，在这里按日期回看。</p>
            )}
            <div className="chronicle">
              {timeline.map((row, i) => (
                <React.Fragment key={i}>
                  {(!i ||
                    asDate(row.updated) !==
                      asDate(timeline[i - 1].updated)) && (
                    <time>{asDate(row.updated)}</time>
                  )}
                  <button
                    className="turn"
                    onClick={() =>
                      row.question
                        ? restore(row)
                        : row.title
                          ? openDoc(row)
                          : change("notes")
                    }
                  >
                    <strong>{row.title || row.question || "对话记忆"}</strong>
                    <span>{row.answer || row.text.slice(0, 110)}</span>
                  </button>
                </React.Fragment>
              ))}
            </div>
            {!timeline.length && jump("source", FolderSync)}
          </>
        )}
        {page === "plan" && (
          <>
            <h3>近期计划</h3>
            {!plan.length ? (
              <p>从资料中找到的计划、待办和下一步会显示在这里。</p>
            ) : (
              <div className="dataList">
                {plan.map((n, i) => (
                  <button
                    className="turn"
                    key={i}
                    onClick={() => (n.title ? openDoc(n) : change("notes"))}
                  >
                    <strong>{n.text}</strong>
                    <span>{n.title || "对话记忆"}</span>
                  </button>
                ))}
              </div>
            )}
            <h3>面试练习</h3>
            {["练习面试", "面试官会怎么追问？", "什么是 A/B 测试？"].map(
              (q) => (
                <button className="panelRow" key={q} onClick={() => launch(q)}>
                  {q}
                  <ArrowRight />
                </button>
              ),
            )}
          </>
        )}
        {page === "settings" && (
          <>
            <section className="prefsGroup">
              <h3>朗读声音</h3>
              <div className="voiceChoice">
                <AudioLines />
                <div>
                  <strong>Leo</strong>
                  <small>轻柔女声 · 普通话</small>
                </div>
                <button onClick={audition}>
                  {preview ? <Square /> : <Play />}
                  {preview ? "停止" : "试听"}
                </button>
              </div>
            </section>
            <Group
              label="语速"
              value={pace}
              change={setPace}
              options={[
                [0.94, "舒缓"],
                [1, "自然"],
                [1.08, "轻快"],
              ]}
            />
            <Group
              label="停顿多久再回答"
              value={pause}
              change={setDelay}
              options={[
                [1, "自然停顿"],
                [1.55, "多等一会"],
                [2.2, "慢慢说"],
              ]}
            />
            {connectMac}
            <DeviceModels />
            <form onSubmit={saveName}>
              <label htmlFor="nickname">我的称呼</label>
              <div className="nickLine">
                <input
                  id="nickname"
                  autoComplete="off"
                  maxLength={20}
                  placeholder="可选"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button type="submit">
                  <Check />
                  保存
                </button>
              </div>
              {initial && (
                <button
                  type="button"
                  className="dangerLink"
                  onClick={() =>
                    mutate({ id: "name", value: "" })
                      .then(() => setDraft(""))
                      .catch(() => fail("更新失败，请重试。"))
                  }
                >
                  清除称呼
                </button>
              )}
            </form>
            <footer>
              新句子由浏览器在本机合成，首次需要下载约 93
              MB。语音识别可能联网。只有点击「查百科」才会将问题发送到百科服务。
            </footer>
          </>
        )}
        {(error || storageError || notice) && (
          <p role="status">{error || storageError || notice}</p>
        )}
      </div>
    </dialog>
  );
}
