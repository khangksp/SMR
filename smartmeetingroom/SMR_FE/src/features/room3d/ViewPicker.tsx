import { type MutableRefObject, useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { CloseOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { Button } from "antd";

import { fitFovToAspect } from "./LiveCamera";
import type { ViewDef, ViewKey } from "./rooms/types";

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

/**
 * Bảng chọn góc nhìn "kiểu Meet" mở ra khi bấm vào màn TV trong phòng (lúc TV chiếu lưới người dự): mỗi góc nhìn một
 * ô có ảnh xem trước, bấm ô nào thì camera chuyển sang góc đó.
 */
export function ViewPickerOverlay({
  tiles,
  current,
  onPick,
  onClose,
}: {
  tiles: PickerTile[];
  current: ViewKey;
  onPick: (key: ViewKey) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-label="Chọn góc nhìn"
      onClick={onClose}
      style={{
        position: "absolute",
        inset: 0,
        // trên cả nút "Tài liệu" của sân khấu (StageItemDock, zIndex 5)
        zIndex: 6,
        background: "rgba(10,12,16,0.78)",
        backdropFilter: "blur(3px)",
        display: "flex",
        flexDirection: "column",
        padding: "clamp(10px, 3%, 28px)",
        overflow: "auto",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, color: "#fff" }}>
        <span style={{ fontWeight: 600, fontSize: 15 }}>Chọn góc nhìn</span>
        <span style={{ color: "rgba(255,255,255,0.55)", fontSize: 12 }}>Bấm vào một ô để xem phòng từ góc đó</span>
        <Button
          type="text"
          aria-label="Đóng"
          icon={<CloseOutlined style={{ color: "#fff" }} />}
          style={{ marginLeft: "auto" }}
          onClick={onClose}
        />
      </div>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 42%), 1fr))",
          gap: 10,
          alignContent: "center",
          flex: 1,
          maxWidth: 980,
          width: "100%",
          margin: "0 auto",
        }}
      >
        {tiles.map((t) => {
          const active = t.key === current;
          return (
            <button
              key={t.key}
              type="button"
              disabled={t.offline}
              title={t.offline ? "Camera chưa có tín hiệu — thử lại sau" : undefined}
              onClick={() => onPick(t.key)}
              style={{
                position: "relative",
                padding: 0,
                border: `2px solid ${active ? "#8ab4f8" : "rgba(255,255,255,0.14)"}`,
                borderRadius: 12,
                overflow: "hidden",
                background: "#202124",
                cursor: t.offline ? "not-allowed" : "pointer",
                opacity: t.offline ? 0.6 : 1,
                aspectRatio: "16 / 9",
              }}
            >
              {t.image ? (
                <img src={t.image} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              ) : (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    color: "rgba(255,255,255,0.45)",
                    fontSize: 12,
                  }}
                >
                  {t.live ? <VideoCameraOutlined style={{ fontSize: 26 }} /> : "…"}
                  {t.offline && <span>Chưa có tín hiệu</span>}
                </div>
              )}
              <span
                style={{
                  position: "absolute",
                  left: 8,
                  bottom: 6,
                  padding: "2px 9px",
                  borderRadius: 999,
                  fontSize: 12,
                  color: "#fff",
                  background: "rgba(0,0,0,0.6)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {t.live && (
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: t.offline ? "#8c8c8c" : "#ff4d4f" }} />
                )}
                {t.label}
              </span>
              {active && (
                <span
                  style={{
                    position: "absolute",
                    right: 8,
                    top: 6,
                    padding: "1px 8px",
                    borderRadius: 999,
                    fontSize: 11,
                    color: "#202124",
                    background: "#8ab4f8",
                  }}
                >
                  Đang xem
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
