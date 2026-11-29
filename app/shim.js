// Lớp tương thích: cho phép dùng nguyên mã của tiện ích Chrome (lib/, ui/) trong trình duyệt điện thoại.
// Thay thế chrome.storage, chrome.identity, chrome.notifications, chrome.runtime bằng API web.
globalThis.__ADS_WEB__ = true; // lib/meta.js dùng cờ này để tránh preflight CORS

const PREFIX = "adsctl:";
const mem = new Map(); // dự phòng khi localStorage bị chặn (chế độ riêng tư...)
const rd = (k) => {
  try { const v = localStorage.getItem(PREFIX + k); return v == null ? undefined : JSON.parse(v); }
  catch { return mem.get(k); }
};
const wr = (k, v) => {
  try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { mem.set(k, structuredClone(v)); }
};
const rm = (k) => { try { localStorage.removeItem(PREFIX + k); } catch { /* bỏ qua */ } mem.delete(k); };

const changeListeners = [];
const fireChanged = () => queueMicrotask(() => changeListeners.forEach((f) => { try { f({}, "local"); } catch { /* bỏ qua */ } }));

const storage = {
  async get(keys) {
    const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
    const out = {};
    for (const k of list) { const v = rd(k); if (v !== undefined) out[k] = v; }
    return out;
  },
  async set(obj) { for (const [k, v] of Object.entries(obj)) wr(k, v); fireChanged(); },
  async remove(keys) { for (const k of (Array.isArray(keys) ? keys : [keys])) rm(k); fireChanged(); },
};

// ---------- Địa chỉ trả về của đăng nhập Facebook ----------
const oauthUrl = () => new URL("oauth.html", location.href).href;
const isStandalone = () =>
  (globalThis.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
const FB_PENDING = "adsctl:fb_pending_state", FB_RESUME = "adsctl:fb_resume";

/**
 * Đăng nhập Facebook:
 *  - Trình duyệt thường: cửa sổ bật lên (popup), kết quả gửi về bằng postMessage.
 *  - App đã cài ra màn hình chính (iPhone/Android): chuyển hẳn trang sang Facebook, quay lại oauth.html rồi về app;
 *    lần gọi sau đó trả ngay kết quả đã lưu (đổi state cho khớp lần gọi mới sau khi tự kiểm tra state cũ).
 */
async function launchWebAuthFlow({ url, interactive }) {
  const reqState = new URL(url).searchParams.get("state");
  // 1) Có kết quả đăng nhập vừa quay về từ Facebook?
  try {
    const saved = JSON.parse(localStorage.getItem(FB_RESUME) || "null");
    localStorage.removeItem(FB_RESUME);
    if (saved && Date.now() - saved.ts < 10 * 60e3) {
      const u = new URL(saved.href);
      const frag = new URLSearchParams(u.hash.replace(/^#/, "").split("#")[0]);
      if (frag.get("state") && frag.get("state") === localStorage.getItem(FB_PENDING)) {
        localStorage.removeItem(FB_PENDING);
        frag.set("state", reqState);
        return u.origin + u.pathname + "#" + frag.toString();
      }
    }
  } catch { /* bỏ qua, mở đăng nhập mới */ }

  if (!interactive) throw new Error("Đăng nhập im lặng không dùng được trên web; cần đăng nhập lại bằng tay.");
  try {
    localStorage.setItem(FB_PENDING, reqState);
    localStorage.setItem("adsctl:fb_appid", new URL(url).searchParams.get("client_id") || ""); // để điền lại khi quay về
  } catch { /* bỏ qua */ }

  if (isStandalone()) {
    location.assign(url); // rời trang; kết quả nhận ở lần mở sau
    return new Promise(() => {});
  }
  const win = window.open(url, "fbauth", "width=520,height=720");
  if (!win) {
    location.assign(url); // popup bị chặn: chuyển hẳn trang
    return new Promise(() => {});
  }
  return new Promise((resolve, reject) => {
    const done = (fn) => { clearInterval(t); removeEventListener("message", onMsg); fn(); };
    const onMsg = (e) => {
      if (e.origin !== location.origin || !e.data?.fbOauth) return;
      try { localStorage.removeItem(FB_PENDING); } catch { /* bỏ qua */ }
      done(() => resolve(e.data.fbOauth));
    };
    addEventListener("message", onMsg);
    const t = setInterval(() => { if (win.closed) done(() => reject(new Error("Bạn đã đóng cửa sổ đăng nhập."))); }, 500);
  });
}

// ---------- Thông báo ----------
const notifications = {
  create(_id, o) {
    const opts = typeof _id === "string" ? o : _id;
    try {
      if ("Notification" in globalThis && Notification.permission === "granted") {
        new Notification(opts.title, { body: opts.message, icon: opts.iconUrl });
      }
    } catch { /* iOS yêu cầu service worker; bỏ qua */ }
  },
  clear() {},
  onClicked: { addListener() {} },
};

// ---------- Lệnh (thay cho service worker) ----------
let handler = null;
export const setHandler = (fn) => { handler = fn; };

globalThis.chrome = {
  storage: { local: storage, onChanged: { addListener: (f) => changeListeners.push(f) } },
  identity: { getRedirectURL: oauthUrl, launchWebAuthFlow },
  notifications,
  runtime: {
    id: "web-app",
    getURL: (p) => new URL(p, location.href).href,
    async sendMessage(msg) {
      try { return { ok: true, data: await handler(msg) }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
  },
};
