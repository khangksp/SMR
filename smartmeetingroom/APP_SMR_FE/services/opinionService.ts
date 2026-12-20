import { apiGet, apiPost } from '@/utils/apiClient';
import { Opinion } from '@/types';

/**
 * Lấy danh sách ý kiến thảo luận trong cuộc họp (GET /meetings/<id>/opinions)
 */
export async function getMeetingOpinions(meetingId: number): Promise<Opinion[]> {
  const res = await apiGet<Opinion[]>(`/meetings/${meetingId}/opinions`);
  return Array.isArray(res) ? res : [];
}

/**
 * Thành viên gửi ý kiến thảo luận / đóng góp trong cuộc họp (POST /meetings/<id>/opinions)
 * @param payload.noi_dung: Nội dung ý kiến đóng góp
 * @param payload.document_id: Gắn với tài liệu cụ thể (optional)
 */
export async function createMeetingOpinion(
  meetingId: number,
  payload: {
    noi_dung: string;
    document_id?: number | null;
  },
): Promise<Opinion> {
  return apiPost<Opinion>(`/meetings/${meetingId}/opinions`, payload);
}
