import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { Tabs } from 'expo-router';
import React from 'react';
import { Dimensions, Easing } from 'react-native';

import { BottomTabBar } from '@/components/common/BottomTabBar';
import { SwipeTabs } from '@/components/common/SwipeTabs';

/**
 * Đổi tab = trượt ngang trọn màn hình như lật trang: màn mới đẩy màn cũ ra, không mờ dần. Kiểu 'shift'
 * có sẵn của thư viện cho 2 màn chồng lên nhau rồi mờ dần → viền các ô của màn này hiện chồng lên màn kia
 * một thoáng. progress: -1 = tab nằm bên trái tab đang mở, 0 = đang mở, 1 = bên phải.
 */
const slide: BottomTabNavigationOptions['sceneStyleInterpolator'] = ({ current }) => {
  const width = Dimensions.get('window').width;
  return {
    sceneStyle: {
      transform: [
        { translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-width, 0, width] }) },
      ],
    },
  };
};

/** Các màn chính của app nằm trên thanh tab dưới (thay cho hàng nút trên đầu trang chủ trước đây).
 *  Đường dẫn giữ nguyên /home, /tasks, /rooms, /notifications, /profile — nhóm (tabs) không vào URL.
 *  Đổi tab: bấm thanh tab hoặc vuốt ngang (SwipeTabs). */
export default function TabsLayout() {
  return (
    <Tabs
      // Giữ các màn tab đã mở luôn gắn sẵn: không thì màn sắp trượt vào phải gắn lại, hở 1 khung hình trống
      detachInactiveScreens={false}
      screenOptions={{
        headerShown: false,
        sceneStyleInterpolator: slide,
        transitionSpec: { animation: 'timing', config: { duration: 260, easing: Easing.inOut(Easing.cubic) } },
      }}
      tabBar={(props) => <BottomTabBar {...props} />}
      screenLayout={({ children, route, navigation }) => (
        <SwipeTabs routeName={route.name} navigate={(name) => navigation.navigate(name)}>
          {children}
        </SwipeTabs>
      )}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="rooms" />
      <Tabs.Screen name="notifications" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
