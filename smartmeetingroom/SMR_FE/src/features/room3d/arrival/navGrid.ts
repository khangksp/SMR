import * as THREE from "three";

/**
 * Lưới tìm đường trên sàn phòng 3D — để người mới vào đi VÒNG qua bàn ghế chứ không xuyên qua.
 *
 * Không khai báo vật cản bằng tay cho từng phòng: dò thẳng trên chính cảnh đã dựng.
 *  - Bàn, ghế, tủ, kệ…: bắn tia từ cao 1,75 m thẳng xuống, trúng vật gì cao hơn mắt cá (0,12 m)
 *    thì ô đó bị chặn.
 *  - Tường, vách kính: là mặt phẳng ĐỨNG nên tia thẳng xuống lọt qua khe — kiểm tra riêng bằng tia
 *    NGANG giữa hai ô kề nhau (ở ngang gối và ngang bụng), có trúng thì không đi được giữa hai ô.
 * Vật nào có `userData.noNav` (người, cửa, hành lang…) thì bỏ qua cả nhánh.
 */

const CELL = 0.15;
/** Bán kính "thân người" — ô cách vật cản gần hơn mức này cũng coi như bị chặn. */
const BODY_R = 0.2;
const RAY_TOP = 1.75;
const ANKLE = 0.12;
const WALL_HEIGHTS = [0.3, 1.0];
const BUCKET = 1;

interface Entry {
  mesh: THREE.Mesh;
  box: THREE.Box3;
}

export interface NavGrid {
  minX: number;
  minZ: number;
  nx: number;
  nz: number;
  /** 1 = không đứng được (đã nới thêm bán kính thân người). */
  blocked: Uint8Array;
  /** true nếu đoạn thẳng a→b cắt qua tường/vách. */
  crossesWall: (ax: number, az: number, bx: number, bz: number) => boolean;
}

function collect(root: THREE.Object3D, out: Entry[]) {
  // khối gốc bị ẩn vì đã được vẽ gộp (batching.tsx) vẫn là vật cản thật
  if (root.userData?.noNav || (!root.visible && !root.userData?.batchHidden)) return;
  const mesh = root as THREE.Mesh;
  if (mesh.isMesh && mesh.geometry) {
    const m = mesh.material as THREE.Material | THREE.Material[];
    const invisible = !Array.isArray(m) && m.transparent && m.opacity < 0.05;
    if (!invisible) out.push({ mesh, box: new THREE.Box3().setFromObject(mesh) });
  }
  for (const c of root.children) collect(c, out);
}

/** Băm các hộp bao theo ô 1 m trên mặt sàn — mỗi tia chỉ phải thử vài vật gần nó. */
class Buckets {
  private map = new Map<string, Entry[]>();
  constructor(entries: Entry[]) {
    for (const e of entries) {
      for (let i = Math.floor(e.box.min.x / BUCKET); i <= Math.floor(e.box.max.x / BUCKET); i += 1) {
        for (let j = Math.floor(e.box.min.z / BUCKET); j <= Math.floor(e.box.max.z / BUCKET); j += 1) {
          const k = `${i},${j}`;
          const list = this.map.get(k);
          if (list) list.push(e);
          else this.map.set(k, [e]);
        }
      }
    }
  }
  near(minX: number, minZ: number, maxX: number, maxZ: number) {
    const out = new Set<Entry>();
    for (let i = Math.floor(minX / BUCKET); i <= Math.floor(maxX / BUCKET); i += 1) {
      for (let j = Math.floor(minZ / BUCKET); j <= Math.floor(maxZ / BUCKET); j += 1) {
        for (const e of this.map.get(`${i},${j}`) ?? []) out.add(e);
      }
    }
    return out;
  }
}

export function buildNavGrid(
  root: THREE.Object3D,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): NavGrid {
  root.updateMatrixWorld(true);
  const all: Entry[] = [];
  collect(root, all);

  const solids = new Buckets(all.filter((e) => e.box.max.y > ANKLE && e.box.min.y < RAY_TOP));
  const walls = new Buckets(
    all.filter((e) => WALL_HEIGHTS.some((h) => e.box.min.y <= h && e.box.max.y >= h)),
  );

  const nx = Math.ceil((bounds.maxX - bounds.minX) / CELL);
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / CELL);
  const raw = new Uint8Array(nx * nz);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();
  ray.far = RAY_TOP - ANKLE;

  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const x = bounds.minX + (i + 0.5) * CELL;
      const z = bounds.minZ + (j + 0.5) * CELL;
      const cands: THREE.Mesh[] = [];
      for (const e of solids.near(x, z, x, z)) {
        if (x >= e.box.min.x && x <= e.box.max.x && z >= e.box.min.z && z <= e.box.max.z) cands.push(e.mesh);
      }
      if (!cands.length) continue;
      ray.set(origin.set(x, RAY_TOP, z), down);
      if (ray.intersectObjects(cands, false).length) raw[j * nx + i] = 1;
    }
  }

  // Nới vật cản ra thêm bán kính thân người
  const blocked = new Uint8Array(nx * nz);
  const r = Math.ceil(BODY_R / CELL);
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      if (!raw[j * nx + i]) continue;
      for (let dj = -r; dj <= r; dj += 1) {
        for (let di = -r; di <= r; di += 1) {
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
          if (Math.hypot(di, dj) * CELL <= BODY_R + CELL * 0.5) blocked[b * nx + a] = 1;
        }
      }
    }
  }

  const hRay = new THREE.Raycaster();
  const from = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const crossesWall = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-4) return false;
    const near = walls.near(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
    if (!near.size) return false;
    hRay.far = len;
    dir.set((bx - ax) / len, 0, (bz - az) / len);
    for (const h of WALL_HEIGHTS) {
      const cands: THREE.Mesh[] = [];
      for (const e of near) if (e.box.min.y <= h && e.box.max.y >= h) cands.push(e.mesh);
      if (!cands.length) continue;
      hRay.set(from.set(ax, h, az), dir);
      if (hRay.intersectObjects(cands, false).length) return true;
    }
    return false;
  };

  return { minX: bounds.minX, minZ: bounds.minZ, nx, nz, blocked, crossesWall };
}

// ------------------------------------------------------------------------------------------
// Tìm đường
// ------------------------------------------------------------------------------------------

const cellOf = (g: NavGrid, x: number, z: number): [number, number] => [
  THREE.MathUtils.clamp(Math.floor((x - g.minX) / CELL), 0, g.nx - 1),
  THREE.MathUtils.clamp(Math.floor((z - g.minZ) / CELL), 0, g.nz - 1),
];
const centerOf = (g: NavGrid, i: number, j: number): [number, number] => [
  g.minX + (i + 0.5) * CELL,
  g.minZ + (j + 0.5) * CELL,
];

export function isFree(g: NavGrid, x: number, z: number) {
  const [i, j] = cellOf(g, x, z);
  return !g.blocked[j * g.nx + i];
}

/** Ô trống gần điểm (x, z) nhất mà đi thẳng tới được (không xuyên tường). */
export function nearestFree(g: NavGrid, x: number, z: number, maxR = 1.5): [number, number] | null {
  if (isFree(g, x, z)) return [x, z];
  const [ci, cj] = cellOf(g, x, z);
  const rMax = Math.ceil(maxR / CELL);
  for (let r = 1; r <= rMax; r += 1) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dj = -r; dj <= r; dj += 1) {
      for (let di = -r; di <= r; di += 1) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= g.nx || j >= g.nz || g.blocked[j * g.nx + i]) continue;
        const [px, pz] = centerOf(g, i, j);
        const d = Math.hypot(px - x, pz - z);
        if (d < bestD && !g.crossesWall(x, z, px, pz)) {
          best = [px, pz];
          bestD = d;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Đi thẳng từ a tới b được không: mọi điểm dọc đường đều trống và không cắt tường. */
export function clearLine(g: NavGrid, ax: number, az: number, bx: number, bz: number) {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(len / (CELL * 0.5));
  for (let k = 1; k < steps; k += 1) {
    const t = k / steps;
    if (!isFree(g, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return !g.crossesWall(ax, az, bx, bz);
}

/**
 * A* 8 hướng từ `start` tới ô GẦN NHẤT trong `goals` (nhiều chỗ đứng cạnh ghế, chỗ nào tới được
 * trước thì lấy), rồi "kéo căng dây" bỏ bớt điểm gấp khúc cho đường đi mượt.
 */
export function findPath(
  g: NavGrid,
  start: [number, number],
  goals: [number, number][],
): [number, number][] | null {
  const [si, sj] = cellOf(g, start[0], start[1]);
  const goalSet = new Map<number, [number, number]>();
  for (const p of goals) {
    const [gi, gj] = cellOf(g, p[0], p[1]);
    goalSet.set(gj * g.nx + gi, p);
  }
  if (!goalSet.size) return null;

  const n = g.nx * g.nz;
  const gScore = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const h = (idx: number) => {
    const i = idx % g.nx;
    const j = Math.floor(idx / g.nx);
    let best = Infinity;
    for (const k of goalSet.keys()) {
      const dx = Math.abs((k % g.nx) - i);
      const dz = Math.abs(Math.floor(k / g.nx) - j);
      best = Math.min(best, Math.max(dx, dz) + 0.414 * Math.min(dx, dz));
    }
    return best;
  };

  // hàng đợi ưu tiên đơn giản (heap nhị phân)
  const heap: [number, number][] = [];
  const push = (f: number, idx: number) => {
    heap.push([f, idx]);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };

  const s = sj * g.nx + si;
  gScore[s] = 0;
  push(h(s), s);
  let reached = -1;
  let guard = 0;
  while (heap.length && guard++ < 60000) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (goalSet.has(cur)) {
      reached = cur;
      break;
    }
    const ci = cur % g.nx;
    const cj = Math.floor(cur / g.nx);
    const [cx, cz] = centerOf(g, ci, cj);
    for (let dj = -1; dj <= 1; dj += 1) {
      for (let di = -1; di <= 1; di += 1) {
        if (!di && !dj) continue;
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
        const nb = j * g.nx + i;
        if (closed[nb] || (g.blocked[nb] && !goalSet.has(nb))) continue;
        // đi chéo thì hai ô cạnh cũng phải trống, không thì lách qua góc bàn
        if (di && dj && (g.blocked[cj * g.nx + i] || g.blocked[j * g.nx + ci])) continue;
        const [px, pz] = centerOf(g, i, j);
        if (g.crossesWall(cx, cz, px, pz)) continue;
        const cost = gScore[cur] + (di && dj ? 1.414 : 1);
        if (cost < gScore[nb]) {
          gScore[nb] = cost;
          came[nb] = cur;
          push(cost + h(nb), nb);
        }
      }
    }
  }
  if (reached < 0) return null;

  const cells: [number, number][] = [];
  for (let c = reached; c >= 0; c = came[c]) cells.push(centerOf(g, c % g.nx, Math.floor(c / g.nx)));
  cells.reverse();
  cells[0] = start;
  cells[cells.length - 1] = goalSet.get(reached)!;

  // kéo căng dây: từ mỗi điểm nhảy thẳng tới điểm xa nhất còn nhìn thấy được
  const out: [number, number][] = [cells[0]];
  let a = 0;
  while (a < cells.length - 1) {
    let b = cells.length - 1;
    while (b > a + 1 && !clearLine(g, cells[a][0], cells[a][1], cells[b][0], cells[b][1])) b -= 1;
    out.push(cells[b]);
    a = b;
  }
  return out;
}
