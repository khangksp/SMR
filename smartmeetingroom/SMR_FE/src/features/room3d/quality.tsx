import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type * as THREE from "three";

/**
 * TỰ HẠ CHẤT LƯỢNG KHI KHUNG HÌNH TỤT (phòng 3D trên máy yếu).
 *
 * Ba mức:
 *  - cao  : độ nét tới 1,5× (màn hình sắc nét), bóng đổ vẽ lại mỗi khung hình;
 *  - vừa  : độ nét 1×, bóng đổ chỉ vẽ lại ~7 lần/giây (người ngồi cử động chậm nên mắt khó nhận ra);
 *  - thấp : độ nét 0,75× (màn hình thường) / 1× (màn hình mật độ cao như điện thoại), bóng đổ vẽ lại mỗi giây
 *           một lần. Không TẮT hẳn bóng: tắt/bật bóng bắt three dịch lại toàn bộ shader — máy yếu đứng hình ~2 giây.
 *           Bóng gần như đứng yên thì cũng gần như không tốn gì.
 *
 * Mức khởi đầu: mức đã chốt lần trước trên máy này (localStorage), chưa có thì đoán theo máy (trình vẽ phần mềm →
 * thấp; điện thoại, máy ≤4 nhân hoặc ≤4 GB RAM → vừa; còn lại → cao). Sau đó đo khung hình liên tục: 2 lần đo
 * liền (mỗi lần 2 giây) dưới 26 khung/giây thì hạ một mức; mượt ≥52 khung/giây suốt 8 giây thì thử nâng lại —
 * nâng lên rồi lại phải hạ thì giữ luôn mức thấp hơn, khỏi chập chờn.
 * Bỏ qua các khung bị dừng vẽ (kẹp tài liệu đang mở, chuyển tab) và vài giây ngay sau khi đổi mức (dịch lại shader).
 */

interface Tier {
  name: string;
  dpr: () => number;
  /** Bao lâu vẽ lại bóng một lần (giây); 0 = mỗi khung hình. */
  shadowEvery: number;
}

const hiDpi = () => (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) >= 1.75;
const TIERS: Tier[] = [
  { name: "thấp", dpr: () => (hiDpi() ? 1 : 0.75), shadowEvery: 1 },
  { name: "vừa", dpr: () => 1, shadowEvery: 0.15 },
  { name: "cao", dpr: () => Math.min(1.5, Math.max(1, window.devicePixelRatio || 1)), shadowEvery: 0 },
];
const TOP = TIERS.length - 1;
const STORE_KEY = "smr3d_quality";

const WINDOW_S = 2;
const WARMUP_S = 3;
const LOW_FPS = 26;
const HIGH_FPS = 52;

function guessTier(gl: THREE.WebGLRenderer): number {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved !== null && /^\d$/.test(saved)) return Math.min(TOP, Number(saved));
  } catch {
    /* chế độ riêng tư: không đọc được thì đoán */
  }
  let renderer = "";
  try {
    const ctx = gl.getContext();
    const ext = ctx.getExtension("WEBGL_debug_renderer_info");
    if (ext) renderer = String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  } catch {
    /* trình duyệt giấu tên card đồ hoạ */
  }
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)) return 0;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  if (mobile || (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4) return 1;
  return TOP;
}

// Độ nét phải đi qua prop `dpr` của <Canvas>: R3F áp lại prop đó mỗi lần Canvas dựng lại (dữ liệu realtime đổi là
// dựng lại), gọi setDpr thẳng sẽ bị đè. Kho nhỏ này để Room3DView đọc.
let qualityDpr: number | null = null;
const dprListeners = new Set<() => void>();
function setQualityDpr(v: number) {
  if (v === qualityDpr) return;
  qualityDpr = v;
  dprListeners.forEach((l) => l());
}
/** Độ nét bộ tự chỉnh đang chọn (null = chưa chọn, dùng mặc định của Canvas). */
export function useQualityDpr() {
  return useSyncExternalStore(
    (l) => {
      dprListeners.add(l);
      return () => dprListeners.delete(l);
    },
    () => qualityDpr,
  );
}

function save(tier: number) {
  try {
    localStorage.setItem(STORE_KEY, String(tier));
  } catch {
    /* bỏ qua */
  }
}

/** Đặt trong <Canvas>. Không vẽ gì — chỉnh độ nét và bóng đổ theo sức máy. */
export function QualityGovernor() {
  const gl = useThree((s) => s.gl);
  const setDpr = useThree((s) => s.setDpr);

  const st = useRef({
    tier: -1,
    sinceChange: 0,
    winTime: 0,
    winFrames: 0,
    bad: 0,
    good: 0,
    /** đã từng nâng lên rồi lại phải hạ → khoá trần ở mức này */
    ceiling: TOP,
    raised: false,
    shadowClock: 0,
    fps: 0,
  });

  const apply = (tier: number) => {
    const s = st.current;
    const t = TIERS[tier];
    s.tier = tier;
    s.sinceChange = 0;
    s.winTime = 0;
    s.winFrames = 0;
    s.bad = 0;
    s.good = 0;
    setQualityDpr(t.dpr());
    setDpr(t.dpr());
    gl.shadowMap.autoUpdate = t.shadowEvery === 0;
    gl.shadowMap.needsUpdate = true;
    (window as unknown as { __smr3dQuality?: unknown }).__smr3dQuality = { tier, name: t.name, fps: s.fps };
  };

  useEffect(() => {
    apply(guessTier(gl));
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  useFrame((_, dt) => {
    const s = st.current;
    if (s.tier < 0) return;
    const t = TIERS[s.tier];

    if (t.shadowEvery > 0) {
      s.shadowClock += dt;
      if (s.shadowClock >= t.shadowEvery) {
        s.shadowClock = 0;
        gl.shadowMap.needsUpdate = true;
      }
    }

    // khung bị dừng / tab ẩn / giật vì dịch shader: bỏ, đo lại từ đầu
    if (dt > 0.25) {
      s.winTime = 0;
      s.winFrames = 0;
      return;
    }
    s.sinceChange += dt;
    if (s.sinceChange < WARMUP_S) return;
    s.winTime += dt;
    s.winFrames += 1;
    if (s.winTime < WINDOW_S) return;

    const fps = s.winFrames / s.winTime;
    s.fps = Math.round(fps);
    s.winTime = 0;
    s.winFrames = 0;
    (window as unknown as { __smr3dQuality?: { fps: number } }).__smr3dQuality!.fps = s.fps;

    if (fps < LOW_FPS) {
      s.good = 0;
      if (++s.bad >= 2 && s.tier > 0) {
        if (s.raised) s.ceiling = s.tier - 1; // vừa nâng lên đã không kham nổi → đừng thử nâng nữa
        console.info(`[3D] Máy vẽ chậm (~${s.fps} khung/giây) → hạ chất lượng: ${TIERS[s.tier - 1].name}`);
        apply(s.tier - 1);
        save(s.tier);
      }
    } else if (fps >= HIGH_FPS) {
      s.bad = 0;
      if (++s.good >= 4 && s.tier < s.ceiling) {
        s.raised = true;
        console.info(`[3D] Máy vẽ mượt (~${s.fps} khung/giây) → thử nâng chất lượng: ${TIERS[s.tier + 1].name}`);
        apply(s.tier + 1);
        save(s.tier);
      }
    } else {
      s.bad = 0;
      s.good = 0;
    }
  });

  return null;
}
