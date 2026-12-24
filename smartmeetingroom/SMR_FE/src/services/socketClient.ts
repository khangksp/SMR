import { io, type Socket } from "socket.io-client";

import { getEmbeddedToken, refreshAccessToken } from "@/api/client";

// Để trống VITE_SOCKET_URL = nối cùng origin với trang web (qua Vite proxy /socket.io, xem vite.config.ts).
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

let socket: Socket | null = null;

/** Lazy singleton — chỉ tạo 1 kết nối Socket.IO dùng chung toàn app. */
/**
 * Các room cuộc họp đang cần nghe, đếm theo số chỗ đang dùng (trang chi tiết + vài tab cùng join
 * một room). Hai lỗi từng gặp (19/10): (1) kết nối lại sau khi BE khởi động lại / rớt mạng thì
 * server quên hết room đã join — không vào lại là không nhận `document_updated`... nữa, phải F5;
 * (2) rời một tab gọi leave làm rời luôn room trong khi trang vẫn đang mở.
 */
const meetingRooms = new Map<number, number>();

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      autoConnect: false,
      // Web xác thực bằng cookie phiên (HttpOnly) trình duyệt tự gửi kèm — JS không cầm token. Riêng trang họp nhúng
      // trong app thì gửi token app đưa vào. auth dạng hàm để lấy giá trị MỚI NHẤT mỗi lần (re)connect.
      withCredentials: true,
      auth: (cb) => {
        const token = getEmbeddedToken();
        cb(token ? { token, client: "web", ...presence } : { client: "web", ...presence });
      },
    });
    // Mỗi lần (re)connect: vào lại mọi room đang dùng + báo lại đang ở trang nào.
    socket.on("connect", () => {
      meetingRooms.forEach((_count, meetingId) => {
        socket?.emit("join_meeting", { meeting_id: meetingId }, () => undefined);
      });
      if (presence) socket?.emit("presence", presence);
    });
    // Rớt mạng thì thư viện tự nối lại (active). Hết active là BE từ chối vì phiên hết hạn (vd máy vừa ngủ dậy) →
    // gia hạn rồi tự nối, nếu không trang im luôn tới khi tải lại.
    socket.on("connect_error", async () => {
      if (socket?.active || getEmbeddedToken()) return; // nhúng trong app: MeetingCallPage xin app token mới
      if (await refreshAccessToken()) connectSocket();
    });
  }
  return socket;
}

/** Trang đang mở + tab có đang hiện không — cho trang Truy cập của khu quản trị (ai đang xem gì). */
let presence: { path: string; visible: boolean } | null = null;

/** Báo trang hiện tại (đổi trang, ẩn/hiện tab, nhịp định kỳ). Chưa nối socket thì giữ lại, nối xong tự gửi. */
export function reportPresence(path?: string) {
  presence = {
    path: path ?? presence?.path ?? window.location.pathname,
    visible: document.visibilityState === "visible",
  };
  const s = getSocket();
  if (s.connected) s.emit("presence", presence);
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.active) s.connect(); // không xét connected: gọi connect() lần nữa lúc đang nối dở là hỏng cả hai
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

export interface SocketAck {
  status: "ok" | "error";
  message?: string;
  [key: string]: unknown;
}

/** Emit kèm ack callback — khớp quy ước ack `{status, message?}` của mọi socket handler BE (API_DOCS.md mục 18.2). */
export function emitWithAck<T extends SocketAck = SocketAck>(
  event: string,
  payload: Record<string, unknown>,
): Promise<T> {
  return new Promise((resolve) => {
    getSocket().emit(event, payload, (ack: T) => resolve(ack));
  });
}

export function joinMeetingRoom(meetingId: number): Promise<SocketAck | null> {
  const count = meetingRooms.get(meetingId) ?? 0;
  meetingRooms.set(meetingId, count + 1);
  // Chưa kết nối thì handler "connect" ở trên sẽ join — emit ở đây sẽ bị đệm rồi gửi trùng.
  if (count > 0 || !getSocket().connected) return Promise.resolve(null);
  return emitWithAck("join_meeting", { meeting_id: meetingId });
}

export function leaveMeetingRoom(meetingId: number): Promise<SocketAck | null> {
  const count = meetingRooms.get(meetingId) ?? 0;
  if (count > 1) {
    meetingRooms.set(meetingId, count - 1);
    return Promise.resolve(null);
  }
  meetingRooms.delete(meetingId);
  if (!getSocket().connected) return Promise.resolve(null);
  return emitWithAck("leave_meeting", { meeting_id: meetingId });
}
