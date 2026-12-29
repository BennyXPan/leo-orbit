import assert from "node:assert/strict";
import test from "node:test";
import { isPlayback, startConversation } from "../src/conversation.js";

// Browser result lists are cumulative. A browser can replace an interim
// hypothesis, withdraw it, or send a fresh object for an existing final slot.
const result = (transcript, isFinal = true) =>
  Object.assign([{ transcript, confidence: 0.96 }], { isFinal });

function simulate(t, { track, playback = "", denied = false, delay = 1 } = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  t.mock.method(performance, "now", () => Date.now());
  const connections = [],
    submitted = [],
    captions = [],
    errors = [],
    statuses = [];
  const level = { current: 0 };
  class Recognition {
    aborts = 0;
    start(input) {
      connections.push(this);
      this.track = input;
      if (denied) throw new DOMException("permission", "NotAllowedError");
      this.onstart?.();
    }
    abort() {
      this.aborts++;
      this.onerror?.({ error: "aborted" });
      this.onend?.();
    }
    emit(results, resultIndex = 0) {
      this.onresult?.({ results, resultIndex });
    }
  }
  const session = startConversation({
    Recognition,
    track,
    level,
    interim: (text) => captions.push(text),
    submit: (text) => submitted.push(text),
    echo: (text) => isPlayback(text, playback),
    fail: (error) => errors.push(error),
    status: (text) => statuses.push(text),
    delay: () => delay,
  });
  t.after(() => session.close());
  return {
    get mic() {
      return connections.at(-1);
    },
    session,
    connections,
    submitted,
    captions,
    errors,
    statuses,
    level,
    advance: (ms) => t.mock.timers.tick(ms),
  };
}

test("临时识别可以修正，累计结果只拼接新增的最终片段", (t) => {
  const s = simulate(t);
  const first = result("我想");
  s.mic.emit([first, result("查一下天气", false)]);
  s.advance(1000);
  s.mic.emit([first, result("查一下黑洞", false)], 1);
  assert.equal(s.captions.at(-1), "我想查一下黑洞");
  assert.ok(s.session.pending);
  s.advance(1000);
  assert.deepEqual(s.submitted, []);
  s.mic.emit([first, result("查一下黑洞")], 1);
  s.mic.onspeechend();
  s.advance(3000);
  assert.deepEqual(s.submitted, ["我想查一下黑洞"]);
  assert.equal(s.captions.at(-1), "");
  assert.equal(s.session.pending, false);
  assert.equal(s.level.current, 0);
});

test("未说完时允许停顿，恢复说话会取消上一段的提交倒计时", (t) => {
  const s = simulate(t);
  s.mic.emit([result("请问")]);
  s.advance(1500);
  s.mic.onspeechstart();
  s.advance(1200);
  assert.deepEqual(s.submitted, []);
  s.mic.emit([result("请问"), result("天空为什么是蓝色的")], 1);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["请问天空为什么是蓝色的"]);
});

test("用户配置的停顿时长和实际发声都会推迟自动提交", (t) => {
  const s = simulate(t, { delay: 2 });
  s.mic.emit([result("继续")]);
  s.advance(1700);
  assert.deepEqual(s.submitted, []);
  s.session.sound();
  s.advance(200);
  assert.deepEqual(s.submitted, []);
  s.advance(1000);
  assert.deepEqual(s.submitted, ["继续"]);
});

test("持续背景噪音最多额外等待两秒，重复的相同结果不重置计时", (t) => {
  const s = simulate(t);
  s.mic.emit([result("有什么建议")]);
  for (let i = 0; i < 29; i++) {
    s.session.sound();
    s.mic.emit([result("有什么建议")]);
    s.advance(100);
  }
  assert.deepEqual(s.submitted, []);
  s.session.sound();
  s.advance(20);
  assert.deepEqual(s.submitted, ["有什么建议"]);
});

test("手动提交立即生效，噪音延迟的旧定时器不会抢发下一轮", (t) => {
  const s = simulate(t);
  s.mic.emit([result("第一个问题")]);
  s.advance(900);
  s.session.sound();
  s.advance(50);
  s.session.commit();
  assert.deepEqual(s.submitted, ["第一个问题"]);
  s.mic.emit([result("第一个问题"), result("第二个问题")], 1);
  s.advance(400);
  assert.deepEqual(s.submitted, ["第一个问题"]);
  s.advance(1000);
  assert.deepEqual(s.submitted, ["第一个问题", "第二个问题"]);
});

test("同一最终结果重复上报时，即便对象重建也不能重复拼接", (t) => {
  const s = simulate(t);
  const final = result("介绍一下");
  s.mic.emit([final]);
  s.mic.emit([final]);
  s.mic.emit([result("介绍一下")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["介绍一下"]);
});

test("识别器改用新的单条列表后，继续接收后半句", (t) => {
  const s = simulate(t);
  s.mic.emit([result("我想"), result("了解")]);
  s.mic.emit([result("天文", false)]);
  s.mic.emit([result("天文学")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["我想了解天文学"]);
});

test("手动发送临时结果后，迟到的最终结果不重发，下一轮允许问相同的问题", (t) => {
  const s = simulate(t);
  s.mic.emit([result("你是谁", false)]);
  s.session.commit();
  s.session.commit();
  assert.deepEqual(s.submitted, ["你是谁"]);
  s.mic.emit([result("你是谁")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["你是谁"]);
  s.mic.onspeechstart();
  s.mic.emit([result("你是谁"), result("你是谁")], 1);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["你是谁", "你是谁"]);
});

test("浏览器撤回临时结果后不提交已撤回的文字", (t) => {
  const s = simulate(t);
  s.mic.emit([result("临时词", false)]);
  s.mic.emit([]);
  s.advance(3000);
  assert.deepEqual(s.submitted, []);
  assert.equal(s.session.pending, false);
  assert.equal(s.captions.at(-1), "");
});

test("最终识别确认为扬声器回音时，丢弃早先的临时误识别", (t) => {
  const s = simulate(t, { playback: "我是 Leo，你可以叫我利奥。" });
  s.mic.emit([result("我说", false)]);
  s.mic.emit([result("我是利奥")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, []);
  s.mic.emit([result("我是利奥"), result("介绍一下黑洞")], 1);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["介绍一下黑洞"]);
});

test("静音和正常断开只重连一次，继续使用原始麦克风轨道", (t) => {
  const track = { readyState: "live" };
  const s = simulate(t, { track });
  for (const problem of ["no-speech", null]) {
    const before = s.connections.length;
    const old = s.mic;
    assert.equal(old.lang, "zh-CN");
    assert.equal(old.continuous, true);
    assert.equal(old.interimResults, true);
    const lateResult = old.onresult;
    const lateEnd = old.onend;
    s.advance(35000);
    if (problem) old.onerror({ error: problem });
    lateEnd();
    s.advance(3000);
    lateResult({ resultIndex: 0, results: [result("上一条连接的结果")] });
    assert.equal(s.connections.length, before + 1);
    assert.equal(s.mic.track, track);
    assert.notEqual(old, s.mic);
  }
  s.mic.emit([result("还能听见吗")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["还能听见吗"]);
  assert.deepEqual(s.errors, []);
});

test("接连关闭的识别连接不应无限推迟已说完的问题", (t) => {
  const s = simulate(t);
  s.mic.emit([result("什么是黑洞")]);
  for (let i = 0; i < 6; i++) {
    s.advance(600);
    s.mic.onend?.();
    s.advance(180);
  }
  assert.deepEqual(s.submitted, ["什么是黑洞"]);
  assert.deepEqual(s.errors, []);
});

test("短暂网络中断后保留前半句，恢复后合并同一轮的后半句", (t) => {
  const s = simulate(t);
  s.mic.emit([result("我想")]);
  s.mic.onerror({ error: "network" });
  assert.match(s.statuses.at(-1), /重连/);
  s.advance(600);
  assert.equal(s.connections.length, 2);
  s.mic.emit([result("了解黑洞")]);
  s.advance(3000);
  assert.deepEqual(s.submitted, ["我想了解黑洞"]);
  assert.deepEqual(s.errors, []);
});

test("网络持续不可用时重试有限次，只通知一次失败", (t) => {
  const s = simulate(t);
  for (let i = 0; i < 4; i++) {
    s.mic.onerror({ error: "network" });
    s.advance(3000);
  }
  s.advance(30000);
  assert.equal(s.connections.length, 4);
  assert.equal(s.errors.length, 1);
  assert.match(s.errors[0], /连接失败/);
  assert.deepEqual(s.submitted, []);
});

test("权限拒绝或被撤销后停止，不重连或提交未说完的话", (t) => {
  const s = simulate(t);
  s.mic.emit([result("我想", false)]);
  s.mic.onerror({ error: "not-allowed" });
  s.advance(30000);
  assert.equal(s.connections.length, 1);
  assert.deepEqual(s.submitted, []);
  assert.equal(s.errors.length, 1);
  assert.match(s.errors[0], /权限/);
  assert.equal(s.session.pending, false);
});

test("首次打开麦克风时直接抛出权限错误，立即停止", (t) => {
  const s = simulate(t, { denied: true });
  s.advance(30000);
  assert.equal(s.connections.length, 1);
  assert.equal(s.errors.length, 1);
  assert.match(s.errors[0], /权限/);
});

test("主动挂断清空临时结果和音量，忽略已排队的识别回调", (t) => {
  const s = simulate(t);
  const mic = s.mic;
  const late = mic.onresult;
  const end = mic.onend;
  mic.onspeechstart();
  mic.emit([result("我还没说完", false)]);
  assert.ok(s.level.current > 0);
  s.session.close();
  s.session.close();
  late({ resultIndex: 0, results: [result("迟到的结果")] });
  end();
  s.session.commit();
  s.advance(30000);
  assert.equal(mic.aborts, 1);
  assert.equal(s.level.current, 0);
  assert.equal(s.captions.at(-1), "");
  assert.equal(s.session.pending, false);
  assert.equal(s.connections.length, 1);
  assert.deepEqual(s.submitted, []);
  assert.deepEqual(s.errors, []);
});

test("重连等待期间挂断，取消待执行的重连和提交", (t) => {
  const s = simulate(t);
  s.mic.emit([result("请问")]);
  s.mic.onend();
  s.session.close();
  s.advance(30000);
  assert.equal(s.connections.length, 1);
  assert.deepEqual(s.submitted, []);
  assert.deepEqual(s.errors, []);
});

test("原有麦克风已经结束时，重连不得擅自换成其他输入设备", (t) => {
  const track = { readyState: "live" };
  const s = simulate(t, { track });
  s.mic.onend();
  track.readyState = "ended";
  s.advance(10000);
  assert.equal(s.connections.length, 1);
  assert.equal(s.errors.length, 1);
  assert.match(s.errors[0], /麦克风/);
});
