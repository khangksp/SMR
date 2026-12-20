import { fetchFileBlobUrl, request } from "@/api/client";
import type { MeetingTask, TrangThaiCongViec } from "@/types";

/** Công việc giao từ biên bản đã duyệt (services/meetingTask.py ở máy chủ). */
export const taskService = {
  /** Việc mình là R hoặc A (mọi cuộc họp). */
  mine() {
    return request<MeetingTask[]>({ method: "GET", url: "/tasks/mine" });
  },
  /** Mọi việc của các cuộc họp mình làm Chủ trì / Thư ký. */
  managed() {
    return request<MeetingTask[]>({ method: "GET", url: "/tasks/managed" });
  },
  listByMeeting(meetingId: number) {
    return request<MeetingTask[]>({ method: "GET", url: `/meetings/${meetingId}/tasks` });
  },
  updateStatus(taskId: number, trang_thai: TrangThaiCongViec) {
    return request<MeetingTask>({ method: "PATCH", url: `/tasks/${taskId}`, data: { trang_thai } });
  },
  /** Chủ trì / Thư ký đặt, gia hạn hoặc bỏ thời hạn (`thoi_han` = "YYYY-MM-DD" hoặc null). */
  updateDeadline(taskId: number, thoi_han: string | null, ly_do?: string) {
    return request<MeetingTask>({ method: "PUT", url: `/tasks/${taskId}/deadline`, data: { thoi_han, ly_do } });
  },
  /** Ảnh minh chứng (chỉ R/A): nhiều ảnh một lần. */
  addEvidence(taskId: number, files: File[]) {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return request<MeetingTask>({ method: "POST", url: `/tasks/${taskId}/evidence`, data: form, timeout: 120000 });
  },
  deleteEvidence(taskId: number, evidenceId: number) {
    return request<MeetingTask>({ method: "DELETE", url: `/tasks/${taskId}/evidence/${evidenceId}` });
  },
  /** Ảnh cần kèm token nên lấy về thành blob URL (nhớ revokeObjectURL). */
  evidenceUrl(url: string) {
    return fetchFileBlobUrl(url);
  },
};
