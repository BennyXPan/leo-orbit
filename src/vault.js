// Per-browser storage only. Private names and notes are never sent to the API.
let handle;
function database() {
  if (!handle)
    handle = new Promise((resolve, reject) => {
      const req = indexedDB.open("leo-orbit-local", 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("entries", {
          keyPath: "id",
        });
        store.createIndex("updated", "updated");
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("close another tab"));
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          handle = null;
        };
        resolve(req.result);
      };
    });
  return handle;
}
async function run(mode, op) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", mode),
      req = op(tx.objectStore("entries"));
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
export const readAll = () =>
  run("readonly", (s) => s.index("updated").getAll()).then((rows) =>
    rows.reverse(),
  );
export const save = (text, id = crypto.randomUUID()) =>
  run("readwrite", (s) =>
    s.put({ id, text: text.trim(), updated: Date.now() }),
  );
export const remove = (id) => run("readwrite", (s) => s.delete(id));
export const erase = () => run("readwrite", (s) => s.clear());
export const clean = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s、，,？?！!：:。“”]/gu, "");
export function relevant(query, items) {
  const q = clean(query)
    .replace(
      /^(?:帮我|查查|翻翻|找找|能不能|告诉我|你还记得|你记得|我之前说过|请问|我的|我|关于|记忆里|想问|想查)+/u,
      "",
    )
    .replace(
      /(?:有哪些|是什么|叫什么|[是在的]?什么时候|几点(?:开始)?|时间|周几|什么|在哪儿|在哪里|怎么|吗|呀|呢|吧|的)+$/u,
      "",
    );
  if (!q) return [];
  const terms = [...new Set(q.match(/[a-z0-9]+/g) || [])];
  for (let i = 1; i < q.length; i++)
    if (/[\u3400-\u9fff]/u.test(q[i - 1])) terms.push(q.slice(i - 1, i + 1));
  const common = new Set([
    "喜欢",
    "收藏",
    "项目",
    "准备",
    "在做",
    "怎么",
    "资料",
    "知道",
    "东西",
    "时间",
  ]);
  return items
    .map((row) => {
      const value = clean(row.text);
      if (value.includes(q)) return { row, score: 100 + q.length };
      const score = terms.reduce(
        (n, word) =>
          n + (value.includes(word) ? (common.has(word) ? 0.6 : 2) : 0),
        0,
      );
      return { row, score };
    })
    .filter((x) => x.score >= Math.max(1.9, terms.length * 0.36))
    .sort((a, b) => b.score - a.score || b.row.updated - a.row.updated)
    .map((x) => x.row);
}
