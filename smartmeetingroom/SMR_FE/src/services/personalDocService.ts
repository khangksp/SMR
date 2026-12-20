import { downloadFile, fetchFileBlobUrl, request } from "@/api/client";
import type { DocumentItem } from "@/types";

/** Một tài liệu trong kho cá nhân — chỉ chủ kho thấy. */
export interface PersonalDoc {
  id: number;
  tieu_de: string;
  ten_file: string;
  /** đuôi file, chữ thường (pdf, docx...) */
  dinh_dang: string;
  kich_thuoc: number;
  /** Lưu về từ cuộc họp nào (nếu có) */
  nguon_meeting_id: number | null;
  nguon_meeting_title?: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface PersonalDocList {
  items: PersonalDoc[];
  /** byte đã dùng / tối đa */
  da_dung: number;
  gioi_han: number;
}

/** Khoá react-query của danh sách kho (mọi biến thể tìm kiếm). */
export const PERSONAL_DOCS_KEY = ["personal-docs"];

/** Xem ngay được trên trình duyệt (máy chủ chuyển Word/ODT/RTF sang PDF; ảnh gửi thẳng). */
export const PREVIEWABLE = new Set(["pdf", "doc", "docx", "odt", "rtf", "png", "jpg", "jpeg"]);
export const IMAGE_EXTS = new Set(["png", "jpg", "jpeg"]);
/** Khớp _DOC_EXTS ở máy chủ (FileStorageHelper) */
export const ACCEPT_EXTS = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.odt,.png,.jpg,.jpeg";

export function formatBytes(n: number) {
  const fmt = (v: number, digits: number) => String(Number(v.toFixed(digits))); // 500.0 → "500"
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${fmt(n / 1024, 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${fmt(n / 1024 / 1024, 1)} MB`;
  return `${fmt(n / 1024 / 1024 / 1024, 2)} GB`;
}

export const personalDocService = {
  list(q?: string) {
    return request<PersonalDocList>({ method: "GET", url: "/personal-docs", params: q ? { q } : undefined });
  },
  upload(file: File, tieuDe?: string) {
    const form = new FormData();
    form.append("file", file);
    if (tieuDe) form.append("tieu_de", tieuDe);
    return request<PersonalDoc>({ method: "POST", url: "/personal-docs", data: form });
  },
  rename(id: number, tieuDe: string) {
    return request<PersonalDoc>({ method: "PATCH", url: `/personal-docs/${id}`, data: { tieu_de: tieuDe } });
  },
  remove(id: number) {
    return request<{ id: number }>({ method: "DELETE", url: `/personal-docs/${id}` });
  },
  download(doc: PersonalDoc) {
    return downloadFile(`/personal-docs/${doc.id}/file`, doc.ten_file);
  },
  /** blob URL của bản xem (PDF hoặc ảnh) — nhớ revokeObjectURL khi đóng. */
  previewUrl(id: number) {
    return fetchFileBlobUrl(`/personal-docs/${id}/preview`);
  },
  /** Lưu một tài liệu của cuộc họp (bản hiện hành) về kho của mình. */
  saveFromMeeting(meetingId: number, documentId: number) {
    return request<PersonalDoc>({
      method: "POST",
      url: "/personal-docs/from-meeting",
      data: { meeting_id: meetingId, document_id: documentId },
    });
  },
  /** Thư ký đưa tài liệu trong kho của mình vào cuộc họp (máy chủ chép file sang, vào vòng duyệt như tải lên). */
  attachToMeeting(meetingId: number, personalDocId: number, tieuDe?: string) {
    return request<DocumentItem>({
      method: "POST",
      url: `/meetings/${meetingId}/documents/from-personal`,
      data: { personal_doc_id: personalDocId, tieu_de: tieuDe || undefined },
    });
  },
};
