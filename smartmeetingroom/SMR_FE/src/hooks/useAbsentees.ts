import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingParticipantService } from "@/services/meetingParticipantService";

/**
 * Danh sách vắng mặt kèm lý do.
 *
 * Lấy từ BE chứ không lọc ở client: "vắng" gồm cả người TỪ CHỐI lời mời lẫn người bị đánh dấu
 * vắng lúc điểm danh — để một chỗ định nghĩa thì web và app không nói hai kiểu.
 */
export function useAbsentees(meetingId: number, enabled = true) {
  const queryClient = useQueryClient();

  useSocketEvent<{ meeting_id?: number }>("attendance_updated", (d) => {
    if (d?.meeting_id != null && d.meeting_id !== meetingId) return;
    queryClient.invalidateQueries({ queryKey: ["meeting-absentees", meetingId] });
  });

  return useQuery({
    queryKey: ["meeting-absentees", meetingId],
    queryFn: () => meetingParticipantService.listAbsentees(meetingId),
    enabled: enabled && Number.isFinite(meetingId),
  });
}
