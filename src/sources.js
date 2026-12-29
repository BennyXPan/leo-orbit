// One selected, read-only directory (or one batch of files) per browser.
// No network, no writes to user files. The handle never leaves this module.
const store = "source";
const readOnly = { mode: "read" };
const maxFiles = 100;
const maxChars = 500_000;
const ignored =
  /^(?:__MACOSX|__pycache__|node_modules|bower_components|cache|caches|build|dist|vendor|coverage|target|venv|site-packages|library|appdata|system volume information|temp|tmp|logs?)$/i;
const sensitive =
  /(?:password|passwd|passphrase|private[ _-]?key|secret|credentials?|token|api[ _-]?key|id_(?:rsa|ecdsa|ed25519)|cookies?|keychain|recovery[ _-]?code|密码|口令|密钥|私钥|助记词|凭证|令牌|身份证|银行卡)/i;
const secretContent =
  /(?:-----BEGIN [A-Z ]*PRIVATE[ ]KEY-----|(?:password|passwd|passphrase|secret|token|api[ _-]?key|access[ _-]?key|密码|口令|密钥|私钥|令牌|助记词)["'\s]*[:=：]\s*\S|bearer\s+\S{12,}|(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AKIA)[A-Za-z0-9_-]{14,}|\b[a-z][a-z0-9+.-]{0,15}:\/\/[^/\s:@]{1,256}:[^/\s@]{1,256}@)/i;

function blocked(name) {
  const n = name.normalize("NFKC").trim();
  return (
    !n ||
    /^[.~]/.test(n) ||
    /[\\/\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(n) ||
    ignored.test(n) ||
    sensitive.test(n)
  );
}

// Compare revisions inside a single transaction so a delayed scan in another
// tab cannot restore a folder after the user disconnects or replaces it.
async function record(operation = "read", value, expected) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("leo-orbit-source", 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        store,
        operation === "read" ? "readonly" : "readwrite",
      );
      const entry = tx.objectStore(store);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(tx.error || new Error("无法保存资料，请检查浏览器存储权限。"));
      if (operation === "clear") {
        // Keep only a revision marker to invalidate even a first import that
        // was still reading files when the user disconnected.
        entry.put({ revision: crypto.randomUUID() }, "current");
        return;
      }
      const req = entry.get("current");
      req.onsuccess = () => {
        result = req.result;
        if (operation !== "save" || expected !== result?.revision) return;
        try {
          result = { ...value, revision: crypto.randomUUID() };
          entry.put(result, "current");
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  } finally {
    db.close();
  }
}

async function permission(handle, renew) {
  try {
    if ((await handle.queryPermission(readOnly)) === "granted") return true;
    return renew && (await handle.requestPermission(readOnly)) === "granted";
  } catch {
    return false;
  }
}

function paused(source) {
  return { ...source, needsPermission: true };
}

export async function getSource() {
  const state = await record();
  if (!state?.source) return null;
  if (state.handle && !(await permission(state.handle, false)))
    return paused(state.source);
  return state.source;
}

async function scan(handle, files, previous) {
  if (handle && blocked(handle.name))
    throw new Error("请另选一个只存放普通文档的文件夹。");
  const source = {
    name: handle?.name || "本地文件",
    docs: [],
    checked: 0,
    skipped: 0,
    truncated: false,
    needsPermission: false,
    manual: !handle,
  };
  const existing = new Map(
    previous?.source?.docs.map((doc) => [doc.text, doc.id]),
  );
  const seen = new Set();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let remaining = maxChars,
    entries = 0,
    count = 0,
    bytes = 0,
    stop = false;

  async function walk(items, depth) {
    for await (const item of items) {
      if (stop || ++entries > 3000 || remaining === 0) {
        source.truncated = stop = true;
        break;
      }
      const name = item.name;
      // File inputs can supply relative paths even without a directory handle.
      const path =
        !handle &&
        item.webkitRelativePath &&
        item.webkitRelativePath.split("/");
      if (path && path.length > 8) {
        source.skipped++;
        source.truncated = true;
        continue;
      }
      if (blocked(name) || (path && path.some(blocked))) {
        source.skipped++;
        continue;
      }
      if (item.kind === "directory") {
        if (depth >= 6) {
          source.truncated = true;
          source.skipped++;
          continue;
        }
        try {
          await walk(item.values(), depth + 1);
        } catch (e) {
          if (e.name === "NotAllowedError") throw e;
          source.skipped++;
        }
        continue;
      }
      if (!/\.(?:txt|md)$/i.test(name)) {
        source.skipped++;
        continue;
      }
      if (++count > maxFiles) {
        source.truncated = stop = true;
        break;
      }
      try {
        const file = handle ? await item.getFile() : item;
        if (file.size > 2_000_000 || bytes + file.size > 6_000_000) {
          source.skipped++;
          source.truncated = true;
          continue;
        }
        bytes += file.size;
        let text = decoder
          .decode(await file.arrayBuffer())
          .replace(/\r\n?/g, "\n")
          .trim();
        if (!text || text.includes("\0") || secretContent.test(text)) {
          source.skipped++;
          continue;
        }
        if (text.length > remaining) {
          text = text.slice(0, remaining).replace(/[\ud800-\udbff]$/, "");
          source.truncated = stop = true;
        }
        if (!text || seen.has(text)) {
          source.skipped++;
          continue;
        }
        seen.add(text);
        remaining -= text.length;
        source.docs.push({
          id: existing.get(text) || crypto.randomUUID(),
          title:
            name
              .replace(/\.(txt|md)$/i, "")
              .trim()
              .slice(0, 120) || "文档",
          text,
          updated: file.lastModified || Date.now(),
        });
      } catch (e) {
        if (e.name === "NotAllowedError") throw e;
        source.skipped++;
      }
    }
  }
  await walk(handle ? handle.values() : files, 0);
  source.docs.sort((a, b) => b.updated - a.updated);
  source.checked = Date.now();
  const saved = await record("save", { source, handle }, previous?.revision);
  return saved?.source || null;
}

export async function chooseSource() {
  if (typeof window.showDirectoryPicker !== "function") {
    throw new Error("当前浏览器不支持关联文件夹，请选择文件。");
  }
  // Call the picker synchronously from the click handler before any await.
  const handle = await window.showDirectoryPicker(readOnly);
  return scan(handle, null, await record());
}

export async function importFiles(files) {
  if (!files?.length) throw new DOMException("未选择文件", "AbortError");
  const previous = await record();
  return scan(null, files, previous);
}

export async function syncSource(renew = false) {
  const current = await record();
  if (!current?.handle) return current?.source || null;
  const { source, handle } = current;
  if (!(await permission(handle, renew))) return paused(source);
  try {
    return await scan(handle, null, current);
  } catch (e) {
    if (e.name === "NotAllowedError" || e.name === "NotFoundError")
      return paused(source);
    throw e;
  }
}

export async function disconnectSource() {
  await record("clear");
}
