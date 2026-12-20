/**
 * Phòng ISRC có HAI bàn họp lục giác, nên không thể coi cả phòng là một vòng ghế: lấy tâm chung sẽ
 * ra cảnh hai bàn ngồi quay lưng vào nhau.
 *
 * Hai bàn không còn nằm hai bên trục giữa (mặt bằng lệch hẳn sang trái), nên gom cụm bằng k-means
 * với k = 2, khởi đầu từ cặp ghế xa nhau nhất. Một vòng ghế duy nhất cũng bị k-means chẻ đôi, nên
 * chỉ nhận là hai bàn khi hai tâm cách nhau đủ xa. Bàn nào ít hơn 3 ghế thì không dựng.
 */

export interface Point {
  x: number;
  z: number;
}

export interface Cluster {
  cx: number;
  cz: number;
  radius: number;
  count: number;
  /**
   * Góc lệch của vòng ghế (rad, chu kỳ 60°): ghế đầu tiên nằm ở góc nào so với trục X. Bàn lục giác
   * xoay theo số này để mỗi ghế luôn đối diện một CẠNH PHẲNG của bàn, kể cả khi cả vòng ghế được xoay
   * cho thẳng hàng với cụm bàn máy tính.
   */
  phase: number;
}

const MIN_SEATS = 3;
/** Hai tâm cụm gần hơn mức này thì vẫn là một bàn (một vòng 6 ghế chẻ đôi cách nhau ~1,5 m). */
const MIN_TABLE_GAP = 2.5;

const mean = (g: Point[]): Point => ({
  x: g.reduce((t, p) => t + p.x, 0) / g.length,
  z: g.reduce((t, p) => t + p.z, 0) / g.length,
});
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** Chia ghế thành hai nhóm bằng k-means (k = 2). */
function splitTwo(points: Point[]): [Point[], Point[]] {
  let a = points[0];
  let b = points[0];
  for (const p of points)
    for (const q of points)
      if (dist(p, q) > dist(a, b)) {
        a = p;
        b = q;
      }
  let ga: Point[] = [];
  let gb: Point[] = [];
  for (let iter = 0; iter < 10; iter++) {
    ga = points.filter((p) => dist(p, a) <= dist(p, b));
    gb = points.filter((p) => dist(p, a) > dist(p, b));
    if (!ga.length || !gb.length) break;
    a = mean(ga);
    b = mean(gb);
  }
  return [ga, gb];
}

/** Gom ghế thành (tối đa) hai cụm, kèm tâm và bán kính vòng ghế của từng cụm. */
export function seatClusters(points: Point[]): Cluster[] {
  if (!points.length) return [];

  const [ga, gb] = splitTwo(points);
  // Ghế dồn hết về một chỗ (cuộc họp chỉ dùng 1 bàn) thì coi như một cụm duy nhất.
  const two =
    ga.length >= MIN_SEATS && gb.length >= MIN_SEATS && dist(mean(ga), mean(gb)) >= MIN_TABLE_GAP;
  const groups = two ? [ga, gb] : [points];

  return groups
    .filter((g) => g.length >= 2)
    .map((g) => {
      const cx = g.reduce((t, p) => t + p.x, 0) / g.length;
      const cz = g.reduce((t, p) => t + p.z, 0) / g.length;
      const radius = g.reduce((t, p) => t + Math.hypot(p.x - cx, p.z - cz), 0) / g.length;
      // Trung bình vòng của 6·góc: 6 ghế cách đều 60° thì 6·góc trùng nhau, chia lại 6 ra độ lệch.
      let sx = 0;
      let sz = 0;
      for (const p of g) {
        const a = Math.atan2(p.z - cz, p.x - cx);
        sx += Math.cos(6 * a);
        sz += Math.sin(6 * a);
      }
      const phase = Math.atan2(sz, sx) / 6;
      return { cx, cz, radius: Math.max(0.9, radius), count: g.length, phase };
    });
}

/** Cụm gần một điểm nhất — dùng để biết ghế này thuộc bàn nào. */
export function nearestCluster(p: Point, clusters: Cluster[]): Cluster | null {
  if (!clusters.length) return null;
  return clusters.reduce((best, c) =>
    Math.hypot(p.x - c.cx, p.z - c.cz) < Math.hypot(p.x - best.cx, p.z - best.cz) ? c : best,
  );
}

/**
 * Hướng ngồi: quay vào tâm BÀN CỦA MÌNH.
 * Hướng nhìn của ghế là (-sin r, -cos r) nên quay vào tâm ⇒ r = atan2(x - cx, z - cz).
 */
export function faceOwnTable(seat: Point, all: Point[]): number {
  const c = nearestCluster(seat, seatClusters(all));
  if (!c) return 0;
  return Math.atan2(seat.x - c.cx, seat.z - c.cz);
}
