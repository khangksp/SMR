import type { LoaiThongBao } from "./enums";

export interface AppNotification {
  id: number;
  user_id: number;
  meeting_id: number | null;
  loai: LoaiThongBao;
  noi_dung: string;
  /** Chỗ cần mở khi bấm (cùng dữ liệu với push): task_id → đúng việc, poll_id → đúng phiếu lấy ý kiến. */
  du_lieu?: { type?: string; task_id?: number; poll_id?: number; meeting_id?: number } | null;
  is_read: boolean;
  created_at: string;
}
