import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { screenShareService } from "@/services/screenShareService";
import type { ScreenShareSession } from "@/types";

export function useScreenShare(meetingId: number) {
  const queryClient = useQueryClient();
  // BE phát khi có người bắt đầu/dừng chia sẻ (routes/screenShare.py). Trước đây web không lắng nghe
  // → người xem không biết có phiên chia sẻ, MeetingStage không dựng <video> dù luồng WebRTC đã tới
  // (màn hình đen cho tới khi F5).
  useSocketEvent<ScreenShareSession>("screen_share_changed", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["screen-share", meetingId] });
  });
  return useQuery({
    queryKey: ["screen-share", meetingId],
    queryFn: () => screenShareService.getActive(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
