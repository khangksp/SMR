import type { TrangThaiPhatBieu } from "./enums";
import type { User } from "./user";

export interface SpeakingRequest {
  id: number;
  meeting_id: number;
  user_id: number;
  trang_thai: TrangThaiPhatBieu;
  thu_tu: number | null;
  requested_at: string;
  decided_by: number | null;
  decided_at: string | null;
  user: User | null;
  /** Người đã được duyệt: lượt nói theo thứ tự Chủ trì duyệt (1 = đang nói). null nếu chưa duyệt / đã xong. */
  luot?: number | null;
  /** Đang giữ micro (lượt 1). Người duyệt sau chờ tới lượt. */
  dang_phat_bieu?: boolean;
  /** Đang chờ ai nói xong (chỉ có ở người được duyệt mà chưa tới lượt). */
  cho_nguoi?: string | null;
}

/** Người này đang phát biểu thật (được duyệt VÀ tới lượt). Dữ liệu cũ không có `dang_phat_bieu` thì coi như đúng. */
export function isSpeakingNow(r: SpeakingRequest) {
  return r.trang_thai === "DA_CHAP_NHAN" && r.dang_phat_bieu !== false;
}
