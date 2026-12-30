// Session-only facts are attached to turns and expire with the containing
// conversation. Nothing here writes to the vault or assumes a calendar exists.
const day =
  /大?后天|明天|今天|今晚|明早|明晚|(?:这|本|下下?|上)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天末1-7]|(?:\d{1,2}月)?\d{1,2}[号日]/;
const clock =
  /(?:凌晨|早上|上午|中午|下午|晚上|傍晚)?(?:[零一二两三四五六七八九十\d]{1,3}点(?:半|[零一二两三四五六七八九十\d]{1,3}分)?|\d{1,2}[:：]\d{2})/;
const times = new RegExp(
  "(?:" + day.source + ")(?:" + clock.source + ")?|" + clock.source,
  "g",
);
const eventName =
  /面试(?!官)|评审|开会|会议|复试|初试|例会|答辩|约会|复诊|体检|聚餐|路演|演讲|培训|汇报|发布会|考试|排练|出差|比赛|演示|上课|交稿|看牙|看房/g;
const scheduleQuestion =
  /什么时候|几号|哪[天日]|周几|星期几|几点|时间|哪一[天日]|还有多久|哪一天/;
const revise =
  /(?:不对|说错|改[到成为在]|挪[到至]|改了|改期|换到|推迟|提前|其实是|应该是|不是.+是|^是|^不[，,])/;
function summarize(entries, corrected = false) {
  const line = entries.map(([what, time]) => what + "是" + time).join("，");
  return {
    answer:
      (corrected ? "这次对话里以新时间为准，" : "你刚才说，") + line + "。",
    events: entries,
  };
}
export function calendarTurn(q, turns) {
  if (
    /比如|假如|举个例子|假设|如果|原稿|文案|举例|模拟面试|记住|请记|记一下|帮我记|提醒|日历|取消|删除|忘记|上次/.test(
      q,
    )
  )
    return null;
  const labels = [...new Set(q.match(eventName) ?? [])];
  const stamps =
    q
      .replace(
        new RegExp("(?:不是|并非|别用)(?:" + times.source + ")", "g"),
        "",
      )
      .match(times) || [];
  const known = new Map(turns.flatMap((t) => t.events || []));
  const last = turns.at(-1);
  if (
    labels.length === 1 &&
    known.has(labels[0]) &&
    /没有|不去|不参加|没安排/.test(q) &&
    !/有没有|为什么|怎么|吗|[？?]/.test(q)
  ) {
    return {
      answer: "这次聊天里，" + labels[0] + "的时间暂时不定。",
      events: [[labels[0], null]],
    };
  }
  if (
    last?.pending &&
    labels.length === 1 &&
    !stamps.length &&
    known.has(labels[0]) &&
    !scheduleQuestion.test(q)
  ) {
    stamps.push(last.pending);
  }
  if (scheduleQuestion.test(q) && !stamps.length) {
    const selected = labels.length
      ? labels
      : last?.events && known.size === 1
        ? [...known.keys()]
        : [];
    if (selected.length && selected.every((name) => known.has(name))) {
      if (selected.some((name) => !known.get(name)))
        return { answer: "这次聊天里还没确定新时间。" };
      return summarize(selected.map((name) => [name, known.get(name)]));
    }
    return null;
  }
  if (
    !stamps.length ||
    /[？?]|吗$|怎么样|如何|帮我|能不能|要不要|不一定|好像|或许|可能|假定|是不是|有没有|不去|没去|没有|取消|别去|担心|怎么办|为什么|怎么|不知道|没定|不确定|建议|准备什么/.test(
      q,
    )
  )
    return null;
  const changing = revise.test(q) || !!last?.pending;
  if (changing && !labels.length && known.size > 1)
    return {
      answer: "你要改的是" + [...known.keys()].join("还是") + "？",
      pending: stamps.at(-1),
    };
  if (changing && !labels.length && known.size === 1 && last?.events)
    labels.push([...known.keys()][0]);
  if (!labels.length) return null;
  if (labels.length > 1 && labels.length !== stamps.length)
    return { answer: "能分别说一下" + labels.join("和") + "的时间吗？" };
  const pairs = labels.map((label, i) => {
    let value = labels.length === 1 ? stamps.at(-1) : stamps[i];
    if (changing && !day.test(value) && clock.test(value)) {
      const original = known.get(label) || "";
      const period = /凌晨|早上|上午|中午|下午|晚上|傍晚/;
      const keepPeriod =
        !period.test(value) && !/^(?:1[3-9]|2[0-3])/.test(value);
      value =
        (original.match(day)?.[0] || "") +
        (keepPeriod ? original.match(period)?.[0] || "" : "") +
        value;
    }
    return [label, value];
  });
  return summarize(pairs, changing);
}
export function savedEvents(value) {
  const row = calendarTurn(value, []);
  return row?.events;
}

// Follow the candidate's reply, without treating it as a query for past notes.
function audience(text) {
  const focus = text.match(
    /(?:给|服务于?|面向|针对|帮助|用户(?:群体)?是|为)([^，。！?？,]{2,26}?)(?:使用|用的?|找|做|解决|提供|打造|设计|开发|准备|[，,。！？]|$)/,
  )?.[1];
  if (focus) return focus.replace(/^主要是/, "");
  if (text.length <= 16 && !/我|产品|工具|助手/.test(text)) return text;
  return "";
}
export function interviewTurn(text, prev) {
  if (
    !prev?.interview ||
    !text ||
    /^(结束|暂停|退出|停止)(?:模拟)?面试/.test(text)
  )
    return null;
  if (/怎么答|怎么说|没想好|不会答|不知道|提示|没有思路/.test(text))
    return {
      answer: "先挑一个真实用户。回忆一下，你在哪一刻发现他需要帮助？",
      interview: 1,
    };
  if (
    /[？?]|^(?:什么是|讲讲|为什么|如何|帮我|写一|给我|改成|换个|介绍|说说)/.test(
      text,
    )
  )
    return null;
  const stage = prev.interview;
  const target =
    stage === 1 ? audience(text.replace(/[。！]$/, "")) : prev.target;
  const prompts = [
    target
      ? target + "在什么场景下最需要帮助？"
      : "能举一个真实用户遇到困难的例子吗？",
    "如果没有你的产品，他们原来是怎么解决这个问题的？",
    "和原来的方法相比，哪一步的变化最明显？",
    "你用什么数据来确认这个变化对用户有帮助？",
    "如果重新做一次，你会优先验证哪个假设？",
  ];
  if (stage > prompts.length)
    return {
      answer:
        "这一轮聊到了用户、场景和效果。试着用一句话收尾，说清你给用户带来的改变。",
    };
  return { answer: prompts[stage - 1], interview: stage + 1, target };
}
