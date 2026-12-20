import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

const BRAND = '#AD171C';
const WEEK_HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
// Luôn đủ 6 hàng để bảng không đổi chiều cao theo tháng (nút chuyển tháng không nhảy chỗ).
const ROWS = 6;

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const fmt = (s: string) => {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
};

/**
 * Chọn một NGÀY (không giờ) — dùng cho Chủ trì / Thư ký sửa thời hạn công việc. Không chọn được ngày đã qua.
 * Kèm ô lý do (gửi theo thông báo cho người thực hiện) và nút "Bỏ hạn" khi việc đang có hạn.
 */
export function DatePickModal({
  visible,
  title,
  subtitle,
  initial,
  saving,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  /** Ngày đang đặt "YYYY-MM-DD", null = chưa có. */
  initial: string | null;
  saving?: boolean;
  onClose: () => void;
  /** `date` null = bỏ hạn. */
  onSave: (date: string | null, reason: string) => void;
}) {
  const today = useMemo(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }, []);
  const [picked, setPicked] = useState<string | null>(initial);
  const [view, setView] = useState(() => {
    const base = initial && fromIso(initial) >= today ? fromIso(initial) : today;
    return { y: base.getFullYear(), m: base.getMonth() };
  });
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!visible) return;
    setPicked(initial);
    setReason('');
    const base = initial && fromIso(initial) >= today ? fromIso(initial) : today;
    setView({ y: base.getFullYear(), m: base.getMonth() });
  }, [visible, initial, today]);

  const cells = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const lead = (first.getDay() + 6) % 7; // thứ Hai đứng đầu tuần
    return Array.from({ length: ROWS * 7 }, (_, i) => new Date(view.y, view.m, 1 - lead + i));
  }, [view]);

  const canPrev = view.y > today.getFullYear() || (view.y === today.getFullYear() && view.m > today.getMonth());
  const move = (delta: number) => {
    triggerHaptic('light');
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };
  const unchanged = picked === initial;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={s.box} onPress={() => {}}>
          <Text style={s.title}>{title}</Text>
          {!!subtitle && (
            <Text style={s.subtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
          <Text style={s.current}>
            Hạn hiện tại: <Text style={s.bold}>{initial ? fmt(initial) : 'chưa đặt'}</Text>
            {picked && picked !== initial ? (
              <>
                {'  →  '}
                <Text style={[s.bold, { color: BRAND }]}>{fmt(picked)}</Text>
              </>
            ) : null}
          </Text>

          <View style={s.monthRow}>
            <TouchableOpacity onPress={() => canPrev && move(-1)} disabled={!canPrev} hitSlop={10}>
              <Ionicons name="chevron-back" size={20} color={canPrev ? '#0F172A' : '#CBD5E1'} />
            </TouchableOpacity>
            <Text style={s.monthText}>
              Tháng {view.m + 1}/{view.y}
            </Text>
            <TouchableOpacity onPress={() => move(1)} hitSlop={10}>
              <Ionicons name="chevron-forward" size={20} color="#0F172A" />
            </TouchableOpacity>
          </View>
          <View style={s.week}>
            {WEEK_HEAD.map((w) => (
              <Text key={w} style={s.weekText}>
                {w}
              </Text>
            ))}
          </View>
          {/* Từng hàng 7 ô chia đều (flex: 1) — dùng width 14,28% cho từng ô thì làm tròn vượt 100%, ô Chủ nhật
              rớt xuống hàng dưới và cả lịch lệch một ô */}
          {Array.from({ length: ROWS }, (_, r) => (
          <View key={r} style={s.grid}>
            {cells.slice(r * 7, r * 7 + 7).map((d) => {
              const iso = toIso(d);
              const inMonth = d.getMonth() === view.m;
              const past = d < today;
              const on = iso === picked;
              const isToday = d.getTime() === today.getTime();
              return (
                <TouchableOpacity
                  key={iso}
                  style={s.cell}
                  disabled={past}
                  onPress={() => {
                    triggerHaptic('light');
                    setPicked(iso);
                  }}
                >
                  <View style={[s.day, on && s.dayOn, isToday && !on && s.dayToday]}>
                    <Text style={[s.dayText, !inMonth && s.dayOut, past && s.dayPast, on && s.dayTextOn]}>{d.getDate()}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          ))}

          <TextInput
            style={s.input}
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            multiline
            placeholder="Lý do (không bắt buộc) — gửi kèm thông báo cho người thực hiện"
            placeholderTextColor="#94A3B8"
          />

          <View style={s.actions}>
            {initial ? (
              <TouchableOpacity style={s.btnDanger} disabled={saving} onPress={() => onSave(null, reason.trim())}>
                <Text style={s.btnDangerText}>Bỏ hạn</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            <TouchableOpacity style={s.btnGhost} onPress={onClose} disabled={saving}>
              <Text style={s.btnGhostText}>Huỷ</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.btn, (!picked || unchanged) && s.btnOff]}
              disabled={!picked || unchanged || saving}
              onPress={() => picked && onSave(picked, reason.trim())}
            >
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.btnText}>Lưu</Text>}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', padding: 18 },
  box: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, gap: 6 },
  title: { fontSize: rf(16), fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: rf(13), color: '#334155' },
  current: { fontSize: rf(12), color: '#64748B', marginBottom: 4 },
  bold: { fontWeight: '700', color: '#0F172A' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: 2 },
  monthText: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  week: { flexDirection: 'row', marginTop: 4 },
  weekText: { flex: 1, textAlign: 'center', fontSize: rf(11), fontWeight: '700', color: '#94A3B8' },
  grid: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 2 },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: BRAND },
  dayToday: { borderWidth: 1, borderColor: BRAND },
  dayText: { fontSize: rf(13), color: '#0F172A', fontWeight: '600' },
  dayOut: { color: '#94A3B8', fontWeight: '400' },
  dayPast: { color: '#E2E8F0' },
  dayTextOn: { color: '#FFFFFF', fontWeight: '800' },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    fontSize: rf(13),
    color: '#0F172A',
    textAlignVertical: 'top',
    marginTop: 6,
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  btn: { flex: 1, backgroundColor: BRAND, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnOff: { opacity: 0.45 },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(14) },
  btnGhost: { flex: 1, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnGhostText: { color: '#334155', fontWeight: '700', fontSize: rf(14) },
  btnDanger: { flex: 1, borderWidth: 1, borderColor: '#FECACA', borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnDangerText: { color: '#DC2626', fontWeight: '700', fontSize: rf(14) },
});
