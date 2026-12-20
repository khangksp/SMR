import { fetchFileBlobUrl, request } from "@/api/client";
import type { MeetingRecording } from "@/types";

export const meetingRecordingService = {
  list(meetingId: number) {
    return request<MeetingRecording[]>({ method: "GET", url: `/meetings/${meetingId}/recordings` });
  },

  getPlaybackUrl(meetingId: number, recordingId: number) {
    return fetchFileBlobUrl(`/meetings/${meetingId}/recordings/${recordingId}/file`);
  },

  /** `speakingRequestId`: bản ghi tự động của MỘT lượt phát biểu — gắn vào đúng lượt đó. */
  upload(meetingId: number, file: File, thoiLuongGiay?: number, speakingRequestId?: number) {
    const formData = new FormData();
    formData.append("file", file);
    if (thoiLuongGiay != null) formData.append("thoi_luong_giay", String(thoiLuongGiay));
    if (speakingRequestId != null) formData.append("speaking_request_id", String(speakingRequestId));
    return request<MeetingRecording>({
      method: "POST",
      url: `/meetings/${meetingId}/recordings`,
      data: formData,
    });
  },
};
