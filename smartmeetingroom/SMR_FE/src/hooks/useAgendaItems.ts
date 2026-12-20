import { useQuery } from "@tanstack/react-query";

import { agendaItemService } from "@/services/agendaItemService";

export function useAgendaItems(meetingId: number) {
  return useQuery({
    queryKey: ["agenda-items", meetingId],
    queryFn: () => agendaItemService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
