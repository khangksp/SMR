import * as THREE from "three";

/**
 * Dựng mặt bàn họp hình VÒNG KÍN BO TRÒN CẢ HAI ĐẦU (hình sân vận động) — đúng như model 3D tham
 * chiếu (`PhongHopA1/1-4.jpg`) và ảnh chụp thật: hai cạnh dài hai bên, hai đầu bo tròn, giữa rỗng.
 *
 * Bàn KHÔNG đặt số đo cứng mà suy ra từ chính các ghế trong sơ đồ 2D: lấy khung bao của ghế rồi thụt
 * vào một khoảng tầm tay với. Nhờ vậy người dùng kéo-thả lại sơ đồ ở tab "Sơ đồ chỗ ngồi" thì bàn 3D
 * tự co theo, không phải chỉnh tay lần hai.
 */

/** Khoảng từ mép bàn ra tới chỗ người ngồi (ghế + tầm với). */
export const REACH = 0.42;
/** Bề rộng mặt bàn làm việc của mỗi bên. */
export const SURFACE_DEPTH = 0.72;
/** Cao ĐÁY tấm mặt bàn (khối mặt bàn được đùn lên từ đây). */
export const TABLE_TOP_Y = 0.74;
export const TABLE_TOP_THICKNESS = 0.06;
/** Cao MẶT TRÊN của bàn — đây mới là chỗ đặt micro, biển tên, tài liệu... */
export const TABLE_SURFACE_Y = TABLE_TOP_Y + TABLE_TOP_THICKNESS;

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

/**
 * Suy ra kích thước bàn từ vị trí ghế: hai cạnh thẳng chạy hết chiều dài hai dãy ghế bên hông, hai
 * đầu bo tròn nhô thêm ra bằng đúng bán kính nửa bề ngang bàn.
 */
export function footprintFromSeats(seats: SeatPoint[]): TableFootprint | null {
  if (seats.length < 2) return null;

  const xs = seats.map((s) => s.x);
  const halfWidth = Math.max(0.5, (Math.max(...xs) - Math.min(...xs)) / 2 - REACH);

  // Ghế "bên hông" = ghế lệch hẳn sang trái/phải; ghế gần trục giữa là ghế ở hai đầu bàn (vd Chủ trì).
  const sideSeats = seats.filter((s) => Math.abs(s.x) > halfWidth * 0.5);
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

/** Đường bao mép ngoài (chỉ toạ độ) — tiện khi chỉ cần hình dáng. */
export function outlinePoints(fp: TableFootprint, segments = 48): THREE.Vector2[] {
  return edgeSamples(fp, segments).map((e) => new THREE.Vector2(e.x, e.z));
}

/**
 * Chiếu 1 chỗ ngồi lên mép bàn gần nhất → trả về chỗ đặt ghế (đã lùi ra ngoài `REACH`) và góc xoay
 * để ghế quay MẶT VÀO bàn.
 *
 * Làm vậy vì toạ độ % trong sơ đồ 2D là do người dùng kéo tay, không khớp từng centimet với hình
 * bàn thật; chiếu lên mép bàn thì ghế nào cũng áp sát bàn và quay đúng hướng.
 */
export function snapToTable(
  seat: SeatPoint,
  fp: TableFootprint,
): { x: number; z: number; rotationY: number } {
  const samples = edgeSamples(fp);

  let best = samples[0];
  let bestDist = Infinity;
  for (const e of samples) {
    const d = (e.x - seat.x) ** 2 + (e.z - seat.z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }

  return {
    x: best.x + best.nx * REACH,
    z: best.z + best.nz * REACH,
    // Ghế hướng mặt theo trục -Z nội bộ; để mặt quay vào bàn (ngược pháp tuyến) thì θ = atan2(nx, nz).
    rotationY: Math.atan2(best.nx, best.nz),
  };
}

/** Hình 2D của vòng bàn (sân vận động, có lỗ giữa) để ExtrudeGeometry dựng khối. */
function ringShape(fp: TableFootprint, inset: number): THREE.Shape {
  // Toạ độ Y của Shape sẽ thành -Z của thế giới sau khi xoay -90° quanh trục X, nên đảo dấu sẵn.
  const r = fp.halfWidth - inset;
  const shape = new THREE.Shape();
  shape.moveTo(-r, -fp.frontArcZ);
  shape.lineTo(-r, -fp.backArcZ);
  shape.absarc(0, -fp.backArcZ, r, Math.PI, 0, false);
  shape.lineTo(r, -fp.frontArcZ);
  shape.absarc(0, -fp.frontArcZ, r, 0, Math.PI, false);
  shape.closePath();

  const ri = r - SURFACE_DEPTH;
  if (ri > 0.12) {
    const hole = new THREE.Path();
    hole.moveTo(-ri, -fp.frontArcZ);
    hole.lineTo(-ri, -fp.backArcZ);
    hole.absarc(0, -fp.backArcZ, ri, Math.PI, 0, false);
    hole.lineTo(ri, -fp.frontArcZ);
    hole.absarc(0, -fp.frontArcZ, ri, 0, Math.PI, false);
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

/** Khối mặt bàn hoặc khối hông bàn (yếm gỗ), đã xoay nằm ngang. */
export function ringGeometry(fp: TableFootprint, thickness: number, inset = 0): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(ringShape(fp, inset), {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}
