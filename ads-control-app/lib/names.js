// So khớp tên campaign: chứa từ khoá, không phân biệt hoa/thường và dấu tiếng Việt.

export function norm(s) {
  return String(s ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // bỏ dấu
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Tên có chứa từ khoá không (từ khoá rỗng thì không khớp). */
export function nameContains(name, pattern) {
  const p = norm(pattern);
  return p !== "" && norm(name).includes(p);
}

export function matchesAny(name, patterns) {
  return (patterns || []).some((p) => nameContains(name, p));
}

/**
 * Trong danh sách [{ match, spend }], tìm mục khớp tên campaign.
 * Nhiều mục cùng khớp: lấy mục có từ khoá dài nhất (cụ thể nhất), bằng nhau thì lấy mục đứng trước.
 */
export function bestMatch(name, entries) {
  let best = null;
  for (const e of entries || []) {
    if (!nameContains(name, e.match)) continue;
    if (!best || norm(e.match).length > norm(best.match).length) best = e;
  }
  return best;
}
