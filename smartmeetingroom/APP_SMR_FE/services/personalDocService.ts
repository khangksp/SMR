import { apiDelete, apiGet, apiPatch, apiPost } from '@/utils/apiClient';
import { PickedFile, toFormFile } from '@/utils/files';
import { Document } from '@/types';

/**
 * Kho tài liệu cá nhân (giống trang "Tài liệu của tôi" trên web) — chỉ chủ kho thấy. Máy chủ: /api/v1/personal-docs.
 */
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

/** Xem ngay trong app: máy chủ chuyển Word/ODT/RTF sang PDF, ảnh gửi thẳng. Còn lại mở bằng app khác. */
export const PREVIEWABLE = new Set(['pdf', 'doc', 'docx', 'odt', 'rtf', 'png', 'jpg', 'jpeg']);
export const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg']);

export function formatBytes(n: number) {
  const fmt = (v: number, digits: number) => String(Number(v.toFixed(digits))).replace('.', ',');
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${fmt(n / 1024, 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${fmt(n / 1024 / 1024, 1)} MB`;
  return `${fmt(n / 1024 / 1024 / 1024, 2)} GB`;
}

export function getPersonalDocs(q?: string): Promise<PersonalDocList> {
  return apiGet<PersonalDocList>('/personal-docs', q ? { q } : undefined);
}

export function uploadPersonalDoc(file: PickedFile, tieuDe?: string): Promise<PersonalDoc> {
  const fd = new FormData();
  fd.append('file', toFormFile(file));
  if (tieuDe) fd.append('tieu_de', tieuDe);
  return apiPost<PersonalDoc>('/personal-docs', fd);
}

export function renamePersonalDoc(id: number, tieuDe: string): Promise<PersonalDoc> {
  return apiPatch<PersonalDoc>(`/personal-docs/${id}`, { tieu_de: tieuDe });
}

export function deletePersonalDoc(id: number): Promise<{ id: number }> {
  return apiDelete<{ id: number }>(`/personal-docs/${id}`);
}

/** Endpoint file gốc / bản xem (PDF hoặc ảnh) — dùng với utils/files hoặc fetch kèm JWT. */
export const personalDocFileEndpoint = (id: number) => `/personal-docs/${id}/file`;
export const personalDocPreviewEndpoint = (id: number) => `/personal-docs/${id}/preview`;

/** Lưu một tài liệu của cuộc họp (bản hiện hành) về kho của mình. */
export function saveMeetingDocToPersonal(meetingId: number, documentId: number): Promise<PersonalDoc> {
  return apiPost<PersonalDoc>('/personal-docs/from-meeting', { meeting_id: meetingId, document_id: documentId });
}

/** Thư ký đưa tài liệu trong kho của mình vào cuộc họp (máy chủ chép file sang, vào vòng duyệt như tải lên). */
export function attachPersonalDocToMeeting(meetingId: number, personalDocId: number, tieuDe?: string): Promise<Document> {
  return apiPost<Document>(`/meetings/${meetingId}/documents/from-personal`, {
    personal_doc_id: personalDocId,
    tieu_de: tieuDe || undefined,
  });
}
