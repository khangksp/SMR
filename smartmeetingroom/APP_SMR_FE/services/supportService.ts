import { apiGet, apiPost } from '@/utils/apiClient';
import { SupportRequest } from '@/types';

/**
 * Lấy danh sách yêu cầu hỗ trợ phòng họp (GET /meetings/<id>/support-requests)
 * Thành viên chỉ thấy của mình; Chủ trì / Thư ký / Hỗ trợ điều hành thấy toàn bộ.
 */
export async function getSupportRequests(meetingId: number): Promise<SupportRequest[]> {
  const res = await apiGet<SupportRequest[]>(`/meetings/${meetingId}/support-requests`);
  return Array.isArray(res) ? res : [];
}

/**
 * Thành viên gửi yêu cầu hỗ trợ phòng họp (POST /meetings/<id>/support-requests)
 * @param payload.noi_dung: Nội dung cần hỗ trợ (Micro, máy chiếu, nước uống, v.v.)
 * @param payload.dia_diem: Vị trí ngồi hoặc khu vực cần hỗ trợ (vd: "Bàn số 3", "Ghế VIP 02")
 */
export async function createSupportRequest(
  meetingId: number,
  payload: {
    noi_dung: string;
    dia_diem?: string | null;
  },
): Promise<SupportRequest> {
  return apiPost<SupportRequest>(`/meetings/${meetingId}/support-requests`, payload);
}

/**
 * Người gửi hủy yêu cầu hỗ trợ (POST /meetings/<id>/support-requests/<rid>/cancel)
 * Chỉ thực hiện được khi yêu cầu đang ở trạng thái CHO_XU_LY
 */
export async function cancelSupportRequest(meetingId: number, requestId: number): Promise<SupportRequest> {
  return apiPost<SupportRequest>(`/meetings/${meetingId}/support-requests/${requestId}/cancel`);
}

/**
 * Chủ trì / Thư ký / Hỗ trợ điều hành xác nhận đã xử lý xong yêu cầu (POST /meetings/<id>/support-requests/<rid>/resolve)
 * @param note: Ghi chú phản hồi xử lý (optional)
 */
export async function resolveSupportRequest(
  meetingId: number,
  requestId: number,
  note?: string,
): Promise<SupportRequest> {
  return apiPost<SupportRequest>(`/meetings/${meetingId}/support-requests/${requestId}/resolve`, {
    note: note || undefined,
  });
}
