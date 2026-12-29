import { clean, relevant } from "./vault.js";

const heading = (line) =>
  line.replace(/^\s*(?:[>#*-]+|\d+[.、])\s*/, "").trim();
const fold = (text) =>
  text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*\x60_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
export function excerpts(docs, question = "", planOnly = false) {
  const rows = [];
  for (const d of docs) {
    const lines = [];
    for (const paragraph of d.text.split(/\n+|(?<=[。！？])/u)) {
      if (/^\s*(?:\x60\x60\x60|---|[|]|<)/.test(paragraph)) continue;
      const text = fold(heading(paragraph));
      if (
        text === d.title ||
        (/^\s*#{1,6}\s/.test(paragraph) && text.length < 20) ||
        text.length < 4 ||
        !/[\p{L}\p{N}]/u.test(text)
      )
        continue;
      if (
        planOnly &&
        !/(计划|本周要|下周|要[做把]|待办|下一步|截止|准备|跟进|明天|TODO|预计)/i.test(
          text,
        )
      )
        continue;
      for (let i = 0; i < text.length; i += 130)
        lines.push({
          id: d.id,
          title: d.title,
          text: text.slice(i, i + 140),
          updated: d.updated,
        });
    }
    if (!lines.length) continue;
    const focus =
      lines.find(
        (l) =>
          l.text.length >= 7 &&
          /近期|进展|最近|刚刚|本周|正在|目前|完成|状态/.test(l.text),
      ) ||
      lines.find((l) => l.text.length > 10) ||
      lines[0];
    if (planOnly) rows.push(...lines);
    else if (!question) rows.push(focus);
    else
      rows.push(
        ...lines.map((row) => ({
          ...row,
          quote: row.text,
          text: row.title + " " + row.text,
        })),
      );
  }
  rows.sort((a, b) => b.updated - a.updated);
  if (!question) return rows;
  return relevant(
    question.replace(
      /(?:现在|最近|上周|目前|的)?(?:进展|进度|现状|情况)(?:怎么样|如何|是什么)?[呢吗啊？?]*$/u,
      "",
    ),
    rows,
  ).map((row) => ({ ...row, text: row.quote }));
}
export function recall(question, docs) {
  if (!docs?.length) return null;
  const q = clean(question).replace(/[啊呢吗呀吧]$/u, "");
  const recent =
    /^(?:我|你知道我|我最近|我现在|我这周|最近|现在)(都|主要)?(在)?(忙|干|做|准备|在做的项目是)(了|些)?(啥|嘛|什么|什么项目|什么事)|^(?:(?:我的?|查看|最近的?|我最近的?))+(?:项目|资料|进展|近况|记录)$|你对我了解多少/.test(
      q,
    );
  const planning =
    /(我的计划|我.*(?:待办|下一步|接下来|明天|下周)|接下来.*做什么)/.test(q);
  if (
    !recent &&
    !planning &&
    !/我|项目|笔记|材料|文件|进度|进展|资料|上次|之前|计划|任务|记录/.test(q)
  )
    return null;
  if (
    /^(?:叫我|我叫|我的名字是|你是谁|怎么称呼|我是谁|我叫什么|你还记得我叫|请.*记住|记住|帮我记|忘记|清除|删除|我叫啥|我名字|你认识我|你知道我是谁|记一下)/.test(
      q,
    )
  )
    return null;
  const found = excerpts(docs, recent || planning ? "" : question, planning);
  const hit = found[0];
  if (!hit) return null;
  let answer = hit.text.replace(/[。！？]+$/, "");
  if (answer.length > 87) answer = answer.slice(0, 86) + "…";
  return {
    answer: answer + (answer.endsWith("…") ? "" : "。"),
    action: "notes",
    evidence: { title: hit.title, id: hit.id, excerpt: hit.text },
  };
}
