# Ads Control – app Facebook Ads cho iPhone và Android

Cùng mã nguồn với tiện ích Chrome/Cốc Cốc, chạy như một **web app cài ra màn hình chính (PWA)**. Mọi dữ liệu và token nằm trên điện thoại của bạn, chưa cần máy chủ riêng.

Có đủ: tổng quan, bảng campaign, tự tắt theo số tiền / theo tên campaign, tự tắt theo chi phí mỗi tin nhắn, giới hạn chi tiêu tài khoản cách ngưỡng thanh toán, chọn tài khoản quảng cáo, đối chiếu ID Facebook, cảnh báo Telegram.

## Điều cần biết trước

- **App chỉ đồng bộ và chạy luật khi đang mở.** iPhone/Android tạm dừng trang chạy nền, nên luật tự tắt không chạy khi bạn khoá máy hoặc thoát app. Muốn chạy 24/7 cần máy chủ (bước sau).
- **Đăng nhập Facebook trên web không tự làm mới token** (khác tiện ích). Token đăng nhập sống khoảng 1–2 giờ, sau đó app báo cần đăng nhập lại. Dùng **token System User** dán tay (Cách 2) thì không phải đăng nhập lại.
- Thông báo đẩy trên iPhone rất hạn chế với web app; hãy dùng **Telegram** để nhận cảnh báo.
- App cần chạy qua **HTTPS** để cài được lên điện thoại và để Facebook chấp nhận địa chỉ đăng nhập.

## Cách 1 (nhanh nhất): đưa lên hosting tĩnh miễn phí rồi cài ra màn hình chính

Đây chỉ là hosting file tĩnh (không phải máy chủ chạy luật). Chọn một dịch vụ, ví dụ Cloudflare Pages, Netlify hoặc GitHub Pages, rồi tải **toàn bộ thư mục này** lên (kéo thả cũng được với Netlify/Cloudflare Pages). Bạn sẽ có địa chỉ dạng `https://ten-cua-ban.pages.dev/`.

1. Chạy thử trên máy tính trước nếu muốn: `node serve.mjs` rồi mở http://localhost:8080
2. Trong app Meta của bạn (developers.facebook.com):
   - **Cài đặt → Cơ bản → Miền ứng dụng**: thêm tên miền hosting (vd. `ten-cua-ban.pages.dev`, không có `https://`).
   - Thêm nền tảng **Website** với URL `https://ten-cua-ban.pages.dev/`.
   - **Facebook Login → Cài đặt → Valid OAuth Redirect URIs**: thêm `https://ten-cua-ban.pages.dev/oauth.html` (đúng như hộp thoại đăng nhập của app hiển thị). Bật OAuth ứng dụng khách và OAuth web.
3. Trên điện thoại mở địa chỉ hosting:
   - **iPhone (Safari)**: nút Chia sẻ → **Thêm vào Màn hình chính**.
   - **Android (Chrome)**: menu ⋮ → **Cài đặt ứng dụng** / **Thêm vào màn hình chính**.
4. Mở app, bấm **Đăng nhập bằng Facebook** (hoặc dán token ở Cách 2).

## Cách 2: đóng gói thành app Android/iOS bằng Capacitor (để đưa lên cửa hàng sau này)

Cần máy tính có Node.js; Android cần Android Studio; **iOS cần máy Mac, Xcode và tài khoản Apple Developer** (khoảng 99 USD/năm; Google Play khoảng 25 USD một lần).

```
npm install
npm run cap:add:android      # và/hoặc: npm run cap:add:ios
npm run cap:sync
npm run cap:open:android     # mở Android Studio để chạy/build APK (hoặc cap:open:ios)
```

Lưu ý quan trọng: bản đóng gói chạy với địa chỉ nội bộ (`https://localhost` trên Android, `capacitor://localhost` trên iOS) mà Facebook không chấp nhận làm địa chỉ đăng nhập. Hai cách xử lý:
- Dùng **token dán tay (Cách 2)** trong app; hoặc
- Cho vỏ Capacitor mở thẳng địa chỉ hosting ở Cách 1: thêm `"url": "https://ten-cua-ban.pages.dev"` vào mục `server` trong `capacitor.config.json` rồi `npm run cap:sync`.

Phần Capacitor chưa được thử trong môi trường tạo ra gói này (không có Android Studio/Xcode).

## Đã kiểm tra

Chạy thử trên Chromium với khung hình điện thoại 390×844 và Facebook/Graph API giả lập: dữ liệu mẫu, đăng nhập bằng cửa sổ bật lên, đăng nhập kiểu chuyển trang của app đã cài ra màn hình chính (cả địa chỉ trả về có đuôi `#_=_`), chọn tài khoản quảng cáo, token gửi trong URL (không dùng header Authorization). **Chưa thử** trên iPhone/Android thật và với Facebook thật. Nếu Facebook từ chối yêu cầu từ trình duyệt (CORS) thì đó là điểm cần máy chủ ở bước sau.

## Cập nhật khi tiện ích thay đổi

Thư mục `lib/`, `ui/` được sao chép từ tiện ích. Lớp thích ứng với web nằm trong `app/shim.js` và `app/boot.js`; sửa tính năng thì sửa ở tiện ích rồi chép lại `lib/` và `ui/`.
