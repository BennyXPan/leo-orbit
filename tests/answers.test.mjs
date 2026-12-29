import test from "node:test";
import assert from "node:assert/strict";
import { answerFor, nameOK } from "../src/answers.js";
import { lookup } from "../knowledge/lookup.js";

test("新访客始终自行决定称呼", () => {
  const guest = answerFor("我是谁？");
  assert.equal(guest.action, "name");
  assert.equal(guest.change, undefined);
  assert.equal(answerFor("我叫什么", "小雨").answer, "你是 小雨。");
  assert.equal(answerFor("你还记得我是谁吗？", "小雨").answer, "你是 小雨。");
  assert.deepEqual(answerFor("以后叫我小雨").change, {
    id: "name",
    value: "小雨",
  });
  assert.deepEqual(answerFor("忘记我的名字").change, { id: "name", value: "" });
  assert.equal(answerFor("黑洞", "", [], guest).change, undefined);
  assert.equal(nameOK(" "), false);
  assert.equal(nameOK("123456789012345678901"), false);
});
test("唤醒词、身份和能力", () => {
  for (const q of ["Leo，你是谁？", "你好里奥你是谁"])
    assert.equal(answerFor(q).answer, "我是 Leo。");
  assert.equal(answerFor("利奥，你叫什么名字？").answer, "你可以叫我 Leo。");
  for (const q of ["你能回答什么？", "你能做什么", "你能回答哪些问题"])
    assert.match(answerFor(q).answer, /常识/);
});
test("只读已保存的记忆", () => {
  const note = answerFor("记住我周五要去面试").change;
  const notes = [{ text: note.value, updated: 10 }];
  for (const q of [
    "我的面试在什么时候？",
    "我最近在干嘛？",
    "我在做什么",
    "你记得我什么",
    "我在干嘛",
  ])
    assert.match(answerFor(q, "", notes).answer, /周五/, q);
  assert.doesNotMatch(answerFor("我在干嘛").answer, /周五/);
  assert.equal(answerFor("记住我周五要去面试", "", notes).change, undefined);
});
test("本地知识和多轮追问", () => {
  const first = answerFor("什么是黑洞？");
  assert.match(first.answer, /引力/);
  assert.match(answerFor("继续", "", [], first).answer, /事件视界/);
  assert.match(lookup("法国的首都是哪里").answer, /巴黎/);
  assert.match(lookup("17乘以3").answer, /51/);
});
test("不把私人问题变成百科查询", () => {
  for (const q of [
    "我的名字",
    "我住在哪",
    "我的地址是什么",
    "你还记得我说过什么",
    "记住我周末读书",
    "我的银行卡号是多少",
    "12345678910",
    "我的面试什么时候",
  ]) {
    assert.notEqual(answerFor(q).action, "search");
    assert.equal(answerFor(q).term, undefined);
  }
  assert.equal(answerFor("周杰伦是谁？").term, "周杰伦是谁");
});
