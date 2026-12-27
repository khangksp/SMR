/**
 * Phần hình học BÀN VÒNG (hình sân vận động) dùng chung cho cả phòng 3D lẫn sơ đồ 2D — tách khỏi
 * `tableGeometry.ts` vì file này KHÔNG import three.js: sơ đồ 2D (bundle chính) gọi đúng các hàm
 * này để vẽ bàn và đặt ghế, nên 2D và 3D luôn ra cùng một kết quả.
 */

/** Khoảng từ mép bàn ra tới chỗ người ngồi (ghế + tầm với). */
export const REACH = 0.42;

export interface TableFootprint {
  /** Nửa bề ngang mép ngoài bàn (trục X) — cũng là bán kính của hai đầu bo tròn. */
  halfWidth: number;
  /** Tâm cung tròn đầu bàn phía màn hình (Z âm). */
  frontArcZ: number;
  /** Tâm cung tròn đầu bàn phía cửa ra vào (Z dương). */
  backArcZ: number;
}

export interface SeatPoint {
  x: number;
  z: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Ghế nào là ghế "bên hông" (2 dãy dọc 2 bên bàn), ghế nào ở hai đầu bàn (vd Chủ trì).
 * Lấy theo TRUNG VỊ độ lệch ngang chứ không theo ghế lệch xa nhất: một ghế lỡ thả ra xa không
 * được làm thay đổi cả cái bàn.
 */
export function sideSeatMask(seats: SeatPoint[]): boolean[] {
  const typical = median(seats.map((s) => Math.abs(s.x)));
  return seats.map((s) => typical > 0 && Math.abs(s.x) > typical * 0.5);
}

/**
 * Suy ra kích thước bàn từ vị trí ghế: hai cạnh thẳng chạy hết chiều dài hai dãy ghế bên hông, hai
 * đầu bo tròn nhô thêm ra bằng đúng bán kính nửa bề ngang bàn.
 *
 * Bề ngang lấy theo trung vị của các ghế bên hông (trước đây lấy ghế xa nhất trái/phải → thêm 1
 * ghế ở chỗ trống là cả bàn phình ra, kéo theo mọi ghế khác dời chỗ).
 */
export function footprintFromSeats(seats: SeatPoint[]): TableFootprint | null {
  if (seats.length < 2) return null;

  const mask = sideSeatMask(seats);
  const sideSeats = seats.filter((_, i) => mask[i]);
  const halfWidth = Math.max(
    0.5,
    (sideSeats.length ? median(sideSeats.map((s) => Math.abs(s.x))) : median(seats.map((s) => Math.abs(s.x)))) -
      REACH,
  );
  const zs = (sideSeats.length >= 2 ? sideSeats : seats).map((s) => s.z);

  return { halfWidth, frontArcZ: Math.min(...zs), backArcZ: Math.max(...zs) };
}

/** Một điểm trên mép bàn kèm hướng pháp tuyến chĩa ra ngoài (phía người ngồi). */
export interface EdgeSample {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/**
 * Lấy mẫu mép ngoài bàn kèm pháp tuyến. Pháp tuyến phải tính theo TỪNG ĐOẠN chứ không lấy hướng từ
 * tâm bàn ra: ở hai cạnh thẳng, hướng từ tâm ra là hướng chéo, ghế sẽ bị đẩy xiên và quay lệch —
 * chỉ hai đầu bo tròn mới thật sự toả ra từ tâm cung.
 */
export function edgeSamples(fp: TableFootprint, perSide = 40): EdgeSample[] {
  const out: EdgeSample[] = [];
  const sideLength = fp.backArcZ - fp.frontArcZ;

  for (let i = 0; i <= perSide; i += 1) {
    const z = fp.frontArcZ + (i / perSide) * sideLength;
    out.push({ x: -fp.halfWidth, z, nx: -1, nz: 0 });
    out.push({ x: fp.halfWidth, z, nx: 1, nz: 0 });
  }
  // Đầu bo tròn phía cửa (Z dương): quét nửa trên
  for (let i = 0; i <= perSide; i += 1) {
    const a = Math.PI - (i / perSide) * Math.PI;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    out.push({ x: nx * fp.halfWidth, z: fp.backArcZ + nz * fp.halfWidth, nx, nz });
  }
  // Đầu bo tròn phía màn hình (Z âm): quét nửa dưới
  for (let i = 0; i <= perSide; i += 1) {
    const a = Math.PI + (i / perSide) * Math.PI;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    out.push({ x: nx * fp.halfWidth, z: fp.frontArcZ + nz * fp.halfWidth, nx, nz });
  }
  return out;
}

/**
 * Chiếu 1 chỗ ngồi lên mép bàn gần nhất → trả về chỗ đặt ghế (đã lùi ra ngoài `REACH`) và góc xoay
 * để ghế quay MẶT VÀO bàn.
 *
 * Ở cạnh thẳng, điểm gần nhất được tính đúng (không chỉ lấy mẫu) để ghế giữ nguyên vị trí dọc bàn
 * như người dùng thả trong sơ đồ 2D, không bị nhảy theo bước lấy mẫu.
 */
export function snapToTable(
  seat: SeatPoint,
  fp: TableFootprint,
): { x: number; z: number; rotationY: number } {
  let best: EdgeSample = { x: -fp.halfWidth, z: fp.frontArcZ, nx: -1, nz: 0 };
  let bestDist = Infinity;
  const consider = (e: EdgeSample) => {
    const d = (e.x - seat.x) ** 2 + (e.z - seat.z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  };

  // Hai cạnh thẳng: chiếu vuông góc
  const zOnSide = Math.min(fp.backArcZ, Math.max(fp.frontArcZ, seat.z));
  consider({ x: -fp.halfWidth, z: zOnSide, nx: -1, nz: 0 });
  consider({ x: fp.halfWidth, z: zOnSide, nx: 1, nz: 0 });
  // Hai đầu bo tròn: chiếu theo hướng từ tâm cung (chỉ khi ghế nằm phía ngoài cạnh thẳng)
  for (const [cz, sign] of [
    [fp.backArcZ, 1],
    [fp.frontArcZ, -1],
  ] as const) {
    const dz = seat.z - cz;
    if (dz * sign <= 0) continue;
    const len = Math.hypot(seat.x, dz) || 1;
    const nx = seat.x / len;
    const nz = dz / len;
    consider({ x: nx * fp.halfWidth, z: cz + nz * fp.halfWidth, nx, nz });
  }

  return {
    x: best.x + best.nx * REACH,
    z: best.z + best.nz * REACH,
    // Ghế hướng mặt theo trục -Z nội bộ; để mặt quay vào bàn (ngược pháp tuyến) thì θ = atan2(nx, nz).
    rotationY: Math.atan2(best.nx, best.nz),
  };
}
