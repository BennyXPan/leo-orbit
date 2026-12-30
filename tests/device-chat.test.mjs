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

test("长回答可分段生成，模型容量不足仅移除旧问答，不裁切当前输出", async (t) => {
  const paragraphs = [
    "开头。",
    "这一段很长，".repeat(150),
    "\n\n最后一个例子。",
  ];
  let attempts = 0;
  mock(t, {
    availability: async () => "available",
    create: async ({ initialPrompts }) => {
      attempts++;
      assert.doesNotMatch(initialPrompts[0].content, /只输出一两句|under 35/);
      if (initialPrompts.length > 1)
        throw new DOMException("context full", "QuotaExceededError");
      return {
        async *promptStreaming() {
          yield* paragraphs;
        },
      };
    },
  });
  assert.equal(
    await deviceChat({
      q: "给个详细解释",
      history: [{ q: "问题", answer: "较长的历史".repeat(100) }],
    }),
    paragraphs.join(""),
  );
  assert.equal(attempts, 2);
});
test("翻译器只接受短片段时，按实际容量拆分并合并所有输出", async (t) => {
  const long = "longexample".repeat(130) + "ending";
  mock(
    t,
    {
      availability: async ({ expectedOutputs }) =>
        expectedOutputs[0].languages[0] === "zh" ? "unavailable" : "available",
      create: async () => ({ prompt: async () => long }),
    },
    {
      availability: async () => "available",
      create: async ({ targetLanguage }) => ({
        translate: async (s) => {
          if (s.length > 60)
            throw new DOMException("too long", "QuotaExceededError");
          return targetLanguage === "en" ? "prompt" : s.replaceAll("e", "译");
        },
      }),
    },
  );
  assert.equal(
    await deviceChat({ q: "请展开说明" }),
    long.replaceAll("e", "译"),
  );
});
