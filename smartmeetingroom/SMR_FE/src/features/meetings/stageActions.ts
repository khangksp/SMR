import { useSyncExternalStore } from "react";

/**
 * Nút Mic / Chia sẻ của sân khấu cho nơi khác gọi (popup "Tới lượt bạn"). Popup nằm ở cấp trang để ở thẻ nào cũng
 * hiện, còn mic và chia sẻ phải chạy qua kết nối của sân khấu — chưa mở thẻ Trong cuộc họp thì chưa có (null).
 */
export interface StageActions {
  openMic: () => void;
  startShare: () => void;
}

let current: StageActions | null = null;
const listeners = new Set<() => void>();

export function setStageActions(actions: StageActions | null) {
  current = actions;
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export const useStageActions = () => useSyncExternalStore(subscribe, () => current);

/** Trình duyệt này chia sẻ được màn hình không (điện thoại thì không). */
export const CAN_CAPTURE_SCREEN =
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
