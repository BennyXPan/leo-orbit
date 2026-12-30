import { test } from "node:test";
import assert from "node:assert/strict";
import { createMacLink, macEntry, MAC_ORIGIN } from "../src/macLink.js";

function fixture(t, { blocked = false, entry = "" } = {}) {
  const location = { href: "https://example.org/leo-orbit/" + entry };
  const opened = [],
    sent = [],
    transitions = [];
  const popup = {
    closed: false,
    close() {
      this.closed = true;
    },
  };
  const port = {
    postMessage(data) {
      sent.push(data);
    },
    close() {
      this.closed = true;
    },
  };
  const listeners = new Set();
  const host = {
    location,
    history: {
      replaceState(_, __, url) {
        location.href = url.href;
      },
    },
    open(...args) {
      opened.push(args);
      return blocked ? null : popup;
    },
    addEventListener(name, fn) {
      assert.equal(name, "message");
      listeners.add(fn);
    },
    removeEventListener(name, fn) {
      listeners.delete(fn);
    },
  };
  const link = createMacLink((view) => transitions.push(view), host);
  t.after(() => link.release());
  function receive(data) {
    port.onmessage?.({ data });
  }
  function accept(extra = {}) {
    for (const f of listeners)
      f({
        origin: MAC_ORIGIN,
        source: popup,
        data: { type: "leo:connected" },
        ports: [port],
        ...extra,
      });
  }
  return {
    link,
    popup,
    port,
    host,
    opened,
    sent,
    transitions,
    accept,
    receive,
  };
}

test("no localhost probe or accepting an unsolicited port, even with ?mac=1", async (t) => {
  const { link, opened, host, accept } = fixture(t, {
    entry: "?lang=zh&mac=1#top",
  });
  accept();
  assert.equal(link.state, "intro");
  assert.deepEqual(opened, []);
  await assert.rejects(link.ask("私密"), /已断开/);
  link.toPublic();
  assert.equal(
    host.location.href,
    "https://example.org/leo-orbit/?lang=zh#top",
  );
  link.connect();
  assert.equal(macEntry(host), true);
  assert.equal(opened[0][0], MAC_ORIGIN + "/leo-connect");
  assert.equal(opened[0][1], "_blank");
  assert.match(opened[0][2], /^popup/);
  for (const invalid of [
    { source: {} },
    { origin: "http://localhost:8832" },
    { origin: MAC_ORIGIN + ".example.org" },
    { data: { type: "connected" } },
    { ports: [] },
  ]) {
    accept(invalid);
    assert.equal(link.state, "pending");
  }
  accept();
  assert.equal(link.state, "connected");
});

test("port only sends the question, ignores commands, stale answers and unknown fields", async (t) => {
  const { link, accept, sent, receive } = fixture(t);
  link.connect();
  accept();
  const q = "记住明天的安排",
    result = link.ask(q);
  assert.deepEqual(sent, [{ type: "ask", q, id: 1 }]);
  receive({ type: "answer", id: 0, answer: "旧答复" });
  receive({ type: "action", id: 1, action: "search" });
  receive({ type: "answer", id: 1, answer: 42 });
  const answer = "长回答。".repeat(1000);
  receive({
    type: "answer",
    id: 1,
    answer,
    title: "笔记",
    mode: "local",
    change: { id: "name", value: "非法" },
    source: "https://example.org",
    action: "search",
  });
  assert.deepEqual(await result, { answer, title: "笔记" });
  const failure = link.ask("本机发生错误");
  receive({ type: "error", id: 2, message: "暂时离线" });
  await assert.rejects(failure, /暂时离线/);
  assert.equal(sent.length, 2);
});

test("abort, reset and disconnect all cancel pending private requests; late results have no effect", async (t) => {
  const { link, accept, sent, receive, popup, port, host } = fixture(t);
  link.connect();
  accept();
  const controller = new AbortController();
  const one = link.ask("一", controller.signal);
  controller.abort();
  await assert.rejects(one, { name: "AbortError" });
  const two = link.ask("二");
  link.reset();
  await assert.rejects(two, { name: "AbortError" });
  const three = link.ask("三");
  receive({ type: "answer", id: 2, answer: "迟到" });
  link.disconnect();
  await assert.rejects(three, { name: "AbortError" });
  assert.deepEqual(sent, [
    { type: "ask", id: 1, q: "一" },
    { type: "cancel", id: 1 },
    { type: "ask", id: 2, q: "二" },
    { type: "cancel", id: 2 },
    { type: "reset" },
    { type: "ask", id: 3, q: "三" },
    { type: "cancel", id: 3 },
    { type: "disconnect" },
  ]);
  assert(popup.closed && port.closed);
  assert.equal(link.state, "disconnected");
  assert.equal(macEntry(host), true);
  await assert.rejects(link.ask("不能发送"), /已断开/);
  assert.equal(sent.length, 8);
  link.toPublic();
  assert.equal(macEntry(host), false);
});

test("blocked popup, closed window and revoked port remain locked", async (t) => {
  const blocked = fixture(t, { blocked: true });
  blocked.link.connect();
  assert.equal(blocked.link.state, "disconnected");
  assert.match(blocked.transitions.at(-1).message, /弹窗/);
  const closed = fixture(t);
  closed.link.connect();
  closed.accept();
  closed.popup.closed = true;
  await assert.rejects(closed.link.ask("不能发送"), /已断开/);
  assert.equal(closed.link.state, "disconnected");
  const revoked = fixture(t);
  revoked.link.connect();
  revoked.accept();
  const pending = revoked.link.ask("我的记录");
  revoked.receive({ type: "disconnect" });
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(revoked.link.state, "disconnected");
});
