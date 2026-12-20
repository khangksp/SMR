import { useMemo, useRef } from "react";
import * as THREE from "three";

import { useBatchedMeshes } from "../../batching";
import type { PlacedSeat, TvScreenSpec } from "../types";

import { seatClusters } from "./seatClusters";
import { COLUMN, DISPLAY, PALETTE, deskColumn, rightDeskRow } from "./spec";


/** Tâm tấm mặt bàn. Mặt trên ≈ 0,75 m — bàn văn phòng tiêu chuẩn, và là chỗ cẳng tay / bàn tay người
 *  ngồi (Attendee: cổ tay ~0,775 m) đặt LÊN mặt bàn vừa khít. Cao hơn là tay lún vào gỗ. */
export const TABLE_TOP_Y = 0.725;
const TOP_THICKNESS = 0.045;
export const TABLE_SURFACE_Y = TABLE_TOP_Y + TOP_THICKNESS / 2;
/** Vát mép của mảnh bàn lục giác (ExtrudeGeometry bevel) — làm khối dày thêm cả trên lẫn dưới. */
const HEX_BEVEL = 0.008;

/* ------------------------------------------------------------------ bàn họp lục giác */

/**
 * Một mảnh hình thang của bàn lục giác. Sáu mảnh ghép thành vòng, chừa lỗ lục giác ở giữa —
 * đúng bàn thật của phòng (xem ảnh mô phỏng trong `PhongISRC/`).
 */
function HexTableSegment({ index, outer, inner }: { index: number; outer: number; inner: number }) {
  const geometry = useMemo(() => {
    const gap = 0.012; // khe hở cho thấy rõ đường ghép giữa 2 mảnh
    const a0 = (index * Math.PI) / 3;
    const a1 = ((index + 1) * Math.PI) / 3;
    const shrink = gap / outer;

    const p = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
    const shape = new THREE.Shape();
    const [x0, y0] = p(outer, a0 + shrink);
    const [x1, y1] = p(outer, a1 - shrink);
    const [x2, y2] = p(inner, a1 - shrink);
    const [x3, y3] = p(inner, a0 + shrink);
    shape.moveTo(x0, y0);
    shape.lineTo(x1, y1);
    shape.lineTo(x2, y2);
    shape.lineTo(x3, y3);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: TOP_THICKNESS,
      bevelEnabled: true,
      bevelThickness: HEX_BEVEL,
      bevelSize: HEX_BEVEL,
      bevelSegments: 2,
    });
    geo.rotateX(-Math.PI / 2); // Shape vẽ trong mặt phẳng XY, xoay cho nằm ngang
    return geo;
  }, [index, outer, inner]);

  return (
    // Khối đùn mọc LÊN từ gốc (cộng vát mép) — đặt gốc thấp xuống để mặt trên nằm đúng TABLE_SURFACE_Y,
    // cùng độ cao với bàn máy tính. Trước đây đặt gốc ở TABLE_TOP_Y nên mặt trên cao ~0,79 m, tay người
    // ngồi chìm 2–4 cm vào mặt bàn.
    <mesh
      geometry={geometry}
      position={[0, TABLE_SURFACE_Y - TOP_THICKNESS - HEX_BEVEL, 0]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial color={PALETTE.wood} roughness={0.72} />
    </mesh>
  );
}

/** Chân bàn ống tròn — bàn lục giác của phòng này dùng chân SƠN XANH, không phải thép bạc. */
function TableLeg({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, TABLE_TOP_Y / 2, 0]} castShadow>
        <cylinderGeometry args={[0.03, 0.03, TABLE_TOP_Y, 10]} />
        <meshStandardMaterial color={PALETTE.tableLeg} metalness={0.3} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.012, 0]}>
        <cylinderGeometry args={[0.034, 0.036, 0.024, 10]} />
        <meshStandardMaterial color="#2c2e32" roughness={0.9} />
      </mesh>
    </group>
  );
}

/** Khoảng từ tâm ghế tới mép bàn lục giác (m). */
const SEAT_TO_EDGE = 0.3;

function OneHexTable({
  cx,
  cz,
  radius,
  phase,
}: {
  cx: number;
  cz: number;
  radius: number;
  phase: number;
}) {
  // Tâm ghế cách MÉP PHẲNG của bàn 0,3 m (ghế kê sát bàn như ảnh camera thật). `outer` là bán kính
  // tới ĐỈNH lục giác, mép phẳng nằm ở outer·cos30°.
  const outer = Math.max(0.75, (radius - SEAT_TO_EDGE) / Math.cos(Math.PI / 6));
  const inner = Math.max(0.22, outer - 0.6);

  const legs = useMemo(() => {
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6; // lệch nửa cạnh cho chân nằm dưới thân mảnh bàn
      out.push({ x: Math.cos(a) * (outer - 0.14), z: Math.sin(a) * (outer - 0.14) });
      out.push({ x: Math.cos(a) * (inner + 0.08), z: Math.sin(a) * (inner + 0.08) });
    }
    return out;
  }, [outer, inner]);

  // Mặt bàn dựng sẵn có pháp tuyến các cạnh phẳng ở 30° + k·60° (đo theo atan2(z, x)). Xoay β quanh
  // Y thì một hướng góc a thành a − β ⇒ muốn cạnh phẳng trùng hướng ghế (phase) thì β = 30° − phase.
  const beta = Math.PI / 6 - phase;

  return (
    <group position={[cx, 0, cz]} rotation={[0, beta, 0]}>
      {Array.from({ length: 6 }).map((_, i) => (
        <HexTableSegment key={i} index={i} outer={outer} inner={inner} />
      ))}
      {legs.map((l, i) => (
        <TableLeg key={i} x={l.x} z={l.z} />
      ))}
    </group>
  );
}

/** Dựng MỘT bàn lục giác cho mỗi cụm ghế — phòng này có hai bàn đặt đối xứng. */
export function HexConferenceTables({ items }: { items: PlacedSeat[] }) {
  const clusters = useMemo(() => seatClusters(items.map((i) => ({ x: i.x, z: i.z }))), [items]);
  return (
    <group>
      {clusters.map((c, i) => (
        <OneHexTable key={i} cx={c.cx} cz={c.cz} radius={c.radius} phase={c.phase} />
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ ghế */

/**
 * Ống tròn chạy theo một đường gấp khúc, các góc uốn cong bán kính `r` — như ống inox uốn thật.
 * Toạ độ điểm là [z, y] trong mặt phẳng bên hông ghế.
 */
function bentTube(points: [number, number][], r: number, radius: number) {
  const v = points.map(([z, y]) => new THREE.Vector3(0, y, z));
  const path = new THREE.CurvePath<THREE.Vector3>();
  let from = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const corner = v[i];
    const inDir = corner.clone().sub(v[i - 1]).normalize();
    const outDir = v[i + 1].clone().sub(corner).normalize();
    const a = corner.clone().addScaledVector(inDir, -r);
    const b = corner.clone().addScaledVector(outDir, r);
    path.add(new THREE.LineCurve3(from, a));
    path.add(new THREE.QuadraticBezierCurve3(a, corner, b));
    from = b;
  }
  path.add(new THREE.LineCurve3(from, v[v.length - 1]));
  return new THREE.TubeGeometry(path, 64, radius, 8, false);
}

/**
 * Chân quỳ một bên ghế (frame f008/f022): MỘT ống inox liền — từ mép trước đệm đi THẲNG ĐỨNG xuống
 * sàn, chạy dọc sàn ra sau (lố ra sau lưng ghế một chút), rồi xiên nhẹ về trước lên tới chân lưng
 * ghế thì dừng. Mọi ghế dùng chung một geometry.
 */
let sledGeometry: THREE.TubeGeometry | null = null;
function getSledGeometry() {
  sledGeometry ??= bentTube(
    [
      [-0.2, 0.42],
      [-0.2, 0.012],
      [0.28, 0.012],
      [0.21, 0.52],
    ],
    0.06,
    0.012,
  );
  return sledGeometry;
}

/**
 * Ghế họp quanh bàn lục giác: lưng + đệm bọc nâu sẫm, CHÂN QUỲ INOX hai bên (xem `getSledGeometry`)
 * nối với nhau bằng thanh ngang dưới đệm. Hệ toạ độ nội bộ: người ngồi NHÌN THEO -Z (giống A1).
 */
export function MeetingChair({
  position,
  rotationY = 0,
  highlight = null,
  fabric = PALETTE.chairFabric,
  frame = PALETTE.chairFrame,
}: {
  position: [number, number, number];
  rotationY?: number;
  highlight?: string | null;
  /** Màu đệm + lưng ghế. */
  fabric?: string;
  /** Màu khung ống. */
  frame?: string;
}) {
  const seatY = 0.45;
  const body = highlight ?? fabric;
  // mọi ghế cùng màu vẽ chung một lệnh cho từng bộ phận (batching.tsx); đổi màu thì chia lô lại
  const ref = useRef<THREE.Group>(null);
  useBatchedMeshes(ref, `${body}|${frame}`);

  return (
    <group ref={ref} position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, seatY, 0]} castShadow>
        <boxGeometry args={[0.47, 0.07, 0.45]} />
        <meshStandardMaterial color={body} roughness={0.88} />
      </mesh>

      {/* Lưng ghế cao, ngả nhẹ ra sau */}
      <mesh position={[0, seatY + 0.33, 0.21]} rotation={[0.13, 0, 0]} castShadow>
        <boxGeometry args={[0.45, 0.56, 0.06]} />
        <meshStandardMaterial color={body} roughness={0.88} />
      </mesh>

      {/* Chân quỳ inox hai bên */}
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={getSledGeometry()} position={[s * 0.235, 0, 0]} castShadow>
          <meshStandardMaterial color={frame} roughness={0.22} metalness={0.85} />
        </mesh>
      ))}
      {/* Thanh ngang đỡ đệm, sát dưới mép trước và mép sau */}
      {[-0.17, 0.15].map((z) => (
        <mesh key={z} position={[0, seatY - 0.04, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.011, 0.011, 0.47, 8]} />
          <meshStandardMaterial color={frame} roughness={0.22} metalness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ bàn máy tính */

function Monitor({ position, rotationY = 0 }: { position: [number, number, number]; rotationY?: number }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.015, 0]}>
        <boxGeometry args={[0.2, 0.012, 0.13]} />
        <meshStandardMaterial color="#1b1d21" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.13, 0]}>
        <cylinderGeometry args={[0.016, 0.016, 0.22, 8]} />
        <meshStandardMaterial color="#1b1d21" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.4, 0]} castShadow>
        <boxGeometry args={[0.54, 0.33, 0.022]} />
        <meshStandardMaterial color={PALETTE.screenFrame} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.4, 0.013]}>
        <planeGeometry args={[0.51, 0.3]} />
        <meshStandardMaterial color={PALETTE.screenOff} roughness={0.2} metalness={0.2} />
      </mesh>
    </group>
  );
}

/**
 * Một CỤM bàn máy tính: hai dãy bàn đen ghép LƯNG VÀO NHAU, ghế trắng hai bên.
 * Phòng có hai cụm như vậy đặt chéo đối xứng (xem ảnh mô phỏng nhìn từ trên).
 */
export function WorkbenchCluster({
  position,
  rotationY = 0,
  seats = 3,
  pitch = 1.1,
}: {
  position: [number, number, number];
  rotationY?: number;
  seats?: number;
  pitch?: number;
}) {
  const length = seats * pitch;
  const rowDepth = 0.72;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Hai mặt bàn đen dính lưng nhau */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[0, TABLE_TOP_Y, (side * rowDepth) / 2]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[length, TOP_THICKNESS, rowDepth]} />
          <meshStandardMaterial color={PALETTE.deskDark} roughness={0.6} />
        </mesh>
      ))}

      {/* Hộc tủ đen có ngăn kéo, kê dưới gầm */}
      {Array.from({ length: Math.max(1, seats - 1) }).map((_, i) => {
        const x = -length / 2 + pitch * (i + 1);
        return [-1, 1].map((side) => (
          <group key={`${i}-${side}`} position={[x, 0, side * 0.32]}>
            <mesh position={[0, 0.31, 0]} castShadow>
              <boxGeometry args={[0.44, 0.62, 0.48]} />
              <meshStandardMaterial color={PALETTE.deskDark} roughness={0.6} />
            </mesh>
            {[0.14, 0.33, 0.52].map((y) => (
              <mesh key={y} position={[0, y, side * 0.245]}>
                <boxGeometry args={[0.32, 0.028, 0.018]} />
                <meshStandardMaterial color="#8d9196" metalness={0.5} roughness={0.4} />
              </mesh>
            ))}
          </group>
        ));
      })}

      {/* Chân bàn hai đầu */}
      {[-length / 2 + 0.08, length / 2 - 0.08].map((x) =>
        [-1, 1].map((side) => (
          <mesh
            key={`${x}-${side}`}
            position={[x, TABLE_TOP_Y / 2, side * (rowDepth - 0.12)]}
            castShadow
          >
            <boxGeometry args={[0.06, TABLE_TOP_Y, 0.06]} />
            <meshStandardMaterial color="#232528" roughness={0.6} />
          </mesh>
        )),
      )}

      {/* Màn hình + bàn phím + ghế cho từng chỗ, cả hai dãy. Ghế cùng loại ghế chân quỳ ở bàn lục
          giác (ảnh camera thật 20/10/2026), không phải ghế xoay trắng. */}
      {Array.from({ length: seats }).map((_, i) => {
        const x = -length / 2 + pitch / 2 + i * pitch;
        return (
          <group key={i} position={[x, 0, 0]}>
            {/* Dãy +Z: màn hình quay về người ngồi phía +Z */}
            <Monitor position={[0, TABLE_SURFACE_Y, 0.2]} />
            <mesh position={[0, TABLE_SURFACE_Y + 0.009, 0.5]}>
              <boxGeometry args={[0.4, 0.016, 0.13]} />
              <meshStandardMaterial color="#17191d" roughness={0.8} />
            </mesh>
            <MeetingChair position={[0, 0, rowDepth / 2 + 0.55]} />

            {/* Dãy -Z */}
            <Monitor position={[0, TABLE_SURFACE_Y, -0.2]} rotationY={Math.PI} />
            <mesh position={[0, TABLE_SURFACE_Y + 0.009, -0.5]}>
              <boxGeometry args={[0.4, 0.016, 0.13]} />
              <meshStandardMaterial color="#17191d" roughness={0.8} />
            </mesh>
            <MeetingChair position={[0, 0, -rowDepth / 2 - 0.55]} rotationY={Math.PI} />
          </group>
        );
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ màn hình tương tác */

/** Màn hình đang mở cuộc gọi video — đúng cảnh trong frame f030: 3 ô người tham gia, ảnh đại diện tròn. */
function useCallScreenTexture() {
  return useMemo(() => {
    const w = 1024;
    const h = 576;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#5d6168";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e9ebee";
    ctx.font = "16px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Phòng họp ISRC", w / 2, 22);
    const tiles: [string, string][] = [
      ["#d9e2d5", "☺"],
      ["#8fb6bf", "T"],
      ["#7448c9", "T"],
    ];
    tiles.forEach(([color, ch], i) => {
      const x = 10 + i * 338;
      ctx.fillStyle = "#6b7078";
      ctx.fillRect(x, 34, 330, 532);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 165, 290, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i === 0 ? "#3b4a3a" : "#ffffff";
      ctx.font = "bold 44px Arial, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(ch, x + 165, 292);
    });
    // Ô camera của chính mình ở góc dưới-phải
    ctx.fillStyle = "#8b9097";
    ctx.fillRect(w - 230, h - 150, 200, 112);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

/** Một khung chân chữ A của xe đẩy màn hình: hai ống dẹt xoè trước-sau, bánh xe ở chân. */
function AFrameLeg({ x }: { x: number }) {
  const top = 0.9; // đỉnh chữ A, ngay dưới gờ màn hình
  const foot = 0.075; // đầu dưới ống — bánh xe nằm bên dưới
  const spread = 0.32;
  const rise = top - foot;
  const len = Math.hypot(rise, spread);
  const tilt = Math.atan2(spread, rise);
  const metal = "#3c3f45";
  return (
    <group position={[x, 0, 0]}>
      {[-1, 1].map((sz) => (
        <group key={sz}>
          {/* Xoay quanh X góc −tilt: đầu trên (+Y) ngả về z = 0, đầu dưới xoè ra z = ±spread ⇒ chữ A */}
          <mesh position={[0, (top + foot) / 2, (sz * spread) / 2]} rotation={[-sz * tilt, 0, 0]} castShadow>
            <boxGeometry args={[0.035, len, 0.05]} />
            <meshStandardMaterial color={metal} roughness={0.45} metalness={0.5} />
          </mesh>
          {/* Bánh xe: bát gắn dưới đầu ống + bánh cao su */}
          <mesh position={[0, foot - 0.005, sz * spread]}>
            <boxGeometry args={[0.05, 0.02, 0.06]} />
            <meshStandardMaterial color={metal} roughness={0.45} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.032, sz * spread]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.032, 0.032, 0.03, 14]} />
            <meshStandardMaterial color="#17191d" roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Màn hình tương tác cỡ lớn (~86") trên XE ĐẨY chân chữ A — "cái TV to mở cửa ra là thấy", đứng ngay
 * trước mặt chữ phòng server (frame f029–f031). Khay phía trước để bàn phím + máy tính mini.
 * Hệ toạ độ nội bộ: màn hình nhìn theo +Z.
 */
/** Số đo thân màn hình tương tác (trước khi phóng `scale`) — dùng chung cho cả mô hình lẫn `DISPLAY_SCREEN`. */
const DISPLAY_W = 1.95;
const DISPLAY_H = 1.12;
const DISPLAY_BOTTOM = 0.9;
/** Mặt kính: tâm (toạ độ nội bộ xe, chưa phóng) + kích thước phần sáng. */
const DISPLAY_GLASS = { y: DISPLAY_BOTTOM + DISPLAY_H / 2 + 0.02, z: 0.016, w: DISPLAY_W - 0.06, h: DISPLAY_H - 0.1 };

/** Mặt kính của màn hình tương tác quy ra toạ độ phòng — Room3DView dán camera thật / lưới người dự lên đây. */
export const DISPLAY_SCREEN: TvScreenSpec = (() => {
  const { position, rotationY, scale } = DISPLAY;
  // +Z nội bộ xe xoay θ quanh Y thành (sin θ, 0, cos θ); đẩy ra trước mặt kính 4 mm cho khỏi đè hình.
  const dz = (DISPLAY_GLASS.z + 0.004) * scale;
  return {
    center: [position[0] + Math.sin(rotationY) * dz, DISPLAY_GLASS.y * scale, position[2] + Math.cos(rotationY) * dz],
    rotationY,
    width: DISPLAY_GLASS.w * scale,
    height: DISPLAY_GLASS.h * scale,
  };
})();

export function InteractiveDisplay({
  position,
  rotationY = 0,
  scale = 1,
}: {
  position: [number, number, number];
  rotationY?: number;
  /** Phóng to đều cả xe — màn thật to hơn số đo mặc định (đo theo ảnh camera). */
  scale?: number;
}) {
  const tex = useCallScreenTexture();
  const W = DISPLAY_W;
  const H = DISPLAY_H;
  const bottom = DISPLAY_BOTTOM;
  const cy = bottom + H / 2;
  const legX = 0.62;

  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={scale}>
      <AFrameLeg x={-legX} />
      <AFrameLeg x={legX} />
      {/* Thanh ngang nối hai khung chân + hai trụ đỡ sau lưng màn hình */}
      <mesh position={[0, 0.88, 0]}>
        <boxGeometry args={[legX * 2 + 0.04, 0.04, 0.04]} />
        <meshStandardMaterial color="#3c3f45" roughness={0.45} metalness={0.5} />
      </mesh>
      {[-legX, legX].map((x) => (
        <mesh key={x} position={[x, cy, -0.07]}>
          <boxGeometry args={[0.05, H * 0.8, 0.03]} />
          <meshStandardMaterial color="#3c3f45" roughness={0.45} metalness={0.5} />
        </mesh>
      ))}

      {/* Khay trước: bàn phím + máy tính mini */}
      <mesh position={[0, 0.84, 0.17]}>
        <boxGeometry args={[1.1, 0.02, 0.26]} />
        <meshStandardMaterial color="#4a4d53" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh position={[0.15, 0.86, 0.19]}>
        <boxGeometry args={[0.44, 0.018, 0.14]} />
        <meshStandardMaterial color="#1b1d21" roughness={0.8} />
      </mesh>
      <mesh position={[-0.4, 0.875, 0.17]}>
        <boxGeometry args={[0.18, 0.05, 0.16]} />
        <meshStandardMaterial color="#e7e7e3" roughness={0.6} />
      </mesh>

      {/* Thân màn hình: viền xám đen, gờ dưới dày có nút bấm */}
      <mesh position={[0, cy, -0.02]} castShadow>
        <boxGeometry args={[W, H, 0.07]} />
        <meshStandardMaterial color="#2c2f34" roughness={0.45} metalness={0.3} />
      </mesh>
      <mesh position={[0, bottom + 0.025, 0.01]}>
        <boxGeometry args={[W, 0.05, 0.08]} />
        <meshStandardMaterial color="#45484e" roughness={0.45} metalness={0.4} />
      </mesh>
      <mesh position={[0, DISPLAY_GLASS.y, DISPLAY_GLASS.z]}>
        <planeGeometry args={[DISPLAY_GLASS.w, DISPLAY_GLASS.h]} />
        {tex ? (
          <meshBasicMaterial map={tex} toneMapped={false} />
        ) : (
          <meshStandardMaterial color={PALETTE.screenOff} />
        )}
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ đồ đạc cả phòng */

/** Mỗi cụm bàn máy tính: 2 chỗ MỖI BÊN ⇒ đúng 4 ghế + 4 máy như phòng thật. */
const CLUSTER_SEATS = 2;
const CLUSTER_PITCH = COLUMN.deskLength / CLUSTER_SEATS;

/**
 * Vị trí hai cụm bàn máy tính, mỗi cụm sát giữa một tường TV:
 *   trái — chạy DỌC phòng từ tường trên; dãy ghế phía ngoài quay mặt ra tường trái nên nhìn thẳng
 *          qua cửa ban công;
 *   phải — chạy NGANG phòng từ tường phải.
 *
 * Trục dài của cụm là trục X nội bộ; xoay θ quanh Y thì nó thành (cos θ, 0, −sin θ) ⇒ muốn chạy
 * theo Z thì θ = π/2, theo X thì θ = 0.
 */
export function workbenchPlacement(side: "left" | "right") {
  if (side === "left") {
    const c = deskColumn();
    return { position: [c.x, 0, c.deskCenterZ] as [number, number, number], rotationY: Math.PI / 2 };
  }
  const r = rightDeskRow();
  return { position: [r.deskCenterX, 0, r.z] as [number, number, number], rotationY: 0 };
}

export function IsrcDecor() {
  return (
    <group>
      <InteractiveDisplay position={DISPLAY.position} rotationY={DISPLAY.rotationY} scale={DISPLAY.scale} />

      {/* Hai cụm bàn máy tính đen, mỗi cụm 4 ghế + 4 máy, sát giữa tường có TV dashboard */}
      {(["left", "right"] as const).map((side) => {
        const desks = workbenchPlacement(side);
        return (
          <WorkbenchCluster
            key={side}
            position={desks.position}
            rotationY={desks.rotationY}
            seats={CLUSTER_SEATS}
            pitch={CLUSTER_PITCH}
          />
        );
      })}
    </group>
  );
}
