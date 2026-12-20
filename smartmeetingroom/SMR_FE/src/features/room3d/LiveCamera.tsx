import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

/**
 * Hình camera THẬT của phòng ghép vào cảnh 3D.
 *
 * Luồng MJPEG (BE chuyển từ RTSP của camera — xem SMR_BE/app/services/cameraRelay.py) được nạp vào
 * một thẻ <img> rồi dùng làm texture. Mỗi khung hình vẽ lại texture từ ảnh hiện tại của thẻ đó.
 */

/**
 * Thẻ <img> MJPEG gắn tạm vào trang (ẩn) — trình duyệt chỉ chắc chắn giải mã luồng khi ảnh nằm trong tài liệu.
 * DÙNG CHUNG theo url: màn TV trong phòng và góc "Camera thật" cùng đọc một luồng, không mở hai kết nối. Người dùng
 * cuối cùng thả ra thì gỡ thẻ (src = "") — đóng luồng, BE thấy hết người xem thì tự ngắt camera.
 */
const sharedStreams = new Map<string, { img: HTMLImageElement; users: number }>();

function acquireStreamImage(url: string): HTMLImageElement {
  let s = sharedStreams.get(url);
  if (!s) {
    const img = document.createElement("img");
    img.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    img.alt = "";
    document.body.appendChild(img);
    img.src = url;
    s = { img, users: 0 };
    sharedStreams.set(url, s);
  }
  s.users++;
  return s.img;
}

function releaseStreamImage(url: string) {
  const s = sharedStreams.get(url);
  if (!s) return;
  if (--s.users > 0) return;
  s.img.src = "";
  s.img.remove();
  sharedStreams.delete(url);
}

/** Thẻ ảnh của luồng `url` (dùng chung). `null` khi chưa có url. */
export function useStreamImage(url: string | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) {
      setImg(null);
      return;
    }
    setImg(acquireStreamImage(url));
    return () => releaseStreamImage(url);
  }, [url]);
  return img;
}

export const VIDEO_ASPECT = 16 / 9;
const forward = new THREE.Vector3();

/** Hướng nhìn lý tưởng (đã nắn) → chỗ trên ảnh gốc mà ống kính thật đưa hướng đó tới (cùng công thức cameraSolve.distort). */
const distortR = (r: number, k1: number, k2: number) => r * (1 + k1 * r * r + k2 * r ** 4);

/** Bán kính lý tưởng r sao cho distortR(r) = target (đi lên đơn điệu từ 0). null = không với tới. */
function undistortR(target: number, k1: number, k2: number): number | null {
  let prev = 0;
  for (let r = 0.002; r < 6; r += 0.002) {
    const v = distortR(r, k1, k2);
    if (v < prev) return null; // hàm đã quay đầu — phần ảnh xa hơn không bao giờ được vẽ
    if (v >= target) return r;
    prev = v;
  }
  return null;
}

/** Thông số dựng tấm hình camera thật: độ nắn dùng để HIỂN THỊ + tấm hình phải lớn cỡ nào để chứa đủ ảnh. */
export interface LensFit {
  /** tan nửa góc nhìn dọc của ống kính (đã căn) */
  tanHalf: number;
  k1: number;
  k2: number;
  /** tấm hình rộng / cao gấp bao nhiêu lần khung ống kính (để chứa phần rìa sau khi nắn) */
  sx: number;
  sy: number;
}

/**
 * Bước căn camera có thể ra hệ số méo quá mạnh ở rìa (căn bằng các điểm gần giữa ảnh): khi đó công thức nắn
 * "quay đầu" trước khi chạm mép ảnh ⇒ hai bên / góc ảnh không bao giờ được vẽ — hình bị cắt. Ở đây giảm độ nắn
 * vừa đủ để phủ hết cả góc ảnh (giữa ảnh gần như không đổi), rồi tính tấm hình cần nới bao nhiêu.
 */
export function fitLens(fovDeg: number, k1 = 0, k2 = 0, aspect = VIDEO_ASPECT): LensFit {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fovDeg / 2));
  const corner = tanHalf * Math.hypot(aspect, 1);
  let s = 1;
  if (undistortR(corner, k1, k2) === null) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (undistortR(corner, k1 * mid, k2 * mid) === null) hi = mid;
      else lo = mid;
    }
    s = lo;
  }
  const e1 = k1 * s;
  const e2 = k2 * s;
  const halfW = tanHalf * aspect;
  return {
    tanHalf,
    k1: e1,
    k2: e2,
    sx: (undistortR(halfW, e1, e2) ?? halfW) / halfW,
    sy: (undistortR(tanHalf, e1, e2) ?? tanHalf) / tanHalf,
  };
}

/**
 * Tấm hình trực tiếp dán ngay trước ống kính camera 3D, đo theo góc nhìn của ống kính thật (nên khi camera 3D
 * trùng vị trí + hướng với camera thật thì mọi điểm 3D rơi đúng chỗ trên hình thật). Tấm được nới thêm theo
 * `fit.sx/sy` để chứa đủ phần rìa sau khi nắn. Vẽ sau cùng, không bị vật 3D che; `opacity` 0 → chỉ còn 3D,
 * 1 → chỉ còn hình thật.
 */
export function LiveVideoPlane({ url, opacity, fit }: { url: string; opacity: number; fit: LensFit }) {
  const img = useStreamImage(url);
  const { camera } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const texture = useMemo(() => {
    const t = new THREE.Texture(img ?? undefined);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  }, [img]);
  useEffect(() => () => texture.dispose(), [texture]);
  // Mỗi điểm trên tấm hình là một hướng nhìn LÝ TƯỞNG; lấy màu ở chỗ ống kính thật làm méo hướng
  // đó tới (cùng công thức với bộ giải cameraSolve.distort) ⇒ hình ra thẳng như camera không méo.
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          map: { value: texture },
          opacity: { value: 1 },
          k1: { value: 0 },
          k2: { value: 0 },
          tanHalf: { value: 0.5 },
          aspect: { value: VIDEO_ASPECT },
          stretch: { value: new THREE.Vector2(1, 1) },
        },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform sampler2D map; uniform float opacity, k1, k2, tanHalf, aspect; uniform vec2 stretch; varying vec2 vUv;
          void main() {
            vec2 ndc = (vUv * 2.0 - 1.0) * stretch;
            vec2 p = vec2(ndc.x * aspect, ndc.y) * tanHalf;
            float r2 = dot(p, p);
            vec2 d = p * (1.0 + k1 * r2 + k2 * r2 * r2);
            vec2 uv = vec2(d.x / aspect, d.y) / tanHalf * 0.5 + 0.5;
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
            vec4 c = texture2D(map, uv);
            gl_FragColor = vec4(c.rgb, opacity);
            #include <colorspace_fragment>
          }`,
      }),
    [texture],
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const cam = camera as THREE.PerspectiveCamera;
    const d = 1;
    const h = 2 * d * fit.tanHalf;
    m.position.copy(cam.position).add(cam.getWorldDirection(forward).multiplyScalar(d));
    m.quaternion.copy(cam.quaternion);
    m.scale.set(h * VIDEO_ASPECT * fit.sx, h * fit.sy, 1);
    const ready = !!img && img.complete && img.naturalWidth > 0;
    m.visible = ready && opacity > 0.01;
    if (ready) texture.needsUpdate = true;
    material.uniforms.opacity.value = opacity;
    material.uniforms.k1.value = fit.k1;
    material.uniforms.k2.value = fit.k2;
    material.uniforms.tanHalf.value = fit.tanHalf;
    (material.uniforms.stretch.value as THREE.Vector2).set(fit.sx, fit.sy);
  });

  return (
    <mesh ref={mesh} renderOrder={900} frustumCulled={false} visible={false} material={material}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

/**
 * Đặt góc nhìn dọc (fov) cho camera 3D — góc "Camera thật" phải khớp ống kính camera thật.
 * `fit`: khi đang chiếu hình thật, nới góc nhìn (không đổi vị trí/hướng nên 3D vẫn khớp) cho thấy trọn tấm
 * hình theo cả 2 chiều, dù khung web rộng hay hẹp — nếu không phần rìa hình thật bị cắt mất.
 */
/** Khung đứng (điện thoại, sân khấu 4:5): mở rộng góc dọc để bề ngang vẫn thấy được như khung gần vuông — giữ
 * nguyên góc dọc thì khung hẹp chỉ còn thấy mỗi cái TV. Tối đa 80° cho đỡ méo hình. */
const PORTRAIT_REF_ASPECT = 1.2;
export function fitFovToAspect(fov: number, aspect: number) {
  if (aspect >= PORTRAIT_REF_ASPECT) return fov;
  const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const wide = (half * PORTRAIT_REF_ASPECT) / Math.max(aspect, 0.3);
  return Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(wide)));
}

export function FovRig({ fov, fit }: { fov: number; fit?: LensFit }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);
    let half = Math.tan(THREE.MathUtils.degToRad((fit ? fov : fitFovToAspect(fov, aspect)) / 2));
    if (fit) half = Math.max(half, fit.tanHalf * fit.sy, (fit.tanHalf * VIDEO_ASPECT * fit.sx) / aspect);
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half));
    cam.updateProjectionMatrix();
  }, [camera, fov, fit, size.width, size.height]);
  return null;
}
