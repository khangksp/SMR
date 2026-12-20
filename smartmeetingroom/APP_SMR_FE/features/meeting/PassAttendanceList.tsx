import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import type { MeetingParticipant } from '@/types';
import { rf } from '@/utils/responsive';

import { arrivalText, clockText } from './attendanceText';

interface Props {
  participants: MeetingParticipant[];
  seats?: { user_id: number; vi_tri: string }[];
  onClose: () => void;
}

type Tab = 'present' | 'pending';

/** Bảng trên màn quét: ai đã và chưa điểm danh. Số liệu đi theo cuộc họp nên tự cập nhật sau mỗi lần quét. */
export function PassAttendanceList({ participants, seats, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('pending');

  const { present, pending } = useMemo(() => {
    const checkedIn = (p: MeetingParticipant) => (p.checked_in_at ? new Date(p.checked_in_at).getTime() : 0);
    return {
      // Người vừa đến lên đầu
      present: participants
        .filter((p) => p.attendance_status === 'CO_MAT')
        .sort((a, b) => checkedIn(b) - checkedIn(a)),
      // Người báo vắng xuống cuối, Thư ký khỏi chờ
      pending: participants
        .filter((p) => p.attendance_status !== 'CO_MAT')
        .sort(
          (a, b) =>
            Number(a.attendance_status === 'VANG_MAT') - Number(b.attendance_status === 'VANG_MAT') ||
            (a.user?.ho_va_ten ?? '').localeCompare(b.user?.ho_va_ten ?? '', 'vi'),
        ),
    };
  }, [participants]);

  const seatOf = (userId: number) => seats?.find((a) => a.user_id === userId)?.vi_tri;
  const rows = tab === 'present' ? present : pending;

  const detail = (p: MeetingParticipant) => {
    const online = p.hinh_thuc_tham_du === 'TRUC_TUYEN' ? 'Trực tuyến' : '';
    if (p.attendance_status === 'VANG_MAT') return ['Báo vắng', p.ly_do_vang_mat].filter(Boolean).join(': ');
    if (p.attendance_status !== 'CO_MAT') return online;
    const seat = seatOf(p.user_id);
    return [clockText(p.checked_in_at), arrivalText(p.arrival_status, p.arrival_minutes), online, seat ? `Ghế ${seat}` : '']
      .filter(Boolean)
      .join(' · ');
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'pending', label: `Chưa điểm danh (${pending.length})` },
    { key: 'present', label: `Đã điểm danh (${present.length})` },
  ];

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Đóng danh sách" />
      <View style={s.sheet}>
        <View style={s.handle} />
        <View style={s.tabs}>
          {tabs.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[s.tab, tab === t.key && s.tabOn]}
              onPress={() => setTab(t.key)}
              activeOpacity={0.8}
            >
              <Text style={[s.tabText, tab === t.key && s.tabTextOn]} numberOfLines={1}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <ScrollView style={s.list}>
          {rows.length === 0 ? (
            <Text style={s.empty}>{tab === 'present' ? 'Chưa có ai điểm danh.' : 'Mọi người đã điểm danh.'}</Text>
          ) : (
            rows.map((p) => {
              const sub = detail(p);
              return (
                <View key={p.id} style={s.row}>
                  <Text style={s.name} numberOfLines={1}>
                    {p.user?.ho_va_ten || 'Người dự'}
                  </Text>
                  {!!sub && (
                    <Text style={s.sub} numberOfLines={2}>
                      {sub}
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '65%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#E2E8F0', marginBottom: 14 },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 12, backgroundColor: '#F1F5F9', marginBottom: 8 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center', backgroundColor: 'transparent' },
  tabOn: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: rf(12.5), fontWeight: '600', color: '#64748B' },
  tabTextOn: { color: '#AD171C', fontWeight: '700' },
  list: { flex: 1 },
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E2E8F0' },
  name: { fontSize: rf(14.5), fontWeight: '600', color: '#0F172A' },
  sub: { fontSize: rf(12), color: '#64748B', marginTop: 2 },
  empty: { textAlign: 'center', color: '#64748B', fontSize: rf(13), paddingVertical: 32 },
});
