import { useFrame } from "@react-three/fiber";
import { createContext, type ReactNode, useContext, useRef } from "react";
import type * as THREE from "three";

/**
 * Cửa ra vào của phòng 3D mở/đóng theo người đi qua.
 *
 * Ai sắp đi qua cửa thì `hold(id)`, đi qua rồi thì `release(id)`; còn ít nhất một người giữ thì cửa
 * mở, hết người giữ thì tự đóng lại. Độ mở (0..1) được tiến dần mỗi khung hình ở MỘT chỗ
 * (`EntranceTicker`), các cánh cửa chỉ việc đọc ra — nhiều cánh, nhiều người vẫn khớp nhau.
 */
export class EntranceControl {
  private holders = new Set<string>();
  /** Người đang đi từ cửa vào ghế và chỗ họ đang đứng [x, z] — máy quay (ShotDirector) nhìn theo. */
  readonly walkers = new Map<string, [number, number]>();
  /** 0 = đóng kín, 1 = mở hết. */
  openness = 0;

  hold(id: string) {
    this.holders.add(id);
  }

  release(id: string) {
    this.holders.delete(id);
  }

  step(dt: number) {
    const target = this.holders.size > 0 ? 1 : 0;
    // mở trong ~0,9 s, đóng chậm hơn một chút cho tự nhiên
    if (target > this.openness) this.openness = Math.min(1, this.openness + dt / 0.9);
    else if (target < this.openness) this.openness = Math.max(0, this.openness - dt / 1.2);
  }
}

const EntranceContext = createContext<EntranceControl | null>(null);

export function useEntrance() {
  return useContext(EntranceContext);
}

/** Bọc quanh nội dung cảnh 3D (phải nằm TRONG <Canvas>). */
export function EntranceProvider({ control, children }: { control: EntranceControl; children: ReactNode }) {
  useFrame((_, dt) => control.step(Math.min(dt, 0.1)));
  return <EntranceContext.Provider value={control}>{children}</EntranceContext.Provider>;
}

const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * Bản lề một cánh cửa: group đặt NGAY Ở BẢN LỀ, xoay quanh trục đứng theo độ mở của cửa.
 * `sign` = −1 nếu bản lề ở mép trái cánh (cánh nằm phía +X so với bản lề), +1 nếu ở mép phải —
 * cách quy ước này làm cánh luôn mở VÀO TRONG phòng (+Z nội bộ của cửa).
 */
export function SwingLeaf({
  hinge,
  sign,
  maxAngle = 1.4,
  children,
}: {
  hinge: [number, number, number];
  sign: -1 | 1;
  maxAngle?: number;
  children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  const control = useEntrance();
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = sign * maxAngle * ease(control?.openness ?? 0);
  });
  return (
    <group ref={ref} position={hinge} userData={{ dynamic: true }}>
      {children}
    </group>
  );
}
