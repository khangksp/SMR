import { request } from "@/api/client";
import type { ScreenShareSession } from "@/types";

export const screenShareService = {
  getActive(meetingId: number) {
    return request<ScreenShareSession | null>({
      method: "GET",
      url: `/meetings/${meetingId}/screen-share`,
    });
  },

  start(meetingId: number, targetUserId?: number) {
    return request<ScreenShareSession>({
      method: "POST",
      url: `/meetings/${meetingId}/screen-share/start`,
      data: { target_user_id: targetUserId },
    });
  },

  stop(meetingId: number, sessionId: number) {
    return request<ScreenShareSession>({
      method: "POST",
      url: `/meetings/${meetingId}/screen-share/${sessionId}/stop`,
    });
  },
};
