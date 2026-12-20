import { useQuery } from "@tanstack/react-query";

import { request } from "@/api/client";

export interface MeetingCameraTicket {
  available: boolean;
  reason?: string;
  /** Đường dẫn MJPEG kèm vé ngắn hạn (?t=) — dùng thẳng làm src của <img>. */
  stream_url?: string;
  snapshot_url?: string;
  expires_at?: number;
}

/**
 * Vé xem camera thật của phòng — chỉ có khi phòng gắn camera và cuộc họp đang diễn ra. Vé sống 10
 * phút, nên hỏi lại mỗi 8 phút (luồng đang mở không bị ngắt vì vé chỉ kiểm lúc mở luồng).
 */
export function useMeetingCamera(meetingId: number, enabled = true) {
  return useQuery({
    queryKey: ["meeting-camera", meetingId],
    queryFn: () => request<MeetingCameraTicket>({ method: "GET", url: `/meetings/${meetingId}/camera` }),
    enabled: enabled && Number.isFinite(meetingId),
    refetchInterval: 8 * 60 * 1000,
    staleTime: 7 * 60 * 1000,
    retry: false,
  });
}
