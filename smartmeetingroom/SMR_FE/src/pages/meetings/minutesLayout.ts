/**
 * Bố cục tờ biên bản dùng chung với bản xuất Word/PDF (SMR_BE/app/services/minutesExport.py: LAYOUT).
 * Trang soạn vẽ đúng khổ A4, lề, cỡ chữ và độ rộng cột bảng như bản xuất để chữ xuống dòng giống nhau.
 * Sửa số ở đây thì sửa cả bên máy chủ.
 */
export const LAYOUT = {
  pageW: 21,
  marginLeft: 3,
  marginRight: 2,
  tableIndent: 0.75,
  sttW: 1.2,
} as const;

/** Bề rộng phần chữ (cm). */
export const TEXT_W = LAYOUT.pageW - LAYOUT.marginLeft - LAYOUT.marginRight;

/** Độ rộng cột bảng (cm) — cùng công thức với máy chủ (table_col_widths). */
export function tableColWidths(rows: string[][], total = TEXT_W - LAYOUT.tableIndent): number[] {
  const n = Math.max(1, ...rows.map((r) => r.length));
  const stt = /^(stt|tt)$/i.test((rows[0]?.[0] ?? "").trim());
  const weights = Array.from({ length: n }, (_, c) => {
    const longest = Math.max(0, ...rows.map((r) => Array.from((r[c] ?? "").trim()).length));
    return Math.min(Math.max(longest, 4), 40);
  });
  // cột phải chứa vừa từ dài nhất của nó (ước 0,24 cm mỗi ký tự ở cỡ 12 + lề trong ô)
  const mins = Array.from({ length: n }, (_, c) => {
    const word = Math.max(0, ...rows.flatMap((r) => (r[c] ?? "").split(/\s+/).map((w) => Array.from(w).length)));
    return Math.min(Math.round((word * 0.24 + 0.5) * 100) / 100, 6);
  });
  const fixed = stt && n > 1 ? LAYOUT.sttW : 0;
  const idx = Array.from({ length: n }, (_, i) => i).filter((i) => !(fixed && i === 0));
  const room = total - fixed;
  const totalW = idx.reduce((a, i) => a + weights[i], 0);
  const widths: Record<number, number> = {};
  idx.forEach((i) => (widths[i] = (room * weights[i]) / totalW));
  const short: Record<number, number> = {};
  idx.forEach((i) => {
    if (widths[i] < mins[i]) short[i] = mins[i] - widths[i];
  });
  const shortIds = Object.keys(short).map(Number);
  if (shortIds.length) {
    const spare: Record<number, number> = {};
    idx.forEach((i) => {
      if (!(i in short) && widths[i] > mins[i]) spare[i] = widths[i] - mins[i];
    });
    const need = shortIds.reduce((a, i) => a + short[i], 0);
    const have = Object.values(spare).reduce((a, b) => a + b, 0);
    const take = Math.min(need, have);
    shortIds.forEach((i) => (widths[i] += short[i] * (take / need)));
    Object.keys(spare).forEach((k) => (widths[Number(k)] -= have ? spare[Number(k)] * (take / have) : 0));
  }
  const out = idx.map((i) => Math.round(widths[i] * 100) / 100);
  return fixed ? [fixed, ...out] : out;
}
