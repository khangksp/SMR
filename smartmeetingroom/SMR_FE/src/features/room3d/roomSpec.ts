/**
 * Thông số dựng lại PHÒNG HỌP A1 trong không gian 3D — suy ra từ ảnh chụp thật của phòng
 * (`PhongHopA1/`) đối chiếu với sức chứa đã khai trong hệ thống (19 chỗ quanh bàn).
 *
 * Toàn bộ số đo theo MÉT, trục Y hướng lên, gốc toạ độ ở giữa sàn phòng:
 *   -Z = đầu phòng (tường có màn hình lớn)   +Z = cuối phòng (cửa ra vào, đầu bàn bo tròn)
 *   -X = dãy ghế A                            +X = dãy ghế B
 *
 * Đây là số đo ƯỚC LƯỢNG theo tỉ lệ người/ghế/gạch nền trong ảnh, chưa phải số đo thực địa. Khi có
 * kích thước thật chỉ cần sửa ở file này, mọi thứ còn lại tự co theo.
 */

export const ROOM = {
  /** Bề ngang phòng (trục X). Nới từ 7,4 m lên 8,2 m để tường đầu phòng xếp đủ 5 khoang theo ảnh
   *  thật: tủ | bảng nội quy | màn hình | bàn máy tính | tủ. */
  width: 8.2,
  /** Chiều dài phòng (trục Z) — phòng dài và hẹp, thấy rõ trong ảnh chụp dọc. */
  length: 13,
  /** Cao từ sàn tới trần giữa phòng. */
  height: 3.3,
  /** Mép dưới tường ốp gỗ sẫm, phần trên sơn trắng. */
  wainscotHeight: 1.05,
  /** Chỉ gỗ chạy ngang trên cùng phần ốp. */
  wainscotCapHeight: 0.07,
  /** Trần giật cấp: dải quanh chu vi thấp hơn tấm trần giữa, khe giữa 2 cấp giấu đèn hắt. */
  soffitDepth: 0.26,
  soffitWidth: 0.95,
} as const;

/**
 * Khung thiết kế sơ đồ ghế 2D là lưới 100×100 (%). Vùng này ánh xạ sang một hình chữ nhật trong
 * phòng — nhỏ hơn phòng để bàn ghế không dính tường. Nhờ vậy sơ đồ 2D người dùng kéo-thả ở tab
 * "Sơ đồ chỗ ngồi" và cảnh 3D luôn khớp nhau mà không phải nhập lại toạ độ lần hai.
 */
export const LAYOUT_AREA = {
  /** Chọn sao cho 2 dãy ghế A (x=26%) và B (x=74%) rơi vào khoảng ±1,68 m — vừa đúng hai bên bàn,
   *  còn chừa lối đi ~1,7 m mỗi bên cho hàng ghế dự thính sát tường như trong ảnh. */
  width: 7.0,
  /** Hai đầu bàn bo tròn nhô thêm ra ngoài dãy ghế cuối, nên vùng này phải ngắn lại
   *  để đầu bàn không ăn vào chỗ đặt màn hình và cửa. */
  length: 9.8,
  /** Dịch nhẹ về phía cuối phòng: đầu phòng phải chừa chỗ cho màn hình và bục phát biểu. */
  offsetZ: 0.1,
} as const;

/** % trong khung sơ đồ 2D → toạ độ X trong phòng. */
export function layoutXToWorld(xPercent: number): number {
  return (xPercent / 100 - 0.5) * LAYOUT_AREA.width;
}

/** % trong khung sơ đồ 2D → toạ độ Z trong phòng. */
export function layoutYToWorld(yPercent: number): number {
  return (yPercent / 100 - 0.5) * LAYOUT_AREA.length + LAYOUT_AREA.offsetZ;
}

/**
 * Bảng màu lấy theo ảnh thật: tường trắng + ốp gỗ nâu đỏ sẫm, nền gạch men cam đất, bàn mặt trắng
 * viền gỗ, ghế gỗ nệm kem.
 */
export const PALETTE = {
  wall: "#f2efe9",
  /** Tủ cao hai bên màn hình: gỗ vàng sáng (model 3D tham chiếu tô vàng, ảnh thật là gỗ mật ong). */
  cabinetGold: "#d9a528",
  cabinetGoldDark: "#b4821a",
  /** Ghế dự thính: ghế khung sắt bọc nỉ XANH, có bàn viết gập — đặc trưng nhất trong model tham chiếu. */
  observerSeat: "#2b3f8f",
  observerFrame: "#24262b",
  /** Mặt trống đồng treo cạnh cửa ra vào. */
  bronze: "#c89a2e",
  bronzeDark: "#8a6a1c",
  ceiling: "#fbfaf8",
  soffit: "#f6f4f0",
  coveLight: "#fff4dd",
  floorTile: "#cf9470",
  floorGrout: "#b57a58",
  wood: "#7a3621",
  woodDark: "#5d2414",
  woodLight: "#9a4b2c",
  tableTop: "#f1efe8",
  chairWood: "#6b2d1a",
  chairCushion: "#e6ddc9",
  screenFrame: "#4e1f10",
  screenOff: "#14161d",
  glass: "#aec4cc",
  metal: "#9aa0a6",
  nameplate: "#fbfbf8",
  /** Trạng thái ghế — khớp với sơ đồ 2D và màn hình TV. */
  seatPresent: "#2fbf5f",
  seatAssigned: "#6b7280",
  seatEmpty: "#cbd5e1",
  seatSpeaking: "#AD171C",
} as const;

/** Số khung ảnh treo mỗi bên tường dài — treo kín hai bên như trong ảnh thật. */
export const PHOTO_FRAMES_PER_WALL = 6;

/** Máy lạnh âm trần dạng cassette chạy dọc giữa phòng. */
export const AC_UNITS_Z = [-3.6, 0.2, 4] as const;
