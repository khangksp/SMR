import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { documentService } from "@/services/documentService";

export function useDocuments(meetingId: number) {
  const queryClient = useQueryClient();
  // Ai đó upload/duyệt/góp ý/nộp bản mới → tải lại ngay (BE emit document_updated vào room cuộc họp).
  useSocketEvent<{ meeting_id: number; document_id: number }>("document_updated", (data) => {
    if (data.meeting_id === meetingId) {
      queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
      queryClient.invalidateQueries({ queryKey: ["document", meetingId, data.document_id] });
    }
  });
  return useQuery({
    queryKey: ["documents", meetingId],
    queryFn: () => documentService.list(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
