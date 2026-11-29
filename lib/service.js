// Các thao tác chính. Ghi dữ liệu chỉ nên gọi từ service worker (background.js) để tránh xung đột.
import { loginWithFacebook } from "./auth.js";
import { MetaClient, MetaError } from "./meta.js";
import { MockClient } from "./mock.js";
import { ZERO, addDays, dailyTotals, aggregate, derive, todayISO } from "./metrics.js";
import { makeNotifier } from "./notify.js";
import { clearSpendCap, runSpendGuard } from "./guard.js";
import { runChecks } from "./rules.js";
import * as S from "./store.js";

export function makeClient(cfg) {
  return cfg.mode === "mock" ? new MockClient(S.store) : new MetaClient(cfg.meta);
}

/**
 * Nếu đang dùng đăng nhập Facebook (OAuth) và token sắp / đã hết hạn thì tự đăng nhập lại im lặng.
 * Thất bại im lặng mà token vẫn còn hạn thì cứ dùng tiếp; đã hết hạn thì báo cần đăng nhập lại.
 */
export async function ensureFreshToken(cfg) {
  const m = cfg.meta;
  if (cfg.mode !== "live" || m.login_method !== "oauth") return cfg;
  const aheadMs = Math.max(15, Number(cfg.sync_interval_minutes) * 1.5 || 45) * 60e3;
  const expiresAt = m.token_expires_at || 0;
  if (Date.now() < expiresAt - aheadMs) return cfg;
  try {
    const r = await loginWithFacebook(m, { interactive: false });
    const next = { ...cfg, meta: { ...m, access_token: r.token, token_expires_at: r.expiresAt } };
    await S.saveConfig(next);
    return next;
  } catch (e) {
    if (Date.now() < expiresAt) return cfg; // vẫn còn hạn, thử lại ở lần đồng bộ sau
    throw new MetaError("Phiên đăng nhập Facebook đã hết hạn, hãy đăng nhập lại. " + e.message, { auth: true });
  }
}

export async function sync() {
  let cfg = await S.getConfig();
  try {
    cfg = await ensureFreshToken(cfg);
    const client = makeClient(cfg);
    const today = todayISO(cfg);
    const since = addDays(today, -(cfg.sync_days - 1));
    const campaigns = await client.getCampaigns();
    const rows = await client.getDailyInsights(since, today);
    // Giữ lại dữ liệu cũ ngoài khoảng vừa kéo, thay thế phần trong khoảng
    const old = (await S.get("daily", [])).filter((r) => r.date < since);
    await S.set({
      campaigns,
      daily: [...old, ...rows],
      state: { lastSync: new Date().toISOString(), lastError: "", needsToken: false, tokenNotified: false },
    });
    return { campaigns: campaigns.length, rows: rows.length };
  } catch (e) {
    const state = await S.get("state", {});
    await S.set({
      state: { ...state, lastError: e.message, needsToken: !!e.auth, needsTokenReason: e.auth ? e.message : "" },
    });
    throw e;
  }
}

export async function check() {
  const data = await S.loadAll();
  const client = makeClient(data.cfg);
  const events = await runChecks(data, client, makeNotifier(data.cfg), todayISO(data.cfg));
  events.push(...await runSpendGuard({ cfg: data.cfg, client, alerts: data.alerts, today: todayISO(data.cfg), notify: makeNotifier(data.cfg) }));
  await S.set({ campaigns: data.campaigns, alerts: data.alerts });
  return events;
}

export async function syncAndCheck() {
  const s = await sync();
  const events = await check();
  return { ...s, alerts: events.length };
}

export async function setCampaignStatus(id, status) {
  const cfg = await ensureFreshToken(await S.getConfig());
  const client = makeClient(cfg);
  await client.setStatus(id, status);
  const campaigns = await S.get("campaigns", []);
  for (const c of campaigns) if (c.id === id) c.status = c.effective_status = status;
  await S.set({ campaigns });
}

export async function removeSpendCap() {
  const cfg = await ensureFreshToken(await S.getConfig());
  await clearSpendCap(makeClient(cfg));
}

/** Tổng hợp dữ liệu cho dashboard / popup (đọc thuần, không gọi mạng). */
export function overview({ cfg, campaigns, daily, state }, days) {
  const today = todayISO(cfg);
  const start = addDays(today, -(days - 1));
  const agg = aggregate(daily, start, today);

  const camps = campaigns.map((c) => ({ ...c, ...derive(agg[c.id] || ZERO, c.daily_budget, days) }))
    .sort((a, b) => b.spend - a.spend);

  const total = { ...ZERO };
  for (const s of Object.values(agg)) for (const k of Object.keys(total)) total[k] += s[k] || 0;

  const per = dailyTotals(daily, start, today);
  const series = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    series.push({ date: d, ...derive(per[d] || ZERO) });
  }
  return {
    mode: cfg.mode, currency: cfg.currency, autoActions: !!cfg.auto_actions,
    adAccountId: cfg.mode === "live" ? cfg.meta.ad_account_id : "",
    quickStop: {
      enabled: !!cfg.quick_stop.enabled, spend: cfg.quick_stop.spend, windowDays: cfg.quick_stop.window_days,
      byName: cfg.quick_stop.by_name || [], onlyListed: !!cfg.quick_stop.only_listed,
    },
    loginMethod: cfg.meta.login_method, tokenExpiresAt: cfg.meta.token_expires_at || 0,
    lastSync: state.lastSync || null, lastError: state.lastError || "",
    needsToken: !!state.needsToken, needsTokenReason: state.needsTokenReason || "",
    days, totals: derive(total), campaigns: camps, daily: series,
  };
}
