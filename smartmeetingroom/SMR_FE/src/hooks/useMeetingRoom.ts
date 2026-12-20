import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { joinMeetingRoom, leaveMeetingRoom } from "@/services/socketClient";

/** Những gì quyết định ai được nói / đang chia sẻ — rớt mạng là có thể lỡ mất lần đổi. */
const FLOOR_KEYS = ["speaking-queue", "mic-states", "screen-share", "meeting-participants", "meeting"];

/** Join room `meeting_<id>` khi mount, leave khi unmount — bắt buộc trước khi nhận broadcast. */
export function useMeetingRoom(meetingId: number) {
  const queryClient = useQueryClient();
  // Nối lại sau khi rớt mạng: hỏi lại máy chủ, khỏi giữ quyền nói cũ hay bỏ sót phiên chia sẻ vừa mở.
  useSocketEvent("connect", () => {
    for (const key of FLOOR_KEYS) {
      queryClient.invalidateQueries({ queryKey: [key, meetingId] }, { cancelRefetch: false });
    }
  });

  useEffect(() => {
    if (!Number.isFinite(meetingId)) return;
    joinMeetingRoom(meetingId);
    return () => {
      leaveMeetingRoom(meetingId);
    };
  }, [meetingId]);
}
