// Quản lý phòng họp — CHƯA có trong 13 nhóm chức năng của spec SMR gốc, là bổ sung riêng theo
// yêu cầu người dùng. Có bảng `room` + API thật ở backend (app/routes/room.py).

import type { CameraCalib } from "@/features/room3d/cameraSolve";

import type { SeatingLayout } from "./seatingChart";

export const TrangThaiPhong = {
  SAN_SANG: "SAN_SANG",
  DANG_SU_DUNG: "DANG_SU_DUNG",
  BAO_TRI: "BAO_TRI",
} as const;
export type TrangThaiPhong = (typeof TrangThaiPhong)[keyof typeof TrangThaiPhong];

export interface Room {
  id: number;
  ten_phong: string;
  suc_chua: number;
  vi_tri: string;
  trang_thai: TrangThaiPhong;
  ghi_chu: string | null;
  /** Sơ đồ chỗ ngồi mặc định của phòng — null nếu chưa thiết lập. Cuộc họp gắn phòng này
   * (Meeting.room_id) sẽ tự nạp sẵn sơ đồ này khi lần đầu mở tab "Sơ đồ chỗ ngồi". */
  seat_layout: SeatingLayout | null;
  /** Khoá mô hình 3D đã dựng sẵn cho phòng này ("a1", "isrc"...). null = chưa có, web chỉ hiện 2D.
   *  Xem SMR_FE/src/features/room3d/rooms/index.ts. */
  mo_hinh_3d: string | null;
  /** Phòng có gắn camera không (ai cũng biết). Địa chỉ thật chỉ người quản lý phòng nhận ở `camera_url`. */
  has_camera: boolean;
  /** Địa chỉ camera nội bộ — CHỈ có khi tài khoản được quản lý phòng. Không bao giờ chứa mật khẩu. */
  camera_url?: string | null;
  /** Kết quả căn camera thật khớp phòng 3D (Quản lý phòng → Căn camera). null = dùng vị trí ước lượng. */
  camera_calib?: CameraCalib | null;
  created_at: string;
  updated_at: string;
}
