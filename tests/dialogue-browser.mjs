// Real React event flow, isolated browser profile, synthetic local model.
// Checks interruption/cleanup without downloading a model or using a microphone.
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
    viewport: { width: 390, height: 844 },
  });
  const issues = [];
  page.on("pageerror", (err) => issues.push(err.message));
  page.on("request", (req) => {
    if (
      req.method() !== "GET" ||
      (!req.url().startsWith(new URL(base).origin + "/") &&
        !/^(?:data|blob):/.test(req.url()))
    )
      issues.push(req.url());
  });
  page.setDefaultTimeout(7000);
  await page.addInitScript(() => {
    window.prompts = [];
    window.released = 0;
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async ({ initialPrompts }) => ({
          destroy() {
            window.released++;
          },
          async prompt(q) {
            window.prompts.push({ q, initialPrompts });
            if (q.includes("等待"))
              return new Promise((resolve) => (window.resolveModel = resolve));
            return "这是一个用来测试上下文的回答。";
          },
        }),
      },
    });
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const ask = async (q, expected) => {
    await click("键盘输入");
    await page.locator("#meetQ").fill(q);
    await page.locator("#meetQ").press("Enter");
    if (expected)
      await page.locator("h1").filter({ hasText: expected }).waitFor();
  };
  await page.goto(base);
  await click("关闭朗读");
  await ask("模拟面试", "给谁用");
  await ask("我做的是一款给独居老人用的语音助手", "独居老人");
  await ask("退出面试", "想聊什么");
  await ask("我举个例子，假如我叫小北", "举例");
  await ask("我是谁", "还不知道");
  await ask("我周五面试", "周五");
  await ask("哦不对，是下周一", "下周一");
  await ask("我哪天面试", "下周一");
  await ask("什么是黑洞", "引力");
  await ask("请用另一个例子解释", "测试上下文");
  const sent = await page.evaluate(() => window.prompts);
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent), /黑洞/);
  assert.doesNotMatch(JSON.stringify(sent), /面试|小北|独居老人|下周一/);
  await ask("等待一会儿再帮忙解释", "正在想");
  await page.waitForFunction(() => !!window.resolveModel);
  await ask("17乘以3", "51");
  await page.evaluate(() => window.resolveModel("过期回答不能重现。"));
  await page.waitForFunction(() => window.released >= 2);
  assert.match(await page.locator("h1").innerText(), /51/);
  await click("结束对话");
  await ask("我哪天面试", "没有这条记录");
  await ask("解释一下另一个问题", "测试上下文");
  assert.equal(
    (await page.evaluate(() => window.prompts.at(-1).initialPrompts)).length,
    1,
  );
  assert.deepEqual(issues, []);
  console.log(
    "PASS public dialogue, private boundaries, stale response cancellation, new thread, no egress",
  );
} finally {
  await browser.close();
}
