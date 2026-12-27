import type { SeatPoint } from "./seatRing";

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

const gap = (a: SeatPoint, b: SeatPoint) => Math.hypot(a.x - b.x, a.z - b.z);

/** Mỗi ghế dùng ghế có sẵn nào; null = ngồi ở bàn chính. Hai ghế không bao giờ chung một chỗ. */
export function extraSpotsOf(seats: SeatPoint[], { spots, tableMax, reach }: ExtraConfig): (ExtraSpot | null)[] {
  const free = [...spots];
  let atTable = 0;
  return seats.map((s) => {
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
export function firstFreeSpot(seats: SeatPoint[], config: ExtraConfig): ExtraSpot | undefined {
  const used = new Set(extraSpotsOf(seats, config));
  return config.spots.find((p) => !used.has(p));
}

export function extraLabel(seats: { label: string }[]): string {
  const taken = new Set(seats.map((s) => s.label));
  let n = seats.length + 1;
  while (taken.has(`Ghế ${n}`)) n += 1;
  return `Ghế ${n}`;
}
