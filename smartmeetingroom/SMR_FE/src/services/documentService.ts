import { API_BASE_URL, downloadFile, request } from "@/api/client";
import type { DocumentFeedback, DocumentItem } from "@/types";

/** Một người đang cầm tài liệu trong phiên họp (máy chủ giữ trong bộ nhớ, tự hết hạn sau 90 giây). */
export type Reader = { user_id: number; document_id: number; mode: "doc" | "peek"; trang: number };

export const documentService = {
  list(meetingId: number) {
    return request<DocumentItem[]>({ method: "GET", url: `/meetings/${meetingId}/documents` });
  },

  /** Bản PDF để XEM trong phiên họp (Word/ODT/RTF được máy chủ chuyển sang PDF) — đọc bằng pdfjs kèm token. */
  previewUrl(meetingId: number, documentId: number) {
    return `${API_BASE_URL}/meetings/${meetingId}/documents/${documentId}/preview`;
  },

  /** Báo đang cầm tài liệu (nhân vật 3D của mình cầm tài liệu đọc / hạ xuống nhìn quanh / lật trang theo).
   *  document_id 0 = tờ "Chương trình họp"; reading false = đã đặt xuống. Báo lại mỗi ~40 giây khi còn mở. */
  setReading(
    meetingId: number,
    body: { reading: boolean; document_id?: number; mode?: "doc" | "peek"; trang?: number },
  ) {
    return request<Reader[]>({ method: "POST", url: `/meetings/${meetingId}/reading`, data: body });
  },

  readers(meetingId: number) {
    return request<Reader[]>({ method: "GET", url: `/meetings/${meetingId}/reading` });
  },

  downloadFile(meetingId: number, documentId: number, tieuDe: string) {
    return downloadFile(`/meetings/${meetingId}/documents/${documentId}/file`, tieuDe);
  },

  downloadFeedbackFile(meetingId: number, documentId: number, feedbackId: number) {
    return downloadFile(
      `/meetings/${meetingId}/documents/${documentId}/feedback/${feedbackId}/file`,
      `feedback-${feedbackId}`,
    );
  },

  downloadVersionFile(meetingId: number, documentId: number, versionId: number, tieuDe: string) {
    return downloadFile(
      `/meetings/${meetingId}/documents/${documentId}/versions/${versionId}/file`,
      tieuDe,
    );
  },

  upload(meetingId: number, tieuDe: string, file: File) {
    const formData = new FormData();
    formData.append("tieu_de", tieuDe);
    formData.append("file", file);
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents`,
      data: formData,
    });
  },

  /** `ghiChu`: lời nhắn cho Chủ trì (vd đã sửa gì sau lần bị trả về). */
  submitForReview(meetingId: number, documentId: number, ghiChu?: string) {
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/submit`,
      data: { ghi_chu: ghiChu || undefined },
    });
  },

  chairReview(
    meetingId: number,
    documentId: number,
    approved: boolean,
    comment?: string,
    skipConsultation?: boolean,
  ) {
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/chair-review`,
      data: { approved, comment, skip_consultation: skipConsultation },
    });
  },

  /** Chủ trì có toàn quyền chốt tài liệu ngay lập tức dù đang tham vấn/chờ hoàn thiện/chờ duyệt
   * cuối — không cần chờ đơn vị tham vấn phản hồi hay Thư ký hoàn thiện lại. */
  forceFinalize(meetingId: number, documentId: number) {
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/force-finalize`,
    });
  },

  submitFeedback(meetingId: number, documentId: number, noiDung: string, file?: File) {
    const formData = new FormData();
    formData.append("noi_dung", noiDung);
    if (file) formData.append("file", file);
    return request<DocumentFeedback>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/feedback`,
      data: formData,
    });
  },

  revise(meetingId: number, documentId: number, tieuDe?: string, file?: File, ghiChu?: string) {
    const formData = new FormData();
    if (tieuDe) formData.append("tieu_de", tieuDe);
    if (file) formData.append("file", file);
    if (ghiChu) formData.append("ghi_chu", ghiChu);
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/revise`,
      data: formData,
    });
  },

  finalApprove(meetingId: number, documentId: number, comment?: string) {
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/${documentId}/final-approve`,
      data: { comment: comment || undefined },
    });
  },
};
