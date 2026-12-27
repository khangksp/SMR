import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type * as THREE from "three";

import { type AttendeeMotion } from "../Attendee";
import { Attendee } from "../AttendeeGltf";
import type { PlacedSeat, RoomEntrance } from "../rooms/types";
import { tabletKey } from "../WritingTablet";
import { useEntrance } from "./entrance";
import { buildNavGrid, findPath, isFree, nearestFree, type NavGrid } from "./navGrid";

/**
 * Người vừa điểm danh: xuất hiện ngoài hành lang → cửa mở → đi vòng qua bàn ghế tới đúng ghế của
 * mình → quay mặt vào bàn → ngồi xuống. Ngồi xong thì báo `onDone` để cảnh thay bằng người ngồi yên
 * (y hệt tư thế lúc kết thúc nên không bị giật).
 *
 * Có `from` (người đang ngồi bị xếp sang ghế khác) thì bỏ đoạn ngoài cửa: bắt đầu ĐÚNG tư thế ngồi
 * ở ghế cũ, đứng dậy bước ra trước ghế, rồi mới đi sang ghế mới. Có thêm `leave` thì đi ngược ra cửa rồi khuất
 * ngoài hành lang.
 */

const SPEED = 1.15; // m/s
/** Một chu kỳ bước (hai bước chân) dài bao nhiêu mét. */
const STRIDE = 1.25;
const TURN_RATE = 5; // rad/s
const SIT_TIME = 0.9; // s

/** Lưới tìm đường dùng chung cho mọi người đi vào cùng một cảnh, dựng lại khi sơ đồ ghế đổi. */
const gridCache = new WeakMap<THREE.Object3D, { key: string; grid: NavGrid }>();
function gridFor(root: THREE.Object3D, key: string, bounds: Parameters<typeof buildNavGrid>[1]) {
  const hit = gridCache.get(root);
  if (hit && hit.key === key) return hit.grid;
  const grid = buildNavGrid(root, bounds);
  gridCache.set(root, { key, grid });
  return grid;
}

/**
 * Dựng sẵn lưới tìm đường lúc trình duyệt rảnh (~3 s sau khi cảnh dựng xong / sơ đồ ghế đổi). Dựng lưới là bắn
 * tia dò vật cản qua từng ô của căn phòng (~0,2 s) — để tới lúc người ĐẦU TIÊN bước vào mới dựng thì cả cảnh
 * khựng đúng lúc ai cũng đang nhìn (đo phòng A1: một khung 208 ms ở đợt người vào đầu, đợt sau không còn).
 */
export function NavGridWarmup({ bounds, navKey }: { bounds: Parameters<typeof buildNavGrid>[1]; navKey: string }) {
  const sceneRoot = useThree((s) => s.scene);
  useEffect(() => {
    if (!navKey) return;
    let idle = 0;
    const timer = window.setTimeout(() => {
      const run = () => gridFor(sceneRoot, navKey, bounds);
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(run, { timeout: 4000 });
      else run();
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      if (idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
    };
  }, [sceneRoot, navKey, bounds]);
  return null;
}

/** rotation.y để người — vốn nhìn về −Z nội bộ — nhìn theo hướng (dx, dz). */
const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t: number) => t * t * (3 - 2 * t);

type Stage = "delay" | "rise" | "walk" | "turn" | "sit" | "done";

export function WalkingAttendee({
  item,
  from,
  leave = false,
  entrance,
  bounds,
  navKey,
  delay = 0,
  seed,
  onDone,
}: {
  item: PlacedSeat;
  /** Ghế đang ngồi trước khi được xếp sang ghế mới; không có = người mới đi từ cửa vào. */
  from?: { x: number; z: number; rotationY: number };
  /** Rời phòng: `from` là ghế đang ngồi, đi ra cửa chứ không ngồi lại nữa. */
  leave?: boolean;
  entrance: RoomEntrance;
  bounds: Parameters<typeof buildNavGrid>[1];
  /** Đổi khi bố trí ghế đổi — để dựng lại lưới tìm đường. */
  navKey: string;
  /** Chờ bao lâu mới xuất phát (nhiều người cùng vào thì đi nối đuôi). */
  delay?: number;
  seed: string;
  onDone: () => void;
}) {
  const control = useEntrance();
  const sceneRoot = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const root = useRef<THREE.Group>(null);
  const motion = useRef<AttendeeMotion>({ stand: 1, walk: 0, phase: 0 });
  const done = useRef(onDone);
  done.current = onDone;
  const viaDoor = leave || !from;
  const id = `${leave ? "leave" : "walk"}-${item.seat.id}`;
  const st = useRef({
    stage: "delay" as Stage,
    t: 0,
    route: [] as [number, number][],
    seg: 0,
    x: 0,
    z: 0,
    heading: 0,
    holdDoor: false,
    sitFrom: [0, 0] as [number, number],
    riseTo: [0, 0] as [number, number],
  });

  // Rời cảnh giữa chừng (người đó bị bỏ gán ghế, đổi trang…) thì trả cửa lại cho người khác.
  useEffect(
    () => () => {
      control?.release(id);
      control?.walkers.delete(id);
    },
    [control, id],
  );

  /** Đổi toạ độ nội bộ của cửa (+Z = vào phòng) sang toạ độ phòng. */
  const doorPoint = (lx: number, lz: number): [number, number] => {
    const c = Math.cos(entrance.rotationY);
    const s = Math.sin(entrance.rotationY);
    return [entrance.x + lx * c + lz * s, entrance.z - lx * s + lz * c];
  };

  const plan = () => {
    const spawn = doorPoint(0, -2.1);
    const waitAt = doorPoint(0, -0.6);
    // Đổi ghế: điểm xuất phát là chỗ đứng ngay trước ghế cũ (đứng dậy xong là đứng ở đó).
    const riseTo: [number, number] | null = from
      ? [from.x - Math.sin(from.rotationY) * 0.22, from.z - Math.cos(from.rotationY) * 0.22]
      : null;
    const inside = riseTo ?? doorPoint(0, 0.9);

    // Chỗ đứng để ngồi xuống: ngay trước mặt ghế; tới đó từ bên cạnh hoặc từ sau lưng ghế.
    const th = item.rotationY;
    const fwd: [number, number] = [-Math.sin(th), -Math.cos(th)];
    const right: [number, number] = [Math.cos(th), -Math.sin(th)];
    const at = (f: number, r: number): [number, number] => [
      item.x + fwd[0] * f + right[0] * r,
      item.z + fwd[1] * f + right[1] * r,
    ];
    const sitPoint = at(0.22, 0);

    const grid = gridFor(sceneRoot, navKey, bounds);
    const start = nearestFree(grid, inside[0], inside[1]) ?? inside;
    if (leave && from && riseTo) {
      const s = st.current;
      const door = doorPoint(0, 0.9);
      const path = findPath(grid, start, [nearestFree(grid, door[0], door[1]) ?? door]);
      s.seg = 0;
      s.route = [riseTo, ...(path ?? [start]), door, waitAt, spawn];
      s.riseTo = riseTo;
      s.x = from.x;
      s.z = from.z;
      s.heading = from.rotationY;
      return;
    }
    let goals = [at(0.1, 0.62), at(0.1, -0.62), at(-0.62, 0), at(-0.6, 0.45), at(-0.6, -0.45)].filter(
      (p) => isFree(grid, p[0], p[1]) && !grid.crossesWall(p[0], p[1], item.x, item.z),
    );
    if (!goals.length) {
      const near = nearestFree(grid, item.x, item.z, 1.4);
      if (near) goals = [near];
    }
    const path = goals.length ? findPath(grid, start, goals) : null;

    const s = st.current;
    s.sitFrom = sitPoint;
    s.seg = 0;
    if (from && riseTo) {
      s.route = [riseTo, ...(path ?? [start]), sitPoint];
      s.riseTo = riseTo;
      s.x = from.x;
      s.z = from.z;
      s.heading = from.rotationY;
      return;
    }
    s.route = [spawn, waitAt, inside, ...(path ?? [start]), sitPoint];
    [s.x, s.z] = spawn;
    s.heading = headingOf(inside[0] - spawn[0], inside[1] - spawn[1]);
  };

  useFrame((_, rawDt) => {
    const g = root.current;
    if (!g) return;
    const dt = Math.min(rawDt, 0.05);
    const s = st.current;
    // Đang mở tab khác (phòng 3D bị ẩn) thì đợi, quay lại mới bắt đầu đi — không thì về tới nơi người đã ngồi rồi
    if (s.stage === "delay" && !gl.domElement.clientWidth) return;
    const m = motion.current;
    s.t += dt;

    if (s.stage === "delay") {
      // Đổi ghế thì hiện ngay ở tư thế ngồi tại ghế cũ (thế chỗ người ngồi yên vừa được gỡ ra);
      // người từ cửa vào thì ẩn cho tới lúc xuất phát.
      if (from) {
        m.stand = 0;
        g.position.set(from.x, 0, from.z);
        g.rotation.y = from.rotationY;
      }
      g.visible = !!from;
      if (!from) control?.walkers.set(id, doorPoint(0, 0));
      if (s.t < delay) return;
      plan();
      s.stage = from ? "rise" : "walk";
      s.t = 0;
      g.visible = true;
    }

    if (s.stage === "rise") {
      // ngược với ngồi xuống: vừa đứng lên vừa nhích ra trước ghế
      const k = ease(Math.min(1, s.t / SIT_TIME));
      m.stand = k;
      s.x = from!.x + (s.riseTo[0] - from!.x) * k;
      s.z = from!.z + (s.riseTo[1] - from!.z) * k;
      if (k >= 1) s.stage = "walk";
    } else if (s.stage === "walk") {
      const target = s.route[s.seg + 1];
      const dx = target[0] - s.x;
      const dz = target[1] - s.z;
      const dist = Math.hypot(dx, dz);
      const last = s.seg + 1 === s.route.length - 1;

      // Tới gần cửa thì giữ cửa mở; qua khỏi cửa ~1 m thì thả cho cửa tự đóng.
      const n = s.route.length;
      const gate = leave ? n - 3 : 1; // chỗ dừng chờ cửa mở
      if (viaDoor && !s.holdDoor && Math.abs(s.seg - gate + 0.5) < 1 && Math.hypot(s.route[gate][0] - s.x, s.route[gate][1] - s.z) < 1.2) {
        control?.hold(id);
        s.holdDoor = true;
      }
      if (s.holdDoor && s.seg >= (leave ? n - 2 : 3)) {
        control?.release(id);
        s.holdDoor = false;
      }

      // Đứng chờ trước cửa cho tới khi cửa mở đủ rộng
      const waiting = viaDoor && s.seg === gate && (control?.openness ?? 1) < 0.7;

      let want = dist > 1e-3 ? headingOf(dx, dz) : s.heading;
      if (last && !leave && dist < 0.45) want = item.rotationY; // sắp tới chỗ ngồi thì xoay dần vào bàn
      const err = wrapAngle(want - s.heading);
      s.heading += Math.sign(err) * Math.min(Math.abs(err), TURN_RATE * dt);

      const targetWalk = waiting ? 0 : Math.abs(err) > 1.4 ? 0.35 : 1;
      m.walk += (targetWalk - m.walk) * Math.min(1, dt * 4);

      if (!waiting) {
        const step = Math.min(dist, SPEED * Math.max(m.walk, 0.25) * dt);
        if (dist > 1e-3) {
          s.x += (dx / dist) * step;
          s.z += (dz / dist) * step;
        }
        m.phase += (step / STRIDE) * Math.PI * 2;
        if (dist - step < 1e-3) {
          s.seg += 1;
          if (s.seg >= n - 1) {
            s.stage = leave ? "done" : "turn";
            if (leave) done.current();
          }
        }
      }
    } else if (s.stage === "turn") {
      const err = wrapAngle(item.rotationY - s.heading);
      s.heading += Math.sign(err) * Math.min(Math.abs(err), TURN_RATE * dt);
      m.walk = Math.max(0, m.walk - dt * 3);
      if (Math.abs(err) < 0.02 && m.walk === 0) {
        s.stage = "sit";
        s.t = 0;
      }
    } else if (s.stage === "sit") {
      // hạ người xuống và lùi về đúng tâm ghế cùng lúc
      const k = ease(Math.min(1, s.t / SIT_TIME));
      m.stand = 1 - k;
      s.x = s.sitFrom[0] + (item.x - s.sitFrom[0]) * k;
      s.z = s.sitFrom[1] + (item.z - s.sitFrom[1]) * k;
      if (k >= 1) {
        s.stage = "done";
        done.current();
      }
    }

    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.heading;
    // còn ở ngoài hành lang thì máy quay cứ nhìn vào cửa
    if (viaDoor && s.stage !== "done" && (leave || s.seg > 0)) control?.walkers.set(id, [s.x, s.z]);
  });

  return (
    <group ref={root} visible={false} userData={{ noNav: true }}>
      <Attendee position={[0, 0, 0]} rotationY={0} seed={seed} motion={motion} tablet={from && tabletKey(from.x, from.z)} />
    </group>
  );
}
