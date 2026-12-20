import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { speakingRequestService } from "@/services/speakingRequestService";
import type { SpeakingRequest } from "@/types";

export function useSpeakingQueue(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id?: number; queue: SpeakingRequest[] }>("speaking_queue_updated", (data) => {
    if (data.meeting_id && data.meeting_id !== meetingId) return;
    queryClient.setQueryData(["speaking-queue", meetingId], data.queue);
  });
  return useQuery({
    queryKey: ["speaking-queue", meetingId],
    queryFn: () => speakingRequestService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
