import { apiGet, apiPost } from '@/utils/apiClient';
import { SpeakingRequest } from '@/types';

/**
 * Lấy danh sách hàng chờ đăng ký phát biểu (GET /meetings/<id>/speaking-requests)
 */
export async function getSpeakingRequests(meetingId: number): Promise<SpeakingRequest[]> {
  return apiGet<SpeakingRequest[]>(`/meetings/${meetingId}/speaking-requests`);
}

/**
 * Đăng ký phát biểu trong cuộc họp (POST /meetings/<id>/speaking-requests)
 */
export async function registerSpeaking(meetingId: number): Promise<SpeakingRequest> {
  return apiPost<SpeakingRequest>(`/meetings/${meetingId}/speaking-requests`);
}

/**
 * Hủy đăng ký phát biểu (POST /meetings/<id>/speaking-requests/<rid>/cancel)
 * Chỉ người tạo và khi trạng thái còn DANG_CHO
 */
export async function cancelSpeaking(meetingId: number, requestId: number): Promise<SpeakingRequest> {
  return apiPost<SpeakingRequest>(`/meetings/${meetingId}/speaking-requests/${requestId}/cancel`);
}

/**
 * Chủ trì duyệt / từ chối yêu cầu phát biểu (POST /meetings/<id>/speaking-requests/<rid>/decide)
 * @param approved: true = Cho phép phát biểu (DA_CHAP_NHAN), false = Từ chối (TU_CHOI)
 */
export async function decideSpeaking(
  meetingId: number,
  requestId: number,
  approved: boolean,
): Promise<SpeakingRequest> {
  return apiPost<SpeakingRequest>(`/meetings/${meetingId}/speaking-requests/${requestId}/decide`, {
    approved,
  });
}

/**
 * Chủ trì đánh dấu thành viên đã phát biểu xong (POST /meetings/<id>/speaking-requests/<rid>/mark-spoken)
 * Chuyển trạng thái: DA_CHAP_NHAN -> DA_PHAT_BIEU
 */
export async function markSpoken(meetingId: number, requestId: number): Promise<SpeakingRequest> {
  return apiPost<SpeakingRequest>(`/meetings/${meetingId}/speaking-requests/${requestId}/mark-spoken`);
}
