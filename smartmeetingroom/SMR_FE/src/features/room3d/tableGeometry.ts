import * as THREE from "three";

import { edgeSamples, type TableFootprint } from "./seatRing";

/**
 * Dựng mặt bàn họp hình VÒNG KÍN BO TRÒN CẢ HAI ĐẦU (hình sân vận động) — đúng như model 3D tham
 * chiếu (`PhongHopA1/1-4.jpg`) và ảnh chụp thật: hai cạnh dài hai bên, hai đầu bo tròn, giữa rỗng.
 *
 * Bàn KHÔNG đặt số đo cứng mà suy ra từ chính các ghế trong sơ đồ 2D: lấy khung bao của ghế rồi thụt
 * vào một khoảng tầm tay với. Nhờ vậy người dùng kéo-thả lại sơ đồ ở tab "Sơ đồ chỗ ngồi" thì bàn 3D
 * tự co theo, không phải chỉnh tay lần hai.
 */

export { REACH, edgeSamples, footprintFromSeats, snapToTable } from "./seatRing";
export type { EdgeSample, SeatPoint, TableFootprint } from "./seatRing";

/** Bề rộng mặt bàn làm việc của mỗi bên. */
export const SURFACE_DEPTH = 0.72;
/** Cao ĐÁY tấm mặt bàn (khối mặt bàn được đùn lên từ đây). */
export const TABLE_TOP_Y = 0.74;
export const TABLE_TOP_THICKNESS = 0.06;
/** Cao MẶT TRÊN của bàn — đây mới là chỗ đặt micro, biển tên, tài liệu... */
export const TABLE_SURFACE_Y = TABLE_TOP_Y + TABLE_TOP_THICKNESS;

/** Đường bao mép ngoài (chỉ toạ độ) — tiện khi chỉ cần hình dáng. */
export function outlinePoints(fp: TableFootprint, segments = 48): THREE.Vector2[] {
  return edgeSamples(fp, segments).map((e) => new THREE.Vector2(e.x, e.z));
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
