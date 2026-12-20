import { DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { AppState, TurboModuleRegistry } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { GuideOverlay } from '@/components/guide';
import { reportPresence } from '@/services/socketClient';
import { GOOGLE_WEB_CLIENT_ID } from '@/utils/config';
import { loadSettings } from '@/utils/appSettings';
import { setOnUnauthorizedHandler } from '@/utils/apiClient';
import { notificationHref, openHref } from '@/utils/notification';
import { configureForegroundNotifications, onNotificationTap } from '@/utils/push';

// Kiểm tra native module RNGoogleSignin có tồn tại trong binary hay không.
// Trả về true trên Development Build, false trên Expo Go.
export const isGoogleSignInAvailable = !!TurboModuleRegistry.get('RNGoogleSignin');

export default function RootLayout() {
  const router = useRouter();

  // Phiên hết hạn hoặc bị thu hồi thì về màn đăng nhập, không kẹt ở màn báo lỗi.
  // Đang ở màn đăng nhập rồi thì thôi: nhiều request cùng hết phiên không được đẩy chồng nhiều lần
  // chuyển màn lên nhau (dễ để lại màn "ma" vô hình vẫn nhận chạm).
  const segments = useSegments();
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      if ((segmentsRef.current as string[]).length === 0) return; // đang ở màn đăng nhập (/)
      router.replace('/');
    });
  }, [router]);

  // Báo máy chủ đang ở màn hình nào + app có đang mở trên màn hình không (trang Truy cập của khu quản trị).
  const pathname = usePathname();
  useEffect(() => {
    reportPresence({ path: pathname });
  }, [pathname]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => reportPresence({ visible: s === 'active' }));
    return () => sub.remove();
  }, []);

  // Cài đặt của người dùng (rung, cập nhật tức thì) đọc 1 lần lúc mở app để mọi màn hình
  // dùng được ngay mà không phải await — xem utils/appSettings.ts.
  useEffect(() => {
    loadSettings();
  }, []);

  // Push notification: hiện banner khi app đang mở; bấm vào push → mở đúng cuộc họp/tab.
  useEffect(() => {
    configureForegroundNotifications();
    return onNotificationTap((data) => {
      // Việc: mở mục Công việc kèm popup đúng việc; cuộc họp: mở đúng tab; còn lại: danh sách thông báo
      openHref(router, notificationHref(data.type, data.meeting_id, data.task_id, data.poll_id) ?? '/notifications');
    });
  }, [router]);

  useEffect(() => {
    if (isGoogleSignInAvailable) {
      const { GoogleSignin } = require('@/utils/googleSignIn');
      GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
      console.log('[Layout] GoogleSignin configured thành công');
    } else {
      console.warn('[Layout] GoogleSignin không khả dụng (Expo Go). Dùng Development Build: npx expo run:android');
    }
  }, []);

  return (
    // Vuốt ngang chuyển tab (components/common/SwipeTabs.tsx) cần gốc của react-native-gesture-handler
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider value={DefaultTheme}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            {/* Cuộc họp, Công việc, Phòng họp, Thông báo, Cá nhân: thanh tab dưới — app/(tabs)/_layout.tsx */}
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="meeting/[id]" />
            <Stack.Screen name="minutes/[id]" />
            {/* Lấy ý kiến ngoài cuộc họp: danh sách + cho ý kiến */}
            <Stack.Screen name="polls/index" />
            <Stack.Screen name="polls/[id]" />
            <Stack.Screen name="my-documents" />
          </Stack>
          {/* Hướng dẫn từng bước: lần đầu mở mỗi màn thì tự hiện, sau đó mở lại bằng nút "?" (components/guide) */}
          <GuideOverlay />
          <StatusBar style="dark" />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
