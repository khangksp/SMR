import { useEffect } from 'react';

import { joinMeetingRoom, leaveMeetingRoom } from '@/services/socketClient';

/** Join room `meeting_<id>` khi mở màn hình cuộc họp, leave khi rời — bắt buộc trước khi nhận
 * broadcast (điểm danh, phát biểu, biểu quyết, tài liệu, sơ đồ ghế, yêu cầu hỗ trợ...). */
export function useMeetingRoom(meetingId: number | null | undefined) {
  useEffect(() => {
    if (!meetingId || !Number.isFinite(meetingId)) return;
    joinMeetingRoom(meetingId).then((ack) => {
      if (ack?.status !== 'ok') console.warn('[Socket] join_meeting thất bại:', ack?.message);
    });
    return () => {
      leaveMeetingRoom(meetingId);
    };
  }, [meetingId]);
}
