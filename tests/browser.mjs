// Actual Web Audio + local worker, with fake input and muted output.
// Run on a clean origin without personal browser profiles.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const url = process.env.LEO_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--mute-audio",
    "--use-fake-device-for-media-stream",
    "--deny-permission-prompts",
  ],
});
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    reducedMotion: "no-preference",
    viewport: { width: 1440, height: 900 },
  });
  const capture = async (name) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(750);
    await page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" });
  };
  const errors = [],
    external = [];
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("error", e.message);
  });
  page.on("request", (req) => {
    if (
      new URL(req.url()).origin !== new URL(url).origin ||
      req.method() !== "GET"
    )
      external.push(req.url());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) console.log("failure", r.status(), r.url());
  });
  await page.addInitScript(() => {
    window.audio = [];
    window.sessions = [];
    window.tracks = [];
    window.swaps = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.audio.push([
        this.buffer.duration,
        this.buffer.sampleRate,
        performance.now(),
      ]);
      return start.apply(this, args);
    };
    window.speechSynthesis.speak = (u) => window.swaps.push(u.text);
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      tone.connect(gain);
      gain.connect(dest);
      tone.start();
      await ctx.resume();
      const stream = dest.stream;
      window.volume = gain.gain;
      const [track] = stream.getAudioTracks();
      const stopTrack = track.stop.bind(track);
      track.stop = () => {
        stopTrack();
        ctx.close();
      };
      window.tracks.push(...stream.getAudioTracks());
      return stream;
    };
    window.SpeechRecognition = class {
      results = [];
      start(track) {
        this.track = track;
        window.sessions.push(this);
        window.current = this;
        this.onstart?.();
      }
      abort() {
        this.closed = true;
      }
      phrase(t) {
        this.onspeechstart?.();
        this.results.push(
          Object.assign([{ transcript: t }], { isFinal: true }),
        );
        this.onresult?.({
          resultIndex: this.results.length - 1,
          results: this.results,
        });
        this.onspeechend?.();
      }
    };
  });
  const click = (label) =>
    page.getByRole("button", { name: label, exact: true }).click();
  const phrase = (text) => page.evaluate((t) => window.current.phrase(t), text);
  const heading = (text) =>
    page.locator("h1").filter({ hasText: text }).waitFor();
  const ask = async (q, a) => {
    await click("键盘输入");
    await page.locator("#meetQ").fill(q);
    await page.locator("#meetQ").press("Enter");
    await heading(a);
  };
  const voice = async (count) =>
    page.waitForFunction((n) => window.audio.length >= n, count, {
      timeout: 95000,
    });
  await page.goto(url, { waitUntil: "networkidle", timeout: 45000 });
  await capture("home");
  assert.equal(await page.evaluate(() => window.sessions.length), 0);
  assert.equal(await page.getByRole("button", { name: "设置称呼" }).count(), 0);
  await click("打开菜单");
  const glint = () =>
    page
      .locator("dialog[open]")
      .evaluate((el) =>
        getComputedStyle(el, "::after").getPropertyValue("--leo-glint"),
      );
  const angle = await glint();
  await page.waitForTimeout(180);
  assert.notEqual(await glint(), angle);
  await capture("menu");
  await click("设置");
  await capture("settings");
  await click("关闭菜单");
  await click("轻触黑洞");
  await page.waitForFunction(() => window.current?.continuous);
  await voice(1);
  await heading("我在听");
  await page.getByText("持续聆听中", { exact: false }).waitFor();
  await page.locator('.leoSignal[data-source="input"] canvas').waitFor();
  const signal = (above) =>
    page.waitForFunction((above) => {
      const el = document.querySelector(".speakNow");
      const gain = Number(
        getComputedStyle(el).getPropertyValue("--signal-gain"),
      );
      return above ? gain > 0.45 : gain < 0.05;
    }, above);
  await signal(false);
  await page.evaluate(() => (volume.value = 0.14));
  await signal(true);
  await capture("listening");
  await page.evaluate(() => (volume.value = 0));
  await signal(false);
  await page.evaluate(() => current.onerror({ error: "no-speech" }));
  await page.waitForFunction(() => sessions.length > 1);
  await page.evaluate(() => current.onend());
  await page.waitForFunction(() => sessions.length > 2);
  assert.equal(await page.evaluate(() => current.track?.readyState), "live");
  await phrase("利奥，");
  await page.waitForTimeout(650);
  await phrase("你是谁？");
  await heading("我是 Leo");
  await voice(2);
  console.log("first answer and sustained session");
  await phrase("黑洞是什么");
  await heading("引力");
  await voice(3);
  await phrase("继续");
  await heading("单向边界");
  await voice(4);
  await phrase("叫我小雨");
  await heading("小雨");
  await voice(5);
  await click("挂断");
  assert.equal(await page.locator(".leoSignal").count(), 0);
  assert.equal(
    await page.evaluate(() => tracks.every((t) => t.readyState === "ended")),
    true,
  );
  assert.deepEqual(await page.evaluate(() => swaps), []);
  console.log(
    "continuous turns with one speaker",
    await page.evaluate(() => audio.map((a) => a[0].toFixed(2))),
  );
  assert.equal(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((r) => r.name.includes("zh11-")),
    ),
    false,
  );
  await ask("我是谁", "你是 小雨");
  await voice(6);
  await voice(7);
  await click("Leo 首页");
  // Exercise the warmed production worker. Sending an isolated name to the
  // player must leave the name sample available for the next mixed sentence.
  await page.waitForFunction(() =>
    performance
      .getEntriesByType("resource")
      .some((r) => r.name.includes("/narrator") && r.name.includes(".js")),
  );
  const english = await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .find((s) =>
        /\/narrator(?:-(?!worker-)[\w-]+)?\.js$/.test(new URL(s).pathname),
      );
    if (!url) throw Error("Voice module not loaded");
    const narrator = await import(url);
    const { samples: name } = await narrator.render("Leo");
    const { samples: greeting } = await narrator.render("你好，Leo");
    const { samples: again } = await narrator.render("LEO");
    return (
      name.length > 2205 &&
      greeting.length > name.length &&
      name.length === again.length &&
      name.every(
        (x, i) =>
          x === again[i] && x === greeting[greeting.length - name.length + i],
      )
    );
  });
  assert(english, "English name missing in repeated or mixed synthesis");
  console.log("PASS English pronunciation across three utterances");
  await click("关闭朗读");
  await click("开始说话");
  await heading("我在听");
  await page.waitForFunction(() => sessions.length > 3);
  await phrase("记住我周五面试");
  await heading("记住了，我周五面试");
  await click("打开菜单");
  assert.equal(
    await page.evaluate(() => tracks.every((t) => t.readyState === "ended")),
    true,
  );
  await click("我的资料");
  await page.getByText("我周五面试", { exact: true }).waitFor();
  await click("关闭菜单");
  await page.reload();
  await heading("小雨");
  await click("关闭朗读");
  await ask("我是谁", "你是 小雨");
  await ask("我的面试在什么时候？", "周五");
  await click("查看资料");
  await click("删除记忆");
  await click("确认删除");
  await page.locator(".memo").waitFor({ state: "detached" });
  await click("返回菜单");
  await click("设置");
  await click("清除称呼");
  await page
    .getByRole("button", { name: "清除称呼" })
    .waitFor({ state: "hidden" });
  await click("关闭菜单");
  await ask("我是谁", "还不知道");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("开始说话");
  await heading("我在听");
  await capture("mobile");
  await click("挂断");
  await click("打开菜单");
  await click("设置");
  await capture("phone-settings");
  await click("返回菜单");
  await page.setViewportSize({ width: 667, height: 320 });
  await page
    .locator(".sheet")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await click("设置");
  assert.equal(await page.locator(".sheet").evaluate((el) => el.scrollTop), 0);
  await click("返回菜单");
  await click("关闭菜单");
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  await guest.goto(url);
  await guest.getByRole("button", { name: "键盘输入" }).click();
  await guest.locator("#meetQ").fill("我是谁？");
  await guest.locator("#meetQ").press("Enter");
  await guest.locator("h1").filter({ hasText: "还不知道" }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(
    external.filter((x) => !x.startsWith("blob:") && !x.startsWith("data:")),
    [],
  );
  console.log(
    "PASS mute, settings, local memory, hangup, isolation and privacy",
  );
} finally {
  await browser.close();
}
