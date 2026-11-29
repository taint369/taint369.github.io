// Liên kết mở Ads Manager. Ads Manager dùng chung phiên đăng nhập với facebook.com:
// nếu trình duyệt đang đăng nhập Facebook thì mở thẳng vào; nếu hết phiên, Facebook hiện trang đăng nhập
// rồi tự quay lại Ads Manager. Tiện ích không đọc, lưu hay điền mật khẩu.
const BASE = "https://adsmanager.facebook.com/adsmanager/manage/campaigns";

export function adsManagerUrl(accountId, campaignId) {
  const p = new URLSearchParams();
  const act = String(accountId ?? "").replace(/^act_/, "");
  if (/^\d+$/.test(act)) p.set("act", act);
  if (/^\d+$/.test(String(campaignId ?? ""))) p.set("selected_campaign_ids", String(campaignId));
  const q = p.toString();
  return q ? `${BASE}?${q}` : BASE;
}
