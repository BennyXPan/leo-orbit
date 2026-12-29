// Public encyclopedia lookup only. No stored conversations, model keys or user profiles.
const burst = new Map();
const originList = new Set([
  "https://bennyxpan.github.io",
  "https://leo-orbit-bxp.vercel.app",
]);
const wiki = "https://zh.wikipedia.org";
const agent =
  "LeoOrbit/1.0 (https://leo-orbit-bxp.vercel.app; Wikipedia voice lookup)";
const spellings = new Map(
  [
    "OpenAI",
    "ChatGPT",
    "DeepSeek",
    "NVIDIA",
    "JavaScript",
    "SpaceX",
    "Elon Musk",
    "Steve Jobs",
    "Google",
    "YouTube",
    "GitHub",
    "iPhone",
    "iPad",
    "macOS",
    "Microsoft",
    "Windows",
    "Python",
    "Wi-Fi",
  ].map((name) => [name.toLowerCase(), name]),
);

// Send only an isolated public title. No search suggestions, fuzzy matching,
// pasted URLs, second clauses, personal questions, or account identifiers.
function articleName(question) {
  const term = question
    .normalize("NFKC")
    .trim()
    .replace(
      /^(?:你好\s*[,。]?\s*)?(?:leo(?=\s|[,。]|\p{Script=Han})\s*[,。]?\s*)?/iu,
      "",
    )
    .replace(/[。?!.]+$/u, "")
    .trim()
    .replace(
      /^(?:请问一下|请问|请|我想知道|我想了解一下|你知道|你能告诉我|能告诉我|告诉我|帮我查一下|帮我查查|帮我|给我)\s*[,]?\s*/u,
      "",
    )
    .replace(
      /^(?:给我|帮我|为我)?(?:简单|简要|用一句话)?(?:介绍一下|介绍下|介绍|解释一下|解释下|讲讲|说说|科普一下|查一下|查查|查询|搜索|什么是|什么叫做|什么叫|谁是|何为|what is |who is )\s*/iu,
      "",
    )
    .replace(/(?:吗|呢|呀|吧|啊)$/u, "")
    .replace(
      /(?:到底|究竟)?(?:是什么意思|是什么东西|是什么|是啥|是谁|指什么|什么意思|是做什么的|是干什么的)$/u,
      "",
    )
    .trim()
    .replace(/^[《“](.+)[》”]$/u, "$1")
    .replace(/\s+/g, " ")
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, "");
  if (
    !term ||
    term.length > 52 ||
    !/^[\p{L}\p{N}][\p{L}\p{N} .·・'’+\-()]*$/u.test(term)
  )
    return null;
  if (
    /我|你|您|咱|隐私|密码|口令|密钥|验证码|手机号码?|邮箱|住址|简历|个人资料|聊天记录|上次|刚才|今天|明天|现在|最新|什么|是谁|怎么|如何|为什么|哪[个里儿]|多少|请问|帮忙|介绍一下|记住|最近|本地|电脑里|文件夹|未公开|个人项目|用户资料|联系方式|会议记录|工作记录|个人信息|家庭地址|银行卡|身份证|账号|账户|私密|客户资料|电话号|收件人|住在哪|在哪里|在哪儿|多少钱|几点|刚刚|回忆一下|记忆里|提醒|搜索一下/u.test(
      term,
    )
  )
    return null;
  if (
    /\d{7,}|(?:^| )(?:(?:my|our|your|me|i|password|phone|address|secret|token)(?: |$)|(?:sk|ghp)-)|(?:^|[a-z0-9])\.[a-z]{2,}(?:$| )/i.test(
      term,
    )
  )
    return null;

  return spellings.get(term.toLowerCase()) || term;
}

function spokenIntro(text) {
  // TextExtracts gives plain text. Drop pronunciation, dates in brackets,
  // citation numbers and long lists of honorifics before picking complete sentences.
  let lead = text.split(/\n\s*\n|==/u)[0].slice(0, 600);
  for (let i = 0; i < 4 && /[（(]/u.test(lead); i++) {
    lead = lead.replace(/[（(][^()（）]*[)）]/gu, "");
  }
  lead = lead
    .replace(/\[\d+(?:[-–,，]\d+)*\]/g, "")
    .replace(/(?:，(?:CH|CBE|FRS|FRSA|OM|KBE|OBE)\b)+/g, "")
    .replace(/\s+/g, " ")
    .replace(/，是一(?=种|类|位)/g, "是一")
    .trim();
  if (
    !lead ||
    /(?:可以指|可能指|可以是指|主要指|通常指以下|消歧[义義])/.test(
      lead.slice(0, 50),
    )
  )
    return null;
  const sentences = lead.match(/[^。！？]+[。！？]/gu) || [];
  let answer = "";
  for (const sentence of sentences.slice(0, 2)) {
    if (answer.length >= 42 || (answer && answer.length + sentence.length > 95))
      break;
    if (sentence.length > 78) {
      // Prefer the end of a defining clause over a list of dates, jobs or names.
      const rest = sentence.slice(18);
      const cut = rest.search(
        /；|，(?:曾任|并于[0-9]|于[0-9]|总部|后于[0-9]|现任|历任)/u,
      );
      if (cut >= 0 && cut < 90) {
        answer += sentence.slice(0, 18 + cut).trim() + "。";
        break;
      }
    }
    if (answer.length + sentence.length > 145) break;
    answer += sentence.trim();
  }
  if (
    !answer &&
    !sentences.length &&
    lead.length <= 115 &&
    !/[，、：:；…]$/.test(lead)
  ) {
    answer = lead + "。";
  }
  if (
    !answer ||
    answer.length < 7 ||
    !/\p{Script=Han}/u.test(answer) ||
    /[<>{}[\]()（）]|…/.test(answer)
  )
    return null;
  return answer;
}

// A match must be the original title or the end of an explicit MediaWiki
// normalization, script conversion, or redirect chain. Never pick a search hit.
function matchesTitle(query, term, page) {
  let current = term;
  for (const changes of [query.normalized, query.converted, query.redirects]) {
    for (const change of changes || []) {
      if (change.from === current) current = change.to;
    }
  }
  return page.title === current || page.varianttitles?.["zh-cn"] === term;
}

async function encyclopedia(term) {
  const url = new URL("/w/api.php", wiki);
  url.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    titles: term,
    prop: "extracts|pageprops|info",
    inprop: "varianttitles",
    variant: "zh-cn",
    converttitles: "1",
    redirects: "1",
    ppprop: "disambiguation",
    exintro: "1",
    explaintext: "1",
    exchars: "400",
  });
  const result = await fetch(url, {
    headers: {
      "User-Agent": agent,
      "Accept-Language": "zh-CN, zh-Hans;q=0.9",
      Accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(4400),
  });
  if (!result.ok) throw new Error("Wikipedia unavailable");
  const data = await result.json();
  if (data.error || !Array.isArray(data.query?.pages))
    throw new Error("Unexpected response");
  const pages = data.query.pages;
  const page = pages[0];
  if (
    pages.length !== 1 ||
    !page ||
    page.ns !== 0 ||
    !(page.pageid > 0) ||
    page.missing ||
    page.invalid ||
    Object.hasOwn(page.pageprops || {}, "disambiguation") ||
    data.query.redirects?.some((item) => item.tofragment) ||
    !page.title ||
    !matchesTitle(data.query, term, page) ||
    typeof page.extract !== "string"
  )
    return null;
  const title =
    page.varianttitles?.["zh-cn"] ||
    page.varianttitles?.["zh-hans"] ||
    page.title;
  if (/消歧[义義]|列表$/.test(title)) return null;
  const answer = spokenIntro(page.extract);
  if (!answer) return null;
  const source =
    wiki + "/zh-cn/" + encodeURIComponent(page.title.replace(/ /g, "_"));
  return { answer, source, title };
}

export default async function ask(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");
  const origin = req.headers.origin;
  if (!originList.has(origin)) return res.status(403).end();
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (
    req.method !== "POST" ||
    !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")
  )
    return res.status(405).end();
  if (Number(req.headers["content-length"]) > 4096)
    return res.status(413).end();
  const q =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!q || q.length > 420) return res.status(400).end();
  const ip =
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-real-ip"] ||
    "anonymous";
  const period = Math.floor(Date.now() / 60000);
  if (burst.size > 2048) burst.clear();
  const limit = burst.get(ip);
  const count = limit?.period === period ? limit.count + 1 : 1;
  burst.set(ip, { count, period });
  if (count > 12) return res.status(429).end();
  const term = articleName(q);
  if (!term) return res.status(404).json({ error: "not_found" });
  try {
    const result = await encyclopedia(term);
    if (!result) return res.status(404).json({ error: "not_found" });
    return res.status(200).json(result);
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError")
      return res.status(504).json({ error: "timeout" });
    return res.status(503).json({ error: "unavailable" });
  }
}
