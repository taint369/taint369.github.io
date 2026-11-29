// Giới hạn chi tiêu tài khoản quảng cáo: giữ chi tiêu chưa thanh toán cách "ngưỡng thanh toán" một khoảng an toàn.
import * as S from "./store.js";

export const GUARD_RULE_NAME = "Giới hạn chi tiêu tài khoản";

/**
 * Tính giới hạn chi tiêu (spend cap, tổng chi tiêu trọn đời của tài khoản) cần đặt.
 *   chưa thanh toán (balance) + phần còn được chi = ngưỡng − khoảng cách an toàn
 *   spend cap = tổng đã chi (amount_spent) + phần còn được chi
 * Mọi số tính theo đơn vị tiền tệ (VND), không phải đơn vị nhỏ nhất.
 */
export function computeGuard({ threshold, balance, spent, margin }) {
  const room = Math.max(0, threshold - margin - balance); // còn được chi thêm bao nhiêu
  const target = Math.max(1, Math.round(spent + room));   // 0 nghĩa là "không giới hạn" nên tối thiểu 1
  return { room, target, remaining: threshold - balance };
}

/** Quyết định hành động đối với giới hạn hiện có (cap, 0 = chưa đặt) và giới hạn do tiện ích đặt lần trước (lastSet). */
export function decideCap({ cap, lastSet, target, tolerance }) {
  if (cap > 0 && cap !== lastSet && cap < target) {
    return { action: "keep", why: "Tài khoản đang có giới hạn chặt hơn do bạn tự đặt, giữ nguyên." };
  }
  if (cap > 0 && Math.abs(cap - target) < tolerance) return { action: "none" };
  return { action: "set" };
}

/** Chạy mỗi lần kiểm tra. Chỉ ghi lên Facebook khi bật "Tự động thực thi", nếu không chỉ ghi nhận DRY-RUN. */
export async function runSpendGuard({ cfg, client, alerts, today, notify }) {
  const g = cfg.spend_guard;
  if (!g?.enabled || !client.getBilling) return [];
  const at = new Date().toISOString();
  const nf = (v) => Math.round(v).toLocaleString("vi-VN");
  let info;
  try {
    info = await client.getBilling();
  } catch (e) {
    await S.set({ guard: { at, error: e.message } });
    return [];
  }
  const threshold = Number(g.threshold) > 0 ? Number(g.threshold) : info.threshold;
  if (!(threshold > 0)) {
    await S.set({ guard: { at, error: "Không đọc được ngưỡng thanh toán từ Facebook. Hãy nhập ngưỡng thủ công trong Cài đặt." } });
    return [];
  }
  const prev = (await S.get("guard", {})) || {};
  const { room, target, remaining } = computeGuard({ threshold, balance: info.balance, spent: info.spent, margin: g.margin });
  const tolerance = Math.max(1, Math.round(g.margin * 0.01));
  const d = decideCap({ cap: info.cap, lastSet: prev.lastSet || 0, target, tolerance });
  const state = { at, threshold, balance: info.balance, spent: info.spent, cap: info.cap, target, room, remaining,
                  lastSet: prev.lastSet || 0, note: d.why || "", error: "" };

  const events = [];
  if (d.action === "set") {
    // Không lặp cảnh báo cùng mức trong ngày; riêng bản DRY-RUN thì khi bật thực thi vẫn phải làm thật
    const dup = alerts.some((a) => a.rule === GUARD_RULE_NAME && a.date === today && a.target === target &&
      !(cfg.auto_actions && String(a.action_result).startsWith("DRY-RUN")));
    if (!dup) {
      let result;
      if (!cfg.auto_actions) {
        result = `DRY-RUN: sẽ đặt giới hạn chi tiêu tài khoản ${nf(target)} ${cfg.currency} (bật tự động thực thi để chạy thật)`;
      } else {
        try {
          await client.setSpendCap(target);
          state.cap = target; state.lastSet = target;
          result = `Đã đặt giới hạn chi tiêu tài khoản ${nf(target)} ${cfg.currency}`;
        } catch (e) { result = "Lỗi khi đặt giới hạn chi tiêu: " + e.message; state.error = result; }
      }
      const message = `[${GUARD_RULE_NAME}] Chưa thanh toán ${nf(info.balance)} / ngưỡng ${nf(threshold)} ${cfg.currency} ` +
        `(còn ${nf(remaining)}). Giữ cách ngưỡng ${nf(g.margin)}: được chi thêm ${nf(room)}.`;
      alerts.unshift({
        id: crypto.randomUUID(), created_at: at, date: today, campaign_id: "",
        campaign_name: "Tài khoản quảng cáo", rule: GUARD_RULE_NAME, target, message,
        action: "set_spend_cap", action_result: result,
      });
      events.push({ rule: GUARD_RULE_NAME, campaign: "Tài khoản quảng cáo", result, message });
      await notify(`${message}\n→ ${result}`, { title: GUARD_RULE_NAME, campaign: "" });
    }
  }
  await S.set({ guard: state });
  return events;
}

/** Gỡ giới hạn chi tiêu tài khoản (đặt về 0 = không giới hạn). */
export async function clearSpendCap(client) {
  await client.setSpendCap(0);
  const prev = (await S.get("guard", {})) || {};
  await S.set({ guard: { ...prev, cap: 0, lastSet: 0, note: "Đã gỡ giới hạn chi tiêu." } });
}
