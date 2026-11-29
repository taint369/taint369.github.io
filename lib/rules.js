// Bộ máy luật: kiểm tra chỉ số, cảnh báo và (tuỳ chọn) tự thực thi hành động.
import { MSG_COST_RULE_NAME, QUICK_RULE_NAME } from "./defaults.js";
import { addDays, aggregate, derive } from "./metrics.js";
import { bestMatch, matchesAny } from "./names.js";

const CMP = {
  ">": (a, b) => a > b, ">=": (a, b) => a >= b,
  "<": (a, b) => a < b, "<=": (a, b) => a <= b,
};
const NAMES = {
  cpa: "CPA", roas: "ROAS", ctr: "CTR", cpc: "CPC", cpm: "CPM", spend: "Chi tiêu",
  conversions: "Chuyển đổi", budget_used_pct: "% ngân sách đã dùng", clicks: "Clicks",
  impressions: "Lượt hiển thị", revenue: "Doanh thu",
  cost_per_message: "Chi phí mỗi tin nhắn",
  messages: "Tin nhắn", comments: "Bình luận", any_result: "Kết quả (tin nhắn/bình luận/chuyển đổi)",
};

/** Danh sách luật thực tế = luật tuỳ chỉnh + luật nhanh "tiêu đủ tiền mà không có kết quả" (nếu bật). */
export function effectiveRules(cfg) {
  const rules = [...cfg.rules];
  const q = cfg.quick_stop;
  if (q?.enabled) {
    rules.push({
      name: QUICK_RULE_NAME,
      window_days: q.window_days || 1,
      condition: { metric: "any_result", op: "<", value: 1 },
      min_spend: q.spend,
      spend_by_name: q.by_name || [], // mức riêng theo tên campaign do người dùng đặt
      only_listed: !!q.only_listed,
      action: "pause",
      result_types: q.count,
    });
  }
  const mc = cfg.msg_cost_stop;
  if (mc?.enabled) {
    rules.push({
      name: MSG_COST_RULE_NAME,
      window_days: mc.window_days || 1,
      condition: { metric: "cost_per_message", op: ">", value: mc.max_cost },
      min_messages: mc.min_messages || 1,
      value_by_name: (mc.by_name || []).map((e) => ({ match: e.match, value: Number(e.max_cost) })),
      only_listed: !!mc.only_listed,
      action: "pause",
    });
  }
  return rules;
}
const nf = (v, d = 0) => v.toLocaleString("vi-VN", { maximumFractionDigits: d });

function fmt(metric, v) {
  if (metric === "ctr" || metric === "budget_used_pct") return nf(v, 1) + "%";
  if (metric === "roas") return nf(v, 2) + "x";
  return nf(v);
}

const isActive = (c) => (c.effective_status || c.status) === "ACTIVE";

async function doAction(cfg, client, rule, c) {
  const action = rule.action || "alert";
  const live = !!cfg.auto_actions;
  if (action === "alert") return "Chỉ cảnh báo";
  if (action === "pause") {
    if (!live) return "DRY-RUN: sẽ tạm dừng campaign (bật tự động thực thi để chạy thật)";
    try {
      await client.setStatus(c.id, "PAUSED");
      c.status = c.effective_status = "PAUSED";
      return "Đã tạm dừng campaign";
    } catch (e) { return "Lỗi khi tạm dừng: " + e.message; }
  }
  if (action === "scale_budget") {
    const budget = c.daily_budget;
    if (!budget) return "Bỏ qua: campaign không có ngân sách ngày (ngân sách đặt ở ad set hoặc trọn đời)";
    let next = Math.round(budget * (1 + (rule.budget_pct || 0) / 100));
    if (rule.max_daily_budget) next = Math.min(next, rule.max_daily_budget);
    if (next === Math.round(budget)) return "Bỏ qua: ngân sách đã ở mức tối đa";
    if (!live) return `DRY-RUN: sẽ đổi ngân sách ngày ${nf(budget)} → ${nf(next)}`;
    try {
      await client.setDailyBudget(c.id, next);
      c.daily_budget = next;
      return `Đã đổi ngân sách ngày ${nf(budget)} → ${nf(next)}`;
    } catch (e) { return "Lỗi khi đổi ngân sách: " + e.message; }
  }
  return "Hành động không hợp lệ: " + action;
}

/**
 * Chạy toàn bộ luật. Mỗi (ngày, campaign, luật) chỉ kích hoạt tối đa 1 lần/ngày.
 * Thay đổi `campaigns` và `alerts` tại chỗ; trả về danh sách sự kiện mới.
 */
export async function runChecks({ cfg, campaigns, daily, alerts }, client, notify, today) {
  const events = [];
  const seen = new Set(alerts.map((a) => `${a.date}|${a.campaign_id}|${a.rule}`));
  const cur = cfg.currency;

  for (const rule of effectiveRules(cfg)) {
    const days = rule.window_days || 1;
    const agg = aggregate(daily, addDays(today, -(days - 1)), today);
    const { metric, op } = rule.condition;
    const scope = rule.campaign_ids?.length ? new Set(rule.campaign_ids.map(String)) : null;

    for (const c of campaigns.filter(isActive)) {
      if (scope && !scope.has(String(c.id))) continue;
      if (rule.campaign_names?.length && !matchesAny(c.name, rule.campaign_names)) continue;
      // Số tiền theo tên campaign (nếu có mục khớp) ưu tiên hơn mức chung
      let minSpend = rule.min_spend ?? 0;
      if (rule.spend_by_name?.length) {
        const hit = bestMatch(c.name, rule.spend_by_name);
        if (hit) minSpend = Number(hit.spend);
        else if (rule.only_listed) continue;
      }
      // Ngưỡng riêng theo tên campaign (nếu có mục khớp) ưu tiên hơn ngưỡng chung
      let value = rule.condition.value;
      if (rule.value_by_name?.length) {
        const hit = bestMatch(c.name, rule.value_by_name);
        if (hit) value = Number(hit.value);
        else if (rule.only_listed) continue;
      }
      const s = agg[c.id];
      if (!s) continue;
      const m = derive(s, c.daily_budget, days, rule.result_types);
      if (m.spend < minSpend) continue;
      if (rule.min_messages && m.messages < rule.min_messages) continue; // chưa đủ tin nhắn để tính trung bình
      const v = m[metric];
      if (v == null || !CMP[op](v, value)) continue;

      const key = `${today}|${c.id}|${rule.name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const message = `[${rule.name}] ${c.name}: ${NAMES[metric] || metric} = ${fmt(metric, v)} ` +
        `(ngưỡng ${op} ${fmt(metric, value)}) · chi tiêu ${nf(m.spend)} ${cur}` +
        (rule.min_messages ? `, ${nf(m.messages)} tin nhắn` : "") + ` trong ${days} ngày`;
      const result = await doAction(cfg, client, rule, c);
      alerts.unshift({
        id: crypto.randomUUID(), created_at: new Date().toISOString(), date: today,
        campaign_id: c.id, campaign_name: c.name, rule: rule.name, message,
        action: rule.action || "alert", action_result: result,
      });
      events.push({ rule: rule.name, campaign: c.name, result, message });
      await notify(`${message}\n→ ${result}`, { title: rule.name, campaign: c.name });
    }
  }
  if (alerts.length > 300) alerts.length = 300;
  return events;
}
