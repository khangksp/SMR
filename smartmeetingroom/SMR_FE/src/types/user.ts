import type { DonVi } from "./donVi";

export interface User {
  id: number;
  email: string;
  ho_va_ten: string;
  so_dien_thoai: string | null;
  don_vi_id: number | null;
  don_vi: DonVi | null;
  is_active: boolean;
  is_guest: boolean;
  /** Được thêm, sửa, xoá phòng. */
  can_manage_rooms?: boolean;
  /** Quản trị viên: thấy trang Quản trị. */
  is_admin?: boolean;
  created_at: string;
}

export interface GoogleLoginPayload {
  id_token: string;
}

/** Web: token nằm trong cookie HttpOnly, máy chủ chỉ trả thông tin người dùng. */
export interface LoginResult {
  user: User;
}
