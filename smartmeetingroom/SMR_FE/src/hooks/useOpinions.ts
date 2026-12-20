import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { opinionService } from "@/services/opinionService";

export function useOpinions(meetingId: number) {
  const queryClient = useQueryClient();
  // BE phát khi có người gửi ý kiến mới (routes/opinion.py) → mọi người đang mở tab thấy ngay, không cần F5.
  useSocketEvent<{ meeting_id: number }>("opinion_updated", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["opinions", meetingId] });
  });
  return useQuery({
    queryKey: ["opinions", meetingId],
    queryFn: () => opinionService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
