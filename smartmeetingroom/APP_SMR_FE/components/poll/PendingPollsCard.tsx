import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { OpinionPoll } from '@/types';
import { rf } from '@/utils/responsive';

import { pollDeadline } from './pollUi';

const MAX_ROWS = 3;

/**
 * Đầu trang chủ: nội dung lấy ý kiến đang chờ CHÍNH MÌNH trả lời (được hỏi, còn mở, chưa gửi). Bấm một dòng
 * mở thẳng phiếu đó. Không có thì không hiện gì.
 */
export function PendingPollsCard({
  polls,
  onOpen,
  onSeeAll,
}: {
  polls: OpinionPoll[];
  onOpen: (poll: OpinionPoll) => void;
  onSeeAll: () => void;
}) {
  if (!polls.length) return null;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="chatbubbles-outline" size={16} color="#0E7490" />
        <Text style={styles.title}>Xin ý kiến của bạn ({polls.length})</Text>
        <TouchableOpacity onPress={onSeeAll} hitSlop={8}>
          <Text style={styles.all}>Xem tất cả</Text>
        </TouchableOpacity>
      </View>
      {polls.slice(0, MAX_ROWS).map((p) => (
        <TouchableOpacity key={p.id} style={styles.row} onPress={() => onOpen(p)} activeOpacity={0.7}>
          <View style={styles.dot} />
          <Text style={styles.name} numberOfLines={1}>
            {p.tieu_de}
          </Text>
          <Text style={styles.when} numberOfLines={1}>
            {p.han_chot ? `Hạn ${pollDeadline(p)}` : 'Không hạn'}
          </Text>
          <Ionicons name="chevron-forward" size={14} color="#CBD5E1" />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#A5F3FC',
    borderLeftWidth: 4,
    borderLeftColor: '#0891B2',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 4,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  title: { flex: 1, fontSize: rf(13), fontWeight: '700', color: '#0F172A' },
  all: { fontSize: rf(12), fontWeight: '600', color: '#AD171C' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#0891B2' },
  name: { flex: 1, fontSize: rf(13), color: '#1E293B' },
  when: { fontSize: rf(11), color: '#0E7490', fontWeight: '600', maxWidth: '42%' },
});
