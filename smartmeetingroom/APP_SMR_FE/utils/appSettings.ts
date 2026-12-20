import * as SecureStore from 'expo-secure-store';

/**
 * Cài đặt trải nghiệm của người dùng (màn Hồ sơ cá nhân), lưu trên máy bằng SecureStore nên không
 * mất khi thoát app. Trước đây mấy công tắc này chỉ đổi state trong màn hình rồi thôi — tắt app là
 * quên, và "Thông báo"/"Tự động đồng bộ" không hề tác động tới gì cả.
 *
 * Đọc đồng bộ qua `getSettings()` (bộ nhớ đệm trong RAM) để chỗ nào cũng dùng được mà không phải
 * await; `loadSettings()` chỉ cần gọi một lần lúc app khởi động.
 */

export interface AppSettings {
  /** Rung phản hồi khi chạm nút. */
  haptic: boolean;
  /** Giữ kết nối realtime (socket) — tắt thì phải tự kéo để làm mới. */
  realtime: boolean;
  /** Nhận thông báo đẩy trên máy này (tắt = gỡ thiết bị khỏi máy chủ, BE không đẩy tới nữa). */
  push: boolean;
}

const KEY = 'smr_app_settings';
const DEFAULTS: AppSettings = { haptic: true, realtime: true, push: true };

let cache: AppSettings = { ...DEFAULTS };
let loaded = false;
const listeners = new Set<(s: AppSettings) => void>();

/** Giá trị hiện tại (đọc ngay, không chờ). Trước khi loadSettings() xong thì trả mặc định. */
export function getSettings(): AppSettings {
  return cache;
}

export async function loadSettings(): Promise<AppSettings> {
  if (loaded) return cache;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (raw) cache = { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    // máy không đọc được kho an toàn → dùng mặc định, không chặn app
  }
  loaded = true;
  listeners.forEach((fn) => fn(cache));
  return cache;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  cache = { ...cache, [key]: value };
  listeners.forEach((fn) => fn(cache));
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(cache));
  } catch {
    // không lưu được thì vẫn áp dụng cho phiên hiện tại
  }
}

/** Đăng ký nghe thay đổi (vd socket bật/tắt theo cài đặt realtime). Trả về hàm huỷ đăng ký. */
export function onSettingsChange(fn: (s: AppSettings) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
