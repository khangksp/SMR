import { apiGet, apiPost, apiPut } from '@/utils/apiClient';
import { MicState, ScreenShareSession } from '@/types';

/**
 * Trạng thái chia sẻ màn hình / micro trong cuộc họp — app chỉ HIỂN THỊ và bật/tắt trạng thái,
 * media thật (WebRTC) chưa triển khai trên mobile (xem MOBILE_HANDOVER.md mục 13).
 */

export async function getScreenShare(meetingId: number): Promise<ScreenShareSession | null> {
  return apiGet<ScreenShareSession | null>(`/meetings/${meetingId}/screen-share`);
}

export async function startScreenShare(meetingId: number): Promise<ScreenShareSession> {
  return apiPost<ScreenShareSession>(`/meetings/${meetingId}/screen-share/start`);
}

export async function stopScreenShare(meetingId: number, sessionId: number): Promise<ScreenShareSession> {
  return apiPost<ScreenShareSession>(`/meetings/${meetingId}/screen-share/${sessionId}/stop`);
}

export async function getMicStates(meetingId: number): Promise<MicState[]> {
  return apiGet<MicState[]>(`/meetings/${meetingId}/mic-states`);
}

/**
 * Đặt trạng thái mic (PUT /meetings/<id>/mic-states {is_muted, target_user_id?}).
 * Không truyền targetUserId = mic của chính mình; Chủ trì/Thư ký có thể tắt mic người khác.
 */
export async function setMicState(
  meetingId: number,
  isMuted: boolean,
  targetUserId?: number,
): Promise<MicState> {
  return apiPut<MicState>(`/meetings/${meetingId}/mic-states`, {
    is_muted: isMuted,
    ...(targetUserId ? { target_user_id: targetUserId } : {}),
  });
}
