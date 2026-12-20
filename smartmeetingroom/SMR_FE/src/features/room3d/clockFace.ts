import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

const SIZE = 256;
const INK = "#2b2d31";

/** Vẽ mặt đồng hồ (vạch giờ/phút + 3 kim) theo giờ `now`. */
function drawFace(ctx: CanvasRenderingContext2D, now: Date) {
  const c = SIZE / 2;
  ctx.clearRect(0, 0, SIZE, SIZE);

  ctx.fillStyle = "#fbfbf8";
  ctx.beginPath();
  ctx.arc(c, c, c - 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineCap = "butt";
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2;
    const isHour = i % 5 === 0;
    ctx.lineWidth = isHour ? 6 : 2;
    const r1 = c - (isHour ? 26 : 16);
    const r2 = c - 8;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
    ctx.stroke();
  }

  const hand = (angleDeg: number, length: number, tail: number, width: number, color: string) => {
    const a = ((angleDeg - 90) * Math.PI) / 180;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(c - Math.cos(a) * tail, c - Math.sin(a) * tail);
    ctx.lineTo(c + Math.cos(a) * length, c + Math.sin(a) * length);
    ctx.stroke();
  };
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  hand(h * 30, c * 0.5, 0, 10, INK); // kim giờ
  hand(m * 6, c * 0.72, 0, 7, INK); // kim phút
  hand(s * 6, c * 0.78, c * 0.16, 3, "#c0392b"); // kim giây (có đuôi như đồng hồ thật)

  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(c, c, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c0392b";
  ctx.beginPath();
  ctx.arc(c, c, 3, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Mặt đồng hồ treo tường chạy theo GIỜ THẬT của máy người xem: mỗi khi sang giây mới thì vẽ lại canvas
 * (kim giây nhảy từng nấc như đồng hồ treo tường thật). Phải gọi bên trong <Canvas>.
 */
export function useLiveClockTexture() {
  const face = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    drawFace(ctx, new Date());
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { ctx, texture };
  }, []);
  useEffect(() => () => face?.texture.dispose(), [face]);

  const lastSecond = useRef(-1);
  useFrame(() => {
    if (!face) return;
    const now = new Date();
    const sec = now.getSeconds();
    if (sec === lastSecond.current) return;
    lastSecond.current = sec;
    drawFace(face.ctx, now);
    face.texture.needsUpdate = true;
  });

  return face?.texture ?? null;
}
