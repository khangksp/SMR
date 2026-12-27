import { type ExtraSpot, extraLabel, extraSpotsOf, firstFreeSpot } from "../extraSeats";
import { LAYOUT_AREA, ROOM } from "../roomSpec";
import { REACH, footprintFromSeats, sideSeatMask, snapToTable } from "../seatRing";

/**
 * Sắp ghế cho PHÒNG A1 trên sơ đồ 2D theo đúng luật dựng phòng 3D (bàn vòng suy ra từ ghế, ghế áp
 * sát mép bàn). Mọi hàm ở đây chỉ đổi toạ độ % của ghế, không import three.js.
 *
 * Vì sao cần: trước đây sơ đồ 2D vẽ một cái bàn chữ nhật riêng, còn 3D tự dựng bàn vòng từ vị trí
 * ghế rồi kéo từng ghế áp vào mép bàn — nên ghế thả ở 2D một chỗ, lên 3D lại nằm chỗ khác; ghế mới
 * thêm còn rơi vào một vòng tròn cố định quanh tâm khung, có khi làm cả bàn 3D phình ra.
 */

type SeatLike = { id: string; label: string; x: number; y: number };

const { width: AW, length: AL, offsetZ: OZ } = LAYOUT_AREA;

/** Bước ghế dọc mỗi dãy (% chiều dài khung) — 7,5% ≈ 0,74 m, như sơ đồ gốc của phòng. */
export const A1_SEAT_STEP = 7.5;
/** Ghế sát nhau nhất còn ngồi được (~0,54 m). Hẹp hơn nữa là phòng hết chỗ quanh bàn. */
export const A1_MIN_STEP = 5.5;
/** Hai dãy ghế chạy trong khoảng này (% chiều dài) — chừa đầu phòng cho màn hình, cuối phòng cho
 *  ghế Chủ trì ở đầu bàn bo tròn. Khớp sơ đồ gốc: A1/B1 ở 17,5%, A9/B9 ở 77,5%. */
export const A1_ROW_TOP = 17.5;
export const A1_ROW_BOTTOM = 77.5;
/** Nửa bề ngang bàn khi chưa có ghế nào để suy ra (ứng với 2 dãy ở 22,5% và 77,5%). */
const DEFAULT_HALF_WIDTH = (0.5 - 0.225) * AW - REACH;

const toWorld = (s: { x: number; y: number }) => ({ x: (s.x / 100 - 0.5) * AW, z: (s.y / 100 - 0.5) * AL + OZ });
const toPct = (x: number, z: number) => ({ x: (x / AW + 0.5) * 100, y: ((z - OZ) / AL + 0.5) * 100 });
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Bàn chính đủ 19 chỗ; ghế thêm ngồi hàng ghế XANH kê sát hai tường, 13 ghế mỗi bên, xếp từ đầu phòng xuống. */
const A1_TABLE_SEATS = 19;
export const A1_SIDE_CHAIRS: ExtraSpot[] = Array.from({ length: 26 }, (_, i) => {
  const side = i % 2 ? 1 : -1;
  const z = -ROOM.length / 2 + 2.6 + Math.floor(i / 2) * 0.56;
  // Ghế hướng theo trục -Z nội bộ: tường trái xoay -90°, tường phải +90° thì mới quay mặt ra giữa phòng.
  // Sơ đồ 2D chỉ rộng tới sát hàng ghế nên vẽ dịch vào 0,4 m, ô ghế khỏi bị mép khung cắt.
  return { x: side * (ROOM.width / 2 - 0.62), z, rotationY: (side * Math.PI) / 2, plan: { x: side * 3.08, z } };
});
const EXTRA = { spots: A1_SIDE_CHAIRS, tableMax: A1_TABLE_SEATS, reach: 0.9 };
export const A1_CAPACITY = A1_TABLE_SEATS + A1_SIDE_CHAIRS.length;

export const a1ExtraSpots = (seats: { x: number; y: number }[]) => extraSpotsOf(seats.map(toWorld), EXTRA);

/** Toạ độ % sau khi áp ghế vào mép bàn (hoặc vào ghế xanh) — đúng chỗ phòng 3D sẽ đặt ghế. */
export function snapA1Seats<T extends SeatLike>(seats: T[]): T[] {
  const world = seats.map(toWorld);
  const extra = extraSpotsOf(world, EXTRA);
  const fp = footprintFromSeats(world.filter((_, i) => !extra[i]));
  return seats.map((s, i) => {
    const p = extra[i]?.plan ?? (fp ? snapToTable(world[i], fp) : world[i]);
    const pct = toPct(p.x, p.z);
    const x = round1(pct.x);
    const y = round1(pct.y);
    return x === s.x && y === s.y ? s : { ...s, x, y };
  });
}

function rows<T extends SeatLike>(seats: T[]) {
  const world = seats.map(toWorld);
  const mask = sideSeatMask(world);
  const byY = (a: number, b: number) => seats[a].y - seats[b].y || a - b;
  const idx = seats.map((_, i) => i);
  return {
    world,
    left: idx.filter((i) => mask[i] && world[i].x < 0).sort(byY),
    right: idx.filter((i) => mask[i] && world[i].x > 0).sort(byY),
    ends: idx.filter((i) => !mask[i]),
  };
}

/** Xếp đều ghế ở bàn chính; ghế xanh giữ nguyên chỗ. */
export function arrangeA1Seats<T extends SeatLike>(seats: T[]): T[] {
  const snapped = snapA1Seats(seats);
  const extra = a1ExtraSpots(snapped);
  const table = arrangeTable(snapped.filter((_, i) => !extra[i]));
  let k = 0;
  return snapped.map((s, i) => (extra[i] ? s : table[k++]));
}

/**
 * Xếp đều lại ghế quanh bàn theo SỐ GHẾ hiện có: hai dãy hai bên giữ nguyên ghế nào bên nào và thứ
 * tự trên-dưới, giãn đều cùng một bước và canh giữa phòng; bàn tự dài/ngắn theo dãy dài hơn; ghế
 * ở đầu bàn (Chủ trì…) xếp đều trên cung bo tròn. Đông người quá thì bước ghế tự hẹp lại (tới
 * `A1_MIN_STEP`).
 */
function arrangeTable<T extends SeatLike>(seats: T[]): T[] {
  const { world, left, right, ends } = rows(seats);
  if (left.length + right.length < 2) return snapA1Seats(seats);

  const fp0 = footprintFromSeats(world);
  const halfWidth = fp0?.halfWidth ?? DEFAULT_HALF_WIDTH;
  const sideX = toPct(halfWidth + REACH, 0).x;
  const n = Math.max(left.length, right.length);
  const band = A1_ROW_BOTTOM - A1_ROW_TOP;
  const step = n > 1 ? Math.max(A1_MIN_STEP, Math.min(A1_SEAT_STEP, band / (n - 1))) : A1_SEAT_STEP;
  const top = (A1_ROW_TOP + A1_ROW_BOTTOM) / 2 - ((n - 1) * step) / 2;

  const out = [...seats];
  left.forEach((i, k) => (out[i] = { ...seats[i], x: round1(100 - sideX), y: round1(top + k * step) }));
  right.forEach((i, k) => (out[i] = { ...seats[i], x: round1(sideX), y: round1(top + k * step) }));

  // Bàn mới theo hai dãy vừa xếp → đặt ghế đầu bàn lên hai cung bo tròn.
  const fp = footprintFromSeats(out.map(toWorld));
  if (fp && ends.length) {
    const r = fp.halfWidth + REACH;
    const midZ = (fp.frontArcZ + fp.backArcZ) / 2;
    const back = ends.filter((i) => world[i].z >= midZ).sort((a, b) => world[a].x - world[b].x);
    const front = ends.filter((i) => world[i].z < midZ).sort((a, b) => world[a].x - world[b].x);
    const placeOnArc = (group: number[], cz: number, mid: number) => {
      if (!group.length) return;
      let d = (step / 100) * AL / r; // cùng khoảng cách ghế như hai dãy, tính theo góc
      if (group.length > 1) d = Math.min(d, (Math.PI * 0.8) / (group.length - 1));
      group.forEach((i, j) => {
        // Góc giảm dần ở cung sau / tăng dần ở cung trước → x tăng dần theo thứ tự trái→phải
        const a = mid === Math.PI / 2 ? mid + ((group.length - 1) / 2) * d - j * d : mid - ((group.length - 1) / 2) * d + j * d;
        const p = toPct(Math.cos(a) * r, cz + Math.sin(a) * r);
        out[i] = { ...seats[i], x: round1(p.x), y: round1(p.y) };
      });
    };
    placeOnArc(back, fp.backArcZ, Math.PI / 2);
    placeOnArc(front, fp.frontArcZ, -Math.PI / 2);
  }
  return out;
}

/** Tên cho ghế mới theo dãy: số nhỏ nhất còn trống — dãy A1…A9 thì A10, đã xoá A5 thì lại là A5. */
function nextLabel(seats: SeatLike[], row: SeatLike[]): string {
  const prefix = row.map((s) => /^(\D*?)\s*\d+$/.exec(s.label.trim())?.[1]).find((p) => p !== undefined);
  if (!prefix) return extraLabel(seats);
  const taken = new Set(seats.map((s) => s.label));
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/**
 * Thêm 1 ghế: bàn chính còn thiếu (đã xoá bớt) thì bù vào dãy ít ghế hơn, đủ 19 rồi thì lấy ghế xanh tiếp theo.
 * Hết chỗ thì trả lại đúng mảng cũ.
 */
export function addA1Seat<T extends SeatLike>(seats: T[], id: string): (T | SeatLike)[] {
  const snapped = snapA1Seats(seats);
  const extra = a1ExtraSpots(snapped);
  const table = snapped.filter((_, i) => !extra[i]);
  if (table.length >= A1_TABLE_SEATS) {
    const spot = firstFreeSpot(snapped.map(toWorld), EXTRA);
    if (!spot) return seats;
    const p = toPct(spot.plan.x, spot.plan.z);
    return [...snapped, { id, label: extraLabel(seats), x: round1(p.x), y: round1(p.y) }];
  }

  const { left, right } = rows(table);
  const row = left.length <= right.length ? left : right;
  const label = nextLabel(seats, row.map((i) => table[i]));
  const sideX = toPct(DEFAULT_HALF_WIDTH + REACH, 0).x;
  const x = row.length ? table[row[0]].x : round1(row === left ? 100 - sideX : sideX);
  const ys = row.map((i) => table[i].y);
  // Giữa dãy có chỗ trống (vừa xoá một ghế) thì lấp vào đó, không thì nối vào cuối dãy
  const hole = ys.findIndex((y, k) => k > 0 && y - ys[k - 1] >= 2 * A1_MIN_STEP);
  const y = hole > 0 ? (ys[hole - 1] + ys[hole]) / 2 : ys.length ? ys[ys.length - 1] + A1_SEAT_STEP : A1_ROW_TOP;
  const added = { id, label, x, y: round1(y) };
  const next = [...snapped, added];
  // dãy đã chạm đầu bàn thì xếp đều lại cho vừa
  return hole > 0 || added.y <= A1_ROW_BOTTOM ? snapA1Seats(next) : arrangeA1Seats(next);
}

/**
 * Khớp số ghế với số người họp: thiếu thì thêm, thừa thì bỏ ghế XANH còn trống. Bàn chính và ghế đã có người giữ nguyên.
 */
export function fitA1SeatsToCount<T extends SeatLike>(
  seats: T[],
  target: number,
  isTaken: (label: string) => boolean,
  newId: () => string,
): (T | SeatLike)[] {
  let next: (T | SeatLike)[] = snapA1Seats(seats);
  while (next.length < Math.min(target, A1_CAPACITY)) next = addA1Seat(next, newId());
  while (next.length > target) {
    const extra = a1ExtraSpots(next);
    const victim = next.findLastIndex((s, i) => extra[i] && !isTaken(s.label));
    if (victim < 0) break;
    next = next.filter((_, i) => i !== victim);
  }
  return next;
}
