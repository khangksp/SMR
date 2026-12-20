import { apiGet, apiPost, apiPut, apiDelete } from '@/utils/apiClient';
import { SeatingChart, SeatingAssignment } from '@/types';

/**
 * Lấy sơ đồ chỗ ngồi & phân vị trí đại biểu trong cuộc họp (GET /meetings/<id>/seating-chart)
 * (Tự tạo sơ đồ rỗng nếu chưa có)
 */
export async function getMeetingSeatingChart(meetingId: number): Promise<SeatingChart> {
  return apiGet<SeatingChart>(`/meetings/${meetingId}/seating-chart`);
}

/**
 * Cập nhật cấu hình layout sơ đồ ghế cuộc họp (PUT /meetings/<id>/seating-chart)
 */
export async function updateMeetingSeatingLayout(meetingId: number, layout: any): Promise<SeatingChart> {
  return apiPut<SeatingChart>(`/meetings/${meetingId}/seating-chart`, { layout });
}

/**
 * Đặt chỗ ngồi (POST /meetings/<id>/seating-chart/assignments)
 * - Bỏ trống user_id: người dùng TỰ đăng ký ghế cho chính mình (mọi người tham dự đều được).
 * - Có user_id: chỉ Thư ký mới gán được cho người khác.
 * vi_tri phải là nhãn 1 ghế trong sơ đồ; BE từ chối nếu ghế đã có người khác.
 */
export async function assignSeat(
  meetingId: number,
  payload: {
    user_id?: number;
    vi_tri: string;
  },
): Promise<SeatingAssignment> {
  return apiPost<SeatingAssignment>(`/meetings/${meetingId}/seating-chart/assignments`, payload);
}

/**
 * Xóa phân bổ chỗ ngồi của đại biểu (DELETE /meetings/<id>/seating-chart/assignments/<aid>)
 */
export async function removeSeatAssignment(meetingId: number, assignmentId: number): Promise<void> {
  return apiDelete<void>(`/meetings/${meetingId}/seating-chart/assignments/${assignmentId}`);
}
