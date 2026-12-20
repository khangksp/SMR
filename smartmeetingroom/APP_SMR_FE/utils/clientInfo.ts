import { Platform } from 'react-native';

/**
 * Thông tin thiết bị gửi kèm khi đăng nhập + nối socket, để trang Truy cập (khu quản trị trên web) biết người dùng
 * đang dùng app trên máy gì. User-Agent của app không nói được điều này nên app tự khai.
 */
export function clientInfo() {
  let model: string | undefined;
  let osVersion: string | undefined;
  let deviceType: 'phone' | 'tablet' = 'phone';
  try {
    const Device = require('expo-device');
    model = Device.modelName ?? undefined;
    osVersion = Device.osVersion ?? undefined;
    if (Device.deviceType === Device.DeviceType?.TABLET) deviceType = 'tablet';
  } catch {
    // bản build thiếu expo-device: chỉ gửi hệ điều hành
  }
  return {
    client: 'app',
    os: Platform.OS,
    os_version: osVersion ?? String(Platform.Version),
    model,
    device_type: deviceType,
  };
}
