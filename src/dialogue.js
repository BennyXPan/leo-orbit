import { answerFor, privateQuestion, sensitive } from "./answers.js";
import { recall } from "./library.js";
import { wakeCommand } from "./wake.js";
import { calendarTurn, interviewTurn, savedEvents } from "./turns.js";
import { choose, writingTurn, draftFromModel } from "./writing.js";

const switchTopic =
  /^(?:先)?(?:不[聊说谈]这个(?:了)?|换(?:一个|个)?话题|换个问题|说点别的|跳过这个|不聊了|结束面试|退出面试|结束模拟面试|暂停面试|停止面试|重新开始)[，。,:：、！\s]*/;
const archive =
  /我(?:最近|之前|上次|现在|这周|在忙|在做|在干|的|目前|上周)|项目|笔记|材料|文件|进度|进展|资料|上次|之前|计划|任务|记录|待办|记忆|接下来.*做什么/;
const personal =
  /(?:隐私|真名|原话|通讯录|日历|密码|联系方式|银行卡|给我发|删除|修改|保存|写入|忘掉|记住|记得|记下|记一下|提醒我|发送|下载|上传|转账|我姓|我叫|我家|我住|我爸|我妈|我有|我在|我去|我想起|我说过|我刚|我昨天|我周[一二三四五六日]|我下周|我明天|我今天|我之前|我上次|我曾经|我平时|我每[天周月]|家庭|聊天记录)/;
const hypothetical =
  /(?:假如|比如|假设|举个例子|如果|举例|假装|例如).*(?:我叫|我的名字|叫我|我的真名|我姓|记住)/;
const normalize = (q) =>
  (wakeCommand(q) ?? q)
    .trim()
    .replace(/[。！？?!，,]+$/u, "")
    .trim();
const wantsRecall = (q) =>
  archive.test(q) &&
  !/^(?:怎么|为什么|什么是|如何|教我|帮我写|帮我做|能不能|我想|我做了|我做的是|我打算|给我写|我准备做)/.test(
    q,
  );
const sourceFollow =
  /^(?:那|然后|那我)?(?:下一步|接下来|之后|接着)(?:呢|做什么|要做什么|我该做什么|的计划|该做啥)?$/;
const archiveMissing = {
  answer: "现有资料里没找到这件事的记录。",
  action: "notes",
};
const sessionLimit = 8;
const privateInput = (text) =>
  sensitive(text) ||
  privateQuestion(text) ||
  personal.test(text) ||
  wantsRecall(text);
export function appendTurn(turns, item) {
  return [...(item.reset ? [] : turns.slice(1 - sessionLimit)), item];
}

// Only contiguous, general turns can inform on-device inference. A private
// question or source excerpt always breaks the chain, even on history restore.
export function generalHistory(turns) {
  const history = [];
  for (const t of turns.slice(-sessionLimit).reverse()) {
    if (
      !t.general ||
      t.action ||
      t.evidence ||
      t.change ||
      t.source ||
      t.unresolved
    )
      break;
    history.unshift({
      q: t.question.slice(0, 500),
      answer: t.answer.slice(0, 500),
    });
  }
  return history;
}

function resolve(text, raw, turns, name, notes, docs) {
  const prev = turns.at(-1);
  const secret =
    /验证码|银行卡号|密钥|我的密码|身份证号|(?:access.token|api.key)/i;
  if (secret.test(text))
    return {
      answer: "这句可能包含敏感信息。去掉具体内容后再聊吧。",
      redact: true,
    };
  if (hypothetical.test(text))
    return { answer: "这是举例用的称呼，我不会把它当成你的名字。" };
  if (/(?:我的?真名|我的本名|真实姓名)/.test(text))
    return {
      answer: name
        ? "我只知道你设置的称呼是 " + name + "，不能确认你的真名。"
        : "我还不知道你的真名。",
    };
  const local = answerFor(raw, name, notes, prev);
  if (
    local.change ||
    ["name", "rename"].includes(local.action) ||
    local.interview
  ) {
    return local.change?.value && local.change.id !== "name"
      ? { ...local, events: savedEvents(local.change.value) }
      : local;
  }
  if (
    /^(?:那|那么|然后)?(?:你(?:还)?记得)?(?:我(?:刚才|刚刚|上一句|上句)|刚才我|刚刚我)(?:问|说)(?:了|的)?(?:什么|啥)/.test(
      text,
    )
  )
    return {
      answer: prev
        ? "你刚才说的是「" + prev.question.slice(0, 120) + "」。"
        : "这是这次对话里的第一句。",
    };
  if (prev?.evidence && sourceFollow.test(text)) {
    const sameDoc = docs.filter((d) => d.id === prev.evidence.id);
    return recall("我的下一步是什么", sameDoc) || archiveMissing;
  }
  if (
    /^(?:能不能|请|帮我|给我|麻烦)?(?:发送|提醒我|设置提醒|安排提醒|加入日历|添加日历|更新日历|写入日历|删除|转账|取消预约)/.test(
      text,
    )
  )
    return { answer: "我没法替你执行这个操作，也没有更改任何记录。" };
  const when = calendarTurn(raw, turns);
  if (when) return when;
  // A question about a known concept, or an explicit command, ends coaching.
  if (!local.unresolved && !local.action)
    return { ...local, general: !privateInput(text) };
  if (
    /(?:月亮|月球)/.test(text) &&
    /(?:白天|日间|大白天|早上|上午|下午)/.test(text) &&
    /看到|看得见|看见|看得到|出现/.test(text)
  )
    return {
      answer:
        "月亮有时在白天也会升到地平线上方。它反射的阳光够亮时，我们就能在蓝天里看见它。",
      general: !privateInput(text),
    };
  const selected = choose(text, prev);
  if (selected) return selected;
  const edited = writingTurn(text, prev);
  if (edited && !privateInput(text)) return edited;
  if (edited?.draft && !edited.general) return edited;
  if (
    prev?.interview &&
    /我.{0,5}(?:回答|答|讲|表现|说)得?怎么样|点评|给.{0,6}打分|评价一下|我刚才的回答/.test(
      text,
    )
  ) {
    const target = prev.target || "你的目标用户";
    return {
      answer:
        prev.interview < 3
          ? "你已经提到了" +
            target +
            "。再举一个他们遇到困难的具体场景，这段介绍会更清楚。"
          : prev.interview < 5
            ? "已经讲到了" +
              target +
              "遇到的问题。下一句可以对比一下，用产品前后，哪一步变得更简单了？"
            : "最后补一句你怎么验证效果。如果还没测，就说清准备观察什么。",
      interview: prev.interview,
      target: prev.target,
    };
  }
  if (
    prev?.interview &&
    !/上次|当时|资料里|记录里|刚才|我是谁|我叫什么|[吗呢]$/.test(text)
  ) {
    const coach = interviewTurn(raw, prev);
    if (coach) return coach;
  }
  // A feeling or concern is a conversational turn even when it starts
  // with “我最近”. Keep it separate from archival and interview evidence.
  if (!/还记得|上次说|资料里|记录里/.test(text)) {
    if (
      /^(?:我|最近|感觉|这个|有点|好|太).*(?:心烦|烦躁|沮丧|难受|压力|紧张|焦虑|很累|好累|头疼|有点累|有点烦|太烦)|^(?:有点烦|好累|好烦|我很烦)/.test(
        text,
      )
    )
      return {
        answer: "是最近发生了哪件事，还是这种感觉已经持续一阵子了？",
        support: true,
        allowDevice: true,
      };
    if (
      prev?.support &&
      /进展|进度|工作|项目|做不完|截止|太慢|效率|卡住/.test(text)
    )
      return {
        answer: "听起来是进度让你很有压力。现在卡住的具体是哪一步？",
        support: true,
      };
    if (prev?.support && /怎么[办做]|建议|从哪|入手|开始/.test(text))
      return {
        answer:
          "先写下一件今天就能做完的小事。做完后，再看看剩下的哪一步需要别人帮忙。",
      };
  }
  if (wantsRecall(text)) {
    const fromDoc = recall(text, docs);
    if (fromDoc) return fromDoc;
    if (local.action === "notes") return local;
    if (/上次|之前|笔记|资料里|记录里|文件里|记忆里/.test(text))
      return archiveMissing;
  }
  if (!local.unresolved || local.action === "notes") return local;
  if (
    prev?.evidence &&
    /^(?:然后|继续|展开|为什么|来源|依据|那|这个|它)/.test(text)
  )
    return { answer: "你想核对刚才哪部分资料？", action: "notes" };
  if (privateInput(text))
    return { answer: "这条信息我无法确认。你能补充一点背景吗？" };
  if (
    /^(?:我(?:想|希望|想要)?|请|你|能不能|麻烦你|帮我|给我)*(?:给|为)?.{0,24}(?:起|取|想|推荐)(?:两|2|几个|几个合适的)(?:个)?(?:好)?名/.test(
      text,
    )
  ) {
    const names = /运动|跑步|健身/.test(text)
      ? ["步频", "逐风"]
      : ["纸鸢", "拾光"];
    return {
      answer:
        "我想到两个名字，「" +
        names[0] +
        "」和「" +
        names[1] +
        "」。你喜欢哪一个？",
      options: names,
      allowDevice: true,
    };
  }
  const draft =
    /^我们?(?:(?:用|通过|基于|借助).+?)?(?:做的是|做了|开发了|设计了|写了|打造了).+/.test(
      text,
    );
  if (draft)
    return {
      answer: "你想把这段话改成一句介绍，还是接着聊产品的设计？",
      draft: text,
    };
  if (
    /^(?:给|帮|请|能不能|麻烦|我想|你能|我需要|写).*(?:开场白|面试介绍|自我介绍|开场稿|介绍一下产品)/.test(
      text,
    )
  ) {
    const product = text.match(
      /((?:专门)?给.{1,28}?(?:工具|助手|产品|应用|网站|软件))/,
    )?.[1];
    return product
      ? {
          answer: "我做了一款" + product + "。",
          draft: "我做了一款" + product + "。",
          allowDevice: true,
        }
      : {
          answer: "这段开场白要介绍什么产品？用一句话说说它能帮谁做什么。",
          needsProduct: true,
          allowDevice: true,
        };
  }
  if (
    prev?.needsProduct &&
    !/[？?]|怎么|为什么|一句|技术栈|再短|秒|简短|缩短|压缩|别提/.test(raw) &&
    /工具|助手|平台|程序|网站|应用|软件|产品|系统/.test(text)
  ) {
    const draft = /^(?:我|我们)/.test(text) ? text : "我做的是" + text;
    return { answer: draft + "。", draft };
  }

  if (
    prev?.general &&
    /^(?:为什么|能不能|举个|换个|给我举个|再|那|这样|所以|具体|如果|假如|这个|它|怎么|解释)/.test(
      text,
    )
  ) {
    return {
      answer: "你想让我换个说法，还是举个具体例子？",
      unresolved: true,
      allowDevice: true,
    };
  }
  return { ...local, allowDevice: true };
}

export async function respond({
  q,
  turns = [],
  name = "",
  notes = [],
  docs = [],
  deviceChat,
  signal,
  onThinking,
}) {
  const command = normalize(q);
  const reset = switchTopic.test(command);
  const text = reset ? command.replace(switchTopic, "") : command;
  if (reset && !text) return { answer: "好，接下来想聊什么？", reset: true };
  const recent = reset ? [] : turns.slice(-sessionLimit);
  const raw = reset ? (wakeCommand(q) ?? q).trim().replace(switchTopic, "") : q;
  const result = resolve(text, raw, recent, name, notes, docs);
  const { allowDevice, ...fallback } = result;
  if (allowDevice && !privateInput(text) && deviceChat && !signal?.aborted) {
    onThinking?.();
    try {
      const answer = await deviceChat({
        q: text,
        history: generalHistory(recent),
        signal,
      });
      if (typeof answer === "string" && answer.trim() && !signal?.aborted)
        return { ...draftFromModel(answer.trim().slice(0, 500)), reset };
    } catch {
      // Cancellation is also checked by the UI before publishing the answer.
    }
  }
  return { ...fallback, reset };
}
