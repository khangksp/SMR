import { seatClusters } from "./seatClusters";
import {
  COLUMN,
  DISPLAY,
  FLOOR_PLAN,
  LAYOUT_AREA,
  MAIN_DOOR,
  PLAN,
  ROOM,
  SERVER,
  WALL,
  deskColumn,
  rightDeskRow,
  wallSegment,
} from "./spec";

/**
 * Mặt bằng 2D phòng ISRC, nhìn từ trên xuống như góc "Nhìn bao quát" của phòng 3D — dựng từ số đo
 * mô hình (spec.ts) nhưng là BẢN VẼ SƠ ĐỒ: bàn dựng thẳng, ghế xếp đều quanh bàn (xem
 * `arrangeIsrcSeats`), nhãn in ngay trên vật (vật tối → chữ trắng). SVG theo toạ độ MÉT, khung ngoài
 * giữ đúng tỉ lệ phòng nên không méo. Ô ghế do SeatingChartVisual vẽ đè lên trên.
 *
 * Không import three.js — sơ đồ 2D nằm trong bundle chính, không kéo theo phần 3D.
 */

type Pt = [number, number];
type SeatPos = { x: number; y: number };

const SEAT_TO_EDGE = 0.3; // khớp OneHexTable (Furniture.tsx) — chế độ chỉnh dùng đúng vị trí thật
/** Sơ đồ thẳng: bàn cỡ cố định, ghế đứng xa hơn để ô ghế (~60×36 px) không đè lên mép bàn. */
const SCHEMATIC_TABLE = 1.05;
const SCHEMATIC_SEAT_R = 1.55;
const DESK_DEPTH = 0.72 * 2; // hai dãy WorkbenchCluster
const BAR = 0.28; // bề dày vạch TV / cửa / màn hình trên sơ đồ — đủ dày để in chữ lên
/** Trên sơ đồ, cụm bàn máy tính lùi khỏi tường TV thêm chừng này để không che vạch + chữ "TV". */
const DESK_CLEAR = 0.32;

const C = {
  floor: "#f8fafc",
  wall: "#94a3b8",
  server: "#334155",
  glass: "#7dd3fc",
  wood: "#ead2a8",
  woodEdge: "#c79f68",
  desk: "#2b3038",
  screen: "#111827",
  door: "#f59e0b",
  balcony: "#38bdf8",
};

const { width: AW, length: AL, offsetX: OX, offsetZ: OZ } = LAYOUT_AREA;
const toWorld = (s: SeatPos) => ({ x: (s.x / 100 - 0.5) * AW + OX, z: (s.y / 100 - 0.5) * AL + OZ });
const toPct = (x: number, z: number) => ({ x: ((x - OX) / AW + 0.5) * 100, y: ((z - OZ) / AL + 0.5) * 100 });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * Vị trí ghế để HIỂN THỊ ở chế độ xem: mỗi cụm 6 ghế xếp đều quanh một bàn lục giác dựng thẳng
 * (cạnh trên/dưới nằm ngang), ghế ở giữa 6 cạnh, giữ thứ tự vòng quanh của ghế thật. Tâm cụm được
 * kéo vào trong để cả vòng ghế không chạm mép sơ đồ. Không đổi dữ liệu — 3D vẫn theo vị trí thật.
 */
export function arrangeIsrcSeats<T extends SeatPos>(seats: T[]): T[] {
  const world = seats.map(toWorld);
  const clusters = seatClusters(world);
  const out = [...seats];
  const margin = SCHEMATIC_SEAT_R + 0.35;
  clusters.forEach((c) => {
    const idx = world
      .map((w, i) => ({ i, d: Math.hypot(w.x - c.cx, w.z - c.cz), a: Math.atan2(w.z - c.cz, w.x - c.cx) }))
      .filter((m) => {
        // ghế thuộc cụm này = cụm gần nhất
        const best = clusters.reduce((b, k) =>
          Math.hypot(world[m.i].x - k.cx, world[m.i].z - k.cz) < Math.hypot(world[m.i].x - b.cx, world[m.i].z - b.cz)
            ? k
            : b,
        );
        return best === c;
      });
    if (idx.length > 6) return; // vòng lớn hơn 6 chỗ: để nguyên
    const cx = clamp(c.cx, OX - AW / 2 + margin, OX + AW / 2 - margin);
    const cz = clamp(c.cz, OZ - AL / 2 + margin, OZ + AL / 2 - margin);
    // 6 khe ở giữa cạnh của lục giác thẳng: −90° (trên), −30°, 30°, 90° (dưới), 150°, 210°
    const slots = Array.from({ length: 6 }, (_, k) => -Math.PI / 2 + (k * Math.PI) / 3);
    for (const m of [...idx].sort((p, q) => p.a - q.a)) {
      const best = slots.reduce((b, s) => (angleGap(s, m.a) < angleGap(b, m.a) ? s : b));
      slots.splice(slots.indexOf(best), 1);
      const p = toPct(cx + SCHEMATIC_SEAT_R * Math.cos(best), cz + SCHEMATIC_SEAT_R * Math.sin(best));
      out[m.i] = { ...seats[m.i], x: clamp(p.x, 4, 96), y: clamp(p.y, 3, 97) };
    }
  });
  return out;
}

const poly = (pts: Pt[]) => pts.map((p) => p.join(",")).join(" ");

function hexRing(cx: number, cz: number, outer: number, inner: number, phase: number) {
  // Đỉnh mặt bàn ở phase − 30° + k·60° (cạnh phẳng quay về phía ghế) — cùng công thức với bàn 3D.
  const ring = (r: number) =>
    Array.from({ length: 6 }, (_, k) => {
      const a = phase - Math.PI / 6 + (k * Math.PI) / 3;
      return `${cx + r * Math.cos(a)},${cz + r * Math.sin(a)}`;
    }).join(" L ");
  return `M ${ring(outer)} Z M ${ring(inner)} Z`;
}

/** Tâm + góc (độ, theo SVG) của một đoạn trên tường, lùi `inset` m vào trong phòng. */
function wallBar(wall: number, inset: number, offset = 0) {
  const s = wallSegment(wall);
  const tx = -s.nz;
  const tz = s.nx;
  return {
    x: s.x + tx * offset + s.nx * inset,
    z: s.z + tz * offset + s.nz * inset,
    deg: (Math.atan2(tz, tx) * 180) / Math.PI,
  };
}

/** Thanh chữ nhật xoay quanh tâm, có nhãn in giữa — dùng cho TV, cửa, màn hình, bàn máy tính. */
function Bar({
  x,
  z,
  w,
  h,
  deg = 0,
  fill,
  text,
  textColor = "#fff",
  size = 0.2,
  rx = 0.06,
}: {
  x: number;
  z: number;
  w: number;
  h: number;
  deg?: number;
  fill: string;
  text?: string;
  textColor?: string;
  size?: number;
  rx?: number;
}) {
  // Chữ không bao giờ lộn ngược: góc ngoài (−90°, 90°] thì lật 180°.
  const textDeg = deg > 90 ? deg - 180 : deg <= -90 ? deg + 180 : deg;
  return (
    <g transform={`translate(${x} ${z})`}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={rx} fill={fill} transform={`rotate(${deg})`} />
      {text && (
        <text
          transform={`rotate(${textDeg})`}
          fontSize={size}
          fill={textColor}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          style={{ letterSpacing: "0.06em", userSelect: "none" }}
        >
          {text}
        </text>
      )}
    </g>
  );
}

export function IsrcPlan2D({
  seats,
  schematic = false,
  gridStep,
}: {
  seats: SeatPos[];
  schematic?: boolean;
  /** Lưới bám (%) ở chế độ thiết kế — vẽ trong lòng phòng, không tràn ra ngoài. */
  gridStep?: number;
}) {
  const tables = seatClusters(seats.map(toWorld));

  const server: Pt[] = [SERVER.back, SERVER.corner, SERVER.faceEnd, SERVER.end];
  const tvL = wallBar(WALL.tvLeft, BAR / 2);
  const tvR = wallBar(WALL.tvRight, BAR / 2);
  const door = wallBar(WALL.entrance, BAR / 2);
  const deskL = deskColumn();
  const deskR = rightDeskRow();
  const [dx, , dz] = DISPLAY.position;
  // Giữa khối phòng server: ngang trọng tâm của khối, canh giữa theo bề ngang khối ở độ cao đó.
  const serverC: Pt = [-1.58, -1.67];

  return (
    <svg
      viewBox={`${OX - AW / 2} ${OZ - AL / 2} ${AW} ${AL}`}
      preserveAspectRatio="none"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      aria-hidden
    >
      {/* Sàn + tường */}
      <polygon points={poly(FLOOR_PLAN)} fill={C.floor} stroke={C.wall} strokeWidth={0.09} strokeLinejoin="round" />
      {!!gridStep && (
        <>
          <clipPath id="isrc-floor">
            <polygon points={poly(FLOOR_PLAN)} />
          </clipPath>
          <g clipPath="url(#isrc-floor)">
            {Array.from({ length: Math.floor(100 / gridStep) + 1 }, (_, k) => {
              const major = k % 4 === 0;
              const stroke = major ? "rgba(173,23,28,0.16)" : "rgba(0,0,0,0.05)";
              const x = OX - AW / 2 + (AW * k * gridStep) / 100;
              const z = OZ - AL / 2 + (AL * k * gridStep) / 100;
              return (
                <g key={k}>
                  <line x1={x} y1={OZ - AL / 2} x2={x} y2={OZ + AL / 2} stroke={stroke} strokeWidth={0.015} />
                  <line x1={OX - AW / 2} y1={z} x2={OX + AW / 2} y2={z} stroke={stroke} strokeWidth={0.015} />
                </g>
              );
            })}
          </g>
        </>
      )}

      {/* Phòng server + mặt kính */}
      <polygon points={poly(server)} fill={C.server} />
      <polyline
        points={poly([SERVER.corner, SERVER.faceEnd, SERVER.end])}
        fill="none"
        stroke={C.glass}
        strokeWidth={0.1}
        strokeLinejoin="round"
      />
      <text
        x={serverC[0]}
        y={serverC[1]}
        fontSize={0.3}
        fill="#e2e8f0"
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
        style={{ letterSpacing: "0.08em", userSelect: "none" }}
      >
        PHÒNG SERVER
      </text>

      {/* TV âm tường, ban công, cửa chính — nhãn in ngay trên vạch */}
      <Bar {...tvL} w={1.65} h={BAR} fill={C.screen} text="TV" size={0.17} />
      <Bar {...tvR} w={1.65} h={BAR} fill={C.screen} text="TV" size={0.17} />
      <Bar
        x={-ROOM.width / 2 + BAR / 2}
        z={deskL.deskCenterZ}
        deg={90}
        w={1.3}
        h={BAR}
        fill={C.balcony}
        text="BAN CÔNG"
        size={0.16}
      />
      <Bar x={1.4} z={PLAN.backZ - BAR / 2} w={1.3} h={BAR} fill={C.balcony} text="BAN CÔNG" size={0.16} />
      <Bar {...door} w={MAIN_DOOR.width} h={BAR} fill={C.door} text="CỬA CHÍNH" size={0.18} />

      {/* Hai cụm bàn máy tính */}
      <Bar
        x={deskL.x}
        z={deskL.deskCenterZ + DESK_CLEAR}
        w={COLUMN.deskLength}
        h={DESK_DEPTH}
        deg={90}
        fill={C.desk}
        text="BÀN MÁY TÍNH"
        size={0.18}
        rx={0.08}
      />
      <Bar
        x={deskR.deskCenterX - DESK_CLEAR}
        z={deskR.z}
        w={COLUMN.deskLength}
        h={DESK_DEPTH}
        fill={C.desk}
        text="BÀN MÁY TÍNH"
        size={0.18}
        rx={0.08}
      />

      {/* Xe màn hình tương tác trước mặt kính, song song mặt kính */}
      <Bar
        x={dx}
        z={dz}
        w={1.95 * DISPLAY.scale}
        h={BAR}
        deg={(-DISPLAY.rotationY * 180) / Math.PI}
        fill={C.screen}
        text="MÀN HÌNH"
        size={0.17}
      />

      {/* Bàn họp lục giác */}
      {tables.map((t, i) => {
        const outer = schematic
          ? SCHEMATIC_TABLE
          : Math.max(0.75, (t.radius - SEAT_TO_EDGE) / Math.cos(Math.PI / 6));
        const inner = Math.max(0.22, outer - 0.55);
        return (
          <g key={i}>
            <path
              d={hexRing(t.cx, t.cz, outer, inner, schematic ? Math.PI / 6 : t.phase)}
              fill={C.wood}
              fillRule="evenodd"
              stroke={C.woodEdge}
              strokeWidth={0.04}
              strokeLinejoin="round"
            />
            <text
              x={t.cx}
              y={t.cz}
              fontSize={0.2}
              fill="#a16207"
              fontWeight={700}
              textAnchor="middle"
              dominantBaseline="central"
              style={{ userSelect: "none" }}
            >
              {`BÀN ${i + 1}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
