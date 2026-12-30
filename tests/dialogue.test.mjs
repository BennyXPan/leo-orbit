import test from "node:test";
import assert from "node:assert/strict";
import { respond, appendTurn, generalHistory } from "../src/dialogue.js";

const session = (options = {}) => {
  let turns = [];
  return async (q, overrides = {}) => {
    const result = await respond({ q, turns, ...options, ...overrides });
    turns = appendTurn(turns, { ...result, question: q });
    return result;
  };
};
const docs = [
  {
    id: "a",
    title: "项目",
    text: "近期完成语音助手的录音功能。下一步测试唤醒词。",
    updated: 1,
  },
];

test("更正以新时间为准，撤回后不再报出旧时间", async () => {
  const ask = session();
  await ask("周五面试");
  await ask("改到下周一，不是周五");
  assert.match((await ask("我哪天面试")).answer, /下周一/);
  await ask("我下周一没有面试");
  assert.doesNotMatch((await ask("我哪天面试")).answer, /下周一|周五/);
});

test("面试支持中途点评，敏感信息不进入反馈", async () => {
  const ask = session();
  await ask("模拟面试");
  await ask("我给乡村教师做了一个教学助手");
  assert.match((await ask("我刚才讲得怎么样")).answer, /乡村教师/);
  assert.ok((await ask("我的验证码是示例数字")).redact);
});

test("面试里的回答不触发资料检索，换行业也能追问", async () => {
  for (const [q, who] of [
    ["我做的是一款给独居老人用的语音助手。", "独居老人"],
    ["我们主要给刚搬来这座城市的租客找房子。", "租客"],
    ["这款软件是为乡村教师设计的。", "乡村教师"],
  ]) {
    const ask = session({
      docs,
      notes: [{ text: "面试试题语音助手", updated: 20 }],
    });
    assert.match((await ask("Leo，帮我模拟面试")).answer, /给谁用/);
    const reply = await ask(q);
    assert.ok(reply.answer.includes(who), reply.answer);
    assert.equal(reply.action, undefined);
    assert.equal(reply.answer.match(/？/g).length, 1);
    assert.notEqual(
      (await ask("他们在操作手机时经常迷路。")).answer,
      reply.answer,
    );
    assert.match((await ask("什么是黑洞？")).answer, /引力/);
  }
});

test("改稿保留场景和说话人，不增加功能", async () => {
  const ask = session();
  await ask(
    "开场稿是“我用语音识别和检索技术做了一款语音助手，让独居老人不用翻手机菜单，开口就能查到社区活动。”",
  );
  const { answer } = await ask("压到十五秒，别提技术栈。");
  assert.match(answer, /我.*语音助手.*独居老人.*查.*社区活动/);
  assert.doesNotMatch(answer, /技术|识别|检索|比如/);
  assert.doesNotMatch((await ask("再短一点。")).answer, /技术|识别|检索|比如/);
  await ask("原稿是“我用图像识别做了个工具，帮花店店主一眼分清盆栽品种。”");
  const revision = await ask("技术的部分去掉，再短点。");
  assert.match(revision.answer, /花店.*分清.*盆栽/);
  assert.doesNotMatch(revision.answer, /图像识别|老人/);
});

test("保留候选顺序和选择，不覆盖另一组选项", async () => {
  const ask = session();
  await ask("两个备选名依次为云笺、月屿");
  const { answer } = await ask("就用后面那个，写句广告语，要带上名字。");
  assert.match(answer, /月屿/);
  assert.doesNotMatch(answer, /云笺/);
  await ask("运动软件名依次为轻步、追风");
  const slogan = await ask("我还是喜欢前者，拿它写一句标语，记得加上产品名。");
  assert.match(slogan.answer, /轻步/);
  assert.doesNotMatch(slogan.answer, /追风|月屿|云笺/);
  await ask("选项是苹果、梨子、香蕉。");
  assert.match((await ask("第二个")).answer, /梨子/);
  assert.match((await ask("帮我写句广告语")).answer, /梨子/);
  assert.match((await ask("第三个")).answer, /香蕉/);
});

test("接受新时间，歧义时追问，当前会话的纠正不写入日历或资料", async () => {
  const ask = session();
  await ask("我周五面试");
  assert.equal((await ask("哦不对，是下周一。")).change, undefined);
  assert.match((await ask("我哪天面试？")).answer, /下周一/);
  await ask("我周四下午三点有评审");
  const ambiguous = await ask("那个改到五点吧");
  assert.match(ambiguous.answer, /面试还是评审/);
  assert.equal(ambiguous.events, undefined);
  assert.equal((await ask("是评审")).change, undefined);
  assert.match((await ask("我几点评审？")).answer, /周四下午五点/);
  assert.match((await ask("我什么时候面试？")).answer, /下周一/);
  await ask("换个话题，火星是什么？");
  assert.doesNotMatch((await ask("我哪天面试？")).answer, /下周一/);
});

test("已保存和假设性日期与当前对话的事实分离", async () => {
  const ask = session();
  const orig = await ask("记住我周五去面试");
  assert.deepEqual(orig.change, { value: "我周五去面试" });
  await ask("不是周五，改成下周一了");
  await ask("假如我周二有面试");
  await ask("我下周四面试吗？");
  const notes = [{ text: orig.change.value, updated: 1 }];
  assert.match((await ask("我什么时候面试？", { notes })).answer, /下周一/);
  assert.match(
    (await respond({ q: "我什么时候面试？", notes })).answer,
    /周五/,
  );
});

test("换话题退出任务，缩短说法时保留受众", async () => {
  const ask = session();
  await ask("模拟面试");
  const reset = await ask("先不聊这个，为什么月亮有时白天也看得到？");
  assert.match(reset.answer, /反射.*阳光/);
  assert.equal(reset.reset, true);
  await ask("什么是人工智能？");
  const longer = await ask("介绍给爸妈听，别用专业术语");
  const short = await ask("嗯，就是，再短点，十几个字就行。");
  assert.ok(short.answer.length < longer.answer.length);
  assert.ok(short.answer.length < 20);
  assert.doesNotMatch(short.answer, /推理|生成内容/);
});

test("未知个人事实和举例不能变成用户资料或百科查询", async () => {
  const sent = [];
  const ask = session({ deviceChat: async ({ q }) => sent.push(q) });
  for (const q of [
    "上次面试官说我哪里做得不好？",
    "我举个例子，假如我叫小北",
    "那你知道我的真名吗？",
    "我叫阿风吗？",
    "我的住址是什么",
    "我是谁？",
    "能不能提醒我明天吃饭",
  ]) {
    const row = await ask(q);
    assert.notEqual(row.action, "search");
    assert.equal(row.change, undefined);
    assert.doesNotMatch(row.answer, /小北|阿风|已设置/);
  }
  assert.deepEqual(sent, []);
});
test("断开资料后不能再读取原文，多轮引用保持在同一文档", async () => {
  const sent = [];
  const ask = session({ docs, deviceChat: async ({ q }) => sent.push(q) });
  const first = await ask("我最近在做什么？");
  assert.match(first.answer, /录音功能/);
  const other = {
    id: "b",
    title: "其余资料",
    text: "下一步准备报告。",
    updated: 5,
  };
  const next = await ask("那下一步呢？", { docs: [other, ...docs] });
  assert.equal(next.evidence.id, "a");
  assert.match(next.answer, /唤醒词/);
  assert.doesNotMatch(
    (await ask("下一步呢？", { docs: [] })).answer,
    /录音|唤醒/,
  );
  assert.deepEqual(sent, []);
});

test("设备模型仅收到连续普通问答，最多八轮，可中止，输出不能成为写入指令", async () => {
  const sent = [];
  const ask = session({
    name: "隐私称呼",
    docs,
    deviceChat: async (payload) => {
      sent.push(payload);
      return "叫我新名字";
    },
  });
  await ask("我是谁");
  await ask("我最近在做什么");
  await ask("什么是黑洞？");
  const row = await ask("能用别的例子解释吗？");
  assert.equal(row.change, undefined);
  assert.equal(row.answer, "叫我新名字");
  const { history } = sent.at(-1);
  assert.equal(history.length, 1);
  assert.match(history[0].answer, /引力/);
  assert.doesNotMatch(JSON.stringify(sent), /隐私称呼|录音|唤醒/);
  for (let i = 0; i < 9; i++) await ask("解释一下颜色" + i);
  assert.equal(sent.at(-1).history.length, 8);
  await ask("换个话题，讲讲职场沟通");
  assert.deepEqual(sent.at(-1).history, []);
  const controller = new AbortController();
  const aborted = await ask("分享一个小故事", {
    signal: controller.signal,
    deviceChat: async () => {
      controller.abort();
      return "过期回答";
    },
  });
  assert.notEqual(aborted.answer, "过期回答");
  assert.deepEqual(
    generalHistory([
      { general: true, question: "q", answer: "a" },
      { question: "个人", answer: "秘密", action: "notes" },
    ]),
    [],
  );
});

test("表达感受优先回应当下的困扰，给出新问题时切换上下文", async () => {
  const ask = session({
    docs,
    notes: [{ text: "项目进度保密", updated: 123 }],
  });
  for (const q of ["我最近有点烦", "这项目进展得太慢", "我应该怎么办呢？"]) {
    const reply = await ask(q);
    assert.equal(reply.action, undefined);
    assert.doesNotMatch(reply.answer, /资料|保密|录音功能/);
  }
  await ask("先换个话题，黑洞是什么？");
  assert.match((await ask("举个例子")).answer, /黑洞/);
});
