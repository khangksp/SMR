import { apiFetch, apiGet, apiPost } from '@/utils/apiClient';
import type { AiMeetingStatus, MeetingMinutes, MeetingRecording } from '@/types';

/**
 * Tích hợp AI Meeting (STT_pipeline) + Chatbot/BCTM qua BE — xem SMR_BE/app/routes/aiMeeting.py.
 * Mỗi bản ghi âm được BE gửi sang AI Meeting như 1 lượt nói của người ghi; transcript lưu vào bản
 * ghi (`stt_status`, `transcript`). Thư ký lấy transcript + biên bản .docx đổ vào dự thảo.
 */

/** AI Meeting sửa câu chữ và soạn biên bản: cuộc họp dài có thể mất vài phút. */
const AI_WAIT_MS = 600_000;

/** Tình trạng tích hợp của cuộc họp: mã sự kiện AI, số bản ghi theo trạng thái, lượt nói bên STT. */
export async function getAiStatus(meetingId: number): Promise<AiMeetingStatus> {
  return apiGet<AiMeetingStatus>(`/meetings/${meetingId}/ai/status`);
}

/** Transcript ghép của cả cuộc họp (đã hiệu đính tên người, thuật ngữ). */
export async function getAiTranscript(meetingId: number): Promise<string> {
  const res = await apiFetch<{ text: string }>(`/meetings/${meetingId}/ai/transcript`, { timeoutMs: AI_WAIT_MS });
  return res?.text ?? '';
}

/** Thư ký: đổ transcript + file .docx do AI soạn vào DỰ THẢO biên bản. */
export async function createAiMinutesDraft(
  meetingId: number,
): Promise<MeetingMinutes & { ai_docx_error?: string | null }> {
  return apiFetch(`/meetings/${meetingId}/ai/minutes-draft`, { method: 'POST', body: '{}', timeoutMs: AI_WAIT_MS });
}

/** Gửi lại 1 bản ghi sang AI Meeting (sau khi lỗi mạng/STT hoặc muốn làm mới). */
export async function retranscribe(meetingId: number, recordingId: number): Promise<MeetingRecording> {
  return apiPost<MeetingRecording>(`/meetings/${meetingId}/recordings/${recordingId}/transcribe`, {});
}
