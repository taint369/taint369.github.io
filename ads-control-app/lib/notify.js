// Gửi cảnh báo: thông báo của trình duyệt + Telegram (nếu đã cấu hình).
export function makeNotifier(cfg) {
  const { bot_token, chat_id } = cfg.telegram || {};

  return async function notify(text, { title = "Ads Control", campaign = "" } = {}) {
    try {
      if (globalThis.chrome?.notifications) {
        chrome.notifications.create({
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/icon128.png"),
          title: `Ads Control · ${title}`,
          message: campaign ? `${campaign}\n${text.split("\n")[0].slice(0, 200)}` : text.slice(0, 250),
        });
      }
    } catch (e) { console.warn("[notify] thông báo trình duyệt lỗi:", e); }

    if (bot_token && chat_id) {
      try {
        await fetch(`https://api.telegram.org/bot${encodeURIComponent(bot_token)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ chat_id, text }).toString(),
        });
      } catch (e) { console.warn("[telegram] gửi thất bại:", e.message); }
    }
  };
}
