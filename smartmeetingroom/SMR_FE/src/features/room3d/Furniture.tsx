import { useMemo, useRef } from "react";
import * as THREE from "three";

import { useBatchedMeshes } from "./batching";
import { PALETTE } from "./roomSpec";
import {
  ringGeometry,
  TABLE_TOP_THICKNESS,
  TABLE_TOP_Y,
  type TableFootprint,
} from "./tableGeometry";

/**
 * Nội thất phòng A1 dựng bằng hình khối cơ bản: bàn họp vòng kín một đầu bo tròn, ghế gỗ nệm kem,
 * micro cổ ngỗng, biển tên, bục phát biểu, lẵng hoa giữa bàn và hàng ghế dự thính sát tường.
 */

/** Bàn họp: mặt trắng + nẹp gỗ quanh mép + yếm gỗ bên dưới, đúng kiểu bàn trong ảnh. */
export function ConferenceTable({ footprint }: { footprint: TableFootprint }) {
  const { topGeo, edgeGeo, apronGeo } = useMemo(
    () => ({
      topGeo: ringGeometry(footprint, TABLE_TOP_THICKNESS),
      // Nẹp gỗ: cùng hình nhưng dày hơn chút và thò ra ngoài mặt trắng
      edgeGeo: ringGeometry(footprint, 0.1, -0.025),
      // Yếm gỗ che chân bàn, thụt vào trong so với mép mặt bàn
      apronGeo: ringGeometry(footprint, 0.56, 0.1),
    }),
    [footprint],
  );

  return (
    <group>
      <mesh geometry={edgeGeo} position={[0, TABLE_TOP_Y - 0.05, 0]} receiveShadow>
        <meshStandardMaterial color={PALETTE.wood} roughness={0.35} metalness={0.05} />
      </mesh>
      <mesh geometry={topGeo} position={[0, TABLE_TOP_Y, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.tableTop} roughness={0.25} metalness={0.02} />
      </mesh>
      <mesh geometry={apronGeo} position={[0, 0.1, 0]} receiveShadow>
        <meshStandardMaterial color={PALETTE.woodLight} roughness={0.5} />
      </mesh>
    </group>
  );
}

/** Ghế gỗ tựa cao, nệm kem — kiểu ghế hội trường gỗ tự nhiên trong ảnh. */
export function Chair({
  position,
  rotationY,
  highlight,
}: {
  position: [number, number, number];
  rotationY: number;
  highlight?: string | null;
}) {
  const wood = highlight ?? PALETTE.chairWood;
  // mọi ghế cùng màu vẽ chung một lệnh cho từng bộ phận (batching.tsx); đổi màu (đang phát biểu) thì chia lô lại
  const ref = useRef<THREE.Group>(null);
  useBatchedMeshes(ref, wood);
  return (
    <group ref={ref} position={position} rotation={[0, rotationY, 0]}>
      {/* 4 chân */}
      {([
        [-0.21, -0.19],
        [0.21, -0.19],
        [-0.21, 0.19],
        [0.21, 0.19],
      ] as const).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.22, z]}>
          <boxGeometry args={[0.05, 0.44, 0.05]} />
          <meshStandardMaterial color={wood} roughness={0.5} />
        </mesh>
      ))}
      {/* Mặt ngồi + nệm */}
      <mesh position={[0, 0.46, 0]} castShadow>
        <boxGeometry args={[0.5, 0.05, 0.47]} />
        <meshStandardMaterial color={wood} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.5, 0]}>
        <boxGeometry args={[0.46, 0.05, 0.43]} />
        <meshStandardMaterial color={PALETTE.chairCushion} roughness={0.9} />
      </mesh>
      {/* Khung tựa lưng + nan dọc + nệm tựa */}
      <mesh position={[-0.22, 0.75, 0.21]}>
        <boxGeometry args={[0.05, 0.62, 0.05]} />
        <meshStandardMaterial color={wood} roughness={0.5} />
      </mesh>
      <mesh position={[0.22, 0.75, 0.21]}>
        <boxGeometry args={[0.05, 0.62, 0.05]} />
        <meshStandardMaterial color={wood} roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.04, 0.21]}>
        <boxGeometry args={[0.5, 0.09, 0.06]} />
        <meshStandardMaterial color={wood} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.78, 0.2]} castShadow>
        <boxGeometry args={[0.4, 0.34, 0.05]} />
        <meshStandardMaterial color={PALETTE.chairCushion} roughness={0.9} />
      </mesh>
    </group>
  );
}

/**
 * Micro cổ ngỗng gắn bàn — cần micro là ống CONG thật (TubeGeometry men theo đường cong) chứ không
 * phải một thanh trụ nghiêng, kèm đế có nút bấm, đầu micro bọc lưới và vòng đèn báo.
 *
 * Cần phải cong về phía NGƯỜI NGỒI (trục +Z nội bộ) — ghế quay mặt vào bàn theo trục -Z, nên cong
 * ngược lại là micro chĩa ra giữa bàn, không ai nói vào được.
 */
let MIC_NECK: THREE.TubeGeometry | null = null;
/** Cần micro cong — một hình dùng chung cho mọi micro (để vẽ chung được, xem batching.tsx). */
function micNeck() {
  if (!MIC_NECK) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.035, 0),
      new THREE.Vector3(0, 0.14, 0.005),
      new THREE.Vector3(0, 0.24, 0.035),
      new THREE.Vector3(0, 0.31, 0.095),
      new THREE.Vector3(0, 0.335, 0.165),
    ]);
    MIC_NECK = new THREE.TubeGeometry(curve, 28, 0.0075, 8, false);
  }
  return MIC_NECK;
}

export function Microphone({
  position,
  rotationY,
  active,
}: {
  position: [number, number, number];
  rotationY: number;
  active?: boolean;
}) {
  const neck = micNeck();
  const ref = useRef<THREE.Group>(null);
  useBatchedMeshes(ref, !!active);

  return (
    <group ref={ref} position={position} rotation={[0, rotationY, 0]}>
      {/* Đế: hộp bo góc + nút bấm + đèn báo nguồn */}
      <mesh position={[0, 0.018, 0]}>
        <boxGeometry args={[0.115, 0.036, 0.085]} />
        <meshStandardMaterial color="#26282c" roughness={0.55} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.038, 0.028]}>
        <cylinderGeometry args={[0.013, 0.013, 0.008, 16]} />
        <meshStandardMaterial
          color={active ? PALETTE.seatSpeaking : "#44474d"}
          emissive={active ? PALETTE.seatSpeaking : "#000000"}
          emissiveIntensity={active ? 1.2 : 0}
          roughness={0.4}
        />
      </mesh>

      {/* Cần cổ ngỗng */}
      <mesh geometry={neck}>
        <meshStandardMaterial color={PALETTE.metal} roughness={0.3} metalness={0.85} />
      </mesh>

      {/* Đầu micro: thân + lưới + vòng đèn báo đang nói. Nối tiếp hướng đầu cần cổ ngỗng (0, 0.336, 0.942) nên
          lưới thu âm chĩa về phía miệng người ngồi (+Z của micro), không quay ngược ra giữa bàn. */}
      <group position={[0, 0.344, 0.191]} rotation={[1.23, 0, 0]}>
        <mesh>
          <cylinderGeometry args={[0.019, 0.016, 0.055, 14]} />
          <meshStandardMaterial color="#1f2125" roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.042, 0]}>
          <capsuleGeometry args={[0.021, 0.03, 4, 14]} />
          <meshStandardMaterial color="#3c4046" roughness={0.85} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0.016, 0]}>
          <cylinderGeometry args={[0.0215, 0.0215, 0.009, 16]} />
          <meshStandardMaterial
            color={active ? PALETTE.seatSpeaking : "#2b2d31"}
            emissive={active ? PALETTE.seatSpeaking : "#000000"}
            emissiveIntensity={active ? 1.4 : 0}
            roughness={0.4}
          />
        </mesh>
      </group>
    </group>
  );
}

/** Mặt in của biển tên: nền trắng ngà, tên in đậm, một vạch màu theo trạng thái ghế ở chân thẻ. */
function useNameplateTexture(text: string, accent: string) {
  return useMemo(() => {
    const w = 512;
    const h = 170;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#fbfaf6";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, h - 16, w, 16);

    // Tên dài thì thu nhỏ chữ lại cho vừa thẻ thay vì tràn ra ngoài
    let fontSize = 60;
    do {
      ctx.font = `700 ${fontSize}px system-ui, "Segoe UI", Roboto, sans-serif`;
      fontSize -= 2;
    } while (ctx.measureText(text).width > w - 48 && fontSize > 22);

    ctx.fillStyle = "#1f2430";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2 - 6);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }, [text, accent]);
}

const PLATE_W = 0.3;
const PLATE_H = 0.1;

/**
 * Biển tên GẮN THẲNG LÊN LƯNG GHẾ (mặt ngoài), thay vì dựng trên mặt bàn.
 *
 * Đặt trên bàn thì thẻ chiếm chỗ làm việc, lại hay bị micro và tài liệu che. Gắn lên lưng ghế thì
 * ai bước vào phòng cũng đọc được ngay chỗ của mình, và mặt bàn gọn hẳn.
 *
 * `position`/`rotationY` nhận ĐÚNG toạ độ của cái ghế — phần dịch ra sau lưng ghế được tính trong
 * hệ toạ độ nội bộ nên tự xoay theo ghế, khỏi phải tính lượng giác ở nơi gọi.
 */
/** Chỗ gắn biển tên trên lưng ghế (hệ toạ độ của ghế, ghế quay mặt về -Z nên lưng là +Z): độ cao, khoảng
 *  lùi ra sau và độ ngả theo lưng ghế. Mặc định là ghế gỗ phòng A1 (lưng thẳng). */
export interface NameplateMount {
  y: number;
  z: number;
  tilt: number;
}
const A1_MOUNT: NameplateMount = { y: 0.93, z: 0.247, tilt: 0 };

export function Nameplate({
  position,
  rotationY,
  color,
  text,
  mount = A1_MOUNT,
}: {
  position: [number, number, number];
  rotationY: number;
  color: string;
  text: string;
  mount?: NameplateMount;
}) {
  const face = useNameplateTexture(text, color);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <group position={[0, mount.y, mount.z]} rotation={[mount.tilt, 0, 0]}>
        {/* Khung đỡ ốp sát mặt sau tựa lưng */}
        <mesh>
          <boxGeometry args={[PLATE_W + 0.025, PLATE_H + 0.025, 0.012]} />
          <meshStandardMaterial color="#2b2118" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, 0.007]}>
          <planeGeometry args={[PLATE_W, PLATE_H]} />
          <meshStandardMaterial
            map={face ?? undefined}
            color={face ? "#ffffff" : "#fbfaf6"}
            roughness={0.6}
          />
        </mesh>
      </group>
    </group>
  );
}

export { Attendee } from "./AttendeeGltf";

/** Bục phát biểu có huy hiệu trường, đặt lệch một bên đầu phòng. */
export function Podium({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.55, 0]}>
        <boxGeometry args={[0.62, 1.1, 0.45]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.45} />
      </mesh>
      <mesh position={[0, 1.13, -0.04]} rotation={[-0.22, 0, 0]}>
        <boxGeometry args={[0.66, 0.05, 0.42]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.72, 0.24]}>
        <circleGeometry args={[0.16, 24]} />
        <meshStandardMaterial color="#c8a442" roughness={0.35} metalness={0.6} />
      </mesh>
    </group>
  );
}

/** Bảng màu hoa: đỏ son, đỏ thẫm, vàng nghệ, vàng chanh, cam — đúng tông lẵng hoa trong ảnh thật. */
const BLOOM_COLORS = ["#cf2027", "#a8161c", "#e8b923", "#f0cf4a", "#e35b1f"];
const LEAF_COLORS = ["#2f6b2f", "#3d7f38", "#27572a", "#4a8c41"];

/** Số ngẫu nhiên CÓ HẠT GIỐNG: cùng một lẵng hoa qua mọi lần render, không nhảy loạn mỗi khung hình. */
function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/**
 * Xoay một vật sao cho trục +Y nội bộ của nó trùng hướng `d`.
 *
 * Phải dùng thứ tự Euler "YXZ": với thứ tự mặc định "XYZ", phép ngả (quanh X) bị áp dụng SAU phép
 * xoay hướng (quanh Y) nên bông hoa ngả về một phía cố định bất kể nó nằm ở đâu trên khối hoa.
 */
function orientTo(dx: number, dy: number, dz: number) {
  const len = Math.hypot(dx, dy, dz) || 1;
  return new THREE.Euler(Math.acos(Math.min(1, Math.max(-1, dy / len))), Math.atan2(dx, dz), 0, "YXZ");
}

/** Một cánh hoa: khối cầu bẹt, thuôn dài, mọc từ tâm ra và hơi ngửa lên tạo lòng chén. */
function Petal({
  angle,
  size,
  tilt,
  color,
}: {
  angle: number;
  size: number;
  tilt: number;
  color: string;
}) {
  return (
    <group rotation={[0, angle, 0]}>
      <group rotation={[tilt, 0, 0]}>
        <mesh position={[0, 0, size * 0.78]} scale={[0.58, 0.24, 1]}>
          <sphereGeometry args={[size, 7, 5]} />
          <meshStandardMaterial color={color} roughness={0.88} />
        </mesh>
      </group>
    </group>
  );
}

type BloomKind = "large" | "medium" | "bud";

/** Một bông hoa hoàn chỉnh: vành cánh ngoài, vành cánh trong nhỏ hơn, nhuỵ ở giữa. */
function Bloom({
  position,
  rotation,
  color,
  size,
  kind,
}: {
  position: [number, number, number];
  rotation: THREE.Euler;
  color: string;
  size: number;
  kind: BloomKind;
}) {
  if (kind === "bud") {
    return (
      <group position={position} rotation={rotation}>
        <mesh>
          <sphereGeometry args={[size * 0.55, 6, 5]} />
          <meshStandardMaterial color={color} roughness={0.9} />
        </mesh>
        <mesh position={[0, -size * 0.45, 0]} scale={[1, 0.7, 1]}>
          <sphereGeometry args={[size * 0.4, 6, 4]} />
          <meshStandardMaterial color="#3d7f38" roughness={0.95} />
        </mesh>
      </group>
    );
  }

  const outer = kind === "large" ? 6 : 5;
  return (
    <group position={position} rotation={rotation}>
      {Array.from({ length: outer }, (_, i) => (
        <Petal
          key={`o${i}`}
          angle={(i / outer) * Math.PI * 2}
          size={size}
          tilt={-0.5}
          color={color}
        />
      ))}
      <mesh position={[0, size * 0.16, 0]} scale={[1, 0.6, 1]}>
        <sphereGeometry args={[size * 0.3, 8, 6]} />
        <meshStandardMaterial color="#f6e27a" roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Một chiếc lá: cuống + bản thuôn + chóp nhọn + sống lá nổi. Lá mọc dọc theo +Y nội bộ. */
function Leaf({
  position,
  rotation,
  size,
  color,
}: {
  position: [number, number, number];
  rotation: THREE.Euler;
  size: number;
  color: string;
}) {
  return (
    <group position={position} rotation={rotation}>
      {/* cuống lá nối về phía gốc */}
      <mesh position={[0, size * 0.18, 0]}>
        <cylinderGeometry args={[0.005, 0.007, size * 0.4, 5]} />
        <meshStandardMaterial color="#35662f" roughness={0.95} />
      </mesh>
      {/* bản lá */}
      <mesh position={[0, size * 0.95, 0]} scale={[0.4, 1, 0.12]}>
        <sphereGeometry args={[size, 7, 6]} />
        <meshStandardMaterial color={color} roughness={0.95} />
      </mesh>
    </group>
  );
}

/** Cọng hoa nối từ gốc cắm lên tới từng bông — dựng giữa 2 điểm, trục +Y hướng theo đường nối. */
function Stem({
  from,
  to,
  radius = 0.0075,
}: {
  from: [number, number, number];
  to: [number, number, number];
  radius?: number;
}) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return null;
  return (
    <group
      position={[from[0] + dx / 2, from[1] + dy / 2, from[2] + dz / 2]}
      rotation={orientTo(dx, dy, dz)}
    >
      <mesh>
        <cylinderGeometry args={[radius * 0.8, radius, len, 5]} />
        <meshStandardMaterial color="#3d6b35" roughness={0.92} />
      </mesh>
    </group>
  );
}

/**
 * Lẵng hoa lớn ĐỨNG DƯỚI SÀN trong lòng vòng bàn — chi tiết đặc trưng, ảnh nào của phòng A1 cũng có.
 *
 * Bình dựng bằng LatheGeometry (xoay một đường biên quanh trục) nên ra đúng dáng có chân thắt, bụng
 * phình và miệng loe, chỉ tốn MỘT mesh. Hoa và lá rải trên một chỏm cầu theo xoắn ốc Fibonacci, mỗi
 * bông/lá đều được XOAY HƯỚNG RA NGOÀI theo pháp tuyến của chỏm nên nhìn từ phía nào cũng thấy mặt
 * hoa, thay vì thấy vành cánh nằm nghiêng.
 */
export function FlowerBasket({ position }: { position: [number, number, number] }) {
  const vaseProfile = useMemo(() => {
    // Lẵng ĐỨNG DƯỚI SÀN trong lòng bàn, cao 0,81 m nên miệng bình nhô lên ngay dưới mặt bàn (0,80 m).
    const pts: [number, number][] = [
      [0.0, 0],
      [0.225, 0],
      [0.24, 0.05],
      [0.2, 0.13],
      [0.265, 0.3],
      [0.335, 0.47],
      [0.357, 0.6],
      [0.33, 0.7],
      [0.388, 0.78],
      [0.38, 0.81],
    ];
    return pts.map(([x, y]) => new THREE.Vector2(x, y));
  }, []);

  const { blooms, leaves, buds } = useMemo(() => {
    const rnd = seededRandom(20261014);
    const domeY = 0.96;
    const domeR = 0.26;
    /** Điểm trên chỏm cầu + pháp tuyến hướng ra ngoài. */
    const onDome = (t: number, i: number, spread: number, squash: number) => {
      const phi = Math.acos(1 - t * spread);
      const theta = i * 2.399963;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi) * squash;
      const nz = Math.sin(phi) * Math.sin(theta);
      return { nx, ny, nz };
    };

    const blooms = Array.from({ length: 20 }, (_, i) => {
      const { nx, ny, nz } = onDome((i + 0.5) / 20, i, 1.3, 0.85);
      const r = domeR * (0.8 + rnd() * 0.2);
      const kind: BloomKind = i % 5 === 4 ? "bud" : i % 2 === 0 ? "large" : "medium";
      const p: [number, number, number] = [nx * r, domeY + ny * r, nz * r];
      return {
        p,
        // Gốc cọng toả nhẹ quanh tâm miệng bình để các cọng không chụm hết vào một điểm
        stemFrom: [p[0] * 0.22, 0.83, p[2] * 0.22] as [number, number, number],
        rot: orientTo(nx, ny + 0.35, nz), // hơi ngửa lên trời cho tự nhiên
        c: BLOOM_COLORS[Math.floor(rnd() * BLOOM_COLORS.length)],
        s: kind === "bud" ? 0.045 : 0.062 + rnd() * 0.03,
        kind,
      };
    });

    // Lá mọc từ NGAY TRÊN miệng bình (0,81 m) rồi xoè ra và rủ qua vành bình.
    // Trước đây gốc lá đặt ở y 0,70–0,80, tức nằm trong lòng bình, nên bản lá đâm xuyên thành bình.
    const leaves = Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.28;
      const droop = -0.25 - rnd() * 0.65; // âm = chúc xuống
      const r = 0.24 + rnd() * 0.08;
      return {
        p: [Math.cos(a) * r, 0.88 + rnd() * 0.07, Math.sin(a) * r] as [number, number, number],
        rot: orientTo(Math.cos(a), droop, Math.sin(a)),
        s: 0.085 + rnd() * 0.04,
        c: LEAF_COLORS[Math.floor(rnd() * LEAF_COLORS.length)],
      };
    });

    // Nụ trắng li ti xen giữa, nhô cao hơn khối hoa
    const buds = Array.from({ length: 12 }, (_, i) => {
      const { nx, ny, nz } = onDome((i + 0.5) / 12, i + 7, 1.1, 0.9);
      const r = domeR * (1.08 + rnd() * 0.22);
      return {
        p: [nx * r, domeY + ny * r, nz * r] as [number, number, number],
        s: 0.013 + rnd() * 0.009,
      };
    });

    return { blooms, leaves, buds };
  }, []);

  return (
    <group position={position}>
      {/* Bình đồng */}
      <mesh receiveShadow>
        <latheGeometry args={[vaseProfile, 32]} />
        <meshStandardMaterial color="#c8a442" roughness={0.28} metalness={0.75} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <torusGeometry args={[0.345, 0.016, 8, 28]} />
        <meshStandardMaterial color="#9c7c2a" roughness={0.35} metalness={0.7} />
      </mesh>
      {/* Gờ miệng bình */}
      <mesh position={[0, 0.805, 0]}>
        <torusGeometry args={[0.382, 0.014, 8, 32]} />
        <meshStandardMaterial color="#9c7c2a" roughness={0.3} metalness={0.75} />
      </mesh>

      {/* Mút cắm hoa trong miệng bình */}
      <mesh position={[0, 0.775, 0]}>
        <cylinderGeometry args={[0.3, 0.28, 0.06, 22]} />
        <meshStandardMaterial color="#2f4a2a" roughness={1} />
      </mesh>

      {/* Mỗi bông một cọng riêng, mọc từ gốc cắm lên tới đúng bông đó — trước đây hoa "bay" lơ
          lửng thành một khối, không có gì nối xuống bình. */}
      {blooms.map((b, i) => (
        <Stem key={`s${i}`} from={b.stemFrom} to={b.p} />
      ))}

      {leaves.map((l, i) => (
        <Leaf key={`l${i}`} position={l.p} rotation={l.rot} size={l.s} color={l.c} />
      ))}

      {blooms.map((b, i) => (
        <Bloom key={`b${i}`} position={b.p} rotation={b.rot} color={b.c} size={b.s} kind={b.kind} />
      ))}

      {buds.map((b, i) => (
        <mesh key={`u${i}`} position={b.p}>
          <sphereGeometry args={[b.s, 5, 4]} />
          <meshStandardMaterial color="#f3efe2" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Ghế dự thính: khung sắt đen, nệm XANH, có bàn viết gập bên phải — loại ghế xếp thành hàng dài sát
 * cả hai tường trong model 3D tham chiếu.
 */
export function ObserverChair({
  position,
  rotationY,
}: {
  position: [number, number, number];
  rotationY: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[0.46, 0.06, 0.44]} />
        <meshStandardMaterial color={PALETTE.observerSeat} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.72, 0.2]} rotation={[-0.12, 0, 0]}>
        <boxGeometry args={[0.44, 0.44, 0.06]} />
        <meshStandardMaterial color={PALETTE.observerSeat} roughness={0.85} />
      </mesh>
      {/* Khung chân: mỗi bên gộp thành MỘT tấm mỏng thay vì 3 thanh rời — ở cỡ nhìn thực tế
          không phân biệt được, mà tiết kiệm được hơn trăm mesh cho cả hai hàng ghế. */}
      {([-0.2, 0.2] as const).map((lx) => (
        <mesh key={lx} position={[lx, 0.24, 0.01]}>
          <boxGeometry args={[0.025, 0.46, 0.4]} />
          <meshStandardMaterial color={PALETTE.observerFrame} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}
      {/* Bàn viết gập */}
      <mesh position={[0.32, 0.62, -0.06]} rotation={[0, 0.12, 0]}>
        <boxGeometry args={[0.3, 0.025, 0.32]} />
        <meshStandardMaterial color="#1f2125" roughness={0.7} />
      </mesh>
      <mesh position={[0.24, 0.53, -0.06]}>
        <boxGeometry args={[0.04, 0.2, 0.04]} />
        <meshStandardMaterial color={PALETTE.observerFrame} roughness={0.5} metalness={0.4} />
      </mesh>
    </group>
  );
}

/** Một hàng ghế dự thính kê dọc tường. */
export function ObserverRow({
  x,
  zStart,
  count,
  rotationY,
  pitch = 0.56,
}: {
  x: number;
  zStart: number;
  count: number;
  rotationY: number;
  pitch?: number;
}) {
  return (
    <group>
      {Array.from({ length: count }, (_, i) => (
        <ObserverChair key={i} position={[x, 0, zStart + i * pitch]} rotationY={rotationY} />
      ))}
    </group>
  );
}

/** Dùng cho các khối phụ không cần chi tiết (hộp kỹ thuật, loa...). */
export function SimpleBox({
  position,
  size,
  color,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
}) {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.7} />
    </mesh>
  );
}
