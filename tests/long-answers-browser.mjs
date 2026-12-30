// Isolated Web Audio with dummy local speech and language engines. Exercise
// the public app's entire rendering, focus, synth queue and cancellation path.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.LEO_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--deny-permission-prompts"],
});
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    reducedMotion: "reduce",
    viewport: { width: 390, height: 844 },
  });
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("request", (r) => {
    if (
      !r.url().startsWith(new URL(base).origin) &&
      !/^(data:|blob:)/.test(r.url())
    )
      failures.push(r.url());
  });
  page.setDefaultTimeout(11000);
  await page.addInitScript(() => {
    window.parts = [];
    window.long =
      "小时候，我以为星空是画在天幕上的。后来才知道，星光已经赶了许多年的路。\n\n".repeat(
        23,
      ) + "最后一段也应该完整显示和朗读。";
    const model = {
      availability: async () => "available",
      create: async () => ({
        async *promptStreaming(q) {
          yield q.includes("第二篇") ? "第二篇。" : "第一篇。";
          yield window.long;
        },
      }),
    };
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: model,
    });
    window.Worker = class {
      postMessage(m) {
        if (m.action === "cancel") return;
        if (m.action === "render") window.parts.push(m.text);
        const data = { id: m.id };
        if (m.action === "render")
          Object.assign(data, {
            samples: new Float32Array(240),
            sampleRate: 24000,
          });
        queueMicrotask(() => this.onmessage({ data }));
      }
      terminate() {}
    };
  });
  await page.goto(base);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const ask = async (q) => {
    await click("键盘输入");
    await page.locator("#meetQ").fill(q);
    await page.locator("#meetQ").press("Enter");
    await page.locator("h1.reading").waitFor();
  };
  await ask("请讲第一篇关于星空的童话");
  await page.waitForFunction(() => parts.at(-1)?.endsWith("朗读。"));
  const answer = await page.locator("h1").textContent();
  assert.equal(answer, "第一篇。" + (await page.evaluate(() => window.long)));
  assert.equal(await page.evaluate(() => parts.join("")), answer);
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [720, 360],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const frame = await page.evaluate(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const h = document.querySelector("h1.reading"),
        control = document.querySelector(".talkControls"),
        question = document.querySelector(".question"),
        mast = document.querySelector(".mast");
      h.scrollTop = 0;
      return {
        voice: control.getBoundingClientRect().bottom <= innerHeight,
        area: h.clientHeight > 38 && h.scrollHeight > h.clientHeight,
        header:
          question.getBoundingClientRect().top >=
          mast.getBoundingClientRect().bottom - 1,
        width:
          h.scrollWidth <= h.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
        tab: h.tabIndex === 0,
      };
    });
    assert(
      Object.values(frame).every(Boolean),
      JSON.stringify({ width, height, ...frame }),
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: process.env.SHOTS + "/leo-long-" + width + ".png",
      });
    await page.locator("h1.reading").focus();
    await page.keyboard.press("End");
    await page.waitForFunction(() => {
      const h = document.querySelector("h1.reading");
      return h.scrollTop + h.clientHeight >= h.scrollHeight - 1;
    });
  }
  await page.evaluate(() => (window.parts = []));
  await ask("请讲第二篇童话");
  await page.waitForFunction(() => parts.length > 1);
  await click("关闭朗读");
  const before = await page.evaluate(() => parts.length);
  await page.waitForTimeout(230);
  assert.equal(await page.evaluate(() => parts.length), before);
  assert(!(await page.evaluate(() => parts.join("").includes("朗读。"))));
  assert.equal(
    await page.locator("h1").textContent(),
    "第二篇。" + (await page.evaluate(() => window.long)),
  );
  assert.deepEqual(failures, []);
  console.log(
    "PASS full answer, mobile and desktop scrolling, keyboard navigation, complete and interrupted playback",
  );
} finally {
  await browser.close();
}
