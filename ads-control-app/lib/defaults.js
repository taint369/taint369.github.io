// Cấu hình mặc định. Người dùng chỉnh trong tab "Cài đặt" của dashboard.
export const DEFAULT_CONFIG = {
  mode: "mock", // "mock" = dữ liệu mẫu, "live" = Meta Marketing API
  currency: "VND",
  timezone_offset_hours: 7, // múi giờ của TÀI KHOẢN QUẢNG CÁO
  sync_days: 30,
  sync_interval_minutes: 30,
  auto_actions: false, // false = dry-run: chỉ ghi "sẽ làm gì"
  meta: {
    access_token: "",
    ad_account_id: "",
    api_version: "v23.0",
    budget_offset: 1, // VND = 1, USD = 100
    conversion_action_types: ["omni_purchase", "purchase", "lead", "onsite_conversion.lead_grouped"],
    // Loại hành động Meta trả về, dùng để đếm tin nhắn / bình luận (kiểm tra lại với Ads Manager của bạn)
    message_action_types: ["onsite_conversion.messaging_conversation_started_7d", "onsite_conversion.total_messaging_connection"],
    comment_action_types: ["comment"],
    extra_result_action_types: [], // loại khác muốn tính là "kết quả", vd. "post_reaction", "link_click" (cộng dồn)
    // Đăng nhập bằng Facebook (OAuth): token tự làm mới, không cần dán tay
    login_method: "token", // "token" = dán tay, "oauth" = đăng nhập bằng Facebook
    app_id: "",
    fb_user_id: "", // ID số Facebook của người đăng nhập (đối chiếu khi đăng nhập lại)
    fb_user_name: "",
    token_expires_at: 0, // ms, chỉ dùng cho oauth
  },
  // Luật nhanh: tự tắt campaign khi đã tiêu đủ số tiền mà không có kết quả nào
  quick_stop: {
    enabled: true,
    spend: 200000, // mức chung do bạn đặt (trong cửa sổ ngày bên dưới); 200.000 chỉ là giá trị khởi đầu
    window_days: 1, // 1 = trong ngày hôm nay
    count: ["messages", "comments", "conversions"], // những gì được tính là "có kết quả"
    // Mức riêng theo TÊN campaign: [{ match: "Flash Sale", spend: 500000 }]. Tên chứa từ khoá là khớp
    // (không phân biệt hoa/thường và dấu); nhiều mục cùng khớp thì lấy từ khoá dài nhất. Ưu tiên hơn mức chung.
    by_name: [],
    only_listed: false, // true = chỉ áp dụng cho campaign có tên khớp một mục trong by_name
  },
  // Luật nhanh 2: tự tắt campaign khi chi phí trung bình mỗi tin nhắn quá cao (sau khi đã có đủ tin nhắn để tính trung bình)
  msg_cost_stop: {
    enabled: false,
    max_cost: 50000, // chi phí tối đa mỗi tin nhắn do bạn đặt; 50.000 chỉ là giá trị khởi đầu
    min_messages: 5, // chỉ xét khi đã có ít nhất ngần này tin nhắn (tránh tắt oan vì mẫu quá ít)
    window_days: 1,
    by_name: [], // [{ match: "Spa", max_cost: 30000 }]: mức riêng theo tên campaign
    only_listed: false,
  },
  // Giữ chi tiêu chưa thanh toán cách "ngưỡng thanh toán" của tài khoản một khoảng an toàn bằng cách đặt giới hạn chi tiêu tài khoản
  spend_guard: {
    enabled: false,
    margin: 100000, // dừng cách ngưỡng thanh toán ngần này (đơn vị tiền tệ của tài khoản)
    threshold: 0, // 0 = đọc ngưỡng từ Facebook; > 0 = dùng số bạn nhập (khi Facebook không trả ngưỡng)
  },
  telegram: { bot_token: "", chat_id: "" },
  rules: [
    {
      name: "CPA quá cao",
      window_days: 2,
      condition: { metric: "cpa", op: ">", value: 200000 },
      min_spend: 300000,
      action: "alert",
    },
    {
      name: "Chi tiêu mà không ra kết quả",
      window_days: 2,
      condition: { metric: "any_result", op: "<", value: 1 }, // kết quả = tin nhắn + bình luận + chuyển đổi
      min_spend: 500000,
      action: "alert",
    },
    {
      name: "Vượt ngân sách ngày",
      window_days: 1,
      condition: { metric: "budget_used_pct", op: ">=", value: 115 },
      min_spend: 0,
      action: "alert",
    },
    {
      name: "CTR thấp",
      window_days: 3,
      condition: { metric: "ctr", op: "<", value: 0.8 },
      min_spend: 200000,
      action: "alert",
    },
    {
      name: "ROAS thấp - tạm dừng",
      window_days: 3,
      condition: { metric: "roas", op: "<", value: 1.5 },
      min_spend: 500000,
      action: "pause",
    },
    {
      name: "ROAS tốt - tăng ngân sách 20%",
      window_days: 3,
      condition: { metric: "roas", op: ">=", value: 4 },
      min_spend: 500000,
      action: "scale_budget",
      budget_pct: 20,
      max_daily_budget: 2000000,
    },
  ],
};

// Tiền tệ không có phần lẻ: Meta tính ngân sách theo đơn vị đầy đủ (offset 1). Còn lại thường là 100.
const ZERO_DECIMAL = new Set(["VND", "JPY", "KRW", "CLP", "ISK", "PYG", "UGX", "XAF", "XOF"]);
export const budgetOffsetFor = (currency) => (ZERO_DECIMAL.has(String(currency).toUpperCase()) ? 1 : 100);

export const METRICS = [
  "spend", "impressions", "clicks", "conversions", "revenue", "messages", "comments", "any_result",
  "ctr", "cpc", "cpm", "cpa", "roas", "budget_used_pct", "cost_per_message",
];
export const RESULT_TYPES = ["messages", "comments", "conversions", "extra"];
export const QUICK_RULE_NAME = "Tự tắt: tiêu đủ tiền mà không có kết quả";
export const MSG_COST_RULE_NAME = "Tự tắt: chi phí mỗi tin nhắn quá cao";
export const OPS = [">", ">=", "<", "<="];
export const ACTIONS = ["alert", "pause", "scale_budget"];

/** Gộp cấu hình đã lưu với mặc định (không làm mất khoá mới khi nâng cấp). */
export function mergeConfig(saved) {
  const d = structuredClone(DEFAULT_CONFIG);
  if (!saved || typeof saved !== "object") return d;
  const out = { ...d, ...saved };
  out.meta = { ...d.meta, ...(saved.meta || {}) };
  out.telegram = { ...d.telegram, ...(saved.telegram || {}) };
  out.quick_stop = { ...d.quick_stop, ...(saved.quick_stop || {}) };
  out.spend_guard = { ...d.spend_guard, ...(saved.spend_guard || {}) };
  out.msg_cost_stop = { ...d.msg_cost_stop, ...(saved.msg_cost_stop || {}) };
  if (!Array.isArray(saved.rules)) out.rules = d.rules;
  return out;
}

/** Kiểm tra danh sách luật; trả về chuỗi lỗi hoặc null. */
export function validateRules(rules) {
  if (!Array.isArray(rules)) return "Luật phải là một mảng JSON.";
  for (const [i, r] of rules.entries()) {
    const at = `Luật #${i + 1}`;
    if (!r || typeof r !== "object") return `${at}: không phải đối tượng.`;
    if (!r.name || typeof r.name !== "string") return `${at}: thiếu "name".`;
    if (!Number.isInteger(r.window_days) || r.window_days < 1) return `${at}: "window_days" phải là số nguyên ≥ 1.`;
    const c = r.condition;
    if (!c || !METRICS.includes(c.metric)) return `${at}: "condition.metric" phải thuộc ${METRICS.join(", ")}.`;
    if (!OPS.includes(c.op)) return `${at}: "condition.op" phải thuộc ${OPS.join(" ")}.`;
    if (typeof c.value !== "number") return `${at}: "condition.value" phải là số.`;
    if (r.min_messages != null && typeof r.min_messages !== "number") return `${at}: "min_messages" phải là số.`;
    if (r.min_spend != null && typeof r.min_spend !== "number") return `${at}: "min_spend" phải là số.`;
    if (!ACTIONS.includes(r.action || "alert")) return `${at}: "action" phải thuộc ${ACTIONS.join(", ")}.`;
    if (r.action === "scale_budget" && typeof r.budget_pct !== "number") return `${at}: scale_budget cần "budget_pct" (số).`;
    if (r.result_types != null && (!Array.isArray(r.result_types) || r.result_types.some((t) => !RESULT_TYPES.includes(t)))) {
      return `${at}: "result_types" phải là mảng gồm ${RESULT_TYPES.join(", ")}.`;
    }
    if (r.campaign_ids != null && !Array.isArray(r.campaign_ids)) return `${at}: "campaign_ids" phải là mảng ID.`;
    if (r.campaign_names != null && (!Array.isArray(r.campaign_names) || r.campaign_names.some((n) => typeof n !== "string" || !n.trim()))) {
      return `${at}: "campaign_names" phải là mảng từ khoá tên campaign (chuỗi).`;
    }
  }
  return null;
}

/** Kiểm tra luật nhanh; trả về chuỗi lỗi hoặc null. */
export function validateQuickStop(q) {
  if (!(q.spend > 0)) return "Luật tự tắt: số tiền chi tiêu phải lớn hơn 0.";
  if (!Number.isInteger(q.window_days) || q.window_days < 1 || q.window_days > 30) return "Luật tự tắt: số ngày phải từ 1 đến 30.";
  if (!Array.isArray(q.count) || !q.count.length || q.count.some((t) => !RESULT_TYPES.includes(t))) {
    return "Luật tự tắt: hãy chọn ít nhất một loại kết quả để tính.";
  }
  const seen = new Set();
  for (const e of q.by_name || []) {
    const key = String(e.match ?? "").trim().toLowerCase();
    if (!key) return "Luật tự tắt: có dòng chưa nhập tên campaign.";
    if (!(Number(e.spend) > 0)) return `Luật tự tắt: số tiền của “${e.match}” phải lớn hơn 0.`;
    if (seen.has(key)) return `Luật tự tắt: “${e.match}” bị nhập trùng.`;
    seen.add(key);
  }
  if (q.only_listed && !(q.by_name || []).length) return "Luật tự tắt: đã chọn “chỉ áp dụng cho campaign trong danh sách” nhưng danh sách đang trống.";
  return null;
}

/** Kiểm tra luật chi phí mỗi tin nhắn; trả về chuỗi lỗi hoặc null. */
export function validateMsgCostStop(q) {
  const T = "Luật chi phí mỗi tin nhắn";
  if (!(q.max_cost > 0)) return `${T}: mức chi phí tối đa phải lớn hơn 0.`;
  if (!Number.isInteger(q.min_messages) || q.min_messages < 1) return `${T}: số tin nhắn tối thiểu phải là số nguyên ≥ 1.`;
  if (!Number.isInteger(q.window_days) || q.window_days < 1 || q.window_days > 30) return `${T}: số ngày phải từ 1 đến 30.`;
  const seen = new Set();
  for (const e of q.by_name || []) {
    const key = String(e.match ?? "").trim().toLowerCase();
    if (!key) return `${T}: có dòng chưa nhập tên campaign.`;
    if (!(Number(e.max_cost) > 0)) return `${T}: mức của “${e.match}” phải lớn hơn 0.`;
    if (seen.has(key)) return `${T}: “${e.match}” bị nhập trùng.`;
    seen.add(key);
  }
  if (q.only_listed && !(q.by_name || []).length) return `${T}: đã chọn “chỉ áp dụng cho campaign trong danh sách” nhưng danh sách đang trống.`;
  return null;
}

/** Kiểm tra cấu hình giới hạn chi tiêu tài khoản; trả về chuỗi lỗi hoặc null. */
export function validateSpendGuard(g) {
  if (!(Number(g.margin) >= 0)) return "Giới hạn chi tiêu tài khoản: khoảng cách an toàn phải là số ≥ 0.";
  if (!(Number(g.threshold) >= 0)) return "Giới hạn chi tiêu tài khoản: ngưỡng thanh toán nhập tay phải là số ≥ 0 (0 = đọc từ Facebook).";
  if (Number(g.threshold) > 0 && Number(g.margin) >= Number(g.threshold)) return "Giới hạn chi tiêu tài khoản: khoảng cách an toàn phải nhỏ hơn ngưỡng thanh toán.";
  return null;
}
