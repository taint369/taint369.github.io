// Lớp mỏng bọc chrome.storage.local.
import { mergeConfig } from "./defaults.js";

export async function get(key, fallback = null) {
  const r = await chrome.storage.local.get(key);
  return r[key] ?? fallback;
}
export async function set(obj) {
  await chrome.storage.local.set(obj);
}
export async function getConfig() {
  return mergeConfig(await get("config"));
}
export async function saveConfig(cfg) {
  await set({ config: cfg });
}
export async function loadAll() {
  const r = await chrome.storage.local.get(["config", "campaigns", "daily", "alerts", "state", "onboarded"]);
  return {
    cfg: mergeConfig(r.config),
    campaigns: r.campaigns || [],
    daily: r.daily || [],
    alerts: r.alerts || [],
    state: r.state || {},
    onboarded: !!r.onboarded,
  };
}
export async function clearData() {
  await chrome.storage.local.remove(["campaigns", "daily", "alerts", "state", "mockState", "mockBilling", "guard"]);
}
export const store = { get, set };
