export interface DonVi {
  id: number;
  ten_don_vi: string;
  /** Trưởng đơn vị — người trả lời thay đơn vị khi được xin ý kiến. */
  truong_don_vi_user_id?: number | null;
  truong_don_vi?: { id: number; ho_va_ten: string } | null;
  created_at: string;
}
