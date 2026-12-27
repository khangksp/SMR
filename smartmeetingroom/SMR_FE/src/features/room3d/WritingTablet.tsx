import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";

import { useInstanceBatcher } from "./batching";

/**
 * Bàn viết của ghế xanh phòng A1 (hệ toạ độ ghế: mặt hướng −Z). Ghế trống thì bàn nằm bên phải như chỗ kê tay; ngồi
 * xuống thì người đó dùng tay phải KÉO bàn vòng ra trước bụng (để giấy, laptop, kê tay), trước khi đứng dậy thì đẩy
 * trả về bên hông.
 */
const PULL_SECONDS = 1.6;
const TOP = { w: 0.42, t: 0.025, d: 0.25 };
const GEO = new THREE.BoxGeometry(TOP.w, TOP.t, TOP.d);
const BAR = new THREE.BoxGeometry(1, 1, 1);
const MAT = new THREE.MeshStandardMaterial({ color: "#1f2125", roughness: 0.7 });
/** Đầu trụ đỡ bên phải ghế (khớp trụ trong ObserverChair). */
const POST = { x: 0.24, y: 0.6, z: -0.06 };

/** Tâm mặt trên của bàn: bên hông (dưới khuỷu tay người ngồi ghế kế) → vòng qua ngoài gối → trước bụng, trên đùi. */
const SIDE = { x: 0.285, y: 0.6325, z: -0.06 };
const VIA = { x: 0.33, z: -0.44 };
export const TABLET_FRONT = { x: 0.02, y: 0.735, z: -0.32 };
/** Mép bàn phía người ngồi khi bàn đã ở trước mặt (cách tâm ghế). */
export const TABLET_EDGE = -TABLET_FRONT.z - TOP.d / 2;

/** Tiến trình 0 = bên hông, 1 = trước mặt, theo ghế — người đang ngồi và người đang đứng dậy (hai nhánh cây khác
 *  nhau) cùng đọc. */
const progress = new Map<string, number>();
export const tabletKey = (x: number, z: number) => `${x.toFixed(2)}|${z.toFixed(2)}`;
export const tabletProgress = (key: string | undefined) => (key ? progress.get(key) : undefined);

/** Tay chạm bàn trước rồi bàn mới động, bàn yên rồi tay mới buông. */
export const tabletSwing = (p: number) => THREE.MathUtils.smoothstep(p, 0.2, 0.88);
export const tabletHand = (p: number) => THREE.MathUtils.smoothstep(p, 0, 0.2) * (1 - THREE.MathUtils.smoothstep(p, 0.88, 1));

/** Đặt `o` (gốc = tâm mặt trên bàn) theo tiến trình. */
function placeTop(o: THREE.Object3D, p: number) {
  const k = tabletSwing(p);
  const a = (1 - k) * (1 - k);
  const b = 2 * k * (1 - k);
  const c = k * k;
  o.position.set(
    a * SIDE.x + b * VIA.x + c * TABLET_FRONT.x,
    // nâng lên trước khi lướt qua đùi
    THREE.MathUtils.lerp(SIDE.y, TABLET_FRONT.y, THREE.MathUtils.smoothstep(k, 0, 0.4)),
    a * SIDE.z + b * VIA.z + c * TABLET_FRONT.z,
  );
  o.rotation.set(0, (-(1 - k) * Math.PI) / 2, 0);
}

const probe = new THREE.Object3D();
/** Chỗ lòng bàn tay phải đặt lên bàn (hệ toạ độ ghế). */
export function tabletGrip(p: number, out: THREE.Vector3) {
  placeTop(probe, p);
  probe.updateMatrix();
  return out.set(-0.1, 0.032, 0.04).applyMatrix4(probe.matrix);
}

/** Đồ đặt trên bàn (toạ độ tính lúc bàn ở trước mặt) đi theo bàn. */
export function rideTablet(o: THREE.Object3D, p: number) {
  placeTop(probe, p);
  o.quaternion.copy(probe.quaternion);
  o.position.set(-TABLET_FRONT.x, -TABLET_FRONT.y, -TABLET_FRONT.z).applyQuaternion(probe.quaternion).add(probe.position);
}

const top = <mesh geometry={GEO} material={MAT} position={[0, -TOP.t / 2, 0]} />;

/** Bàn đứng yên bên hông (ghế không nằm trong sơ đồ chỗ ngồi). */
export function ParkedTablet() {
  return (
    <group position={[SIDE.x, SIDE.y, SIDE.z]} rotation={[0, -Math.PI / 2, 0]}>
      {top}
    </group>
  );
}

export function WritingTablet({ x, z, rotationY, open }: { x: number; z: number; rotationY: number; open: boolean }) {
  const board = useRef<THREE.Group>(null);
  const post = useRef<THREE.Mesh>(null);
  const arm = useRef<THREE.Mesh>(null);
  const p = useRef(open ? 1 : 0); // mở trang mà người đã ngồi sẵn thì bàn ở trước mặt sẵn
  const key = tabletKey(x, z);
  const batcher = useInstanceBatcher();
  useLayoutEffect(
    () => batcher?.add([board.current!.children[0] as THREE.Mesh, post.current!, arm.current!]),
    [batcher],
  );
  useLayoutEffect(() => {
    progress.set(key, p.current);
    return () => {
      progress.delete(key);
    };
  }, [key]);
  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05) / PULL_SECONDS;
    p.current = THREE.MathUtils.clamp(p.current + (open ? step : -step), 0, 1);
    progress.set(key, p.current);
    const b = board.current!;
    placeTop(b, p.current);
    // trụ rút lên theo độ cao bàn, thanh đỡ kéo dài từ trụ tới giữa gầm bàn
    const under = b.position.y - TOP.t;
    post.current!.scale.set(0.034, under - POST.y, 0.034);
    post.current!.position.set(POST.x, (under + POST.y) / 2, POST.z);
    const dx = b.position.x - POST.x;
    const dz = b.position.z - POST.z;
    arm.current!.scale.set(0.034, 0.012, Math.hypot(dx, dz));
    arm.current!.position.set(POST.x + dx / 2, under - 0.006, POST.z + dz / 2);
    arm.current!.rotation.y = Math.atan2(dx, dz);
  });
  return (
    <group position={[x, 0, z]} rotation={[0, rotationY, 0]} userData={{ noNav: true }}>
      <group ref={board}>{top}</group>
      <mesh ref={post} geometry={BAR} material={MAT} />
      <mesh ref={arm} geometry={BAR} material={MAT} />
    </group>
  );
}
