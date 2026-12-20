import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingRecordingService } from "@/services/meetingRecordingService";

export function useRecordings(meetingId: number) {
  const queryClient = useQueryClient();
  // BE phát khi STT đổi trạng thái/transcript của 1 bản ghi (services/aiMeeting.py)
  useSocketEvent<{ meeting_id: number }>("recording_updated", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["recordings", meetingId] });
  });
  return useQuery({
    queryKey: ["recordings", meetingId],
    queryFn: () => meetingRecordingService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
