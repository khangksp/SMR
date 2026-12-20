import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/common/AppHeader';
import { guideTarget, useScreenGuide } from '@/components/guide';
import { PollChips, pollDeadline } from '@/components/poll/pollUi';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getPolls, needsMyAnswer } from '@/services/pollService';
import { OpinionPoll } from '@/types';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

type Filter = 'TODO' | 'ALL';

/**
 * Lấy ý kiến ngoài cuộc họp — mọi phiếu liên quan tới mình. Mặc định lọc "Cần trả lời" (được hỏi, còn
 * mở, chưa gửi). Tạo / sửa / đóng phiếu làm trên web; app lo phần trả lời và xem kết quả.
 */
export default function PollListScreen() {
  const router = useRouter();
  const [polls, setPolls] = useState<OpinionPoll[]>([]);
  const [loading, setLoading] = useState(true);
  useScreenGuide('polls', !loading);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter | null>(null);

  const load = useCallback(async () => {
    try {
      setPolls(await getPolls());
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Không tải được danh sách lấy ý kiến.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('opinion_poll_updated', () => load());

  const todo = useMemo(() => polls.filter(needsMyAnswer), [polls]);
  // Chưa chọn bộ lọc: có phiếu chờ mình thì mở "Cần trả lời", không thì "Tất cả"
  const active: Filter = filter ?? (todo.length ? 'TODO' : 'ALL');
  const shown = active === 'TODO' ? todo : polls;

  return (
    <View style={s.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader title="Lấy ý kiến" subtitle="Biểu quyết, xin ý kiến ngoài cuộc họp" guide="polls" />

      <View style={s.filters} ref={guideTarget('polls.filters')} collapsable={false}>
        {(
          [
            ['TODO', `Cần trả lời (${todo.length})`],
            ['ALL', `Tất cả (${polls.length})`],
          ] as [Filter, string][]
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[s.filterBtn, active === key && s.filterOn]}
            onPress={() => {
              triggerHaptic('light');
              setFilter(key);
            }}
          >
            <Text style={[s.filterText, active === key && s.filterTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color="#AD171C" />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(p) => String(p.id)}
          contentContainerStyle={s.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              colors={['#AD171C']}
            />
          }
          renderItem={({ item, index }) => (
            <TouchableOpacity
              ref={index === 0 ? guideTarget('polls.list') : undefined}
              style={[s.card, needsMyAnswer(item) && s.cardTodo]}
              activeOpacity={0.75}
              onPress={() => router.push({ pathname: '/polls/[id]', params: { id: String(item.id) } })}
            >
              <Text style={s.title} numberOfLines={2}>
                {item.tieu_de}
              </Text>
              <View style={s.metaRow}>
                <Ionicons name="time-outline" size={13} color="#64748B" />
                <Text style={s.meta}>Hạn: {pollDeadline(item)}</Text>
              </View>
              {!!item.creator && (
                <View style={s.metaRow}>
                  <Ionicons name="person-outline" size={13} color="#64748B" />
                  <Text style={s.meta} numberOfLines={1}>
                    Người tạo: {item.creator.ho_va_ten}
                  </Text>
                </View>
              )}
              <PollChips poll={item} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="chatbubbles-outline" size={52} color="#CBD5E1" />
              <Text style={s.emptyText}>
                {error ?? (active === 'TODO' ? 'Không có nội dung nào đang chờ bạn cho ý kiến.' : 'Chưa có nội dung lấy ý kiến nào.')}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  filterBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterOn: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  filterText: { fontSize: rf(13), fontWeight: '600', color: '#475569' },
  filterTextOn: { color: '#FFFFFF' },
  list: { padding: 12, paddingBottom: 40, gap: 10 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardTodo: { borderLeftWidth: 4, borderLeftColor: '#0891B2' },
  title: { fontSize: rf(15), fontWeight: '700', color: '#0F172A' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  meta: { fontSize: rf(12), color: '#64748B', flex: 1 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 80, paddingHorizontal: 24 },
  emptyText: { fontSize: rf(14), color: '#64748B', textAlign: 'center' },
});
