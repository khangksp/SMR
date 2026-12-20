import type { MeetingMinutes } from "./minutes";

/** GET /meetings/:id/ai/status */
export interface AiMeetingStatus {
  enabled: boolean;
  ai_meeting_id: string;
  ai_meeting_id_custom: string | null;
  /** Số bản ghi theo trạng thái STT (khoá "CHUA_GUI" = bản ghi cũ trước khi có tích hợp). */
  recording_counts: Record<string, number>;
  /** Cuộc họp bên STT (null = STT chưa có lượt nói nào cho mã này). */
  stt_meeting: {
    id_cuoc_hop: string;
    so_luot_noi: number;
    nguoi_noi: string[];
    tong_segments: number;
    bat_dau: string;
    ket_thuc: string;
  } | null;
  stt_error: string | null;
}

export interface RaciPerson {
  ho_va_ten: string;
  chuc_vu: string;
  ma_tai_khoan: string;
}

/** 1 nhiệm vụ BCTM đã chốt từ biên bản (R = thực hiện, A = chịu trách nhiệm, C = tham vấn, I = được báo). */
export interface BctmTask {
  id: number | null;
  cong_viec: string;
  trich_dan: string;
  thoi_han: string | null;
  da_giao: boolean;
  R: RaciPerson | null;
  A: RaciPerson | null;
  C: RaciPerson | null;
  I: RaciPerson | null;
}

export interface BctmAssignedBlock {
  id: string;
  section: string | null;
  text: string;
  cong_viec: string | null;
  thoi_han: string | null;
  assignees: { ho_va_ten?: string; ten?: string; chuc_vu?: string }[];
  da_xac_nhan: boolean;
  trong_ket_luan: boolean;
}

/** GET /meetings/:id/ai/tasks — biên bản bên chatbot/BCTM + RACI đã chốt. */
export interface BctmTasks {
  ai_meeting_id: string;
  bctm_minutes_id: number | null;
  file_name: string | null;
  presiding_member: string | null;
  meeting_date: string | null;
  source: string | null;
  da_chot_raci: boolean;
  raci_result_id: number | null;
  participant_count: number | null;
  block_count: number | null;
  tasks: BctmTask[];
  assigned_blocks: BctmAssignedBlock[];
  bctm_updated_at: string | null;
}

export type AiMinutesDraftResult = MeetingMinutes & { ai_docx_error: string | null };
