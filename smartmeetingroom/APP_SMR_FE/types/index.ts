/**
 * Định nghĩa toàn bộ Data Models & Enums chuẩn theo tài liệu MOBILE_HANDOVER.md (Mục 8)
 */

// ==========================================
// 1. API Envelope & Base Types
// ==========================================

export interface ApiResponse<T> {
  status: 'success' | 'error';
  data: T;
  status_code: number;
}

export interface ApiErrorResponse {
  status: 'error';
  message: string;
  status_code: number;
}

// ==========================================
// 2. User
// ==========================================

/** Đơn vị/phòng ban (danh mục don_vi) */
export interface DonVi {
  id: number;
  ten_don_vi: string;
  created_at?: string;
}

export interface User {
  id: number;
  email: string;
  ho_va_ten: string;
  so_dien_thoai?: string | null;
  /** BE trả object DonVi (hoặc null) — KHÔNG phải chuỗi; hiển thị bằng don_vi?.ten_don_vi */
  don_vi?: DonVi | null;
  don_vi_id?: number | null;
  is_active: boolean;
  /** Tài khoản khách (email ngoài domain trường): chỉ tham dự khi được mời, không giữ vai trò điều hành */
  is_guest: boolean;
  /** Được thêm, sửa, xoá phòng. */
  can_manage_rooms?: boolean;
  created_at: string;
}

// Alias cho UserInfo để tương thích ngược với code cũ
export type UserInfo = User;

// ==========================================
// 3. Meeting
// ==========================================

export type MeetingType = 'CO_BIEU_QUYET' | 'KHONG_BIEU_QUYET';

export type MeetingStatus = 
  | 'DANG_CHUAN_BI_TAI_LIEU'
  | 'DA_LEN_LICH'
  | 'DANG_DIEN_RA'
  | 'DA_KET_THUC'
  | 'DA_HUY';

export interface Meeting {
  id: number;
  tieu_de: string;
  thoi_gian_bat_dau: string;
  thoi_gian_ket_thuc?: string | null;
  dia_diem?: string | null;
  room_id?: number | null;
  loai_cuoc_hop: MeetingType;
  trang_thai: MeetingStatus;
  created_by?: number | null;
  created_at: string;
  /** Hạn nộp / hạn duyệt tài liệu trước giờ họp (null = không giới hạn). */
  han_nop_tai_lieu?: string | null;
  han_duyet_tai_lieu?: string | null;
  /** Thư ký/Chủ trì đã khoá điểm danh — không tự điểm danh được nữa. */
  khoa_diem_danh?: boolean;
  // Các field quan hệ mở rộng nếu có
  /** Phòng đã gán (rút gọn từ BE Meeting.to_dict) — null nếu chưa chọn phòng */
  room?: { id: number; ten_phong: string; vi_tri: string } | null;
  /** Phần của chính người xem (chỉ có ở GET /meetings): vai trò, phản hồi thư mời, hình thức, điểm danh. */
  toi?: {
    vai_tro: string[];
    phan_hoi: 'CHO_PHAN_HOI' | 'DA_CHAP_NHAN' | 'TU_CHOI' | string;
    hinh_thuc: string;
    diem_danh: string;
  } | null;
}

export interface CreateMeetingPayload {
  tieu_de: string;
  thoi_gian_bat_dau: string; // ISO 8601 offset UTC
  thoi_gian_ket_thuc?: string | null;
  dia_diem?: string | null;
  room_id?: number | null;
  loai_cuoc_hop?: MeetingType;
  chu_tri_user_id: number;
  thanh_vien_user_ids?: number[];
  /** Bổ nhiệm Thư ký ngay lúc lập cuộc họp. Bỏ trống → người tạo là Thư ký. */
  thu_ky_user_ids?: number[];
  don_vi_tham_van_user_ids?: number[];
  /** Họp không có tài liệu: không đặt hạn nộp/duyệt, tạo xong gửi thư mời ngay. */
  khong_co_tai_lieu?: boolean;
}

export interface UpdateMeetingPayload {
  tieu_de?: string;
  thoi_gian_bat_dau?: string;
  thoi_gian_ket_thuc?: string | null;
  dia_diem?: string | null;
  room_id?: number | null;
}

// ==========================================
// 4. MeetingParticipant
// ==========================================

export type ParticipantRole = 
  | 'CHU_TRI'
  | 'THU_KY'
  | 'DON_VI_THAM_VAN'
  | 'THANH_VIEN'
  | 'HO_TRO_DIEU_HANH';

export type InviteStatus = 'CHO_PHAN_HOI' | 'DA_CHAP_NHAN' | 'TU_CHOI';

export type AttendanceStatus = 'CHUA_DIEM_DANH' | 'CO_MAT' | 'VANG_MAT';

export interface MeetingParticipant {
  id: number;
  meeting_id: number;
  user_id: number;
  roles: ParticipantRole[];
  invite_status: InviteStatus;
  /** Lý do vắng mặt — bắt buộc khi từ chối lời mời; null khi đang dự. */
  ly_do_vang_mat: string | null;
  attendance_status: AttendanceStatus;
  /** Dự tại phòng (TRUC_TIEP) hay từ xa (TRUC_TUYEN). */
  hinh_thuc_tham_du?: AttendanceMode;
  checked_in_at?: string | null;
  /** Giờ đến so với giờ họp; null khi chưa có mặt hoặc cuộc họp cũ không đủ dữ liệu. */
  arrival_status?: 'SOM' | 'DUNG_GIO' | 'TRE' | null;
  arrival_minutes?: number | null;
  /** Chức danh trong cuộc họp này (vd "Đại diện Phòng Đào tạo") — khác chức vụ trong hồ sơ; null nếu chưa đặt. */
  chuc_danh?: string | null;
  user: User;
}

export type AttendanceMode = 'TRUC_TIEP' | 'TRUC_TUYEN';

// ==========================================
// 5. AgendaItem
// ==========================================

export interface AgendaItem {
  id: number;
  meeting_id: number;
  thu_tu: number;
  tieu_de: string;
  mo_ta?: string | null;
  thoi_luong_phut?: number | null;
  nguoi_trinh_bay_user_id?: number | null;
  nguoi_trinh_bay?: User | null;
  file_path?: string | null;
}

// ==========================================
// 6. Document & Feedbacks
// ==========================================

export type DocumentStatus = 
  | 'DANG_SOAN'
  | 'CHO_CHU_TRI_DUYET'
  | 'DANG_THAM_VAN'
  | 'DA_NHAN_GOP_Y'
  | 'CHO_DUYET_CUOI'
  | 'DA_CHOT';

export interface DocumentFeedback {
  id: number;
  document_id: number;
  don_vi_tham_van_id: number;
  noi_dung: string;
  file_path?: string | null;
  created_at: string;
  don_vi_tham_van?: User | null;
}

export interface DocumentVersion {
  id: number;
  document_id: number;
  version: number;
  tieu_de: string;
  file_path: string;
  uploaded_by?: number | null;
  created_at: string;
}

export interface Document {
  id: number;
  meeting_id: number;
  tieu_de: string;
  file_path: string;
  version: number;
  trang_thai: DocumentStatus;
  chair_comment?: string | null;
  uploaded_by?: number | null;
  feedbacks: DocumentFeedback[];
  previous_versions: DocumentVersion[];
  /** Trao đổi khi duyệt (gửi / trả về / duyệt + lời nhắn), cũ trước mới sau. */
  lich_su_duyet?: DocumentReviewLog[];
  created_at: string;
  updated_at: string;
}

export interface DocumentReviewLog {
  id: number;
  nguoi_thuc_hien: string | null;
  hanh_dong: 'GUI_DUYET' | 'TRA_VE' | 'DUYET_THAM_VAN' | 'DUYET_CHOT' | 'GOP_Y' | 'HOAN_THIEN' | 'DUYET_CUOI';
  noi_dung: string | null;
  version: number | null;
  created_at: string;
}

// ==========================================
// 7. Attendance
// ==========================================

export interface AttendanceStats {
  meeting_id: number;
  total: number;
  by_status: {
    CHUA_DIEM_DANH: number;
    CO_MAT: number;
    VANG_MAT: number;
  };
  /** Trong số người có mặt: tại phòng / trực tuyến. */
  present_by_mode?: Record<AttendanceMode, number>;
  participants: MeetingParticipant[];
}

// ==========================================
// 8. SpeakingRequest
// ==========================================

export type SpeakingStatus = 
  | 'DANG_CHO'
  | 'DA_CHAP_NHAN'
  | 'TU_CHOI'
  | 'DA_HUY'
  | 'DA_PHAT_BIEU';

export interface SpeakingRequest {
  id: number;
  meeting_id: number;
  user_id: number;
  trang_thai: SpeakingStatus;
  thu_tu?: number | null;
  requested_at: string;
  decided_by?: number | null;
  decided_at?: string | null;
  user: User;
  /** Người đã được duyệt: lượt nói theo thứ tự Chủ trì duyệt (1 = đang nói). */
  luot?: number | null;
  /** Đang giữ micro (lượt 1). Người duyệt sau chờ tới lượt. */
  dang_phat_bieu?: boolean;
  /** Đang chờ ai nói xong (chỉ có ở người được duyệt mà chưa tới lượt). */
  cho_nguoi?: string | null;
}

// ==========================================
// 9. ScreenShare & MicState
// ==========================================

export interface ScreenShareSession {
  id: number;
  meeting_id: number;
  user_id: number;
  trang_thai: 'ACTIVE' | 'ENDED';
  started_at: string;
  ended_at?: string | null;
}

export interface MicState {
  id: number;
  meeting_id: number;
  user_id: number;
  is_muted: boolean;
  updated_at: string;
  updated_by?: number | null;
}

// ==========================================
// 10. VotingSession & Vote
// ==========================================

export type VotingStatus = 'DANG_DIEN_RA' | 'DA_KET_THUC';

export interface Vote {
  id: number;
  voting_session_id: number;
  user_id: number;
  lua_chon: string;
  created_at: string;
}

export interface VotingSession {
  id: number;
  meeting_id: number;
  tieu_de: string;
  cac_lua_chon: string[];
  trang_thai: VotingStatus;
  thoi_luong_giay: number;
  started_at: string;
  ended_at?: string | null;
  created_by: number;  /** Phiếu đã bỏ (BE trả kèm) */
  votes?: Vote[];
}

export interface VotingResult {
  session: VotingSession;
  tally: Record<string, number>;
  total_votes: number;
}

// ==========================================
// 11. MeetingMinutes
// ==========================================

export type MinutesStatus = 'DU_THAO' | 'CHO_DUYET' | 'DA_DUYET';

export interface MeetingMinutes {
  id: number;
  meeting_id: number;
  noi_dung_chinh?: string | null;
  y_kien_thao_luan?: string | null;
  ket_luan_chu_tri?: string | null;
  file_path?: string | null;
  trang_thai: MinutesStatus;
  created_by: number;
  approved_by?: number | null;
  approved_at?: string | null;
  created_at: string;
  updated_at: string;
  /** Đã soạn trên trang Soạn biên bản (web). */
  has_blocks?: boolean;
}

// ==========================================
// 12. PersonalNote
// ==========================================

export interface PersonalNote {
  id: number;
  meeting_id: number;
  document_id?: number | null;
  user_id: number;
  noi_dung: string;
  page_number?: number | null;
  pos_x?: number | null;
  pos_y?: number | null;
  width?: number | null;
  height?: number | null;
  created_at: string;
  updated_at: string;
}

/** Nét vẽ tay / tô sáng trên trang PDF (riêng từng người). Toạ độ tương đối theo trang 0..1. */
export interface InkStroke {
  tool: 'pen' | 'highlighter';
  color: string;
  /** Bề dày tương đối theo bề rộng trang. */
  width: number;
  points: [number, number][];
}
export interface InkPage {
  page_number: number;
  strokes: InkStroke[];
}

// ==========================================
// 13. Opinion
// ==========================================

export interface Opinion {
  id: number;
  meeting_id: number;
  user_id: number;
  document_id?: number | null;
  noi_dung: string;
  created_at: string;
  user: User;
}

// ==========================================
// 14. SupportRequest
// ==========================================

export type SupportRequestStatus = 'CHO_XU_LY' | 'DA_XU_LY' | 'DA_HUY';

export interface SupportRequest {
  id: number;
  meeting_id: number;
  user_id: number;
  noi_dung: string;
  dia_diem?: string | null;
  trang_thai: SupportRequestStatus;
  resolved_by?: number | null;
  resolved_note?: string | null;
  created_at: string;
  resolved_at?: string | null;
  user: User;
  resolver?: User | null;
}

// ==========================================
// 15. Room & SeatingChart
// ==========================================

export type RoomStatus = 'SAN_SANG' | 'DANG_SU_DUNG' | 'BAO_TRI';

export interface Room {
  id: number;
  ten_phong: string;
  suc_chua: number;
  vi_tri: string;
  trang_thai: RoomStatus;
  ghi_chu?: string | null;
  seat_layout?: any;
  created_at: string;
  updated_at: string;
}

/** Envelope phân trang — list API gọi kèm ?page=&page_size= (BE helpers/PaginationHelper.py). */
export interface Paginated<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  has_next: boolean;
}

export interface SeatingAssignment {
  id: number;
  seating_chart_id: number;
  user_id: number;
  vi_tri: string;
  /** Hệ thống tự xếp khi điểm danh. */
  tu_dong?: boolean;
  user: User;
}

/** Ghế trong sơ đồ — x, y là % vị trí tâm ghế trong khung thiết kế (0–100, gốc góc trên-trái).
 * Cùng cấu trúc JSON với web (SMR_FE/src/types/seatingChart.ts). */
export interface SeatingLayoutSeat {
  id: string;
  label: string;
  x: number;
  y: number;
}

/** Vật cố định (màn hình chiếu / cửa) — x, y góc trên-trái, width/height theo % khung. */
export interface SeatingFixture {
  id: string;
  type: 'screen' | 'door';
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SeatingLayout {
  tableShape?: 'rectangle' | 'circle' | 'u-shape';
  tableX?: number;
  tableY?: number;
  tableWidth?: number;
  tableHeight?: number;
  seats: SeatingLayoutSeat[];
  fixtures?: SeatingFixture[];
}

export interface SeatingChart {
  id: number;
  meeting_id: number;
  /** {} hoặc null nếu cuộc họp chưa có sơ đồ (không gắn phòng / phòng chưa thiết kế). */
  layout?: SeatingLayout | Record<string, never> | null;
  assignments: SeatingAssignment[];
}

// ==========================================
// 16. MeetingRecording
// ==========================================

/** Trạng thái gửi bản ghi sang AI Meeting (STT) — xem BE enums.TrangThaiSTT. null = bản ghi cũ. */
export type TrangThaiSTT = 'CHO_XU_LY' | 'DANG_XU_LY' | 'HOAN_THANH' | 'LOI' | 'TAT';

export interface MeetingRecording {
  id: number;
  meeting_id: number;
  file_path: string;
  thoi_luong_giay?: number | null;
  uploaded_by?: number | null;
  uploader?: { id: number; ho_va_ten: string } | null;
  created_at: string;
  stt_status?: TrangThaiSTT | null;
  /** Văn bản AI Meeting trả về (bản ghi = 1 lượt nói của người tải lên). */
  transcript?: string | null;
  stt_error?: string | null;
  stt_record_id?: number | null;
  stt_updated_at?: string | null;
  /** Lượt phát biểu mà đoạn ghi âm này thuộc về (null = ghi âm tự do). */
  speaking_request_id?: number | null;
}

/** GET /meetings/:id/ai/status */
export interface AiMeetingStatus {
  enabled: boolean;
  ai_meeting_id: string;
  ai_meeting_id_custom?: string | null;
  recording_counts: Record<string, number>;
  stt_meeting: {
    id_cuoc_hop: string;
    so_luot_noi: number;
    nguoi_noi: string[];
    tong_segments: number;
    bat_dau: string;
    ket_thuc: string;
  } | null;
  stt_error?: string | null;
}

// ==========================================
// 17. Notification
// ==========================================

export type NotificationType =
  | 'THU_MOI'
  | 'NHAC_LICH'
  | 'TAI_LIEU_CHOT'
  | 'BIEN_BAN_CONG_BO'
  | 'YEU_CAU_HO_TRO'
  | 'BAT_DAU_HOP'
  | 'THAY_DOI_LICH'
  | 'HUY_HOP'
  | 'TAI_LIEU'
  | 'GIAO_VIEC'
  | 'BIEN_BAN_DUYET'
  | 'LAY_Y_KIEN';

/** Công việc giao từ biên bản đã duyệt (GET /tasks/mine). */
export type TaskStatus = 'CHUA_LAM' | 'DANG_LAM' | 'HOAN_THANH';
export type RaciRole = 'R' | 'A' | 'C' | 'I';
export interface MeetingTask {
  id: number;
  meeting_id: number;
  meeting_tieu_de: string | null;
  ten_cong_viec: string;
  noi_dung: string;
  thoi_han: string | null; // YYYY-MM-DD
  trang_thai: TaskStatus;
  qua_han: boolean;
  vai_tro_cua_toi?: RaciRole[];
  co_the_cap_nhat?: boolean;
  /** Người xem sửa được thời hạn: Chủ trì/Thư ký của cuộc họp, KHÔNG phải R/A của chính việc này. */
  co_the_sua_han?: boolean;
  completed_at: string | null;
  assignees: { user_id: number; ho_va_ten: string | null; vai_tro: RaciRole }[];
  block_id?: string;
  minh_chung?: TaskEvidence[];
}

/** Ảnh minh chứng công việc; `url` là đường dẫn API (sau /api/v1), cần kèm token. */
export interface TaskEvidence {
  id: number;
  user_id: number | null;
  ho_va_ten: string | null;
  ten_file: string;
  url: string;
  created_at: string;
}

/** Một đoạn của biên bản soạn trên web (trang Soạn biên bản). */
export interface MinutesBlock {
  id: string;
  loai: 'tieu_de' | 'noi_dung' | 'bang' | 'ky_thuat';
  section: string | null;
  trong_ket_luan: boolean;
  text: string;
  html?: string | null;
  list?: 'dash' | 'dot' | 'plus' | null;
  assignees: { user_id: number; ho_va_ten: string; vai_tro: RaciRole }[];
  cong_viec: string;
  thoi_han: string | null;
  y_kien_id?: number | null;
}

export interface MinutesDocument {
  meta: Record<string, any>;
  blocks: MinutesBlock[] | null;
  ghi_chu_chua_xu_ly: number;
  loi_giao_viec: { block_id: string; doan: string; loi: string }[];
}

export interface Notification {
  id: number;
  user_id: number;
  meeting_id?: number | null;
  loai: NotificationType;
  noi_dung: string;
  /** Chỗ cần mở khi bấm (cùng dữ liệu với push): task_id → đúng việc, poll_id → đúng phiếu lấy ý kiến. */
  du_lieu?: { type?: string; task_id?: number; poll_id?: number; meeting_id?: number } | null;
  is_read: boolean;
  created_at: string;
}

// ---------------------------------------------------------------- Lấy ý kiến ngoài cuộc họp
export type PollRole = 'NGUOI_TAO' | 'NGUOI_CHO_Y_KIEN' | 'NGUOI_THEO_DOI';

export interface OpinionPollVote {
  id: number;
  poll_id: number;
  user_id: number;
  lua_chon: string[];
  y_kien_khac: string | null;
  trang_thai: 'NHAP' | 'DA_GUI';
  created_at: string;
  submitted_at: string | null;
}

/** GET /opinion-polls (danh sách) và /opinion-polls/<id> (chi tiết, thêm `targets`). */
export interface OpinionPoll {
  id: number;
  tieu_de: string;
  noi_dung: string | null;
  cac_lua_chon: string[];
  cho_chon_nhieu: boolean;
  /** Người được hỏi được THÊM LỰA CHỌN mới (ai cũng chọn được, tính % như đáp án gốc). */
  cho_y_kien_khac: boolean;
  /** Lựa chọn do người được hỏi thêm vào, kèm ai thêm. */
  lua_chon_them?: { lua_chon: string; user_id: number; ho_va_ten: string | null }[];
  /** Biểu quyết mật = ẩn danh: ai cũng thấy số phiếu, không ai thấy ai chọn gì. */
  bi_mat: boolean;
  han_chot: string | null;
  trang_thai: 'DANG_MO' | 'DA_DONG';
  created_by: number | null;
  creator: { id: number; ho_va_ten: string } | null;
  created_at: string;
  closed_at: string | null;
  dang_mo: boolean;
  vai_tro_cua_toi: PollRole[];
  duoc_bau: boolean;
  xem_duoc_ket_qua: boolean;
  phieu_cua_toi: OpinionPollVote | null;
}

export interface OpinionPollResults {
  dang_mo: boolean;
  /** Phiếu mật: không có danh sách người theo đáp án. */
  an_danh?: boolean;
  tally: Record<string, number>;
  nguoi_theo_dap_an: Record<string, { user_id: number; ho_va_ten: string }[]>;
  /** Ý kiến gõ tay từ trước khi đổi sang "thêm lựa chọn" (phiếu mật thì không có tên). */
  cac_y_kien_khac?: { ho_va_ten: string | null; noi_dung: string }[];
  chi_tiet: {
    user_id: number;
    ho_va_ten: string;
    don_vi: string | null;
    dai_dien_don_vi: string[];
    lua_chon: string[];
    y_kien_khac: string | null;
  }[];
  chua_bau: { user_id: number; ho_va_ten: string; dai_dien_don_vi: string[] }[];
  tong_duoc_hoi: number;
  tong_da_bau: number;
  don_vi_khong_co_truong: string[];
}

export type NotificationItem = Notification;

// ==========================================
// 18. Meeting Lookup / Summary (API 6.10)
// ==========================================

export interface MeetingSummary {
  meeting: Meeting;
  agenda_items: AgendaItem[];
  documents: Document[];
  participants: MeetingParticipant[];
  voting_results: VotingResult[];
  my_notes: PersonalNote[];
  minutes: MeetingMinutes | null;
}
