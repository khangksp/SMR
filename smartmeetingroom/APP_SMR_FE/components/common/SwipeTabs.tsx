import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { triggerHaptic } from '@/utils/haptics';
import { useVisibleTabs } from '@/utils/tabsConfig';

const MIN_DISTANCE = 70; // vuốt ngang ít nhất chừng này (dp)…
const MIN_VELOCITY = 600; // …hoặc vuốt nhanh thì mới đổi tab

/**
 * Bọc từng màn trong thanh tab: vuốt trái → tab bên phải, vuốt phải → tab bên trái. Chỉ nhận vuốt
 * NGANG rõ ràng (lệch dọc quá 15dp là nhường cho cuộn danh sách), nên không phá cuộn dọc hay bấm.
 */
export function SwipeTabs({
  routeName,
  navigate,
  children,
}: {
  routeName: string;
  navigate: (name: string) => void;
  children: React.ReactNode;
}) {
  const tabs = useVisibleTabs();
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-30, 30])
        .failOffsetY([-15, 15])
        .runOnJS(true)
        .onEnd((e) => {
          if (Math.abs(e.translationX) < MIN_DISTANCE && Math.abs(e.velocityX) < MIN_VELOCITY) return;
          const i = tabs.indexOf(routeName as never);
          const next = tabs[i + (e.translationX < 0 ? 1 : -1)];
          if (i < 0 || !next) return;
          triggerHaptic('light');
          navigate(next);
        }),
    [tabs, routeName, navigate],
  );
  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.fill}>{children}</View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
