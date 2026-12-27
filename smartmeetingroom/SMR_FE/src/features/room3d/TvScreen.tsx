import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

import { useStreamImage } from "./LiveCamera";
import type { TvScreenSpec } from "./rooms/types";

/** Một người trên lưới "kiểu Meet" của màn TV. */
export interface TvPerson {
  userId: number;
  name: string;
  /** Dự trực tuyến (không ngồi trong phòng) — gắn nhãn "Từ xa". */
  remote: boolean;
  speaking: boolean;
  micOn: boolean;
}

/** Màn hình đang được chia sẻ trong cuộc họp — chiếu lên TV thay cho camera / lưới người dự. */
export interface TvShare {
  /** null = có phiên chia sẻ nhưng hình chưa tới. */
  stream: MediaStream | null;
  /** Ai đang chia sẻ ("Bạn" nếu là mình). */
  name: string;
}

/** Tình trạng hình camera trên TV — Room3DView dựa vào đây để biết bấm TV thì mở camera hay mở màn hình họp phóng to. */
export type TvCameraState = "none" | "loading" | "ok" | "error";

/** Quá chừng này mà luồng camera chưa ra khung hình nào thì coi như camera không dùng được → chiếu lưới người dự. */
const CAMERA_TIMEOUT_MS = 10000;
/** Khung hình camera vẽ lên TV tối đa bao nhiêu lần mỗi giây (camera phụ ~10–15 hình/giây). */
const CAMERA_FPS = 12;
const TEX_W = 1024;

const AVATAR_COLORS = ["#1a73e8", "#e8710a", "#188038", "#a142f4", "#d93025", "#12863f", "#c5221f", "#9334e6", "#007b83", "#b06000"];

function initials(name: string) {
  const parts = name.replace(/\[[^\]]*\]/g, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Cắt chữ cho vừa bề ngang, thêm "…" nếu dài. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

/** Biểu tượng micro nhỏ: xanh khi đang mở, xám có gạch chéo khi tắt. */
function drawMic(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, on: boolean) {
  ctx.save();
  ctx.fillStyle = on ? "#34a853" : "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.arc(cx, cy, s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#fff";
  ctx.lineWidth = s * 0.16;
  ctx.lineCap = "round";
  roundRect(ctx, cx - s * 0.22, cy - s * 0.55, s * 0.44, s * 0.7, s * 0.22);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.05, s * 0.38, 0, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.33);
  ctx.lineTo(cx, cy + s * 0.55);
  ctx.stroke();
  if (!on) {
    ctx.strokeStyle = "#f28b82";
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.55, cy - s * 0.55);
    ctx.lineTo(cx + s * 0.55, cy + s * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

/** Chia lưới cho n ô 16:9 sao cho ô to nhất trong khung w × h. */
export function bestGrid(n: number, w: number, h: number, gap: number) {
  let best = { cols: 1, rows: 1, tw: 0, th: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let tw = (w - gap * (cols - 1)) / cols;
    let th = (h - gap * (rows - 1)) / rows;
    if (tw / th > 16 / 9) tw = (th * 16) / 9;
    else th = (tw * 9) / 16;
    if (tw > best.tw) best = { cols, rows, tw, th };
  }
  return best;
}

/** Màn hình kiểu Google Meet / Teams: mỗi người có mặt một ô, người đang nói viền sáng. Gợi ý bấm (`hint`) thay vào chỗ
 *  số người ở dòng đầu, không chiếm thêm chỗ — lưới phải đứng yên khi rê chuột vào. */
export function drawGrid(ctx: CanvasRenderingContext2D, W: number, H: number, title: string, people: TvPerson[], hint: string | null) {
  ctx.fillStyle = "#202124";
  ctx.fillRect(0, 0, W, H);

  const head = 46;
  ctx.textBaseline = "middle";
  ctx.font = "600 22px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillStyle = "#e8eaed";
  ctx.textAlign = "left";
  ctx.fillText(fitText(ctx, title, W * 0.6), 18, head / 2 + 2);
  ctx.font = "18px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillStyle = hint ? "#8ab4f8" : "#9aa0a6";
  ctx.textAlign = "right";
  ctx.fillText(hint ?? (people.length ? `${people.length} người có mặt` : "Chưa có ai có mặt"), W - 18, head / 2 + 2);

  if (!people.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#9aa0a6";
    ctx.font = "24px 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.fillText("Người dự điểm danh xong sẽ hiện ở đây", W / 2, H / 2);
  } else {
    const MAX = 16;
    const shown = people.length > MAX ? people.slice(0, MAX - 1) : people;
    const more = people.length - shown.length;
    const n = shown.length + (more > 0 ? 1 : 0);
    const pad = 14;
    const gap = 10;
    const areaH = H - head - pad;
    const g = bestGrid(n, W - pad * 2, areaH, gap);
    const gridW = g.cols * g.tw + (g.cols - 1) * gap;
    const gridH = g.rows * g.th + (g.rows - 1) * gap;
    const x0 = (W - gridW) / 2;
    const y0 = head + (areaH - gridH) / 2;

    for (let i = 0; i < n; i++) {
      const col = i % g.cols;
      const row = Math.floor(i / g.cols);
      // hàng cuối thiếu ô thì canh giữa
      const inRow = row === g.rows - 1 ? n - row * g.cols : g.cols;
      const rowX = x0 + ((g.cols - inRow) * (g.tw + gap)) / 2;
      const x = rowX + col * (g.tw + gap);
      const y = y0 + row * (g.th + gap);
      const r = Math.min(14, g.tw * 0.06);

      ctx.fillStyle = "#3c4043";
      roundRect(ctx, x, y, g.tw, g.th, r);
      ctx.fill();

      if (i === shown.length) {
        ctx.fillStyle = "#e8eaed";
        ctx.textAlign = "center";
        ctx.font = `600 ${Math.round(g.th * 0.22)}px 'Segoe UI', Roboto, Arial, sans-serif`;
        ctx.fillText(`+${more}`, x + g.tw / 2, y + g.th / 2);
        continue;
      }

      const p = shown[i];
      const radius = Math.min(g.th * 0.22, g.tw * 0.16);
      ctx.fillStyle = AVATAR_COLORS[p.userId % AVATAR_COLORS.length];
      ctx.beginPath();
      ctx.arc(x + g.tw / 2, y + g.th * 0.44, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = `600 ${Math.round(radius * 0.8)}px 'Segoe UI', Roboto, Arial, sans-serif`;
      ctx.fillText(initials(p.name), x + g.tw / 2, y + g.th * 0.44 + 1);

      // tên + nhãn từ xa ở mép dưới ô
      const fs = Math.max(12, Math.round(g.th * 0.1));
      ctx.font = `${fs}px 'Segoe UI', Roboto, Arial, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillStyle = "#e8eaed";
      const micS = fs * 0.7;
      const nameX = x + 10;
      const nameY = y + g.th - fs * 0.85;
      const tag = p.remote ? " · Từ xa" : "";
      ctx.fillText(fitText(ctx, p.name + tag, g.tw - 30 - micS * 2), nameX, nameY);
      drawMic(ctx, x + g.tw - micS - 8, y + micS + 8, micS, p.micOn);

      if (p.speaking) {
        ctx.strokeStyle = "#8ab4f8";
        ctx.lineWidth = Math.max(4, g.tw * 0.018);
        roundRect(ctx, x + 2, y + 2, g.tw - 4, g.th - 4, r);
        ctx.stroke();
      }
    }
  }
}

function drawHint(ctx: CanvasRenderingContext2D, W: number, H: number, hint: string) {
  ctx.font = "22px 'Segoe UI', Roboto, Arial, sans-serif";
  const tw = ctx.measureText(hint).width + 30;
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  roundRect(ctx, W - tw - 14, H - 48, tw, 36, 18);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hint, W - 14 - tw / 2, H - 29);
}

/** Một khung hình camera lên TV: phủ kín màn (cắt mép thừa), nhãn "Trực tiếp" và gợi ý bấm. */
function drawCamera(ctx: CanvasRenderingContext2D, W: number, H: number, img: HTMLImageElement, hint: string | null) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const k = Math.max(W / iw, H / ih);
  const dw = iw * k;
  const dh = ih * k;
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

  ctx.font = "600 26px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const label = "Trực tiếp";
  const lw = ctx.measureText(label).width + 54;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  roundRect(ctx, 16, 16, lw, 42, 21);
  ctx.fill();
  ctx.fillStyle = "#ff4d4f";
  ctx.beginPath();
  ctx.arc(39, 37, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(label, 56, 38);
  if (hint) drawHint(ctx, W, H, hint);
}

/** Có người chia sẻ màn hình nhưng hình chưa tới máy này. */
function drawShareWait(ctx: CanvasRenderingContext2D, W: number, H: number, name: string) {
  ctx.fillStyle = "#0b0d10";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e8eaed";
  ctx.font = "600 34px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(fitText(ctx, `${name} đang chia sẻ màn hình`, W - 60), W / 2, H / 2 - 20);
  ctx.fillStyle = "#9aa0a6";
  ctx.font = "24px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("Đang nhận hình…", W / 2, H / 2 + 28);
}

/**
 * Luồng màn hình chia sẻ → thẻ <video> ẩn làm nguồn cho texture. Trả về khi đã có khung hình đầu tiên, kèm tỉ lệ hình
 * (đổi theo khi người chia sẻ đổi cửa sổ).
 */
function useShareVideo(stream: MediaStream | null) {
  const [ready, setReady] = useState<{ video: HTMLVideoElement; aspect: number } | null>(null);
  useEffect(() => {
    if (!stream) return;
    const video = document.createElement("video");
    video.muted = true; // tiếng của màn hình chia sẻ phát qua thẻ <audio> riêng
    video.playsInline = true;
    // nằm trong khung nhìn (trong suốt) chứ không đẩy ra ngoài: điện thoại tự dừng video nằm ngoài màn hình
    video.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1";
    document.body.appendChild(video);
    const update = () => {
      if (video.videoWidth > 0) setReady({ video, aspect: video.videoWidth / video.videoHeight });
    };
    video.addEventListener("loadeddata", update);
    video.addEventListener("resize", update);
    video.srcObject = stream;
    video.play().catch(() => undefined);
    return () => {
      video.removeEventListener("loadeddata", update);
      video.removeEventListener("resize", update);
      video.srcObject = null;
      video.remove();
      setReady(null);
    };
  }, [stream]);
  return ready;
}

/** Hình chia sẻ đưa lên TV tối đa chừng này lần mỗi giây — đủ mượt cho trình chiếu mà không nặng máy. */
const SHARE_FPS = 20;

/**
 * Texture lấy hình từ <video>. Không dùng cách cập nhật sẵn của THREE.VideoTexture (requestVideoFrameCallback): trình
 * duyệt có thể không gọi với video ẩn, và sau dispose() thì ngắt hẳn → TV đen. Ở đây mỗi lần vẽ tự xem video có khung
 * hình mới chưa.
 */
class ShareTexture extends THREE.VideoTexture {
  private lastTime = -1;
  private lastUpload = 0;

  constructor(video: HTMLVideoElement) {
    super(video);
    super.dispose(); // huỷ lịch requestVideoFrameCallback mà lớp cha vừa đăng ký
  }

  override update() {
    const video = this.image as HTMLVideoElement;
    const now = performance.now();
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.currentTime === this.lastTime) return;
    if (now - this.lastUpload < 1000 / SHARE_FPS) return;
    this.lastTime = video.currentTime;
    this.lastUpload = now;
    this.needsUpdate = true;
  }
}

/** Hình chia sẻ đặt vừa khít trong mặt TV (không cắt mép, chừa viền đen) — nét theo đúng cỡ hình gốc. */
function ShareSurface({ video, aspect, width, height }: { video: HTMLVideoElement; aspect: number; width: number; height: number }) {
  const texture = useMemo(() => {
    const t = new ShareTexture(video);
    t.colorSpace = THREE.SRGBColorSpace;
    // thu nhỏ theo nhiều cỡ: đứng xa TV thì chữ không bị lấp lánh
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8;
    return t;
  }, [video]);
  useEffect(() => () => texture.dispose(), [texture]);
  const w = Math.min(width, height * aspect);
  return (
    <mesh position={[0, 0, 0.003]} scale={[w, w / aspect, 1]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
}

/** Dòng "Bấm để xem lớn" nổi ở góc dưới TV khi rê chuột vào lúc đang chiếu màn hình chia sẻ. */
function HintTag({ text, width, height }: { text: string; width: number; height: number }) {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 420;
    c.height = 60;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "rgba(0,0,0,0.75)";
      roundRect(ctx, 0, 0, 420, 60, 30);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "600 30px 'Segoe UI', Roboto, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 210, 32);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  const w = width * 0.36;
  const h = w / 7;
  return (
    <mesh position={[0, -height / 2 + h, 0.006]} scale={[w, h, 1]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent toneMapped={false} />
    </mesh>
  );
}

/**
 * Lớp hiển thị dán lên mặt TV của phòng (`RoomScene.tvScreen`).
 *
 * - Có người chia sẻ màn hình → chiếu ngay màn hình đó, ưu tiên hơn mọi thứ khác.
 * - Có luồng camera thật và luồng chạy được → chiếu hình trực tiếp (thay cho ô "Trực tiếp" nổi ở góc trước đây).
 * - Không có camera, hoặc camera không ra hình sau CAMERA_TIMEOUT_MS / báo lỗi → lưới người đang có mặt kiểu Meet.
 *
 * Nằm NGOÀI MergeStatic (cảnh tĩnh bị gộp) vì texture đổi liên tục. Bấm vào thì gọi `onClick` (Room3DView quyết định
 * mở màn hình chia sẻ / camera lớn hay màn hình họp phóng to).
 */
export function TvScreen({
  spec,
  streamUrl,
  title,
  people,
  share = null,
  onClick,
  onCameraState,
}: {
  spec: TvScreenSpec;
  streamUrl: string | null;
  title: string;
  people: TvPerson[];
  share?: TvShare | null;
  onClick?: () => void;
  onCameraState?: (s: TvCameraState) => void;
}) {
  const img = useStreamImage(streamUrl);
  const shared = useShareVideo(share?.stream ?? null);
  const [camState, setCamState] = useState<TvCameraState>(streamUrl ? "loading" : "none");
  const [hovered, setHovered] = useState(false);

  // Theo dõi luồng: ra khung hình đầu tiên → ok; báo lỗi hoặc quá hạn → error (chuyển sang lưới người dự).
  useEffect(() => {
    if (!streamUrl || !img) {
      setCamState(streamUrl ? "loading" : "none");
      return;
    }
    setCamState(img.naturalWidth > 0 ? "ok" : "loading");
    const onErr = () => setCamState("error");
    img.addEventListener("error", onErr);
    const started = performance.now();
    const timer = window.setInterval(() => {
      if (img.naturalWidth > 0) {
        setCamState("ok");
        window.clearInterval(timer);
      } else if (performance.now() - started > CAMERA_TIMEOUT_MS) {
        setCamState("error");
        window.clearInterval(timer);
      }
    }, 400);
    return () => {
      img.removeEventListener("error", onErr);
      window.clearInterval(timer);
    };
  }, [img, streamUrl]);

  const stateCb = useRef(onCameraState);
  useLayoutEffect(() => {
    stateCb.current = onCameraState;
  });
  useEffect(() => {
    stateCb.current?.(camState);
  }, [camState]);

  const texH = Math.round((TEX_W * spec.height) / spec.width);
  const { canvas, ctx, texture } = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = TEX_W;
    c.height = texH;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { canvas: c, ctx: c.getContext("2d"), texture: t };
  }, [texH]);
  useEffect(() => () => texture.dispose(), [texture]);

  const showCamera = camState === "ok" && !!img;
  // Chưa có khung hình camera nào (đang nối lần đầu, camera tắt, mất mạng, đang thử lại sau lỗi) → TV chiếu lưới
  // người dự, có hình là chuyển sang camera. Đã có hình mà luồng đang nối lại (vé xem đổi mỗi 8 phút) thì giữ
  // nguyên khung hình cuối — không nháy sang lưới rồi lại về camera.
  const hadFrame = useRef(false);
  const lostCamera = camState === "none" || camState === "error";
  const hint = onClick && hovered ? "Bấm để xem lớn" : null;

  // Lưới người dự: chỉ vẽ lại khi dữ liệu đổi (không tốn gì mỗi khung hình).
  useEffect(() => {
    if (!ctx) return;
    if (share) {
      // nền phía sau hình chia sẻ: viền đen hai bên, hoặc dòng "đang nhận hình" khi hình chưa tới
      if (shared) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else drawShareWait(ctx, canvas.width, canvas.height, share.name);
      hadFrame.current = false; // chia sẻ xong thì vẽ lại lưới / camera từ đầu
      texture.needsUpdate = true;
      return;
    }
    if (showCamera) return;
    if (lostCamera) hadFrame.current = false;
    if (hadFrame.current) return;
    drawGrid(ctx, canvas.width, canvas.height, title, people, hint);
    texture.needsUpdate = true;
  }, [share, shared, lostCamera, showCamera, ctx, canvas, texture, title, people, hint]);

  // Camera: vẽ khung hình mới ~CAMERA_FPS lần/giây.
  const last = useRef(0);
  useFrame((state) => {
    if (share || !showCamera || !ctx || !img) return;
    const t = state.clock.elapsedTime;
    if (t - last.current < 1 / CAMERA_FPS) return;
    last.current = t;
    drawCamera(ctx, canvas.width, canvas.height, img, hint);
    hadFrame.current = true;
    texture.needsUpdate = true;
  });

  useEffect(() => {
    if (!onClick) return;
    document.body.style.cursor = hovered ? "pointer" : "";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hovered, onClick]);

  return (
    <group
      position={spec.center}
      rotation={[0, spec.rotationY, 0]}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
      onPointerOver={
        onClick
          ? (e) => {
              e.stopPropagation();
              setHovered(true);
            }
          : undefined
      }
      onPointerOut={onClick ? () => setHovered(false) : undefined}
    >
      <mesh>
        <planeGeometry args={[spec.width, spec.height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      {share && shared && (
        <ShareSurface video={shared.video} aspect={shared.aspect} width={spec.width} height={spec.height} />
      )}
      {share && hovered && onClick && <HintTag text="Bấm để xem lớn" width={spec.width} height={spec.height} />}
    </group>
  );
}
