import { useQuery } from "@tanstack/react-query";

import { supportRequestService } from "@/services/supportRequestService";

export function useSupportRequests(meetingId: number) {
  return useQuery({
    queryKey: ["support-requests", meetingId],
    queryFn: () => supportRequestService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
