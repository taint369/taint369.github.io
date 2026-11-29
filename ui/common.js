// Tiện ích dùng chung cho popup và dashboard.
export const $ = (id) => document.getElementById(id);

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const f0 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const f2 = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const nf = (v) => f0.format(v);
export const nf2 = (v) => f2.format(v);
export const dash = (v, f) => (v === null || v === undefined ? "–" : f(v));

/** Gửi lệnh tới service worker và trả về dữ liệu, hoặc ném lỗi. */
export async function send(msg) {
  const r = await chrome.runtime.sendMessage(msg);
  if (!r) throw new Error("Service worker không phản hồi, thử lại sau giây lát.");
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

export function fmtTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("vi-VN", { hour12: false });
}
