import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceChat, prepareDevice, deviceStatus } from "../src/deviceChat.js";

function mock(t, languageModel, translator) {
  for (const [name, api] of Object.entries({
    LanguageModel: languageModel,
    Translator: translator,
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: api });
    t.after(() =>
      before
        ? Object.defineProperty(globalThis, name, before)
        : delete globalThis[name],
    );
  }
}

test("浏览器缺少可用模型时不尝试安装，点击下载只准备一个缺少的组件", async (t) => {
  let loaded = 0,
    destroyed = 0;
  mock(t, {
    availability: async () => "downloadable",
    create: async () => {
      loaded++;
      return {
        destroy() {
          destroyed++;
        },
      };
    },
  });
  const state = await deviceStatus();
  assert.equal(state.ready, false);
  assert.equal(await deviceChat({ q: "海水为什么是咸的？" }), null);
  assert.equal(loaded, 0);
  await prepareDevice(state, new AbortController().signal, () => {});
  assert.equal(loaded, 1);
  assert.equal(destroyed, 1);
});
test("仅英文模型可用时使用双向本机翻译，并在请求后释放全部会话", async (t) => {
  const messages = [];
  let released = 0;
  const destroy = () => released++;
  mock(
    t,
    {
      availability: async (opt) =>
        opt.expectedOutputs[0].languages[0] === "zh"
          ? "unavailable"
          : "available",
      create: async (spec) => ({
        destroy,
        prompt: async (q) => {
          messages.push(spec.initialPrompts, q);
          return "Hello!";
        },
      }),
    },
    {
      availability: async () => "available",
      create: async (opt) => ({
        destroy,
        translate: async (s) =>
          opt.targetLanguage === "en" ? "English " + s : "中文回答",
      }),
    },
  );
  const answer = await deviceChat({
    q: "怎么理解",
    history: [
      { q: "你好", answer: "好" },
      { q: "验证码", answer: "123" },
    ],
  });
  assert.equal(answer, "中文回答");
  assert.equal(messages[0].length, 3);
  assert.equal(messages[1], "English 怎么理解");
  assert.equal(released, 3);
});
test("不播报虚构的执行结果，不接收过时回复", async (t) => {
  let msg = "我已经发送了邮件。";
  mock(t, {
    availability: async () => "available",
    create: async () => ({ prompt: async () => msg }),
  });
  assert.equal(await deviceChat({ q: "写邮件" }), null);
  const control = new AbortController();
  msg = new Promise(() => {});
  const req = deviceChat({ q: "第一件事", signal: control.signal });
  control.abort();
  assert.equal(await req, null);
});
