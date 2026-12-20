import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { aiMeetingService } from "@/services/aiMeetingService";

export function useAiMeetingStatus(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id: number }>("recording_updated", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["ai-status", meetingId] });
  });
  return useQuery({
    queryKey: ["ai-status", meetingId],
    queryFn: () => aiMeetingService.status(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}

/** Nhiệm vụ BCTM: lần đầu chatbot phải kéo biên bản từ STT (~30s) → chỉ gọi khi người dùng mở tab,
 * không retry (404 = chưa có dữ liệu là bình thường). */
export function useBctmTasks(meetingId: number, enabled: boolean) {
  return useQuery({
    queryKey: ["ai-tasks", meetingId],
    queryFn: () => aiMeetingService.tasks(meetingId),
    enabled: enabled && Number.isFinite(meetingId),
    retry: false,
    staleTime: 60_000,
  });
}
