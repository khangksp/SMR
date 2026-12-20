import { useThree } from "@react-three/fiber";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * GỘP LỆNH VẼ cho phòng 3D (để máy yếu chạy nổi).
 *
 * Mỗi khối (mesh) là một lệnh vẽ. Phòng A1 đủ 19 người có ~1.500 khối → ~1.700 lệnh vẽ mỗi khung hình, đo trên
 * laptop thật mất ~21 ms chỉ để gửi lệnh vẽ (độ phân giải gần như không ảnh hưởng). Hai cách gộp:
 *
 *  1. Vẽ chung (InstanceBatcher) — khối GIỐNG HỆT nhau nhưng cử động riêng: các bộ phận nhân vật, ghế. Khối gốc vẫn
 *     nằm nguyên trong cây cảnh (cử chỉ, xoay người vẫn chạy như cũ) nhưng được ẩn đi; ngay trước mỗi lần vẽ, vị trí
 *     của chúng được chép vào một InstancedMesh → 19 cái áo vest cùng màu = 1 lệnh vẽ.
 *  2. Gộp hẳn (MergeStatic) — đồ đứng yên (vỏ phòng, tủ, lẵng hoa, hàng ghế dự thính): gộp hình học của các khối
 *     cùng vật liệu thành một khối lớn.
 *
 * Khối gốc bị ẩn được đánh dấu `userData.batchHidden` để lưới tìm đường (navGrid) vẫn coi là vật cản; khối gộp
 * mang `noNav` để lưới khỏi dò trên một khối to bằng cả phòng.
 */

// ---------------------------------------------------------------------------------------------------------------
// "Giống hệt nhau": so theo THÔNG SỐ chứ không theo đối tượng — JSX <boxGeometry args> / <meshStandardMaterial>
// tạo đối tượng riêng cho từng ghế dù thông số y hệt.
// ---------------------------------------------------------------------------------------------------------------

const SKIP_MAT_KEYS = new Set(["uuid", "id", "name", "version", "userData", "_listeners", "uniformsGroups"]);

function valueKey(v: unknown): string | null {
  if (v === null || v === undefined) return "-";
  const t = typeof v;
  if (t === "number" || t === "string" || t === "boolean") return String(v);
  if (t === "function") return null;
  const o = v as { isColor?: boolean; isTexture?: boolean; isVector2?: boolean; isVector3?: boolean; isEuler?: boolean };
  if (o.isColor) return (v as THREE.Color).getHexString();
  if (o.isTexture) return (v as THREE.Texture).uuid;
  if (o.isVector2) return `${(v as THREE.Vector2).x},${(v as THREE.Vector2).y}`;
  if (o.isVector3) return `${(v as THREE.Vector3).x},${(v as THREE.Vector3).y},${(v as THREE.Vector3).z}`;
  if (o.isEuler) return `${(v as THREE.Euler).x},${(v as THREE.Euler).y},${(v as THREE.Euler).z}`;
  if (Array.isArray(v)) return v.length ? "#" : "[]"; // clippingPlanes… có thì coi như riêng
  if (Object.getPrototypeOf(v) === Object.prototype) {
    try {
      return JSON.stringify(v);
    } catch {
      return "#";
    }
  }
  return "#";
}

/** Khoá vật liệu: hai vật liệu cùng khoá vẽ ra y hệt nhau. Vật liệu "lạ" (shader riêng…) thì khoá theo chính nó. */
export function materialKey(m: THREE.Material): string {
  const own = Object.prototype.hasOwnProperty.call(m, "onBeforeCompile");
  if (own || (m as THREE.ShaderMaterial).isShaderMaterial) return `#${m.uuid}`;
  const parts: string[] = [m.type];
  for (const k of Object.keys(m)) {
    // `__r3f` = sổ ghi của R3F gắn lên mọi đối tượng tạo bằng JSX — không phải thông số vẽ
    if (SKIP_MAT_KEYS.has(k) || k.startsWith("__")) continue;
    const s = valueKey((m as unknown as Record<string, unknown>)[k]);
    if (s === null) continue;
    if (s === "#") return `#${m.uuid}`;
    parts.push(`${k}=${s}`);
  }
  return parts.join("|");
}

/** Khoá hình học: hình dựng sẵn (hộp, trụ…) cùng thông số thì như nhau; còn lại (glTF, ống cong…) theo chính nó. */
function geometryKey(g: THREE.BufferGeometry): string {
  const p = (g as THREE.BufferGeometry & { parameters?: Record<string, unknown> }).parameters;
  if (p && Object.values(p).every((v) => v === undefined || ["number", "string", "boolean"].includes(typeof v))) {
    return `${g.type}:${JSON.stringify(p)}`;
  }
  return `#${g.id}`;
}

function batchable(m: THREE.Mesh) {
  if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (m.children.length || m.renderOrder !== 0 || m.layers.mask !== 1 || m.userData.noMerge) return false;
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const mat = m.material;
  if (!mat || Array.isArray(mat) || mat.transparent || mat.opacity < 1) return false;
  const g = m.geometry;
  if (!g?.attributes?.position || (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return false;
  return Object.keys(g.morphAttributes).length === 0;
}

/** Cả chuỗi cha có đang hiện và đã gắn vào cảnh không (ghi nhớ trong một lần quét). */
function shownInScene(o: THREE.Object3D | null, memo: Map<THREE.Object3D, boolean>): boolean {
  const path: THREE.Object3D[] = [];
  let ok = false;
  let cur = o;
  while (cur) {
    const known = memo.get(cur);
    if (known !== undefined) {
      ok = known;
      break;
    }
    path.push(cur);
    if (!cur.visible) {
      ok = false;
      break;
    }
    if (!cur.parent) {
      ok = (cur as THREE.Scene).isScene === true;
      break;
    }
    cur = cur.parent;
  }
  // nút nào trên đường đi cũng nhận cùng kết quả (một nút ẩn thì mọi nút con của nó đều ẩn)
  for (const n of path) memo.set(n, ok);
  return ok;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Vẽ chung bằng InstancedMesh
// ---------------------------------------------------------------------------------------------------------------

interface Batch {
  im: THREE.InstancedMesh;
  list: THREE.Mesh[];
  /** vật liệu của từng khối lúc dựng lô — khối nào bị gán vật liệu khác thì dựng lại các lô */
  mats: THREE.Material[];
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class InstanceBatcher {
  readonly root = new THREE.Group();
  private members = new Set<THREE.Mesh>();
  private batches: Batch[] = [];
  private dirty = false;

  constructor() {
    this.root.name = "instance-batches";
    this.root.userData.noNav = true;
    this.root.matrixAutoUpdate = false;
  }

  /** Đưa các khối vào vẽ chung (khối gốc bị ẩn). Trả về hàm gỡ ra. */
  add(meshes: THREE.Mesh[]): () => void {
    const mine = meshes.filter((m) => batchable(m) && !this.members.has(m));
    for (const m of mine) {
      this.members.add(m);
      m.visible = false;
      m.userData.batchHidden = true;
    }
    if (mine.length) this.dirty = true;
    return () => {
      for (const m of mine) {
        if (!this.members.delete(m)) continue;
        m.visible = true;
        delete m.userData.batchHidden;
      }
      if (mine.length) this.dirty = true;
    };
  }

  /** Đánh dấu cần chia lô lại (vd. ghế vừa đổi màu khi có người phát biểu). */
  invalidate() {
    this.dirty = true;
  }

  private rebuild() {
    for (const b of this.batches) {
      this.root.remove(b.im);
      b.im.dispose(); // chỉ huỷ bộ đệm vị trí; hình học + vật liệu là của khối gốc, dùng chung
    }
    this.batches = [];
    const groups = new Map<string, THREE.Mesh[]>();
    for (const m of this.members) {
      const key = `${geometryKey(m.geometry)}|${materialKey(m.material as THREE.Material)}|${+m.castShadow}${+m.receiveShadow}`;
      const list = groups.get(key);
      if (list) list.push(m);
      else groups.set(key, [m]);
    }
    for (const list of groups.values()) {
      const first = list[0];
      const im = new THREE.InstancedMesh(first.geometry, first.material as THREE.Material, list.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = first.castShadow;
      im.receiveShadow = first.receiveShadow;
      im.frustumCulled = false; // các bản sao rải khắp phòng và luôn di chuyển
      im.matrixAutoUpdate = false;
      this.root.add(im);
      this.batches.push({ im, list, mats: list.map((m) => m.material as THREE.Material) });
    }
    this.dirty = false;
  }

  /** Chép vị trí khối gốc vào các lô — gọi SAU khi cảnh đã cập nhật ma trận, TRƯỚC khi vẽ bóng và vẽ cảnh. */
  sync() {
    if (!this.dirty) {
      outer: for (const b of this.batches) {
        for (let i = 0; i < b.list.length; i++) {
          if (b.list[i].material !== b.mats[i]) {
            this.dirty = true;
            break outer;
          }
        }
      }
    }
    if (this.dirty) this.rebuild();
    const memo = new Map<THREE.Object3D, boolean>();
    for (const b of this.batches) {
      for (let i = 0; i < b.list.length; i++) {
        const m = b.list[i];
        b.im.setMatrixAt(i, shownInScene(m.parent, memo) ? m.matrixWorld : ZERO);
      }
      b.im.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this.members) {
      m.visible = true;
      delete m.userData.batchHidden;
    }
    this.members.clear();
    this.dirty = true;
    this.rebuild();
  }
}

const BatchContext = createContext<InstanceBatcher | null>(null);

/** Đặt trong <Canvas>: mọi khối đăng ký bên dưới được vẽ chung theo lô. */
export function InstanceBatchProvider({ children }: { children: ReactNode }) {
  const scene = useThree((s) => s.scene);
  const batcher = useMemo(() => new InstanceBatcher(), []);
  useLayoutEffect(() => {
    scene.add(batcher.root);
    const prev = scene.onBeforeRender;
    // three gọi hàm này ngay sau khi cập nhật ma trận cả cảnh và trước khi vẽ bóng → lô luôn khớp khung hình hiện tại
    scene.onBeforeRender = function (...args: Parameters<THREE.Scene["onBeforeRender"]>) {
      batcher.sync();
      prev.apply(this, args);
    };
    return () => {
      scene.onBeforeRender = prev;
      scene.remove(batcher.root);
      batcher.dispose();
    };
  }, [scene, batcher]);
  return <BatchContext.Provider value={batcher}>{children}</BatchContext.Provider>;
}

export function useInstanceBatcher() {
  return useContext(BatchContext);
}

/**
 * Đưa mọi khối lá bên dưới `ref` vào vẽ chung. `key` đổi (vd. màu ghế) thì đăng ký lại cho đúng lô.
 * Ngoài InstanceBatchProvider thì không làm gì (khối vẫn vẽ như thường).
 */
export function useBatchedMeshes(ref: RefObject<THREE.Object3D | null>, key?: unknown) {
  const batcher = useContext(BatchContext);
  useLayoutEffect(() => {
    const owner = ref.current;
    if (!batcher || !owner) return;
    const list: THREE.Mesh[] = [];
    owner.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
    });
    return batcher.add(list);
  }, [batcher, ref, key]);
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Gộp hẳn đồ đứng yên
// ---------------------------------------------------------------------------------------------------------------

function attributeKey(g: THREE.BufferGeometry) {
  const names = Object.keys(g.attributes).sort();
  return (
    (g.index ? "i" : "n") +
    names
      .map((n) => {
        const a = g.attributes[n] as THREE.BufferAttribute;
        return `${n}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array?.constructor?.name}`;
      })
      .join(",")
  );
}

/** Lật chiều tam giác (khối bị lật gương — tỉ lệ âm — thì sau khi nướng ma trận mặt trước thành mặt sau). */
function flipWinding(g: THREE.BufferGeometry) {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i + 2 < a.length; i += 3) {
      const t = a[i + 1];
      a[i + 1] = a[i + 2];
      a[i + 2] = t;
    }
    g.index.needsUpdate = true;
    return;
  }
  for (const name of Object.keys(g.attributes)) {
    const attr = g.attributes[name] as THREE.BufferAttribute;
    const n = attr.itemSize;
    const a = attr.array;
    for (let v = 0; v + 2 < attr.count; v += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (v + 1) * n + k;
        const i2 = (v + 2) * n + k;
        const t = a[i1];
        a[i1] = a[i2];
        a[i2] = t;
      }
    }
    attr.needsUpdate = true;
  }
}

const IDENTITY = new THREE.Matrix4();

function mergeStatic(root: THREE.Object3D): () => void {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const walk = (o: THREE.Object3D) => {
    // nhánh có cử động (cánh cửa…) hoặc đang ẩn thì để nguyên
    if (!o.visible || o.userData.dynamic || o.userData.noMerge) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && batchable(m)) {
      const key = `${materialKey(m.material as THREE.Material)}|${+m.castShadow}${+m.receiveShadow}|${attributeKey(m.geometry)}`;
      const list = groups.get(key);
      if (list) list.push(m);
      else groups.set(key, [m]);
    }
    for (const c of o.children) walk(c);
  };
  for (const c of root.children) walk(c);

  const created: THREE.Mesh[] = [];
  const hidden: THREE.Mesh[] = [];
  const mat4 = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      const g = m.geometry.clone();
      g.clearGroups();
      mat4.multiplyMatrices(inv, m.matrixWorld);
      if (!mat4.equals(IDENTITY)) g.applyMatrix4(mat4);
      if (mat4.determinant() < 0) flipWinding(g);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const first = list[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.name = "merged-static";
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.userData.noNav = true;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    created.push(mesh);
    for (const m of list) {
      m.visible = false;
      m.userData.batchHidden = true;
      hidden.push(m);
    }
  }
  return () => {
    for (const m of created) {
      root.remove(m);
      m.geometry.dispose();
    }
    for (const m of hidden) {
      m.visible = true;
      delete m.userData.batchHidden;
    }
  };
}

/**
 * Bọc đồ đứng yên: sau khi dựng xong thì gộp các khối cùng vật liệu. `depsKey` phải đổi mỗi khi nội dung bên trong
 * có thể đổi hình (kích thước bàn, chỗ ngồi…) — khi đó gỡ bản gộp cũ, gộp lại từ khối gốc.
 * Nhánh nào có cử động thì đánh dấu `userData={{ dynamic: true }}` để khỏi bị gộp.
 */
export function MergeStatic({ depsKey, children }: { depsKey: string; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    return mergeStatic(g);
  }, [depsKey]);
  return <group ref={ref}>{children}</group>;
}
