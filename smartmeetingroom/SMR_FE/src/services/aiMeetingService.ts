import { request } from "@/api/client";
import type { AiMeetingStatus, AiMinutesDraftResult, BctmTasks, MeetingRecording } from "@/types";

/** Gọi STT/chatbot có thể mất tới ~1 phút (Gemini sinh biên bản, chatbot kéo file) → timeout riêng. */
const SLOW_TIMEOUT = 180_000;

export const aiMeetingService = {
  status(meetingId: number) {
    return request<AiMeetingStatus>({ method: "GET", url: `/meetings/${meetingId}/ai/status` });
  },

  transcript(meetingId: number) {
    return request<{ text: string }>({
      method: "GET",
      url: `/meetings/${meetingId}/ai/transcript`,
      timeout: SLOW_TIMEOUT,
    });
  },

  createMinutesDraft(meetingId: number) {
    return request<AiMinutesDraftResult>({
      method: "POST",
      url: `/meetings/${meetingId}/ai/minutes-draft`,
      timeout: SLOW_TIMEOUT,
    });
  },

  tasks(meetingId: number) {
    return request<BctmTasks>({ method: "GET", url: `/meetings/${meetingId}/ai/tasks`, timeout: SLOW_TIMEOUT });
  },

  retranscribe(meetingId: number, recordingId: number) {
    return request<MeetingRecording>({
      method: "POST",
      url: `/meetings/${meetingId}/recordings/${recordingId}/transcribe`,
    });
  },
};
