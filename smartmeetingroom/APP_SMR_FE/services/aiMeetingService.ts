import { apiGet, apiPost } from '@/utils/apiClient';
import type { AiMeetingStatus, MeetingMinutes, MeetingRecording } from '@/types';

/**
 * Tích hợp AI Meeting (STT_pipeline) + Chatbot/BCTM qua BE — xem SMR_BE/app/routes/aiMeeting.py.
 * Mỗi bản ghi âm được BE gửi sang AI Meeting như 1 lượt nói của người ghi; transcript lưu vào bản
 * ghi (`stt_status`, `transcript`). Thư ký lấy transcript + biên bản .docx (Gemini) đổ vào dự thảo.
 */

/** Tình trạng tích hợp của cuộc họp: mã sự kiện AI, số bản ghi theo trạng thái, lượt nói bên STT. */
export async function getAiStatus(meetingId: number): Promise<AiMeetingStatus> {
  return apiGet<AiMeetingStatus>(`/meetings/${meetingId}/ai/status`);
}

/** Transcript ghép của cả cuộc họp (đã hiệu đính tên người, thuật ngữ). Mất vài giây. */
export async function getAiTranscript(meetingId: number): Promise<string> {
  const res = await apiGet<{ text: string }>(`/meetings/${meetingId}/ai/transcript`);
  return res?.text ?? '';
}

/** Thư ký: đổ transcript + file .docx do AI sinh vào DỰ THẢO biên bản (~30 giây). */
export async function createAiMinutesDraft(
  meetingId: number,
): Promise<MeetingMinutes & { ai_docx_error?: string | null }> {
  return apiPost(`/meetings/${meetingId}/ai/minutes-draft`, {});
}

/** Gửi lại 1 bản ghi sang AI Meeting (sau khi lỗi mạng/STT hoặc muốn làm mới). */
export async function retranscribe(meetingId: number, recordingId: number): Promise<MeetingRecording> {
  return apiPost<MeetingRecording>(`/meetings/${meetingId}/recordings/${recordingId}/transcribe`, {});
}
