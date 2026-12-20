import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingMinutesService } from "@/services/meetingMinutesService";

export function useMeetingMinutes(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id: number }>("minutes_updated", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
  });
  return useQuery({
    queryKey: ["minutes", meetingId],
    queryFn: () => meetingMinutesService.get(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
