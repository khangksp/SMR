import { addAfterEffect, useThree } from "@react-three/fiber";
import { useEffect } from "react";

import { on3DBackdrop, on3DRenderPause } from "./renderPause";

/** Ảnh nền vẽ ở 1/3 cỡ hiển thị rồi để trình duyệt phóng lên: rẻ mà vẫn mịn (phóng gấp 5–7 lần thì mắt thấy lưới
 *  "nếp gấp" của phép nội suy cách nhau đúng ngần ấy điểm ảnh). */
const BACKDROP_SCALE = 3;

/** Vẽ khung hình 3D vừa dựng vào `dst` (phủ kín khung của nó, kiểu object-fit: cover): làm mờ, tối nhẹ, tối dần ra
 *  mép (để tờ giấy ở giữa nổi lên). */
function drawBackdrop(src: HTMLCanvasElement, dst: HTMLCanvasElement) {
  const w = Math.max(2, Math.round((dst.clientWidth || src.clientWidth) / BACKDROP_SCALE));
  const h = Math.max(2, Math.round((dst.clientHeight || src.clientHeight) / BACKDROP_SCALE));
  if (dst.width !== w || dst.height !== h) {
    dst.width = w;
    dst.height = h;
  }
  // alpha: false → canvas đặc, trình duyệt khỏi vẽ trang + cảnh 3D nằm khuất phía dưới
  const ctx = dst.getContext("2d", { alpha: false });
  if (!ctx || !src.width || !src.height) return;
  const k = Math.max(w / src.width, h / src.height);
  const dw = src.width * k;
  const dh = src.height * k;
  const pad = 10; // vẽ tràn ra ngoài cho mép ảnh mờ không bị viền tối
  ctx.filter = "blur(3.2px) saturate(1.12) brightness(0.7)";
  ctx.drawImage(src, (w - dw) / 2 - pad, (h - dh) / 2 - pad, dw + 2 * pad, dh + 2 * pad);
  ctx.filter = "none";
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, "rgba(0, 0, 0, 0)");
  g.addColorStop(1, "rgba(0, 0, 0, 0.42)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  dst.classList.add("is-ready");
}

/**
 * Đặt trong <Canvas>: điều khiển vòng vẽ theo `renderPause` bằng chính store của R3F (không re-render cả cảnh):
 * - đang có hoạt ảnh cần mượt ở lớp phủ → "never" (thôi vẽ);
 * - còn lại → "always" (đủ tần số màn hình); lớp phủ đang mở nền kính mờ thì mỗi khung vừa vẽ được chép (đã làm
 *   mờ) vào canvas của lớp phủ — người trong phòng cử động mượt như khi không mở kẹp.
 */
export function RenderPauseGate() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const setFrameloop = useThree((s) => s.setFrameloop);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    let paused = false;
    let target: HTMLCanvasElement | null = null;
    const draw = () => {
      if (target) drawBackdrop(gl.domElement, target);
    };
    const apply = () => {
      if (paused) {
        setFrameloop("never");
      } else {
        setFrameloop("always");
        invalidate(); // chuyển lại "always" không tự chạy lại vòng vẽ của R3F — phải xin một khung
      }
    };
    const offPause = on3DRenderPause((p) => {
      paused = p;
      apply();
    });
    const offBackdrop = on3DBackdrop((t) => {
      target = t;
      if (t) {
        // có ngay một ảnh (kể cả lúc đang tạm dừng) để nền kính mờ hiện liền khi kẹp vừa mở
        gl.render(scene, camera);
        draw();
      }
      apply();
    });
    // chép ngay sau khi R3F vẽ xong (bộ đệm WebGL còn nguyên khung vừa vẽ)
    const offAfter = addAfterEffect(draw);
    return () => {
      offPause();
      offBackdrop();
      offAfter();
    };
  }, [gl, scene, camera, setFrameloop, invalidate]);
  return null;
}
