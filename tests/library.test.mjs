import { test } from "node:test";
import assert from "node:assert/strict";
import { excerpts, recall } from "../src/library.js";
const doc = {
  id: "a",
  title: "每周进展",
  text: "# 每周进展\n本周完成了观测台地图功能。\n下一步测试导航定位。",
  updated: 1000,
};
test("引用正文和来源，标题不充当进展", () => {
  const row = recall("我最近在做什么？", [doc]);
  assert.match(row.answer, /地图/);
  assert.equal(row.evidence.title, doc.title);
  assert.equal(row.evidence.id, "a");
  assert.match(recall("我的下一步是什么", [doc]).answer, /导航/);
  assert.match(recall("你看到我观测台项目的进展了吗", [doc]).answer, /地图/);
});
test("已断开的来源不产生回答，计划从更新顺序读取", () => {
  assert.equal(recall("我最近在做什么", []), null);
  assert.equal(recall("我是谁", [doc]), null);
  assert.equal(recall("记住我的项目", [doc]), null);
  assert.equal(
    excerpts(
      [doc, { id: "b", text: "明天完成计划。", updated: 4000 }],
      "",
      true,
    )[0].id,
    "b",
  );
});
