import { useSyncExternalStore } from "react";

/** Mình đang cầm tài liệu nào, trang mấy, đọc hay nhìn quanh — ngay tại máy này (kẹp tài liệu trên màn họp). */
export type LocalReading =
  | { meetingId: number; reading: true; document_id: number; mode: "doc" | "peek"; trang: number }
  | { meetingId: number; reading: false };

let current: LocalReading | null = null;
const listeners = new Set<() => void>();

/**
 * Kẹp tài liệu báo trạng thái đọc của CHÍNH MÌNH cho cảnh 3D ngay lập tức — nhân vật của mình với lấy / lật trang /
 * hạ xuống / đặt lại cùng lúc với kẹp trên màn hình, không phải đợi máy chủ báo về (~0,2–1 giây). Người khác vẫn
 * thấy qua máy chủ như cũ.
 */
export function setLocalReading(next: LocalReading | null | ((cur: LocalReading | null) => LocalReading | null)) {
  const value = typeof next === "function" ? next(current) : next;
  if (value === current) return;
  current = value;
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** Trạng thái đọc tại máy này của cuộc họp `meetingId` (null = chưa mở kẹp lần nào ở đây → theo máy chủ). */
export function useLocalReading(meetingId: number) {
  return useSyncExternalStore(
    subscribe,
    () => (current?.meetingId === meetingId ? current : null),
    () => null,
  );
}
