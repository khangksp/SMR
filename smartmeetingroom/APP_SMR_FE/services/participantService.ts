import { apiDelete, apiGet, apiPost, apiPut } from '@/utils/apiClient';
import { AttendanceMode, InviteStatus, MeetingParticipant, ParticipantRole } from '@/types';

/** Danh sách người tham dự (GET /meetings/<id>/participants) */
export async function getParticipants(meetingId: number): Promise<MeetingParticipant[]> {
  return apiGet<MeetingParticipant[]>(`/meetings/${meetingId}/participants`);
}

/**
 * Phản hồi lời mời của chính mình (POST /meetings/<id>/participants/respond).
 * `lyDoVangMat` BẮT BUỘC khi status = 'TU_CHOI' — BE từ chối nếu để trống.
 */
export async function respondMeetingInvitation(
  meetingId: number,
  status: InviteStatus,
  lyDoVangMat?: string,
  hinhThuc?: AttendanceMode,
): Promise<MeetingParticipant> {
  return apiPost<MeetingParticipant>(`/meetings/${meetingId}/participants/respond`, {
    status,
    ly_do_vang_mat: lyDoVangMat,
    ...(hinhThuc ? { hinh_thuc_tham_du: hinhThuc } : {}),
  });
}

/** Tự đổi hình thức tham dự: tại phòng ↔ từ xa (PUT .../participants/me/attendance-mode). */
export async function setMyAttendanceMode(meetingId: number, hinhThuc: AttendanceMode): Promise<MeetingParticipant> {
  return apiPut<MeetingParticipant>(`/meetings/${meetingId}/participants/me/attendance-mode`, {
    hinh_thuc_tham_du: hinhThuc,
  });
}

/** Danh sách vắng mặt kèm lý do (GET /meetings/<id>/participants/absentees) */
export async function getAbsentees(meetingId: number): Promise<MeetingParticipant[]> {
  return apiGet<MeetingParticipant[]>(`/meetings/${meetingId}/participants/absentees`);
}

/**
 * Thêm người tham dự với 1 vai trò (POST /meetings/<id>/participants) — Thư ký/Chủ trì.
 * Người đã có mặt thì được CỘNG THÊM vai trò (BE gộp vào cùng 1 dòng).
 */
export async function addParticipant(
  meetingId: number,
  userId: number,
  role: ParticipantRole,
): Promise<MeetingParticipant> {
  return apiPost<MeetingParticipant>(`/meetings/${meetingId}/participants`, { user_id: userId, role });
}

/** Đặt / xoá chức danh trong cuộc họp của một người (PUT …/title) — Thư ký, Chủ trì; chuỗi rỗng = xoá. */
export async function setParticipantTitle(
  meetingId: number,
  participantId: number,
  chucDanh: string,
): Promise<MeetingParticipant> {
  return apiPut<MeetingParticipant>(`/meetings/${meetingId}/participants/${participantId}/title`, {
    chuc_danh: chucDanh,
  });
}

/** Xoá người tham dự (DELETE) — Thư ký; BE từ chối nếu người đó đã phản hồi lời mời. */
export async function removeParticipant(meetingId: number, participantId: number): Promise<void> {
  return apiDelete<void>(`/meetings/${meetingId}/participants/${participantId}`);
}

/**
 * Chủ trì giao vai Chủ trì / Thư ký cho người này (PUT .../roles/<role>) — mỗi cuộc họp đúng một người
 * mỗi vai, người đang giữ tự lùi về Thành viên.
 */
export async function transferParticipantRole(
  meetingId: number,
  participantId: number,
  role: 'CHU_TRI' | 'THU_KY',
): Promise<MeetingParticipant> {
  return apiPut<MeetingParticipant>(`/meetings/${meetingId}/participants/${participantId}/roles/${role}`);
}

/**
 * Bỏ 1 vai trò của người tham dự (DELETE .../roles/<role>) — Thư ký/Chủ trì. Người đó VẪN ở lại
 * cuộc họp, chỉ mất vai trò đó. Không áp dụng cho Chủ trì/Thư ký (đổi người qua transferParticipantRole).
 */
export async function removeParticipantRole(
  meetingId: number,
  participantId: number,
  role: ParticipantRole,
): Promise<MeetingParticipant> {
  return apiDelete<MeetingParticipant>(
    `/meetings/${meetingId}/participants/${participantId}/roles/${role}`,
  );
}

/** Gán/bỏ quyền Hỗ trợ điều hành (PUT .../assist-role) — Chủ trì. */
export async function setAssistRole(
  meetingId: number,
  participantId: number,
  granted: boolean,
): Promise<MeetingParticipant> {
  return apiPut<MeetingParticipant>(`/meetings/${meetingId}/participants/${participantId}/assist-role`, {
    granted,
  });
}
