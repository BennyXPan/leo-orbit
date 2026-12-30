import { lookup } from "../knowledge/lookup.js";
import { clean, relevant } from "./vault.js";
import { wakeCommand } from "./wake.js";

const about = "我是 Leo。";
const capabilities =
  about + "我能查资料、解答常识，也能帮你回顾项目和练习面试。";
const here = () => {
  const now = new Date();
  return now.toLocaleString("zh-CN", {
    timeZoneName: undefined,
    month: "long",
    day: "numeric",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};
export const examples = ["你是谁？", "我是谁？", "黑洞是什么？"];
// A first-person statement isn't necessarily a request to search personal data.
export const privateQuestion = (q) =>
  /我(?:是?谁|叫|姓|住|家|的|名字|多大|几岁|在哪|上次|之前|最近|现在在|正在|刚才|刚刚|最爱|喜欢|平时|今天|明天|哪天|什么时候|周几|几点)|你(?:还)?记得|笔记里|记忆里|之前说过|之前提过|上次|资料里|对我了解|我在(?:忙|干|做|准备)(?:什么|啥|嘛)/.test(
    clean(q),
  );
export const sensitive = (q) =>
  /私密|密码|手机|电话|住址|邮箱|身份证|银行卡|账号|家庭|同事|朋友|客户|个人(?:信息|隐私|地址|资料)|地址|\d{6}|@/.test(
    q,
  );
export const nameOK = (name) =>
  /^[\p{L}\p{M}\p{N} .·'_-]{1,20}$/u.test(name) && /[\p{L}\p{N}]/u.test(name);
export function answerFor(raw, name = "", notes = [], prev = null) {
  const text = (wakeCommand(raw) ?? raw)
    .trim()
    .replace(/[。！？?!，,]+$/u, "")
    .trim();
  const q = clean(text)
    .replace(
      /^(?:请问|请告诉我|告诉我|你知道(?=我是谁|我叫什么|我的名字)|你还记得(?=我是谁|我叫什么|我的名字)|你记得(?=我是谁|我叫什么|我的名字))/,
      "",
    )
    .replace(/(?:吗|呢|啊|呀|吧)$/u, "");
  if (
    !text ||
    /^(在吗|在|你好|嗨|hi|hello|早上好|晚上好|下午好|早|哈喽|你好leo|你好利奥)$/i.test(
      clean(text),
    )
  )
    return { answer: "我在，怎么啦？", followup: "你能做什么？" };
  if (
    /^(?:你叫什么(?:名字)?|怎么称呼你|你的名字(?:是什么)?|你叫啥(?:名字)?)$/.test(
      q,
    )
  )
    return { answer: "你可以叫我 Leo。", followup: "你能回答什么？" };
  if (
    /^(?:你是谁|你是谁呀|介绍一下你自己|做个自我介绍|你是干嘛的|whoareyou|你是leo|你是利奥)$/.test(
      q,
    )
  )
    return { answer: about, followup: "你能回答什么？" };
  if (
    /^(你(都|还)?(可以|会|能|能帮我|可以帮我)(做|干|回答|解答|查|帮我做|帮我|聊)?(些|哪|哪一)?(些|什么|啥|哪些)(问题|事情|知识|事|内容)?|你有什么(能力|功能|用)|你擅长什么|你能干嘛|你会干嘛|你知道些什么|你知道什么|你都会些什么|你都能回答些什么|你能回答哪些问题|怎么用|能回答什么|帮助)$/.test(
      q,
    )
  )
    return { answer: capabilities, followup: "如何准备产品面试？" };
  if (
    /^(我是谁|我叫什么(?:名字)?|我的名字(?:是)?(?:什么|叫啥|叫什么)?|我叫啥(?:名字)?|认识我|记得我|你认识我|你知道我是谁|whoami)$/.test(
      q,
    )
  )
    return name
      ? { answer: "你是 " + name + "。", action: "rename" }
      : {
          answer:
            "我还不知道你的名字。可以说「叫我小林」，也可以自己设置称呼。",
          action: "name",
        };
  const naming = text.match(
    /^(?:请|以后|记住[，, ]?)?(?:叫我|我叫|我的名字是|称呼我)\s*(.+)$/u,
  );
  if (
    naming &&
    !/[?？]/.test(raw) &&
    !/什么|谁|叫啥|啥名字|假如|比如|如果|举例|对吗|吗$/.test(naming[1])
  ) {
    const value = naming[1].trim();
    if (nameOK(value))
      return {
        answer: "记住了，我会叫你 " + value + "。",
        change: { id: "name", value },
        action: "rename",
      };
    return { answer: "可以在这里设置一个简短的称呼。", action: "name" };
  }
  if (/^(?:忘掉|忘记|删除|清除)(?:我的)?(?:称呼|名字)$/.test(q))
    return { answer: "已清除称呼。", change: { id: "name", value: "" } };
  const remember = text.match(
    /^(?:(?:请|帮我|请帮我|替我)?(?:记住|记一下|记下来|记下|记着))[\s，,：:]*(.*)$/u,
  );
  if (remember) {
    const value = remember[1].trim();
    if (value.length < 2)
      return {
        answer: "想让我记住什么？试试说，记住我周五有面试。",
        action: "notes",
      };
    if (notes.some((n) => clean(n.text) === clean(value)))
      return { answer: "这条我已经记住了。", action: "notes" };
    return {
      answer: "记住了，" + value + "。",
      change: { value },
      action: "notes",
    };
  }
  if (
    /^(今天是几月几号|现在几点(?:钟|了)?|今天是?星期几|今天几号|现在时间|今天是?周几|现在是什么时间)$/.test(
      q,
    )
  )
    return { answer: "现在是" + here() + "。" };
  if (/^(谢谢|谢谢你|好的|好|感谢|辛苦了)$/.test(q))
    return { answer: "不客气，随时叫我。" };
  if (
    /^(继续|展开讲讲|再讲讲|详细说说|还有呢|说下去)$/.test(clean(text)) &&
    prev?.followup
  )
    return answerFor(prev.followup, name, notes);
  const recent =
    /^(?:我(?:最近|现在|这段时间|这周|今天)?(?:都)?(?:在)?(?:忙|忙些|做|做了|干|干了|准备|在做的项目是|在忙的项目是)(?:什么|啥|嘛|什么项目|什么事)|最近(?:的)?(?:记录|项目|记忆|进展)|(?:我的|查看|你(?:还)?记得|你(?:还)?记住了|你了解|我(?:之前)?说过)(?:我|我的)?(?:什么|哪些|哪些事|项目|记忆|笔记|记录|多少)(?:事|记忆)?|你对我了解多少|关于我你知道什么)$/.test(
      q,
    );
  const personal = recent || privateQuestion(text);
  const matches = recent ? notes : personal ? relevant(text, notes) : [];
  if (matches.length) {
    const summary = matches
      .slice(0, recent ? 3 : 1)
      .map((n) => "「" + n.text + "」")
      .join("、");
    return {
      answer: (recent ? "你最近记下了" : "你之前说过") + summary + "。",
      action: "notes",
    };
  }
  if (recent)
    return {
      answer:
        (name ? "我记得你叫 " + name + "。" : "") +
        "还没有最近的资料。连接项目文件夹后，我就能帮你回顾进展。",
      action: "notes",
    };
  if (
    /^(?:(?:请|想|我想|帮我|我们|陪我|给我|咱们|开始|来|来场|来一场|来一次|做一次|进行|做个|一起)*(?:模拟|练习)(?:一次|一下|一场|下)?(?:AI|ai)?(?:产品|产品经理)?面试|如何准备产品面试|面试我|你来当面试官)$/.test(
      q,
    )
  )
    return {
      answer: "先从用户说起，你做的产品主要给谁用？",
      interview: 1,
      followup: "面试官会怎么追问？",
    };
  if (q === "面试官会怎么追问")
    return {
      answer:
        "如果这个指标提高了，你怎么判断是产品改动带来的？想想对照组、样本和观察周期。",
      followup: "什么是 A/B 测试？",
    };
  const fact = lookup(text);
  if (fact) return fact;
  if (personal)
    return {
      answer: "资料里还没有这条记录。可以连接相关的文件夹。",
      action: "notes",
    };
  if (
    /^[\p{L}\p{N} ·_-]{2,46}$/u.test(text) &&
    !sensitive(text) &&
    !/(我|个人|^(你|他|她|咱)|怎么办|如何|怎么|为什么|怎样|写一|帮忙|帮|生成|推荐|计划|分析|评价|翻译|今天|昨天|明天|天气|股价)/.test(
      text,
    )
  )
    return {
      answer: "本地还没有这个词条。要查一下维基百科吗？",
      action: "search",
      term: text,
      unresolved: true,
    };
  return {
    answer: "我还没听明白。你想让我帮你解决哪件事？",
    unresolved: true,
  };
}
