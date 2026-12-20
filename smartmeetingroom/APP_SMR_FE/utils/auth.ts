import { User, UserInfo, ApiResponse } from '@/types';
import {
  setAuthToken,
  getAuthToken,
  apiPost,
  setRefreshToken,
  getRefreshToken,
  clearTokens,
  refreshAccessToken,
} from './apiClient';
import { connectSocket, disconnectSocket } from '@/services/socketClient';
import { registerPushToken, unregisterPushToken } from './push';
import { getMe } from '@/services/userService';
import { clientInfo } from './clientInfo';

export type { User, UserInfo };

export interface LoginResponseData {
  access_token: string;
  refresh_token: string;
  user: User;
}

export type LoginResponse = ApiResponse<LoginResponseData>;
export type ProfileResponse = ApiResponse<User>;

/**
 * Gửi id_token của Google lên Backend để xác thực và nhận access_token
 */
export async function loginWithGoogleBackend(idToken: string): Promise<User> {
  try {
    console.log('[Auth API] Đang gửi id_token lên Backend');

    const result = await apiPost<LoginResponseData>('/auth/google', {
      id_token: idToken,
      ...clientInfo(), // để lịch sử đăng nhập (khu quản trị) ghi đúng là đăng nhập từ app, máy gì
    });

    if (result && result.access_token) {
      // Lưu cặp token an toàn (SecureStore) — refresh token dùng để gia hạn phiên mà không phải
      // đăng nhập Google lại sau mỗi 30 phút.
      await setAuthToken(result.access_token);
      if (result.refresh_token) await setRefreshToken(result.refresh_token);
      connectSocket(); // realtime: room cá nhân user_<id> (thông báo, yêu cầu hỗ trợ, trạng thái họp)
      registerPushToken(); // không await: xin quyền + đăng ký FCM chạy nền
      return result.user;
    } else {
      throw new Error('Dữ liệu xác thực không hợp lệ từ máy chủ.');
    }
  } catch (error: any) {
    console.error('[Auth API] Lỗi kết nối API login:', error.message);
    throw error;
  }
}

/**
 * Lấy thông tin chi tiết của người dùng hiện tại từ Backend
 */
export async function getProfileBackend(): Promise<User> {
  try {
    // Mở app sau khi access token đã bị xoá (hết hạn) nhưng còn refresh token → gia hạn trước.
    let token = await getAuthToken();
    if (!token) token = await refreshAccessToken();
    if (!token) {
      throw new Error('Không tìm thấy phiên đăng nhập. Vui lòng đăng nhập lại.');
    }

    const me = await getMe();
    connectSocket(); // mở app với phiên còn hạn → nối socket luôn
    registerPushToken(); // token FCM có thể đổi → upsert mỗi lần mở app
    return me;
  } catch (error: any) {
    console.error('[Auth API] Lỗi kết nối API profile:', error.message);
    throw error;
  }
}

/**
 * Đăng xuất: thu hồi token trên server (best-effort) rồi xoá token đã lưu
 */
export async function logoutBackend(): Promise<void> {
  try {
    await unregisterPushToken(); // gỡ token TRƯỚC khi thu hồi access token
    const refreshToken = await getRefreshToken();
    if (await getAuthToken()) {
      await apiPost<null>('/auth/logout', refreshToken ? { refresh_token: refreshToken } : {});
    }
  } catch (error: any) {
    console.warn('[Auth API] Thu hồi token thất bại (bỏ qua):', error?.message);
  } finally {
    disconnectSocket();
    await clearTokens();
  }
}

/**
 * Kiểm tra xem người dùng đã đăng nhập chưa — có refresh token là đủ (access token sẽ tự gia hạn)
 */
export async function isLoggedIn(): Promise<boolean> {
  const [token, refreshToken] = await Promise.all([getAuthToken(), getRefreshToken()]);
  return token !== null || refreshToken !== null;
}
