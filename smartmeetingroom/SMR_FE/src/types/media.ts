import type { TrangThaiPhien } from "./enums";

export interface ScreenShareSession {
  id: number;
  meeting_id: number;
  user_id: number;
  trang_thai: TrangThaiPhien;
  started_at: string;
  ended_at: string | null;
}

export interface MicState {
  id: number;
  meeting_id: number;
  user_id: number;
  is_muted: boolean;
  updated_at: string;
  updated_by: number | null;
}

/** Trạng thái gửi bản ghi sang AI Meeting (STT) — xem BE enums.TrangThaiSTT. null = chưa gửi. */
export type TrangThaiSTT = "CHO_XU_LY" | "DANG_XU_LY" | "HOAN_THANH" | "LOI" | "TAT";

export interface MeetingRecording {
  id: number;
  meeting_id: number;
  file_path: string;
  thoi_luong_giay: number | null;
  uploaded_by: number | null;
  uploader: { id: number; ho_va_ten: string } | null;
  /** Lượt phát biểu mà đoạn ghi âm này thuộc về — null = ghi âm tự do, không theo lượt nào. */
  speaking_request_id: number | null;
  created_at: string;
  stt_status: TrangThaiSTT | null;
  /** Văn bản STT trả về (bản ghi được coi là 1 lượt nói của người ghi). */
  transcript: string | null;
  stt_error: string | null;
  stt_record_id: number | null;
  stt_updated_at: string | null;
}
