import * as THREE from "three";

/**
 * Đoạn hành lang ngắn phía SAU ô cửa ra vào — chỗ người mới tới đứng chờ trước khi cửa mở.
 *
 * Dựng trong hệ toạ độ nội bộ của cửa: ô cửa ở z = `start`, hành lang chạy về phía −Z (ra ngoài
 * phòng). Rộng hơn ô cửa để nhìn qua cửa không thấy ngay mép tường bên. Trần chỉ một mặt nhìn từ
 * dưới lên nên góc "Nhìn bao quát" từ trên trần vẫn nhìn xuyên qua như với trần phòng.
 */
export function Corridor({
  width,
  height = 2.7,
  depth = 2.6,
  start = 0,
  wall,
  lowerWall,
  floor,
  ceiling = "#f2f1ec",
}: {
  width: number;
  height?: number;
  depth?: number;
  start?: number;
  wall: string;
  /** Màu dải chân tường (cao 0,5 m). */
  lowerWall?: string;
  floor: string;
  ceiling?: string;
}) {
  const w = width + 1.6;
  const zMid = start - depth / 2;
  const zEnd = start - depth;
  return (
    // userData.noNav: không tính là vật cản khi tìm đường — đoạn qua cửa đã được dựng sẵn.
    <group userData={{ noNav: true }}>
      <mesh position={[0, 0.001, zMid]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, depth]} />
        <meshStandardMaterial color={floor} roughness={0.8} />
      </mesh>
      <mesh position={[0, height, zMid]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, depth]} />
        <meshStandardMaterial color={ceiling} roughness={1} />
      </mesh>
      {/* tường cuối hành lang + hai bên */}
      <mesh position={[0, height / 2, zEnd]}>
        <planeGeometry args={[w, height]} />
        <meshStandardMaterial color={wall} roughness={0.95} />
      </mesh>
      {([-1, 1] as const).map((sx) => (
        <mesh key={sx} position={[(sx * w) / 2, height / 2, zMid]} rotation={[0, -sx * (Math.PI / 2), 0]}>
          <planeGeometry args={[depth, height]} />
          <meshStandardMaterial color={wall} roughness={0.95} side={THREE.DoubleSide} />
        </mesh>
      ))}
      {lowerWall && (
        <mesh position={[0, 0.25, zEnd + 0.002]}>
          <planeGeometry args={[w, 0.5]} />
          <meshStandardMaterial color={lowerWall} roughness={0.95} />
        </mesh>
      )}
    </group>
  );
}
