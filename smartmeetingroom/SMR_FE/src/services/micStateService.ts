import { request } from "@/api/client";
import type { MicState } from "@/types";

export const micStateService = {
  list(meetingId: number) {
    return request<MicState[]>({ method: "GET", url: `/meetings/${meetingId}/mic-states` });
  },

  setState(meetingId: number, isMuted: boolean, targetUserId?: number) {
    return request<MicState>({
      method: "PUT",
      url: `/meetings/${meetingId}/mic-states`,
      data: { is_muted: isMuted, target_user_id: targetUserId },
    });
  },
};
