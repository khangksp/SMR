/**
 * Phối hợp giữa cảnh 3D và lớp phủ phía trên (kẹp tài liệu) — file này không kéo theo three.js nên màn họp
 * import được; phía cảnh 3D nghe qua RenderPauseGate.
 *
 * 1. Tạm ngừng vẽ trong lúc lớp phủ chạy hoạt ảnh cần thật mượt (máy quay của kẹp tài liệu đang lăn phóng / lia) —
 *    nhường card đồ hoạ cho hoạt ảnh đó chạy đủ tần số quét màn hình.
 * 2. "Nền kính mờ": lớp phủ đưa một <canvas> → mỗi khung cảnh 3D vừa vẽ được chép vào đó (làm mờ + tối nhẹ).
 *    Lớp phủ vẫn ĐẶC (không trong suốt) nên trình duyệt khỏi trộn / làm mờ cả màn hình mỗi khung hình — làm mờ
 *    thật bằng backdrop-filter đo trên card Intel UHD hụt khung gấp mấy lần.
 */
let holds = 0;
const pauseListeners = new Set<(paused: boolean) => void>();
let backdrop: HTMLCanvasElement | null = null;
const backdropListeners = new Set<(target: HTMLCanvasElement | null) => void>();

function change(delta: number) {
  const before = holds > 0;
  holds = Math.max(0, holds + delta);
  const after = holds > 0;
  if (before !== after) pauseListeners.forEach((l) => l(after));
}

/** Xin dừng vẽ; gọi hàm trả về để thôi (nhiều nơi cùng xin thì chỉ vẽ lại khi tất cả đã thôi). */
export function hold3DRender(): () => void {
  change(1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    change(-1);
  };
}

/** Nghe dừng / chạy (gọi ngay một lần với trạng thái hiện tại); trả về hàm thôi nghe. */
export function on3DRenderPause(cb: (paused: boolean) => void) {
  pauseListeners.add(cb);
  cb(holds > 0);
  return () => {
    pauseListeners.delete(cb);
  };
}

/** Lớp phủ đưa canvas nhận ảnh nền kính mờ (null = thôi). */
export function set3DBackdrop(target: HTMLCanvasElement | null) {
  if (backdrop === target) return;
  backdrop = target;
  backdropListeners.forEach((l) => l(target));
}

/** Cảnh 3D nghe canvas nền kính mờ (gọi ngay một lần với canvas hiện tại); trả về hàm thôi nghe. */
export function on3DBackdrop(cb: (target: HTMLCanvasElement | null) => void) {
  backdropListeners.add(cb);
  cb(backdrop);
  return () => {
    backdropListeners.delete(cb);
  };
}
