// Real, isolated cross-origin popup + MessageChannel. Intercept all network
// destinations outside this build, including the loopback consent page.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { MAC_ORIGIN } from "../src/macLink.js";
const base = process.env.LEO_URL || "http://127.0.0.1:4173/";
const origin = new URL(base).origin;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--deny-permission-prompts"],
});
const context = await browser.newContext({
  locale: "zh-CN",
  reducedMotion: "reduce",
  viewport: { width: 390, height: 844 },
});
const issues = [];
let consentCount = 0;
const consent = `<button id="pair">Confirm</button>
<script>
  window.log=[];
  document.querySelector("#pair").onclick=()=>{
    const {port1,port2}=new MessageChannel();
    window.channel=port1;
    port1.onmessage=({data:d})=>{
      log.push(d);
      if(d.type!=="ask"||d.q.includes("等待"))return;
      if(d.q.includes("错误"))port1.postMessage({type:"error",id:d.id,message:"模拟本机错误"});
      else port1.postMessage({type:"answer",id:d.id,answer:"模拟个人答复",title:"本机纪要",mode:"local",change:{id:"name",value:"不应写入"},action:"search",followup:"不可执行",source:"https://zh.wikipedia.org/wiki/Fake"});
    };
    window.opener.postMessage({type:"leo:connected"},${JSON.stringify(origin)},[port2]);
  };
</script>`;
await context.route("**/*", (route) => {
  const r = route.request(),
    url = new URL(r.url());
  if (url.origin === origin && r.method() === "GET") return route.continue();
  if (
    url.href === MAC_ORIGIN + "/leo-connect" &&
    r.isNavigationRequest() &&
    r.method() === "GET"
  ) {
    consentCount++;
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: consent,
    });
  }
  issues.push([r.method(), r.url()]);
  return route.abort();
});
const page = await context.newPage();
try {
  page.on("pageerror", (err) => issues.push(err.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    window.activity = [];
    for (const key of ["add", "put", "delete", "clear"]) {
      const original = IDBObjectStore.prototype[key];
      IDBObjectStore.prototype[key] = function (...args) {
        window.activity.push(["db", key, ...args]);
        return original.apply(this, args);
      };
    }
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async () => {
          window.activity.push(["device"]);
          throw new Error("unexpected");
        },
      },
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          window.activity.push(["mic"]);
          throw new Error("unexpected");
        },
      },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const ask = async (q, expected) => {
    await click("键盘输入");
    await page.locator("#meetQ").fill(q);
    await page.locator("#meetQ").press("Enter");
    if (expected)
      await page.locator("h1").filter({ hasText: expected }).waitFor();
  };
  const open = async (name) => {
    const event = page.waitForEvent("popup");
    await click(name);
    const popup = await event;
    await page.getByText("等待 Mac 授权", { exact: true }).waitFor();
    await popup.click("#pair");
    await page.getByText("Mac 个人模式", { exact: true }).waitFor();
    return popup;
  };
  await page.goto(base);
  await click("关闭朗读");
  await ask("什么是黑洞", "引力");
  await click("打开菜单");
  assert.equal(consentCount, 0);
  const popup = await open("连接我的 Mac");
  assert.equal(consentCount, 1);
  assert.equal(new URL(page.url()).searchParams.get("mac"), "1");
  await ask("记住我的私密测试计划", "模拟个人答复");
  assert.equal(await page.locator(".macOrigin").innerText(), "出自 · 本机纪要");
  assert.equal(await page.locator(".nextQuery,.sub a").count(), 0);
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/leo-private.png" });
  await click("结束对话");
  await ask("等待私人查询", "正在想");
  await click("取消查询");
  await popup.waitForFunction(() => log.at(-1)?.type === "cancel");
  assert.deepEqual(await popup.evaluate(() => window.log), [
    { type: "ask", id: 1, q: "记住我的私密测试计划" },
    { type: "reset" },
    { type: "ask", id: 2, q: "等待私人查询" },
    { type: "cancel", id: 2 },
  ]);
  await ask("私人问题错误");
  await page.getByText("模拟本机错误", { exact: true }).waitFor();
  await ask("什么是黑洞", "模拟个人答复");
  await click("打开菜单");
  assert.equal(await button("对话记录").count(), 0);
  await click("继续对话");
  await click("键盘输入");
  await page.locator("#meetQ").fill("私密草稿");
  await popup.close();
  await button("重新连接").waitFor();
  if (process.env.SHOTS)
    await page.screenshot({
      path: process.env.SHOTS + "/leo-disconnected.png",
    });
  assert.doesNotMatch(
    await page.locator("body").textContent(),
    /私密|模拟|纪要/,
  );
  assert.equal(await page.locator("#meetQ").count(), 0);
  for (const task of [
    "键盘输入",
    "开始说话",
    "轻触黑洞",
    "打开菜单",
    "Space",
    "Enter",
    "/",
  ]) {
    await click("关闭菜单");
    if (["Space", "Enter", "/"].includes(task)) {
      await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press(task);
    } else await click(task);
    await button("重新连接").waitFor();
    assert.equal(await page.locator("#meetQ").count(), 0);
  }
  const second = await open("重新连接");
  await ask("等待第二次查询", "正在想");
  await second.evaluate(() => channel.postMessage({ type: "disconnect" }));
  await button("重新连接").waitFor();
  assert.deepEqual(await page.evaluate(() => activity), []);
  await click("返回公开模式");
  assert.equal(new URL(page.url()).searchParams.get("mac"), null);
  await ask("我是谁", "还不知道");
  await click("打开菜单");
  await click("对话记录");
  assert.match(await page.locator("dialog").innerText(), /黑洞/);
  assert.doesNotMatch(
    await page.locator("dialog").innerText(),
    /私密|模拟|私人/,
  );
  const macPage = new URL(base);
  macPage.searchParams.set("mac", "1");
  await page.goto(macPage.href);
  await button("连接我的 Mac").waitFor();
  assert.equal(consentCount, 2);
  const third = await open("连接我的 Mac");
  // Inject only synthetic utterances into the live microphone controls. The
  // reply and any subsequent draft must disappear when access is revoked.
  await click("关闭朗读");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });
    window.SpeechRecognition = class {
      start() {
        window.recognition = this;
        this.onstart?.();
      }
      abort() {
        this.stopped = true;
      }
      say(transcript) {
        this.onspeechstart?.();
        this.onresult?.({
          resultIndex: 0,
          results: [Object.assign([{ transcript }], { isFinal: true })],
        });
        this.onspeechend?.();
      }
    };
  });
  await click("开始说话");
  await page.waitForFunction(() => !!window.recognition);
  await page.evaluate(() => recognition.say("私密口述内容"));
  await page.locator("h1").filter({ hasText: "模拟个人答复" }).waitFor();
  assert.deepEqual(await third.evaluate(() => log), [
    { type: "ask", id: 1, q: "私密口述内容" },
  ]);
  await page.evaluate(() => recognition.say("待发送的私密口述草稿"));
  await third.evaluate(() => channel.postMessage({ type: "disconnect" }));
  await button("重新连接").waitFor();
  assert.equal(await page.evaluate(() => recognition.stopped), true);
  await click("返回公开模式");
  await page.evaluate(() => recognition.say("迟到的私密口述内容"));
  await page.waitForTimeout(1200);
  assert.doesNotMatch(
    await page.locator("body").textContent(),
    /私密|模拟|纪要/,
  );
  assert.deepEqual(await page.evaluate(() => activity), []);
  await click("打开菜单");
  const fourth = await open("连接我的 Mac");
  await page.reload();
  await button("连接我的 Mac").waitFor();
  assert.equal(fourth.isClosed(), true);
  assert.equal(consentCount, 4);
  assert.deepEqual(issues, []);
  console.log(
    "PASS private popup, cancellation, reset, menu, keyboard, microphone guard, reload and history isolation",
  );
} catch (error) {
  console.error(await page.locator("body").innerText());
  console.error(issues);
  throw error;
} finally {
  await browser.close();
}
