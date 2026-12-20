/**
 * Hình học mặt bằng (x, z) để giữ camera trong lòng phòng không vuông vức — xem `bounds.walkArea`.
 */
type Poly = [number, number][];

function insidePolygon(poly: Poly, x: number, z: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Điểm gần nhất trên cạnh tường gần nhất + pháp tuyến hướng vào trong phòng của cạnh đó. */
function nearestWall(poly: Poly, x: number, z: number) {
  // Đa giác đi xuôi hay ngược chiều kim đồng hồ quyết định phía nào là "trong".
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    area += ax * bz - bx * az;
  }
  const side = Math.sign(area);
  let best = { dist: Infinity, px: x, pz: z, nx: 0, nz: 0 };
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) {
      const len = Math.sqrt(len2);
      best = { dist, px, pz, nx: (-dz / len) * side, nz: (dx / len) * side };
    }
  }
  return best;
}

/** Có nằm trong phòng và cách mọi bức tường ít nhất `margin` không. */
export function isInWalkArea(poly: Poly, x: number, z: number, margin: number) {
  return insidePolygon(poly, x, z) && nearestWall(poly, x, z).dist >= margin;
}

/** Đẩy điểm (x, z) vào trong phòng, cách tường `margin` — vài lượt để xử lý góc lõm. */
export function pushIntoWalkArea(poly: Poly, x: number, z: number, margin: number): [number, number] {
  for (let i = 0; i < 4 && !isInWalkArea(poly, x, z, margin); i++) {
    const w = nearestWall(poly, x, z);
    x = w.px + w.nx * (margin + 0.001);
    z = w.pz + w.nz * (margin + 0.001);
  }
  return [x, z];
}
