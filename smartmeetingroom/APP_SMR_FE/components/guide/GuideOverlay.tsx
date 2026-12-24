import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

import { closeGuide, goToStep, measureView as measure, type Rect, scrollers, targets, useActiveGuide } from './guideCore';
import type { GuideStep } from './guides';

const DIM = 'rgba(15, 23, 42, 0.72)';
const PAD = 6; // khoảng chừa quanh chỗ được khoanh
const RADIUS = 16; // bo góc chỗ được khoanh
const BRAND = '#AD171C';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Đo chỗ cần khoanh; nằm ngoài màn hình mà có ScrollView đăng ký thì cuộn tới rồi đo lại. */
async function locate(step: GuideStep, screenH: number): Promise<Rect | null> {
  const v = step.target ? targets.get(step.target) : undefined;
  if (!v) return null;
  let r = await measure(v);
  if (!r) return null;
  const fits = (q: Rect) => q.y >= 100 && q.y + q.h <= screenH - 90; // 100: dưới thanh trạng thái + tiêu đề màn
  if (!fits(r) && step.scroll) {
    const sc = scrollers.get(step.scroll);
    if (sc?.view) {
      sc.view.scrollTo({ y: Math.max(0, sc.y + r.y - screenH * 0.3), animated: true });
      await wait(420);
      r = (await measure(v)) ?? r;
    }
  }
  if (r.y > screenH || r.y + r.h < 0) return null; // vẫn ngoài màn hình → thẻ nằm giữa, không khoanh
  return r;
}

/**
 * Lớp phủ hướng dẫn (gắn một lần ở app/_layout.tsx): làm tối màn hình, chừa sáng chỗ đang nói tới, góc trên có
 * số bước và nút Bỏ qua, thẻ giải thích có Trước / Tiếp theo.
 */
export function GuideOverlay() {
  const active = useActiveGuide();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // undefined = đang đo, null = không có chỗ để khoanh (thẻ nằm giữa)
  const [rect, setRect] = useState<Rect | null | undefined>(undefined);
  const fade = useRef(new Animated.Value(0)).current;

  const step = active ? active.guide.steps[active.index] : undefined;

  useEffect(() => {
    if (!step || !size) return;
    let alive = true;
    setRect(undefined);
    fade.setValue(0);
    (async () => {
      await wait(60);
      const r = await locate(step, size.h);
      if (!alive) return;
      setRect(r);
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    })();
    return () => {
      alive = false;
    };
  }, [step, size, fade]);

  if (!active || !step) return null;

  const total = active.guide.steps.length;
  const index = active.index;
  const last = index === total - 1;
  const W = size?.w ?? 0;
  const H = size?.h ?? 0;

  // Chừa 4 dp ở hai mép màn để góc bo không bị cắt
  const left = rect ? Math.max(4, rect.x - PAD) : 0;
  const hole = rect
    ? {
        x: left,
        y: Math.max(0, rect.y - PAD),
        w: Math.min(W - 4, rect.x + rect.w + PAD) - left,
        h: rect.h + PAD * 2,
      }
    : null;
  const reach = W + H; // độ dày viền tối: đủ phủ hết màn từ bất kỳ vị trí nào

  // Thanh số bước + Bỏ qua ở trên; nếu chỗ được khoanh nằm sát mép trên thì dời xuống đáy cho khỏi che
  const barTop = insets.top + 10;
  const barAtBottom = !!hole && hole.y < barTop + 48;

  // Thẻ giải thích: ưu tiên nằm dưới chỗ được khoanh, không đủ chỗ thì nằm trên, không có chỗ khoanh thì ở giữa
  const CARD_H = 230;
  let cardPos: { top?: number; bottom?: number } = { top: Math.max(insets.top + 60, H / 2 - CARD_H / 2) };
  if (hole) {
    const below = H - (hole.y + hole.h) - insets.bottom - (barAtBottom ? 56 : 0);
    if (below >= CARD_H) cardPos = { top: hole.y + hole.h + 12 };
    else if (hole.y - (barAtBottom ? insets.top : barTop + 44) >= CARD_H) cardPos = { bottom: H - hole.y + 12 };
    else cardPos = { top: Math.max(insets.top + 60, H / 2 - CARD_H / 2) };
  }

  const next = () => {
    triggerHaptic('light');
    if (last) closeGuide();
    else goToStep(index + 1);
  };
  const prev = () => {
    triggerHaptic('light');
    goToStep(index - 1);
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={closeGuide}>
      <View style={st.root} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {/* Nền tối, chừa lỗ ở chỗ đang nói tới */}
        {hole ? (
          <>
            {/* Một viền rất dày làm nền tối: mép trong của viền tự bo theo chỗ được khoanh */}
            <View
              style={[
                st.dim,
                {
                  left: hole.x - reach,
                  top: hole.y - reach,
                  width: hole.w + reach * 2,
                  height: hole.h + reach * 2,
                  borderWidth: reach,
                  borderRadius: reach + RADIUS,
                },
              ]}
            />
            <Animated.View
              pointerEvents="none"
              style={[st.ring, { left: hole.x, top: hole.y, width: hole.w, height: hole.h, opacity: fade }]}
            />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: DIM }]} />
        )}

        {/* Số bước + Bỏ qua */}
        <View style={[st.bar, barAtBottom ? { bottom: insets.bottom + 14 } : { top: barTop }]}>
          <View style={st.count}>
            <Text style={st.countText}>
              {index + 1} / {total}
            </Text>
          </View>
          <TouchableOpacity onPress={closeGuide} style={st.skip} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={st.skipText}>Bỏ qua</Text>
          </TouchableOpacity>
        </View>

        {/* Thẻ giải thích */}
        {rect !== undefined && size && (
          <Animated.View style={[st.card, cardPos, { opacity: fade }]}>
            <Text style={st.title}>{step.title}</Text>
            <Text style={st.body}>{step.body}</Text>
            <View style={st.actions}>
              {index > 0 ? (
                <TouchableOpacity style={st.btnGhost} onPress={prev} activeOpacity={0.8}>
                  <Ionicons name="chevron-back" size={16} color="#334155" />
                  <Text style={st.btnGhostText}>Trước</Text>
                </TouchableOpacity>
              ) : (
                <View />
              )}
              <TouchableOpacity style={st.btn} onPress={next} activeOpacity={0.85}>
                <Text style={st.btnText}>{last ? 'Đã hiểu' : 'Tiếp theo'}</Text>
                {!last && <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />}
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  dim: { position: 'absolute', borderColor: DIM },
  ring: {
    position: 'absolute',
    borderRadius: RADIUS,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  count: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  countText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(13), fontVariant: ['tabular-nums'] },
  skip: { paddingHorizontal: 6, paddingVertical: 6 },
  skipText: { color: '#FFFFFF', fontWeight: '600', fontSize: rf(14) },
  card: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    elevation: 10,
    shadowColor: '#0F172A',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  title: { fontSize: rf(17), fontWeight: '700', color: '#0F172A' },
  body: { fontSize: rf(14.5), lineHeight: rf(21), color: '#334155', marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  btnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  btnGhostText: { color: '#334155', fontWeight: '600', fontSize: rf(14) },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: BRAND,
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(14) },
});
