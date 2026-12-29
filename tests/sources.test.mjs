import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseSource,
  importFiles,
  syncSource,
  disconnectSource,
  getSource,
} from "../src/sources.js";

// The object store and handles are in-memory fixtures. No file picker, host
// directories, microphone or network are touched by these tests.
function fixture(t) {
  let saved;
  const bucket = {
    get() {
      const req = {};
      queueMicrotask(() => {
        req.result = saved;
        req.onsuccess();
      });
      return req;
    },
    put(value) {
      saved = value;
    },
  };
  const db = {
    close() {},
    transaction() {
      const tx = { objectStore: () => bucket };
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete()));
      return tx;
    },
  };
  globalThis.indexedDB = {
    open(name) {
      assert.equal(name, "leo-orbit-source");
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  const root = dir("Reading", []);
  globalThis.window = {
    async showDirectoryPicker(opts) {
      assert.deepEqual(opts, { mode: "read" });
      return root;
    },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.indexedDB;
  });
  return root;
}

const file = (name, text, updated = 123) =>
  new File([text], name, { lastModified: updated });
const entry = (name, text) => ({
  kind: "file",
  name,
  getFile: async () => file(name, text),
});
function dir(name, children) {
  return {
    kind: "directory",
    name,
    children,
    values() {
      return this.children.values();
    },
    async queryPermission(opts) {
      assert.deepEqual(opts, { mode: "read" });
      return "granted";
    },
  };
}

test("目录仅在主动选择后关联。静默刷新不索要权限，续权重新读取，断开清空副本", async (t) => {
  const root = fixture(t);
  assert.equal(await getSource(), null);
  assert.equal(await syncSource(), null);
  root.children = [
    entry("Log.MD", "Project A"),
    dir("nested", [entry("计划.txt", "下周复盘")]),
  ];
  const source = await chooseSource();
  assert.equal(source.name, "Reading");
  assert.equal(source.manual, false);
  assert.equal(source.docs.length, 2);
  assert.ok(source.checked > 0);
  assert.deepEqual(Object.keys(source.docs[0]).sort(), [
    "id",
    "text",
    "title",
    "updated",
  ]);
  assert.equal((await syncSource()).docs[0].id, source.docs[0].id);
  let prompts = 0;
  root.queryPermission = async () => "prompt";
  root.requestPermission = async (opts) => {
    assert.deepEqual(opts, { mode: "read" });
    prompts++;
    return "granted";
  };
  root.children = [entry("Log.md", "Project B")];
  assert.equal((await getSource()).needsPermission, true);
  assert.equal((await syncSource()).needsPermission, true);
  assert.equal(prompts, 0);
  const next = await syncSource(true);
  assert.equal(prompts, 1);
  assert.equal(next.needsPermission, false);
  assert.deepEqual(
    next.docs.map((d) => d.text),
    ["Project B"],
  );
  await disconnectSource();
  assert.equal(await getSource(), null);
  assert.equal(await syncSource(true), null);
  assert.equal(prompts, 1);
});

test("仅收录 UTF-8 文本，过滤隐私文件、缓冲目录、二进制、重复与危险路径", async (t) => {
  const root = fixture(t);
  let reads = 0;
  const probe = {
    kind: "file",
    name: "probe.md",
    getFile: async () => {
      reads++;
      return file("probe.md", "bad");
    },
  };
  root.children = [
    ...[".git", "node_modules", "cache", "__pycache__", "密码", "../other"].map(
      (n) => dir(n, [probe]),
    ),
    ...[
      ".env.txt",
      "password.md",
      "api-key.md",
      "credentials.txt",
      "file.zip",
      "._test.md",
    ].map((name) => ({ ...probe, name })),
    entry("text.txt", "token: dummyvalue"),
    entry("binary.md", "data\0suffix"),
    entry("invalid.txt", Uint8Array.of(255, 255)),
    entry("empty.md", "  "),
    entry("报告.md", "前言\r\n内容"),
    entry("copy.txt", " 前言\n内容 "),
  ];
  const s = await chooseSource();
  assert.equal(reads, 0);
  assert.equal(s.skipped, 17);
  assert.equal(s.docs.length, 1);
  assert.equal(s.docs[0].title, "报告");
  assert.equal(s.docs[0].text, "前言\n内容");
  assert.equal(s.docs[0].updated, 123);
});

test("手动选择只保存一次副本，取消时保留原记录，超过数量和文字上限时明确标记", async (t) => {
  fixture(t);
  const batch = Array.from({ length: 102 }, (_, i) =>
    file(i + ".txt", "内容" + i, i + 1),
  );
  const s = await importFiles(batch);
  assert.equal(s.manual, true);
  assert.equal(s.docs.length, 100);
  assert.equal(s.truncated, true);
  assert.equal(s.docs[0].title, "99");
  assert.deepEqual(await syncSource(true), s);
  await assert.rejects(importFiles([]), { name: "AbortError" });
  assert.deepEqual(await getSource(), s);
  const big = await importFiles([
    file("多.txt", "a".repeat(450000)),
    file("二.md", "二".repeat(120000)),
  ]);
  assert.equal(
    big.docs.reduce((n, d) => n + d.text.length, 0),
    500000,
  );
  assert.equal(big.truncated, true);
});

test("六层目录内递归，断开后延迟的刷新不能恢复副本", async (t) => {
  const root = fixture(t);
  let inner = root;
  for (let i = 0; i < 7; i++) {
    const next = dir("section" + i, []);
    inner.children = [entry(i + ".txt", "level" + i), next];
    inner = next;
  }
  inner.children = [entry("too.txt", "too deep")];
  const s = await chooseSource();
  assert.equal(s.docs.length, 7);
  assert.equal(s.truncated, true);
  let resume, entered;
  const signal = new Promise((r) => (entered = r));
  root.children = [
    {
      kind: "file",
      name: "late.txt",
      getFile: () =>
        new Promise((r) => {
          resume = r;
          entered();
        }),
    },
  ];
  const delayed = syncSource(false);
  await signal;
  await disconnectSource();
  resume(file("late.txt", "delayed"));
  assert.equal(await delayed, null);
  assert.equal(await getSource(), null);
});

test("取消仍在读取的首次批量导入，忽略隐藏目录与包含登录信息的链接", async (t) => {
  fixture(t);
  let resume, entered;
  const ready = new Promise((r) => (entered = r));
  const f = file("pending.txt", "demo");
  f.arrayBuffer = () =>
    new Promise((r) => {
      resume = r;
      entered();
    });
  const pending = importFiles([f]);
  await ready;
  await disconnectSource();
  resume(new TextEncoder().encode("delayed"));
  assert.equal(await pending, null);
  assert.equal(await getSource(), null);
  const hidden = file("record.txt", "test");
  Object.defineProperty(hidden, "webkitRelativePath", {
    value: "Documents/.cache/record.txt",
  });
  const ordinary = file("OK.MD", "about");
  Object.defineProperty(ordinary, "webkitRelativePath", { value: "" });
  const source = await importFiles([
    hidden,
    file("link.txt", "ref https://demo:demo@example.invalid"),
    ordinary,
  ]);
  assert.equal(source.skipped, 2);
  assert.equal(source.docs[0].text, "about");
});
