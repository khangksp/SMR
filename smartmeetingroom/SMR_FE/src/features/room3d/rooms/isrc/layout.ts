import { type ExtraSpot, extraLabel, extraSpotsOf, firstFreeSpot } from "../../extraSeats";

import { COLUMN, LAYOUT_AREA, deskColumn, rightDeskRow } from "./spec";

/** Ghế thêm của phòng ISRC: 8 ghế ở hai cụm bàn máy tính, cùng loại với ghế bàn họp. */

/** Trên sơ đồ 2D, cụm bàn máy tính lùi khỏi tường TV thêm chừng này để không che vạch + chữ "TV". */
export const DESK_CLEAR = 0.32;
/** Mỗi cụm 2 chỗ MỖI BÊN ⇒ 4 ghế + 4 máy như phòng thật. */
export const CLUSTER_SEATS = 2;
export const CLUSTER_PITCH = COLUMN.deskLength / CLUSTER_SEATS;
/** Tâm ghế cách trục giữa cụm bàn (hai dãy sâu 0,72 m ghép lưng). */
export const CLUSTER_CHAIR_Z = 0.72 / 2 + 0.55;

const left = deskColumn();
const right = rightDeskRow();
const CLUSTERS = [
  { x: left.x, z: left.deskCenterZ, turn: Math.PI / 2, dx: 0, dz: DESK_CLEAR },
  { x: right.deskCenterX, z: right.z, turn: 0, dx: -DESK_CLEAR, dz: 0 },
];

const SPOTS: ExtraSpot[] = CLUSTERS.flatMap((c) =>
  [1, -1].flatMap((side) =>
    Array.from({ length: CLUSTER_SEATS }, (_, i) => {
      const lx = (i - (CLUSTER_SEATS - 1) / 2) * CLUSTER_PITCH;
      const lz = side * CLUSTER_CHAIR_Z;
      const x = c.x + lx * Math.cos(c.turn) + lz * Math.sin(c.turn);
      const z = c.z - lx * Math.sin(c.turn) + lz * Math.cos(c.turn);
      return { x, z, rotationY: c.turn + (side > 0 ? 0 : Math.PI), plan: { x: x + c.dx, z: z + c.dz } };
    }),
  ),
);

/** Hai bàn lục giác, mỗi bàn 6 chỗ. */
const CONFIG = { spots: SPOTS, tableMax: 12, reach: 0.6 };
export const ISRC_CAPACITY = CONFIG.tableMax + SPOTS.length;

type SeatPos = { x: number; y: number };
const { width: AW, length: AL, offsetX: OX, offsetZ: OZ } = LAYOUT_AREA;
export const toWorld = (s: SeatPos) => ({ x: (s.x / 100 - 0.5) * AW + OX, z: (s.y / 100 - 0.5) * AL + OZ });
export const toPct = (x: number, z: number) => ({ x: ((x - OX) / AW + 0.5) * 100, y: ((z - OZ) / AL + 0.5) * 100 });

export const isrcExtraSpots = (seats: SeatPos[]) => extraSpotsOf(seats.map(toWorld), CONFIG);

/** Ghế thêm về đúng ghế bàn máy tính; ghế ở bàn họp giữ nguyên chỗ đã kéo. */
export function snapIsrcSeats<T extends SeatPos>(seats: T[]): T[] {
  const extra = isrcExtraSpots(seats);
  return seats.map((s, i) => (extra[i] ? { ...s, ...toPct(extra[i].plan.x, extra[i].plan.z) } : s));
}

export function addIsrcSeat<T extends SeatPos & { id: string; label: string }>(seats: T[], id: string) {
  const spot = firstFreeSpot(seats.map(toWorld), CONFIG);
  return spot ? [...snapIsrcSeats(seats), { id, label: extraLabel(seats), ...toPct(spot.plan.x, spot.plan.z) }] : seats;
}
