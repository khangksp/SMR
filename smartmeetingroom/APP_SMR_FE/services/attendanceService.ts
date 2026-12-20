import { apiGet, apiPost, apiPut } from '@/utils/apiClient';
import { AttendanceMode, AttendanceStats, AttendanceStatus, MeetingParticipant } from '@/types';

/**
 * Lấy thống kê và danh sách điểm danh cuộc họp (GET /meetings/<id>/attendance)
 */
export async function getAttendanceStats(meetingId: number): Promise<AttendanceStats> {
  return apiGet<AttendanceStats>(`/meetings/${meetingId}/attendance`);
}

/**
 * Tự điểm danh tham dự cuộc họp (POST /meetings/<id>/attendance/check-in)
 * @param status: 'CO_MAT' | 'VANG_MAT'
 */
export async function checkInAttendance(
  meetingId: number,
  status: AttendanceStatus,
  hinhThuc?: AttendanceMode,
): Promise<MeetingParticipant> {
  return apiPost<MeetingParticipant>(`/meetings/${meetingId}/attendance/check-in`, {
    status,
    // "Trực tuyến" = đang ở xa (đi công tác...), không cần quét QR trong phòng
    ...(hinhThuc ? { hinh_thuc_tham_du: hinhThuc } : {}),
  });
}

/**
 * Thư ký/Chủ trì/Hỗ trợ quét THẺ ĐIỂM DANH (QR riêng trong thư mời) người dự đưa ra
 * (POST .../attendance/check-in-pass). `da_diem_danh_truoc` = người này đã có mặt từ trước.
 */
export async function checkInWithPass(
  meetingId: number,
  token: string,
): Promise<MeetingParticipant & { da_diem_danh_truoc: boolean; vi_tri?: string | null }> {
  return apiPost<MeetingParticipant & { da_diem_danh_truoc: boolean; vi_tri?: string | null }>(
    `/meetings/${meetingId}/attendance/check-in-pass`,
    { token },
  );
}

/**
 * Thẻ điểm danh của chính mình (GET .../attendance/my-pass) — cùng mã QR trong thư mời, kèm ảnh PNG base64.
 */
export async function getMyPass(meetingId: number): Promise<{ token: string; png_base64: string }> {
  return apiGet<{ token: string; png_base64: string }>(`/meetings/${meetingId}/attendance/my-pass`);
}

/**
 * Điểm danh hộ cho người khác (PUT /meetings/<id>/attendance/participants/<pid>)
 * Quyền: CHU_TRI, THU_KY, HO_TRO_DIEU_HANH
 */
export async function updateParticipantAttendance(
  meetingId: number,
  participantId: number,
  status: AttendanceStatus,
): Promise<MeetingParticipant> {
  return apiPut<MeetingParticipant>(`/meetings/${meetingId}/attendance/participants/${participantId}`, {
    status,
  });
}

/**
 * Điểm danh hàng loạt (PUT /meetings/<id>/attendance/bulk)
 * Quyền: CHU_TRI, THU_KY, HO_TRO_DIEU_HANH
 */
export async function bulkUpdateAttendance(
  meetingId: number,
  participantIds: number[],
  status: 'CO_MAT' | 'VANG_MAT',
): Promise<any> {
  return apiPut<any>(`/meetings/${meetingId}/attendance/bulk`, {
    participant_ids: participantIds,
    status,
  });
}
