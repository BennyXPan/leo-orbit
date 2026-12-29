// A real Web Audio graph with muted output. Only the recognizer is simulated.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const url = process.env.LEO_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--mute-audio",
    "--deny-permission-prompts",
    "--use-fake-device-for-media-stream",
  ],
});
try {
  const errors = [],
    external = [];
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1280, height: 780 },
  });
  page.setDefaultTimeout(12500);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin || r.method() !== "GET")
      external.push(r.url());
  });
  await page.addInitScript(() => {
    window.clips = [];
    window.started = 0;
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.clips.push({
        duration: this.buffer.duration,
        at: performance.now(),
      });
      return play.apply(this, args);
    };
    window.SpeechRecognition = class {
      start() {
        window.started++;
        setTimeout(() => this.onspeechstart?.(), 120);
        setTimeout(
          () =>
            this.onresult?.({
              results: [
                Object.assign(
                  [{ transcript: window.transcript || "利奥，你是谁？" }],
                  { isFinal: true },
                ),
              ],
            }),
          420,
        );
      }
      abort() {}
    };
  });
  const click = (label) =>
    page.getByRole("button", { name: label, exact: true }).click();
  const expectHeading = async (text) =>
    page.locator("h1").filter({ hasText: text }).waitFor();
  async function ask(q, reply) {
    await click("键盘输入");
    await page.locator("#meetQ").fill(q);
    await page.locator("#meetQ").press("Enter");
    await expectHeading(reply);
  }
  await page.goto(url, { waitUntil: "networkidle", timeout: 40000 });
  assert.equal(await page.evaluate(() => window.started), 0);
  await click("轻触黑洞");
  await expectHeading("我在听");
  await expectHeading("我是 Leo");
  await page.waitForFunction(() => window.clips.length >= 2);
  await ask("我是谁", "我还不知道");
  await page.waitForFunction(() => window.clips.length >= 3);
  await ask("黑洞是什么", "引力");
  await page.waitForFunction(() => window.clips.length >= 4);
  await page.evaluate(() => {
    window.transcript = "继续";
  });
  await click("开始说话");
  await expectHeading("单向边界");
  await page.waitForFunction(() => window.clips.length >= 6);
  console.log(
    "Web Audio (seconds)",
    await page.evaluate(() => window.clips.map((x) => x.duration.toFixed(2))),
  );
  await click("关闭朗读");
  await click("开始说话");
  await expectHeading("我在听");
  await click("取消聆听");
  await ask("叫我小雨", "小雨");
  await ask("记住我周五面试", "记住了，我周五面试");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectHeading("小雨");
  await click("关闭朗读");
  await ask("我是谁", "你是 小雨");
  await ask("我的面试在什么时候？", "周五");
  await click("查看记忆");
  await click("删除记忆");
  await click("确认删除");
  await page.locator("li").waitFor({ state: "detached" });
  await click("清除称呼");
  await ask("我是谁", "还不知道");
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  await guest.goto(url);
  await guest.getByRole("button", { name: "键盘输入" }).click();
  assert.equal(
    await guest
      .locator("#meetQ")
      .evaluate((el) => el === document.activeElement),
    true,
  );
  await guest.locator("#meetQ").fill("我是谁？");
  await guest.locator("#meetQ").press("Enter");
  await guest.locator("h1").filter({ hasText: "还不知道" }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "Passed voice, interruption, local memory, keyboard and mobile checks.",
  );
} finally {
  await browser.close();
}
