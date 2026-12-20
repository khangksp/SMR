import { useEffect, useState, useSyncExternalStore } from 'react';

/** Trạng thái phòng họp trực tuyến (trang web nhúng trong WebView báo về qua postMessage). */
export type CallState = {
  meetingId: number | null;
  /** Đã bấm "Vào họp" (WebView đang chạy). */
  inCall: boolean;
  /** Đang mở phòng họp 3D toàn màn hình (xoay ngang); false = thu nhỏ về thanh nghe dưới đáy. */
  room: boolean;
  ready: boolean;
  live: boolean;
  muted: boolean;
  /** Số người khác đang ở phòng trực tuyến / đã nối tiếng với mình. */
  online: number;
  connected: number;
  speaker: string | null;
  sharing: boolean;
  /** Đăng ký phát biểu của mình: chưa / đang chờ / được Chủ trì cho nói. */
  hand: 'none' | 'waiting' | 'accepted';
  /** Được mở mic không: Chủ trì, Thư ký, hoặc đang tới lượt phát biểu. Không thì ẩn hẳn nút mic. */
  canSpeak: boolean;
  /** Lượt của mình: đang tới lượt / kế tiếp sau người đang nói. */
  turn: 'none' | 'next' | 'now';
  /** Đang đợi ai nói xong. */
  waitingFor: string | null;
  recording: boolean;
  error: string | null;
};

const IDLE: CallState = {
  meetingId: null,
  inCall: false,
  room: false,
  ready: false,
  live: false,
  muted: true,
  online: 0,
  connected: 0,
  speaker: null,
  sharing: false,
  hand: 'none',
  canSpeak: false,
  turn: 'none',
  waitingFor: null,
  recording: false,
  error: null,
};

let state: CallState = IDLE;
const listeners = new Set<() => void>();

export function setCallState(patch: Partial<CallState> | null) {
  state = patch === null ? IDLE : { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Nút "Vào họp": vào phòng (nếu chưa) rồi mở phòng họp 3D. MeetingCallBar lo phần WebView. */
export function joinCall(meetingId: number) {
  if (state.inCall && state.meetingId === meetingId) setCallState({ room: true });
  else setCallState({ ...IDLE, meetingId, inCall: true, room: true });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/**
 * Mỗi cuộc họp chỉ MỘT thanh gọi họp được chạy WebView: cùng cuộc họp mở 2 lần (deep link / bấm thông báo khi đang ở
 * trong) thì ngăn điều hướng có 2 màn — nếu cả hai cùng chạy, 2 trang cùng một tài khoản giành nhau kết nối WebRTC
 * (bên kia nối lúc với trang này lúc với trang kia: một trang có tiếng, trang kia câm, có lúc kẹt "connecting").
 * Màn mở SAU CÙNG giữ quyền; nó đóng thì quyền về màn bên dưới.
 */
const owners = new Map<number, number[]>();
let nextOwnerId = 1;

export function useCallOwner(meetingId: number): boolean {
  const [id] = useState(() => nextOwnerId++);
  useEffect(() => {
    owners.set(meetingId, [...(owners.get(meetingId) ?? []), id]);
    listeners.forEach((l) => l());
    return () => {
      owners.set(meetingId, (owners.get(meetingId) ?? []).filter((x) => x !== id));
      listeners.forEach((l) => l());
    };
  }, [meetingId, id]);
  return useSyncExternalStore(subscribe, () => owners.get(meetingId)?.at(-1) === id);
}

export function useCallState(): CallState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Đang ở phòng họp trực tuyến của cuộc họp này → tab Phát biểu thôi tự ghi âm bằng micro của app (trang nhúng đã
 *  tự ghi lượt phát biểu bằng chính micro đang nói — hai bên cùng giành micro thì một bên bị câm). */
export function useInCall(meetingId: number) {
  const s = useCallState();
  return s.inCall && s.meetingId === meetingId;
}
