// Client giả lập: sinh dữ liệu mẫu để dùng thử khi chưa có token Meta.
import { addDays } from "./metrics.js";

// id, tên, trạng thái, ngân sách ngày, CPM, CTR %, tỉ lệ chuyển đổi, giá trị đơn (0 = lead)
const DEFAULTS = [
  ["1001", "Remarketing - Giỏ hàng bỏ quên", "ACTIVE", 500000, 100000, 2.0, 0.055, 550000],
  ["1002", "Prospecting - Lookalike 1%", "ACTIVE", 1000000, 50000, 1.5, 0.03, 350000],
  ["1003", "Lead Form - Khóa học online", "ACTIVE", 400000, 60000, 1.5, 0.05, 0],
  ["1004", "Test Creative - Video 15s", "ACTIVE", 300000, 50000, 0.4, 0.03, 400000],
  ["1005", "Flash Sale 11.11", "ACTIVE", 800000, 80000, 1.8, 0.035, 400000],
  ["1006", "Brand Awareness", "PAUSED", 200000, 30000, 0.9, 0.0, 0],
  // Chiến dịch tin nhắn: không có "chuyển đổi", kết quả là tin nhắn + bình luận (hôm nay 0 để minh hoạ luật tự tắt)
  ["1007", "Messenger - Khuyến mãi Spa", "ACTIVE", 350000, 55000, 1.6, 0.0, 0, "message"],
];

function seed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
function rngFrom(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class MockClient {
  /** store: { get(key, fallback), set(obj) } */
  constructor(store) { this.store = store; }

  async _state() {
    let s = await this.store.get("mockState", null);
    let changed = !s;
    s ??= {};
    for (const c of DEFAULTS) {
      if (!s[c[0]]) { s[c[0]] = { id: c[0], name: c[1], status: c[2], budget: c[3] }; changed = true; }
    }
    if (changed) await this.store.set({ mockState: s });
    return s;
  }

  async getCampaigns() {
    const s = await this._state();
    return Object.values(s).map((c) => ({
      id: c.id, name: c.name, status: c.status, effective_status: c.status, daily_budget: c.budget,
    }));
  }

  async getDailyInsights(since, until) {
    const state = await this._state();
    const rows = [];
    for (const [cid, , status0, , cpm, ctr, cvr, aov, kind] of DEFAULTS) {
      const budget = state[cid].budget;
      for (let d = since; d <= until; d = addDays(d, 1)) {
        const rnd = rngFrom(seed(`${cid}-${d}`));
        const u = (lo, hi) => lo + (hi - lo) * rnd();
        const daysAgo = Math.round((Date.parse(until) - Date.parse(d)) / 86400e3);
        let spendF = u(0.85, 1.0), cCvr = cvr;
        if (cid === "1003" && daysAgo <= 1) cCvr = cvr * 0.2;         // CPA tăng vọt 2 ngày gần nhất
        if (cid === "1005" && daysAgo === 0) spendF = 1.18 * u(0.98, 1.02); // chi vượt ngân sách hôm nay
        if (status0 === "PAUSED" && cid === "1006") spendF = daysAgo < 20 ? 0 : spendF;
        const spend = budget * spendF;
        const imp = Math.floor((spend / cpm) * 1000);
        const clicks = Math.floor(imp * (ctr / 100) * u(0.9, 1.1));
        const conv = Math.round(clicks * cCvr * u(0.85, 1.15));
        const revenue = aov ? conv * aov * u(0.9, 1.1) : 0;
        // Tin nhắn / bình luận: chiến dịch tin nhắn có nhiều tin nhắn, ngoại trừ hôm nay (minh hoạ chiến dịch "đốt tiền")
        const isMsg = kind === "message";
        const messages = isMsg && daysAgo > 0 ? Math.round(clicks * 0.08 * u(0.8, 1.2)) : 0;
        const comments = isMsg && daysAgo === 0 ? 0 : Math.round(clicks * 0.02 * u(0.5, 1.5));
        if (Math.round(spend) > 0) {
          rows.push({ campaign_id: cid, date: d, spend: Math.round(spend), impressions: imp, clicks,
                      conversions: conv, revenue: Math.round(revenue), messages, comments, extra: 0 });
        }
      }
    }
    return rows;
  }

  async getBilling() {
    const b = (await this.store.get("mockBilling", null)) || { cap: 0 };
    // Minh hoạ: ngưỡng 5.000.000, đã chi chưa thanh toán 4.800.000
    return { balance: 4_800_000, spent: 120_000_000, threshold: 5_000_000, cap: b.cap };
  }
  async setSpendCap(amount) { await this.store.set({ mockBilling: { cap: amount } }); }

  async setStatus(id, status) {
    const s = await this._state(); s[id].status = status; await this.store.set({ mockState: s });
  }
  async setDailyBudget(id, amount) {
    const s = await this._state(); s[id].budget = amount; await this.store.set({ mockState: s });
  }
}
