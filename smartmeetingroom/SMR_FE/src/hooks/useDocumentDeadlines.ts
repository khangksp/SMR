import { useQuery, useQueryClient } from "@tanstack/react-query";

import { meetingService } from "@/services/meetingService";

import { useSocketEvent } from "./useSocketEvent";

export function useDocumentDeadlines(meetingId: number) {
  const queryClient = useQueryClient();

  // Chủ trì gia hạn ⇒ BE phát lại meeting_status_changed (trạng thái không đổi) — tải lại lịch sử.
  useSocketEvent<{ meeting_id: number }>("meeting_status_changed", (data) => {
    if (data.meeting_id === meetingId) {
      queryClient.invalidateQueries({ queryKey: ["documentDeadlines", meetingId] });
    }
  });

  return useQuery({
    queryKey: ["documentDeadlines", meetingId],
    queryFn: () => meetingService.getDocumentDeadlines(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
