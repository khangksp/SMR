import { useEffect, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

import type { EntranceControl } from "./arrival/entrance";
import { startGlide, stepGlide, type Glide } from "./cameraGlide";
import { sceneTalkingIds } from "./readingStore";
import type { PlacedSeat, RoomEntrance, TvScreenSpec } from "./rooms/types";

/**
 * "Người quay phim" tự động cho sân khấu Trong cuộc họp.
 *
 * - Ai bật mic hoặc được Chủ trì cho phát biểu → camera TỪ TỪ lia vào cận cảnh người đó, đặt máy sau vai một người
 *   ngồi đối diện (góc nhìn của người khác trong phòng); không có ai ngồi đối diện thì quay chính diện.
 * - Đang quay người A mà người B bất ngờ nói chen (B mới bật mic / máy đo được tiếng B) → lia nhanh sang B.
 * - Hai người trở lên cùng nói mà ngồi gần nhau → lùi máy ra một chút cho thấy cả nhóm.
 * - Nói xong (tắt mic, hết lượt) → chờ một nhịp rồi từ từ lùi về đúng góc máy cũ.
 * - Có người chia sẻ màn hình → quay thẳng vào TV trong phòng cho mọi người xem, tới khi thôi chia sẻ.
 * - Có người mới vào mà không ai đang nói → quay ra cửa đón, nhìn theo tới lúc họ ngồi xuống (cửa nằm sau lưng góc
 *   toàn cảnh, không quay ra thì chẳng ai thấy họ đi vào).
 * - Người dùng tự kéo / lăn chuột → nhường quyền, không giành lại cho tới khi có người nói MỚI.
 *
 * Chạy trong useFrame, đặt TRƯỚC CameraBounds để camera vẫn bị kẹp trong lòng phòng.
 */

/** Còn coi là "đang nói" bao lâu sau lần cuối máy đo được tiếng (ngắt câu, lấy hơi không làm máy quay đi). */
const TALK_LINGER_MS = 1200;
/** Quyết định mới phải giữ nguyên chừng này mới đổi cảnh (tiếng ho, bấm nhầm mic không làm máy giật). */
const SETTLE_MS = 300;
/** Hết người nói bao lâu thì mới lùi máy về. */
const RETURN_AFTER_MS = 1800;
/** Người cùng nói ngồi trong bán kính này (m) với người nói sau cùng → quay cả nhóm. */
const GROUP_RADIUS = 3.0;
/** Khoảng cách tối thiểu từ máy tới mặt người được quay (OrbitControls.minDistance = 1,6). */
const MIN_SHOT_DIST = 1.75;

/** Độ "chậm" của chuyển động máy (giây, xem cameraGlide.ts): tới nơi sau khoảng 2,4 lần số này. */
const TIME_IN = 0.8; // từ góc thường lia vào người nói
const TIME_SWITCH = 0.7; // người này → người khác, một người ↔ cả nhóm
const TIME_OUT = 0.95; // lùi về góc cũ
const TIME_WALK = 0.6; // quay ra cửa, nhìn theo người đang đi: chậm hơn thì họ vào mất
/** Nâng máy khi lướt ngang phòng (m). */
const LIFT = 0.4;

type ShotKind = "single" | "group" | "screen" | "walk";
interface Shot {
  key: string;
  kind: ShotKind;
  ids: number[];
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

interface Person {
  userId: number;
  x: number;
  z: number;
  rotationY: number;
}

const fwdOf = (p: Person) => new THREE.Vector2(-Math.sin(p.rotationY), -Math.cos(p.rotationY));
/** Đầu người ngồi: nhích về phía bàn một chút so với tâm ghế. */
const headOf = (p: Person) => {
  const f = fwdOf(p);
  return new THREE.Vector3(p.x + f.x * 0.08, 1.16, p.z + f.y * 0.08);
};

/** Cận cảnh một người: sau vai người ngồi đối diện nếu có, không thì chính diện. */
function singleShot(s: Person, everyone: Person[]): Shot {
  const head = headOf(s);
  const f = fwdOf(s);
  let best: { p: Person; score: number } | null = null;
  for (const b of everyone) {
    if (b.userId === s.userId) continue;
    const v = new THREE.Vector2(b.x - s.x, b.z - s.z);
    const d = v.length();
    if (d < 1.1 || d > 5) continue;
    const cos = v.clone().divideScalar(d).dot(f);
    if (cos < 0.45) continue; // không ngồi trước mặt người nói
    const score = (1 - cos) * 2 + Math.abs(d - 2.4) * 0.5;
    if (!best || score < best.score) best = { p: b, score };
  }
  const target = head.clone().add(new THREE.Vector3(0, -0.04, 0));
  let pos: THREE.Vector3;
  if (best) {
    // Máy đứng trên đường từ người nói tới người ngồi đối diện, ngay TRƯỚC mặt người đối diện (đúng hướng họ nhìn
    // người nói) — đặt sau đầu họ thì đầu + biển tên nổi của họ che kín khung hình.
    const b = best.p;
    const d = Math.hypot(b.x - s.x, b.z - s.z);
    const u = new THREE.Vector2(b.x - s.x, b.z - s.z).divideScalar(d); // từ người nói → người đối diện
    const along = THREE.MathUtils.clamp(d - 0.55, MIN_SHOT_DIST, 2.2);
    const side = (s.userId % 2 === 0 ? 1 : -1) * 0.3; // lệch trái / phải tuỳ người cho đỡ đơn điệu
    pos = new THREE.Vector3(head.x + u.x * along - u.y * side, 1.32, head.z + u.y * along + u.x * side);
  } else {
    const side = new THREE.Vector2(-f.y, f.x).multiplyScalar(0.45);
    pos = new THREE.Vector3(head.x + f.x * 1.9 + side.x, 1.38, head.z + f.y * 1.9 + side.y);
  }
  // không dí máy sát mặt quá (OrbitControls cũng đẩy ra nếu dưới minDistance)
  const away = pos.clone().sub(target);
  if (away.length() < MIN_SHOT_DIST) pos = target.clone().add(away.setLength(MIN_SHOT_DIST));
  return { key: `s${s.userId}`, kind: "single", ids: [s.userId], pos, target };
}

/** Cả nhóm đang nói: lùi máy theo độ trải của nhóm, đặt phía trước mặt chung của cả nhóm. */
function groupShot(group: Person[]): Shot {
  const heads = group.map(headOf);
  const c = heads.reduce((a, h) => a.add(h), new THREE.Vector3()).divideScalar(heads.length);
  let spread = 0;
  for (const a of heads) for (const b of heads) spread = Math.max(spread, a.distanceTo(b));
  const sum = group.reduce((a, p) => a.add(fwdOf(p)), new THREE.Vector2());
  let dir: THREE.Vector2;
  if (sum.length() > 0.6 * Math.sqrt(group.length)) dir = sum.normalize();
  else {
    // ngồi đối mặt nhau (hai bên bàn) → quay ngang, đặt máy ở phía có nhiều người quay mặt về hơn
    const a = heads[0];
    const b = heads[heads.length - 1];
    dir = new THREE.Vector2(-(b.z - a.z), b.x - a.x).normalize();
    if (sum.dot(dir) < 0) dir.negate();
  }
  const dist = 1.5 + spread * 1.1;
  const pos = new THREE.Vector3(c.x + dir.x * dist, 1.0 + 0.5 + spread * 0.15, c.z + dir.y * dist);
  const target = new THREE.Vector3(c.x, 1.04, c.z);
  const ids = group.map((p) => p.userId).sort((x, y) => x - y);
  return { key: `g${ids.join(",")}`, kind: "group", ids, pos, target };
}

/** Màn TV đứng giữa phòng (ISRC) có chắn giữa máy và người được quay không — máy lọt ra sau TV thì khung hình đen kịt. */
function behindTv(shot: Shot, tv: TvScreenSpec): boolean {
  const [cx, , cz] = tv.center;
  const [sin, cos] = [Math.sin(tv.rotationY), Math.cos(tv.rotationY)];
  const depth = (p: THREE.Vector3) => (p.x - cx) * sin + (p.z - cz) * cos; // cách mặt TV bao xa, dấu = phía nào
  const along = (p: THREE.Vector3) => (p.x - cx) * cos - (p.z - cz) * sin; // lệch sang bên so với giữa TV
  const [a, b] = [depth(shot.target), depth(shot.pos)];
  if (a * b > 0 && Math.abs(b) > 0.3) return false;
  const k = a * b > 0 ? 1 : a / (a - b);
  return Math.abs(along(shot.target) + (along(shot.pos) - along(shot.target)) * k) < tv.width / 2 + 0.3;
}

/** Bị TV chắn thì xoay máy vòng quanh người được quay tới góc gần nhất còn thấy. */
function clearOfTv(shot: Shot, tv: TvScreenSpec | null | undefined): Shot {
  if (!tv) return shot;
  for (const deg of [0, 40, -40, 80, -80, 120, -120, 180]) {
    const off = shot.pos.clone().sub(shot.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg));
    const turned = { ...shot, pos: shot.target.clone().add(off) };
    if (!behindTv(turned, tv)) return turned;
  }
  return shot;
}

/** Thẳng trước TV, vừa đủ xa để màn hình chiếm gần hết khung hình (tính theo góc nhìn + tỉ lệ khung hiện tại). */
function screenShot(tv: TvScreenSpec, camera: THREE.Camera): Shot {
  const cam = camera as THREE.PerspectiveCamera;
  const tanV = Math.tan(THREE.MathUtils.degToRad((cam.fov ?? 48) / 2));
  const tanH = tanV * (cam.aspect || 16 / 9);
  const dist = THREE.MathUtils.clamp(Math.max(tv.height / 2 / (tanV * 0.74), tv.width / 2 / (tanH * 0.9)), 1.8, 7);
  const n = new THREE.Vector3(Math.sin(tv.rotationY), 0, Math.cos(tv.rotationY));
  const c = new THREE.Vector3(...tv.center);
  const pos = c.clone().addScaledVector(n, dist);
  pos.y += dist * 0.06; // nhích lên chút: OrbitControls không cho nhìn ngang tuyệt đối
  // điểm nhìn đặt ngay trước máy quay (cùng hướng) — đặt tận mặt TV thì bị CameraBounds kẹp lệch
  const target = pos.clone().add(c.clone().sub(pos).setLength(MIN_SHOT_DIST));
  return { key: `tv${dist.toFixed(1)}`, kind: "screen", ids: [], pos, target };
}

/** Đón người vào: máy đứng phía giữa phòng nhìn ra cửa. Chung một `key` cho mọi người đang vào — người dùng đã kéo máy
 *  đi chỗ khác thì người vào kế tiếp không giành lại. */
function walkShot(door: RoomEntrance, lookAt: [number, number, number], who: [number, number]): Shot {
  const v = new THREE.Vector2(lookAt[0] - door.x, lookAt[2] - door.z);
  v.setLength(Math.min(4.4, v.length()));
  const pos = new THREE.Vector3(door.x + v.x, 2, door.z + v.y);
  const target = pos.clone().add(new THREE.Vector3(who[0], 1, who[1]).sub(pos).setLength(MIN_SHOT_DIST));
  return { key: "walk", kind: "walk", ids: [], pos, target };
}

export function ShotDirector({
  enabled,
  items,
  viewKey,
  screen = null,
  tv = null,
  arrivals,
  door,
  lookAt,
  onShot,
}: {
  /** Tắt (người dùng tắt "Tự lia camera", góc nhìn khoá, đang xem camera thật…) → đang quay thì lùi về góc cũ. */
  enabled: boolean;
  items: PlacedSeat[];
  /** Đổi góc nhìn (nút góc nhìn / bảng chọn trên TV) → bỏ hết trạng thái, CameraRig đặt máy chỗ mới. */
  viewKey: string;
  /** Đang có người chia sẻ màn hình → TV cần quay vào. */
  screen?: TvScreenSpec | null;
  /** Màn TV của phòng: vật chắn duy nhất đủ lớn để che kín khung hình. */
  tv?: TvScreenSpec | null;
  /** Người đang đi từ cửa vào. */
  arrivals: EntranceControl;
  door?: RoomEntrance;
  /** Điểm giữa phòng. */
  lookAt: [number, number, number];
  /** Báo những người đang được quay cận (null = góc thường) — Room3DView ẩn tên người khác cho khung hình gọn. */
  onShot?: (ids: number[] | null) => void;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; domElement?: HTMLElement | null } | null;

  // Dữ liệu cuộc họp đổi qua props; vòng useFrame đọc qua ref để khỏi đăng ký lại mỗi lần.
  const data = useRef({ enabled, items, screen, tv, arrivals, door, lookAt, onShot });
  useLayoutEffect(() => {
    data.current = { enabled, items, screen, tv, arrivals, door, lookAt, onShot };
  });
  const reported = useRef<string>("");
  const report = (shot: Shot | null) => {
    const key = shot?.key ?? "";
    if (key === reported.current) return;
    reported.current = key;
    data.current.onShot?.(shot ? shot.ids : null);
  };

  const st = useRef({
    mode: "idle" as "idle" | "shot" | "returning",
    shot: null as Shot | null,
    home: null as { pos: THREE.Vector3; target: THREE.Vector3 } | null,
    paused: false,
    time: TIME_IN,
    /** null = máy đang do người dùng / CameraRig giữ, lần lia tới bắt đầu từ chỗ máy đang đứng. */
    glide: null as Glide | null,
    activeSince: new Map<number, number>(),
    talkLast: new Map<number, number>(),
    pendingKey: "",
    pendingSince: 0,
  });

  // Đổi góc nhìn → làm lại từ đầu
  useEffect(() => {
    const s = st.current;
    s.mode = "idle";
    s.shot = null;
    s.home = null;
    s.paused = false;
    s.glide = null;
    s.pendingKey = "";
    reported.current = "";
    data.current.onShot?.(null);
  }, [viewKey]);

  // Người dùng tự kéo / lăn chuột → nhường máy. Chỉ BẤM (bấm TV để xem lớn) thì không tính là kéo: sự kiện "start" của
  // OrbitControls bắn ngay khi nhấn xuống nên phải tự đo quãng kéo.
  useEffect(() => {
    const el = controls?.domElement;
    if (!el) return;
    let down: { x: number; y: number } | null = null;
    const yieldToUser = () => {
      const s = st.current;
      if (s.mode !== "idle") s.paused = true;
    };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) yieldToUser();
    };
    const onUp = () => {
      down = null;
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", yieldToUser, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", yieldToUser);
    };
  }, [controls]);

  useFrame((_, dt) => {
    const s = st.current;
    const { enabled: on, items: seats, screen, tv, arrivals, door, lookAt } = data.current;
    if (!controls) return;
    const now = performance.now();

    const people: Person[] = [];
    const byId = new Map<number, Person>();
    const candidates = new Set<number>();
    for (const it of seats) {
      const uid = it.assignment?.user_id;
      if (uid == null || !it.present) continue;
      const p = { userId: uid, x: it.x, z: it.z, rotationY: it.rotationY };
      people.push(p);
      byId.set(uid, p);
      if (it.speaking || it.micOn) candidates.add(uid);
    }

    // Ai đang thực sự nói (đo tiếng) — có thì ưu tiên hơn trạng thái mic (mic có thể mở mà không nói)
    for (const uid of sceneTalkingIds()) if (byId.has(uid)) s.talkLast.set(uid, now);
    const vad: number[] = [];
    for (const [uid, t] of s.talkLast) {
      if (now - t < TALK_LINGER_MS && byId.has(uid)) vad.push(uid);
      else if (now - t > 10000) s.talkLast.delete(uid);
    }
    const active = new Set([...candidates, ...vad]);
    for (const uid of active) if (!s.activeSince.has(uid)) s.activeSince.set(uid, now);
    for (const uid of [...s.activeSince.keys()]) if (!active.has(uid)) s.activeSince.delete(uid);

    // ---- chọn cảnh mong muốn
    let want: Shot | null = null;
    const focus = on ? (vad.length ? vad : [...candidates]) : [];
    if (on && screen) {
      want = screenShot(screen, camera); // cả phòng đang xem màn hình: máy ở yên đó, ai nói cũng không lia đi
    } else if (focus.length) {
      const latest = focus.reduce((a, b) => ((s.activeSince.get(b) ?? 0) > (s.activeSince.get(a) ?? 0) ? b : a));
      const lp = byId.get(latest)!;
      const near = focus.map((u) => byId.get(u)!).filter((p) => Math.hypot(p.x - lp.x, p.z - lp.z) <= GROUP_RADIUS);
      want = clearOfTv(near.length >= 2 ? groupShot(near) : singleShot(lp, people), tv);
    } else if (on && door && arrivals.walkers.size) {
      want = walkShot(door, lookAt, arrivals.walkers.values().next().value!);
      if (s.shot?.kind === "walk") s.shot.target = want.target;
    }
    const wantKey = want?.key ?? "home";
    const curKey = s.mode === "shot" ? s.shot!.key : "home";

    if (wantKey !== curKey) {
      if (s.pendingKey !== wantKey) {
        s.pendingKey = wantKey;
        s.pendingSince = now;
      }
      const wait = !on ? 0 : want ? SETTLE_MS : RETURN_AFTER_MS;
      if (now - s.pendingSince >= wait) {
        if (want) {
          // có người nói MỚI → (giành lại máy nếu người dùng đã kéo) quay người đó
          if (s.mode === "idle" || !s.home) {
            s.home = { pos: camera.position.clone(), target: controls.target.clone() };
          }
          s.time = want.kind === "walk" ? TIME_WALK : s.mode === "shot" ? TIME_SWITCH : TIME_IN;
          s.paused = false;
          s.shot = want;
          s.mode = "shot";
          report(want);
        } else if (s.mode === "shot") {
          // hết người nói → lùi về góc cũ (người dùng đã tự kéo máy thì để yên đó)
          s.shot = null;
          report(null);
          if (s.paused || !s.home) {
            s.mode = "idle";
            s.home = null;
          } else {
            s.mode = "returning";
            s.time = TIME_OUT;
          }
        }
      }
    } else {
      s.pendingKey = "";
    }

    if (s.paused || s.mode === "idle") {
      s.glide = null;
      return;
    }
    const goal = s.mode === "shot" ? s.shot! : s.home!;
    s.glide ??= startGlide(camera.position, controls.target);
    // khung hình bị khựng (dựng lại giao diện lúc đổi người nói) thì đi tiếp từ chỗ cũ, không nhảy bù cả quãng
    const lift = s.shot && s.shot.kind !== "screen" ? LIFT : 0;
    stepGlide(s.glide, goal.pos, goal.target, s.time, Math.min(dt, 1 / 20), lift, camera.position, controls.target);
    camera.lookAt(controls.target);
    if (s.mode === "returning" && camera.position.distanceTo(goal.pos) < 0.02 && controls.target.distanceTo(goal.target) < 0.02) {
      s.mode = "idle";
      s.home = null;
    }
  });

  return null;
}
