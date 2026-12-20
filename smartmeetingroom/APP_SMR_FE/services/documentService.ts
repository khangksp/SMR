import { apiGet, apiPost } from '@/utils/apiClient';
import { PickedFile, toFormFile } from '@/utils/files';
import { Document, DocumentFeedback } from '@/types';

/**
 * Lấy danh sách tài liệu của cuộc họp (GET /meetings/<id>/documents)
 */
export async function getDocuments(meetingId: number): Promise<Document[]> {
  return apiGet<Document[]>(`/meetings/${meetingId}/documents`);
}

/**
 * Lấy chi tiết 1 tài liệu (GET /meetings/<id>/documents/<doc_id>)
 */
export async function getDocumentById(meetingId: number, docId: number): Promise<Document> {
  return apiGet<Document>(`/meetings/${meetingId}/documents/${docId}`);
}

/**
 * Thư ký nộp tài liệu để Chủ trì duyệt sơ bộ (POST /meetings/<id>/documents/<doc_id>/submit)
 * Chuyển trạng thái: DANG_SOAN -> CHO_CHU_TRI_DUYET
 */
export async function submitDocument(
  meetingId: number,
  docId: number,
  ghiChu?: string,
): Promise<Document> {
  return apiPost<Document>(`/meetings/${meetingId}/documents/${docId}/submit`, {
    ghi_chu: ghiChu || undefined,
  });
}

/**
 * Chủ trì duyệt sơ bộ tài liệu (POST /meetings/<id>/documents/<doc_id>/chair-review)
 * @param approved: true = Duyệt, false = Từ chối
 * @param comment: Ý kiến / lý do từ chối
 * @param skip_consultation: true = Chốt luôn (DA_CHOT), false = Chuyển sang tham vấn (DANG_THAM_VAN)
 */
export async function chairReviewDocument(
  meetingId: number,
  docId: number,
  payload: {
    approved: boolean;
    comment?: string;
    skip_consultation?: boolean;
  },
): Promise<Document> {
  return apiPost<Document>(`/meetings/${meetingId}/documents/${docId}/chair-review`, payload);
}

/**
 * Đơn vị tham vấn gửi ý kiến góp ý (POST /meetings/<id>/documents/<doc_id>/feedback)
 * Chuyển trạng thái: DANG_THAM_VAN -> DA_NHAN_GOP_Y
 */
export async function submitDocumentFeedback(
  meetingId: number,
  docId: number,
  noiDung: string,
  file?: PickedFile | null,
): Promise<DocumentFeedback> {
  const formData = new FormData();
  formData.append('noi_dung', noiDung);
  if (file) formData.append('file', toFormFile(file)); // file góp ý đính kèm (tuỳ chọn)
  return apiPost<DocumentFeedback>(`/meetings/${meetingId}/documents/${docId}/feedback`, formData);
}

/**
 * Thư ký hoàn thiện bản chỉnh sửa mới sau góp ý (POST /meetings/<id>/documents/<doc_id>/revise)
 * Chuyển trạng thái: DA_NHAN_GOP_Y -> CHO_DUYET_CUOI
 */
export async function reviseDocument(
  meetingId: number,
  docId: number,
  tieuDe?: string,
  file?: PickedFile | null,
): Promise<Document> {
  const formData = new FormData();
  if (tieuDe) {
    formData.append('tieu_de', tieuDe);
  }
  if (file) formData.append('file', toFormFile(file)); // bản chỉnh sửa mới (tuỳ chọn — không có thì giữ file cũ)
  return apiPost<Document>(`/meetings/${meetingId}/documents/${docId}/revise`, formData);
}

/**
 * Chủ trì duyệt lần cuối để chốt tài liệu (POST /meetings/<id>/documents/<doc_id>/final-approve)
 * Chuyển trạng thái: CHO_DUYET_CUOI -> DA_CHOT
 */
export async function finalApproveDocument(meetingId: number, docId: number): Promise<Document> {
  return apiPost<Document>(`/meetings/${meetingId}/documents/${docId}/final-approve`);
}

/**
 * Chủ trì chốt NGAY tài liệu (POST /meetings/<id>/documents/<doc_id>/force-finalize)
 * Bỏ qua các bước còn lại từ DANG_THAM_VAN, DA_NHAN_GOP_Y hoặc CHO_DUYET_CUOI -> DA_CHOT
 */
export async function forceFinalizeDocument(meetingId: number, docId: number): Promise<Document> {
  return apiPost<Document>(`/meetings/${meetingId}/documents/${docId}/force-finalize`);
}

/**
 * Tải tài liệu mới lên cuộc họp (POST /meetings/<id>/documents, multipart) — Thư ký.
 * Mỗi lần 1 file; tải nhiều file thì gọi tuần tự.
 */
export async function uploadDocument(meetingId: number, tieuDe: string, file: PickedFile): Promise<Document> {
  const fd = new FormData();
  fd.append('tieu_de', tieuDe);
  fd.append('file', toFormFile(file));
  return apiPost<Document>(`/meetings/${meetingId}/documents`, fd);
}

/** Endpoint file bản hiện tại / phiên bản cũ / file góp ý — dùng với utils/files.downloadAndOpen */
export function documentFileEndpoint(meetingId: number, docId: number): string {
  return `/meetings/${meetingId}/documents/${docId}/file`;
}
export function documentVersionFileEndpoint(meetingId: number, docId: number, versionId: number): string {
  return `/meetings/${meetingId}/documents/${docId}/versions/${versionId}/file`;
}
export function documentFeedbackFileEndpoint(meetingId: number, docId: number, feedbackId: number): string {
  return `/meetings/${meetingId}/documents/${docId}/feedback/${feedbackId}/file`;
}

/** Báo máy chủ mình đang cầm tài liệu nào, trang mấy (document_id 0 = chương trình họp) — nhân vật 3D của mình
 *  trong phòng họp lấy tập giấy lên đọc, lật theo trang; reading=false là đặt xuống. Hết hạn sau 90 s nếu không
 *  báo lại (đóng app giữa chừng). */
export async function setReading(
  meetingId: number,
  body: { reading: boolean; document_id?: number; mode?: 'doc' | 'peek'; trang?: number },
): Promise<void> {
  await apiPost(`/meetings/${meetingId}/reading`, body);
}
