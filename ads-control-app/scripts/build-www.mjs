// Sao chép các file web vào thư mục www/ để Capacitor đóng gói thành app Android/iOS.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "www");
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
for (const f of ["index.html", "oauth.html", "manifest.webmanifest", "sw.js", "app", "lib", "ui", "icons"]) {
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
}
console.log("Đã tạo", out);
