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

// A browser translator may have a smaller *per-call* quota than the model.
// Retry whole paragraphs or sentence groups without shortening the answer.
async function translateFull(api, text, signal, progress) {
  signal.throwIfAborted();
  try {
    const translated = await api.translate(text, { signal });
    progress();
    return translated;
  } catch (error) {
    if (
      error?.name !== "QuotaExceededError" ||
      text.length < 2 ||
      signal.aborted
    )
      throw error;
    let cut = Math.ceil(text.length / 2);
    const split = text
      .slice(0, cut)
      .search(/(?:[.!?。？！]\s*|\s+)[^.!?。？！\s]*$/u);
    if (split > cut / 2) cut = split + 1;
    if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut++;
    if (cut >= text.length) throw error;
    const a = text.slice(0, cut);
    const b = text.slice(cut);
    const separator = /\n/.test(
      (a.match(/\s+$/u)?.[0] || "") + (b.match(/^\s+/u)?.[0] || ""),
    )
      ? "\n"
      : "";
    const left = a.trim()
      ? await translateFull(api, a.trim(), signal, progress)
      : "";
    const right = b.trim()
      ? await translateFull(api, b.trim(), signal, progress)
      : "";
    return left + separator + right;
  }
}

async function generate(q, history, signal, progress) {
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
    progress();
    return handle;
  };
  try {
    const input = zh ? null : await create(1);
    const translate = (text) =>
      zh ? text : translateFull(input, text, signal, progress);
    const initialPrompts = [
      {
        role: "system",
        content: zh
          ? "你叫 Leo。用自然中文接着上下文回答，按对方的要求和问题复杂程度决定详略。长回答用段落组织，讲清步骤、依据和例子。以最新纠正为准，有歧义时先确认。不能查看个人记录或执行操作，不猜用户信息。"
          : "You are Leo. Answer naturally, in as much detail as requested or necessary. Organize longer explanations in paragraphs with relevant examples. Follow the latest correction. If unclear, ask one short question. You cannot read files, remember personal facts or take actions. Do not infer identity. Plain text in English.",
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
        { role: "user", content: await translate(turn.q) },
        {
          role: "assistant",
          content: await translate(turn.answer),
        },
      );
    }
    const question = await translate(q);
    let answer;
    // The browser sets a context capacity. Drop old pairs first if a long
    // answer used the entire window; never clip the answer being read.
    for (;;) {
      signal.throwIfAborted();
      try {
        const session = await create(0, { initialPrompts });
        if (session.promptStreaming) {
          const chunks = [];
          for await (const chunk of session.promptStreaming(question, {
            signal,
          })) {
            signal.throwIfAborted();
            progress();
            chunks.push(chunk);
          }
          answer = chunks.join("");
        } else {
          answer = await session.prompt(question, { signal });
          progress();
        }
        break;
      } catch (error) {
        if (
          error?.name !== "QuotaExceededError" ||
          initialPrompts.length < 3 ||
          signal.aborted
        )
          throw error;
        initialPrompts.splice(1, 2);
      }
    }
    if (!answer?.trim()) return null;
    const output = zh
      ? answer
      : await translateFull(await create(2), answer, signal, progress);
    const text = output.trim().replace(/^(?:Leo|助手)\s*[:：]\s*/i, "");
    if (
      !text ||
      text === q ||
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
  let timer;
  const progress = () => {
    clearTimeout(timer);
    if (!controller.signal.aborted) timer = setTimeout(abort, 45000);
  };
  progress();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([
      generate(q, history, controller.signal, progress),
      timedOut,
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    abort();
    signal?.removeEventListener("abort", abort);
  }
}
