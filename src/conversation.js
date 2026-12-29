// The microphone session outlives individual recognition service connections.
// Keep finalized phrases until the speaker has really finished their turn.
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/leo/g, "利奥")
    .replace(/[^\p{L}\p{N}]/gu, "");
export function isPlayback(text, line) {
  const heard = normalize(text),
    sent = normalize(line);
  if (!heard || !sent) return false;
  if (sent.includes(heard) || heard === sent) return true;
  if (heard.length < 5) return false;
  let hits = 0;
  for (let i = 1; i < heard.length; i++)
    if (sent.includes(heard.slice(i - 1, i + 1))) hits++;
  return hits / (heard.length - 1) > 0.72;
}
const errors = {
  "not-allowed": "麦克风权限已关闭。允许访问后可以重试。",
  "service-not-allowed": "此浏览器未允许语音识别，请改用键盘。",
  "audio-capture": "找不到可用的麦克风，请检查设备。",
  "language-not-supported": "此浏览器暂不支持中文识别。",
  network: "语音识别服务连接失败。请稍后重试，或改用键盘。",
};
export function startConversation({
  Recognition,
  track,
  interim,
  submit,
  echo,
  fail,
  level,
  status,
  delay = () => 1,
}) {
  let service = null,
    closed = false,
    sendTimer,
    connectTimer,
    speechTimer,
    errorsInRow = 0,
    flaps = 0;
  let buffer = "",
    partial = "",
    sentPreview = "",
    network = 0,
    latestSound = -Infinity;
  function cancelSend() {
    clearTimeout(sendTimer);
    sendTimer = undefined;
  }
  const muteService = () => {
    const prev = service;
    service = null;
    if (!prev) return;
    prev.onstart =
      prev.onerror =
      prev.onend =
      prev.onresult =
      prev.onspeechstart =
      prev.onspeechend =
        null;
    try {
      prev.abort();
    } catch {}
  };
  function close() {
    if (closed) return;
    closed = true;
    cancelSend();
    clearTimeout(connectTimer);
    clearTimeout(speechTimer);
    muteService();
    const hadCaption = !!(buffer || partial);
    buffer = partial = sentPreview = "";
    level.current = 0;
    if (hadCaption) interim("");
  }
  function failure(msg) {
    if (closed) return;
    close();
    fail(msg);
  }
  function commit() {
    if (closed) return;
    const value = (buffer + partial).trim();
    if (!value) return;
    cancelSend();
    clearTimeout(speechTimer);
    // The user may submit before the engine confirms an interim hypothesis.
    // Remember just that unresolved text until the same slots become final.
    sentPreview = normalize(partial);
    latestSound = -Infinity;
    buffer = partial = "";
    level.current = 0;
    interim("");
    if (!echo(value)) submit(value);
  }
  function settle() {
    cancelSend();
    const value = buffer + partial;
    if (!value) return;
    // Incomplete and longer thoughts get more time than short questions.
    const pending =
      partial ||
      /(?:[，、：,]|然后|但是|还有|比如|那个|就是|因为|如果|我想|我的|请问|能不能|以及|和|呃|嗯|关于|一下这个)[。！？]?$/u.test(
        value,
      );
    const pause = pending
      ? 2150
      : value.length > 22
        ? 1560
        : value.length > 10
          ? 1200
          : 920;
    const wait = Math.round(pause * delay());
    const limit = performance.now() + wait + 2000;
    // Ambient noise cannot hold a completed question indefinitely. A manual
    // commit bypasses this grace period and cancels any scheduled retry.
    const sendWhenQuiet = () => {
      if (closed) return;
      const now = performance.now();
      if (now < limit && now - latestSound < 280) {
        sendTimer = setTimeout(
          sendWhenQuiet,
          Math.min(320, Math.ceil(limit - now)),
        );
      } else commit();
    };
    sendTimer = setTimeout(sendWhenQuiet, wait);
  }
  function restart(problem) {
    if (closed) return;
    muteService();
    clearTimeout(speechTimer);
    sentPreview = "";
    if (partial) {
      buffer += partial;
      partial = "";
    }
    // Reopening a recognition service is not a new speech event.
    if (buffer && sendTimer === undefined) settle();
    if (problem === "network") {
      if (++network > 3) return failure(errors.network);
      status("语音服务重连中");
    } else if (problem && problem !== "no-speech" && problem !== "aborted") {
      if (errors[problem] || ++errorsInRow > 2)
        return failure(errors[problem] || "语音识别暂不可用，请重试。");
    }
    clearTimeout(connectTimer);
    // Some engines emit both error and end. Old handlers are detached first.
    const retry =
      problem === "network"
        ? [0, 450, 1100, 2250][network]
        : Math.min(1800, 140 * Math.pow(2, Math.min(4, flaps)));
    connectTimer = setTimeout(connect, retry);
  }
  function connect() {
    if (closed) return;
    if (track?.readyState === "ended") return failure(errors["audio-capture"]);
    const startedAt = performance.now();
    let rec;
    try {
      rec = new Recognition();
      service = rec;
      rec.lang = "zh-CN";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      let cursor = 0,
        lastFinal = "",
        newSpeech = false;
      rec.onstart = () => {
        if (rec === service) status("");
      };
      rec.onspeechstart = () => {
        if (rec !== service) return;
        newSpeech = true;
        sentPreview = "";
        cancelSend();
        clearTimeout(speechTimer);
        speechTimer = setTimeout(settle, 3600);
        if (!track) level.current = 0.48;
      };
      rec.onspeechend = () => {
        if (rec !== service) return;
        if (!track) level.current = 0;
        clearTimeout(speechTimer);
        if (sendTimer === undefined) settle();
      };
      rec.onresult = (e) => {
        if (rec !== service || closed) return;
        flaps = errorsInRow = network = 0;
        status("");
        clearTimeout(speechTimer);
        let final = "",
          temp = "";
        // Chromium returns cumulative slots, sometimes as fresh JS objects.
        // A different slot at index zero indicates a new list on other engines.
        const prior = e.results[cursor - 1];
        if (
          e.results.length < cursor ||
          (cursor &&
            e.resultIndex === 0 &&
            (!prior?.isFinal ||
              normalize(prior[0]?.transcript || "") !== lastFinal ||
              (newSpeech && e.results.length === 1)))
        )
          cursor = 0;
        newSpeech = false;
        let expected = sentPreview;
        for (let i = cursor; i < e.results.length; i++) {
          const item = e.results[i],
            value = item?.[0]?.transcript?.trim() || "",
            key = normalize(value);
          if (item.isFinal) {
            cursor = i + 1;
            lastFinal = key;
          }
          if (expected && key) {
            if (expected.startsWith(key)) {
              expected = expected.slice(key.length);
              if (item.isFinal) sentPreview = expected;
              continue;
            }
            expected = sentPreview = "";
          }
          if (!value || echo(value)) continue;
          if (item.isFinal) final += value;
          else temp += value;
        }
        // Empty results and echo-only corrections withdraw the old preview.
        // Identical repeats must not keep pushing back the silence deadline.
        if (!final && temp === partial) {
          if ((buffer || partial) && sendTimer === undefined) settle();
          return;
        }
        buffer += final;
        partial = temp;
        interim(buffer + partial);
        if (!track)
          level.current = temp
            ? Math.min(0.85, 0.25 + temp.length * 0.045)
            : buffer
              ? 0.18
              : 0;
        settle();
      };
      rec.onend = () => {
        if (rec !== service) return;
        flaps = performance.now() - startedAt < 550 ? flaps + 1 : 0;
        if (flaps > 7)
          return failure("浏览器无法保持语音连接，请重新点击麦克风。");
        restart();
      };
      rec.onerror = (e) => {
        if (rec === service) restart(e.error);
      };
      if (track?.readyState === "live") rec.start(track);
      else rec.start();
    } catch (err) {
      restart(err?.name === "NotAllowedError" ? "not-allowed" : "start");
    }
  }
  connect();
  return {
    close,
    commit,
    sound() {
      latestSound = performance.now();
    },
    get pending() {
      return !!(buffer || partial);
    },
  };
}
