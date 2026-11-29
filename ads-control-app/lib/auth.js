// Đăng nhập Facebook (OAuth, luồng client-side) để lấy token, không cần dán tay.
// Chỉ dùng phiên đăng nhập Facebook sẵn có của trình duyệt; tiện ích KHÔNG lưu mật khẩu Facebook.
import { MetaError } from "./meta.js";

export const redirectUrl = () => chrome.identity.getRedirectURL();

/** App ID của Meta là một dãy số (thường 15–16 chữ số), không phải tên người dùng hay ID trang cá nhân. */
export const isValidAppId = (id) => /^\d{10,20}$/.test(String(id ?? "").trim());
export const APP_ID_HELP =
  "Meta App ID phải là một dãy số (khoảng 15–16 chữ số) của ứng dụng bạn tạo trên developers.facebook.com " +
  "(Ứng dụng → Cài đặt → Cơ bản → ID ứng dụng). Đó không phải tên người dùng hay ID trang cá nhân Facebook.";

/**
 * Đọc địa chỉ Facebook trả về. Facebook hay gắn thêm đuôi "#_=_" (làm state bị lệch) và có thể
 * đặt tham số ở phần ? hoặc phần #, nên gộp cả hai và bỏ đuôi thừa.
 */
export function parseAuthResponse(resp) {
  const u = new URL(resp);
  const frag = u.hash.replace(/^#/, "").split("#")[0];
  const params = new URLSearchParams(u.search);
  for (const [k, v] of new URLSearchParams(frag)) params.set(k, v);
  return { params };
}

/**
 * Mở (interactive = true) hoặc làm mới im lặng (interactive = false) phiên đăng nhập Facebook.
 * Trả về { token, expiresAt }.
 */
export async function loginWithFacebook(meta, { interactive }) {
  if (!meta.app_id) throw new MetaError("Chưa nhập Meta App ID.", { auth: true });
  if (!isValidAppId(meta.app_id)) throw new MetaError(APP_ID_HELP, { auth: true });
  const state = crypto.randomUUID();
  const url = `https://www.facebook.com/${meta.api_version || "v23.0"}/dialog/oauth?` + new URLSearchParams({
    client_id: meta.app_id.trim(),
    redirect_uri: redirectUrl(),
    response_type: "token",
    scope: "ads_read,ads_management",
    state,
  });

  let resp;
  try {
    resp = await chrome.identity.launchWebAuthFlow({ url, interactive });
  } catch (e) {
    throw new MetaError(
      interactive ? `Không hoàn tất đăng nhập Facebook: ${e.message}` : "Facebook yêu cầu bạn đăng nhập lại.",
      { auth: true });
  }
  if (!resp) throw new MetaError("Facebook không trả về kết quả đăng nhập.", { auth: true });

  const { params: p } = parseAuthResponse(resp);
  if (p.get("error")) {
    throw new MetaError(`Facebook từ chối đăng nhập: ${p.get("error_description") || p.get("error")}`, { auth: true });
  }
  if (p.get("state") !== state) throw new MetaError("Phản hồi đăng nhập không khớp (state), đã bỏ qua.", { auth: true });
  const token = p.get("access_token");
  if (!token) throw new MetaError("Facebook không trả về access token.", { auth: true });
  const ttl = Number(p.get("expires_in")) || 5400; // không có thì giả định 1,5 giờ
  return { token, expiresAt: Date.now() + ttl * 1000 };
}
