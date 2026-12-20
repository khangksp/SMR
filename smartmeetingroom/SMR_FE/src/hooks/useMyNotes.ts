import { useQuery } from "@tanstack/react-query";

import { personalNoteService } from "@/services/personalNoteService";

export function useMyNotes(meetingId: number, documentId?: number) {
  return useQuery({
    queryKey: ["notes", meetingId, documentId ?? null],
    queryFn: () => personalNoteService.list(meetingId, documentId),
    enabled: Number.isFinite(meetingId),
  });
}
