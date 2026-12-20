import * as THREE from "three";

import type { RealCameraPose } from "./rooms/types";

/**
 * Căn camera thật khớp phòng 3D từ các cặp điểm (điểm trong phòng 3D ↔ điểm trên ảnh camera).
 *
 * Mô hình camera (khớp quy ước three.js để kết quả dùng thẳng cho PerspectiveCamera):
 *   - camera nhìn theo −Z, trục lên +Y trong hệ toạ độ của chính nó;
 *   - điểm lý tưởng x = Xc / −Zc, y = Yc / −Zc;
 *   - méo ống kính hướng tâm: quan sát = lý tưởng × (1 + k1·r² + k2·r⁴) — ống 2.8mm của camera bị
 *     phình ở mép (thùng), k1 âm;
 *   - tâm ảnh ở giữa khung, điểm ảnh vuông.
 * Ẩn số: vị trí (3) + hướng dạng vector quay (3) + góc nhìn dọc + k1 (+ k2 khi đủ điểm). Giải bằng
 * Levenberg–Marquardt, đạo hàm số; điểm xuất phát là vị trí ước lượng sẵn nên hội tụ nhanh.
 */

export interface CalibPoint {
  /** Toạ độ trong phòng 3D (mét). */
  world: [number, number, number];
  /** Vị trí trên ảnh, chuẩn hoá 0..1 (0,0 = góc trên trái). */
  image: [number, number];
}

export interface CameraCalib extends RealCameraPose {
  up: [number, number, number];
  k1: number;
  k2: number;
  /** Sai số trung bình (căn bậc hai trung bình bình phương) theo điểm ảnh của ảnh căn. */
  rms_px?: number;
  points?: CalibPoint[];
}

const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);

/** Áp méo ống kính lên toạ độ lý tưởng (dùng chung cho bộ giải và shader nắn hình). */
export function distort(x: number, y: number, k1: number, k2: number): [number, number] {
  const r2 = x * x + y * y;
  const d = 1 + k1 * r2 + k2 * r2 * r2;
  return [x * d, y * d];
}

type Params = number[]; // [cx, cy, cz, rx, ry, rz, fovDeg, k1, k2]

function rotationOf(p: Params) {
  const v = new THREE.Vector3(p[3], p[4], p[5]);
  const angle = v.length();
  return angle < 1e-9
    ? new THREE.Quaternion()
    : new THREE.Quaternion().setFromAxisAngle(v.clone().divideScalar(angle), angle);
}

/** Chiếu một điểm 3D ra toạ độ ảnh chuẩn hoá. null = điểm nằm sau camera. */
export function project(
  world: [number, number, number],
  pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number; k1: number; k2: number },
  aspect: number,
): [number, number] | null {
  const pc = new THREE.Vector3(...world).sub(pose.position).applyQuaternion(pose.quaternion.clone().invert());
  if (pc.z > -1e-3) return null;
  const [xd, yd] = distort(pc.x / -pc.z, pc.y / -pc.z, pose.k1, pose.k2);
  const f = 1 / Math.tan(THREE.MathUtils.degToRad(pose.fov / 2));
  return [(xd * f) / aspect / 2 + 0.5, 0.5 - (yd * f) / 2];
}

function poseOf(p: Params) {
  return {
    position: new THREE.Vector3(p[0], p[1], p[2]),
    quaternion: rotationOf(p),
    fov: p[6],
    k1: p[7],
    k2: p[8],
  };
}

function residuals(p: Params, pts: CalibPoint[], w: number, h: number): number[] {
  const pose = poseOf(p);
  const out: number[] = [];
  for (const pt of pts) {
    const uv = project(pt.world, pose, w / h);
    if (!uv) {
      out.push(w, h); // phạt nặng điểm rơi ra sau camera
      continue;
    }
    out.push((uv[0] - pt.image[0]) * w, (uv[1] - pt.image[1]) * h);
  }
  return out;
}

/** Giải hệ tuyến tính nhỏ A·x = b (khử Gauss có chọn trụ). */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let piv = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j += 1) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Pose khởi đầu (vị trí + điểm nhìn) → bộ tham số. */
function paramsFrom(start: RealCameraPose & { up?: [number, number, number]; k1?: number; k2?: number }): Params {
  const m = new THREE.Matrix4().lookAt(
    new THREE.Vector3(...start.position),
    new THREE.Vector3(...start.target),
    new THREE.Vector3(...(start.up ?? [0, 1, 0])),
  );
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  // quaternion → vector quay (trục × góc)
  const angle = 2 * Math.acos(THREE.MathUtils.clamp(q.w, -1, 1));
  const s = Math.sqrt(Math.max(1 - q.w * q.w, 0));
  const axis = s < 1e-9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(q.x / s, q.y / s, q.z / s);
  return [...start.position, axis.x * angle, axis.y * angle, axis.z * angle, start.fov, start.k1 ?? 0, start.k2 ?? 0];
}

export function solveCamera(
  points: CalibPoint[],
  start: RealCameraPose & { up?: [number, number, number]; k1?: number; k2?: number },
  imageSize: { width: number; height: number },
): CameraCalib {
  const { width: w, height: h } = imageSize;
  // Ít điểm thì giữ cố định hệ số méo — ẩn số nhiều hơn phương trình là ra kết quả vô nghĩa.
  const freeK1 = points.length >= 6;
  const freeK2 = points.length >= 9;
  const active = [0, 1, 2, 3, 4, 5, 6, ...(freeK1 ? [7] : []), ...(freeK2 ? [8] : [])];
  let p = paramsFrom(freeK1 ? start : { ...start, k1: start.k1 ?? 0 });
  if (!freeK1) p[7] = start.k1 ?? 0;
  if (!freeK2) p[8] = 0;

  const cost = (q: Params) => residuals(q, points, w, h).reduce((s, r) => s + r * r, 0);
  let lambda = 1e-2;
  let current = cost(p);
  const steps = [1e-4, 1e-4, 1e-4, 1e-5, 1e-5, 1e-5, 1e-3, 1e-5, 1e-5];

  for (let iter = 0; iter < 200; iter += 1) {
    const r0 = residuals(p, points, w, h);
    const J = active.map((idx) => {
      const q = [...p];
      q[idx] += steps[idx];
      return residuals(q, points, w, h).map((r, i) => (r - r0[i]) / steps[idx]);
    });
    const n = active.length;
    const JtJ = Array.from({ length: n }, (_, a) =>
      Array.from({ length: n }, (_, b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0)),
    );
    const Jtr = J.map((col) => col.reduce((s, v, i) => s + v * r0[i], 0));
    let improved = false;
    for (let tries = 0; tries < 10; tries += 1) {
      const A = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) + 1e-9 : v)));
      const delta = solveLinear(A, Jtr.map((v) => -v));
      if (!delta) {
        lambda *= 10;
        continue;
      }
      const q = [...p];
      active.forEach((idx, k) => (q[idx] += delta[k]));
      q[6] = THREE.MathUtils.clamp(q[6], 15, 140);
      q[7] = THREE.MathUtils.clamp(q[7], -1.5, 1.5);
      q[8] = THREE.MathUtils.clamp(q[8], -1.5, 1.5);
      const c = cost(q);
      if (c < current) {
        const gain = current - c;
        p = q;
        current = c;
        lambda = Math.max(lambda / 3, 1e-7);
        improved = gain > 1e-6 * current;
        break;
      }
      lambda *= 4;
    }
    if (!improved) break;
  }

  const pose = poseOf(p);
  const forward = FORWARD.clone().applyQuaternion(pose.quaternion);
  const up = UP.clone().applyQuaternion(pose.quaternion);
  const target = pose.position.clone().addScaledVector(forward, 5);
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  return {
    position: pose.position.toArray().map(round) as [number, number, number],
    target: target.toArray().map(round) as [number, number, number],
    up: up.toArray().map(round) as [number, number, number],
    fov: round(pose.fov),
    k1: round(pose.k1),
    k2: round(pose.k2),
    rms_px: round(Math.sqrt(current / Math.max(points.length, 1))),
    points,
  };
}
