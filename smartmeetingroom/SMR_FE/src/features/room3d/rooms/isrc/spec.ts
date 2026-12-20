/**
 * Thông số dựng lại PHÒNG ISRC — Trung tâm Nghiên cứu Hệ thống Thông minh.
 *
 * Suy ra từ video quay thật (`PhongISRC/`, đã cắt frame vào `PhongISRC/frames/`). Khác hẳn phòng
 * họp A1: đây là phòng LAB — sàn thảm xanh, tường trắng trơn (không ốp gỗ), trần có dàn đèn LED
 * hình tổ ong, mảng tấm tiêu âm lục giác nhiều màu trên tường, bàn họp hình lục giác ghép từ 6
 * mảnh, và các dãy bàn làm việc máy tính.
 *
 * Số đo theo MÉT, trục Y hướng lên, gốc toạ độ ở giữa sàn:
 *   -Z = tường trên (TV dashboard + cụm bàn đen) và phòng server ở góc trên-phải
 *   +Z = tường dưới (mảng lục giác, đồng hồ, cửa ban công); cửa chính ở góc vát dưới-trái
 *   -X = tường có cửa ban công + cụm bàn đen     +X = tường phải có TV dashboard thứ hai
 *
 * ĐÂY LÀ SỐ ĐO ƯỚC LƯỢNG theo tỉ lệ người/ghế/cửa trong video, chưa đo thực địa. Có số thật thì
 * sửa đúng file này, mọi thứ còn lại tự co theo.
 */

export const ROOM = {
  /** Kích thước HỘP BAO của phòng. Phòng thật không vuông vức — xem FLOOR_PLAN bên dưới. */
  width: 15.6,
  length: 11.0,
  height: 3.2,
  /** Chân tường nhựa/sơn sẫm chạy quanh phòng, cao chừng gang tay. */
  skirtingHeight: 0.1,
} as const;

/**
 * MẶT BẰNG phòng — theo hình vẽ paint của chính người dùng (bản chốt cuối). Đa giác 6 cạnh, KHÔNG
 * đối xứng: cả nửa phải của bản cũ nằm ngoài toà nhà.
 *
 *      H ───── A                          tường trên (H→A, vuông góc tường trái): TV + cụm bàn đen
 *      │        ╲  ╲                      A→C: tường ngoài chạy CHÉO 45° = lưng phòng server
 *      │ bàn đen │ server ╲               phòng server: vách kính mờ A→S1 (đứng), S1→S2 (chéo, mang
 *      │        S1    ╲    ╲                bảng tên + TV), S2→C (ngang, có cửa kính)
 *      │ bàn (8)   ╲ TV  ─── C
 *      F             S2  cửa │            S1→S2 SONG SONG với cửa chính E→F: bước vào là nhìn thẳng
 *        ╲ cửa chính   (9)  bàn│ TV         ngay vào TV và chữ tên trung tâm
 *          E ─────────────── D            tường dưới: tủ điện · mảng lục giác + đồng hồ · cửa ban công
 *
 * Toạ độ (x, z) theo mét, gốc là tâm HỘP BAO cũ (15,6 × 11 m) để các mốc bên trái giữ nguyên.
 */
/**
 * Cửa chính (frame f044/f045): cửa đôi khung nhôm trắng. Lối vào CHỈ có bộ cửa này — không có mảng
 * tường hai bên — nên cạnh vát của mặt bằng dài đúng bằng bề ngang khuôn cửa.
 */
export const MAIN_DOOR = {
  /** Bề ngang hai cánh. */
  width: 1.5,
  /** Bản rộng khuôn cửa mỗi bên. */
  casing: 0.07,
} as const;

export const PLAN = {
  /** Toạ độ Z của tường dưới. */
  backZ: 4.6,
  /** Góc vát dưới-trái chứa cửa chính: lùi bao nhiêu mét theo cả X lẫn Z (vát 45° ⇒ chia √2). */
  entranceChamfer: (MAIN_DOOR.width + 2 * MAIN_DOOR.casing) / Math.SQRT2,
  /** Tường phải (đối diện tường có cụm bàn đen). */
  rightX: 2.5,
} as const;

const HW = ROOM.width / 2;
const HL = ROOM.length / 2;

/** Góc trên của phòng server — nơi tường trên gặp tường chéo. */
const A: [number, number] = [-3.5, -HL];
/** Tường chéo gặp tường phải. A→C nghiêng đúng 45°. */
const C: [number, number] = [PLAN.rightX, -HL + (PLAN.rightX - A[0])];

/** 6 đỉnh mặt bằng, đi vòng bắt đầu từ góc trên phòng server (A). Cạnh i nối đỉnh i → i+1. */
export const FLOOR_PLAN: [number, number][] = [
  A,
  C,
  [PLAN.rightX, PLAN.backZ], // D — góc vuông dưới-phải
  [-HW + PLAN.entranceChamfer, PLAN.backZ], // E
  [-HW, PLAN.backZ - PLAN.entranceChamfer], // F
  [-HW, -HL], // H — góc trên-trái VUÔNG: tường trên thẳng, vuông góc tường trái
];

/** Chỉ số cạnh trong FLOOR_PLAN, đặt tên cho dễ đọc. */
export const WALL = {
  /** Lưng phòng server (tường ngoài chạy chéo). */
  front: 0,
  /** Tường phải có TV dashboard thứ hai. */
  tvRight: 1,
  back: 2,
  entrance: 3,
  sideLeft: 4,
  /** Tường trên có TV dashboard + cụm bàn đen phía dưới. */
  tvLeft: 5,
} as const;

/**
 * PHÒNG SERVER: hộp KÍNH MỜ cao kịch trần chiếm góc trên-phải, lưng là tường chéo A→C. Ba mặt kính
 * hướng vào phòng:
 *   A → corner  : mặt đứng, nhìn sang cụm bàn đen
 *   corner → faceEnd : mặt CHÉO mang bảng tên trung tâm + TV — song song với cửa chính
 *   faceEnd → C : mặt ngang, có cửa kính vào phòng server
 */
export const SERVER = {
  back: A,
  corner: [A[0], -1.5] as [number, number],
  faceEnd: [-1.5, 0.5] as [number, number],
  end: C,
  /** Tâm cửa kính trên mặt ngang (theo X). */
  doorX: 0.2,
} as const;

/** Điểm chắc chắn nằm trong lòng phòng — để biết pháp tuyến tường chĩa vào phía nào. */
const INSIDE: [number, number] = [-3.5, 1.5];

/**
 * Trung điểm, chiều dài và pháp tuyến hướng VÀO TRONG phòng của cạnh tường thứ `i`, kèm góc xoay
 * quanh Y để mặt trước (+Z nội bộ) của một vật treo tường nhìn đúng theo pháp tuyến.
 */
export function wallSegment(i: number) {
  const [px, pz] = FLOOR_PLAN[i];
  const [qx, qz] = FLOOR_PLAN[(i + 1) % FLOOR_PLAN.length];
  const dx = qx - px;
  const dz = qz - pz;
  const length = Math.hypot(dx, dz);
  const x = (px + qx) / 2;
  const z = (pz + qz) / 2;
  // Hai pháp tuyến có thể; lấy cái chĩa về lòng phòng. Gốc toạ độ giờ nằm trong phòng server nên
  // không dùng gốc làm mốc được nữa.
  let nx = -dz / length;
  let nz = dx / length;
  if (nx * (INSIDE[0] - x) + nz * (INSIDE[1] - z) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { x, z, length, nx, nz, rotationY: Math.atan2(nx, nz) };
}

/** Tường trên — đặt TV dashboard thứ nhất, cụm bàn đen chạy dọc phòng ngay dưới nó. */
export function tvWall() {
  return wallSegment(WALL.tvLeft);
}

/**
 * Hai cụm bàn đen, mỗi cụm kê SÁT GIỮA một tường TV và chạy vuông góc ra giữa phòng; bàn lục giác
 * nằm thẳng hàng ngay phía trước. Cửa ban công tường trái đặt ngang tâm cụm bàn đen bên trái để dãy
 * ghế phía trong nhìn THẲNG ra ban công (frame video 00:05).
 */
export const COLUMN = {
  /** Đầu cụm bàn trái cách tường trên — chỉ chừa phần ốp quanh hốc TV (dày 0,12 m). */
  deskGap: 0.15,
  /** Tương tự với tường phải. */
  rightDeskGap: 0.15,
  /** Chiều dài cụm bàn đen: 2 chỗ mỗi bên × 1 m. */
  deskLength: 2.0,
} as const;

export function deskColumn() {
  const w = tvWall();
  const deskCenterZ = w.z + COLUMN.deskGap + COLUMN.deskLength / 2;
  return { x: w.x, deskCenterZ, deskEndZ: deskCenterZ + COLUMN.deskLength / 2 };
}

/** Cụm bàn đen bên phải: sát giữa tường phải, chạy ngang về phía bàn lục giác (9). */
export function rightDeskRow() {
  const w = wallSegment(WALL.tvRight);
  const deskCenterX = w.x - COLUMN.rightDeskGap - COLUMN.deskLength / 2;
  return { z: w.z, deskCenterX, deskEndX: deskCenterX - COLUMN.deskLength / 2 };
}

/**
 * Khung sơ đồ ghế 2D (lưới 100×100 %) phủ TRỌN phần phòng còn lại: X từ −7,8 tới +2,5, Z từ −5,5 tới
 * +4,6 — ghế đặt đâu trên sơ đồ cũng rơi đúng chỗ đó trong phòng.
 */
export const LAYOUT_AREA = {
  width: PLAN.rightX + HW,
  length: PLAN.backZ + HL,
  offsetX: (PLAN.rightX - HW) / 2,
  offsetZ: (PLAN.backZ - HL) / 2,
} as const;

/**
 * Màn hình tương tác trên xe chữ A, đứng trước mặt kính phòng server. Vị trí dọc mặt kính + cỡ màn
 * lấy theo ảnh camera thật (20/10/2026; màn thật to hơn số đo mặc định ~1,22 lần), nhưng đặt SONG SONG
 * mặt kính và cách ra DISPLAY_GAP — chân chữ A xoè ~0,4 m ra sau, sát hơn là cắm vào kính.
 */
const DISPLAY_GAP = 0.6;
const DISPLAY_ALONG = -1.67; // m, tính từ đầu mặt kính phía phòng (SERVER.faceEnd) ngược về góc
export const DISPLAY = (() => {
  const [ax, az] = SERVER.corner;
  const [bx, bz] = SERVER.faceEnd;
  const len = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / len;
  const dz = (bz - az) / len;
  // pháp tuyến của mặt kính hướng ra phòng
  const nx = -dz;
  const nz = dx;
  return {
    position: [bx + dx * DISPLAY_ALONG + nx * DISPLAY_GAP, 0, bz + dz * DISPLAY_ALONG + nz * DISPLAY_GAP] as [
      number,
      number,
      number,
    ],
    rotationY: Math.atan2(nx, nz),
    scale: 1.22,
  };
})();

/** Bảng màu lấy theo video: thảm xanh, tường trắng, gỗ cao su sáng, ghế lưới đen, khung thép. */
export const PALETTE = {
  /** Thảm trải sàn màu xanh denim, có hạt lấm tấm. */
  carpet: "#44607f",
  carpetFleck: "#36506c",
  wall: "#f3f2ef",
  wallShade: "#e7e6e2",
  ceiling: "#fafafa",
  skirting: "#dedbd4",
  /** Đèn LED tổ ong trên trần. */
  ledTube: "#ffffff",
  /** Mặt bàn gỗ cao su ghép thanh, màu sáng. */
  wood: "#dcb98a",
  woodEdge: "#c19a63",
  /** Chân bàn lục giác sơn XANH, không phải thép bạc (xem ảnh mô phỏng). */
  tableLeg: "#2f4a74",
  /** Bàn máy tính: mặt và hộc tủ đều màu ĐEN. */
  deskDark: "#242629",
  /** Ghế họp bọc nâu sẫm, chân quỳ INOX (frame f008/f022). */
  chairFabric: "#4a3c38",
  chairFrame: "#c9cdd1",
  /** Ghế xoay ở bàn máy tính: trắng. */
  /** Chân bàn/ghế thép sơn bạc. */
  metal: "#9fa3a7",
  metalDark: "#6d7175",
  chrome: "#c6cacd",
  /** Ghế lưới đen. */
  chairMesh: "#2a2c30",
  chairSeat: "#1f2125",
  /** Tủ hộc gỗ dưới bàn làm việc — tông gỗ sẫm hơn mặt bàn. */
  cabinet: "#b8803f",
  cabinetDark: "#96672f",
  /** Tấm tiêu âm lục giác trên tường. */
  hexPanel: ["#c9ce79", "#2b2f58", "#b8292f", "#7c7a76", "#4a3a63", "#d8d6cf"],
  /** Bảng tên trung tâm: chữ vàng + đỏ trên nền XANH của hốc tường. */
  signYellow: "#f2c500",
  signRed: "#e8402a",
  alcove: "#1b4a8c",
  alcoveDark: "#163c73",
  /** Phòng server: vách kính MỜ, khung nhôm xám, tường bên trong xám nhạt. */
  frosted: "#d6dbdf",
  frostedFrame: "#8f979e",
  serverWall: "#cfd3d6",
  /** Ghế nhựa đỏ + thùng giấy trong góc. */
  stoolRed: "#c62828",
  carton: "#b98b55",
  screenOff: "#15181d",
  screenFrame: "#1b1d22",
  /** Tủ rack thiết bị màu đen. */
  rack: "#1c1e22",
  glass: "#cfe0e6",
  /** Thảm chùi chân xanh ngọc trước cửa ra vào. */
  mat: "#1f9aa8",
  /** Trạng thái ghế — giống hệt sơ đồ 2D và màn hình TV. */
  seatPresent: "#2fbf5f",
  seatAssigned: "#6b7280",
  seatEmpty: "#cbd5e1",
  seatSpeaking: "#AD171C",
} as const;
