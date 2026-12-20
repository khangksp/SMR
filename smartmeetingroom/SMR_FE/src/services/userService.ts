import { request } from "@/api/client";
import type { User } from "@/types";

export const userService = {
  search(query?: string, limit = 20) {
    return request<User[]>({
      method: "GET",
      url: "/users",
      params: { search: query || undefined, limit },
    });
  },

  /** Lấy tất cả user thuộc 1 đơn vị — dùng cho "chọn theo đơn vị" khi thêm thành viên tham dự. */
  listByDonVi(donViId: number) {
    return request<User[]>({
      method: "GET",
      url: "/users",
      params: { don_vi_id: donViId, limit: 200 },
    });
  },

  /** Mời 1 email chưa từng đăng nhập — tạo sẵn tài khoản (khách nếu ngoài domain nội bộ) để có thể
   * thêm ngay vào cuộc họp; họ sẽ thấy cuộc họp này ngay lần đầu đăng nhập Google bằng đúng email. */
  invite(email: string) {
    return request<User>({ method: "POST", url: "/users/invite", data: { email } });
  },
};
