import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

import { Corridor } from "../../arrival/Corridor";
import { SwingLeaf } from "../../arrival/entrance";
import { useLiveClockTexture } from "../../clockFace";
import { FLOOR_PLAN, MAIN_DOOR, PALETTE, PLAN, ROOM, SERVER, WALL, deskColumn, tvWall, wallSegment } from "./spec";

/** Chiều cao ô cửa chính (tính cả khuôn trên) — mảng tường cửa chỉ còn phần phía trên mức này. */
const MAIN_DOOR_H = 2.25;
const DOORWAY_TOP = MAIN_DOOR_H + 0.08;

const HALF_W = ROOM.width / 2;

/** Các mốc trên tường, theo hình vẽ paint chốt cuối của người dùng. */
const BACK_Z = PLAN.backZ;
/** Cửa ban công tường trái: ngang tâm cụm bàn đen, ngồi đó nhìn thẳng ra ban công. */
const BALCONY_Z = deskColumn().deskCenterZ;
/**
 * Tường dưới, từ cửa chính sang phải (frame 00:21/00:23): tủ điện ESP32 · trụ · mảng lục giác +
 * đồng hồ · cửa trắng ra ban công sát góc dưới-phải.
 */
const BACK_WALL = {
  iotX: -4.75,
  pilasterX: -4.1,
  hexCenterX: -1.75,
  hexLength: 4.3,
  clockX: -1.75,
  balconyX: 1.4,
  moldingFrom: -4.3,
  moldingTo: 0.6,
} as const;

/** Thảm trải sàn: nền xanh + hạt lấm tấm sẫm hơn, vẽ bằng canvas lúc chạy nên khỏi kèm file ảnh. */
function useCarpetTexture() {
  return useMemo(() => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = PALETTE.carpet;
    ctx.fillRect(0, 0, size, size);
    // Hạt thảm: chấm nhỏ rải đều, sáng/tối xen kẽ cho đỡ phẳng lì
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = Math.random() > 0.5 ? PALETTE.carpetFleck : "rgba(255,255,255,0.05)";
      ctx.fillRect(x, y, 1.4, 1.4);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    // Sàn dựng bằng ShapeGeometry, UV chính là toạ độ mét ⇒ cứ 1,5 m lặp một ô vân thảm.
    texture.repeat.set(1 / 1.5, 1 / 1.5);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);
}

/** Logo trường (ảnh gốc icon-logo.png thu về 256×256, nền trong suốt). null khi chưa tải xong. */
const LOGO_URL = `${import.meta.env.BASE_URL}bdu-logo-3d.png`;
function useLogoTexture() {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    const t = new THREE.TextureLoader().load(LOGO_URL, (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      if (alive) setTexture(loaded);
    });
    return () => {
      alive = false;
      t.dispose();
    };
  }, []);
  return texture;
}

/** Bảng tên trung tâm sơn thẳng lên tường — vẽ chữ bằng canvas. */
function useSignTexture() {
  return useMemo(() => {
    const w = 1024;
    const h = 256;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Nền TRONG SUỐT: chữ dán lên mặt kính xanh của hốc, nhìn xuyên qua thấy dãy tủ bên trong.
    ctx.clearRect(0, 0, w, h);
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 6;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Mỗi dòng tự co cỡ chữ cho vừa bề ngang (chừa lề) — cỡ cố định thì dòng dài nhất tràn ra
    // ngoài canvas và bị cắt mất hai đầu chữ.
    const maxWidth = w - 80;
    const fitLine = (text: string, size: number, family: string, y: number) => {
      let px = size;
      ctx.font = `bold ${px}px ${family}`;
      while (ctx.measureText(text).width > maxWidth && px > 12) {
        px -= 2;
        ctx.font = `bold ${px}px ${family}`;
      }
      ctx.fillText(text, w / 2, y);
    };

    ctx.fillStyle = PALETTE.signYellow;
    fitLine("TRUNG TÂM", 52, "'Arial Black', Arial, sans-serif", 46);
    fitLine("NGHIÊN CỨU HỆ THỐNG THÔNG MINH", 62, "'Arial Black', Arial, sans-serif", 118);
    ctx.fillStyle = PALETTE.signRed;
    fitLine("INTELLIGENT SYSTEMS RESEARCH CENTER", 44, "Arial, sans-serif", 190);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);
}

/* ------------------------------------------------------------------ đèn LED tổ ong */

/**
 * Đỉnh thứ `i` của một ô lục giác cạnh `s`, kiểu "cạnh phẳng hướng lên" — hai đỉnh nhọn nằm về hai
 * phía trục X, giống đúng dàn đèn trong ảnh chụp trần.
 */
const hexCorner = (s: number, i: number): [number, number] => {
  const a = (Math.PI / 180) * 60 * i;
  return [s * Math.cos(a), s * Math.sin(a)];
};

/**
 * Dàn đèn LED hình tổ ong trên trần — thứ đặc trưng nhất của phòng này.
 *
 * Vẽ từng CẠNH lục giác bằng một thanh mảnh phát sáng. Hai ô kề nhau dùng chung cạnh, nên gom theo
 * trung điểm cạnh để mỗi cạnh chỉ vẽ một lần — không thì chỗ giáp nhau sáng gấp đôi và tốn mesh.
 */
function HexLightCluster({
  center,
  side = 0.42,
  /**
   * Toạ độ ô theo lưới tổ ong, mỗi phần tử là [cột theo X, hàng theo Z].
   * Mặc định: mảng 3 cột × 4–5 hàng, chạy DÀI theo chiều dọc phòng như dàn đèn trên dãy bàn.
   */
  cells = [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [-1, 2],
    [0, -2],
    [0, -1],
    [0, 0],
    [0, 1],
    [0, 2],
    [1, -1],
    [1, 0],
    [1, 1],
    [1, 2],
  ],
}: {
  center: [number, number];
  side?: number;
  cells?: [number, number][];
}) {
  const edges = useMemo(() => {
    // Ô "cạnh phẳng hướng lên": bước theo X là 1,5·cạnh, bước theo Z là √3·cạnh, cột lẻ so le nửa bước.
    const stepX = 1.5 * side;
    const stepZ = Math.sqrt(3) * side;
    const found = new Map<string, { x: number; z: number; angle: number }>();

    for (const [col, row] of cells) {
      const cx = center[0] + col * stepX;
      const cz = center[1] + (row + (Math.abs(col) % 2 === 0 ? 0 : 0.5)) * stepZ;
      for (let i = 0; i < 6; i++) {
        const [ax, az] = hexCorner(side, i);
        const [bx, bz] = hexCorner(side, i + 1);
        const mx = cx + (ax + bx) / 2;
        const mz = cz + (az + bz) / 2;
        // Gom theo trung điểm làm tròn mm — hai ô kề nhau cho cùng một khoá
        const key = `${mx.toFixed(3)}|${mz.toFixed(3)}`;
        if (found.has(key)) continue;
        found.set(key, { x: mx, z: mz, angle: Math.atan2(bz - az, bx - ax) });
      }
    }
    return [...found.values()];
  }, [center, side, cells]);

  const len = side * 1.02; // nhỉnh hơn cạnh một chút cho các góc khít vào nhau

  return (
    <group>
      {edges.map((e, i) => (
        <mesh key={i} position={[e.x, ROOM.height - 0.06, e.z]} rotation={[0, -e.angle, 0]}>
          <boxGeometry args={[len, 0.05, 0.055]} />
          <meshStandardMaterial
            color={PALETTE.ledTube}
            emissive={PALETTE.ledTube}
            emissiveIntensity={1.5}
            toneMapped={false}
          />
        </mesh>
      ))}
      {/* Một nguồn sáng thật cho cả cụm, thay vì mỗi thanh một đèn (quá nặng) */}
      <pointLight
        position={[center[0] + 0.6, ROOM.height - 0.4, center[1] + 0.4]}
        intensity={26}
        distance={9}
        color="#eaf2ff"
      />
    </group>
  );
}

/* ------------------------------------------------------------------ tấm tiêu âm lục giác */

/**
 * Mảng tấm tiêu âm lục giác trên TƯỜNG DƯỚI (bản vẽ mục 14), chạy gần hết bề ngang tường. Xếp theo
 * lưới tổ ong thật — các ô khít cạnh nhau — rồi bỏ trống ngẫu nhiên một số ô và thưa dần về hai đầu,
 * giống mảng thật trong frame 00:21. Bộ sinh số có hạt cố định nên lần nào mở trang cũng y hệt.
 */
function BackWallHexPanels({
  centerX,
  length,
  z,
  size = 0.17,
}: {
  centerX: number;
  length: number;
  z: number;
  size?: number;
}) {
  const panels = useMemo(() => {
    const stepX = 1.5 * size; // lục giác "cạnh phẳng hướng lên": cột cách nhau 1,5·cạnh
    const stepY = Math.sqrt(3) * size; // hàng cách nhau √3·cạnh, cột lẻ so le nửa hàng
    const cols = Math.floor(length / stepX);
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const out: { x: number; y: number; color: string }[] = [];
    for (let c = 0; c < cols; c++) {
      const u = -length / 2 + c * stepX;
      const edge = Math.abs(u) / (length / 2); // 0 ở giữa mảng, 1 ở hai đầu
      for (let r = 0; r < 4; r++) {
        const keep = rand() > 0.25 + edge * 0.45;
        const color = PALETTE.hexPanel[Math.floor(rand() * PALETTE.hexPanel.length)];
        if (!keep) continue;
        out.push({ x: centerX + u, y: 1.05 + r * stepY + (c % 2 ? stepY / 2 : 0), color });
      }
    }
    return out;
  }, [centerX, length, size]);

  return (
    <group>
      {panels.map((p, i) => (
        // Trục hình trụ là Y: quay π/2 quanh X cho trục nằm theo Z (vuông góc mặt tường), thêm π/6
        // quanh chính trục đó cho lục giác có CẠNH PHẲNG ở trên như tấm thật.
        <mesh key={i} position={[p.x, p.y, z - 0.015]} rotation={[Math.PI / 2, Math.PI / 6, 0]}>
          <cylinderGeometry args={[size * 0.96, size * 0.96, 0.025, 6]} />
          <meshStandardMaterial color={p.color} roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ các mảng cố định */

/** Đặt một mặt phẳng dọc từ điểm P tới Q trên mặt sàn (toạ độ x, z). */
function segment(p: readonly [number, number], q: readonly [number, number]) {
  const dx = q[0] - p[0];
  const dz = q[1] - p[1];
  return {
    x: (p[0] + q[0]) / 2,
    z: (p[1] + q[1]) / 2,
    length: Math.hypot(dx, dz),
    // Mặt phẳng trải theo trục X nội bộ; xoay θ quanh Y thì trục ấy thành (cos θ, 0, −sin θ).
    // Muốn nó chạy theo (dx, dz) ⇒ θ = atan2(−dz, dx).
    rotationY: Math.atan2(-dz, dx),
  };
}

function GlassPanel({
  p,
  q,
  opacity,
}: {
  p: readonly [number, number];
  q: readonly [number, number];
  opacity: number;
}) {
  const seg = segment(p, q);
  return (
    <mesh position={[seg.x, ROOM.height / 2, seg.z]} rotation={[0, seg.rotationY, 0]}>
      <planeGeometry args={[seg.length, ROOM.height]} />
      <meshStandardMaterial
        color={PALETTE.frosted}
        transparent
        opacity={opacity}
        roughness={0.9}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** Trụ nhôm đứng ở một góc vách kính. */
function FramePost({ at }: { at: readonly [number, number] }) {
  return (
    <mesh position={[at[0], ROOM.height / 2, at[1]]}>
      <boxGeometry args={[0.06, ROOM.height, 0.06]} />
      <meshStandardMaterial color={PALETTE.frostedFrame} roughness={0.5} metalness={0.4} />
    </mesh>
  );
}

/**
 * PHÒNG SERVER ở góc trên-phải: hộp KÍNH MỜ cao kịch trần, lưng là tường ngoài chạy chéo. Mặt CHÉO
 * (corner → faceEnd) song song với cửa chính, nên vừa bước vào là nhìn thẳng thấy chữ tên trung tâm
 * và màn hình tương tác đứng ngay trước nó (dựng ở `Furniture.tsx`). Cửa kính vào phòng server nằm ở mặt ngang phía dưới. Bên trong là
 * dãy tủ rack xếp dọc lưng chéo, nhìn qua kính mờ chỉ thấy lờ mờ.
 */
function ServerRoom() {
  const sign = useSignTexture();
  const logo = useLogoTexture();
  const { back, corner, faceEnd, end, doorX } = SERVER;
  const face = segment(corner, faceEnd);
  const bottom = segment(faceEnd, end);
  const signW = face.length - 0.3;

  // Tủ rack: dọc đường song song lưng chéo, lùi sát vào lưng. Mặt tủ nhìn ra mặt chữ, tức theo
  // pháp tuyến của mặt chéo (−1, +1)/√2 ⇒ góc xoay atan2(−1, 1) = −π/4.
  const racks = [-2.0, -1.45, -0.9, -0.35].map((x) => [x, x - 1.1] as const);

  return (
    <group>
      <GlassPanel p={back} q={corner} opacity={0.72} />
      <GlassPanel p={corner} q={faceEnd} opacity={0.85} />
      <GlassPanel p={faceEnd} q={end} opacity={0.72} />
      {[back, corner, faceEnd, end].map((pt, i) => (
        <FramePost key={i} at={pt} />
      ))}

      {/* Mặt chéo: nẹp chân, bảng tên trung tâm, logo */}
      <group position={[face.x, 0, face.z]} rotation={[0, face.rotationY, 0]}>
        <mesh position={[0, 0.04, 0]}>
          <boxGeometry args={[face.length, 0.08, 0.06]} />
          <meshStandardMaterial color={PALETTE.frostedFrame} roughness={0.5} metalness={0.4} />
        </mesh>
        {sign && (
          <mesh position={[0, 2.78, 0.02]} renderOrder={5}>
            <planeGeometry args={[signW, signW / 4]} />
            <meshBasicMaterial map={sign} transparent toneMapped={false} depthWrite={false} />
          </mesh>
        )}
        {/* renderOrder: logo + bảng chữ đều trong suốt, nằm ngay trước tấm kính (cũng trong suốt) — để
            three.js tự xếp theo khoảng cách thì ở vài góc nghiêng kính được vẽ SAU, phủ lên làm mờ như
            nằm trong kính. Ép vẽ sau kính. */}
        {logo && (
          <mesh position={[-face.length / 2 + 0.2, 3.0, 0.021]} renderOrder={5}>
            <planeGeometry args={[0.2, 0.2]} />
            <meshBasicMaterial map={logo} transparent alphaTest={0.05} toneMapped={false} depthWrite={false} />
          </mesh>
        )}
      </group>

      {/* Cửa kính vào phòng server, trên mặt ngang phía dưới */}
      <group position={[doorX, 0, bottom.z]} rotation={[0, bottom.rotationY, 0]}>
        <mesh position={[0, 1.1, 0.01]}>
          <planeGeometry args={[0.95, 2.18]} />
          <meshStandardMaterial color="#b9c1c7" transparent opacity={0.6} depthWrite={false} />
        </mesh>
        {[-0.5, 0.5].map((x) => (
          <mesh key={x} position={[x, 1.1, 0.02]}>
            <boxGeometry args={[0.05, 2.2, 0.04]} />
            <meshStandardMaterial color={PALETTE.frostedFrame} roughness={0.5} metalness={0.4} />
          </mesh>
        ))}
        <mesh position={[0, 2.21, 0.02]}>
          <boxGeometry args={[1.05, 0.05, 0.04]} />
          <meshStandardMaterial color={PALETTE.frostedFrame} roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh position={[0.36, 1.05, 0.05]}>
          <boxGeometry args={[0.025, 0.35, 0.025]} />
          <meshStandardMaterial color={PALETTE.chrome} metalness={0.85} roughness={0.25} />
        </mesh>
      </group>

      {/* Dãy tủ rack trong phòng server */}
      {racks.map(([x, z]) => (
        <group key={x} position={[x, 0, z]} rotation={[0, -Math.PI / 4, 0]}>
          <mesh position={[0, 1.0, 0]} castShadow>
            <boxGeometry args={[0.6, 2.0, 0.9]} />
            <meshStandardMaterial color={PALETTE.rack} roughness={0.55} metalness={0.25} />
          </mesh>
          {[1.2, 1.5, 1.8].map((y) => (
            <mesh key={y} position={[0.18, y, 0.452]}>
              <planeGeometry args={[0.04, 0.02]} />
              <meshBasicMaterial color="#3ddc84" toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Sàn hoặc trần theo đúng mặt bằng đa giác. */
function usePlanShape(flipZ: boolean) {
  return useMemo(() => {
    const shape = new THREE.Shape();
    FLOOR_PLAN.forEach(([x, z], i) => {
      // Sàn xoay −90° quanh X ⇒ trục Y của Shape thành −Z; trần xoay +90° ⇒ thành +Z.
      const y = flipZ ? -z : z;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [flipZ]);
}

function Walls() {
  const ceiling = usePlanShape(false);

  return (
    <group>
      {/* Trần chỉ một mặt, nhìn từ dưới lên — góc "Nhìn bao quát" từ trên xuống nhìn xuyên qua. */}
      <mesh geometry={ceiling} position={[0, ROOM.height, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <meshStandardMaterial color={PALETTE.ceiling} roughness={1} />
      </mesh>

      {/* Các mảng tường chạy theo mặt bằng. Tường đầu (A→B) là lưng phòng server, sơn xám nhạt. */}
      {FLOOR_PLAN.map((p, i) => {
        const q = FLOOR_PLAN[(i + 1) % FLOOR_PLAN.length];
        const seg = segment(p, q);
        const front = i === 0;
        // Mảng tường cửa chính được khoét thật (người mới tới đi xuyên qua) — chỉ còn dải phía trên.
        const doorway = i === WALL.entrance;
        const bottom = doorway ? DOORWAY_TOP : 0;
        return (
          <group key={i} position={[seg.x, 0, seg.z]} rotation={[0, seg.rotationY, 0]}>
            <mesh position={[0, (ROOM.height + bottom) / 2, 0]} receiveShadow>
              <planeGeometry args={[seg.length, ROOM.height - bottom]} />
              <meshStandardMaterial
                color={front ? PALETTE.serverWall : PALETTE.wall}
                roughness={0.96}
                side={THREE.DoubleSide}
              />
            </mesh>
            {!front && !doorway && (
              <mesh position={[0, ROOM.skirtingHeight / 2, 0]}>
                <boxGeometry args={[seg.length, ROOM.skirtingHeight, 0.03]} />
                <meshStandardMaterial color={PALETTE.skirting} roughness={1} />
              </mesh>
            )}
          </group>
        );
      })}

      <ServerRoom />
    </group>
  );
}

/**
 * CỬA CHÍNH vào trung tâm ở góc vát dưới-trái (frame f044/f045): cửa đôi KHUNG NHÔM SƠN TRẮNG, kính
 * gần kín cả cánh — chỉ có một đố chân thấp — tay nắm dọc inox hai bên khe giữa, nhìn xuyên qua thấy
 * hành lang tường vàng. Thảm chùi chân trước cửa, camera của phòng gắn phía trên.
 * Hệ toạ độ nội bộ: mặt cửa nhìn vào phòng theo +Z.
 */
function MainDoor({ position, rotationY = 0 }: { position: [number, number, number]; rotationY?: number }) {
  const W = MAIN_DOOR.width;
  const H = MAIN_DOOR_H;
  const leafW = W / 2 - 0.015;
  const white = "#f4f4f1";
  const stile = 0.055;
  const kick = 0.16;

  return (
    // userData.noNav: cửa (cả lúc đang mở) không tính là vật cản khi tìm đường vào phòng.
    <group position={position} rotation={[0, rotationY, 0]} userData={{ noNav: true }}>
      {/* Hành lang tường vàng phía sau cửa — dựng thật để người mới tới đứng chờ ngoài cửa */}
      <Corridor width={W} height={2.7} depth={2.6} wall="#dccb95" lowerWall="#c9b07a" floor="#b9b2a3" />

      {([-1, 1] as const).map((sd) => (
        // Bản lề ở mép ngoài mỗi cánh, cánh mở vào trong phòng
        <SwingLeaf key={sd} hinge={[(sd * W) / 2, 0, 0.03]} sign={sd}>
        <group position={[(-sd * W) / 4, 0, 0]}>
          {/* Khung nhôm trắng: hai đố đứng, đố đầu mảnh, đố chân cao hơn */}
          {[-1, 1].map((e) => (
            <mesh key={e} position={[(e * (leafW - stile)) / 2, H / 2, 0]}>
              <boxGeometry args={[stile, H, 0.045]} />
              <meshStandardMaterial color={white} roughness={0.45} metalness={0.2} />
            </mesh>
          ))}
          <mesh position={[0, H - 0.03, 0]}>
            <boxGeometry args={[leafW, 0.06, 0.045]} />
            <meshStandardMaterial color={white} roughness={0.45} metalness={0.2} />
          </mesh>
          <mesh position={[0, kick / 2, 0]}>
            <boxGeometry args={[leafW, kick, 0.045]} />
            <meshStandardMaterial color={white} roughness={0.45} metalness={0.2} />
          </mesh>
          {/* Kính gần kín cánh */}
          <mesh position={[0, (H + kick) / 2, 0]}>
            <boxGeometry args={[leafW - stile * 2, H - kick - 0.06, 0.012]} />
            <meshStandardMaterial
              color={PALETTE.glass}
              transparent
              opacity={0.28}
              roughness={0.05}
              depthWrite={false}
            />
          </mesh>
          {/* Tay nắm dọc inox sát khe giữa */}
          <mesh position={[-sd * (leafW / 2 - 0.1), 1.05, 0.05]}>
            <cylinderGeometry args={[0.012, 0.012, 0.45, 10]} />
            <meshStandardMaterial color={PALETTE.chrome} metalness={0.85} roughness={0.25} />
          </mesh>
          {[-0.18, 0.18].map((dy) => (
            <mesh key={dy} position={[-sd * (leafW / 2 - 0.1), 1.05 + dy, 0.035]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.008, 0.008, 0.035, 8]} />
              <meshStandardMaterial color={PALETTE.chrome} metalness={0.85} roughness={0.25} />
            </mesh>
          ))}
        </group>
        </SwingLeaf>
      ))}

      {/* Khuôn cửa nhôm trắng */}
      <mesh position={[0, H + 0.04, 0.025]}>
        <boxGeometry args={[W + 0.14, 0.08, 0.06]} />
        <meshStandardMaterial color={white} roughness={0.45} metalness={0.2} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (W / 2 + MAIN_DOOR.casing / 2), (H + 0.08) / 2, 0.025]}>
          <boxGeometry args={[MAIN_DOOR.casing, H + 0.08, 0.06]} />
          <meshStandardMaterial color={white} roughness={0.45} metalness={0.2} />
        </mesh>
      ))}
      {/* Thảm chùi chân trải vào trong phòng */}
      <mesh position={[0, 0.006, 0.75]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[W, 1.1]} />
        <meshStandardMaterial color={PALETTE.mat} roughness={0.95} />
      </mesh>
      {/* Camera của phòng ngay trên cửa */}
      <group position={[0, H + 0.32, 0.1]}>
        <mesh>
          <boxGeometry args={[0.1, 0.07, 0.07]} />
          <meshStandardMaterial color="#f0efec" roughness={0.6} />
        </mesh>
        <mesh position={[0, -0.02, 0.06]} rotation={[-0.5, 0, 0]}>
          <cylinderGeometry args={[0.035, 0.035, 0.08, 12]} />
          <meshStandardMaterial color="#17191d" roughness={0.3} metalness={0.3} />
        </mesh>
        <mesh position={[0.035, -0.02, 0.07]}>
          <sphereGeometry args={[0.008, 8, 6]} />
          <meshStandardMaterial color="#ff3b30" emissive="#ff3b30" emissiveIntensity={2} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Màn hình dashboard vẽ bằng canvas — các TV của phòng dùng để chiếu bảng điều khiển, không phải để
 * tắt. Số liệu cố định (không random) để mỗi lần mở trang hình giống hệt nhau.
 */
function useDashboardTexture(variant: 0 | 1) {
  return useMemo(() => {
    const w = 1024;
    const h = 576;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#0f1b2d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#16263f";
    ctx.fillRect(0, 0, w, 64);
    ctx.fillStyle = "#e8eef7";
    ctx.font = "bold 28px Arial, sans-serif";
    ctx.fillText(
      variant === 0 ? "ISRC · Bảng điều khiển phòng họp" : "ISRC · Giám sát thiết bị & năng lượng",
      28,
      42,
    );

    const kpis =
      variant === 0
        ? [
            ["Cuộc họp hôm nay", "3"],
            ["Đang diễn ra", "1"],
            ["Có mặt", "12/14"],
            ["Biểu quyết mở", "2"],
          ]
        : [
            ["Nhiệt độ", "26°C"],
            ["Độ ẩm", "58%"],
            ["Điện năng", "4,2 kWh"],
            ["Camera", "Trực tuyến"],
          ];
    kpis.forEach(([label, value], i) => {
      const x = 28 + i * 248;
      ctx.fillStyle = "#1b2f4d";
      ctx.fillRect(x, 88, 228, 110);
      ctx.fillStyle = "#8fa6c4";
      ctx.font = "20px Arial, sans-serif";
      ctx.fillText(label, x + 16, 122);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 40px Arial, sans-serif";
      ctx.fillText(value, x + 16, 176);
    });

    // Biểu đồ cột bên trái
    ctx.fillStyle = "#14243b";
    ctx.fillRect(28, 222, 470, 326);
    const bars = variant === 0 ? [5, 8, 6, 9, 7, 11, 8, 10] : [7, 6, 9, 8, 10, 7, 9, 6];
    bars.forEach((v, i) => {
      const bh = v * 24;
      ctx.fillStyle = i % 2 === 0 ? "#3b82f6" : "#22c55e";
      ctx.fillRect(52 + i * 55, 528 - bh, 34, bh);
    });

    // Biểu đồ đường bên phải
    ctx.fillStyle = "#14243b";
    ctx.fillRect(526, 222, 470, 326);
    const pts = variant === 0 ? [12, 18, 15, 22, 19, 26, 24, 30] : [20, 17, 21, 16, 23, 19, 25, 22];
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 5;
    ctx.beginPath();
    pts.forEach((v, i) => {
      const x = 552 + i * 60;
      const y = 528 - v * 9;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [variant]);
}

/**
 * TV ÂM TƯỜNG chiếu dashboard, đúng frame video 00:05: cả mảng tường quanh TV lõm vào thành một hốc
 * RỘNG GẤP ĐÔI TV, chạy từ trên đầu bàn lên tới trần; TV treo ở phần trên của hốc.
 *
 * Mặt tường là một mặt phẳng nên không khoét được: thay vào đó ốp dày phần tường QUANH hốc (hai bên
 * + phía dưới) ra 12 cm, còn lòng hốc chính là mặt tường gốc — nhìn vào là thấy hốc lõm sâu.
 * Hệ toạ độ nội bộ: gốc ở trung điểm chân tường, mặt tường nhìn theo +Z.
 */
function RecessedTv({
  position,
  rotationY = 0,
  wallLength,
  variant,
}: {
  position: [number, number, number];
  rotationY?: number;
  wallLength: number;
  variant: 0 | 1;
}) {
  const tex = useDashboardTexture(variant);
  const W = 1.65;
  const H = 0.95;
  const tvY = 2.15;
  const nicheW = Math.min(W * 1.8, wallLength - 0.4);
  const nicheBottom = 1.4;
  const depth = 0.12;
  const sideW = (wallLength - nicheW) / 2;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Ốp dày phần tường quanh hốc */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (nicheW / 2 + sideW / 2), ROOM.height / 2, depth / 2]}>
          <boxGeometry args={[sideW, ROOM.height, depth]} />
          <meshStandardMaterial color={PALETTE.wall} roughness={0.95} />
        </mesh>
      ))}
      <mesh position={[0, nicheBottom / 2, depth / 2]}>
        <boxGeometry args={[nicheW, nicheBottom, depth]} />
        <meshStandardMaterial color={PALETTE.wall} roughness={0.95} />
      </mesh>
      {/* Lòng hốc hơi tối hơn tường một chút cho thấy độ sâu */}
      <mesh position={[0, (nicheBottom + ROOM.height) / 2, 0.004]}>
        <planeGeometry args={[nicheW, ROOM.height - nicheBottom]} />
        <meshStandardMaterial color={PALETTE.wallShade} roughness={0.95} />
      </mesh>

      {/* Thân TV + màn hình đang chiếu dashboard */}
      <mesh position={[0, tvY, 0.03]}>
        <boxGeometry args={[W, H, 0.04]} />
        <meshStandardMaterial color={PALETTE.screenFrame} roughness={0.5} />
      </mesh>
      <mesh position={[0, tvY, 0.051]}>
        <planeGeometry args={[W - 0.04, H - 0.04]} />
        {tex ? (
          <meshBasicMaterial map={tex} toneMapped={false} />
        ) : (
          <meshStandardMaterial color={PALETTE.screenOff} />
        )}
      </mesh>
    </group>
  );
}

/** Tờ thông báo hướng dẫn dán tường: vài dòng chữ + mũi tên đỏ chỉ xuống tủ điện (frame 00:23). */
function useNoticeTexture() {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 210;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fbfbf8";
    ctx.fillRect(0, 0, 210, 300);
    ctx.fillStyle = "#c8181f";
    ctx.fillRect(14, 14, 40, 40);
    ctx.fillStyle = "#5b5f66";
    for (let i = 0; i < 9; i++) ctx.fillRect(14, 70 + i * 13, i % 3 === 2 ? 120 : 182, 4);
    ctx.fillStyle = "#c8181f";
    ctx.beginPath();
    ctx.moveTo(85, 215);
    ctx.lineTo(125, 215);
    ctx.lineTo(125, 245);
    ctx.lineTo(145, 245);
    ctx.lineTo(105, 285);
    ctx.lineTo(65, 245);
    ctx.lineTo(85, 245);
    ctx.closePath();
    ctx.fill();
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

/**
 * Cụm điều khiển trên tường bên phải (frame 00:23): tờ thông báo phía trên, bên dưới là tủ điện
 * (cầu dao), bo mạch IoT xanh có rơ-le và màn hình nhỏ, ổ cắm đang cắm phích, công tắc đèn.
 * Hệ toạ độ nội bộ: mặt tường nhìn theo +Z, trục X nội bộ chạy dọc tường.
 */
function IotPanel({ position, rotationY = 0 }: { position: [number, number, number]; rotationY?: number }) {
  const notice = useNoticeTexture();
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Tờ thông báo */}
      {notice && (
        <mesh position={[0.05, 1.95, 0.006]}>
          <planeGeometry args={[0.21, 0.3]} />
          <meshBasicMaterial map={notice} />
        </mesh>
      )}
      {/* Tủ điện cầu dao */}
      <mesh position={[-0.38, 1.45, 0.03]}>
        <boxGeometry args={[0.3, 0.26, 0.06]} />
        <meshStandardMaterial color="#f2f2ee" roughness={0.6} />
      </mesh>
      <mesh position={[-0.38, 1.44, 0.062]}>
        <boxGeometry args={[0.15, 0.05, 0.01]} />
        <meshStandardMaterial color="#2a2c30" roughness={0.6} />
      </mesh>
      {/* Bo mạch IoT: đế nhựa trắng + mạch xanh + rơ-le xanh dương + màn hình nhỏ */}
      <mesh position={[0.02, 1.42, 0.012]}>
        <boxGeometry args={[0.3, 0.26, 0.02]} />
        <meshStandardMaterial color="#ece6d8" roughness={0.8} />
      </mesh>
      <mesh position={[0.02, 1.48, 0.028]}>
        <boxGeometry args={[0.24, 0.1, 0.012]} />
        <meshStandardMaterial color="#1f7a3f" roughness={0.6} />
      </mesh>
      {[-0.08, -0.03, 0.02, 0.07].map((x) => (
        <mesh key={x} position={[0.02 + x, 1.36, 0.032]}>
          <boxGeometry args={[0.04, 0.05, 0.03]} />
          <meshStandardMaterial color="#2b58c4" roughness={0.5} />
        </mesh>
      ))}
      <mesh position={[-0.12, 1.36, 0.03]}>
        <boxGeometry args={[0.06, 0.05, 0.012]} />
        <meshStandardMaterial color="#3f6fd8" emissive="#2a4fae" emissiveIntensity={0.6} />
      </mesh>
      {/* Ổ cắm + phích cắm, công tắc đèn */}
      <mesh position={[0.26, 1.44, 0.008]}>
        <boxGeometry args={[0.08, 0.13, 0.015]} />
        <meshStandardMaterial color="#f5f5f2" roughness={0.6} />
      </mesh>
      <mesh position={[0.26, 1.41, 0.025]}>
        <boxGeometry args={[0.04, 0.05, 0.03]} />
        <meshStandardMaterial color="#1b1d21" roughness={0.7} />
      </mesh>
      <mesh position={[0.37, 1.44, 0.008]}>
        <boxGeometry args={[0.08, 0.13, 0.015]} />
        <meshStandardMaterial color="#f5f5f2" roughness={0.6} />
      </mesh>
    </group>
  );
}

/**
 * Cửa đôi màu TRẮNG ra ban công — mỗi tường bên có một bộ. Nửa trên là kính, nhìn qua thấy trời sáng
 * ngoài ban công. Hệ toạ độ nội bộ: mặt cửa nhìn vào phòng theo +Z.
 */
function BalconyDoor({
  position,
  rotationY = 0,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  const W = 1.3;
  const H = 2.25;
  const leafW = W / 2 - 0.03;
  const white = "#f7f7f4";

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Ánh sáng ngoài ban công nhìn qua ô kính */}
      <mesh position={[0, H / 2, 0.006]}>
        <planeGeometry args={[W - 0.06, H - 0.06]} />
        <meshBasicMaterial color="#d6e8f4" toneMapped={false} />
      </mesh>
      {/* Lan can ban công thấp thoáng phía ngoài */}
      <mesh position={[0, 1.0, 0.008]}>
        <planeGeometry args={[W - 0.06, 0.05]} />
        <meshBasicMaterial color="#7d8a94" />
      </mesh>

      {[-1, 1].map((sd) => (
        <group key={sd} position={[(sd * W) / 4, 0, 0]}>
          {/* Phần đặc phía dưới */}
          <mesh position={[0, 0.47, 0.03]} castShadow>
            <boxGeometry args={[leafW, 0.94, 0.045]} />
            <meshStandardMaterial color={white} roughness={0.6} />
          </mesh>
          {/* Kính phía trên */}
          <mesh position={[0, 1.58, 0.03]}>
            <boxGeometry args={[leafW - 0.1, 1.2, 0.02]} />
            <meshStandardMaterial
              color={PALETTE.glass}
              transparent
              opacity={0.35}
              roughness={0.1}
              depthWrite={false}
            />
          </mesh>
          {/* Khung trắng quanh ô kính */}
          {[-1, 1].map((e) => (
            <mesh key={e} position={[(e * (leafW - 0.05)) / 2, 1.58, 0.032]}>
              <boxGeometry args={[0.05, 1.24, 0.045]} />
              <meshStandardMaterial color={white} roughness={0.6} />
            </mesh>
          ))}
          <mesh position={[0, H - 0.03, 0.032]}>
            <boxGeometry args={[leafW, 0.06, 0.045]} />
            <meshStandardMaterial color={white} roughness={0.6} />
          </mesh>
          {/* Tay nắm sát khe giữa hai cánh */}
          <mesh position={[-sd * (leafW / 2 - 0.08), 1.05, 0.065]}>
            <boxGeometry args={[0.02, 0.16, 0.02]} />
            <meshStandardMaterial color={PALETTE.chrome} metalness={0.85} roughness={0.25} />
          </mesh>
        </group>
      ))}

      {/* Khuôn cửa */}
      <mesh position={[0, H + 0.04, 0.025]}>
        <boxGeometry args={[W + 0.14, 0.08, 0.05]} />
        <meshStandardMaterial color={white} roughness={0.7} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (W / 2 + 0.035), H / 2, 0.025]}>
          <boxGeometry args={[0.07, H, 0.05]} />
          <meshStandardMaterial color={white} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

/** Máy lạnh treo tường. */
function AirCon({ position, rotationY = 0 }: { position: [number, number, number]; rotationY?: number }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.92, 0.3, 0.22]} />
        <meshStandardMaterial color="#f6f6f4" roughness={0.6} />
      </mesh>
      <mesh position={[0, -0.12, 0.09]} rotation={[-0.35, 0, 0]}>
        <boxGeometry args={[0.8, 0.07, 0.02]} />
        <meshStandardMaterial color="#dcdcd8" roughness={0.7} />
      </mesh>
    </group>
  );
}

/** Đồng hồ treo tường. */
function WallClock({
  position,
  rotationY = 0,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  const tex = useLiveClockTexture();
  if (!tex) return null;
  // Hệ toạ độ nội bộ: mặt đồng hồ nhìn theo +Z, cả cụm xoay bằng rotationY cho khớp bức tường.
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 0.035, 24]} />
        <meshStandardMaterial color="#2a2c30" roughness={0.6} />
      </mesh>
      {/* Mặt tròn (không dùng tấm vuông): 4 góc trong suốt của ảnh mặt đồng hồ bị vẽ thành ô vuông đen */}
      <mesh position={[0, 0, 0.021]}>
        <circleGeometry args={[0.15, 48]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ vỏ phòng */

export function IsrcShell() {
  const carpet = useCarpetTexture();
  const floor = usePlanShape(true);
  const tvL = tvWall();
  const tvR = wallSegment(WALL.tvRight);
  const entrance = wallSegment(WALL.entrance);

  return (
    <group>
      {/* Sàn thảm theo đúng mặt bằng đa giác */}
      <mesh geometry={floor} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial
          map={carpet ?? undefined}
          color={carpet ? "#ffffff" : PALETTE.carpet}
          roughness={1}
        />
      </mesh>

      <Walls />

      {/* Đèn LED lục giác trên trần: cụm lớn ngay trên bàn họp (9), hai cụm nhỏ 2 ô cạnh hai cụm
          bàn đen */}
      <HexLightCluster
        center={[-1.95, 2.35]}
        cells={[
          [-1, -1],
          [-1, 0],
          [-1, 1],
          [0, -1],
          [0, 0],
          [0, 1],
          [1, -1],
          [1, 0],
          [1, 1],
          [2, -1],
          [2, 0],
          [2, 1],
        ]}
      />
      <HexLightCluster
        center={[-4.0, -2.45]}
        cells={[
          [0, 0],
          [0, 1],
        ]}
      />
      <HexLightCluster
        center={[1.35, 2.2]}
        cells={[
          [0, 0],
          [0, 1],
        ]}
      />

      {/* Hai TV âm tường chiếu dashboard: tường trên (trên cụm bàn đen) và tường phải */}
      <RecessedTv
        position={[tvL.x, 0, tvL.z]}
        rotationY={tvL.rotationY}
        wallLength={tvL.length}
        variant={0}
      />
      <RecessedTv
        position={[tvR.x, 0, tvR.z]}
        rotationY={tvR.rotationY}
        wallLength={tvR.length}
        variant={1}
      />

      {/* Tường trái: cửa trắng ra ban công ngang tâm cụm bàn đen, máy lạnh phía trên */}
      <BalconyDoor position={[-HALF_W, 0, BALCONY_Z]} rotationY={Math.PI / 2} />
      <AirCon position={[-HALF_W + 0.13, 2.78, BALCONY_Z]} rotationY={Math.PI / 2} />

      {/* ---- Tường dưới (đối diện phòng server), theo frame 00:21 / 00:23 ---- */}
      <mesh position={[(BACK_WALL.moldingFrom + BACK_WALL.moldingTo) / 2, 2.86, BACK_Z - 0.02]}>
        <boxGeometry args={[BACK_WALL.moldingTo - BACK_WALL.moldingFrom, 0.05, 0.04]} />
        <meshStandardMaterial color="#e2e0da" roughness={0.8} />
      </mesh>
      <BackWallHexPanels centerX={BACK_WALL.hexCenterX} length={BACK_WALL.hexLength} z={BACK_Z} />
      <WallClock position={[BACK_WALL.clockX, 2.6, BACK_Z - 0.05]} rotationY={Math.PI} />
      <mesh position={[BACK_WALL.pilasterX, ROOM.height / 2, BACK_Z - 0.025]}>
        <boxGeometry args={[0.14, ROOM.height, 0.05]} />
        <meshStandardMaterial color={PALETTE.wall} roughness={0.95} />
      </mesh>
      {/* Tủ điện + mạch ESP32. Xoay π: mặt cụm nhìn về −Z (vào phòng), trục X nội bộ thành −X nên
          các món xếp từ phía mảng lục giác về phía cửa chính đúng thứ tự trong frame 00:23. */}
      <IotPanel position={[BACK_WALL.iotX, 0, BACK_Z]} rotationY={Math.PI} />
      {/* Cửa trắng ra ban công sát góc dưới-phải */}
      <BalconyDoor position={[BACK_WALL.balconyX, 0, BACK_Z]} rotationY={Math.PI} />

      {/* Cửa chính ở góc vát dưới-trái — song song mặt chữ phòng server */}
      <MainDoor position={[entrance.x, 0, entrance.z]} rotationY={entrance.rotationY} />
    </group>
  );
}
