import { useEffect } from 'react';

import { getSocket, joinMeetingRoom, leaveMeetingRoom } from '@/services/socketClient';

/** Join room `meeting_<id>` khi mở màn hình cuộc họp, leave khi rời — bắt buộc trước khi nhận
 * broadcast (điểm danh, phát biểu, biểu quyết, tài liệu, sơ đồ ghế, yêu cầu hỗ trợ...). */
export function useMeetingRoom(meetingId: number | null | undefined) {
  useEffect(() => {
    if (!meetingId || !Number.isFinite(meetingId)) return;
    const socket = getSocket();
    const join = () => {
      joinMeetingRoom(meetingId).then((ack) => {
        if (ack?.status !== 'ok') console.warn('[Socket] join_meeting thất bại:', ack?.message);
      });
    };
    if (socket.connected) join();
    // Rớt mạng rồi nối lại là một kết nối mới, máy chủ không còn giữ phòng cũ → phải vào lại
    socket.on('connect', join);
    return () => {
      socket.off('connect', join);
      leaveMeetingRoom(meetingId);
    };
  }, [meetingId]);
}
