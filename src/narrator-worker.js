// No speech text is sent to the network. The model consumes Mandarin phoneme IDs.
const sampleRate = 22050;
let ort, session, lexicon, assetRoot, nameAudio;
let cancelled = 0;
const stops = new Map([
  ["。", 69],
  [".", 69],
  ["?", 70],
  ["!", 71],
  [",", 72],
  ["、", 72],
  [":", 72],
  [";", 72],
  ["—", 72],
  ["…", 72],
]);
const digits = "零一二三四五六七八九";
// Rare element glyphs outside the supplied dictionary, paired by pronunciation.
const rare = new Map(
  [..."𫓧𫟷𫟼𬬭𬬻𬭊𬭛𬭳𬭶"].map((c, i) => [c, "夫力达轮炉度波喜黑"[i]]),
);
const words = new Map(
  Object.entries({
    ai: "人工智能",
    agent: "智能体",
    agents: "智能体",
    openai: "欧朋诶艾",
    chatgpt: "恰特基皮踢",
    rag: "检索增强生成",
    tts: "语音合成",
    asr: "语音识别",
    llm: "大语言模型",
    api: "诶皮艾",
    cpu: "西皮优",
    gpu: "基皮优",
    token: "词元",
    tokens: "词元",
    python: "派森",
    github: "吉特哈布",
    javascript: "加瓦斯克里普特",
    embedding: "嵌入",
    prompt: "提示词",
    model: "模型",
  }),
);
const letters =
  "诶 比 西 迪 伊 艾弗 基 艾尺 艾 杰 开 艾勒 艾姆 恩 欧 皮 丘 阿尔 艾丝 踢 优 维 达不溜 艾克斯 歪 贼德".split(
    " ",
  );

function integer(str) {
  if (str.length > 12 || /^0/.test(str))
    return str.replace(/\d/g, (d) => digits[d]);
  let spoken = "";
  for (let pos = 0; pos < str.length; pos++) {
    const digit = Number(str[pos]);
    const place = str.length - pos - 1;
    if (digit) {
      if (pos && str[pos - 1] === "0" && !spoken.endsWith("零")) spoken += "零";
      if (digit !== 1 || place % 4 !== 1 || pos !== 0) spoken += digits[digit];
      spoken += ["", "十", "百", "千"][place % 4];
    }
    if (place === 8) spoken += "亿";
    if (place === 4 && !spoken.endsWith("亿")) spoken += "万";
  }
  return spoken;
}
function normalize(text) {
  return text
    .normalize("NFKC")
    .replace(/[𫓧𫟷𫟼𬬭𬬻𬭊𬭛𬭳𬭶]/gu, (c) => rare.get(c))
    .replace(
      /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/g,
      (_, y, m, d) => y + "年" + Number(m) + "月" + Number(d) + "日",
    )
    .replace(/(\d)\s*[-~至]\s*(?=\d)/g, "$1到")
    .replace(/\bAI\s*Agent(s?)\b/gi, "智能体")
    .replace(
      /(\d{4})年/g,
      (_, year) => year.replace(/\d/g, (d) => digits[d]) + "年",
    )
    .replace(/(-?\d+(?:\.\d+)?)%/g, "百分之$1")
    .replace(/(\d+(?:\.\d+)?)°C/gi, "$1摄氏度")
    .replace(/(\d+)°F/gi, "$1华氏度")
    .replace(/(\d+):(\d\d)/g, "$1点$2分")
    .replace(/[-−](?=\d)/g, "负")
    .replace(/\d+(?:\.\d+)?/g, (num) => {
      const [whole, frac] = num.split(".");
      return (
        integer(whole) +
        (frac ? "点" + frac.replace(/\d/g, (d) => digits[d]) : "")
      );
    })
    .toLowerCase()
    .replace(
      /[a-z]+/g,
      (word) =>
        words.get(word) ||
        [...word].map((s) => letters[s.charCodeAt(0) - 97]).join(""),
    )
    .replace(/[\n\r]+/g, "。")
    .replace(/[\s“”‘’"《》()【】\[\]·]/g, "")
    .replace(/[。!?,:;、—…]+/g, (s) => s[0]);
}

function encode(text) {
  const ids = [1]; // BOS. Each syllable and pause has one trailing pad.
  for (let i = 0; i < text.length;) {
    const pause = stops.get(text[i]);
    if (pause) {
      if (ids.length > 1) ids.push(pause, 0);
      i++;
      continue;
    }
    let size = Math.min(10, text.length - i);
    let match;
    for (; size > 0; size--) {
      match = lexicon[text.slice(i, i + size)];
      if (typeof match === "string") break;
    }
    if (!size) {
      if (/\p{Script=Han}/u.test(String.fromCodePoint(text.codePointAt(i))))
        throw new Error("Unknown spoken character");
      i++;
      continue;
    }
    // The compact dictionary stores one character per ID, offset by 48.
    for (let j = 0; j < match.length; j++) ids.push(match.charCodeAt(j) - 48);
    i += size;
  }
  if (ids.length < 5) throw new Error("No pronounceable characters");
  if (ids[ids.length - 2] < 69) ids.push(69, 0);
  ids.push(2);
  return BigInt64Array.from(ids, BigInt);
}

async function synthesize(text) {
  const ids = encode(text);
  const { output } = await session.run({
    input: new ort.Tensor("int64", ids, [1, ids.length]),
    input_lengths: new ort.Tensor(
      "int64",
      BigInt64Array.of(BigInt(ids.length)),
      [1],
    ),
    scales: new ort.Tensor("float32", Float32Array.of(0.48, 0.89, 0.26), [3]),
  });
  const samples = output.data;
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  if (!Number.isFinite(peak) || peak < 0.002)
    throw new Error("No speech output");
  const gain = Math.min(3, 0.9 / peak);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

// GitHub Pages may serve .gz as a raw file or apply HTTP Content-Encoding.
// Detect the actual bytes so an already-decoded response is never inflated twice.
async function unpack(root, file) {
  const response = await fetch(root + file, {
    cache: "force-cache",
    credentials: "omit",
    mode: "same-origin",
  });
  if (!response.ok) throw new Error("Offline voice asset unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes;
  if (typeof DecompressionStream === "function") {
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(reader).arrayBuffer());
  }
  const fallback = await import(/* @vite-ignore */ root + "fflate-0.8.2.mjs");
  return fallback.gunzipSync(bytes);
}

async function prepare(root) {
  assetRoot = root;
  const [runtime, dict, model, wasm] = await Promise.all([
    import(/* @vite-ignore */ root + "ort-1.23.2.mjs"),
    unpack(root, "zh-v1.json.gz"),
    unpack(root, "chaowen-83a526-int8.onnx.gz"),
    unpack(root, "ort-1.23.2.wasm.gz"),
  ]);
  ort = runtime;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.logLevel = "error";
  lexicon = JSON.parse(new TextDecoder().decode(dict));
  session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
  await synthesize("我在。");
}

function segment(text) {
  const chunks = [];
  while (text.length > 42) {
    let cut = 42;
    for (let i = 41; i >= 12; i--) {
      if (stops.has(text[i])) {
        cut = i + 1;
        break;
      }
    }
    chunks.push(text.slice(0, cut));
    text = text.slice(cut);
  }
  if (text) chunks.push(text);
  return chunks;
}

// Use /ˈliːoʊ/ for the standalone name. The Mandarin model does not have an
// English phone inventory. The short, gain-matched asset is also in the cues.
async function englishName() {
  if (!nameAudio) {
    const data = await unpack(assetRoot, "leo-en-1.pcm");
    nameAudio = Float32Array.from(
      new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2),
      (n) => n / 32768,
    );
  }
  // A standalone utterance transfers its buffer to the audio thread. Keep
  // the cached PCM owned by this worker for subsequent uses of the name.
  return nameAudio.slice();
}
function edge(samples, begin, end) {
  let i = 0,
    j = samples.length;
  while (i < j && Math.abs(samples[i]) < 0.005) i++;
  while (j > i && Math.abs(samples[j - 1]) < 0.005) j--;
  const y = samples.slice(Math.max(0, i - begin), j + end);
  for (let i = 0; i < Math.min(100, y.length / 2); i++) {
    y[i] *= i / 100;
    y[y.length - 1 - i] *= i / 100;
  }
  return y;
}
async function say(text, id) {
  const parts = [];
  const words = text.split(/(\bleo\b)/gi);
  for (const word of words) {
    if (!word || id <= cancelled) continue;
    if (/^leo$/i.test(word)) {
      parts.push(await englishName());
      continue;
    }
    const normalized = normalize(word);
    const punctuation = normalized.match(/^[。.,?!:;、—…]+/);
    if (parts.length && punctuation)
      parts.push(
        new Float32Array(/[。.!?]/.test(punctuation[0]) ? 4800 : 3300),
      );
    const line = normalized.replace(/^[。.,?!:;、—…]+/, "");
    if (!line) continue;
    for (const chunk of segment(line)) {
      if (id <= cancelled) return [];
      if (!/[\p{L}\p{N}]/u.test(chunk)) continue;
      const x = await synthesize(chunk);
      parts.push(words.length === 1 ? x : edge(x, 800, 450));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return parts;
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  const { id, action, root, text } = data;
  if (action === "cancel") {
    cancelled = data.through;
    return;
  }
  queue = queue
    .then(async () => {
      if (action === "prepare") {
        await prepare(root);
        self.postMessage({ id });
        return;
      }
      const parts = await say(text, id);
      if (id <= cancelled) return;
      if (!parts.length) throw new Error("Empty utterance");
      const samples =
        parts.length === 1
          ? parts[0]
          : new Float32Array(parts.reduce((n, part) => n + part.length, 0));
      if (parts.length > 1) {
        let offset = 0;
        for (const part of parts) {
          samples.set(part, offset);
          offset += part.length;
        }
      }
      self.postMessage({ id, samples, sampleRate }, [samples.buffer]);
    })
    .catch((error) =>
      self.postMessage({
        id,
        error: error.message || "Speech synthesis failed",
      }),
    );
};
