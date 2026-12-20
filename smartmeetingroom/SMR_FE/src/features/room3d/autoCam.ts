/** Nhớ lựa chọn camera phòng 3D tự lia theo người nói (theo máy) — sân khấu web và trang họp nhúng trong app dùng chung. */
export const AUTO_CAM_KEY = "smr.stage.autoCam";

/** Mặc định BẬT; chỉ tắt khi người dùng đã bấm tắt trên máy này. */
export function readAutoCam(): boolean {
  try {
    return localStorage.getItem(AUTO_CAM_KEY) !== "0";
  } catch {
    return true;
  }
}
