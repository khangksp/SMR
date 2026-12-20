import { request } from "@/api/client";
import type {
  CreateMeetingPayload,
  DocumentDeadlines,
  ExtendDeadlinesPayload,
  Meeting,
  UpdateMeetingPayload,
} from "@/types";

export const meetingService = {
  list() {
    return request<Meeting[]>({ method: "GET", url: "/meetings" });
  },

  get(id: number) {
    return request<Meeting>({ method: "GET", url: `/meetings/${id}` });
  },

  create(payload: CreateMeetingPayload) {
    return request<Meeting>({ method: "POST", url: "/meetings", data: payload });
  },

  update(id: number, payload: UpdateMeetingPayload) {
    return request<Meeting>({ method: "PUT", url: `/meetings/${id}`, data: payload });
  },

  /** Nhân bản cuộc họp sang giờ mới (chép người tham dự + chương trình, không chép tài liệu…). */
  clone(id: number, payload: { thoi_gian_bat_dau: string; thoi_gian_ket_thuc?: string; tieu_de?: string }) {
    return request<Meeting>({ method: "POST", url: `/meetings/${id}/clone`, data: payload });
  },

  cancel(id: number) {
    return request<Meeting>({ method: "DELETE", url: `/meetings/${id}` });
  },

  /** Họp KHÔNG có tài liệu: gửi thư mời ngay (→ Đã lên lịch) thay vì chờ chốt tài liệu. */

  sendInvitations(id: number) {
    return request<Meeting>({ method: "POST", url: `/meetings/${id}/send-invitations` });
  },

  start(id: number) {
    return request<Meeting>({ method: "POST", url: `/meetings/${id}/start` });
  },

  end(id: number) {
    return request<Meeting>({ method: "POST", url: `/meetings/${id}/end` });
  },

  getDocumentDeadlines(id: number) {
    return request<DocumentDeadlines>({ method: "GET", url: `/meetings/${id}/document-deadlines` });
  },

  /** Chỉ Chủ trì — bắt buộc có lý do, lưu vào lịch sử gia hạn. */
  extendDocumentDeadlines(id: number, payload: ExtendDeadlinesPayload) {
    return request<Meeting>({ method: "POST", url: `/meetings/${id}/document-deadlines`, data: payload });
  },
};
