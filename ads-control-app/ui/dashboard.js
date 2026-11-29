import { APP_ID_HELP, isValidAppId, loginWithFacebook, redirectUrl } from "../lib/auth.js";
import { DEFAULT_CONFIG, budgetOffsetFor, validateMsgCostStop, validateQuickStop, validateRules, validateSpendGuard } from "../lib/defaults.js";
import { MetaClient } from "../lib/meta.js";
import { adsManagerUrl } from "../lib/links.js";
import { bestMatch, norm } from "../lib/names.js";
import { overview } from "../lib/service.js";
import * as S from "../lib/store.js";
import { $, dash, esc, fmtTime, nf, nf2, send } from "./common.js";

const METRICS = {
  spend:       { label: "Chi tiêu",   fmt: nf },
  messages:    { label: "Tin nhắn",   fmt: nf },
  conversions: { label: "Chuyển đổi", fmt: nf },
  cpa:         { label: "CPA",        fmt: nf },
  roas:        { label: "ROAS",       fmt: (v) => nf2(v) + "x" },
  ctr:         { label: "CTR",        fmt: (v) => nf2(v) + "%" },
  revenue:     { label: "Doanh thu",  fmt: nf },
};
const state = { metric: "spend", data: null, campaigns: [] };
let noticeText = ""; // thông báo thành công (vd. vừa kết nối xong), giữ lại qua các lần vẽ lại
let tokenPrompted = false;

const showError = (m) => {
  $("error").innerHTML = m ? `<div class="err">${esc(m)}</div>`
    : noticeText ? `<div class="ok">${esc(noticeText)}</div>` : "";
};

// ---------- Tổng quan ----------
function renderKpis(o) {
  const t = o.totals, cur = o.currency;
  const items = [
    [`Chi tiêu (${cur})`, nf(t.spend)],
    [`Doanh thu (${cur})`, dash(t.revenue || null, nf)],
    ["ROAS", dash(t.roas, (v) => nf2(v) + "x")],
    ["Tin nhắn", nf(t.messages)],
    ["Bình luận", nf(t.comments)],
    ["Chuyển đổi", nf(t.conversions)],
    [`CPA (${cur})`, dash(t.cpa, nf)],
    ["CTR", dash(t.ctr, (v) => nf2(v) + "%")],
    [`CPC (${cur})`, dash(t.cpc, nf)],
    [`CPM (${cur})`, dash(t.cpm, nf)],
  ];
  $("kpis").innerHTML = items.map(([l, v]) =>
    `<div class="card kpi"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join("");
}

function renderChart() {
  const o = state.data, key = state.metric, M = METRICS[key];
  $("tabs").innerHTML = Object.entries(METRICS).map(([k, m]) =>
    `<button data-k="${k}" class="${k === key ? "on" : ""}">${m.label}</button>`).join("");
  $("tabs").querySelectorAll("button").forEach((b) => (b.onclick = () => { state.metric = b.dataset.k; renderChart(); }));

  const pts = o.daily.map((x) => ({ date: x.date, v: x[key] }));
  const W = 1000, H = 220, pl = 54, pr = 10, pt = 10, pb = 24;
  const max = Math.max(...pts.map((p) => p.v || 0), 1) * 1.1;
  const bw = (W - pl - pr) / pts.length;
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const y = pt + (H - pt - pb) * (1 - i / 4);
    g += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--line)"/>` +
         `<text x="${pl - 6}" y="${y + 3}" text-anchor="end">${esc(M.fmt((max * i) / 4).replace(/x$/, ""))}</text>`;
  }
  const step = Math.ceil(pts.length / 10);
  pts.forEach((p, i) => {
    const h = p.v ? ((H - pt - pb) * p.v) / max : 0;
    const x = pl + i * bw + bw * 0.15, y = H - pb - h;
    g += `<rect x="${x}" y="${y}" width="${bw * 0.7}" height="${h}" rx="2" fill="var(--bar)">` +
         `<title>${esc(p.date)}: ${esc(dash(p.v, M.fmt))}</title></rect>`;
    if (i % step === 0) g += `<text x="${x + bw * 0.35}" y="${H - 8}" text-anchor="middle">${esc(p.date.slice(5))}</text>`;
  });
  $("chart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Biểu đồ ${esc(M.label)} theo ngày">${g}</svg>`;
}

/** Ghi / xoá mức tiền riêng của một campaign (theo tên đầy đủ) trong danh sách "tên → số tiền". */
async function saveNameThreshold(name, raw) {
  const v = raw.trim();
  if (v !== "" && !(Number(v) > 0)) { showError("Số tiền phải lớn hơn 0."); return false; }
  const cfg = await S.getConfig();
  const list = [...(cfg.quick_stop.by_name || [])];
  const i = list.findIndex((e) => norm(e.match) === norm(name));
  if (v === "") { if (i >= 0) list.splice(i, 1); }
  else if (i >= 0) list[i] = { ...list[i], spend: Number(v) };
  else list.push({ match: name, spend: Number(v) });
  await S.saveConfig({ ...cfg, quick_stop: { ...cfg.quick_stop, by_name: list } });
  return true;
}

function renderTable(o) {
  const q = o.quickStop;
  const head = ["Campaign", "Trạng thái", "Ngân sách ngày", "Chi tiêu", "% NS", "Tin nhắn", "Bình luận",
                "Chuyển đổi", "CPA", "ROAS", "CTR", "Tắt nếu tiêu ≥", ""];
  const rows = o.campaigns.map((c) => {
    const over = c.budget_used_pct !== null && c.budget_used_pct >= 115;
    const active = (c.effective_status || c.status) === "ACTIVE";
    const exact = q.byName.find((e) => norm(e.match) === norm(c.name));
    const hit = bestMatch(c.name, q.byName);
    const ph = hit ? nf(hit.spend) : q.onlyListed ? "không áp dụng" : nf(q.spend);
    const why = exact ? "Mức riêng của campaign này"
      : hit ? `Đang theo mức của từ khoá “${hit.match}”`
      : q.onlyListed ? "Chưa có trong danh sách nên không bị tự tắt" : "Đang dùng mức chung";
    const am = o.mode === "live"
      ? ` <a class="am" href="${esc(adsManagerUrl(o.adAccountId, c.id))}" target="_blank" rel="noopener noreferrer" title="Mở campaign này trong Ads Manager">↗</a>` : "";
    return `<tr>
      <td>${esc(c.name)}${am}</td>
      <td><span class="st ${esc(c.status)}">${esc(c.status)}</span></td>
      <td>${dash(c.daily_budget, nf)}</td>
      <td>${nf(c.spend)}</td>
      <td class="${over ? "warn" : ""}">${dash(c.budget_used_pct, (v) => nf(v) + "%")}</td>
      <td>${nf(c.messages)}</td>
      <td>${nf(c.comments)}</td>
      <td>${nf(c.conversions)}</td>
      <td>${dash(c.cpa, nf)}</td>
      <td>${dash(c.roas, (v) => nf2(v) + "x")}</td>
      <td>${dash(c.ctr, (v) => nf2(v) + "%")}</td>
      <td><input class="qs" type="number" min="1" step="1000" data-name="${esc(c.name)}"
           value="${exact ? esc(exact.spend) : ""}" placeholder="${esc(ph)}" title="${esc(why)}"
           aria-label="Tắt ${esc(c.name)} nếu tiêu từ" ${q.enabled ? "" : "disabled"}></td>
      <td><button data-id="${esc(c.id)}" data-name="${esc(c.name)}" data-to="${active ? "PAUSED" : "ACTIVE"}">${active ? "Tạm dừng" : "Bật lại"}</button></td>
    </tr>`;
  }).join("");
  $("tbl").innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody>`;

  $("tbl").querySelectorAll("button[data-id]").forEach((b) => (b.onclick = async () => {
    const name = b.dataset.name;
    if (!confirm(`${b.dataset.to === "PAUSED" ? "Tạm dừng" : "Bật lại"} campaign "${name}" trên Facebook?`)) return;
    b.disabled = true;
    try { await send({ type: "setStatus", id: b.dataset.id, status: b.dataset.to }); await load(); }
    catch (e) { showError(e.message); b.disabled = false; }
  }));
  $("tbl").querySelectorAll("input.qs").forEach((inp) => (inp.onchange = async () => {
    showError("");
    if (!(await saveNameThreshold(inp.dataset.name, inp.value))) inp.value = "";
  }));
}

function renderAlerts(alerts, o) {
  $("alerts").innerHTML = alerts.length
    ? alerts.slice(0, 50).map((a) => {
        const am = o.mode === "live"
          ? ` · <a class="am" style="margin-left:0" href="${esc(adsManagerUrl(o.adAccountId, a.campaign_id))}" target="_blank" rel="noopener noreferrer">Mở trong Ads Manager ↗</a>` : "";
        return `<div class="alert"><div class="m">${esc(a.message)}</div>
         <div class="r">${esc(a.date)} · ${esc(a.action_result)}${am}</div></div>`;
      }).join("")
    : `<div class="sub">Chưa có cảnh báo nào.</div>`;
}

async function load() {
  try {
    const data = await S.loadAll();
    const o = overview(data, Number($("days").value));
    state.data = o;
    state.campaigns = data.campaigns;
    $("openAm").href = adsManagerUrl(o.adAccountId);
    $("mode").textContent = o.mode === "mock" ? "dữ liệu mẫu" : "dữ liệu thật";
    $("mode").className = "badge" + (o.mode === "mock" ? "" : " live");
    $("auto").textContent = o.autoActions ? "tự động thực thi: BẬT" : "tự động thực thi: TẮT (dry-run)";
    $("auto").className = "badge " + (o.autoActions ? "live" : "dry");
    $("sync").textContent = o.lastSync ? "Đồng bộ lần cuối: " + fmtTime(o.lastSync) : "Chưa đồng bộ";
    showError(o.lastError ? "Lần đồng bộ gần nhất lỗi: " + o.lastError : "");
    // Đang gõ số tiền trong bảng thì không vẽ lại, tránh mất ô đang nhập
    const typing = document.activeElement?.classList?.contains("qs");
    renderKpis(o); renderChart(); if (!typing) renderTable(o); renderAlerts(data.alerts, o);
    if (!typing) refreshAccounts(); // ô chọn tài khoản quảng cáo trên đầu trang
    // Token thiếu / hết hạn: tự bật hộp nhập token (mỗi lần mở trang chỉ tự bật một lần)
    if (o.mode === "live" && o.needsToken && !tokenPrompted) {
      tokenPrompted = true;
      openTokenDialog({ reason: o.needsTokenReason || "Cần nhập lại token Facebook." });
    }
    return data;
  } catch (e) { showError(e.message); }
}

// ---------- Chọn tài khoản quảng cáo ----------
let accountList = null;   // danh sách tài khoản lấy từ Facebook (cache theo lần mở trang)
let accountsLoading = false;

async function refreshAccounts(force = false) {
  const sel = $("accSwitch");
  const cfg = await S.getConfig();
  if (cfg.mode !== "live" || !cfg.meta.access_token) { sel.classList.add("hidden"); return; }
  const cur = cfg.meta.ad_account_id;
  const paint = (list) => {
    const items = list.some((a) => a.id === cur) ? list : [{ id: cur, name: cur, currency: "" }, ...list];
    sel.innerHTML = items.map((a) =>
      `<option value="${esc(a.id)}"${a.id === cur ? " selected" : ""}>${esc(a.name)} · ${esc(a.id)}${a.currency ? " · " + esc(a.currency) : ""}</option>`).join("");
    sel.classList.remove("hidden");
  };
  paint(accountList || []);
  if ((accountList && !force) || accountsLoading) return;
  accountsLoading = true;
  try {
    accountList = await new MetaClient(cfg.meta, { needAccount: false }).listAdAccounts();
    paint(accountList);
  } catch { /* token hết hạn: giữ tài khoản hiện tại, hộp thoại token sẽ lo phần đăng nhập lại */ }
  finally { accountsLoading = false; }
}

async function switchAccount(id) {
  const old = await S.getConfig();
  if (id === old.meta.ad_account_id) return;
  $("accSwitch").disabled = true;
  showError("");
  try {
    const meta = { ...old.meta, ad_account_id: id };
    const info = await new MetaClient(meta).verify(); // kiểm tra quyền vào tài khoản mới
    await S.saveConfig({
      ...old,
      currency: info.currency || old.currency,
      timezone_offset_hours: info.tz ?? old.timezone_offset_hours,
      meta: { ...meta, budget_offset: info.currency ? budgetOffsetFor(info.currency) : old.meta.budget_offset },
    });
    await send({ type: "reset" }); // không trộn số liệu của hai tài khoản
    noticeText = `Đã chuyển sang tài khoản “${info.name || id}” (${info.currency || "?"}).`;
    await fillSettings();
    await doSync();
  } catch (e) {
    showError("Không chuyển được tài khoản: " + e.message);
    await refreshAccounts();
  } finally { $("accSwitch").disabled = false; }
}
$("accSwitch").onchange = (e) => switchAccount(e.target.value);

async function doSync() {
  $("syncBtn").disabled = true;
  showError("");
  try { await send({ type: "sync" }); } catch (e) { showError(e.message); }
  await load();
  $("syncBtn").disabled = false;
}

// ---------- Cài đặt ----------
function addQsRow(match = "", spend = "") {
  const row = document.createElement("div");
  row.className = "qsrow";
  row.innerHTML = `<input class="qn" list="campNames" placeholder="Tên (hoặc một phần tên) campaign" autocomplete="off" aria-label="Tên campaign">
    <input class="qa" type="number" min="1" step="1000" placeholder="Số tiền" aria-label="Số tiền">
    <button type="button" class="qx" aria-label="Xoá dòng">✕</button>`;
  row.querySelector(".qn").value = match;
  row.querySelector(".qa").value = spend;
  row.querySelector(".qx").onclick = () => { row.remove(); updateQsPreview(); };
  row.addEventListener("input", updateQsPreview);
  $("qsRows").append(row);
}

function readQsRows() {
  return [...$("qsRows").children]
    .map((r) => ({ match: r.querySelector(".qn").value.trim(), spend: r.querySelector(".qa").value.trim() }))
    .filter((r) => r.match || r.spend);
}

/** Cho người dùng thấy ngay mỗi campaign đang chạy sẽ bị tắt ở mức tiền nào theo cấu hình đang nhập. */
function updateQsPreview() {
  const entries = readQsRows().filter((r) => r.match && Number(r.spend) > 0)
    .map((r) => ({ match: r.match, spend: Number(r.spend) }));
  const general = Number($("fQsSpend").value) || 0, only = $("fQsOnly").checked;
  const lines = state.campaigns
    .filter((c) => (c.effective_status || c.status) === "ACTIVE")
    .map((c) => {
      const hit = bestMatch(c.name, entries);
      const txt = hit ? `${nf(hit.spend)} (khớp “${hit.match}”)` : only ? "không áp dụng" : `${nf(general)} (mức chung)`;
      return `${esc(c.name)} → ${esc(txt)}`;
    });
  $("qsPreview").innerHTML = lines.length ? "Xem trước, campaign đang chạy sẽ bị tắt khi tiêu từ:<br>" + lines.join("<br>") : "";
}

function addMcRow(match = "", cost = "") {
  const row = document.createElement("div");
  row.className = "qsrow";
  row.innerHTML = `<input class="qn" list="campNames" placeholder="Tên (hoặc một phần tên) campaign" autocomplete="off" aria-label="Tên campaign">
    <input class="qa" type="number" min="1" step="1000" placeholder="Tối đa / tin nhắn" aria-label="Chi phí tối đa mỗi tin nhắn">
    <button type="button" class="qx" aria-label="Xoá dòng">✕</button>`;
  row.querySelector(".qn").value = match;
  row.querySelector(".qa").value = cost;
  row.querySelector(".qx").onclick = () => row.remove();
  $("mcRows").append(row);
}
const readMcRows = () => [...$("mcRows").children]
  .map((r) => ({ match: r.querySelector(".qn").value.trim(), cost: r.querySelector(".qa").value.trim() }))
  .filter((r) => r.match || r.cost);

async function renderGuardStatus(cfg) {
  const g = await S.get("guard", null);
  const el = $("sgStatus");
  if (!cfg.spend_guard.enabled) { el.textContent = ""; return; }
  if (!g) { el.textContent = "Chưa có số liệu: sẽ cập nhật ở lần đồng bộ tới."; return; }
  if (g.error && !g.threshold) { el.textContent = "Lỗi: " + g.error; return; }
  const cur = cfg.currency, f = (v) => nf(v) + " " + cur;
  el.innerHTML = `Lúc ${esc(fmtTime(g.at))}: ngưỡng ${esc(f(g.threshold))} · chưa thanh toán ${esc(f(g.balance))} · còn ${esc(f(g.remaining))} · ` +
    `được chi thêm ${esc(f(g.room))}<br>Giới hạn chi tiêu hiện có: ${g.cap ? esc(f(g.cap)) : "chưa đặt"} · mục tiêu ${esc(f(g.target))}` +
    (g.note ? `<br>${esc(g.note)}` : "") + (g.error ? `<br><span style="color:var(--bad,#b00020)">${esc(g.error)}</span>` : "");
}

function updateQsMode() {
  $("qsMode").textContent = $("fAuto").checked
    ? "Tự động thực thi đang BẬT: campaign thoả điều kiện sẽ bị tắt thật trên Facebook."
    : "Tự động thực thi đang TẮT (dry-run): chỉ ghi nhận “sẽ tắt”, chưa tắt thật. Bật ở mục “Đồng bộ & tự động hoá” phía trên.";
}

async function fillSettings() {
  const cfg = await S.getConfig();
  const all = await S.loadAll();
  state.campaigns = all.campaigns;
  $("fMode").value = cfg.mode;
  $("fAccount").value = cfg.meta.ad_account_id;
  $("fToken").value = "";
  $("tokenHint").textContent = cfg.meta.access_token ? "Đã lưu một token. Để trống nếu không muốn thay." : "Chưa có token.";
  $("fVersion").value = cfg.meta.api_version;
  $("fAppId").value = cfg.meta.app_id || "";
  $("loginInfo").textContent = cfg.mode !== "live" ? "Chưa kết nối (đang dùng dữ liệu mẫu)"
    : cfg.meta.login_method === "oauth"
      ? `Đăng nhập bằng Facebook${cfg.meta.fb_user_id ? ` (${cfg.meta.fb_user_name || ""} · ID ${cfg.meta.fb_user_id})` : ""} · token hết hạn ${fmtTime(new Date(cfg.meta.token_expires_at).toISOString())} (tự làm mới)`
      : "Token dán thủ công";
  $("fOffset").value = cfg.meta.budget_offset;
  $("fCurrency").value = cfg.currency;
  $("fTz").value = cfg.timezone_offset_hours;
  $("fConv").value = cfg.meta.conversion_action_types.join(", ");
  $("fExtra").value = cfg.meta.extra_result_action_types.join(", ");
  $("fInterval").value = cfg.sync_interval_minutes;
  $("fSyncDays").value = cfg.sync_days;
  $("fAuto").checked = !!cfg.auto_actions;
  $("fTgToken").value = "";
  $("fTgToken").placeholder = cfg.telegram.bot_token ? "Đã lưu. Để trống nếu không muốn thay." : "";
  $("fTgChat").value = cfg.telegram.chat_id;
  $("fRules").value = JSON.stringify(cfg.rules, null, 2);

  const q = cfg.quick_stop;
  $("fQsOn").checked = !!q.enabled;
  $("fQsSpend").value = q.spend;
  $("fQsWindow").value = q.window_days;
  $("fQsMsg").checked = q.count.includes("messages");
  $("fQsCmt").checked = q.count.includes("comments");
  $("fQsConv").checked = q.count.includes("conversions");
  $("fQsExtra").checked = q.count.includes("extra");
  $("fQsOnly").checked = !!q.only_listed;
  $("qsRows").innerHTML = "";
  (q.by_name || []).forEach((e) => addQsRow(e.match, e.spend));
  $("campNames").innerHTML = [...new Set(all.campaigns.map((c) => c.name))]
    .map((n) => `<option value="${esc(n)}"></option>`).join("");
  const mc = cfg.msg_cost_stop;
  $("fMcOn").checked = !!mc.enabled;
  $("fMcMax").value = mc.max_cost;
  $("fMcMin").value = mc.min_messages;
  $("fMcWindow").value = mc.window_days;
  $("fMcOnly").checked = !!mc.only_listed;
  $("mcRows").innerHTML = "";
  (mc.by_name || []).forEach((e) => addMcRow(e.match, e.max_cost));
  const sg = cfg.spend_guard;
  $("fSgOn").checked = !!sg.enabled;
  $("fSgMargin").value = sg.margin;
  $("fSgThreshold").value = sg.threshold || "";
  await renderGuardStatus(cfg);
  updateQsMode();
  updateQsPreview();
}

function msg(text, ok) {
  $("saveMsg").innerHTML = text ? `<div class="${ok ? "ok" : "err"}">${esc(text)}</div>` : "";
}

async function saveSettings() {
  msg("");
  let rules;
  try { rules = JSON.parse($("fRules").value); } catch (e) { return msg("Luật không phải JSON hợp lệ: " + e.message); }
  const bad = validateRules(rules);
  if (bad) return msg(bad);

  const old = await S.getConfig();
  const num = (id, min, max) => {
    const v = Number($(id).value);
    return Number.isFinite(v) && v >= min && v <= max ? v : null;
  };
  const offset = num("fOffset", 1, 1e6), tz = num("fTz", -12, 14),
        interval = num("fInterval", 5, 1440), days = num("fSyncDays", 1, 90);
  if ([offset, tz, interval, days].includes(null)) return msg("Một số trường số không hợp lệ (kiểm tra khoảng giá trị cho phép).");

  // Luật tự tắt campaign
  const rows = readQsRows();
  const incomplete = rows.find((r) => !r.match || !(Number(r.spend) > 0));
  if (incomplete) return msg(!incomplete.match
    ? "Có dòng “số tiền theo tên campaign” chưa nhập tên."
    : `Hãy nhập số tiền (lớn hơn 0) cho “${incomplete.match}”.`);
  const count = [["fQsMsg", "messages"], ["fQsCmt", "comments"], ["fQsConv", "conversions"], ["fQsExtra", "extra"]]
    .filter(([id]) => $(id).checked).map(([, t]) => t);
  const quick = {
    enabled: $("fQsOn").checked,
    spend: Number($("fQsSpend").value),
    window_days: Number($("fQsWindow").value),
    count,
    by_name: rows.map((r) => ({ match: r.match, spend: Number(r.spend) })),
    only_listed: $("fQsOnly").checked,
  };
  const qBad = validateQuickStop(quick);
  if (qBad) return msg(qBad);

  const spendGuard = {
    enabled: $("fSgOn").checked,
    margin: Number($("fSgMargin").value),
    threshold: Number($("fSgThreshold").value) || 0,
  };
  const sgBad = validateSpendGuard(spendGuard);
  if (sgBad) return msg(sgBad);
  const mcRows = readMcRows();
  const mcBad = mcRows.find((r) => !r.match || !(Number(r.cost) > 0));
  if (mcBad) return msg(!mcBad.match ? "Có dòng “chi phí mỗi tin nhắn theo tên campaign” chưa nhập tên."
    : `Hãy nhập mức chi phí (lớn hơn 0) cho “${mcBad.match}”.`);
  const msgCost = {
    enabled: $("fMcOn").checked,
    max_cost: Number($("fMcMax").value),
    min_messages: Number($("fMcMin").value),
    window_days: Number($("fMcWindow").value),
    by_name: mcRows.map((r) => ({ match: r.match, max_cost: Number(r.cost) })),
    only_listed: $("fMcOnly").checked,
  };
  const mBad = validateMsgCostStop(msgCost);
  if (mBad) return msg(mBad);

  const appIdInput = $("fAppId").value.trim();
  if (appIdInput && !isValidAppId(appIdInput)) return msg(APP_ID_HELP);

  const mode = $("fMode").value;
  const typedToken = $("fToken").value.trim();
  const token = typedToken || old.meta.access_token;
  if (mode === "live" && (!token || !$("fAccount").value.trim())) return msg("Chế độ thật cần access token và ID tài khoản quảng cáo.");

  const turningOnAuto = $("fAuto").checked && !old.auto_actions;
  if (turningOnAuto && !confirm("Bật tự động thực thi: tiện ích sẽ thật sự tạm dừng campaign / đổi ngân sách trên Facebook khi luật khớp. Tiếp tục?")) return;
  if (spendGuard.enabled && $("fAuto").checked && !old.spend_guard.enabled &&
      !confirm("Giới hạn chi tiêu tài khoản đang BẬT cùng với tự động thực thi: tiện ích sẽ thật sự đặt giới hạn chi tiêu trên tài khoản quảng cáo của bạn. Tiếp tục?")) return;
  if (msgCost.enabled && $("fAuto").checked && !old.msg_cost_stop.enabled &&
      !confirm("Luật chi phí mỗi tin nhắn đang BẬT cùng với tự động thực thi: campaign có chi phí trung bình mỗi tin nhắn vượt mức sẽ bị tắt thật. Tiếp tục?")) return;
  if (quick.enabled && $("fAuto").checked && !old.quick_stop.enabled &&
      !confirm("Luật tự tắt campaign đang BẬT cùng với tự động thực thi: campaign đã tiêu đủ số tiền mà chưa có kết quả sẽ bị tắt thật. Tiếp tục?")) return;

  const cfg = {
    ...old,
    mode,
    currency: $("fCurrency").value.trim() || "VND",
    timezone_offset_hours: tz,
    sync_days: days,
    sync_interval_minutes: interval,
    auto_actions: $("fAuto").checked,
    meta: {
      ...old.meta,
      access_token: token,
      ad_account_id: $("fAccount").value.trim(),
      api_version: $("fVersion").value.trim() || "v23.0",
      app_id: $("fAppId").value.trim(),
      budget_offset: offset,
      conversion_action_types: $("fConv").value.split(",").map((s) => s.trim()).filter(Boolean),
      extra_result_action_types: $("fExtra").value.split(",").map((s) => s.trim()).filter(Boolean),
      // Dán token mới bằng tay thì không còn là phiên đăng nhập OAuth tự làm mới
      ...(typedToken ? { login_method: "token", token_expires_at: 0 } : {}),
    },
    telegram: { bot_token: $("fTgToken").value.trim() || old.telegram.bot_token, chat_id: $("fTgChat").value.trim() },
    quick_stop: quick,
    msg_cost_stop: msgCost,
    spend_guard: spendGuard,
    rules,
  };
  const modeChanged = old.mode !== cfg.mode;
  await S.saveConfig(cfg);
  if (modeChanged) await send({ type: "reset" }); // tránh trộn dữ liệu mẫu với dữ liệu thật
  await send({ type: "reschedule" });
  await fillSettings();
  msg(modeChanged ? "Đã lưu. Dữ liệu cũ đã được xoá vì bạn đổi chế độ; bấm “Đồng bộ ngay” để tải dữ liệu mới." : "Đã lưu cài đặt.", true);
  await load();
}

// ---------- Hộp thoại kết nối Facebook ----------
const dlg = $("tokenDialog");
let pendingLogin = null; // kết quả đăng nhập đang chờ người dùng chọn tài khoản quảng cáo

async function openTokenDialog({ reason = "", intro = "" } = {}) {
  const cfg = await S.getConfig();
  $("tdIntro").textContent = intro || "Kết nối để xem số liệu thật và cho phép tiện ích tắt campaign khi cần.";
  $("tdReason").textContent = reason;
  $("tdReason").classList.toggle("hidden", !reason);
  $("tdAppId").value = cfg.meta.app_id || "";
  $("tdFbId").value = cfg.meta.fb_user_id || "";
  $("tdRedirect").textContent = redirectUrl();
  $("tdAccount").value = cfg.meta.ad_account_id;
  $("tdToken").value = "";
  $("tdMsg").innerHTML = "";
  pendingLogin = null;
  $("tdPickWrap").classList.add("hidden");
  $("tdFbLogin").textContent = "Đăng nhập bằng Facebook";
  $("tdSample").classList.toggle("hidden", cfg.mode === "live"); // đang dùng dữ liệu thật thì không cần nút này
  if (!dlg.open) dlg.showModal();
  $("tdAppId").value ? $("tdFbLogin").focus() : $("tdAppId").focus();
}

const tdMsg = (text, ok) => { $("tdMsg").innerHTML = text ? `<div class="${ok ? "ok" : "err"}">${esc(text)}</div>` : ""; };
const tdBusy = (b) => { $("tdSave").disabled = b; $("tdFbLogin").disabled = b; };

/** Kiểm tra với Meta rồi lưu cấu hình (dùng chung cho đăng nhập Facebook và dán token). */
async function connect({ account, token, extraMeta }) {
  const old = await S.getConfig();
  const meta = { ...old.meta, ...extraMeta, access_token: token, ad_account_id: account };
  const info = await new MetaClient(meta).verify(); // ném lỗi nếu token/tài khoản sai
  const cfg = {
    ...old,
    mode: "live",
    currency: info.currency || old.currency,
    timezone_offset_hours: info.tz ?? old.timezone_offset_hours,
    meta: { ...meta, budget_offset: info.currency ? budgetOffsetFor(info.currency) : old.meta.budget_offset },
  };
  await S.saveConfig(cfg);
  if (old.mode !== "live" || old.meta.ad_account_id !== account) await send({ type: "reset" }); // bỏ dữ liệu mẫu / của tài khoản khác
  await S.set({ onboarded: true });
  await send({ type: "reschedule" });
  accountList = null; // token/tài khoản mới: tải lại danh sách
  dlg.close();
  noticeText = `Đã kết nối tài khoản “${info.name || account}” (${cfg.currency}, UTC+${cfg.timezone_offset_hours}). ` +
    "Hãy đối chiếu vài số liệu với Ads Manager.";
  await doSync();
}

async function saveToken() {
  const account = $("tdAccount").value.trim(), token = $("tdToken").value.trim();
  if (!account) return tdMsg("Hãy nhập ID tài khoản quảng cáo.");
  if (!token) return tdMsg("Hãy dán access token.");
  tdBusy(true);
  tdMsg("Đang kiểm tra kết nối với Facebook…", true);
  try {
    await connect({ account, token, extraMeta: { login_method: "token", token_expires_at: 0 } });
  } catch (e) { tdMsg(e.message); } finally { tdBusy(false); }
}

async function facebookLogin() {
  const appId = $("tdAppId").value.trim();
  if (!appId) return tdMsg("Hãy nhập Meta App ID.");
  if (!isValidAppId(appId)) return tdMsg(APP_ID_HELP); // chặn trước khi mở cửa sổ Facebook
  const expectedFbId = $("tdFbId").value.trim();
  if (expectedFbId && !/^\d{5,}$/.test(expectedFbId)) {
    return tdMsg("ID Facebook phải là dãy số (không phải tên người dùng như nguyen.thanh.tai...). " +
      "Hãy xoá ô này để trống; tiện ích sẽ hiện ID số của bạn sau khi đăng nhập.");
  }
  tdBusy(true);
  try {
    const old = await S.getConfig();
    let account;
    if (pendingLogin && pendingLogin.appId === appId && !$("tdPickWrap").classList.contains("hidden")) {
      account = $("tdAccountPick").value; // người dùng đã chọn tài khoản quảng cáo
    } else {
      tdMsg("Đang mở cửa sổ đăng nhập Facebook…", true);
      const meta = { ...old.meta, app_id: appId };
      const r = await loginWithFacebook(meta, { interactive: true });
      const client = new MetaClient({ ...meta, access_token: r.token }, { needAccount: false });
      const me = await client.me();
      const expected = $("tdFbId").value.trim();
      if (expected && !/^\d{5,}$/.test(expected)) {
        throw new Error("ID Facebook phải là dãy số (không phải tên người dùng). Để trống ô này nếu chưa biết; " +
          "tiện ích sẽ hiện ID số của bạn sau khi đăng nhập.");
      }
      if (expected && expected !== me.id) {
        throw new Error(`Bạn đang đăng nhập Facebook “${me.name}” (ID ${me.id}), không khớp ID ${expected}. ` +
          "Hãy đăng nhập đúng tài khoản trên Facebook, hoặc xoá ô ID nếu muốn dùng tài khoản này.");
      }
      const accounts = await client.listAdAccounts();
      if (!accounts.length) throw new Error("Tài khoản Facebook này chưa có quyền vào tài khoản quảng cáo nào.");
      pendingLogin = { appId, ...r, accounts, me };
      const saved = accounts.find((a) => a.id === old.meta.ad_account_id);
      if (accounts.length === 1 || saved) {
        account = (saved || accounts[0]).id;
      } else {
        $("tdAccountPick").innerHTML = accounts.map((a) =>
          `<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.id)}${a.currency ? " · " + esc(a.currency) : ""}</option>`).join("");
        $("tdPickWrap").classList.remove("hidden");
        $("tdFbLogin").textContent = "Dùng tài khoản đã chọn";
        tdMsg("Đăng nhập thành công. Chọn tài khoản quảng cáo rồi bấm “Dùng tài khoản đã chọn”.", true);
        return;
      }
    }
    tdMsg("Đang kiểm tra kết nối với Facebook…", true);
    await connect({
      account, token: pendingLogin.token,
      extraMeta: { login_method: "oauth", app_id: appId, token_expires_at: pendingLogin.expiresAt,
                   fb_user_id: pendingLogin.me.id, fb_user_name: pendingLogin.me.name },
    });
    pendingLogin = null;
  } catch (e) { tdMsg(e.message); } finally { tdBusy(false); }
}

$("tdSave").onclick = saveToken;
$("tdFbLogin").onclick = facebookLogin;
$("tdToken").addEventListener("keydown", (e) => { if (e.key === "Enter") saveToken(); });
$("tdCopy").onclick = async () => {
  try { await navigator.clipboard.writeText($("tdRedirect").textContent); $("tdCopy").textContent = "Đã chép"; }
  catch { $("tdCopy").textContent = "Hãy chép thủ công"; }
};
$("tdLater").onclick = () => dlg.close();
$("tdSample").onclick = async () => { await S.set({ onboarded: true }); dlg.close(); };
$("fbLoginBtn").onclick = () => openTokenDialog({ intro: "Đăng nhập lại bằng Facebook để lấy token mới." });

async function handleHash() {
  const h = location.hash;
  if (h === "#setup" || h === "#token") {
    history.replaceState(null, "", location.pathname); // tải lại trang sẽ không bật lại hộp thoại
    if (h === "#token") {
      openTokenDialog({ reason: "Cần đăng nhập hoặc cập nhật token Facebook." });
    } else if (!(await S.loadAll()).onboarded) {
      openTokenDialog({ intro: "Chào mừng! Đăng nhập Facebook (hoặc dán token) để xem số liệu thật, hoặc bấm “Dùng dữ liệu mẫu trước” để dùng thử." });
    }
  } else if (h === "#settings") {
    show("settings");
  }
}
window.addEventListener("hashchange", handleHash);

// ---------- Điều hướng ----------
function show(view) {
  const s = view === "settings";
  $("viewOverview").classList.toggle("hidden", s);
  $("viewSettings").classList.toggle("hidden", !s);
  $("navOverview").classList.toggle("on", !s);
  $("navSettings").classList.toggle("on", s);
  $("days").classList.toggle("hidden", s);
  if (s) fillSettings();
}

$("navOverview").onclick = () => show("overview");
$("navSettings").onclick = () => show("settings");
$("days").onchange = load;
$("syncBtn").onclick = () => { noticeText = ""; doSync(); };
$("saveBtn").onclick = () => saveSettings().catch((e) => msg(e.message));
$("sgClear").onclick = async () => {
  if (!confirm("Gỡ giới hạn chi tiêu của tài khoản quảng cáo (đặt về không giới hạn)?")) return;
  try { await send({ type: "clearCap" }); msg("Đã gỡ giới hạn chi tiêu tài khoản.", true); await fillSettings(); }
  catch (e) { msg("Không gỡ được: " + e.message); }
};
$("mcAdd").onclick = () => { addMcRow(); $("mcRows").lastElementChild.querySelector(".qn").focus(); };
$("qsAdd").onclick = () => { addQsRow(); $("qsRows").lastElementChild.querySelector(".qn").focus(); };
$("fQsSpend").addEventListener("input", updateQsPreview);
$("fQsOnly").addEventListener("change", updateQsPreview);
$("fAuto").addEventListener("change", updateQsMode);
$("defaultRulesBtn").onclick = () => { $("fRules").value = JSON.stringify(DEFAULT_CONFIG.rules, null, 2); };
$("resetBtn").onclick = async () => {
  if (!confirm("Xoá toàn bộ số liệu và lịch sử cảnh báo đã lưu? (Cài đặt được giữ lại)")) return;
  await send({ type: "reset" });
  await load();
};
chrome.storage.onChanged.addListener((_c, area) => { if (area === "local") load(); });

(async () => {
  handleHash();
  const data = await load();
  if (data && !data.state.lastSync && !data.state.lastError) await doSync(); // lần đầu: tải dữ liệu
})();
