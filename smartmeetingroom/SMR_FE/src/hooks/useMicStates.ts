import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { micStateService } from "@/services/micStateService";
import type { MicState } from "@/types";

export function useMicStates(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<MicState>("mic_state_changed", (data) => {
    if (data.meeting_id !== meetingId) return;
    queryClient.setQueryData<MicState[]>(["mic-states", meetingId], (old) => {
      if (!old) return [data];
      const exists = old.some((s) => s.id === data.id);
      return exists ? old.map((s) => (s.id === data.id ? data : s)) : [...old, data];
    });
  });
  return useQuery({
    queryKey: ["mic-states", meetingId],
    queryFn: () => micStateService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
