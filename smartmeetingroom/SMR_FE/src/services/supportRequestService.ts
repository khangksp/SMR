import { request } from "@/api/client";
import type { SupportRequest } from "@/types";

export const supportRequestService = {
  list(meetingId: number) {
    return request<SupportRequest[]>({
      method: "GET",
      url: `/meetings/${meetingId}/support-requests`,
    });
  },

  create(meetingId: number, noiDung: string, diaDiem?: string) {
    return request<SupportRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/support-requests`,
      data: { noi_dung: noiDung, dia_diem: diaDiem },
    });
  },

  cancel(meetingId: number, requestId: number) {
    return request<SupportRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/support-requests/${requestId}/cancel`,
    });
  },

  resolve(meetingId: number, requestId: number, note?: string) {
    return request<SupportRequest>({
      method: "POST",
      url: `/meetings/${meetingId}/support-requests/${requestId}/resolve`,
      data: { note },
    });
  },
};
