import { apiGet, apiPost, apiPut, apiDelete } from '@/utils/apiClient';
import { InkPage, InkStroke, PersonalNote } from '@/types';

/**
 * Lấy danh sách ghi chú cá nhân của người dùng trong cuộc họp / tài liệu
 * GET /meetings/<id>/notes?document_id=
 * Lưu ý: Backend tự động lọc theo user_id từ JWT token (chỉ trả về ghi chú của chính mình).
 */
export async function getPersonalNotes(meetingId: number, documentId?: number): Promise<PersonalNote[]> {
  const params: Record<string, string | number> = {};
  if (documentId !== undefined && documentId !== null) {
    params.document_id = documentId;
  }
  return apiGet<PersonalNote[]>(`/meetings/${meetingId}/notes`, params);
}

/**
 * Tạo ghi chú cá nhân mới (POST /meetings/<id>/notes)
 */
export async function createPersonalNote(
  meetingId: number,
  payload: {
    noi_dung: string;
    document_id?: number | null;
    page_number?: number | null;
    pos_x?: number | null;
    pos_y?: number | null;
    width?: number | null;
    height?: number | null;
  },
): Promise<PersonalNote> {
  return apiPost<PersonalNote>(`/meetings/${meetingId}/notes`, payload);
}

/**
 * Cập nhật nội dung ghi chú cá nhân (PUT /meetings/<id>/notes/<note_id>)
 */
export async function updatePersonalNote(
  meetingId: number,
  noteId: number,
  noiDung: string,
): Promise<PersonalNote> {
  return apiPut<PersonalNote>(`/meetings/${meetingId}/notes/${noteId}`, {
    noi_dung: noiDung,
  });
}

/**
 * Xóa ghi chú cá nhân (DELETE /meetings/<id>/notes/<note_id>)
 */
export async function deletePersonalNote(meetingId: number, noteId: number): Promise<void> {
  return apiDelete<void>(`/meetings/${meetingId}/notes/${noteId}`);
}

/** Nét vẽ tay / tô sáng của mình trên phiên bản hiện tại của tài liệu (GET .../documents/<id>/ink). */
export async function getDocumentInk(meetingId: number, documentId: number): Promise<InkPage[]> {
  return apiGet<InkPage[]>(`/meetings/${meetingId}/documents/${documentId}/ink`);
}

/** Ghi đè toàn bộ nét của 1 trang (rỗng = xoá hết) — PUT .../documents/<id>/ink/<trang>. */
export async function saveDocumentInk(
  meetingId: number,
  documentId: number,
  page: number,
  strokes: InkStroke[],
): Promise<InkPage> {
  return apiPut<InkPage>(`/meetings/${meetingId}/documents/${documentId}/ink/${page}`, { strokes });
}
