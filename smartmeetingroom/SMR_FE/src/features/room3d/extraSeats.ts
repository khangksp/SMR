import { type SeatPoint, type TableFootprint, footprintFromSeats } from "./seatRing";

/**
 * Bàn chính chỉ có số chỗ cố định; ghế thêm vào dùng những chiếc ghế VỐN ĐÃ CÓ trong mô hình phòng (A1: hàng ghế
 * xanh sát tường, ISRC: ghế ở hai cụm bàn máy tính). Không import three.js: sơ đồ 2D cũng gọi các hàm này.
 */
export interface ExtraSpot extends SeatPoint {
  rotationY: number;
  /** Chỗ vẽ trên sơ đồ 2D (mét). Có thể lệch chút so với `x, z` để ô ghế không bị mép khung hay nhãn che. */
  plan: SeatPoint;
}

interface ExtraConfig {
  spots: ExtraSpot[];
  /** Số chỗ ở bàn chính. Ghế thứ `tableMax + 1` trở đi (theo thứ tự trong sơ đồ) sang ghế thêm. */
  tableMax: number;
  /** Ghế thả gần một ghế có sẵn hơn mức này (mét) thì ngồi vào ghế đó. */
  reach: number;
}

/**
 * Ghế trong sơ đồ CỦA MỘT CUỘC HỌP có thể được người họp kéo từ hàng ghế có sẵn lên ngồi ở bàn chính:
 * `pulled` = ghế này ngồi ở bàn dù bàn đã đủ `tableMax`, `fromSpot` = chỉ số chiếc ghế có sẵn đã bị
 * mang lên (chiếc đó không còn ở chỗ cũ, nên không ai được xếp vào đó nữa). Sơ đồ mặc định của phòng
 * không đổi — mỗi cuộc họp giữ bản sao sơ đồ riêng (BE: services/seatingChart.py).
 */
export interface PlanSeatPoint extends SeatPoint {
  pulled?: boolean;
  fromSpot?: number;
}

const gap = (a: SeatPoint, b: SeatPoint) => Math.hypot(a.x - b.x, a.z - b.z);

/** Chỉ số các ghế có sẵn đã bị mang lên bàn. */
export function pulledSpots(seats: PlanSeatPoint[]): Set<number> {
  return new Set(seats.filter((s) => s.pulled && s.fromSpot != null).map((s) => s.fromSpot!));
}

/** Mỗi ghế dùng ghế có sẵn nào; null = ngồi ở bàn chính. Hai ghế không bao giờ chung một chỗ. */
export function extraSpotsOf(seats: PlanSeatPoint[], { spots, tableMax, reach }: ExtraConfig): (ExtraSpot | null)[] {
  const gone = pulledSpots(seats);
  const free = spots.filter((_, k) => !gone.has(k));
  let atTable = 0;
  return seats.map((s) => {
    // Ghế đã kéo lên bàn: ngồi ở bàn, không tính vào số chỗ cố định của bàn
    if (s.pulled) return null;
    if (atTable < tableMax && !spots.some((p) => gap(s, p.plan) < reach)) {
      atTable += 1;
      return null;
    }
    if (!free.length) return null;
    const spot = free.reduce((a, b) => (gap(s, b.plan) < gap(s, a.plan) ? b : a));
    free.splice(free.indexOf(spot), 1);
    return spot;
  });
}

/** Ghế có sẵn đầu tiên còn trống; undefined = phòng hết chỗ. */
export function firstFreeSpot(seats: PlanSeatPoint[], config: ExtraConfig): ExtraSpot | undefined {
  const used = new Set(extraSpotsOf(seats, config));
  const gone = pulledSpots(seats);
  return config.spots.find((p, k) => !used.has(p) && !gone.has(k));
}

/**
 * Bàn chính dựng theo các ghế ở bàn, NHƯNG bỏ qua ghế kéo thêm lên: kéo một ghế lên sát bàn không được
 * làm bàn dài ra hay phình ra, kéo theo mọi người khác dời chỗ. Phòng 3D, sơ đồ 2D và lúc áp ghế đều
 * gọi hàm này nên luôn ra cùng một cái bàn.
 */
export function tableFootprint(seats: PlanSeatPoint[], extra: (ExtraSpot | null)[]): TableFootprint | null {
  const table = seats.filter((_, i) => !extra[i]);
  const fixed = table.filter((s) => !s.pulled);
  return footprintFromSeats(fixed.length >= 2 ? fixed : table);
}

export function extraLabel(seats: { label: string }[]): string {
  const taken = new Set(seats.map((s) => s.label));
  let n = seats.length + 1;
  while (taken.has(`Ghế ${n}`)) n += 1;
  return `Ghế ${n}`;
}
