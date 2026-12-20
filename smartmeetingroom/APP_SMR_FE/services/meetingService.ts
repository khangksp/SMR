import { apiGet, apiPost, apiPut, apiDelete } from '@/utils/apiClient';
import { Meeting, MeetingSummary, CreateMeetingPayload, UpdateMeetingPayload } from '@/types';

/**
 * Lấy danh sách tất cả các cuộc họp mà người dùng đang tham gia (GET /meetings)
 */
export async function getMeetings(): Promise<Meeting[]> {
  return apiGet<Meeting[]>('/meetings');
}

/**
 * Lấy thông tin chi tiết một cuộc họp (GET /meetings/<id>)
 */
export async function getMeetingById(meetingId: number): Promise<Meeting> {
  return apiGet<Meeting>(`/meetings/${meetingId}`);
}

/**
 * Lấy dữ liệu tổng hợp toàn diện của cuộc họp (GET /meetings/<id>/summary)
 * Gom toàn bộ: agenda, documents, participants, voting results, my notes, minutes
 */
export async function getMeetingSummary(meetingId: number): Promise<MeetingSummary> {
  return apiGet<MeetingSummary>(`/meetings/${meetingId}/summary`);
}

/**
 * Tạo cuộc họp mới (POST /meetings)
 */
export async function createMeeting(payload: CreateMeetingPayload): Promise<Meeting> {
  return apiPost<Meeting>('/meetings', payload);
}

/**
 * Cập nhật thông tin cuộc họp (PUT /meetings/<id>) - Chỉ Thư ký
 */
export async function updateMeeting(meetingId: number, payload: UpdateMeetingPayload): Promise<Meeting> {
  return apiPut<Meeting>(`/meetings/${meetingId}`, payload);
}

/**
 * Bắt đầu cuộc họp (POST /meetings/<id>/start) - Chỉ Chủ trì
 */
export async function startMeeting(meetingId: number): Promise<Meeting> {
  return apiPost<Meeting>(`/meetings/${meetingId}/start`);
}

/**
 * Gửi thư mời ngay cho cuộc họp KHÔNG có tài liệu (POST /meetings/<id>/send-invitations) — không có
 * tài liệu thì không bao giờ "chốt xong", cuộc họp kẹt ở Đang chuẩn bị tài liệu. Quyền: Thư ký/Chủ trì.
 */
export async function sendInvitations(meetingId: number): Promise<Meeting> {
  return apiPost<Meeting>(`/meetings/${meetingId}/send-invitations`);
}

/**
 * Kết thúc cuộc họp (POST /meetings/<id>/end) - Chỉ Chủ trì
 */
export async function endMeeting(meetingId: number): Promise<Meeting> {
  return apiPost<Meeting>(`/meetings/${meetingId}/end`);
}

/**
 * Hủy cuộc họp (DELETE /meetings/<id>) - Chỉ Thư ký hoặc Chủ trì
 */
export async function cancelMeeting(meetingId: number): Promise<void> {
  return apiDelete<void>(`/meetings/${meetingId}`);
}
