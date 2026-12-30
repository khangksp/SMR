import {
  type ExtraSpot,
  type PlanSeatPoint,
  extraLabel,
  extraSpotsOf,
  firstFreeSpot,
  pulledSpots,
  tableFootprint,
} from "../extraSeats";
import { LAYOUT_AREA, ROOM } from "../roomSpec";
import { REACH, type TableFootprint, footprintFromSeats, sideSeatMask, snapToTable } from "../seatRing";

/**
 * Sắp ghế cho PHÒNG A1 trên sơ đồ 2D theo đúng luật dựng phòng 3D (bàn vòng suy ra từ ghế, ghế áp
 * sát mép bàn). Mọi hàm ở đây chỉ đổi toạ độ % của ghế, không import three.js.
 *
 * Vì sao cần: trước đây sơ đồ 2D vẽ một cái bàn chữ nhật riêng, còn 3D tự dựng bàn vòng từ vị trí
 * ghế rồi kéo từng ghế áp vào mép bàn — nên ghế thả ở 2D một chỗ, lên 3D lại nằm chỗ khác; ghế mới
 * thêm còn rơi vào một vòng tròn cố định quanh tâm khung, có khi làm cả bàn 3D phình ra.
 */

/** `pulled` / `fromSpot`: ghế người họp kéo từ hàng ghế xanh lên bàn (xem extraSeats.ts::PlanSeatPoint). */
type SeatLike = { id: string; label: string; x: number; y: number; pulled?: boolean; fromSpot?: number };
type PctSeat = { x: number; y: number; pulled?: boolean; fromSpot?: number };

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

const toWorld = (s: PctSeat): PlanSeatPoint => ({
  x: (s.x / 100 - 0.5) * AW,
  z: (s.y / 100 - 0.5) * AL + OZ,
  pulled: s.pulled,
  fromSpot: s.fromSpot,
});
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

export const a1ExtraSpots = (seats: PctSeat[]) => extraSpotsOf(seats.map(toWorld), EXTRA);
/** Ghế xanh nào đã bị mang lên bàn trong sơ đồ này (chỉ số trong `A1_SIDE_CHAIRS`). */
export const a1PulledSpots = (seats: PctSeat[]) => pulledSpots(seats.map(toWorld));
/** Bàn chính (mét) — cùng cách tính với phòng 3D. */
export function a1TableFootprint(seats: PctSeat[]): TableFootprint | null {
  const world = seats.map(toWorld);
  return tableFootprint(world, extraSpotsOf(world, EXTRA));
}

/** Toạ độ % sau khi áp ghế vào mép bàn (hoặc vào ghế xanh) — đúng chỗ phòng 3D sẽ đặt ghế. */
export function snapA1Seats<T extends SeatLike>(seats: T[]): T[] {
  const world = seats.map(toWorld);
  const extra = extraSpotsOf(world, EXTRA);
  const fp = tableFootprint(world, extra);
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
  // Ghế kéo thêm lên bàn không tính vào 19 chỗ cố định: tổng số chỗ của phòng vẫn là A1_CAPACITY
  if (table.filter((s) => !s.pulled).length >= A1_TABLE_SEATS) {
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
  while (next.length < Math.min(target, A1_CAPACITY)) {
    const grown = addA1Seat(next, newId());
    if (grown.length === next.length) break; // hết chỗ thật sự
    next = grown;
  }
  while (next.length > target) {
    const extra = a1ExtraSpots(next);
    const victim = next.findLastIndex((s, i) => extra[i] && !isTaken(s.label));
    if (victim < 0) break;
    next = next.filter((_, i) => i !== victim);
  }
  return next;
}

/** Hai người ngồi cạnh nhau ở bàn phải cách nhau ít nhất chừng này (mét) — như bước ghế hẹp nhất. */
const A1_MIN_GAP = (A1_MIN_STEP / 100) * AL - 0.02;

/**
 * Vòng chỗ ngồi quanh bàn (đường đi qua tâm các ghế, cách mép bàn đúng REACH), trải phẳng theo độ dài:
 * cạnh phải (đầu màn hình → cuối) → cung cuối → cạnh trái (cuối → đầu) → cung đầu.
 */
function seatTrack(fp: TableFootprint) {
  const r = fp.halfWidth + REACH;
  const side = fp.backArcZ - fp.frontArcZ;
  const arc = Math.PI * r;
  const total = 2 * side + 2 * arc;
  const at = (s: number): { x: number; z: number } => {
    let t = ((s % total) + total) % total;
    if (t <= side) return { x: r, z: fp.frontArcZ + t };
    t -= side;
    if (t <= arc) {
      const a = t / r;
      return { x: r * Math.cos(a), z: fp.backArcZ + r * Math.sin(a) };
    }
    t -= arc;
    if (t <= side) return { x: -r, z: fp.backArcZ - t };
    t -= side;
    const a = Math.PI + t / r;
    return { x: r * Math.cos(a), z: fp.frontArcZ + r * Math.sin(a) };
  };
  const of = (p: { x: number; z: number }): number => {
    if (p.z > fp.backArcZ + 1e-6) {
      const a = Math.atan2(p.z - fp.backArcZ, p.x);
      return side + Math.max(0, Math.min(Math.PI, a)) * r;
    }
    if (p.z < fp.frontArcZ - 1e-6) {
      let a = Math.atan2(p.z - fp.frontArcZ, p.x); // (-π, 0)
      if (a > 0) a = -a;
      return 2 * side + arc + (a + Math.PI) * r;
    }
    return p.x >= 0 ? p.z - fp.frontArcZ : side + arc + (fp.backArcZ - p.z);
  };
  return { at, of, total };
}

/** Các ghế ở cạnh thẳng cùng bên với ghế `i` (kể cả nó), từ phía màn hình xuống. Ghế ở đầu bàn tròn: rỗng. */
function sideRow(seats: SeatLike[], i: number): number[] {
  const fp = a1TableFootprint(seats);
  if (!fp) return [];
  const extra = a1ExtraSpots(seats);
  const world = seats.map(toWorld);
  const onSide = (k: number) =>
    !extra[k] && Math.abs(Math.abs(world[k].x) - fp.halfWidth - REACH) < 0.02 && world[k].x * world[i].x > 0;
  if (!onSide(i)) return [];
  return seats.map((_, k) => k).filter(onSide).sort((a, b) => seats[a].y - seats[b].y || a - b);
}

const isEven = (ys: number[]) =>
  ys.length > 2 && ys.every((y, k) => k === 0 || Math.abs(y - ys[k - 1] - (ys[ys.length - 1] - ys[0]) / (ys.length - 1)) < 0.3);

/** Xếp đều các ghế trong `order` giữa ghế đầu và ghế cuối (hai ghế này đứng yên). */
function spreadRow<T extends SeatLike>(seats: T[], order: number[]): T[] {
  if (order.length < 3) return seats;
  const first = seats[order[0]].y;
  const step = (seats[order[order.length - 1]].y - first) / (order.length - 1);
  const x = seats[order[0]].x;
  const out = [...seats];
  order.slice(1, -1).forEach((k, n) => (out[k] = { ...seats[k], x, y: round1(first + (n + 1) * step) }));
  return out;
}

/**
 * Thả 1 ghế sau khi kéo trong sơ đồ CỦA MỘT CUỘC HỌP (hoặc sơ đồ mặc định của phòng).
 *
 * - Kéo ghế xanh lên gần bàn: ghế đó ngồi ở bàn (`pulled`), kể cả khi bàn đã đủ 19 chỗ. Chiếc ghế xanh
 *   nó vốn ngồi (`fromSpot`) coi như đã được mang lên — trong phòng 3D chỗ đó trống, không ai được xếp vào.
 * - Kéo ghế đó về lại sát tường: thôi `pulled`, ngồi vào ghế xanh gần nhất còn trống.
 * - Ghế áp vào mép bàn ngay chỗ thả. Thả vào giữa dãy đang kín thì chen vào đó: hai ghế đầu dãy đứng yên,
 *   các ghế ở giữa dồn đều lại; rút ghế ra thì dãy giãn đều như cũ. Dãy hết chỗ chen (hoặc thả ở đầu bàn)
 *   thì trượt dọc mép bàn tới chỗ trống gần nhất. Bàn không đổi cỡ.
 *
 * `before`: sơ đồ ngay trước khi kéo. Người ngồi đi theo ghế vì gán ghế theo NHÃN ghế, nhãn không đổi.
 */
export function dropA1Seat<T extends SeatLike>(seats: T[], movedId: string, before: T[]): T[] {
  const i = seats.findIndex((s) => s.id === movedId);
  if (i < 0) return snapA1Seats(seats);
  const moved = seats[i];
  const w = toWorld(moved);
  const nearWall = A1_SIDE_CHAIRS.some((p) => Math.hypot(w.x - p.plan.x, w.z - p.plan.z) < EXTRA.reach);

  const prev = before.find((s) => s.id === movedId);
  const prevSnapped = snapA1Seats(before);
  const prevIdx = prevSnapped.findIndex((s) => s.id === movedId);
  const prevSpot = prevIdx >= 0 ? a1ExtraSpots(prevSnapped)[prevIdx] : null;

  let next: T = moved;
  if (nearWall) {
    // Về hàng ghế xanh: bỏ đánh dấu, extraSpotsOf tự xếp vào ghế xanh gần nhất còn trống
    const { pulled: _p, fromSpot: _f, ...rest } = moved;
    next = rest as T;
  } else if (prevSpot || prev?.pulled) {
    // Từ hàng ghế xanh lên bàn (hoặc ghế đã kéo lên, nay dời chỗ khác quanh bàn)
    const fromSpot = prevSpot ? A1_SIDE_CHAIRS.indexOf(prevSpot) : prev?.fromSpot;
    next = { ...moved, pulled: true, ...(fromSpot != null && fromSpot >= 0 ? { fromSpot } : {}) };
  }
  let list = seats.map((s, k) => (k === i ? next : s));
  // Rút ghế đã chen khỏi dãy: những ghế còn lại giãn đều ra
  if (prev?.pulled) {
    const row = sideRow(prevSnapped, prevIdx);
    if (isEven(row.map((k) => prevSnapped[k].y))) list = spreadRow(list, row.filter((k) => k !== prevIdx));
  }
  const snapped = snapA1Seats(list);
  if (nearWall) return snapped;

  // Tránh ngồi chồng: trượt dọc mép bàn tới chỗ trống gần nhất
  const fp = a1TableFootprint(snapped);
  if (!fp) return snapped;
  const extra = a1ExtraSpots(snapped);
  const others = snapped.filter((_, k) => k !== i && !extra[k]).map(toWorld);
  const free = (p: { x: number; z: number }) => others.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= A1_MIN_GAP);
  const here = toWorld(snapped[i]);
  if (free(here)) return snapped;
  const row = sideRow(snapped, i);
  if (row.length > 3) {
    // Ghế đầu và cuối dãy quyết định chiều dài bàn nên luôn chen vào giữa chúng
    const rest = row.filter((k) => k !== i);
    const at = Math.min(rest.length - 1, Math.max(1, rest.filter((k) => snapped[k].y <= snapped[i].y).length));
    const order = [...rest.slice(0, at), i, ...rest.slice(at)];
    if ((snapped[rest[rest.length - 1]].y - snapped[rest[0]].y) / rest.length >= A1_MIN_STEP) return spreadRow(snapped, order);
  }
  const track = seatTrack(fp);
  const s0 = track.of(here);
  const step = 0.02;
  for (let d = step; d <= track.total / 2; d += step) {
    for (const s of [s0 + d, s0 - d]) {
      const p = track.at(s);
      if (!free(p)) continue;
      const pct = toPct(p.x, p.z);
      return snapped.map((seat, k) => (k === i ? { ...seat, x: round1(pct.x), y: round1(pct.y) } : seat));
    }
  }
  return snapped; // bàn kín chỗ: để nguyên chỗ thả
}
