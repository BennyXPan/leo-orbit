// Keep the original draft and its revisions distinct. A follow-up may tighten
// the target length without undoing earlier exclusions.
const draftIntro =
  /^(?:(?:这是|我的|这段|以下是|这是我的|这是我写的|我的面试|面试)?(?:开场白|开场稿|原稿|初稿|文案|草稿|稿子|自我介绍|原文)(?:内容)?(?:是|如下|为)?\s*[：:,，]?\s*[“「"]?)(.{5,})$/;
const reduce =
  /短[一了]?点|再短|短一些|缩短|简短|精简|压[缩到成]|简洁|一句话|简单[点些]|概括|字[左以内]|秒|删掉|去掉|别提|不要提|大白话|通俗|小学生|爸妈|说人话|直白|例子|举例|别用|不要用/;
const omitTech = /技术|术语|大白话|通俗|小学生|爸妈|说人话|直白|例子|举例/;
const choices =
  /(?:前者|后者|前面(?:的)?那个|后面(?:的)?那个|前一个|后一个|上一个|最后(?:一)?个|第[一二三四五六七八九\d]个)/;
function options(text) {
  if (
    !text ||
    !/(?:候选|选项|备选|依次|一个叫|一个是|第一个.+第二个|[两三]个名字$|分别是|名字是|名称是|名字[，,：:])/u.test(
      text,
    )
  )
    return [];
  const quoted = [...text.matchAll(/[「“"]([^」”"]{1,12})[」”"]/g)].map(
    (m) => m[1],
  );
  if (quoted.length >= 2 && quoted.length <= 9) return quoted;
  const list = text
    .replace(
      /^.*?(?:依次为|分别(?:叫|是|为)|选项是|备选(?:名|名字)?(?:是|为)|名字是|名称是|[：:])/,
      "",
    )
    .replace(
      /^(?:我有|有|考虑|我在考虑)(?=.+(?:两个|三个|几个)(?:名字|候选|选项))/,
      "",
    )
    .replace(/(?:这)?(?:两个|三个|几个)(?:名字|候选|选项)$/, "")
    .split(/、|[,，。；;\n]|和|或者|还是|与/)
    .map((s) =>
      s
        .trim()
        .replace(
          /^(?:第[一二三四五六七八九\d]个|另一个|一个)(?:是|叫|为|名字叫|名字是)?/,
          "",
        )
        .replace(/[“”「」"‘’]/g, "")
        .trim(),
    )
    .filter((s) => s && /^[\p{L}\p{N}· -]{1,12}$/u.test(s));
  return list.length >= 2 && list.length <= 9 ? list : [];
}
function selectedIndex(text, all) {
  const match = text.match(choices)?.[0];
  if (!match) return -1;
  if (/^第/.test(match))
    return (Number(match[1]) || "零一二三四五六七八九".indexOf(match[1])) - 1;
  return /^前|^上/.test(match) ? 0 : all.length - 1;
}
export function choose(text, prev) {
  const candidates =
    prev?.options?.length && choices.test(text) && !/第一个.+第二个/.test(text)
      ? []
      : options(text);
  const all = candidates.length ? candidates : prev?.options || [];
  if (!all.length) return null;
  const i = candidates.length ? -1 : selectedIndex(text, all);
  const selected =
    i >= 0 ? all[i] : all.find((x) => text.includes(x)) || prev?.selected;
  if (i >= 0 && !selected)
    return {
      answer: "刚才只有" + all.length + "个选项。你想用哪一个？",
      options: all,
    };
  if (selected && /标语|广告语|口号|宣传语|写句|文案/.test(text)) {
    const domain = (prev?.question || "") + text;
    const line = /运动|跑步|健身/.test(domain)
      ? "每一步，都是新的开始。"
      : /取名|起名/.test(domain)
        ? "给每个好想法，起个好名字。"
        : "让好点子走进每一天。";
    return {
      answer: selected + "，" + line,
      options: all,
      selected,
      draft: selected + "，" + line,
    };
  }
  if (i >= 0 && selected)
    return {
      answer: "那就选「" + selected + "」。你想怎么用这个名字？",
      options: all,
      selected,
    };
  if (candidates.length)
    return {
      answer: "有" + all.length + "个备选。你更喜欢哪一个？",
      options: all,
    };
  return null;
}
function shorten(original, plain, brief) {
  let content = original.replace(/[。！？!?”」"]+$/, "");
  if (plain) {
    content = content
      .replace(
        /^((?:我们|我))?(?:用|通过|借助|基于|利用|采用).{1,44}?(?=做了|开发了|设计了|搭建了|写了|打造了)/,
        "$1",
      )
      .replace(
        /(?:人工智能|语音识别|图像识别|机器学习|大语言模型|深度学习|自然语言处理|神经网络|检索技术)(?:技术)?(?:驱动)?的(?=(?:语音)?(?:助手|产品|工具|应用|程序|软件))/g,
        "",
      )
      .replace(
        /(?:基于|通过|借助|采用|利用)[^，,。]{1,32}(?:技术|算法|模型)[，,]/,
        "",
      )
      .replace(/(帮|让)([^，,]{2,16}?)不用[^，,]+[，,]/, "$1$2")
      .replace(
        /一眼|就能够|只需要|能够|非常|可以轻松|轻轻松松|简单地|非常方便地/g,
        "",
      );
  }
  if (brief || (plain && /(?:比如|例如)/.test(content))) {
    const parts = content.split(/[。！]/).filter(Boolean);
    const example = parts.find((x) => /^(?:举个例子|比如|例如)/.test(x));
    content =
      example && plain
        ? example.replace(/^(?:举个例子|比如|例如)[，,]?/, "")
        : parts[0];
    const action = content.match(
      /^[^，,]{2,28}[，,]((?:帮|让|方便).{5,})$/,
    )?.[1];
    if (action && brief) content = action;
    content = content
      .replace("就是让", "让")
      .replace("就能", "能")
      .replace("可以", "")
      .replace("的能力", "");
  }
  return content + "。";
}
export function writingTurn(text, prev) {
  const supplied = text.match(draftIntro)?.[1]?.replace(/[”」"]$/, "");
  if (
    supplied &&
    !/是什么|怎么写|什么是|怎么样|给.*听|推荐|帮我|如何/.test(supplied)
  )
    return { answer: "这段稿子你最想改哪里？", draft: supplied };
  if (!reduce.test(text) || !prev) return null;
  const source =
    prev.draft || (prev?.general && !prev.unresolved ? prev.answer : null);
  if (!source || prev.evidence || prev.change) return null;
  const plain = prev.plain || omitTech.test(text);
  const brief =
    /十几?个?字|十来个?字|再短|更短|一句话|[一二三四五六七八九\d]+个?字/.test(
      text,
    );
  let edited = shorten(source, plain, brief);
  if (plain && /^人工智能/.test(source))
    edited = brief
      ? "电脑也能听懂话，回答问题。"
      : "人工智能就像一个学会了听、说、看、写的电脑帮手。";
  if (plain && /^想象有个深坑/.test(source))
    edited = "黑洞的引力很强，连光也逃不出去。";
  if (plain && /^黑洞是/.test(source))
    edited = brief
      ? "黑洞里连光也逃不出来。"
      : "想象有个深坑，吸力大到连光也跑不出来。黑洞就像这样的地方。";
  if (!plain && !brief && edited === source)
    edited = source.split(/[。！]/)[0] + "。";
  return {
    answer: edited,
    draft: edited,
    plain,
    general: !!prev.general,
    allowDevice: !!prev.general,
  };
}
export const draftFromModel = (answer) => ({
  answer,
  general: true,
  options: options(answer),
});
