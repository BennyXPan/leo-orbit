import test from "node:test";
import assert from "node:assert/strict";
import { fragments } from "../src/voice.js";
import { recall } from "../src/library.js";
import { respond, generalHistory } from "../src/dialogue.js";
import ask from "../api/ask.js";

const long =
  "这一段用来说明长回答的开头和中间都需要保留。\n\n".repeat(80) +
  "在这里核对最后一个例子。";

test("长回答原样显示和续接，设备返回的段落不截断", async () => {
  const q = "讲一篇关于信任的小故事";
  const result = await respond({ q, deviceChat: async () => long });
  assert.equal(result.answer, long);
  const history = generalHistory([{ ...result, question: q }]);
  assert.equal(history[0].answer, long);
});
test("从本机资料引用完整的长句，包括后半句中的具体进展", () => {
  const sentence =
    "本周进展，" +
    "做过许多比较，".repeat(70) +
    "最终决定把迁移时间提前两个月。";
  const doc = { id: "a", title: "进展", updated: 100, text: sentence };
  const answer = recall("我最近做什么", [doc]);
  assert.equal(answer.answer, sentence);
  assert.equal(answer.evidence.excerpt, sentence);
});
test("合成器按句分块，保留最后一段和完整 Unicode 字符，跳过单独的分隔符", () => {
  const codePoints = "连续的文本和🦉汉字".repeat(240);
  const text = long + codePoints + "句号。";
  const parts = [...fragments(text)];
  assert(parts.length > 20);
  assert.equal(parts.join(""), text);
  assert(parts.every((p) => p.length <= 108 && p.isWellFormed()));
  assert.equal(
    [...fragments("第一段。\n\n---\n\n第二段。")]
      .join("")
      .replace(/[^一二段第]/gu, ""),
    "第一段第二段",
  );
  assert.equal(
    [...fragments("查阅 https://example.test/。这里还有正文。")].join(""),
    "查阅 链接。这里还有正文。",
  );
});
test("在线百科返回对应词条的完整导言，私有问题不发到百科", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    count++;
    assert.equal(url.searchParams.get("exintro"), "1");
    assert(!url.searchParams.has("exchars"));
    return {
      ok: true,
      json: async () => ({
        query: {
          pages: [{ pageid: 1, title: "白桦树", ns: 0, extract: long }],
        },
      }),
    };
  });
  const res = {
    setHeader() {},
    status(n) {
      this.code = n;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  const req = {
    method: "POST",
    headers: {
      origin: "https://bennyxpan.github.io",
      "content-type": "application/json",
    },
    body: { question: "白桦树" },
  };
  await ask(req, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.answer, long);
  assert.equal(new URL(res.body.source).hostname, "zh.wikipedia.org");
  req.body.question = "我上次的私人笔记";
  await ask(req, res);
  assert.equal(res.code, 404);
  assert.equal(count, 1);
});
