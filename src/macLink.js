// This origin belongs to the user's running Leo app. Never probe it on load.
// Only a matching popup can transfer the port, and only after the user agrees.
export const MAC_ORIGIN = "http://127.0.0.1:8832";
export const MAC_APP = MAC_ORIGIN + "/?space=personal";
const closedMsg = "Mac 连接已断开。重新连接后才能继续提问。";
const abortError = () => new DOMException("已取消", "AbortError");

export function macEntry(host = window) {
  return new URL(host.location.href).searchParams.get("mac") === "1";
}

export function createMacLink(changed, host = window) {
  let state = macEntry(host) ? "intro" : "public";
  let popup,
    port,
    pending,
    poll,
    deadline,
    sequence = 0;

  function transition(next, message = "") {
    state = next;
    // A refresh must not switch a private session to public answering.
    // The URL stores only the selected mode, never a capability or question.
    try {
      const url = new URL(host.location.href);
      if (state === "public") url.searchParams.delete("mac");
      else url.searchParams.set("mac", "1");
      if (url.href !== host.location.href)
        host.history.replaceState(host.history.state, "", url);
    } catch {
      /* An embedded page may disallow replaceState. */
    }
    changed({ state, message });
  }

  function post(message) {
    try {
      port?.postMessage(message);
    } catch {
      close(closedMsg);
    }
  }

  function clearRequest() {
    const prev = pending;
    pending = null;
    if (prev) {
      clearTimeout(prev.timer);
      prev.signal?.removeEventListener("abort", prev.abort);
    }
    return prev;
  }

  function cancel() {
    const prev = clearRequest();
    if (!prev) return;
    prev.reject(abortError());
    post({ type: "cancel", id: prev.id });
  }

  function release() {
    host.removeEventListener("message", accept);
    clearInterval(poll);
    clearTimeout(deadline);
    const prev = clearRequest();
    if (prev) prev.reject(abortError());
    if (port) {
      const old = port;
      port = null;
      old.onmessage = old.onmessageerror = null;
      try {
        if (prev) old.postMessage({ type: "cancel", id: prev.id });
        old.postMessage({ type: "disconnect" });
      } catch {}
      old.close();
    }
    try {
      if (popup && !popup.closed) popup.close();
    } catch {}
    popup = null;
  }
  function close(message = closedMsg) {
    release();
    transition("disconnected", message);
  }
  function receive({ data }) {
    if (!data || state !== "connected") return;
    if (data.type === "disconnect" || popup?.closed) return close();
    if (!pending || data.id !== pending.id) return;
    if (data.type === "error") {
      clearRequest().reject(
        new Error(
          typeof data.message === "string" && data.message.trim()
            ? data.message
            : "Mac 暂时无法回答，请重试。",
        ),
      );
    } else if (
      data.type === "answer" &&
      typeof data.answer === "string" &&
      data.answer.trim()
    ) {
      // Explicit allowlist. A model response cannot become a public action,
      // a URL, a stored note, a follow-up command or a reason to call a tool.
      clearRequest().resolve({
        answer: data.answer,
        title: typeof data.title === "string" ? data.title : "",
        ...(data.mode === "云端对话" ? { cloud: true } : {}),
      });
    }
  }
  function accept(event) {
    if (
      state !== "pending" ||
      !popup ||
      popup.closed ||
      event.origin !== MAC_ORIGIN ||
      event.source !== popup ||
      event.data?.type !== "leo:connected" ||
      !event.ports?.[0]
    )
      return;
    clearTimeout(deadline);
    host.removeEventListener("message", accept);
    port = event.ports[0];
    port.onmessage = receive;
    port.onmessageerror = () => close();
    transition("connected");
  }
  function connect() {
    release();
    transition("pending");
    host.addEventListener("message", accept);
    try {
      popup = host.open(
        MAC_ORIGIN + "/leo-connect",
        "_blank",
        "popup=yes,width=480,height=630,resizable=yes,scrollbars=yes",
      );
    } catch {}
    if (!popup)
      return close("浏览器阻止了授权窗口。请允许本站弹窗，或直接打开本机版。");
    deadline = setTimeout(
      () => close("没有收到授权。请确认 Leo 已在这台 Mac 上启动。"),
      120000,
    );
    poll = setInterval(() => {
      if (!popup || popup.closed)
        close(state === "pending" ? "授权窗口已关闭，尚未连接。" : closedMsg);
    }, 600);
  }
  function ask(q, signal) {
    if (signal?.aborted) return Promise.reject(abortError());
    if (state !== "connected" || !port || !popup || popup.closed) {
      if (state === "connected") close();
      return Promise.reject(new Error(closedMsg));
    }
    cancel();
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        if (pending?.id !== id) return;
        clearRequest();
        reject(new Error("等待 Mac 回复超时，请重试。"));
        post({ type: "cancel", id });
      }, 180000);
      pending = { resolve, reject, signal, id, timer, abort: cancel };
      signal?.addEventListener("abort", cancel, { once: true });
      post({ type: "ask", id, q });
    });
  }
  return {
    get state() {
      return state;
    },
    connect,
    ask,
    disconnect() {
      if (state !== "public") close();
    },
    toPublic() {
      release();
      transition("public");
    },
    reset() {
      cancel();
      if (port) post({ type: "reset" });
    },
    release,
  };
}
