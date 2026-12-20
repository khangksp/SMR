import { apiGet, apiPost } from '@/utils/apiClient';
import { MeetingRecording } from '@/types';
import { PickedFile, toFormFile } from '@/utils/files';

/** Danh sách file ghi âm của cuộc họp (GET /meetings/<id>/recordings) */
export async function getRecordings(meetingId: number): Promise<MeetingRecording[]> {
  return apiGet<MeetingRecording[]>(`/meetings/${meetingId}/recordings`);
}

/**
 * Tải file ghi âm lên (POST /meetings/<id>/recordings, multipart) — Thư ký/Chủ trì.
 * BE chỉ nhận đuôi audio (mp3, m4a, wav, aac, ogg, webm, mp4, opus, 3gp, amr).
 */
export async function uploadRecording(
  meetingId: number,
  file: PickedFile,
  thoiLuongGiay?: number | null,
  speakingRequestId?: number | null,
): Promise<MeetingRecording> {
  const fd = new FormData();
  fd.append('file', toFormFile(file));
  if (thoiLuongGiay) fd.append('thoi_luong_giay', String(Math.round(thoiLuongGiay)));
  // Gắn vào đúng lượt phát biểu (nếu có) để biên bản AI biết câu nào thuộc lượt nào.
  // BE chỉ cho gắn vào lượt của CHÍNH người đang tải lên.
  if (speakingRequestId) fd.append('speaking_request_id', String(speakingRequestId));
  return apiPost<MeetingRecording>(`/meetings/${meetingId}/recordings`, fd);
}

/** Các đoạn ghi âm + văn bản STT của MỘT lượt phát biểu. */
export async function getRecordingsOfSpeakingTurn(
  meetingId: number,
  requestId: number,
): Promise<MeetingRecording[]> {
  return apiGet<MeetingRecording[]>(
    `/meetings/${meetingId}/speaking-requests/${requestId}/recordings`,
  );
}

/** Endpoint file ghi âm (stream có JWT) — dùng với utils/files.downloadProtectedFile */
export function recordingFileEndpoint(meetingId: number, recordingId: number): string {
  return `/meetings/${meetingId}/recordings/${recordingId}/file`;
}
