import React, { useCallback, useMemo, useRef } from 'react';
import { Animated, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { rf } from '@/utils/responsive';

export const WHEEL_ITEM_H = 44;
const VISIBLE = 5; // số dòng nhìn thấy — dòng giữa là dòng đang chọn
const PAD = WHEEL_ITEM_H * Math.floor(VISIBLE / 2);

interface Props {
  items: string[];
  /** Vị trí chọn ban đầu (chỉ đọc lúc mở — bánh xe tự giữ vị trí sau đó). */
  initialIndex: number;
  onChange: (index: number) => void;
  width: number;
  /** Dòng không chọn được (vd giờ đã qua) — vẫn hiện nhưng mờ hẳn. */
  isDisabled?: (index: number) => boolean;
}

/**
 * Một dòng của bánh xe. Tách riêng và giữ nguyên các nút animation: vẽ lại cả bánh xe mà tạo lại ~300 nút
 * ở native sẽ làm khựng luồng giao diện, nhất là ngay lúc bảng đang trượt.
 */
const WheelRow = React.memo(function WheelRow({
  label,
  index,
  scrollY,
  off,
  onPick,
}: {
  label: string;
  index: number;
  scrollY: Animated.Value;
  off: boolean;
  onPick: (index: number) => void;
}) {
  const anim = useMemo(() => {
    const inputRange = [-2, -1, 0, 1, 2].map((d) => (index + d) * WHEEL_ITEM_H);
    return {
      opacity: scrollY.interpolate({ inputRange, outputRange: [0.18, 0.45, 1, 0.45, 0.18], extrapolate: 'clamp' }),
      transform: [
        { perspective: 600 },
        { rotateX: scrollY.interpolate({ inputRange, outputRange: ['55deg', '28deg', '0deg', '-28deg', '-55deg'], extrapolate: 'clamp' }) },
        { scale: scrollY.interpolate({ inputRange, outputRange: [0.86, 0.94, 1, 0.94, 0.86], extrapolate: 'clamp' }) },
      ],
    };
  }, [index, scrollY]);

  return (
    // Chạm thẳng vào một dòng cũng chọn được, không bắt buộc phải kéo
    <Pressable onPress={() => onPick(index)}>
      <Animated.View style={[s.item, { opacity: off ? 0.12 : anim.opacity, transform: anim.transform }]}>
        <Animated.Text style={s.text}>{label}</Animated.Text>
      </Animated.View>
    </Pressable>
  );
});

/**
 * Bánh xe kéo lên/xuống như đồng hồ báo thức iOS: dừng đúng từng nấc, dòng giữa đậm, các dòng xa nghiêng và
 * mờ dần, mỗi nấc rung nhẹ. Dựng bằng Animated.ScrollView có sẵn (không cần thư viện gốc ⇒ khỏi build lại app).
 */
export const WheelPicker = React.memo(function WheelPicker({ items, initialIndex, onChange, width, isDisabled }: Props) {
  const ref = useRef<ScrollView>(null);
  const scrollY = useRef(new Animated.Value(initialIndex * WHEEL_ITEM_H)).current;
  const lastTick = useRef(initialIndex);
  const placed = useRef(false);

  const indexAt = (y: number) => Math.max(0, Math.min(items.length - 1, Math.round(y / WHEEL_ITEM_H)));

  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
    useNativeDriver: true,
    listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = indexAt(e.nativeEvent.contentOffset.y);
      if (i !== lastTick.current) {
        lastTick.current = i;
        Haptics.selectionAsync().catch(() => {});
      }
    },
  });

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => onChange(indexAt(e.nativeEvent.contentOffset.y));

  const onPick = useCallback(
    (i: number) => {
      ref.current?.scrollTo({ y: i * WHEEL_ITEM_H, animated: true });
      onChange(i);
    },
    [onChange],
  );

  return (
    <View style={{ width, height: WHEEL_ITEM_H * VISIBLE }}>
      <Animated.ScrollView
        ref={ref as never}
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ITEM_H}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        nestedScrollEnabled
        contentContainerStyle={{ paddingVertical: PAD }}
        onLayout={() => {
          if (placed.current) return;
          placed.current = true;
          ref.current?.scrollTo({ y: initialIndex * WHEEL_ITEM_H, animated: false });
        }}
      >
        {items.map((label, i) => (
          <WheelRow key={`${i}-${label}`} label={label} index={i} scrollY={scrollY} off={!!isDisabled?.(i)} onPick={onPick} />
        ))}
      </Animated.ScrollView>
    </View>
  );
});

const s = StyleSheet.create({
  item: { height: WHEEL_ITEM_H, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: rf(21), fontWeight: '600', color: '#0F172A', fontVariant: ['tabular-nums'] },
});
