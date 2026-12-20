import {
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { hold3DRender } from "@/features/room3d/renderPause";

/** Phóng tối đa so với lúc nhìn cả bảng kẹp. */
const MAX_ZOOM = 4;
/** Độ nhạy con lăn: một nấc chuột (deltaY 100) ≈ tiến gần thêm 1,25 lần. */
const WHEEL_ZOOM = 0.0022;
/** Độ "bám" của máy quay theo đích (lớn = theo kịp nhanh): ~0,2 giây là tới nơi. */
const CAM_FOLLOW = 16;
/** Độ hãm khi thả chuột lúc đang lia — máy quay còn trôi theo đà rồi dừng hẳn sau ~1 giây. */
const CAM_GLIDE = 5;
/** Dừng ở mức phóng từ đây trở lên thì vẽ lại trang ở độ phân giải cao cho chữ khỏi nhoè. */
export const HI_RES_ZOOM = 1.15;

/**
 * Trạng thái máy quay. (s, x, y) là hình đang thấy, trượt dần về đích (ts, tx, ty); v = vận tốc lia (px/giây)
 * sau khi thả. left0/top0/w0/h0 = khung bảng kẹp lúc chưa phóng — đo MỘT lần mỗi lượt thao tác, vòng lặp vẽ không
 * đọc bố cục nữa (đọc bố cục ngay sau khi vừa đổi transform bắt trình duyệt tính lại style → khựng).
 */
type Cam = {
  s: number;
  x: number;
  y: number;
  ts: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  raf: number;
  last: number;
  left0: number;
  top0: number;
  w0: number;
  h0: number;
  measured: boolean;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function measure(c: Cam, el: HTMLElement) {
  if (c.measured) return;
  // transform-origin ở góc trên trái: mép đang thấy = mép gốc + phần đã dịch
  const r = el.getBoundingClientRect();
  c.left0 = r.left - c.x;
  c.top0 = r.top - c.y;
  c.w0 = el.offsetWidth;
  c.h0 = el.offsetHeight;
  c.measured = true;
}

type Flag = "zoomed" | "camOn" | "hiRes";

/**
 * "Máy quay" nhìn bảng kẹp tài liệu: lăn chuột = tiến lại gần / lùi ra đúng chỗ con trỏ, kéo (chuột hoặc một ngón)
 * = lia quanh tờ giấy, thả ra còn trôi theo đà; hai ngón = chụm / mở.
 *
 * Cho mượt theo tần số quét màn hình (60 / 120 Hz…): transform đặt thẳng vào DOM trong requestAnimationFrame,
 * React chỉ vẽ lại khi qua các mốc (bắt đầu / thôi phóng, dừng ở mức cần trang nét); trong lúc chuyển động bảng
 * kẹp mang `will-change: transform` để card đồ hoạ tự co giãn lớp đã vẽ, dừng hẳn mới bỏ đi cho trình duyệt vẽ lại
 * nét ở đúng mức phóng; phòng 3D phía sau (thấy qua lớp kính mờ) tạm thôi vẽ trong lúc máy quay chuyển động.
 * Không cho trình duyệt hiểu cú kéo là kéo-thả ảnh / bôi đen chữ (ảnh "ma" mờ đi theo chuột).
 */
export function useClipCamera(onStageResize?: (width: number, height: number) => void) {
  const cam = useRef<Cam>({ s: 1, x: 0, y: 0, ts: 1, tx: 0, ty: 0, vx: 0, vy: 0, raf: 0, last: 0, left0: 0, top0: 0, w0: 0, h0: 0, measured: false });
  const camRef = useRef<HTMLDivElement | null>(null);
  const pctRef = useRef<HTMLSpanElement | null>(null);
  const stageEl = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const resizeCb = useRef(onStageResize);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; t: number; moved: number } | null>(null);
  const pinch = useRef<{ d0: number; s0: number } | null>(null);
  /** Vừa kéo / chụm xong → bỏ qua cú click / vuốt kèm theo (không lật trang ngoài ý muốn). */
  const suppressClick = useRef(false);
  /** Đang xin phòng 3D thôi vẽ (từ lúc máy quay bắt đầu chuyển động tới lúc dừng hẳn). */
  const release3D = useRef<(() => void) | null>(null);

  const [zoomed, setZoomed] = useState(false);
  /** Máy quay rời vị trí gốc (đang phóng hoặc đang lùi về) → khung bảng cắt phần tràn. */
  const [camOn, setCamOn] = useState(false);
  /** Đang dừng ở mức phóng ≥ HI_RES_ZOOM → nơi dùng vẽ trang nét. */
  const [hiRes, setHiRes] = useState(false);
  const flags = useRef<Record<Flag, boolean>>({ zoomed: false, camOn: false, hiRes: false });

  useLayoutEffect(() => {
    resizeCb.current = onStageResize;
  }, [onStageResize]);

  /** Báo React chỉ khi thật sự đổi (mỗi mốc một lần, không phải mỗi khung hình). */
  const sync = useCallback((k: Flag, v: boolean) => {
    if (flags.current[k] === v) return;
    flags.current[k] = v;
    if (k === "zoomed") setZoomed(v);
    else if (k === "camOn") setCamOn(v);
    else setHiRes(v);
  }, []);

  const showPct = (s: number) => {
    if (pctRef.current) pctRef.current.textContent = `${Math.round(s * 100)}%`;
  };

  const kick = useCallback(() => {
    const c = cam.current;
    const el = camRef.current;
    if (c.raf || !el) return;
    measure(c, el);
    el.classList.add("is-moving");
    release3D.current ??= hold3DRender();
    c.last = performance.now();
    const tick = (now: number) => {
      const e = camRef.current;
      if (!e) {
        c.raf = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.0005, (now - c.last) / 1000));
      c.last = now;
      if (!drag.current) {
        if (Math.abs(c.vx) + Math.abs(c.vy) > 6) {
          c.tx += c.vx * dt;
          c.ty += c.vy * dt;
          const f = Math.exp(-dt * CAM_GLIDE);
          c.vx *= f;
          c.vy *= f;
        } else {
          c.vx = 0;
          c.vy = 0;
        }
      }
      // không lia ra ngoài bảng kẹp: phần đã phóng luôn phủ kín chỗ của bảng
      const tx = clamp(c.tx, c.w0 * (1 - c.ts), 0);
      const ty = clamp(c.ty, c.h0 * (1 - c.ts), 0);
      if (tx !== c.tx) c.vx = 0;
      if (ty !== c.ty) c.vy = 0;
      c.tx = tx;
      c.ty = ty;
      // trượt về đích theo hàm mũ của thời gian → mượt như nhau ở 60 hay 120 khung hình/giây
      const k = 1 - Math.exp(-dt * CAM_FOLLOW);
      c.s += (c.ts - c.s) * k;
      c.x += (c.tx - c.x) * k;
      c.y += (c.ty - c.y) * k;
      const settled =
        !drag.current &&
        !pinch.current &&
        !c.vx &&
        !c.vy &&
        Math.abs(c.ts - c.s) < 5e-4 * c.ts &&
        Math.abs(c.tx - c.x) < 0.25 &&
        Math.abs(c.ty - c.y) < 0.25;
      if (settled) {
        c.s = c.ts;
        c.x = c.tx;
        c.y = c.ty;
      }
      e.style.transform = c.s === 1 && !c.x && !c.y ? "" : `translate3d(${c.x}px, ${c.y}px, 0) scale(${c.s})`;
      if (!settled) {
        c.raf = requestAnimationFrame(tick);
        return;
      }
      c.raf = 0;
      c.measured = false;
      e.classList.remove("is-moving"); // trình duyệt vẽ lại nét ở mức phóng cuối
      release3D.current?.();
      release3D.current = null;
      sync("hiRes", c.s >= HI_RES_ZOOM);
      if (c.s === 1 && !c.x && !c.y) sync("camOn", false);
    };
    c.raf = requestAnimationFrame(tick);
  }, [sync]);

  /** Tiến / lùi máy quay tới mức `scale`, giữ nguyên điểm trên tờ giấy đang nằm dưới (cx, cy). */
  const zoomAt = useCallback(
    (cx: number, cy: number, scale: number) => {
      const el = camRef.current;
      if (!el) return;
      const c = cam.current;
      measure(c, el);
      const px = cx - c.left0;
      const py = cy - c.top0;
      // tính theo ĐÍCH (không theo hình đang trượt) để lăn liên tục vẫn bám đúng một điểm
      const lx = (px - c.tx) / c.ts;
      const ly = (py - c.ty) / c.ts;
      const ns = clamp(scale, 1, MAX_ZOOM);
      Object.assign(c, { ts: ns, tx: px - lx * ns, ty: py - ly * ns, vx: 0, vy: 0 });
      showPct(ns);
      sync("zoomed", ns > 1.01);
      if (ns > 1.001) sync("camOn", true);
      kick();
    },
    [kick, sync],
  );

  /** Lùi máy quay về nhìn cả bảng kẹp (`instant` = về ngay: đổi tài liệu, nhìn quanh phòng, mở lại). */
  const resetZoom = useCallback(
    (instant = false) => {
      const c = cam.current;
      // đang đứng yên ở gốc (lật trang khi chưa phóng): khỏi chạy vòng vẽ / bật tắt lớp đồ hoạ / dừng cảnh 3D vô ích
      if (!c.raf && c.ts === 1 && c.s === 1 && !c.x && !c.y) return;
      Object.assign(c, { ts: 1, tx: 0, ty: 0, vx: 0, vy: 0 });
      drag.current = null;
      pinch.current = null;
      showPct(1);
      sync("zoomed", false);
      const el = camRef.current;
      if (instant || !el) {
        cancelAnimationFrame(c.raf);
        Object.assign(c, { s: 1, x: 0, y: 0, raf: 0, measured: false });
        if (el) {
          el.style.transform = "";
          el.classList.remove("is-moving", "is-dragging");
        }
        release3D.current?.();
        release3D.current = null;
        sync("camOn", false);
      } else {
        kick();
      }
    },
    [kick, sync],
  );

  const onWheel = useCallback(
    (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest(".clip-tabs")) return; // danh sách thẻ vẫn cuộn được
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
      // chụm hai ngón trên bàn di chuột = ctrl + lăn với bước rất nhỏ → nhạy hơn
      const k = e.ctrlKey ? WHEEL_ZOOM * 4 : WHEEL_ZOOM;
      zoomAt(e.clientX, e.clientY, cam.current.ts * Math.exp(-e.deltaY * unit * k));
    },
    [zoomAt],
  );

  /** Gắn vào khung chứa bảng kẹp: nghe con lăn (không thụ động, để chặn cuộn / phóng của trình duyệt) + đổi cỡ. */
  const stageRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (stageEl.current === el) return;
      stageEl.current?.removeEventListener("wheel", onWheel);
      observer.current?.disconnect();
      observer.current = null;
      stageEl.current = el;
      if (!el) return;
      el.addEventListener("wheel", onWheel, { passive: false });
      observer.current = new ResizeObserver((entries) => {
        cam.current.measured = false;
        const r = entries[0]?.contentRect;
        if (r) resizeCb.current?.(r.width, r.height);
      });
      observer.current.observe(el);
    },
    [onWheel],
  );

  useEffect(
    () => () => {
      cancelAnimationFrame(cam.current.raf);
      observer.current?.disconnect();
      release3D.current?.();
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    suppressClick.current = false;
    // chữ / ảnh đang bị bôi đen thì cú kéo kế tiếp thành kéo-thả (ảnh mờ đi theo chuột) — bỏ chọn trước
    window.getSelection()?.removeAllRanges();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = cam.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: c.ts };
      drag.current = null;
      suppressClick.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (c.ts > 1.01) {
      if (e.pointerType === "mouse") e.preventDefault();
      measure(c, e.currentTarget);
      drag.current = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      c.vx = 0;
      c.vy = 0;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.classList.add("is-dragging");
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.current.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.d0);
      return;
    }
    const d = drag.current;
    if (!d) return;
    const now = performance.now();
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const c = cam.current;
    c.tx += dx;
    c.ty += dy;
    // vận tốc lia (px/giây), làm mượt — thả tay ra thì máy quay còn trôi theo đà này
    const dt = Math.max(8, now - d.t) / 1000;
    c.vx = c.vx * 0.5 + (dx / dt) * 0.5;
    c.vy = c.vy * 0.5 + (dy / dt) * 0.5;
    Object.assign(d, { x: e.clientX, y: e.clientY, t: now, moved: d.moved + Math.abs(dx) + Math.abs(dy) });
    if (d.moved > 4) suppressClick.current = true;
    kick();
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && pinch.current) {
      pinch.current = null;
      kick(); // cho vòng vẽ chạy tới lúc dừng hẳn (trước đó đang giữ vì còn chụm)
    }
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    e.currentTarget.classList.remove("is-dragging");
    // dừng tay một lúc rồi mới thả thì không trôi nữa
    if (performance.now() - d.t > 90) {
      cam.current.vx = 0;
      cam.current.vy = 0;
    }
    kick();
  };
  const isZoomed = useCallback(() => cam.current.ts > 1.01, []);
  // không cho trình duyệt bắt đầu kéo-thả (ảnh trang, chữ đã chọn)
  const onDragStart = (e: ReactDragEvent<HTMLDivElement>) => e.preventDefault();

  return {
    stageRef,
    camRef,
    pctRef,
    zoomed,
    camOn,
    hiRes,
    resetZoom,
    /** Đang phóng (đọc trong trình xử lý sự kiện, không dùng lúc vẽ). */
    isZoomed,
    suppressClick,
    camHandlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onDragStart },
  };
}
