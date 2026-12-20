/**
 * Cấu hình theo môi trường — đọc từ biến EXPO_PUBLIC_* (file .env, xem .env.example).
 * Expo inline các biến này lúc bundle; đổi giá trị thì phải khởi động lại Metro (npx expo start -c).
 *
 * KHÔNG hardcode IP ở đây nữa: mỗi máy dev tự đặt IP LAN của mình trong .env (file này không commit).
 */
const DEFAULT_HOST = 'http://localhost:5000';

const rawApi = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
const rawSocket = process.env.EXPO_PUBLIC_SOCKET_URL?.trim();

/** Base URL REST, vd http://192.168.1.10:5000/api/v1 */
export const API_BASE_URL = rawApi || `${DEFAULT_HOST}/api/v1`;

/** URL Socket.IO (không có /api/v1) — mặc định suy ra từ API_BASE_URL. */
export const SOCKET_URL = rawSocket || API_BASE_URL.replace(/\/api\/v1\/?$/, '');

/** Web Client ID của Google OAuth — phải trùng GOOGLE_CLIENT_ID phía BE. */
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ||
  '723842719869-u1d5cvn81b72lbm3jqtp6kq77v20h0hs.apps.googleusercontent.com';

if (!rawApi) {
  console.warn(
    '[Config] EXPO_PUBLIC_API_BASE_URL chưa đặt — đang dùng localhost (điện thoại thật sẽ KHÔNG gọi được BE). Tạo file .env từ .env.example.'
  );
}
