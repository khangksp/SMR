import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

import { getSettings } from '@/utils/appSettings';

export type HapticType = 'light' | 'medium' | 'heavy' | 'success' | 'error';

/**
 * Rung phản hồi dùng chung cho cả app — tôn trọng công tắc "Rung phản hồi" ở Hồ sơ cá nhân
 * (utils/appSettings.ts). Trước đây mỗi màn hình tự viết một bản riêng nên tắt ở Hồ sơ cũng chỉ
 * có tác dụng trong đúng màn đó.
 */
export function triggerHaptic(type: HapticType = 'light') {
  if (Platform.OS === 'web' || !getSettings().haptic) return;
  if (type === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else if (type === 'error') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  else if (type === 'medium') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  else if (type === 'heavy') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
