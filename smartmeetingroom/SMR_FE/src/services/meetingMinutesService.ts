import { downloadFile, request } from "@/api/client";
import type { MeetingMinutes, MeetingMinutesFull, MinutesBlock, MinutesComment, MinutesEditorData, MinutesMeta } from "@/types";

export interface UpdateMinutesPayload {
  noi_dung_chinh?: string;
  y_kien_thao_luan?: string;
  ket_luan_chu_tri?: string;
  file?: File;
}

export const meetingMinutesService = {
  get(meetingId: number) {
    return request<MeetingMinutesFull>({ method: "GET", url: `/meetings/${meetingId}/minutes` });
  },

  create(meetingId: number) {
    return request<MeetingMinutes>({ method: "POST", url: `/meetings/${meetingId}/minutes` });
  },

  update(meetingId: number, payload: UpdateMinutesPayload) {
    const formData = new FormData();
    if (payload.noi_dung_chinh !== undefined) formData.append("noi_dung_chinh", payload.noi_dung_chinh);
    if (payload.y_kien_thao_luan !== undefined) {
      formData.append("y_kien_thao_luan", payload.y_kien_thao_luan);
    }
    if (payload.ket_luan_chu_tri !== undefined) {
      formData.append("ket_luan_chu_tri", payload.ket_luan_chu_tri);
    }
    if (payload.file) formData.append("file", payload.file);
    return request<MeetingMinutes>({
      method: "PUT",
      url: `/meetings/${meetingId}/minutes`,
      data: formData,
    });
  },

  submit(meetingId: number) {
    return request<MeetingMinutes>({ method: "POST", url: `/meetings/${meetingId}/minutes/submit` });
  },

  chairReview(meetingId: number, approved: boolean) {
    return request<MeetingMinutes>({
      method: "POST",
      url: `/meetings/${meetingId}/minutes/chair-review`,
      data: { approved },
    });
  },

  /** Trang Soạn biên bản (biên bản chia đoạn để sửa và gán người). */
  getEditor(meetingId: number) {
    return request<MinutesEditorData>({ method: "GET", url: `/meetings/${meetingId}/minutes/editor` });
  },

  /** Nạp biên bản: "ai" = bản AI soạn từ các lượt nói, "blank" = khung trống. Ghi đè bản đang soạn. */
  importEditor(meetingId: number, source: "ai" | "blank") {
    return request<MinutesEditorData>({
      method: "POST",
      url: `/meetings/${meetingId}/minutes/editor/import`,
      data: { source },
      timeout: 300000,
    });
  },

  saveEditor(meetingId: number, blocks: MinutesBlock[], meta?: MinutesMeta) {
    return request<MinutesEditorData>({
      method: "PUT",
      url: `/meetings/${meetingId}/minutes/editor`,
      data: { blocks, meta },
    });
  },

  /** Tải biên bản đang soạn dạng Word hoặc PDF (giống trang soạn). */
  exportEditor(meetingId: number, format: "docx" | "pdf") {
    return downloadFile(`/meetings/${meetingId}/minutes/editor/export?format=${format}`, `bien-ban-hop-${meetingId}.${format}`);
  },

  /** Ghi chú như Word: gắn vào một đoạn ({block_id, trich_dan}) hoặc trả lời ({parent_id}). */
  addComment(meetingId: number, data: { block_id?: string; trich_dan?: string | null; parent_id?: number; noi_dung: string }) {
    return request<MinutesComment>({ method: "POST", url: `/meetings/${meetingId}/minutes/comments`, data });
  },
  updateComment(meetingId: number, id: number, data: { da_xu_ly?: boolean; noi_dung?: string }) {
    return request<MinutesComment>({ method: "PATCH", url: `/meetings/${meetingId}/minutes/comments/${id}`, data });
  },
  deleteComment(meetingId: number, id: number) {
    return request<null>({ method: "DELETE", url: `/meetings/${meetingId}/minutes/comments/${id}` });
  },

  downloadFile(meetingId: number) {
    return downloadFile(`/meetings/${meetingId}/minutes/file`, `bien-ban-${meetingId}`);
  },
};
