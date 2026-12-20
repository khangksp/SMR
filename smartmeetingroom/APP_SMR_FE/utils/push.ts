import { Platform } from 'react-native';

import { apiFetch, apiPost } from '@/utils/apiClient';
import { loadSettings } from '@/utils/appSettings';

/**
 * Push notification (FCM qua expo-notifications).
 *
 * Yêu cầu để chạy thật (xem README mục "Push notification"):
 *  1. Firebase project + file android/app/google-services.json (Android) — app.json đã trỏ sẵn.
 *  2. Build lại dev client: `npx expo run:android` (expo-notifications là native module).
 *  3. BE cấu hình FIREBASE_CREDENTIALS_FILE.
 * Thiếu bất kỳ bước nào → các hàm dưới đây chỉ log cảnh báo rồi bỏ qua, app vẫn chạy bình thường.
 */

let cachedToken: string | null = null;

function loadNotifications(): typeof import('expo-notifications') | null {
  try {
    // require muộn: build cũ chưa có native module sẽ ném lỗi ở đây thay vì lúc import file
    return require('expo-notifications');
  } catch (e: any) {
    console.warn('[Push] expo-notifications chưa có trong build này (cần npx expo run:android):', e?.message);
    return null;
  }
}

/** Xin quyền + lấy FCM device token. Trả null nếu không khả dụng (emulator không có Play Services, người dùng từ chối...). */
export async function getDevicePushToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  const Notifications = loadNotifications();
  if (!Notifications) return null;
  try {
    const Device = require('expo-device');
    if (!Device.isDevice) {
      console.log('[Push] Bỏ qua: không phải thiết bị thật.');
      return null;
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo cuộc họp',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
      });
    }
    const { status: existing } = await Notifications.getPermissionsAsync();
    let status = existing;
    if (existing !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') {
      console.log('[Push] Người dùng không cấp quyền thông báo.');
      return null;
    }
    // Token native (FCM trên Android / APNs trên iOS) — BE gửi thẳng qua firebase-admin, không qua Expo push service.
    const { data } = await Notifications.getDevicePushTokenAsync();
    cachedToken = typeof data === 'string' ? data : null;
    return cachedToken;
  } catch (e: any) {
    if (String(e?.message).includes('FirebaseApp is not initialized')) {
      // Build chưa có google-services.json: trạng thái đã biết, không phải lỗi → log thường, không hiện cảnh báo vàng
      console.log('[Push] Chưa cấu hình Firebase (google-services.json) — bỏ qua thông báo đẩy.');
    } else {
      console.warn('[Push] Không lấy được device token:', e?.message);
    }
    return null;
  }
}

/** Gọi sau khi đăng nhập (và mỗi lần mở app có phiên) — upsert token lên BE. Người dùng đã tắt
 *  "Thông báo cuộc họp" trong tab Cá nhân thì thôi. */
export async function registerPushToken(): Promise<void> {
  if (!(await loadSettings()).push) return;
  const token = await getDevicePushToken();
  if (!token) return;
  try {
    await apiPost('/users/me/device-tokens', { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
    console.log('🔔 [Push] Đã đăng ký device token');
  } catch (e: any) {
    console.warn('[Push] Đăng ký token thất bại:', e?.message);
  }
}

/** Token hiện tại của máy nếu đã có quyền thông báo — không bật hộp thoại xin quyền. */
async function currentToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  const Notifications = loadNotifications();
  if (!Notifications) return null;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return null;
    const { data } = await Notifications.getDevicePushTokenAsync();
    return typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

/** Gọi TRƯỚC khi xoá phiên lúc logout, hoặc khi tắt "Thông báo cuộc họp" — gỡ token khỏi máy chủ để
 *  máy này không nhận push nữa. */
export async function unregisterPushToken(): Promise<void> {
  const token = await currentToken();
  if (!token) return;
  try {
    await apiFetch('/users/me/device-tokens', { method: 'DELETE', body: JSON.stringify({ token }) });
  } catch (e: any) {
    console.warn('[Push] Gỡ token thất bại (bỏ qua):', e?.message);
  }
}

/** Cách hiển thị khi app đang mở (foreground): vẫn hiện banner + âm thanh. Gọi 1 lần ở _layout. */
export function configureForegroundNotifications() {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Người dùng bấm vào push → điều hướng theo data.type / meeting_id. Trả về hàm huỷ đăng ký. */
export function onNotificationTap(handler: (data: Record<string, string>) => void): () => void {
  const Notifications = loadNotifications();
  if (!Notifications) return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = (response.notification.request.content.data ?? {}) as Record<string, string>;
    handler(data);
  });
  // app mở từ trạng thái tắt hẳn bằng cách bấm push
  Notifications.getLastNotificationResponseAsync().then((response) => {
    if (response) handler((response.notification.request.content.data ?? {}) as Record<string, string>);
  });
  return () => sub.remove();
}
