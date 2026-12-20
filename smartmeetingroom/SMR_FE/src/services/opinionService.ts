import { request } from "@/api/client";
import type { CreateOpinionPayload, Opinion } from "@/types";

export const opinionService = {
  list(meetingId: number) {
    return request<Opinion[]>({ method: "GET", url: `/meetings/${meetingId}/opinions` });
  },

  create(meetingId: number, payload: CreateOpinionPayload) {
    return request<Opinion>({
      method: "POST",
      url: `/meetings/${meetingId}/opinions`,
      data: payload,
    });
  },
};
