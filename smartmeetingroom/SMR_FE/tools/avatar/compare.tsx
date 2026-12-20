/**
 * Trang so sánh (chỉ lúc phát triển): bản dựng bằng code (trái) và bản glTF (phải), cùng bộ đồ, cùng góc
 * nhìn — mở http://localhost:5173/tools/avatar/compare.html?view=front|side|back|top|face|eyes|eyesGltf|badge|badgeSide|collar|collar34|collarSide|collarBack|collarTop|desk|deskSide|deskTop|pov|over&pose=sit|stand|walk&speak=1&raise=1
 * (speak=1: đang phát biểu — khoa tay, đảo mắt; raise=1: đang chờ phát biểu — giơ tay; look=1: nhìn về một người
 * đang nói bên phải; t=giây: chờ bao lâu trước khi chụp, cho script)
 *
 * Tài liệu trên bàn: docs=số tài liệu (mặc định 6; 0 = không có), desk=a1|isrc (độ cao + khoảng cách bàn);
 * read=1 (cầm đọc từ đầu) hoặc read=a-b (cầm lên ở giây a, đặt xuống ở giây b); peek=a-b (hạ xuống nhìn quanh
 * trong khoảng đó); flips=2,3,-4.5 (giây lật trang: dương = lật tới, âm = lật lui).
 */
import { Canvas } from "@react-three/fiber";
import { type MutableRefObject, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { type AttendeeMotion, ProceduralAttendee } from "../../src/features/room3d/Attendee";
import { Attendee } from "../../src/features/room3d/AttendeeGltf";

const q = new URLSearchParams(location.search);
const view = q.get("view") ?? "front";
const pose = q.get("pose") ?? "sit";
const speaking = q.get("speak") === "1";
const handRaised = q.get("raise") === "1";
const lookAt: [number, number] | null = q.get("look") === "1" ? [2.5, -1.5] : null;
const span = (v: string | null): [number, number] => {
  if (!v) return [Infinity, Infinity];
  if (v === "1") return [0, Infinity];
  const [a, b] = v.split("-").map(Number);
  return [a, Number.isFinite(b) ? b : Infinity];
};
const READ = span(q.get("read"));
const PEEK = span(q.get("peek"));
const FLIPS = (q.get("flips") ?? "").split(",").filter(Boolean).map(Number);
const DOCS = Number(q.get("docs") ?? 6);
const DESKS = { a1: { y: 0.8, z: -0.55, edge: -0.42 }, isrc: { y: 0.7475, z: -0.45, edge: -0.3 } };
const DESK = DESKS[(q.get("desk") ?? "a1") as keyof typeof DESKS] ?? DESKS.a1;
const desk = { y: DESK.y, z: DESK.z };

const CAM: Record<string, [number, number, number]> = {
  front: [0, 1.25, -2.6],
  side: [2.6, 1.25, 0],
  back: [0, 1.4, 2.6],
  top: [1.2, 2.6, -1.6],
  face: [0.15, 1.3, -1.25],
  eyes: [0.62, 1.26, -0.5],
  eyesGltf: [-0.48, 1.26, -0.5],
  badge: [0.42, 0.97, -0.42],
  badgeSide: [0.3, 0.95, -0.3],
  collar: [0.55, 1.13, -0.4],
  collar34: [0.84, 1.16, -0.3],
  collarSide: [0.98, 1.1, 0.02],
  collarBack: [0.66, 1.22, 0.42],
  collarTop: [0.58, 1.42, -0.22],
  desk: [1.5, 1.55, -1.9],
  deskSide: [2.1, 1.05, -0.35],
  deskTop: [0.55, 2.1, -0.3],
  pov: [0.55, 1.22, 0.05],
  over: [1.0, 1.55, 0.7],
};
const TARGET: Record<string, [number, number, number]> = {
  face: [0, 1.2, 0],
  eyes: [0.55, 1.23, 0],
  eyesGltf: [-0.55, 1.23, 0],
  badge: [0.45, 0.92, 0],
  badgeSide: [0.45, 0.92, -0.1],
  collar: [0.55, 1.05, 0],
  collar34: [0.55, 1.05, 0],
  collarSide: [0.55, 1.05, 0],
  collarBack: [0.55, 1.05, 0],
  collarTop: [0.55, 1.02, 0],
  desk: [0, 0.88, -0.35],
  deskSide: [0.55, 0.92, -0.35],
  deskTop: [0.55, 0.8, -0.32],
  pov: [0.55, 0.85, -0.5],
  over: [0.55, 0.86, -0.28],
};
const MOTION: Record<string, AttendeeMotion> = {
  sit: { stand: 0, walk: 0, phase: 0 },
  stand: { stand: 1, walk: 0, phase: 0 },
  walk: { stand: 1, walk: 1, phase: 0.9 },
};

/** Giây kể từ lúc mở trang (cập nhật 20 lần/giây — đủ cho trang thử). */
function useSeconds() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const s = performance.now();
    const id = setInterval(() => setNow((performance.now() - s) / 1000), 50);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Scene() {
  const motion = useRef<AttendeeMotion>(MOTION[pose] ?? MOTION.sit) as MutableRefObject<AttendeeMotion>;
  const now = useSeconds();
  const reading = now >= READ[0] && now < READ[1];
  const readPeek = now >= PEEK[0] && now < PEEK[1];
  const readPage = 1 + FLIPS.reduce((p, f) => (Math.abs(f) <= now ? p + Math.sign(f) : p), 0);
  const common = { rotationY: 0, seed: "so-sanh", speaking, handRaised, lookAt, motion, reading, readPeek, readPage, docCount: DOCS, desk };
  return (
    <>
      <color attach="background" args={["#e2e8f0"]} />
      <hemisphereLight args={["#ffffff", "#94a3b8", 0.9]} />
      <directionalLight position={[2, 4, -3]} intensity={1.6} />
      <ProceduralAttendee position={[0.55, 0, 0]} {...common} />
      <Attendee position={[-0.55, 0, 0]} {...common} />
      {/* mặt bàn trước hai người (mép gần ở DESK.edge, sâu 0,7 m) */}
      {DOCS > 0 && (
        <mesh position={[0, DESK.y - 0.02, DESK.edge - 0.35]}>
          <boxGeometry args={[2.2, 0.04, 0.7]} />
          <meshStandardMaterial color="#8b5e3c" />
        </mesh>
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[6, 6]} />
        <meshStandardMaterial color="#cbd5e1" />
      </mesh>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <Canvas camera={{ position: CAM[view] ?? CAM.front, fov: 38 }} onCreated={({ camera }) => camera.lookAt(...(TARGET[view] ?? [0, 0.85, 0]))}>
    <Scene />
  </Canvas>,
);
