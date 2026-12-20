import { useMemo } from "react";
import * as THREE from "three";

import { Corridor } from "./arrival/Corridor";
import { SwingLeaf } from "./arrival/entrance";
import { useLiveClockTexture } from "./clockFace";
import { AC_UNITS_Z, PALETTE, PHOTO_FRAMES_PER_WALL, ROOM } from "./roomSpec";

/**
 * Vỏ phòng A1: sàn gạch, 4 bức tường (trắng phía trên + ốp gỗ phía dưới), trần giật cấp có đèn hắt,
 * máy lạnh âm trần, màn hình lớn + tủ vàng ở đầu phòng, cửa ra vào + mặt trống đồng + đồng hồ ở cuối
 * phòng, tủ gỗ cao hai góc, bàn máy tính điều khiển và các khung ảnh treo tường.
 *
 * Bố cục bám model 3D tham chiếu (`PhongHopA1/1-4.jpg`), màu sắc bám ảnh chụp thật của phòng.
 * Mọi thứ dựng bằng hình khối cơ bản, KHÔNG dùng file model ngoài — đổi số đo trong roomSpec.ts là
 * cảnh tự dựng lại, và repo không phải gánh thêm asset nhị phân nào.
 */

const HALF_W = ROOM.width / 2;
const HALF_L = ROOM.length / 2;
/** Tâm bộ cửa chính 4 cánh ở tường cuối phòng. */
export const MAIN_DOOR_X = 1.72;

/** Vân gạch nền vẽ bằng canvas lúc chạy — đỡ phải kèm file ảnh texture vào repo. */
function useFloorTexture() {
  return useMemo(() => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = PALETTE.floorTile;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
    ctx.strokeStyle = PALETTE.floorGrout;
    ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(ROOM.width / 0.6, ROOM.length / 0.6);
    texture.anisotropy = 8;
    return texture;
  }, []);
}

/**
 * Mặt trống đồng Đông Sơn, vẽ bằng canvas theo đúng bố cục cổ vật: ngôi sao 14 cánh ở tâm, rồi các
 * vành hoa văn đồng tâm — vành chấm tròn, vành răng cưa, vành chim Lạc bay ngược chiều kim đồng hồ,
 * vành vòng tròn tiếp tuyến, và vành chấm ngoài cùng.
 *
 * Vẽ ở 1024px vì hoa văn rất nhỏ; để 512px thì các vành chim và răng cưa nhoè thành vệt.
 */
function useBronzeDrumTexture() {
  return useMemo(() => {
    const size = 1024;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const c = size / 2;
    const R = c - 8;

    // Nền đồng: sáng ở tâm, trầm dần ra rìa
    const grad = ctx.createRadialGradient(c, c * 0.85, R * 0.05, c, c, R);
    grad.addColorStop(0, "#f2d678");
    grad.addColorStop(0.55, "#d9b347");
    grad.addColorStop(1, "#a9842a");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fill();

    const dark = "rgba(92,66,14,0.85)";
    const mid = "rgba(120,88,20,0.6)";

    const ring = (r: number, w = 2, color = dark) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    /** Lặp một hoạ tiết quanh một vành, mỗi lần xoay theo phương tiếp tuyến. */
    const around = (r: number, count: number, draw: (s: number) => void, scale = 1) => {
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2;
        ctx.save();
        ctx.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
        ctx.rotate(a + Math.PI / 2);
        draw(scale);
        ctx.restore();
      }
    };

    // --- Ngôi sao 14 cánh ở tâm
    const starR = R * 0.145;
    ctx.fillStyle = "#6b4d12";
    ctx.beginPath();
    for (let i = 0; i < 28; i += 1) {
      const a = (i / 28) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 === 0 ? starR : starR * 0.36;
      const x = c + Math.cos(a) * rr;
      const y = c + Math.sin(a) * rr;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ring(starR * 1.12, 2);

    // --- Vành 1: răng cưa (tam giác) chĩa ra ngoài
    ring(R * 0.2, 2);
    around(
      R * 0.225,
      36,
      () => {
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(-6, 7);
        ctx.lineTo(6, 7);
        ctx.lineTo(0, -8);
        ctx.closePath();
        ctx.fill();
      },
    );
    ring(R * 0.255, 2);

    // --- Vành 2: chấm tròn nhỏ
    around(R * 0.285, 52, () => {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    });
    ring(R * 0.315, 2);

    // --- Vành 3: CHIM LẠC bay ngược chiều kim đồng hồ
    const bird = () => {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-26, 6); // đuôi
      ctx.lineTo(-6, 2);
      ctx.lineTo(10, -2); // thân
      ctx.lineTo(26, -4); // cổ
      ctx.lineTo(34, -9); // mỏ
      ctx.lineTo(26, -1);
      ctx.lineTo(10, 5);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      // cánh dựng
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.lineTo(-6, -20);
      ctx.lineTo(10, -16);
      ctx.closePath();
      ctx.fill();
      // chân
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-2, 8);
      ctx.lineTo(-6, 18);
      ctx.moveTo(6, 7);
      ctx.lineTo(4, 17);
      ctx.stroke();
    };
    around(R * 0.4, 14, bird);
    ring(R * 0.49, 2);

    // --- Vành 4: vòng tròn tiếp tuyến (hai vòng nhỏ nối nhau)
    around(R * 0.545, 40, () => {
      ctx.strokeStyle = mid;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -7, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 7, 7, 0, Math.PI * 2);
      ctx.stroke();
    });
    ring(R * 0.6, 2);

    // --- Vành 5: răng cưa lớn hướng vào trong
    around(R * 0.645, 48, () => {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(6, -8);
      ctx.lineTo(0, 9);
      ctx.closePath();
      ctx.fill();
    });
    ring(R * 0.69, 2);

    // --- Vành 6: chim Lạc vành ngoài, bé hơn và nhiều hơn
    around(R * 0.775, 18, () => {
      ctx.save();
      ctx.scale(0.72, 0.72);
      bird();
      ctx.restore();
    });
    ring(R * 0.86, 3);

    // --- Vành ngoài: chấm + vạch chia
    around(R * 0.9, 72, () => {
      ctx.fillStyle = mid;
      ctx.fillRect(-1.5, -6, 3, 12);
    });
    ring(R * 0.94, 2);
    around(R * 0.965, 90, () => {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ring(R - 2, 4);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, []);
}

/**
 * Vân gỗ DỌC cho cánh cửa. Không có vân thì cánh cửa chỉ là một mảng màu phẳng, nhìn từ xa không
 * khác gì mảng tường ốp gỗ — đây là lý do chính khiến bộ cửa trước đó "chìm" vào tường.
 */
function useDoorWoodTexture() {
  return useMemo(() => {
    const w = 128;
    const h = 512;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#74492e";
    ctx.fillRect(0, 0, w, h);

    // Thớ gỗ: vệt dọc nhạt, uốn nhẹ. Để tương phản cao thì cánh cửa trông loang lổ chứ không ra gỗ.
    for (let i = 0; i < 70; i += 1) {
      const x = Math.random() * w;
      const shade = 0.04 + Math.random() * 0.12;
      ctx.strokeStyle =
        Math.random() > 0.45 ? `rgba(206,174,140,${shade})` : `rgba(52,32,19,${shade})`;
      ctx.lineWidth = 1 + Math.random() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      for (let y = 0; y <= h; y += 32) {
        ctx.lineTo(x + Math.sin((y / h) * Math.PI * 2 + i) * 3.5, y);
      }
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }, []);
}

/** Đồng hồ treo tường (vỏ + mặt kính). */
function WallClock({ position }: { position: [number, number, number] }) {
  const face = useLiveClockTexture();
  return (
    <group position={position} rotation={[0, Math.PI, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.17, 0.17, 0.06, 28]} />
        <meshStandardMaterial color="#2b2d31" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, 0.032]}>
        <circleGeometry args={[0.152, 32]} />
        <meshStandardMaterial
          map={face ?? undefined}
          color={face ? "#ffffff" : "#f7f7f5"}
          roughness={0.45}
        />
      </mesh>
    </group>
  );
}

/** Một mảng tường đặc: trắng phía trên + ốp gỗ phía dưới + chỉ gỗ chạy ngang trên cùng phần ốp. */
function WallBand({ x, width }: { x: number; width: number }) {
  if (width <= 0.001) return null;
  const upperHeight = ROOM.height - ROOM.wainscotHeight;
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, ROOM.wainscotHeight + upperHeight / 2, 0]} receiveShadow>
        <planeGeometry args={[width, upperHeight]} />
        <meshStandardMaterial color={PALETTE.wall} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, ROOM.wainscotHeight / 2, 0.01]} receiveShadow>
        <planeGeometry args={[width, ROOM.wainscotHeight]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.45} metalness={0.05} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, ROOM.wainscotHeight, 0.03]}>
        <boxGeometry args={[width, ROOM.wainscotCapHeight, 0.06]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.35} />
      </mesh>
    </group>
  );
}

/**
 * Một bức tường, có thể CHỪA SẴN Ô TRỐNG cho cửa.
 *
 * Phải khoét thật chứ không thể chỉ dán cửa lên mặt tường: tường là mặt phẳng đặc, đặt cửa lùi ra
 * sau nó thì bị chính bức tường che mất, nên trước đây cửa buộc phải nhô hẳn ra phía phòng. Khoét
 * rồi thì cửa lùi vào trong hốc được, nhìn mới ra cửa âm tường.
 *
 * `opening.center` tính theo trục NGANG NỘI BỘ của tường (sau khi đã xoay), không phải toạ độ phòng.
 */
function Wall({
  width,
  position,
  rotationY = 0,
  opening,
}: {
  width: number;
  position: [number, number, number];
  rotationY?: number;
  opening?: { center: number; width: number; height: number };
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {!opening ? (
        <WallBand x={0} width={width} />
      ) : (
        <>
          {/* Hai mảng tường hai bên ô cửa */}
          {(() => {
            const leftEdge = -width / 2;
            const rightEdge = width / 2;
            const oL = opening.center - opening.width / 2;
            const oR = opening.center + opening.width / 2;
            return (
              <>
                <WallBand x={(leftEdge + oL) / 2} width={oL - leftEdge} />
                <WallBand x={(oR + rightEdge) / 2} width={rightEdge - oR} />
              </>
            );
          })()}
          {/* Mảng tường phía trên ô cửa */}
          <mesh
            position={[opening.center, (opening.height + ROOM.height) / 2, 0]}
            receiveShadow
          >
            <planeGeometry args={[opening.width, ROOM.height - opening.height]} />
            <meshStandardMaterial color={PALETTE.wall} roughness={0.95} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** Màu "ảnh" trong khung — một tông nâu đất duy nhất cho cả dãy, nhìn gọn hơn là mỗi khung một màu. */
const PHOTO_TONE = "#ae6d51";

/** Dãy khung ảnh treo dọc 2 tường dài — ảnh hoạt động của trường, treo kín cả hai bên. */
function PhotoWall({ side }: { side: -1 | 1 }) {
  const frames = useMemo(() => {
    const usable = ROOM.length - 3.2;
    const spacing = usable / PHOTO_FRAMES_PER_WALL;
    return Array.from({ length: PHOTO_FRAMES_PER_WALL }, (_, i) => ({
      z: -ROOM.length / 2 + 1.9 + i * spacing + spacing / 2,
      w: i % 3 === 1 ? 1.02 : 0.88,
      h: i % 3 === 1 ? 0.72 : 0.64,
    }));
  }, []);

  return (
    <group>
      {frames.map((f, i) => (
        <group key={i} position={[side * (HALF_W - 0.05), 2.08, f.z]} rotation={[0, (side * -Math.PI) / 2, 0]}>
          <mesh>
            <boxGeometry args={[f.w, f.h, 0.035]} />
            <meshStandardMaterial color="#f7f5f1" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0, 0.021]}>
            <planeGeometry args={[f.w - 0.07, f.h - 0.07]} />
            <meshStandardMaterial color="#2f3136" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0, 0.023]}>
            <planeGeometry args={[f.w - 0.1, f.h - 0.1]} />
            <meshStandardMaterial color={PHOTO_TONE} roughness={0.75} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * KHỐI TỦ LIỀN TƯỜNG ở đầu phòng.
 *
 * Trong ảnh thật, 5 khoang không đứng rời nhau mà đều là HỐC KHOÉT trong một khối tủ gỗ nâu chạy
 * hết bề ngang tường. Nên ở đây dựng một bộ khung liền khối (bệ dưới + diềm trên + các trụ đứng xen
 * giữa các hốc), rồi nhét nội dung vào từng hốc.
 *
 * Không dùng phép trừ khối (CSG) — chỉ cần xếp các thanh khung quanh hốc là ra đúng hình, nhẹ hơn
 * nhiều và không phải kéo thêm thư viện.
 */

/** Bề ngang khối tủ và các kích thước dựng khung. */
const UNIT = {
  /** Chạy SUỐT bề ngang phòng, hai đầu áp sát hai tường bên. */
  width: ROOM.width,
  depth: 0.45,
  plinthH: 0.35,
  openH: 2.1,
  corniceH: 0.33,
  pilaster: 0.16,
};
const UNIT_TOP = UNIT.plinthH + UNIT.openH + UNIT.corniceH; // 2.78 m

/** Mặt trước khối tủ đầu phòng (cũng là mặt phẳng treo màn hình). */
export const FRONT_UNIT_Z = -ROOM.length / 2 + UNIT.depth;

/** 5 hốc, tính tuần tự từ mép trái khối tủ, xen giữa là các trụ đứng cùng bề rộng. */
const NICHES = (() => {
  // Cộng với 6 trụ 0,16 m phải vừa đúng UNIT.width, và đối xứng qua tâm để màn hình nằm chính giữa.
  const widths = [0.95, 1.07, 3.2, 1.07, 0.95];
  const out: { center: number; width: number }[] = [];
  let cursor = -UNIT.width / 2;
  for (const w of widths) {
    cursor += UNIT.pilaster;
    out.push({ center: cursor + w / 2, width: w });
    cursor += w;
  }
  return out;
})();

/** Chỗ ngồi của người trực kỹ thuật, trước hốc làm việc — nơi khác cần toạ độ này để căn đồ đạc. */
export const TECH_CHAIR = {
  x: NICHES[3].center,
  z: -ROOM.length / 2 + UNIT.depth + 0.34,
};

/** Hốc tủ kính: nền sẫm + mặt kính + các tấm kệ. */
function CabinetNiche({ x, width, z }: { x: number; width: number; z: number }) {
  return (
    <group position={[x, UNIT.plinthH + UNIT.openH / 2, z]}>
      <mesh position={[0, 0, 0.19]}>
        <planeGeometry args={[width - 0.06, UNIT.openH - 0.06]} />
        <meshStandardMaterial
          color={PALETTE.glass}
          roughness={0.12}
          metalness={0.25}
          transparent
          opacity={0.32}
        />
      </mesh>
      {[-0.8, -0.3, 0.2, 0.7].map((dy) => (
        <mesh key={dy} position={[0, dy, 0.06]}>
          <boxGeometry args={[width - 0.1, 0.03, 0.26]} />
          <meshStandardMaterial color={PALETTE.cabinetGold} roughness={0.5} />
        </mesh>
      ))}
      {/* Vài kỷ niệm chương đặt trên kệ cho hốc đỡ trống */}
      {[-0.8, 0.2].map((dy, i) => (
        <mesh key={dy} position={[i ? 0.2 : -0.18, dy + 0.11, 0.06]}>
          <cylinderGeometry args={[0.05, 0.07, 0.17, 12]} />
          <meshStandardMaterial color="#c8a442" roughness={0.35} metalness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** Hốc dán bảng nội quy / thông báo. */
function NoticeNiche({ x, width, z }: { x: number; width: number; z: number }) {
  const rows = [
    { y: 0.42, w: 0.66, c: "#c0392b" },
    { y: 0.26, w: 0.72, c: "#2c6fb5" },
    { y: 0.1, w: 0.7, c: "#2f8f4f" },
    { y: -0.06, w: 0.74, c: "#d08a1e" },
    { y: -0.22, w: 0.62, c: "#6b5bb5" },
    { y: -0.38, w: 0.7, c: "#4a5568" },
  ];
  return (
    <group position={[x, UNIT.plinthH + UNIT.openH / 2 + 0.1, z + 0.04]}>
      <mesh>
        <boxGeometry args={[width - 0.14, 1.3, 0.05]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, 0.03]}>
        <planeGeometry args={[width - 0.24, 1.18]} />
        <meshStandardMaterial color="#f0e2b8" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.52, 0.035]}>
        <planeGeometry args={[width - 0.34, 0.1]} />
        <meshStandardMaterial color="#9b1c17" roughness={0.8} />
      </mesh>
      {rows.map((r) => (
        <mesh key={r.y} position={[0, r.y, 0.035]}>
          <planeGeometry args={[r.w, 0.08]} />
          <meshStandardMaterial color={r.c} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

/** Mặt màn hình LED (hốc giữa) quy ra toạ độ phòng — Room3DView dán lưới người dự lên đây. Cùng phép tính vị trí
 *  với ScreenNiche + FrontWallUnit bên dưới (khối tủ ở z = −HALF_L + depth/2, mặt trong hốc −0,04, màn đẩy ra +0,25,
 *  mặt kính +0,05; thêm 4 mm cho khỏi đè hình). */
export const A1_SCREEN = (() => {
  const w = NICHES[2].width - 0.22;
  return {
    center: [NICHES[2].center, UNIT.plinthH + UNIT.openH / 2 + 0.16, -HALF_L + UNIT.depth / 2 - 0.04 + 0.25 + 0.054] as [
      number,
      number,
      number,
    ],
    rotationY: 0,
    width: w,
    height: w * 0.58,
  };
})();

/** Màn hình LED lớn, lắp trong hốc giữa. */
function ScreenNiche({ x, width, z }: { x: number; width: number; z: number }) {
  const w = width - 0.22;
  const h = w * 0.58;
  // Đẩy hẳn ra NGOÀI mặt tủ (mặt trước tủ ở +UNIT.depth/2 = 0,225): trước đây màn hình nằm thụt
  // sâu 0,2 m trong hốc nên nhìn như dán bẹt vào tường.
  return (
    <group position={[x, UNIT.plinthH + UNIT.openH / 2 + 0.16, z + 0.25]}>
      <mesh>
        <boxGeometry args={[w + 0.14, h + 0.14, 0.08]} />
        <meshStandardMaterial color={PALETTE.screenFrame} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0, 0.05]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial
          color={PALETTE.screenOff}
          roughness={0.25}
          emissive="#0f1b2e"
          emissiveIntensity={0.5}
        />
      </mesh>
    </group>
  );
}

/**
 * Hốc làm việc của bên kỹ thuật: mặt bàn ÂM HẲN trong hốc tủ (trước đây là một khối bàn rời kê
 * trước tủ, nhìn như cục lồi ra). Trên bàn có màn hình điều khiển và laptop mở.
 */
function WorkNiche({ x, width, z }: { x: number; width: number; z: number }) {
  const w = width - 0.06;
  return (
    <group position={[x, 0, z]}>
      {/* Mặt bàn + hộc tủ bên dưới, lọt gọn trong lòng hốc */}
      <mesh position={[0, 0.75, 0.03]} receiveShadow>
        <boxGeometry args={[w, 0.05, 0.46]} />
        <meshStandardMaterial color={PALETTE.woodLight} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.5, 0.0]}>
        <boxGeometry args={[w - 0.06, 0.45, 0.38]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.5, 0.19]}>
        <boxGeometry args={[w - 0.2, 0.3, 0.02]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.55} />
      </mesh>

      {/* Màn hình điều khiển — đặt lùi ra phía trước mặt bàn, không dí sát mặt trong hốc nữa
          (trước đây ở z = -0,10 nên cạnh màn hình khi xoay bị cắm vào hậu tủ). */}
      <group position={[-0.17, 0, -0.02]} rotation={[0, 0.12, 0]}>
        <mesh position={[0, 0.81, 0]}>
          <boxGeometry args={[0.17, 0.02, 0.12]} />
          <meshStandardMaterial color="#2b2d31" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.88, 0]}>
          <boxGeometry args={[0.04, 0.14, 0.04]} />
          <meshStandardMaterial color="#2b2d31" roughness={0.6} />
        </mesh>
        <mesh position={[0, 1.08, 0.01]} rotation={[-0.09, 0, 0]}>
          <boxGeometry args={[0.5, 0.31, 0.022]} />
          <meshStandardMaterial color="#17191e" roughness={0.3} emissive="#1b3c5e" emissiveIntensity={0.55} />
        </mesh>
      </group>

      {/* Laptop mở — thân và màn hình nằm CHUNG một group, màn hình bản lề đúng ở cạnh sau của thân.
          Trước đây hai phần đặt ở hai toạ độ khác nhau nên nhìn như bị tách rời/bẻ gãy. */}
      <group position={[0.26, 0.79, 0.07]} rotation={[0, -0.2, 0]}>
        <mesh>
          <boxGeometry args={[0.32, 0.016, 0.23]} />
          <meshStandardMaterial color="#5b6066" roughness={0.45} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.009, 0.015]}>
          <boxGeometry args={[0.26, 0.002, 0.14]} />
          <meshStandardMaterial color="#3c4046" roughness={0.7} />
        </mesh>
        {/* bản lề ở cạnh sau thân máy, nắp ngả ra sau */}
        <group position={[0, 0.008, -0.113]} rotation={[-0.32, 0, 0]}>
          <mesh position={[0, 0.105, -0.007]}>
            <boxGeometry args={[0.32, 0.21, 0.012]} />
            <meshStandardMaterial color="#5b6066" roughness={0.45} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.105, 0.001]}>
            <planeGeometry args={[0.29, 0.18]} />
            <meshStandardMaterial color="#17191e" roughness={0.3} emissive="#15314d" emissiveIntensity={0.55} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/** Khung tủ liền tường + nội dung từng hốc. */
function FrontWallUnit() {
  const z = -HALF_L + UNIT.depth / 2; // tâm khối tủ theo chiều sâu
  const front = UNIT.depth / 2; // mặt trước khối tủ, tính từ tâm
  const nicheZ = -0.04; // mặt trong hốc, thụt sau mặt trước

  return (
    <group position={[0, 0, z]}>
      {/* Hậu tủ: tấm sẫm liền mạch sau tất cả các hốc */}
      <mesh position={[0, UNIT.plinthH + UNIT.openH / 2, -front + 0.03]}>
        <boxGeometry args={[UNIT.width, UNIT.openH, 0.04]} />
        <meshStandardMaterial color="#3a1c10" roughness={0.75} />
      </mesh>

      {/* Bệ dưới + diềm trên chạy suốt bề ngang */}
      <mesh position={[0, UNIT.plinthH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[UNIT.width, UNIT.plinthH, UNIT.depth]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.5} />
      </mesh>
      <mesh position={[0, UNIT_TOP - UNIT.corniceH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[UNIT.width, UNIT.corniceH, UNIT.depth]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.5} />
      </mesh>
      {/* Chỉ gỗ nhô ra ở đỉnh */}
      <mesh position={[0, UNIT_TOP + 0.04, 0.03]}>
        <boxGeometry args={[UNIT.width + 0.12, 0.08, UNIT.depth + 0.06]} />
        <meshStandardMaterial color={PALETTE.woodLight} roughness={0.45} />
      </mesh>

      {/* 6 trụ đứng xen giữa các hốc */}
      {Array.from({ length: NICHES.length + 1 }, (_, i) => {
        const px =
          i === 0
            ? -UNIT.width / 2 + UNIT.pilaster / 2
            : NICHES[i - 1].center + NICHES[i - 1].width / 2 + UNIT.pilaster / 2;
        return (
          <mesh key={i} position={[px, UNIT.plinthH + UNIT.openH / 2, 0]} receiveShadow>
            <boxGeometry args={[UNIT.pilaster, UNIT.openH, UNIT.depth]} />
            <meshStandardMaterial color={PALETTE.woodLight} roughness={0.5} />
          </mesh>
        );
      })}

      <CabinetNiche x={NICHES[0].center} width={NICHES[0].width} z={nicheZ} />
      <NoticeNiche x={NICHES[1].center} width={NICHES[1].width} z={nicheZ} />
      <ScreenNiche x={NICHES[2].center} width={NICHES[2].width} z={nicheZ} />
      <WorkNiche x={NICHES[3].center} width={NICHES[3].width} z={nicheZ} />
      <CabinetNiche x={NICHES[4].center} width={NICHES[4].width} z={nicheZ} />

      {/* Ghế của người trực kỹ thuật, đứng TRƯỚC hốc và quay MẶT VÀO bàn (-Z nội bộ ⇒ góc 0).
          Trước đây để 180° nên ghế quay lưng vào bàn, ngồi hướng ra giữa phòng. */}
      <PlainWoodChair position={[TECH_CHAIR.x, 0, TECH_CHAIR.z - (-ROOM.length / 2 + UNIT.depth / 2)]} rotationY={0} />
    </group>
  );
}

/** Ghế gỗ đơn giản cho khu kỹ thuật (ghế quanh bàn họp nằm ở Furniture.tsx). */
function PlainWoodChair({ position, rotationY }: { position: [number, number, number]; rotationY: number }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {([
        [-0.17, -0.16],
        [0.17, -0.16],
        [-0.17, 0.16],
        [0.17, 0.16],
      ] as const).map(([lx, lz], i) => (
        <mesh key={i} position={[lx, 0.21, lz]}>
          <boxGeometry args={[0.04, 0.42, 0.04]} />
          <meshStandardMaterial color={PALETTE.chairWood} roughness={0.5} />
        </mesh>
      ))}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[0.42, 0.04, 0.4]} />
        <meshStandardMaterial color={PALETTE.chairWood} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.69, 0.18]}>
        <boxGeometry args={[0.42, 0.46, 0.04]} />
        <meshStandardMaterial color={PALETTE.chairWood} roughness={0.5} />
      </mesh>
    </group>
  );
}

/** Panô chìm có nẹp nổi chạy quanh — phần tạo khối cho cánh cửa. */
function DoorPanel({
  y,
  width,
  height,
  grain,
}: {
  y: number;
  width: number;
  height: number;
  grain: THREE.Texture | null;
}) {
  const bead = 0.035; // bề dày chỉ nẹp
  return (
    <group position={[0, y, 0]}>
      {/* Lòng panô thụt vào, tối hơn mặt cánh */}
      <mesh position={[0, 0, 0.038]}>
        <boxGeometry args={[width, height, 0.012]} />
        {/* Có map thì màu phải để trắng/xám: three NHÂN texture với color, để màu gỗ nữa là ra đen. */}
        <meshStandardMaterial map={grain ?? undefined} color={grain ? "#b4b4b4" : "#4a1b0e"} roughness={0.6} />
      </mesh>
      {/* 4 thanh nẹp nổi quanh panô: cạnh trên/dưới sáng hơn, hai bên tối hơn cho ra khối */}
      {[
        { p: [0, height / 2 + bead / 2, 0.055], s: [width + bead * 2, bead, 0.03], c: "#8d5c3a" },
        { p: [0, -height / 2 - bead / 2, 0.055], s: [width + bead * 2, bead, 0.03], c: "#55351f" },
        { p: [-width / 2 - bead / 2, 0, 0.055], s: [bead, height, 0.03], c: "#7d5030" },
        { p: [width / 2 + bead / 2, 0, 0.055], s: [bead, height, 0.03], c: "#55351f" },
      ].map((b, i) => (
        <mesh key={i} position={b.p as [number, number, number]}>
          <boxGeometry args={b.s as [number, number, number]} />
          <meshStandardMaterial color={b.c} roughness={0.45} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Một cánh cửa gỗ: mặt cánh vân gỗ dọc + 2 panô chìm có nẹp nổi + thanh ngang giữa + bản lề.
 * Đủ chi tiết để nhìn ra ngay là cái cửa chứ không phải mảng tường.
 */
function DoorLeaf({
  position,
  width = 1,
  height = 2.1,
  grain,
  hingeSide = 0,
}: {
  position: [number, number, number];
  width?: number;
  height?: number;
  grain: THREE.Texture | null;
  /** -1 = bản lề bên trái, 1 = bên phải, 0 = không vẽ bản lề. */
  hingeSide?: -1 | 0 | 1;
}) {
  const panelW = width - 0.2;
  return (
    <group position={position}>
      {/* Mặt cánh */}
      <mesh position={[0, height / 2, 0]} receiveShadow>
        <boxGeometry args={[width, height, 0.08]} />
        <meshStandardMaterial
          map={grain ?? undefined}
          color={grain ? "#ffffff" : PALETTE.woodDark}
          roughness={0.45}
        />
      </mesh>

      <DoorPanel y={height * 0.69} width={panelW} height={height * 0.4} grain={grain} />
      <DoorPanel y={height * 0.27} width={panelW} height={height * 0.3} grain={grain} />

      {/* Thanh ngang giữa (đố ngang) */}
      <mesh position={[0, height * 0.475, 0.045]}>
        <boxGeometry args={[width, height * 0.055, 0.02]} />
        <meshStandardMaterial color="#865736" roughness={0.5} />
      </mesh>

      {/* Bản lề đồng */}
      {hingeSide !== 0 &&
        [height * 0.18, height * 0.5, height * 0.84].map((hy) => (
          <mesh key={hy} position={[hingeSide * (width / 2 - 0.015), hy, 0.042]}>
            <boxGeometry args={[0.05, 0.11, 0.015]} />
            <meshStandardMaterial color="#b99a55" roughness={0.4} metalness={0.7} />
          </mesh>
        ))}
    </group>
  );
}

/** Tay nắm đồng dọc + đế khoá, toạ độ X tính trong hệ của cánh cửa. */
function DoorHandle({ x }: { x: number }) {
  return (
    <group>
      <mesh position={[x, 1.05, 0.075]}>
        <cylinderGeometry args={[0.019, 0.019, 0.26, 12]} />
        <meshStandardMaterial color="#c9a95f" roughness={0.3} metalness={0.8} />
      </mesh>
      {[0.93, 1.17].map((hy) => (
        <mesh key={hy} position={[x, hy, 0.055]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.05, 10]} />
          <meshStandardMaterial color="#c9a95f" roughness={0.3} metalness={0.8} />
        </mesh>
      ))}
      <mesh position={[x, 0.86, 0.05]}>
        <boxGeometry args={[0.05, 0.08, 0.012]} />
        <meshStandardMaterial color="#c9a95f" roughness={0.35} metalness={0.75} />
      </mesh>
    </group>
  );
}

/**
 * Bộ cửa gỗ nhiều cánh, dựng hoàn toàn trong HỆ TOẠ ĐỘ NỘI BỘ với mặt cửa quay về +Z. Nhờ vậy đặt
 * lên tường nào cũng được: chỉ cần truyền vị trí và góc xoay (tường cuối phòng xoay 180°, tường đầu
 * phòng để nguyên), khỏi phải đảo dấu từng chi tiết theo tay.
 *
 * Thứ tự theo chiều sâu, từ trong phòng ra tường: khuôn (+0,06) → tay nắm (+0,075) → cánh (0) →
 * tấm hậu (−0,045). Trước đây khối khuôn vô tình nằm TRƯỚC cánh cửa và che kín mọi hoạ tiết.
 */
function PanelDoor({
  position,
  rotationY = 0,
  leaves = 4,
  leafWidth = 0.82,
  height = 2.32,
  casing = 0.18,
  recess = 0,
  swingMiddle = false,
}: {
  position: [number, number, number];
  rotationY?: number;
  leaves?: number;
  leafWidth?: number;
  height?: number;
  /** Bề dày khuôn bao — cửa 1 cánh cần khuôn mảnh hơn cửa 4 cánh cho cân. */
  casing?: number;
  /** >0 = cửa ÂM vào tường: cánh lùi vào bấy nhiêu mét, quanh ô cửa dựng thêm má cửa (hèm tường).
   *  Chỉ dùng được khi bức tường tương ứng đã chừa sẵn ô trống. */
  recess?: number;
  /** Hai cánh GIỮA mở vào phòng khi có người đi qua (cửa chính). Tường phía sau phải chừa sẵn ô
   *  trống đúng bề ngang hai cánh đó; phía sau dựng thêm đoạn hành lang. */
  swingMiddle?: boolean;
}) {
  const grain = useDoorWoodTexture();
  const totalWidth = leafWidth * leaves;
  const offsets = Array.from({ length: leaves }, (_, i) => (i - (leaves - 1) / 2) * leafWidth);
  // Cánh ngoài cùng gắn bản lề, các cánh giữa thì không
  const hingeOf = (i: number): -1 | 0 | 1 => (i === 0 ? -1 : i === leaves - 1 ? 1 : 0);
  // Tay nắm: cửa 1 cánh thì nắm ở mép mở, nhiều cánh thì ở 2 cánh giữa
  const handleAt =
    leaves === 1
      ? [{ x: offsets[0] + leafWidth / 2 - 0.12 }]
      : [
          { x: offsets[Math.floor(leaves / 2) - 1] + 0.3 },
          { x: offsets[Math.floor(leaves / 2)] - 0.3 },
        ];

  return (
    <group position={position} rotation={[0, rotationY, 0]} userData={swingMiddle ? { noNav: true } : undefined}>
      {/* Má cửa (hèm tường) lót quanh ô trống, chạy từ mặt tường lùi vào tới mặt cánh */}
      {recess > 0 && (
        <group>
          {([-1, 1] as const).map((sx) => (
            <mesh key={sx} position={[sx * (totalWidth / 2 + 0.02), height / 2, -recess / 2]} receiveShadow>
              <boxGeometry args={[0.04, height, recess]} />
              <meshStandardMaterial color={PALETTE.wall} roughness={0.9} />
            </mesh>
          ))}
          <mesh position={[0, height + 0.02, -recess / 2]} receiveShadow>
            <boxGeometry args={[totalWidth + 0.08, 0.04, recess]} />
            <meshStandardMaterial color={PALETTE.wall} roughness={0.9} />
          </mesh>
        </group>
      )}

      {/* Tấm hậu tối màu nằm SAU các cánh để các khe giữa cánh hiện thành đường chỉ. Cửa chính thì
          chỉ còn sau hai cánh ngoài — hai cánh giữa mở ra là thấy hành lang. */}
      {swingMiddle ? (
        [offsets[0], offsets[leaves - 1]].map((dx) => (
          <mesh key={dx} position={[dx, height / 2, -0.045 - recess]}>
            <boxGeometry args={[leafWidth, height, 0.02]} />
            <meshStandardMaterial color="#33210f" roughness={0.8} />
          </mesh>
        ))
      ) : (
        <mesh position={[0, height / 2, -0.045 - recess]}>
          <boxGeometry args={[totalWidth, height, 0.02]} />
          <meshStandardMaterial color="#33210f" roughness={0.8} />
        </mesh>
      )}
      {swingMiddle && (
        <Corridor
          width={leafWidth * 2}
          height={height + 0.3}
          depth={2.6}
          start={-0.06}
          wall={PALETTE.wall}
          lowerWall={PALETTE.wood}
          floor={PALETTE.floorTile}
        />
      )}

      {/* Khuôn bao nổi quanh ô cửa. Cửa ÂM TƯỜNG thì truyền casing = 0 để khỏi vẽ — nếu vẫn vẽ
          thì viền gỗ nhú ra khỏi mặt tường, phá luôn cảm giác âm tường. */}
      {casing > 0 && (
        <group>
          <mesh position={[0, height + casing / 2, 0.06]}>
            <boxGeometry args={[totalWidth + casing * 2, casing, 0.12]} />
            <meshStandardMaterial color="#6b452b" roughness={0.45} />
          </mesh>
          {([-1, 1] as const).map((sx) => (
            <mesh key={sx} position={[sx * (totalWidth / 2 + casing / 2), height / 2, 0.06]}>
              <boxGeometry args={[casing, height + casing, 0.12]} />
              <meshStandardMaterial color="#6b452b" roughness={0.45} />
            </mesh>
          ))}
        </group>
      )}

      {offsets.map((dx, i) => {
        const leaf = (
          <DoorLeaf
            position={[0, 0, 0]}
            width={leafWidth - 0.05}
            height={height}
            grain={grain}
            hingeSide={hingeOf(i)}
          />
        );
        const handles = handleAt.filter((h) => Math.abs(h.x - dx) < leafWidth / 2);
        const middle = swingMiddle && i > 0 && i < leaves - 1;
        if (!middle) {
          return (
            <group key={dx} position={[dx, 0, -recess]}>
              {leaf}
              {handles.map((h) => (
                <DoorHandle key={h.x} x={h.x - dx} />
              ))}
            </group>
          );
        }
        // Cánh giữa: bản lề ở mép NGOÀI của cánh (phía cánh đứng yên), mở vào trong phòng
        const side: -1 | 1 = i < leaves / 2 ? -1 : 1;
        const hingeX = dx + (side * leafWidth) / 2;
        return (
          <SwingLeaf key={dx} hinge={[hingeX, 0, -recess]} sign={side} maxAngle={1.35}>
            <group position={[dx - hingeX, 0, 0]}>
              {leaf}
              {handles.map((h) => (
                <DoorHandle key={h.x} x={h.x - dx} />
              ))}
            </group>
          </SwingLeaf>
        );
      })}

      {/* Ngưỡng cửa — khi âm tường thì nằm gọn trong lòng hốc, không tràn ra sàn phòng */}
      <mesh
        position={[0, 0.02, recess > 0 ? -recess / 2 : 0.06]}
        receiveShadow
      >
        <boxGeometry args={[totalWidth + 0.06, 0.04, recess > 0 ? recess : 0.16]} />
        <meshStandardMaterial color="#8a7a6a" roughness={0.6} />
      </mesh>
    </group>
  );
}

/** Máy lạnh âm trần dạng cassette. */
function AcCassette({ z }: { z: number }) {
  return (
    <group position={[0, ROOM.height - 0.04, z]}>
      <mesh>
        <boxGeometry args={[0.9, 0.08, 0.9]} />
        <meshStandardMaterial color="#f0f0ee" roughness={0.6} />
      </mesh>
      <mesh position={[0, -0.045, 0]}>
        <boxGeometry args={[0.6, 0.02, 0.6]} />
        <meshStandardMaterial color="#5d6166" roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Một cột tủ kính có kệ, dùng cho hai bên khung trống đồng. */
function ShelfColumn({ x, width, height, depth }: { x: number; width: number; height: number; depth: number }) {
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, height / 2, 0]} receiveShadow>
        <boxGeometry args={[width, height, depth]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.5} />
      </mesh>
      {/* hốc sẫm + mặt kính */}
      <mesh position={[0, height / 2 + 0.1, depth / 2 - 0.02]}>
        <boxGeometry args={[width - 0.14, height - 0.5, 0.02]} />
        <meshStandardMaterial color="#2a1408" roughness={0.8} />
      </mesh>
      <mesh position={[0, height / 2 + 0.1, depth / 2 + 0.005]}>
        <planeGeometry args={[width - 0.14, height - 0.5]} />
        <meshStandardMaterial
          color={PALETTE.glass}
          roughness={0.1}
          metalness={0.25}
          transparent
          opacity={0.3}
        />
      </mesh>
      {[0.5, 0.95, 1.4, 1.85, 2.3].map((y) =>
        y < height - 0.2 ? (
          <mesh key={y} position={[0, y, depth / 2 - 0.06]}>
            <boxGeometry args={[width - 0.16, 0.025, depth - 0.12]} />
            <meshStandardMaterial color={PALETTE.wood} roughness={0.5} />
          </mesh>
        ) : null,
      )}
      {/* vài kỷ niệm chương trên kệ */}
      {[0.95, 1.85].map((y, i) => (
        <mesh key={y} position={[i ? 0.08 : -0.08, y + 0.11, depth / 2 - 0.06]}>
          <cylinderGeometry args={[0.045, 0.06, 0.17, 12]} />
          <meshStandardMaterial color="#c8a442" roughness={0.35} metalness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Cụm tủ trưng bày mặt trống đồng ở tường cuối phòng, dựng theo đúng mẫu tham chiếu:
 * [cột tủ kính] · [KHUNG VUÔNG lồng mặt trống đồng] · [cột tủ kính], liền khối và áp sát tường.
 *
 * Mặt trống làm bằng đĩa có BỀ DÀY (hình trụ mỏng) chứ không phải mặt phẳng, để từ góc nghiêng vẫn
 * thấy vành trống nổi lên khỏi nền nhung.
 */
function DrumCabinet({ x }: { x: number }) {
  const drum = useBronzeDrumTexture();

  const W = 3.3;
  const H = 2.75;
  const D = 0.3;
  const colW = 0.78;
  const plinth = 0.22;
  const frameW = W - colW * 2 - 0.12; // chừa 2 vách ngăn mỏng
  const frameSize = Math.min(frameW, 1.56);
  const frameY = 1.55;
  const drumR = frameSize * 0.37;

  return (
    <group position={[x, 0, HALF_L - D / 2]} rotation={[0, Math.PI, 0]}>
      {/* Thân tủ liền khối + bệ + diềm */}
      <mesh position={[0, H / 2, -0.02]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D - 0.04]} />
        <meshStandardMaterial color={PALETTE.wood} roughness={0.5} />
      </mesh>
      <mesh position={[0, plinth / 2, 0.01]}>
        <boxGeometry args={[W + 0.04, plinth, D]} />
        <meshStandardMaterial color={PALETTE.woodDark} roughness={0.5} />
      </mesh>
      <mesh position={[0, H + 0.05, 0.02]}>
        <boxGeometry args={[W + 0.06, 0.1, D + 0.08]} />
        <meshStandardMaterial color={PALETTE.woodLight} roughness={0.45} />
      </mesh>

      <ShelfColumn x={-(W - colW) / 2} width={colW} height={H - 0.1} depth={D} />
      <ShelfColumn x={(W - colW) / 2} width={colW} height={H - 0.1} depth={D} />

      {/* KHUNG VUÔNG lồng mặt trống đồng */}
      <group position={[0, frameY, D / 2]}>
        <mesh position={[0, 0, -0.03]}>
          <boxGeometry args={[frameSize, frameSize, 0.09]} />
          <meshStandardMaterial color={PALETTE.screenFrame} roughness={0.45} />
        </mesh>
        {/* gờ trong của khung */}
        <mesh position={[0, 0, 0.015]}>
          <boxGeometry args={[frameSize - 0.12, frameSize - 0.12, 0.03]} />
          <meshStandardMaterial color={PALETTE.woodLight} roughness={0.5} />
        </mesh>
        {/* nền nhung đỏ */}
        <mesh position={[0, 0, 0.026]}>
          <planeGeometry args={[frameSize - 0.18, frameSize - 0.18]} />
          <meshStandardMaterial color="#7d1f18" roughness={0.9} />
        </mesh>
        {/* đĩa trống đồng có bề dày */}
        <mesh position={[0, 0, 0.045]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[drumR, drumR * 0.98, 0.04, 56]} />
          <meshStandardMaterial color="#b89433" roughness={0.3} metalness={0.8} />
        </mesh>
        <mesh position={[0, 0, 0.066]}>
          <circleGeometry args={[drumR, 64]} />
          <meshStandardMaterial
            map={drum ?? undefined}
            color={drum ? "#ffffff" : PALETTE.bronze}
            roughness={0.28}
            metalness={0.72}
          />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Tường cuối phòng. Lưu ý về hướng: khi nhìn TỪ PHÍA MÀN HÌNH ra, camera quay ngược trục Z nên
 * trục X đảo trên màn hình — "bên trái" của người xem chính là +X. Cửa ra vào nằm bên trái người
 * nhìn ⇒ đặt ở +X; tủ trống đồng bên phải ⇒ đặt ở -X.
 *
 * Hai tủ gỗ ở góc đã bỏ: ngoài thực tế phòng không có.
 */
function EntranceWall() {
  return (
    <group>
      {/* Bộ cửa ra vào 4 cánh (mặt cửa quay vào phòng ⇒ xoay 180°) */}
      <PanelDoor position={[MAIN_DOOR_X, 0, HALF_L - 0.06]} rotationY={Math.PI} swingMiddle />

      {/* Đẩy sát vào góc (tường bên ở -4,10) để không che mất đồng hồ treo ở x = -0,48 */}
      <DrumCabinet x={-2.42} />

      <WallClock position={[-0.48, 2.72, HALF_L - 0.08]} />
    </group>
  );
}

export function RoomShell() {
  const floorTexture = useFloorTexture();

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[ROOM.width, ROOM.length]} />
        <meshStandardMaterial
          map={floorTexture ?? undefined}
          color={floorTexture ? "#ffffff" : PALETTE.floorTile}
          roughness={0.5}
          metalness={0.05}
        />
      </mesh>

      <Wall width={ROOM.width} position={[0, 0, -HALF_L]} />
      <Wall
        width={ROOM.width}
        position={[0, 0, HALF_L]}
        rotationY={Math.PI}
        opening={{ center: -MAIN_DOOR_X, width: 0.82 * 2, height: 2.32 }}
      />
      {/* Tường bên trái chừa sẵn ô cho cửa phòng. Tường này xoay 90° nên trục ngang nội bộ của
          nó là -Z của phòng: cửa ở z = -5,1 ⇒ center = +5,1. */}
      <Wall
        width={ROOM.length}
        position={[-HALF_W, 0, 0]}
        rotationY={Math.PI / 2}
        opening={{ center: 5.1, width: 0.98, height: 2.14 }}
      />
      <Wall width={ROOM.length} position={[HALF_W, 0, 0]} rotationY={-Math.PI / 2} />

      {/* Trần: tấm giữa + dải giật cấp quanh chu vi, khe giữa 2 cấp là đèn hắt */}
      <mesh position={[0, ROOM.height, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM.width, ROOM.length]} />
        <meshStandardMaterial color={PALETTE.ceiling} roughness={1} />
      </mesh>
      {([-1, 1] as const).map((side) => (
        <group key={side}>
          <mesh
            position={[side * (HALF_W - ROOM.soffitWidth / 2), ROOM.height - ROOM.soffitDepth, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[ROOM.soffitWidth, ROOM.length]} />
            <meshStandardMaterial color={PALETTE.soffit} roughness={1} />
          </mesh>
          <mesh
            position={[side * (HALF_W - ROOM.soffitWidth), ROOM.height - ROOM.soffitDepth / 2, 0]}
            rotation={[0, (side * Math.PI) / 2, 0]}
          >
            <planeGeometry args={[ROOM.length, ROOM.soffitDepth]} />
            <meshStandardMaterial color={PALETTE.coveLight} emissive={PALETTE.coveLight} emissiveIntensity={1.1} />
          </mesh>
        </group>
      ))}

      {AC_UNITS_Z.map((z) => (
        <AcCassette key={z} z={z} />
      ))}

      {/* Tường đầu phòng là MỘT khối tủ gỗ liền mạch, 5 khoang là hốc khoét trong nó:
          tủ kính | bảng nội quy | MÀN HÌNH | hốc để màn hình máy tính | tủ kính */}
      <FrontWallUnit />

      {/* Cửa phòng nằm trên TƯỜNG BÊN (bức tường treo ảnh), gần đầu phòng — không phải ở góc
          tường đầu phòng. Mặt cửa quay vào phòng ⇒ xoay 90°. */}
      <PanelDoor
        position={[-HALF_W, 0, -5.1]}
        rotationY={Math.PI / 2}
        leaves={1}
        leafWidth={0.92}
        height={2.1}
        casing={0}
        recess={0.14}
      />
      <EntranceWall />

      <PhotoWall side={-1} />
      <PhotoWall side={1} />
    </group>
  );
}
