// Client cho Meta Marketing API, dùng fetch (cần host_permissions graph.facebook.com).
const GRAPH = "https://graph.facebook.com";

export class MetaError extends Error {
  /** auth = true khi cần người dùng nhập/đổi token (thiếu, hết hạn, sai, thiếu quyền). */
  constructor(message, { auth = false, code = null } = {}) {
    super(message);
    this.auth = auth;
    this.code = code;
  }
}

export class MetaClient {
  constructor(meta, { needAccount = true } = {}) {
    const { access_token, ad_account_id, api_version, budget_offset, conversion_action_types,
            message_action_types, comment_action_types, extra_result_action_types } = meta;
    if (!access_token) throw new MetaError("Chưa có access token Facebook.", { auth: true });
    if (needAccount && !ad_account_id) throw new MetaError("Chưa có ID tài khoản quảng cáo.", { auth: true });
    this.token = access_token.trim();
    const acc = (ad_account_id || "").trim();
    this.account = acc.startsWith("act_") || !acc ? acc : "act_" + acc;
    this.version = api_version || "v23.0";
    this.offset = budget_offset || 1; // đơn vị nhỏ nhất của tiền tệ
    this.convTypes = conversion_action_types?.length ? conversion_action_types : ["omni_purchase", "purchase", "lead"];
    this.msgTypes = message_action_types?.length ? message_action_types
      : ["onsite_conversion.messaging_conversation_started_7d", "onsite_conversion.total_messaging_connection"];
    this.commentTypes = comment_action_types?.length ? comment_action_types : ["comment"];
    this.extraTypes = extra_result_action_types || [];
  }

  /** Người đang đăng nhập (ID số + tên), để đối chiếu với ID Facebook người dùng nhập. */
  async me() {
    const j = await this._call(`${GRAPH}/${this.version}/me?fields=id,name`);
    return { id: String(j.id || ""), name: j.name || "" };
  }

  /** Các tài khoản quảng cáo mà người đăng nhập có quyền truy cập. */
  async listAdAccounts() {
    const params = { fields: "account_id,name,currency,account_status,timezone_offset_hours_utc", limit: "100" };
    const out = [];
    for await (const a of this._paged("me/adaccounts", params)) {
      out.push({ id: "act_" + a.account_id, name: a.name || a.account_id, currency: a.currency || "",
                 status: a.account_status, tz: typeof a.timezone_offset_hours_utc === "number" ? a.timezone_offset_hours_utc : null });
    }
    return out;
  }

  async _call(url, formBody) {
    let res;
    try {
      // Bản web/app (không phải tiện ích): gửi token trong URL/body để yêu cầu là "đơn giản", tránh preflight CORS
      const web = !!globalThis.__ADS_WEB__;
      if (web && !formBody && !url.includes("access_token=")) {
        url += (url.includes("?") ? "&" : "?") + "access_token=" + encodeURIComponent(this.token);
      }
      res = await fetch(url, {
        method: formBody ? "POST" : "GET",
        headers: {
          ...(web ? {} : { Authorization: "Bearer " + this.token }),
          ...(formBody ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body: formBody
          ? new URLSearchParams(web ? { ...formBody, access_token: this.token } : formBody).toString()
          : undefined,
      });
    } catch (e) {
      throw new MetaError("Không kết nối được tới Meta: " + e.message);
    }
    let json = null;
    try { json = await res.json(); } catch { /* không phải JSON */ }
    if (!res.ok) {
      const err = json?.error || {};
      const detail = err.message || res.statusText;
      // 190 = token sai/hết hạn/bị thu hồi; 10 và 200-299 = thiếu quyền
      if (err.code === 190 || res.status === 401) {
        throw new MetaError(`Token Facebook không hợp lệ hoặc đã hết hạn. ${detail}`, { auth: true, code: err.code });
      }
      if (err.code === 10 || (err.code >= 200 && err.code <= 299)) {
        throw new MetaError(`Token thiếu quyền cần thiết (ads_read, và ads_management nếu bật tự động hoá). ${detail}`,
          { auth: true, code: err.code });
      }
      throw new MetaError(`Meta API lỗi HTTP ${res.status}: ${detail}`, { code: err.code ?? null });
    }
    return json ?? {};
  }

  /** Kiểm tra token + tài khoản; trả về thông tin tài khoản để tự điền cấu hình. */
  async verify() {
    const params = new URLSearchParams({
      fields: "name,currency,account_status,timezone_name,timezone_offset_hours_utc",
    });
    const j = await this._call(`${GRAPH}/${this.version}/${this.account}?${params}`);
    return {
      name: j.name || "", currency: j.currency || "", accountStatus: j.account_status,
      timezoneName: j.timezone_name || "", tz: typeof j.timezone_offset_hours_utc === "number" ? j.timezone_offset_hours_utc : null,
    };
  }

  /**
   * Số liệu thanh toán của tài khoản, đã đổi sang đơn vị tiền tệ (VND...). threshold = 0 nếu không đọc được.
   * balance = chi tiêu chưa thanh toán; spent = tổng đã chi trọn đời; cap = giới hạn chi tiêu hiện có (0 = không).
   */
  async getBilling() {
    const j = await this._call(`${GRAPH}/${this.version}/${this.account}?` +
      new URLSearchParams({ fields: "balance,amount_spent,spend_cap,currency" }));
    const n = (v) => (Number(v) || 0) / this.offset;
    let threshold = 0;
    try {
      const c = await this._call(`${GRAPH}/${this.version}/${this.account}/adspaymentcycle?` +
        new URLSearchParams({ fields: "threshold_amount" }));
      threshold = Math.max(0, ...(c.data || []).map((x) => n(x.threshold_amount)));
    } catch { /* tài khoản không dùng thanh toán theo ngưỡng hoặc thiếu quyền: dùng ngưỡng nhập tay */ }
    return { balance: n(j.balance), spent: n(j.amount_spent), cap: n(j.spend_cap), threshold };
  }

  /** Đặt giới hạn chi tiêu tài khoản (đơn vị tiền tệ); 0 = gỡ giới hạn. */
  async setSpendCap(amount) {
    await this._call(`${GRAPH}/${this.version}/${this.account}`, { spend_cap: String(Math.round(amount * this.offset)) });
  }

  async *_paged(path, params) {
    let url = `${GRAPH}/${this.version}/${path}?` + new URLSearchParams(params).toString();
    while (url) {
      const j = await this._call(url);
      yield* j.data || [];
      url = j.paging?.next || null;
    }
  }

  async getCampaigns() {
    const out = [];
    const params = { fields: "id,name,status,effective_status,daily_budget", limit: "200" };
    for await (const c of this._paged(`${this.account}/campaigns`, params)) {
      out.push({
        id: c.id, name: c.name || "", status: c.status, effective_status: c.effective_status,
        daily_budget: c.daily_budget ? Number(c.daily_budget) / this.offset : null,
      });
    }
    return out;
  }

  /** Lấy giá trị của loại đầu tiên có trong danh sách ưu tiên (tránh đếm trùng giữa các loại tương đương). */
  _pick(rows, types = this.convTypes) {
    if (!rows?.length) return 0;
    const byType = Object.fromEntries(rows.map((r) => [r.action_type, Number(r.value)]));
    for (const t of types) if (t in byType) return byType[t];
    return 0;
  }

  /** Cộng tất cả các loại được liệt kê (dùng cho "kết quả khác"). */
  _sum(rows, types) {
    if (!rows?.length || !types?.length) return 0;
    return rows.filter((r) => types.includes(r.action_type)).reduce((a, r) => a + Number(r.value || 0), 0);
  }

  async getDailyInsights(since, until) {
    const params = {
      level: "campaign",
      fields: "campaign_id,spend,impressions,clicks,actions,action_values",
      time_increment: "1",
      time_range: JSON.stringify({ since, until }),
      limit: "500",
    };
    const out = [];
    for await (const r of this._paged(`${this.account}/insights`, params)) {
      out.push({
        campaign_id: r.campaign_id, date: r.date_start,
        spend: Number(r.spend || 0), impressions: Number(r.impressions || 0), clicks: Number(r.clicks || 0),
        conversions: this._pick(r.actions), revenue: this._pick(r.action_values),
        messages: this._pick(r.actions, this.msgTypes),
        comments: this._pick(r.actions, this.commentTypes),
        extra: this._sum(r.actions, this.extraTypes),
      });
    }
    return out;
  }

  async setStatus(campaignId, status) {
    if (status !== "ACTIVE" && status !== "PAUSED") throw new Error("status phải là ACTIVE hoặc PAUSED");
    await this._call(`${GRAPH}/${this.version}/${encodeURIComponent(campaignId)}`, { status });
  }

  async setDailyBudget(campaignId, amount) {
    await this._call(`${GRAPH}/${this.version}/${encodeURIComponent(campaignId)}`,
      { daily_budget: String(Math.round(amount * this.offset)) });
  }
}
