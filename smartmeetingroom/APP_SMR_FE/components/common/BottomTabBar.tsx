import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { guideTarget } from '@/components/guide/guideCore';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getUnreadNotificationCount } from '@/services/notificationService';
import { getMyTasks } from '@/services/taskService';
import { getProfileBackend } from '@/utils/auth';
import { onBadgesRefresh } from '@/utils/badges';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';
import { setCanManageRooms, useVisibleTabs } from '@/utils/tabsConfig';

type IconName = keyof typeof Ionicons.glyphMap;

/** Nhãn + icon từng tab (tên = tên file màn hình trong app/(tabs)/). */
const TABS: Record<string, { label: string; icon: IconName; iconOn: IconName }> = {
  home: { label: 'Cuộc họp', icon: 'calendar-outline', iconOn: 'calendar' },
  tasks: { label: 'Công việc', icon: 'checkbox-outline', iconOn: 'checkbox' },
  rooms: { label: 'Phòng họp', icon: 'business-outline', iconOn: 'business' },
  notifications: { label: 'Thông báo', icon: 'notifications-outline', iconOn: 'notifications' },
  profile: { label: 'Cá nhân', icon: 'person-circle-outline', iconOn: 'person-circle' },
};

const ACTIVE = '#AD171C';
const INACTIVE = '#64748B';
const PILL_W = 60; // viên nền bo tròn sau icon của tab đang chọn
const PILL_H = 32;

/** Một ô tab: icon co lại khi nhấn, nảy nhẹ lúc thành tab đang chọn. */
function TabItem({
  name,
  label,
  icon,
  focused,
  count,
  calm,
  onPress,
}: {
  name: string;
  label: string;
  icon: IconName;
  focused: boolean;
  count: number;
  calm: boolean;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!focused) return;
    scale.setValue(0.82);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 170, useNativeDriver: true }).start();
  }, [focused, scale]);
  const press = (to: number) =>
    Animated.spring(scale, { toValue: to, speed: to < 1 ? 40 : 16, bounciness: to < 1 ? 0 : 10, useNativeDriver: true }).start();

  return (
    <Pressable
      ref={guideTarget(`tab.${name}`)}
      collapsable={false}
      onPress={onPress}
      onPressIn={() => press(0.86)}
      onPressOut={() => press(1)}
      style={styles.item}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={count ? `${label}, ${count}` : label}
    >
      <Animated.View style={[styles.iconWrap, { transform: [{ scale }] }]}>
        <Ionicons name={icon} size={22} color={focused ? ACTIVE : INACTIVE} />
        {count > 0 && (
          <View style={[styles.badge, calm && styles.badgeCalm]}>
            <Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text>
          </View>
        )}
      </Animated.View>
      <Text style={[styles.label, focused && styles.labelOn]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Thanh tab dưới: viên nền bo tròn trượt theo tab đang chọn, số việc cần làm (đỏ khi có việc quá hạn)
 *  và thông báo chưa đọc. Tab Phòng họp chỉ hiện với người quản lý phòng (`can_manage_rooms`): người
 *  khác vào đó chỉ xem được, mà phòng trống/bận đã hiện ngay lúc chọn phòng khi tạo cuộc họp. */
export function BottomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const visibleNames = useVisibleTabs();
  const [badges, setBadges] = useState({ tasks: 0, overdue: 0, unread: 0 });
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [barWidth, setBarWidth] = useState(0);

  const load = useCallback(() => {
    getMyTasks(['CHUA_LAM', 'DANG_LAM'])
      .then((list) => setBadges((b) => ({ ...b, tasks: list.length, overdue: list.filter((t) => t.qua_han).length })))
      .catch(() => {});
    getUnreadNotificationCount()
      .then((unread) => setBadges((b) => ({ ...b, unread })))
      .catch(() => {});
  }, []);
  const loadRole = useCallback(() => {
    getProfileBackend()
      .then((u) => setCanManageRooms(!!u?.can_manage_rooms))
      .catch(() => {});
  }, []);

  useEffect(load, [load, state.index]);
  useEffect(loadRole, [loadRole]);
  useEffect(() => onBadgesRefresh(load), [load]);
  useSocketEvent('notification_created', load);
  useSocketEvent('tasks_updated', load);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      load();
      loadRole();
    });
    return () => sub.remove();
  }, [load, loadRole]);

  // Gõ phím (ô tìm kiếm...) thì ẩn thanh tab cho khỏi bị đẩy lên giữa màn hình
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const routes = state.routes.filter((r) => TABS[r.name] && visibleNames.includes(r.name as never));
  const activeKey = state.routes[state.index]?.key;
  const activeIndex = Math.max(0, routes.findIndex((r) => r.key === activeKey));
  const itemWidth = barWidth / Math.max(routes.length, 1);

  // Viên nền trượt sang tab mới (lò xo), lần đầu đặt thẳng vào chỗ không chạy hiệu ứng
  const pillX = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  useEffect(() => {
    if (!barWidth) return;
    const x = activeIndex * itemWidth + (itemWidth - PILL_W) / 2;
    if (!placed.current) {
      placed.current = true;
      pillX.setValue(x);
      return;
    }
    Animated.spring(pillX, { toValue: x, damping: 16, stiffness: 190, mass: 0.7, useNativeDriver: true }).start();
  }, [activeIndex, itemWidth, barWidth, pillX]);

  if (keyboardOpen) return null;

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]}
      onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
    >
      {barWidth > 0 && <Animated.View pointerEvents="none" style={[styles.pill, { transform: [{ translateX: pillX }] }]} />}
      {routes.map((route) => {
        const meta = TABS[route.name];
        const focused = route.key === activeKey;
        const count = route.name === 'tasks' ? badges.tasks : route.name === 'notifications' ? badges.unread : 0;
        return (
          <TabItem
            key={route.key}
            name={route.name}
            label={meta.label}
            icon={focused ? meta.iconOn : meta.icon}
            focused={focused}
            count={count}
            calm={route.name === 'tasks' && badges.overdue === 0}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                triggerHaptic('light');
                navigation.navigate(route.name);
              }
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 6,
    elevation: 12,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
  },
  pill: {
    position: 'absolute',
    top: 6,
    left: 0,
    width: PILL_W,
    height: PILL_H,
    borderRadius: PILL_H / 2,
    backgroundColor: '#FDECEC',
  },
  item: { flex: 1, alignItems: 'center', gap: 2 },
  iconWrap: { width: PILL_W, height: PILL_H, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: rf(11), color: INACTIVE, fontWeight: '500' },
  labelOn: { color: ACTIVE, fontWeight: '700' },
  badge: {
    position: 'absolute',
    top: -3,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeCalm: { backgroundColor: '#2563EB' },
  badgeText: { color: '#FFFFFF', fontSize: rf(10), fontWeight: '700' },
});
