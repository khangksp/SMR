import { useQuery } from "@tanstack/react-query";

import { meetingService } from "@/services/meetingService";

export function useMeeting(meetingId: number) {
  return useQuery({
    queryKey: ["meeting", meetingId],
    queryFn: () => meetingService.get(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
