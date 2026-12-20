import { request } from "@/api/client";
import type { SpeakingRequest } from "@/types";

export const speakingRequestService = {
  list(meetingId: number) {
    return request<SpeakingRequest[]>({
      method: "GET",
      url: `/meetings/${meetingId}/speaking-requests`,
    });
  },

  register(meetingId: number) {
    return request<SpeakingRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/speaking-requests`,
    });
  },

  cancel(meetingId: number, requestId: number) {
    return request<SpeakingRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/speaking-requests/${requestId}/cancel`,
    });
  },

  decide(meetingId: number, requestId: number, approved: boolean) {
    return request<SpeakingRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/speaking-requests/${requestId}/decide`,
      data: { approved },
    });
  },

  markSpoken(meetingId: number, requestId: number) {
    return request<SpeakingRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/speaking-requests/${requestId}/mark-spoken`,
    });
  },
};
