import type { TrangThaiYeuCauHoTro } from "./enums";
import type { User } from "./user";

export interface SupportRequest {
  id: number;
  meeting_id: number;
  user_id: number;
  noi_dung: string;
  dia_diem: string | null;
  trang_thai: TrangThaiYeuCauHoTro;
  resolved_by: number | null;
  resolved_note: string | null;
  created_at: string;
  resolved_at: string | null;
  user: User | null;
  resolver: User | null;
}
