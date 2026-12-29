// Synthesis is local. Only the app's public, versioned model and runtime leave cache.
let worker;
let startup;
let seq = 0;
const pending = new Map();

function reset(instance, reason) {
  if (worker !== instance) return;
  worker.terminate();
  worker = startup = undefined;
  for (const ticket of pending.values()) {
    clearTimeout(ticket.timeout);
    ticket.reject(reason);
  }
  pending.clear();
}

function dispatch(action, payload, timeoutMs) {
  const instance = worker;
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timeout = setTimeout(
      () => reset(instance, new Error("Offline voice timeout")),
      timeoutMs,
    );
    pending.set(id, { resolve, reject, action, timeout });
    instance.postMessage({ id, action, ...payload });
  });
}

export async function prepare() {
  if (!startup) {
    const instance = new Worker(
      new URL("./narrator-worker.js", import.meta.url),
      { type: "module" },
    );
    worker = instance;
    instance.onerror = (event) =>
      reset(instance, new Error(event.message || "Voice worker unavailable"));
    instance.onmessageerror = () =>
      reset(instance, new Error("Voice worker message error"));
    instance.onmessage = ({ data }) => {
      const ticket = pending.get(data.id);
      if (!ticket) return;
      pending.delete(data.id);
      clearTimeout(ticket.timeout);
      if (data.error) {
        const error = new Error(data.error);
        ticket.reject(error);
        if (ticket.action === "prepare") reset(instance, error);
      } else {
        ticket.resolve(
          data.samples
            ? { samples: data.samples, sampleRate: data.sampleRate }
            : undefined,
        );
      }
    };
    const root = new URL("./narrator/", document.baseURI).href;
    startup = dispatch("prepare", { root }, 115000);
  }
  return startup;
}

let generation = 0;
export async function render(text) {
  if (typeof text !== "string" || !text.trim() || text.length > 640)
    throw new TypeError("Expected a short utterance");
  const epoch = generation;
  await prepare();
  if (epoch !== generation)
    throw new DOMException("Speech interrupted", "AbortError");
  return dispatch("render", { text }, 95000);
}

export function cancel() {
  generation++;
  for (const [id, ticket] of pending) {
    if (ticket.action !== "render") continue;
    pending.delete(id);
    clearTimeout(ticket.timeout);
    ticket.reject(new DOMException("Speech interrupted", "AbortError"));
  }
  worker?.postMessage({ action: "cancel", through: seq });
}
