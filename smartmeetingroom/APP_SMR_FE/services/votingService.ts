import { apiGet, apiPost } from '@/utils/apiClient';
import { VotingSession, VotingResult } from '@/types';

/**
 * Lấy danh sách các phiên biểu quyết trong cuộc họp (GET /meetings/<id>/voting-sessions)
 */
export async function getVotingSessions(meetingId: number): Promise<VotingSession[]> {
  return apiGet<VotingSession[]>(`/meetings/${meetingId}/voting-sessions`);
}

/**
 * Tạo phiên biểu quyết mới (POST /meetings/<id>/voting-sessions)
 * Chỉ Chủ trì cuộc họp (CHU_TRI)
 */
export async function createVotingSession(
  meetingId: number,
  payload: {
    tieu_de: string;
    cac_lua_chon: string[];
    thoi_luong_giay?: number;
  },
): Promise<VotingSession> {
  return apiPost<VotingSession>(`/meetings/${meetingId}/voting-sessions`, payload);
}

/**
 * Lấy kết quả thống kê của một phiên biểu quyết (GET /meetings/<id>/voting-sessions/<sid>/results)
 */
export async function getVotingResults(meetingId: number, sessionId: number): Promise<VotingResult> {
  return apiGet<VotingResult>(`/meetings/${meetingId}/voting-sessions/${sessionId}/results`);
}

/**
 * Bỏ phiếu biểu quyết (POST /meetings/<id>/voting-sessions/<sid>/vote)
 * Bỏ phiếu lại sẽ ghi đè lựa chọn trước đó
 */
export async function castVote(meetingId: number, sessionId: number, luaChon: string): Promise<any> {
  return apiPost<any>(`/meetings/${meetingId}/voting-sessions/${sessionId}/vote`, {
    lua_chon: luaChon,
  });
}

/**
 * Đóng sớm phiên biểu quyết (POST /meetings/<id>/voting-sessions/<sid>/close)
 * Chỉ Chủ trì cuộc họp (CHU_TRI)
 */
export async function closeVotingSession(meetingId: number, sessionId: number): Promise<VotingSession> {
  return apiPost<VotingSession>(`/meetings/${meetingId}/voting-sessions/${sessionId}/close`);
}
