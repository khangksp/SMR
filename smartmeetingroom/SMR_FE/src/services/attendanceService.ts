import { ApiClientError, downloadFile, request } from "@/api/client";
import type { AttendanceStats, HinhThucThamDu, Meeting, MeetingParticipant, TrangThaiDiemDanh } from "@/types";

export const attendanceService = {
  getStats(meetingId: number) {
    return request<AttendanceStats>({ method: "GET", url: `/meetings/${meetingId}/attendance` });
  },

  /** `hinhThuc` ghi lại luôn mình dự tại phòng hay từ xa ("Điểm danh trực tuyến" gửi TRUC_TUYEN). */
  checkIn(meetingId: number, status: TrangThaiDiemDanh, hinhThuc?: HinhThucThamDu) {
    return request<MeetingParticipant>({
      method: "POST",
      url: `/meetings/${meetingId}/attendance/check-in`,
      data: { status, hinh_thuc_tham_du: hinhThuc },
    });
  },

  /** Gọi khi mở tab "Trong cuộc họp": BE tự điểm danh trực tuyến nếu người này đủ điều kiện. */
  async autoCheckInOnline(meetingId: number) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await request<{ result: string; participant: MeetingParticipant }>({
          method: "POST",
          url: `/meetings/${meetingId}/attendance/auto-online`,
        });
      } catch (err) {
        // Cả phòng vào cùng lúc thì máy chủ có thể tạm từ chối (429) hoặc quá tải: thử lại, giãn cách ngẫu nhiên
        const status = err instanceof ApiClientError ? err.status : 0;
        const temporary = status === 0 || status === 429 || status >= 500;
        if (!temporary || attempt >= 5) throw err;
        await new Promise((resolve) => setTimeout(resolve, attempt * (1000 + Math.random() * 2000)));
      }
    }
  },

  setForParticipant(meetingId: number, participantId: number, status: TrangThaiDiemDanh) {
    return request<MeetingParticipant>({
      method: "PUT",
      url: `/meetings/${meetingId}/attendance/participants/${participantId}`,
      data: { status },
    });
  },

  /** Thẻ điểm danh của chính mình (cùng mã QR trong thư mời) + ảnh PNG base64. */
  getMyPass(meetingId: number) {
    return request<{ token: string; png_base64: string }>({
      method: "GET",
      url: `/meetings/${meetingId}/attendance/my-pass`,
    });
  },

  /** Thư ký/Chủ trì khoá (hoặc mở lại) điểm danh. */
  setLock(meetingId: number, locked: boolean) {
    return request<Meeting>({ method: "PUT", url: `/meetings/${meetingId}/attendance/lock`, data: { locked } });
  },

  /** Tải danh sách điểm danh dạng Excel (.xlsx). */
  exportExcel(meetingId: number) {
    return downloadFile(`/meetings/${meetingId}/attendance/export`, `diem-danh-${meetingId}.xlsx`);
  },

  bulkSetAttendance(meetingId: number, participantIds: number[], status: TrangThaiDiemDanh) {
    return request<MeetingParticipant[]>({
      method: "PUT",
      url: `/meetings/${meetingId}/attendance/bulk`,
      data: { participant_ids: participantIds, status },
    });
  },
};
