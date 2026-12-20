import type { User } from "./user";
import type { TrangThaiTaiLieu } from "./enums";

export interface DocumentFeedback {
  id: number;
  document_id: number;
  don_vi_tham_van_id: number | null;
  don_vi_tham_van: User | null;
  noi_dung: string | null;
  file_path: string | null;
  created_at: string;
}

export interface DocumentVersion {
  id: number;
  document_id: number;
  version: number;
  tieu_de: string;
  file_path: string;
  uploaded_by: number | null;
  created_at: string;
}

/** Một bước trong "Trao đổi khi duyệt" — công khai cho mọi người trong cuộc họp. */
export interface DocumentReviewLog {
  id: number;
  document_id: number;
  user_id: number | null;
  nguoi_thuc_hien: string | null;
  hanh_dong: "GUI_DUYET" | "TRA_VE" | "DUYET_THAM_VAN" | "DUYET_CHOT" | "GOP_Y" | "HOAN_THIEN" | "DUYET_CUOI";
  noi_dung: string | null;
  version: number | null;
  created_at: string;
}

export interface DocumentItem {
  id: number;
  meeting_id: number;
  tieu_de: string;
  file_path: string;
  version: number;
  trang_thai: TrangThaiTaiLieu;
  /** Lý do Chủ trì từ chối ở lần chair-review gần nhất (null nếu chưa từng bị từ chối). */
  chair_comment: string | null;
  /** Góp ý từ (các) đơn vị tham vấn — BE nhúng kèm trong response tài liệu. */
  feedbacks: DocumentFeedback[];
  /** Các phiên bản CŨ đã bị `revise` thay thế — bản hiện hành nằm ở `file_path`/`version` trên. */
  previous_versions: DocumentVersion[];
  /** Trao đổi khi duyệt, cũ trước mới sau. */
  lich_su_duyet: DocumentReviewLog[];
  uploaded_by: number | null;
  created_at: string;
  updated_at: string;
}
