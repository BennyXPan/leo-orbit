// Public Pages has no account, API key or model server. Use an already
// installed browser model. Only a user gesture in Settings can install packs.
const model = (language) => ({
  expectedInputs: [{ type: "text", languages: [language] }],
  expectedOutputs: [{ type: "text", languages: [language] }],
});
const direct = { language: "zh", engines: [["LanguageModel", model("zh")]] };
const bridge = {
  language: "en",
  engines: [
    ["LanguageModel", model("en")],
    ["Translator", { sourceLanguage: "zh", targetLanguage: "en" }],
    ["Translator", { sourceLanguage: "en", targetLanguage: "zh" }],
  ],
};
const isReady = (state) => state === "available";

async function inspect(profile) {
  try {
    const states = await Promise.all(
      profile.engines.map(([name, options]) =>
        globalThis[name].availability(options),
      ),
    );
    if (
      states.some(
        (s) => !["available", "downloadable", "downloading"].includes(s),
      )
    )
      return null;
    return { ...profile, ready: states.every(isReady), states };
  } catch {
    return null;
  }
}

export async function deviceStatus() {
  if (!globalThis.LanguageModel?.availability) return null;
  const main = await inspect(direct);
  if (main?.ready) return main;
  const bilingual = await inspect(bridge);
  return bilingual?.ready ? bilingual : main || bilingual;
}

function dispose(engine) {
  try {
    engine?.destroy?.();
  } catch {
    /* already released by the browser */
  }
}

export async function prepareDevice(profile, signal, progress) {
  // Start one missing component per gesture, as required by some browsers.
  const i = profile.states.findIndex((s) => !isReady(s));
  if (i < 0) return;
  const [name, options] = profile.engines[i];
  const engine = await globalThis[name].create({
    ...options,
    signal,
    monitor(m) {
      m.addEventListener("downloadprogress", (e) =>
        progress(Math.min(100, Math.round(e.loaded * 100))),
      );
    },
  });
  dispose(engine);
}
const secret =
  /密码|住址|验证码|密钥|银行卡|手机号|身份证|(?:password|access.token|api.key)|\d{7,}/i;
const invalid =
  /https?:|<[^>]+>|我(?:记得|知道你)|你(?:曾经|上次|喜欢|之前|正在|的名字是)|(?:我会|我帮你|已|成功).{0,8}(?:添加|提醒|安排|发送|写入|删除|保存|记下|设置|创建|查过|更改)/;

async function generate(q, history, signal) {
  const profile = await deviceStatus();
  if (!profile?.ready || signal.aborted) return null;
  const zh = profile.language === "zh";
  const handles = [];
  const create = async (i, config = {}) => {
    signal.throwIfAborted();
    const [name, options] = profile.engines[i];
    const handle = await globalThis[name].create({
      ...options,
      signal,
      ...config,
    });
    if (signal.aborted) {
      dispose(handle);
      return signal.throwIfAborted();
    }
    handles.push(handle);
    return handle;
  };
  try {
    const input = zh ? null : await create(1);
    const translate = (text) => (zh ? text : input.translate(text, { signal }));
    const initialPrompts = [
      {
        role: "system",
        content: zh
          ? "你叫 Leo，用自然口语简短作答。接着上下文回答，有歧义时只追问一件事。不能查看个人记录或执行操作，不猜用户信息。只输出一两句中文。"
          : "You are Leo. Answer in one or two short conversational sentences, under 35 words. Follow the latest correction. If unclear, ask one short question. You cannot read files, remember personal facts or take actions. Do not infer identity. Plain text in English.",
      },
    ];
    for (const turn of history.slice(-3)) {
      if (
        typeof turn.q !== "string" ||
        typeof turn.answer !== "string" ||
        secret.test(turn.q + turn.answer)
      )
        continue;
      initialPrompts.push(
        { role: "user", content: await translate(turn.q.slice(0, 180)) },
        {
          role: "assistant",
          content: await translate(turn.answer.slice(0, 180)),
        },
      );
    }
    const session = await create(0, { initialPrompts });
    const answer = await session.prompt(await translate(q), { signal });
    if (!answer?.trim() || answer.length > 500) return null;
    const output = zh
      ? answer
      : await (await create(2)).translate(answer, { signal });
    const text = output.trim().replace(/^(?:Leo|助手)\s*[:：]\s*/i, "");
    if (
      !text ||
      text === q ||
      text.length > 180 ||
      !/\p{Script=Han}/u.test(text) ||
      secret.test(text) ||
      invalid.test(text)
    )
      return null;
    return text;
  } finally {
    handles.forEach(dispose);
  }
}

export async function deviceChat({ q, history = [], signal }) {
  if (
    signal?.aborted ||
    !globalThis.LanguageModel?.availability ||
    !q ||
    q.length > 500 ||
    secret.test(q)
  )
    return null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timedOut = new Promise((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(null), {
      once: true,
    }),
  );
  const timer = setTimeout(abort, 8500);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([
      generate(q, history, controller.signal),
      timedOut,
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
