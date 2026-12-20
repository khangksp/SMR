import { io, type Socket } from 'socket.io-client';

import { getAuthToken, refreshAccessToken } from '@/utils/apiClient';
import { clientInfo } from '@/utils/clientInfo';
import { SOCKET_URL } from '@/utils/config';

/**
 * Socket.IO dùng chung toàn app — port từ SMR_FE/src/services/socketClient.ts.
 * - Kết nối kèm `auth: { token }` (access token, KHÔNG có "Bearer "), BE join sẵn room cá nhân
 *   `user_<id>` để nhận notification_created / support_request_created / meeting_status_changed.
 * - Phải `joinMeetingRoom(id)` mới nhận broadcast của 1 cuộc họp (điểm danh, phát biểu, biểu quyết,
 *   tài liệu, sơ đồ ghế...). Ghi dữ liệu vẫn qua REST, socket chỉ để nghe.
 */

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket'],
      // auth dạng hàm: lấy token MỚI NHẤT mỗi lần (re)connect
      auth: (cb) => {
        getAuthToken().then((token) => cb({ token: token ?? '', ...clientInfo(), ...presence }));
      },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    socket.on('connect', () => {
      console.log('🔌 [Socket] connected', socket?.id);
      if (presence) socket?.emit('presence', presence); // báo lại đang ở màn hình nào
    });
    socket.on('disconnect', (reason) => console.log('🔌 [Socket] disconnected:', reason));
    // BE từ chối connect khi token hết hạn/thu hồi → thử gia hạn rồi kết nối lại.
    socket.on('connect_error', async (err) => {
      console.warn('🔌 [Socket] connect_error:', err.message);
      const token = await refreshAccessToken();
      if (token && socket && !socket.connected) socket.connect();
    });
  }
  return socket;
}

/** Màn hình đang mở + app có đang ở trên màn hình không — cho trang Truy cập của khu quản trị. */
let presence: { path: string; visible: boolean } | null = null;

/** Báo màn hình hiện tại (đổi màn, app vào nền / trở lại). Chưa nối socket thì giữ lại, nối xong tự gửi. */
export function reportPresence(update: { path?: string; visible?: boolean }) {
  presence = {
    path: update.path ?? presence?.path ?? '/',
    visible: update.visible ?? presence?.visible ?? true,
  };
  if (socket?.connected) socket.emit('presence', presence);
}

export async function connectSocket(): Promise<Socket> {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

export interface SocketAck {
  status: 'ok' | 'error';
  message?: string;
  [key: string]: unknown;
}

/** Emit kèm ack `{status, message?}` theo quy ước handler socket của BE. */
export function emitWithAck<T extends SocketAck = SocketAck>(
  event: string,
  payload: Record<string, unknown>,
): Promise<T> {
  return new Promise((resolve) => {
    getSocket().emit(event, payload, (ack: T) => resolve(ack));
  });
}

export function joinMeetingRoom(meetingId: number) {
  return emitWithAck('join_meeting', { meeting_id: meetingId });
}

export function leaveMeetingRoom(meetingId: number) {
  return emitWithAck('leave_meeting', { meeting_id: meetingId });
}
