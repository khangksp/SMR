import { type CSSProperties, type MutableRefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AppstoreOutlined, CloseOutlined, TeamOutlined, VideoCameraOutlined } from "@ant-design/icons";

import { fitFovToAspect } from "./LiveCamera";
import { hold3DRender } from "./renderPause";
import type { ViewDef, ViewKey } from "./rooms/types";
import { bestGrid, drawGrid, type TvPerson } from "./TvScreen";

/** Chụp nhanh cảnh từ nhiều góc nhìn → ảnh JPEG (data URL) cho từng góc. */
export type SnapshotFn = (views: { key: string; def: ViewDef; fallbackTarget: [number, number, number] }[]) => Record<string, string>;

/**
 * Đặt trong <Canvas>: cung cấp hàm chụp cảnh từ một góc bất kỳ mà không đổi camera đang dùng — vẽ cảnh bằng một
 * camera tạm lên chính khung vẽ rồi sao ra ảnh nhỏ ngay trong cùng lượt (khung hình kế tiếp vẽ lại như cũ).
 */
export function SnapshotTaker({ apiRef }: { apiRef: MutableRefObject<SnapshotFn | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  useEffect(() => {
    apiRef.current = (views) => {
      const out: Record<string, string> = {};
      const aspect = size.width / Math.max(1, size.height);
      const w = 360;
      const h = Math.round(w / aspect);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) return out;
      const cam = new THREE.PerspectiveCamera(48, aspect, 0.05, 200);
      for (const { key, def, fallbackTarget } of views) {
        cam.position.set(...def.position);
        cam.up.set(...(def.up ?? [0, 1, 0]));
        cam.lookAt(...(def.target ?? fallbackTarget));
        cam.fov = fitFovToAspect(def.fov ?? 48, aspect); // cùng góc như khi xem thật (FovRig)
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
        gl.render(scene, cam);
        ctx.drawImage(gl.domElement, 0, 0, w, h);
        out[key] = c.toDataURL("image/jpeg", 0.82);
      }
      // trả khung vẽ về đúng góc đang xem ngay, khỏi nháy một khung hình góc lạ
      gl.render(scene, camera);
      return out;
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, gl, scene, camera, size]);
  return null;
}

export interface PickerTile {
  key: ViewKey;
  label: string;
  /** Ảnh xem trước (data URL hoặc khung hình camera). Chưa có thì hiện ô tối. */
  image?: string;
  live?: boolean;
  /** Camera thật đang mất tín hiệu → ô mờ, không bấm được */
  offline?: boolean;
}

const PAD = 14;
const GAP = 10;

/**
 * Màn hình TV phóng to: bấm TV thì màn hình lật từ dưới lên che trước mặt, đóng thì úp xuống (CSS `.tvm` ở index.css).
 * Mở ra thấy lưới người dự kiểu Meet trước; nút "Chọn góc nhìn" cho các góc nhìn bay ra từ chính nút đó.
 */
export function TvMonitorOverlay({
  title,
  people,
  tiles,
  current,
  onOpened,
  onPick,
  onClosed,
}: {
  title: string;
  people: TvPerson[];
  tiles: PickerTile[];
  current: ViewKey;
  /** Đã lật lên xong — lúc này mới nên làm việc nặng (chụp ảnh xem trước). */
  onOpened: () => void;
  onPick: (key: ViewKey) => void;
  /** Đã úp xuống xong — gỡ lớp phủ. */
  onClosed: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Đang lật lên thì tạm thôi vẽ phòng 3D phía sau, nhường card đồ hoạ cho hoạt ảnh
  const release = useRef<(() => void) | null>(null);
  useEffect(() => {
    release.current = hold3DRender();
    rootRef.current?.focus({ preventScroll: true });
    return () => release.current?.();
  }, []);

  const close = () => {
    release.current?.();
    setClosing(true);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useLayoutEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !size.w || !size.h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    ctx.scale(dpr, dpr);
    drawGrid(ctx, size.w, size.h, title, people, null);
  }, [size, title, people]);

  const g = bestGrid(tiles.length, size.w - PAD * 2, size.h - PAD * 2, GAP);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Màn hình phòng họp"
      tabIndex={-1}
      className={`tvm${closing ? " is-closing" : ""}${picking ? " is-picking" : ""}`}
    >
      <div className="tvm-dim" onClick={close} />
      <div
        className="tvm-panel"
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return;
          if (closing) return onClosed();
          release.current?.();
          onOpened();
        }}
      >
        <div ref={screenRef} className="tvm-screen">
          <canvas
            ref={canvasRef}
            className="tvm-meet"
            role="img"
            aria-label={`Người có mặt: ${people.map((p) => p.name).join(", ") || "chưa có ai"}`}
          />
          <div className="tvm-views" inert={!picking}>
            <div className="tvm-tiles" style={{ width: g.cols * g.tw + (g.cols - 1) * GAP + 1, gap: GAP }}>
              {tiles.map((t, i) => {
                const active = t.key === current;
                // Vị trí ô so với giữa màn hình → điểm xuất phát là nút "Chọn góc nhìn" ở giữa mép dưới
                const row = Math.floor(i / g.cols);
                const inRow = row === g.rows - 1 ? tiles.length - row * g.cols : g.cols;
                const dx = -((i % g.cols) - (inRow - 1) / 2) * (g.tw + GAP);
                const dy = size.h / 2 - (row - (g.rows - 1) / 2) * (g.th + GAP);
                return (
                  <button
                    key={t.key}
                    type="button"
                    className={`tvm-tile${active ? " is-active" : ""}`}
                    disabled={t.offline}
                    title={t.offline ? "Camera chưa có tín hiệu — thử lại sau" : undefined}
                    onClick={() => {
                      onPick(t.key);
                      close();
                    }}
                    style={{ width: g.tw, height: g.th, "--dx": `${dx}px`, "--dy": `${dy}px`, "--i": i } as CSSProperties}
                  >
                    {t.image ? (
                      <img src={t.image} alt="" />
                    ) : (
                      <span className="tvm-tile__empty">
                        {t.live ? <VideoCameraOutlined style={{ fontSize: 26 }} /> : "…"}
                        {t.offline && <span>Chưa có tín hiệu</span>}
                      </span>
                    )}
                    <span className="tvm-tile__name">
                      {t.live && <i style={{ background: t.offline ? "#8c8c8c" : "#ff4d4f" }} />}
                      {t.label}
                    </span>
                    {active && <span className="tvm-tile__now">Đang xem</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="tvm-bar">
          <button type="button" className="tvm-btn" onClick={() => setPicking((v) => !v)}>
            {picking ? <TeamOutlined /> : <AppstoreOutlined />}
            {picking ? "Về màn hình họp" : "Chọn góc nhìn"}
          </button>
          <button type="button" className="tvm-btn tvm-btn--close" aria-label="Đóng" onClick={close}>
            <CloseOutlined />
          </button>
        </div>
      </div>
    </div>
  );
}
