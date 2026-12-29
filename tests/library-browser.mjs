// Isolated, origin-private test files exercise the real directory handle and
// IndexedDB lifecycle. No native chooser, microphone or user data involved.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.LEO_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--deny-permission-prompts"],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: "zh-CN",
});
const errors = [],
  leaks = [];
page.on("pageerror", (err) => errors.push(err.message));
page.on("request", (req) => {
  if (
    req.method() !== "GET" ||
    (!req.url().startsWith(new URL(base).origin + "/") &&
      !req.url().startsWith("blob:") &&
      !req.url().startsWith("data:"))
  )
    leaks.push(req.url());
});
page.setDefaultTimeout(9800);
async function shot(name) {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" });
}
const button = (name) => page.getByRole("button", { name, exact: true });
const click = async (name) => button(name).click();
const ask = async (q, answer) => {
  await click("键盘输入");
  await page.locator("#meetQ").fill(q);
  await page.locator("#meetQ").press("Enter");
  await page.locator("h1").filter({ hasText: answer }).waitFor();
};
try {
  await page.addInitScript(() => {
    window.changeFixture = async (text) => {
      const root = await navigator.storage.getDirectory();
      const space = await root.getDirectoryHandle("测试项目", { create: true });
      const item = await space.getFileHandle("每周进展.md", { create: true });
      const file = await item.createWritable();
      await file.write(text);
      await file.close();
      return space;
    };
    window.showDirectoryPicker = async () =>
      window.changeFixture(
        "# 每周进展\n本周完成了观测台的地图功能。\n下一步测试导航定位。",
      );
  });
  await page.goto(base);
  await click("关闭朗读");
  await click("打开菜单");
  assert.equal(await button("记一件事").count(), 0);
  await click("连接本机资料");
  await click("连接文件夹");
  await page.getByText(/1 份文档/).waitFor();
  await page.waitForTimeout(460);
  await shot("connected");
  await click("返回菜单");
  await click("计划与练习");
  await page.getByText(/下一步测试导航定位/).waitFor();
  await click("返回菜单");
  await click("记忆时间线");
  await page.getByText("每周进展", { exact: true }).waitFor();
  await click("关闭菜单");
  await ask("我最近在做什么？", "地图功能");
  await page.getByRole("button", { name: /出自.*每周进展/ }).click();
  await page.locator("article").filter({ hasText: "地图功能" }).waitFor();
  await click("关闭菜单");
  await page.evaluate(() => changeFixture("本周完成了仓库的入库优化。"));
  await page.reload();
  await click("关闭朗读");
  await click("打开菜单");
  await click("我的资料");
  await page.locator(".fileCard").click();
  await page.locator("article").filter({ hasText: "入库优化" }).waitFor();
  await click("关闭菜单");
  await ask("我最近在忙什么", "入库优化");
  await page.setViewportSize({ width: 375, height: 650 });
  await click("打开菜单");
  await click("连接本机资料");
  await click("断开并移除副本");
  await click("确认移除");
  await button("连接文件夹").waitFor();
  await click("返回菜单");
  await click("我的资料");
  await page.getByText(/连接资料后/).waitFor();
  await click("关闭菜单");
  await ask("我最近在忙什么", "还没有最近的资料");
  await click("打开菜单");
  await click("设置");
  await click("轻快");
  assert.equal(await button("轻快").getAttribute("aria-pressed"), "true");
  await button("自然").hover();
  await page.waitForTimeout(390);
  await shot("round-settings");
  assert.equal(await page.locator("select").count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(leaks, []);
  console.log(
    "PASS source, plans, timeline, cited document, resync on reload, disconnect, no egress, settings",
  );
} catch (e) {
  console.error((await page.locator("body").innerText()).slice(0, 330), errors);
  await shot("error-source");
  throw e;
} finally {
  await browser.close();
}
