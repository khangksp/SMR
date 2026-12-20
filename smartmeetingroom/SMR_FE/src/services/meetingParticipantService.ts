import { request } from "@/api/client";
import type { HinhThucThamDu, MeetingParticipant, TrangThaiMoiHop, VaiTro } from "@/types";

export interface AddParticipantPayload {
  user_id: number;
  role: VaiTro;
  chuc_danh?: string;
}

export const meetingParticipantService = {
  list(meetingId: number) {
    return request<MeetingParticipant[]>({
      method: "GET",
      url: `/meetings/${meetingId}/participants`,
    });
  },

  add(meetingId: number, payload: AddParticipantPayload) {
    return request<MeetingParticipant>({
      method: "POST",
      url: `/meetings/${meetingId}/participants`,
      data: payload,
    });
  },

  /** `lyDoVangMat` bắt buộc khi status = TU_CHOI (BE chặn nếu để trống). */
  respond(meetingId: number, status: TrangThaiMoiHop, lyDoVangMat?: string, hinhThuc?: HinhThucThamDu) {
    return request<MeetingParticipant>({
      method: "POST",
      url: `/meetings/${meetingId}/participants/respond`,
      data: { status, ly_do_vang_mat: lyDoVangMat, hinh_thuc_tham_du: hinhThuc },
    });
  },

  /** Tự đổi hình thức tham dự (tại phòng ↔ từ xa). */
  setMyAttendanceMode(meetingId: number, hinhThuc: HinhThucThamDu) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/participants/me/attendance-mode`,
      data: { hinh_thuc_tham_du: hinhThuc },
    });
  },

  /** Chủ trì/Thư ký/Hỗ trợ điều hành đổi giúp một người. */
  setAttendanceMode(meetingId: number, participantId: number, hinhThuc: HinhThucThamDu) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/participants/${participantId}/attendance-mode`,
      data: { hinh_thuc_tham_du: hinhThuc },
    });
  },

  /** Thư ký/Chủ trì đặt chức danh trong cuộc họp cho một người (chuỗi rỗng = xoá). */
  setTitle(meetingId: number, participantId: number, chucDanh: string) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/participants/${participantId}/title`,
      data: { chuc_danh: chucDanh },
    });
  },

  /** Danh sách vắng mặt kèm lý do. */
  listAbsentees(meetingId: number) {
    return request<MeetingParticipant[]>({
      method: "GET",
      url: `/meetings/${meetingId}/participants/absentees`,
    });
  },

  remove(meetingId: number, participantId: number) {
    return request<null>({
      method: "DELETE",
      url: `/meetings/${meetingId}/participants/${participantId}`,
    });
  },

  /** Bỏ 1 vai trò của người tham dự (họ vẫn ở lại cuộc họp) — dùng để chuyển giao Thư ký/Chủ trì. */
  /** Chủ trì giao vai Chủ trì / Thư ký cho người này — người đang giữ vai tự lùi về Thành viên. */
  transferRole(meetingId: number, participantId: number, role: VaiTro) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/participants/${participantId}/roles/${role}`,
    });
  },

  removeRole(meetingId: number, participantId: number, role: VaiTro) {
    return request<MeetingParticipant>({
      method: "DELETE",
      url: `/meetings/${meetingId}/participants/${participantId}/roles/${role}`,
    });
  },

  setAssistRole(meetingId: number, participantId: number, granted: boolean) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/participants/${participantId}/assist-role`,
      data: { granted },
    });
  },
};
