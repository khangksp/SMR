import { useEffect, useMemo } from "react";
import * as THREE from "three";

/**
 * Nhãn tên người/ghế lơ lửng trên đầu mỗi chỗ ngồi, vẽ bằng canvas rồi dán lên sprite.
 *
 * KHÔNG dùng <Html> của drei ở đây: mỗi <Html> tự tạo một React root riêng, 19 chỗ ngồi là 19 root.
 * Khi đổi góc nhìn hoặc bật/tắt nhãn, chúng bị tháo đồng loạt giữa lúc React đang render và văng
 * "Attempted to synchronously unmount a root" rồi "removeChild: node is not a child of this node".
 * Sprite nằm hẳn trong cảnh WebGL nên không có DOM để tháo, lại nhẹ hơn nhiều và vẫn luôn quay mặt
 * về phía camera.
 */

const FONT_PX = 44;
const PAD_X = 22;
const PAD_Y = 14;

function makeLabelTexture(text: string, color: string): { texture: THREE.CanvasTexture; ratio: number } | null {
  const canvas = document.createElement("canvas");
  const measureCtx = canvas.getContext("2d");
  if (!measureCtx) return null;

  const font = `600 ${FONT_PX}px system-ui, "Segoe UI", Roboto, sans-serif`;
  measureCtx.font = font;
  const textWidth = measureCtx.measureText(text).width;

  canvas.width = Math.ceil(textWidth + PAD_X * 2);
  canvas.height = Math.ceil(FONT_PX + PAD_Y * 2);

  // Đổi kích thước canvas sẽ xoá sạch context, phải đặt lại font SAU khi resize.
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const r = canvas.height / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, r);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return { texture, ratio: canvas.width / canvas.height };
}

export function SeatLabel({
  text,
  color,
  position,
  height = 0.17,
  onTop = false,
}: {
  text: string;
  color: string;
  position: [number, number, number];
  /** Chiều cao nhãn trong không gian 3D (mét). */
  height?: number;
  /** Vẽ sau cùng, không bị gì che — biển tên đè lên hình camera thật. */
  onTop?: boolean;
}) {
  const label = useMemo(() => makeLabelTexture(text, color), [text, color]);

  // Texture canvas không tự giải phóng — phải dispose khi nhãn đổi/bị gỡ, nếu không đổi góc nhìn
  // vài lần là rò bộ nhớ GPU.
  useEffect(() => () => label?.texture.dispose(), [label]);

  if (!label) return null;
  return (
    <sprite position={position} scale={[height * label.ratio, height, 1]} renderOrder={onTop ? 1000 : 0}>
      <spriteMaterial map={label.texture} transparent depthWrite={false} depthTest={!onTop} />
    </sprite>
  );
}
