// Khởi động app: nạp lớp tương thích, dựng "service worker" trong trang, lên lịch đồng bộ khi app đang mở.
import { setHandler } from "./shim.js";
import * as svc from "../lib/service.js";
import * as S from "../lib/store.js";

let chain = Promise.resolve();
const serial = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

let timer = null;
const runSync = () => serial(svc.syncAndCheck);

async function schedule() {
  clearInterval(timer);
  const cfg = await S.getConfig();
  const every = Math.max(5, Number(cfg.sync_interval_minutes) || 30) * 60e3;
  timer = setInterval(() => tick(), 60e3);
  tick.every = every;
}
// Chỉ đồng bộ khi app đang hiển thị (điện thoại tạm dừng trang chạy nền) và đã quá hạn.
async function tick() {
  if (document.visibilityState !== "visible") return;
  const { cfg, state, onboarded } = await S.loadAll();
  if (!onboarded && cfg.mode !== "live") return;
  if (state.needsToken) return; // chờ người dùng đăng nhập lại, tránh báo lỗi lặp
  const last = state.lastSync ? Date.parse(state.lastSync) : 0;
  if (Date.now() - last < (tick.every || 30 * 60e3)) return;
  runSync().catch((e) => console.warn("[ads] đồng bộ lỗi:", e.message));
}
document.addEventListener("visibilitychange", tick);

setHandler(async (msg) => {
  switch (msg?.type) {
    case "sync": return runSync();
    case "reschedule": await schedule(); return {};
    case "setStatus":
      if (!["ACTIVE", "PAUSED"].includes(msg.status) || !msg.id) throw new Error("Dữ liệu không hợp lệ");
      return serial(() => svc.setCampaignStatus(String(msg.id), msg.status));
    case "clearCap": return serial(() => svc.removeSpendCap());
    case "reset": return serial(async () => { await S.clearData(); return {}; });
    default: throw new Error("Lệnh không hợp lệ");
  }
});

await schedule();
// Lần mở đầu tiên: tự bật hộp thoại kết nối (tiện ích làm việc này lúc cài đặt)
if (!(await S.loadAll()).onboarded && !location.hash) history.replaceState(null, "", "#setup");
await import("../ui/dashboard.js");

// Quay lại từ trang đăng nhập Facebook (app đã cài ra màn hình chính): tự bấm tiếp "Đăng nhập bằng Facebook"
if (localStorage.getItem("adsctl:fb_resume")) {
  setTimeout(() => {
    const a = document.getElementById("tdAppId");
    if (a && !a.value) a.value = localStorage.getItem("adsctl:fb_appid") || "";
    document.getElementById("tdFbLogin")?.click();
  }, 700);
}
tick();

// Cài app + chạy offline phần giao diện
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
