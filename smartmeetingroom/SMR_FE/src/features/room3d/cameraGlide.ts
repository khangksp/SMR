import * as THREE from "three";

/**
 * Lia máy êm: mỗi thành phần (chỗ đứng, hướng nhìn, khoảng cách tới điểm nhìn) là một lò xo tắt dần tới hạn — tăng tốc
 * dần, hãm dần, đổi đích giữa chừng vẫn nối tiếp tốc độ đang có. Hướng nhìn đi theo GÓC chứ không theo điểm nhìn: điểm
 * nhìn chạy thẳng sát qua máy thì khung hình quay vụt.
 */
export interface Glide {
  /** x, y, z, góc ngang, góc dọc, khoảng cách tới điểm nhìn */
  cur: number[];
  vel: number[];
}

const YAW = 3;

function pack(pos: THREE.Vector3, target: THREE.Vector3): number[] {
  const d = target.clone().sub(pos);
  return [pos.x, pos.y, pos.z, Math.atan2(d.x, d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)), d.length()];
}

export const startGlide = (pos: THREE.Vector3, target: THREE.Vector3): Glide => ({
  cur: pack(pos, target),
  vel: [0, 0, 0, 0, 0, 0],
});

/** Đi thêm `dt` giây về phía đích rồi ghi vào `pos`, `target`. `time` càng lớn càng chậm: tới nơi sau khoảng 2,4 × time.
 *  `lift`: đường còn xa thì nâng máy tối đa chừng này (m) để lướt qua trên đầu người ngồi. */
export function stepGlide(
  g: Glide,
  goalPos: THREE.Vector3,
  goalTarget: THREE.Vector3,
  time: number,
  dt: number,
  lift: number,
  pos: THREE.Vector3,
  target: THREE.Vector3,
) {
  const goal = pack(goalPos, goalTarget);
  goal[1] += Math.min(lift, Math.hypot(goal[0] - g.cur[0], goal[2] - g.cur[2]) * 0.25);
  const turn = goal[YAW] - g.cur[YAW];
  goal[YAW] = g.cur[YAW] + Math.atan2(Math.sin(turn), Math.cos(turn)); // quay theo chiều ngắn hơn
  const w = 2 / time;
  const e = Math.exp(-w * dt);
  for (let i = 0; i < goal.length; i++) {
    const x = g.cur[i] - goal[i];
    const k = (g.vel[i] + w * x) * dt;
    g.vel[i] = (g.vel[i] - w * k) * e;
    g.cur[i] = goal[i] + (x + k) * e;
  }
  const [x, y, z, yaw, pitch, dist] = g.cur;
  pos.set(x, y, z);
  target.set(
    x + Math.sin(yaw) * Math.cos(pitch) * dist,
    y + Math.sin(pitch) * dist,
    z + Math.cos(yaw) * Math.cos(pitch) * dist,
  );
}
