import { apiFetch, apiGet, apiPost } from '@/utils/apiClient';
import { DonVi, User } from '@/types';

/**
 * Lấy thông tin cá nhân của người dùng hiện tại (GET /auth/me)
 */
export async function getMe(): Promise<User> {
  return apiGet<User>('/auth/me');
}

/**
 * Tìm kiếm người dùng trong hệ thống (GET /users?search=&limit=)
 */
export async function searchUsers(search?: string, limit: number = 20): Promise<User[]> {
  return apiGet<User[]>('/users', { search, limit });
}

/** Mọi người thuộc một đơn vị (GET /users?don_vi_id=) — để mời cả đơn vị vào cuộc họp */
export async function listUsersByDonVi(donViId: number): Promise<User[]> {
  return apiGet<User[]>('/users', { don_vi_id: donViId, limit: 200 });
}

/**
 * Kiểm tra trạng thái máy chủ Backend (GET /health)
 */
export async function checkServerHealth(): Promise<any> {
  return apiGet<any>('/health');
}

/** Danh mục đơn vị (GET /don-vi) — dùng cho hồ sơ và lọc người theo đơn vị */
export async function getDonViList(): Promise<DonVi[]> {
  return apiGet<DonVi[]>('/don-vi');
}

/** Cập nhật hồ sơ của chính mình (PATCH /auth/me) — hiện chỉ đổi đơn vị; null = bỏ gán */
export async function updateMyProfile(payload: { don_vi_id: number | null }): Promise<User> {
  return apiFetch<User>('/auth/me', { method: 'PATCH', body: JSON.stringify(payload) });
}

/** Mời email chưa từng đăng nhập (POST /users/invite) — BE tạo sẵn User để thêm vào cuộc họp */
export async function inviteUserByEmail(email: string): Promise<User> {
  return apiPost<User>('/users/invite', { email });
}
