import { useQuery } from "@tanstack/react-query";

import { votingSessionService } from "@/services/votingSessionService";

export function useVotingSessions(meetingId: number) {
  return useQuery({
    queryKey: ["voting-sessions", meetingId],
    queryFn: () => votingSessionService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
