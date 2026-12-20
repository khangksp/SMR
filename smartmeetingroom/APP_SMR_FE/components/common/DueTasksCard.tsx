import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { MeetingTask } from '@/types';
import { rf } from '@/utils/responsive';
import { DUE_SOON_DAYS, daysLeft, deadlineInfo } from '@/utils/taskDeadline';

const MAX_ROWS = 3;

/**
 * Đầu trang chủ: việc của mình đã quá hạn hoặc còn ≤ DUE_SOON_DAYS ngày (gấp nhất lên trước) — bấm một
 * dòng mở thẳng popup việc đó. Không có việc gấp thì không hiện gì.
 */
export function DueTasksCard({
  tasks,
  onOpen,
  onSeeAll,
}: {
  tasks: MeetingTask[];
  onOpen: (task: MeetingTask) => void;
  onSeeAll: () => void;
}) {
  if (!tasks.length) return null;
  const sorted = [...tasks].sort((a, b) => (daysLeft(a) ?? 0) - (daysLeft(b) ?? 0));
  const overdue = sorted.filter((t) => (daysLeft(t) ?? 0) < 0).length;
  return (
    <View style={[styles.card, overdue > 0 && styles.cardOverdue]}>
      <View style={styles.head}>
        <Ionicons name="alarm-outline" size={16} color={overdue ? '#DC2626' : '#C2410C'} />
        <Text style={styles.title}>
          {overdue ? `${overdue} việc quá hạn` : `Việc sắp đến hạn (${DUE_SOON_DAYS} ngày tới)`}
          {overdue && sorted.length > overdue ? ` · ${sorted.length - overdue} việc sắp đến hạn` : ''}
        </Text>
        {sorted.length > MAX_ROWS && (
          <TouchableOpacity onPress={onSeeAll} hitSlop={8}>
            <Text style={styles.all}>Xem tất cả</Text>
          </TouchableOpacity>
        )}
      </View>
      {sorted.slice(0, MAX_ROWS).map((t) => {
        const dl = deadlineInfo(t, true);
        return (
          <TouchableOpacity key={t.id} style={styles.row} onPress={() => onOpen(t)} activeOpacity={0.7}>
            <View style={[styles.dot, { backgroundColor: dl.color }]} />
            <Text style={styles.name} numberOfLines={1}>
              {t.ten_cong_viec}
            </Text>
            <View style={[styles.when, { backgroundColor: dl.bg }]}>
              <Text style={[styles.whenText, { color: dl.color }]}>{dl.text}</Text>
            </View>
            <Ionicons name="chevron-forward" size={14} color="#CBD5E1" />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderLeftWidth: 4,
    borderLeftColor: '#EA580C',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 4,
  },
  cardOverdue: { borderColor: '#FECACA', borderLeftColor: '#DC2626' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  title: { flex: 1, fontSize: rf(13), fontWeight: '700', color: '#0F172A' },
  all: { fontSize: rf(12), fontWeight: '600', color: '#AD171C' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  name: { flex: 1, fontSize: rf(13), color: '#1E293B' },
  when: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  whenText: { fontSize: rf(11), fontWeight: '700' },
});
