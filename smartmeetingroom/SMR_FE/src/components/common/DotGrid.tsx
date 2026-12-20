import { useEffect, useRef } from "react";

interface DotGridProps {
  /** Khoảng cách giữa 2 chấm (px). */
  spacing?: number;
  /** Bán kính vùng "nổi" quanh con trỏ (px). */
  radius?: number;
  /** Màu chấm (không kèm alpha). */
  color?: string;
  className?: string;
}

/**
 * Lưới chấm phủ nền: chấm gần con trỏ nở to + sáng lên theo cụm, mờ dần ra xa; con trỏ dừng thì cụm
 * sáng vẫn còn, con trỏ rời trang thì tắt dần. pointer-events: none — không cản click.
 *
 * Tối ưu CPU: lớp chấm nền vẽ 1 lần vào canvas ẩn (chỉ vẽ lại khi resize); mỗi frame chỉ chép lớp nền
 * rồi vẽ ~150 chấm quanh con trỏ. Vòng lặp rAF tự DỪNG khi con trỏ đứng yên và hiệu ứng đã ổn định —
 * trang login không ăn CPU khi không ai rê chuột.
 */
export function DotGrid({ spacing = 26, radius = 150, color = "255, 255, 255", className }: DotGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let base: HTMLCanvasElement | null = null; // lớp chấm nền tĩnh
    const target = { x: -9999, y: -9999, active: false };
    const cursor = { x: -9999, y: -9999 };
    let glow = 0; // 0..1 — độ hiện của cụm sáng
    let raf = 0;
    let running = false;

    const drawBase = () => {
      base = document.createElement("canvas");
      base.width = canvas.width;
      base.height = canvas.height;
      const bctx = base.getContext("2d");
      if (!bctx) return;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.fillStyle = `rgba(${color}, 0.16)`;
      const offsetX = (width % spacing) / 2;
      const offsetY = (height % spacing) / 2;
      for (let y = offsetY; y <= height; y += spacing) {
        for (let x = offsetX; x <= width; x += spacing) {
          bctx.beginPath();
          bctx.arc(x, y, 1, 0, Math.PI * 2);
          bctx.fill();
        }
      }
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBase();
      frame(); // vẽ lại 1 lần sau resize
    };

    const frame = () => {
      cursor.x += (target.x - cursor.x) * 0.16;
      cursor.y += (target.y - cursor.y) * 0.16;
      glow += ((target.active ? 1 : 0) - glow) * 0.08;

      ctx.clearRect(0, 0, width, height);
      if (base) ctx.drawImage(base, 0, 0, width, height);

      if (glow > 0.005) {
        const offsetX = (width % spacing) / 2;
        const offsetY = (height % spacing) / 2;
        // chỉ duyệt các chấm trong ô vuông bao quanh vùng sáng
        const x0 = Math.max(offsetX, Math.floor((cursor.x - radius - offsetX) / spacing) * spacing + offsetX);
        const y0 = Math.max(offsetY, Math.floor((cursor.y - radius - offsetY) / spacing) * spacing + offsetY);
        const r2 = radius * radius;
        for (let y = y0; y <= Math.min(height, cursor.y + radius); y += spacing) {
          for (let x = x0; x <= Math.min(width, cursor.x + radius); x += spacing) {
            const dx = x - cursor.x;
            const dy = y - cursor.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= r2) continue;
            const k = 1 - Math.sqrt(d2) / radius;
            const t = k * k * (3 - 2 * k) * glow;
            ctx.beginPath();
            ctx.arc(x, y, 1 + 2.2 * t, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${color}, ${0.16 + 0.74 * t})`;
            ctx.fill();
          }
        }
      }
    };

    const settled = () =>
      Math.abs(target.x - cursor.x) < 0.3 &&
      Math.abs(target.y - cursor.y) < 0.3 &&
      Math.abs((target.active ? 1 : 0) - glow) < 0.005;

    const loop = () => {
      frame();
      if (settled()) {
        running = false;
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (running || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      target.x = e.clientX - rect.left;
      target.y = e.clientY - rect.top;
      target.active = true;
      wake();
    };
    const onLeave = () => {
      target.active = false;
      wake();
    };
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        running = false;
      } else {
        wake();
      }
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [spacing, radius, color]);

  return <canvas ref={canvasRef} className={className} aria-hidden style={{ pointerEvents: "none" }} />;
}
