/** Tên file để hiển thị: bỏ tiền tố uuid4().hex mà BE thêm vào khi lưu (xem
 *  helpers/FileStorageHelper.py::save_file / display_filename). Không bỏ thì người dùng thấy
 *  "23403c6184d245458df28cfa9f48ceb2_phat-bieu.wav". */
export function recordingFileName(filePath: string): string {
  return filePath.split("/").pop()?.replace(/^[0-9a-f]{32}_/i, "") ?? filePath;
}

/** Độ dài bản ghi. Một lượt phát biểu thường dưới 1 phút, nên làm tròn theo phút là ra "0 phút" —
 *  dưới 1 phút phải hiện theo giây, từ 1 phút trở lên hiện "phút:giây". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} giây`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m} phút` : `${m} phút ${s} giây`;
}
