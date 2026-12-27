import type { TrangThaiBienBan } from "./enums";
import type { Meeting, MeetingParticipant } from "./meeting";

export interface MeetingMinutes {
  id: number;
  meeting_id: number;
  noi_dung_chinh: string | null;
  y_kien_thao_luan: string | null;
  ket_luan_chu_tri: string | null;
  file_path: string | null;
  /** Đã nạp vào trang Soạn biên bản (biên bản chia đoạn). */
  has_blocks?: boolean;
  trang_thai: TrangThaiBienBan;
  created_by: number | null;
  approved_by: number | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MeetingMinutesFull {
  meeting: Meeting;
  participants: MeetingParticipant[];
  minutes: MeetingMinutes | null;
  /** Biên bản soạn trên trang Soạn biên bản: Chủ trì, Thư ký luôn có; người khác có khi đã công bố. */
  document?: MinutesDocument | null;
}

export interface AssignmentProblem {
  block_id: string;
  doan: string;
  loi: string;
}

export interface MinutesDocument {
  meta: MinutesMeta;
  blocks: MinutesBlock[] | null;
  /** Ghi chú của Chủ trì chưa xử lý (chỉ Chủ trì, Thư ký thấy). */
  ghi_chu_chua_xu_ly: number;
  /** Việc giao chưa đủ 1 A và ít nhất 1 R. */
  loi_giao_viec: AssignmentProblem[];
}

/** Ghi chú trên biên bản như comment của Word (Chủ trì ghi, Thư ký sửa rồi đánh dấu đã xử lý). */
export interface MinutesComment {
  id: number;
  block_id: string;
  trich_dan: string | null;
  noi_dung: string;
  user_id: number | null;
  ho_va_ten: string | null;
  da_xu_ly: boolean;
  created_at: string;
  updated_at: string | null;
  tra_loi: MinutesComment[];
}

/** Trang Soạn biên bản: biên bản chia thành từng đoạn để sửa và gán người (RACI). */
export type LoaiDoan = "tieu_de" | "noi_dung" | "bang" | "ky_thuat";
export type VaiTroRaci = "R" | "A" | "C" | "I";

export interface MinutesAssignee {
  user_id: number;
  ho_va_ten: string;
  vai_tro: VaiTroRaci;
  /** Hệ thống tự gợi ý theo tên trong đoạn; Thư ký kiểm tra lại. */
  goi_y?: boolean;
}

export type CanLe = "left" | "center" | "right" | "justify";
/** Gạch đầu dòng: "-", "•", "+". */
export type KieuDauDong = "dash" | "dot" | "plus";
/** Thụt lề kéo trên thước, đơn vị cm: lề trái của đoạn và dòng đầu (so với lề trái). */
export interface ThutLe {
  left: number;
  first: number;
}

export interface MinutesBlock {
  id: string;
  loai: LoaiDoan;
  section: string | null;
  /** Đoạn nằm trong mục Kết luận: ứng viên để giao việc. */
  trong_ket_luan: boolean;
  text: string;
  /** Đoạn có định dạng (đậm, nghiêng, màu...). Không có thì hiển thị `text`. */
  html?: string | null;
  /** Căn lề đoạn; không có thì theo kiểu đoạn (đoạn văn căn đều). */
  align?: CanLe | null;
  list?: KieuDauDong | null;
  indent?: ThutLe | null;
  /** Bảng: định dạng từng ô (cùng kích thước với bảng, null = chữ thường) và căn lề từng ô. */
  cells_html?: (string | null)[][] | null;
  cell_align?: (CanLe | null)[][] | null;
  /** Màu nền từng ô bảng. */
  cell_bg?: (string | null)[][] | null;
  assignees: MinutesAssignee[];
  cong_viec: string;
  thoi_han: string | null;
  /** Đoạn sinh ra từ một ý kiến thành viên (mục Ý kiến): bỏ tích thì đoạn bị gỡ khỏi biên bản. */
  y_kien_id?: number | null;
}

export interface MinutesPerson {
  user_id: number;
  ho_va_ten: string;
  don_vi: string;
  roles: string[];
  attendance_status: string;
  hinh_thuc_tham_du: string;
  ly_do_vang_mat: string | null;
}

/** Phần đầu, phần cuối của biên bản theo mẫu (thư ký sửa được). */
export interface MinutesMetaText {
  co_quan: string;
  don_vi: string;
  so_hieu: string;
  dia_danh_ngay: string;
  tieu_de: string;
  phu_de: string;
  ket_thuc: string;
  chuc_danh_trai: string;
  ky_trai: string;
  chuc_danh_phai: string;
  ky_phai: string;
  noi_nhan: string;
}

export interface MinutesMeta extends MinutesMetaText {
  /** Định dạng (đậm, màu...) của từng trường; trường không có thì hiển thị chữ thường. */
  html?: Partial<Record<keyof MinutesMetaText, string>>;
  align?: Partial<Record<keyof MinutesMetaText, CanLe>>;
  /** Mã các ý kiến đã từng đưa vào biên bản (bỏ ra rồi thì không tự đưa lại). */
  y_kien_da_dua?: number[];
}

export interface MinutesEditorData {
  meta: MinutesMeta;
  meeting_info: {
    tieu_de: string;
    trang_thai: string;
    bat_dau: string | null;
    ket_thuc_du_kien: string | null;
    dia_diem: string;
    chu_tri: string[];
    thu_ky: string[];
    co_mat: number;
    tong_so: number;
  };
  people: MinutesPerson[];
  blocks: MinutesBlock[] | null;
  minutes_status: TrangThaiBienBan | null;
  updated_at: string | null;
  can_edit: boolean;
  my_roles?: string[];
  /** Chủ trì, Thư ký ghi chú được khi biên bản chưa công bố. */
  can_comment?: boolean;
  /** Chủ trì đang có biên bản chờ duyệt. */
  can_review?: boolean;
  comments?: MinutesComment[];
  ai_enabled: boolean;
}

/** Công việc giao từ biên bản đã duyệt (GET /meetings/<id>/tasks, /tasks/mine). */
export type TrangThaiCongViec = "CHUA_LAM" | "DANG_LAM" | "HOAN_THANH";
export interface MeetingTask {
  id: number;
  meeting_id: number;
  meeting_tieu_de: string | null;
  /** Giờ họp thực tế (chưa có thì giờ dự kiến): phân biệt các cuộc họp trùng tên. */
  meeting_bat_dau?: string | null;
  block_id: string;
  ten_cong_viec: string;
  noi_dung: string;
  thoi_han: string | null;
  trang_thai: TrangThaiCongViec;
  qua_han: boolean;
  vai_tro_cua_toi?: VaiTroRaci[];
  co_the_cap_nhat?: boolean;
  /** Người xem sửa được thời hạn: Chủ trì/Thư ký của cuộc họp, KHÔNG phải R/A của chính việc này. */
  co_the_sua_han?: boolean;
  completed_at: string | null;
  assignees: { user_id: number; ho_va_ten: string | null; vai_tro: VaiTroRaci }[];
  minh_chung?: TaskEvidence[];
  updated_at?: string | null;
}

export interface TaskEvidence {
  id: number;
  user_id: number | null;
  ho_va_ten: string | null;
  ten_file: string;
  /** Đường dẫn API (sau /api/v1), cần kèm token: dùng fetchFileBlobUrl. */
  url: string;
  created_at: string;
}
