import { useQuery, useQueryClient } from "@tanstack/react-query";

import { documentService, type Reader } from "@/services/documentService";

import { useSocketEvent } from "./useSocketEvent";



/** Ai đang mở đọc tài liệu trong phiên họp (dạng sách ở màn Trong cuộc họp) — nhân vật 3D của họ cầm sách.
 *  Máy chủ báo ngay khi có người mở/đóng; tải lại mỗi 30 giây để bỏ người đóng trình duyệt giữa chừng. */
export function useDocumentReaders(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id: number; readers: Reader[] }>("reading_updated", (d) => {
    if (d?.meeting_id === meetingId) queryClient.setQueryData(["reading", meetingId], d.readers);
  });
  return useQuery({
    queryKey: ["reading", meetingId],
    queryFn: () => documentService.readers(meetingId),
    refetchInterval: 30_000,
    enabled: Number.isFinite(meetingId),
  });
}
