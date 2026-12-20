import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingParticipantService } from "@/services/meetingParticipantService";

/**
 * Danh sách người tham dự + trạng thái điểm danh của từng người.
 *
 * Tự làm mới theo realtime: ai vừa điểm danh, ai vừa được thêm/bớt khỏi cuộc họp đều phải thấy ngay
 * — phòng 3D dựa vào đúng dữ liệu này để cho avatar XUẤT HIỆN khi người ta vào phòng và biến mất
 * khi họ rời đi. `attendance_updated` (máy chủ phát cả khi điểm danh lẫn khi thêm/bớt người) chỉ mang số
 * liệu tổng nên phải nạp lại danh sách, không thể vá tại chỗ.
 *
 * KHÔNG nạp lại theo `participant_joined` / `participant_left`: đó là vào/ra kênh realtime (mỗi máy vào 2
 * lần, rớt mạng nối lại cũng vào lại), danh sách không đổi gì. Trước đây nạp lại theo cả hai thì mỗi người
 * vào làm CẢ PHÒNG tải lại → số yêu cầu tăng theo bình phương số người (đo 19 người: ~2.900 lần tải lại
 * danh sách trong 6 phút, máy chủ 98% CPU).
 */
export function useMeetingParticipants(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id?: number }>("attendance_updated", (d) => {
    if (d?.meeting_id != null && d.meeting_id !== meetingId) return;
    refetchSoon(queryClient, meetingId);
  });

  return useQuery({
    queryKey: ["meeting-participants", meetingId],
    queryFn: () => meetingParticipantService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}

/** Hẹn nạp lại theo cuộc họp — dùng chung mọi nơi gọi hook (mỗi nơi nghe socket riêng). */
const pending = new Map<number, number>();

/**
 * Nạp lại danh sách sau 0,2–0,8 s (ngẫu nhiên): nhiều người điểm danh liền nhau chỉ nạp MỘT lần, và cả phòng
 * không cùng dội yêu cầu vào máy chủ đúng một thời điểm. Đang nạp dở thì dùng luôn lần đó (cancelRefetch).
 */
function refetchSoon(queryClient: QueryClient, meetingId: number) {
  if (pending.has(meetingId)) return;
  pending.set(
    meetingId,
    window.setTimeout(() => {
      pending.delete(meetingId);
      queryClient.invalidateQueries({ queryKey: ["meeting-participants", meetingId] }, { cancelRefetch: false });
    }, 200 + Math.random() * 600),
  );
}

/**
 * Điểm danh, hình thức tham dự, phản hồi thư mời đều hiện ở NHIỀU nơi (tab Tổng quan, tab Điểm danh,
 * danh sách vắng mặt) với cache riêng. Sau khi chính mình bấm, làm mới cả ba ngay — không trông vào
 * socket `attendance_updated` (mất kết nối realtime là tab kia đứng yên ở trạng thái cũ).
 */
export function invalidateAttendanceViews(queryClient: QueryClient, meetingId: number) {
  queryClient.invalidateQueries({ queryKey: ["attendance", meetingId] });
  queryClient.invalidateQueries({ queryKey: ["meeting-participants", meetingId] });
  queryClient.invalidateQueries({ queryKey: ["meeting-absentees", meetingId] });
}
