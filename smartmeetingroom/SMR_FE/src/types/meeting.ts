import type { CameraCalib } from "@/features/room3d/cameraSolve";
import type {
  HinhThucThamDu,
  LoaiCuocHop,
  TrangThaiCuocHop,
  TrangThaiDiemDanh,
  TrangThaiMoiHop,
  VaiTro,
} from "./enums";
import type { User } from "./user";

export interface Meeting {
  id: number;
  tieu_de: string;
  thoi_gian_bat_dau: string;
  thoi_gian_ket_thuc: string | null;
  /** Lúc bấm "Bắt đầu họp" thật sự. */
  bat_dau_thuc_te: string | null;
  dia_diem: string | null;
  /** Liên kết tới phòng quản lý (Room) — null nếu địa điểm nhập tự do, không phải phòng có sẵn
   * trong hệ thống. Có room_id thì tạo sơ đồ chỗ ngồi sẽ tự nạp sẵn từ Room.seat_layout. */
  room_id: number | null;
  /** Phòng đã gán (rút gọn) — null nếu chưa chọn phòng. */
  room: {
    id: number;
    ten_phong: string;
    vi_tri: string;
    /** Khoá mô hình 3D của phòng ("a1", "isrc"...). null = phòng chưa dựng 3D. */
    mo_hinh_3d: string | null;
    has_camera: boolean;
    camera_calib?: CameraCalib | null;
  } | null;
  loai_cuoc_hop: LoaiCuocHop;
  trang_thai: TrangThaiCuocHop;
  /** Mã cuộc họp bên AI Meeting (STT) & Chatbot/BCTM — mặc định `SMR-<id>`, thư ký có thể đặt bằng
   * mã sự kiện App CBGV để 2 hệ thống đó lấy được thành phần tham dự chính thống. */
  ai_meeting_id: string;
  /** Hạn Thư ký tải tài liệu MỚI lên. null = không giới hạn (cuộc họp lập trước khi có tính năng). */
  han_nop_tai_lieu: string | null;
  /** Hạn hoàn tất mọi bước duyệt tài liệu. Quá hạn mà còn tài liệu chưa chốt ⇒ chưa thể bắt đầu họp. */
  han_duyet_tai_lieu: string | null;
  /** Thư ký/Chủ trì đã khoá điểm danh: không ai tự điểm danh được nữa (Thư ký vẫn sửa hộ được). */
  khoa_diem_danh?: boolean;
  created_by: number | null;
  /** Phần của chính người xem (chỉ có ở GET /meetings không phân trang): vai trò, phản hồi thư mời... */
  toi?: { vai_tro: string[]; phan_hoi: string | null; hinh_thuc: string | null; diem_danh: string | null } | null;
  created_at: string;
}

/** Một lần Chủ trì gia hạn hạn tài liệu. */
export interface DeadlineLog {
  id: number;
  meeting_id: number;
  han_nop_cu: string | null;
  han_nop_moi: string | null;
  han_duyet_cu: string | null;
  han_duyet_moi: string | null;
  ly_do: string;
  changed_by: number | null;
  nguoi_gia_han: string | null;
  created_at: string;
}

export interface DocumentDeadlines {
  han_nop_tai_lieu: string | null;
  han_duyet_tai_lieu: string | null;
  /** Mới nhất trước. */
  lich_su: DeadlineLog[];
}

/** Gia hạn: gửi hai hạn mới; hoặc `bo_han: true` để bỏ hẳn giới hạn (họp đột xuất). */
export interface ExtendDeadlinesPayload {
  han_nop_tai_lieu?: string;
  han_duyet_tai_lieu?: string;
  bo_han?: boolean;
  ly_do: string;
}

export interface CreateMeetingPayload {
  /** true = họp không có tài liệu: không đặt hạn tài liệu, lập xong gửi thư mời ngay (→ Đã lên lịch). */
  khong_co_tai_lieu?: boolean;
  tieu_de: string;
  thoi_gian_bat_dau: string;
  thoi_gian_ket_thuc?: string;
  dia_diem?: string;
  room_id?: number;
  loai_cuoc_hop?: LoaiCuocHop;
  chu_tri_user_id: number;
  thanh_vien_user_ids?: number[];
  /** Bổ nhiệm Thư ký ngay lúc lập cuộc họp. Bỏ trống → người tạo là Thư ký. */
  thu_ky_user_ids?: number[];
  don_vi_tham_van_user_ids?: number[];
  /** Bỏ trống cả hai ⇒ BE tự đặt theo cấu hình (mặc định 72 giờ / 24 giờ trước giờ họp). */
  han_nop_tai_lieu?: string;
  han_duyet_tai_lieu?: string;
}

export type UpdateMeetingPayload = Partial<
  Pick<CreateMeetingPayload, "tieu_de" | "thoi_gian_bat_dau" | "thoi_gian_ket_thuc" | "dia_diem">
> & {
  // null (khác undefined) để CHỦ ĐỘNG xoá room_id cũ khi đổi sang địa điểm tự do — undefined bị
  // JSON.stringify bỏ qua nên BE sẽ không thấy field này trong body.
  room_id?: number | null;
  /** "" → BE xoá mã tuỳ chỉnh, quay về mặc định SMR-<id>. */
  ai_meeting_id?: string;
};

export interface MeetingParticipant {
  id: number;
  meeting_id: number;
  user_id: number;
  /** 1 người có thể giữ nhiều vai trò cùng lúc trong 1 cuộc họp (vd vừa THU_KY vừa CHU_TRI). */
  roles: VaiTro[];
  invite_status: TrangThaiMoiHop;
  /** Lý do vắng mặt — bắt buộc khi từ chối lời mời; null khi đang dự. */
  ly_do_vang_mat: string | null;
  attendance_status: TrangThaiDiemDanh;
  /** Tại phòng (TRUC_TIEP) hay từ xa (TRUC_TUYEN). */
  hinh_thuc_tham_du: HinhThucThamDu;
  /** Chức danh trong cuộc họp (Thư ký/Chủ trì đặt), vd "Phó Hiệu trưởng"; null = không ghi. */
  chuc_danh?: string | null;
  checked_in_at: string | null;
  /** Giờ đến so với giờ họp; null khi chưa có mặt hoặc cuộc họp cũ không đủ dữ liệu. */
  arrival_status: "SOM" | "DUNG_GIO" | "TRE" | null;
  arrival_minutes: number | null;
  user: User | null;
}

export interface AgendaItem {
  id: number;
  meeting_id: number;
  thu_tu: number;
  tieu_de: string;
  mo_ta: string | null;
  thoi_luong_phut: number | null;
  nguoi_trinh_bay_user_id: number | null;
  nguoi_trinh_bay: User | null;
  file_path: string | null;
}

export interface AttendanceStats {
  meeting_id: number;
  /** Điểm danh đã bị khoá — gửi kèm sự kiện attendance_updated nên mọi máy đổi theo ngay. */
  khoa_diem_danh?: boolean;
  total: number;
  by_status: Record<TrangThaiDiemDanh, number>;
  /** Trong số người CÓ MẶT: tại phòng bao nhiêu, từ xa bao nhiêu. */
  present_by_mode: Record<HinhThucThamDu, number>;
  participants: MeetingParticipant[];
}
