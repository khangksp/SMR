import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';

import { AppHeader } from '@/components/common/AppHeader';
import { MinutesDocument } from '@/components/minutes/MinutesDocument';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getMinutesFull, MinutesResponse } from '@/services/minutesService';
import { rf } from '@/utils/responsive';

/** Toàn văn biên bản trên điện thoại. Mở từ một công việc thì cuộn tới và tô sáng đoạn giao việc đó. */
export default function MinutesScreen() {
  const { id, block } = useLocalSearchParams<{ id: string; block?: string }>();
  const meetingId = Number(id);
  const [data, setData] = useState<MinutesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const docY = useRef(0);
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    try {
      setData(await getMinutesFull(meetingId));
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Không tải được biên bản.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent<{ meeting_id: number }>('minutes_updated', (e) => e?.meeting_id === meetingId && load());

  const doc = data?.document;
  const title = data?.meeting?.tieu_de as string | undefined;

  return (
    <View style={s.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader title="Biên bản cuộc họp" subtitle={title} />
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color="#AD171C" />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={s.content}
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
        >
          {doc?.blocks ? (
            <>
              {!!block && (
                <View style={s.hint}>
                  <Ionicons name="flag-outline" size={15} color="#92400E" />
                  <Text style={s.hintText}>Đoạn tô vàng là đoạn giao việc cho bạn.</Text>
                </View>
              )}
              <View onLayout={(e) => (docY.current = e.nativeEvent.layout.y)}>
                <MinutesDocument
                  doc={doc}
                  focusBlock={block}
                  onBlockLayout={(bid, y) => {
                    if (bid !== block || scrolled.current) return;
                    scrolled.current = true;
                    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, docY.current + y - 120), animated: true }), 250);
                  }}
                />
              </View>
            </>
          ) : (
            <View style={s.empty}>
              <Ionicons name="document-text-outline" size={52} color="#CBD5E1" />
              <Text style={s.emptyText}>
                {error ??
                  (data?.minutes?.trang_thai === 'DA_DUYET'
                    ? 'Biên bản này được soạn theo cách cũ, xem ở tab Biên bản của cuộc họp.'
                    : 'Biên bản chưa được Chủ trì duyệt. Khi duyệt xong, toàn văn sẽ hiện ở đây.')}
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 12, paddingBottom: 40 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FEF3C7', borderRadius: 8, padding: 8, marginBottom: 8 },
  hintText: { fontSize: rf(12), color: '#92400E', flex: 1 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 80, paddingHorizontal: 24 },
  emptyText: { fontSize: rf(14), color: '#64748B', textAlign: 'center' },
});
