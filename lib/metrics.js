export const ZERO = { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0, messages: 0, comments: 0, extra: 0 };
const SUM_KEYS = Object.keys(ZERO);
const DEFAULT_RESULT_TYPES = ["messages", "comments", "conversions"];

/**
 * resultTypes: những loại được tính vào "any_result" (kết quả bất kỳ),
 * chọn trong messages | comments | conversions | extra.
 */
export function derive(s, dailyBudget = null, days = 1, resultTypes = DEFAULT_RESULT_TYPES) {
  const spend = s.spend || 0;
  const imp = s.impressions || 0;
  const clk = s.clicks || 0;
  const conv = s.conversions || 0;
  const rev = s.revenue || 0;
  return {
    spend, impressions: imp, clicks: clk, conversions: conv, revenue: rev,
    messages: s.messages || 0,
    comments: s.comments || 0,
    any_result: resultTypes.reduce((a, t) => a + (s[t] || 0), 0),
    ctr: imp ? (clk / imp) * 100 : null,
    cpc: clk ? spend / clk : null,
    cpm: imp ? (spend / imp) * 1000 : null,
    cpa: conv ? spend / conv : null,
    cost_per_message: (s.messages || 0) ? spend / s.messages : null,
    // ROAS chỉ có nghĩa khi campaign có theo dõi doanh thu
    roas: spend && rev ? rev / spend : null,
    budget_used_pct: dailyBudget ? (spend / (dailyBudget * days)) * 100 : null,
  };
}

function add(a, r) {
  for (const k of SUM_KEYS) a[k] += r[k] || 0; // dữ liệu cũ chưa có messages/comments/extra
}

/** Cộng dồn số liệu theo campaign trong khoảng [start, end] (chuỗi YYYY-MM-DD). */
export function aggregate(daily, start, end) {
  const out = {};
  for (const r of daily) {
    if (r.date < start || r.date > end) continue;
    add((out[r.campaign_id] ??= { ...ZERO }), r);
  }
  return out;
}

export function dailyTotals(daily, start, end) {
  const out = {};
  for (const r of daily) {
    if (r.date < start || r.date > end) continue;
    add((out[r.date] ??= { ...ZERO }), r);
  }
  return out;
}

// ---- Ngày giờ (theo múi giờ tài khoản quảng cáo) ----
export function todayISO(cfg, nowMs = Date.now()) {
  return new Date(nowMs + cfg.timezone_offset_hours * 3600e3).toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
