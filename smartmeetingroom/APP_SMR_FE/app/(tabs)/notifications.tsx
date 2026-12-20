import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { AppHeader } from '@/components/common/AppHeader';
import { 
  getNotificationsPage, 
  markNotificationRead, 
  markAllNotificationsRead 
} from '@/services/notificationService';
import { Notification } from '@/types';
import { refreshBadges } from '@/utils/badges';
import { getNotificationVisual, getNotificationTitle, notificationTarget, openHref } from '@/utils/notification';
import { formatMeetingDateTime } from '@/utils/date';
import { rf } from '@/utils/responsive';
import { triggerHaptic } from '@/utils/haptics';

export default function NotificationsScreen() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);


  const PAGE_SIZE = 20;
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const loadNotifications = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    try {
      const data = await getNotificationsPage(1, PAGE_SIZE);
      setNotifications(data?.items ?? []);
      setHasNext(!!data?.has_next);
      setPage(1);
    } catch (error: any) {
      console.warn('[Notifications] Lỗi tải thông báo:', error.message);
      setNotifications([]);
      setHasNext(false);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  /** Cuộn tới cuối danh sách → tải trang kế tiếp (infinite scroll). */
  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasNext) return;
    setIsLoadingMore(true);
    try {
      const next = page + 1;
      const data = await getNotificationsPage(next, PAGE_SIZE);
      setNotifications(prev => {
        const known = new Set(prev.map(n => n.id));
        return [...prev, ...(data?.items ?? []).filter(n => !known.has(n.id))];
      });
      setHasNext(!!data?.has_next);
      setPage(next);
    } catch (error: any) {
      console.warn('[Notifications] Lỗi tải thêm:', error.message);
    } finally {
      setIsLoadingMore(false);
    }
  }, [hasNext, isLoadingMore, page]);

  useFocusEffect(
    useCallback(() => {
      loadNotifications(false);
    }, [loadNotifications])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    triggerHaptic('light');
    loadNotifications(false);
  };

  const isNotificationRead = (n: Notification) => Boolean(n.is_read);

  const handleReadAll = async () => {
    triggerHaptic('medium');
    const unreadIds = notifications.filter(n => !isNotificationRead(n)).map(n => n.id);
    if (unreadIds.length === 0) return;

    setIsActionLoading(true);
    // Cập nhật giao diện ngay lập tức
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    try {
      await markAllNotificationsRead(); // 1 request cho toàn bộ (kể cả trang chưa tải)
      refreshBadges();
      triggerHaptic('success');
    } catch (err: any) {
      console.warn('[Notifications] Lỗi đánh dấu đọc tất cả:', err.message);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handlePressNotification = async (item: Notification) => {
    triggerHaptic('light');
    if (!isNotificationRead(item)) {
      // Đánh dấu đã đọc ở client & server
      setNotifications(prev =>
        prev.map(n => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      markNotificationRead(item.id).then(refreshBadges).catch(() => {});
    }

    // Việc → mục Công việc; thông báo của cuộc họp → mở cuộc họp, đúng tab (tài liệu, biên bản, hỗ trợ)
    const href = notificationTarget(item);
    if (href) openHref(router, href);
  };

  const unreadCount = notifications.filter(n => !isNotificationRead(n)).length;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <AppHeader
        showBack={false}
        title="Thông báo"
        rightAction={
          unreadCount > 0 ? (
            <TouchableOpacity
              style={styles.btnReadAll}
              onPress={handleReadAll}
              disabled={isActionLoading}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.btnReadAllText}>Đọc tất cả</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1E293B" />
          <Text style={styles.loadingText}>Đang tải thông báo...</Text>
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator size="small" color="#1E293B" style={{ marginVertical: 12 }} />
            ) : null
          }
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor="#1E293B"
              colors={['#1E293B']}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="notifications-off-outline" size={56} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>Chưa có thông báo nào</Text>
              <Text style={styles.emptySubtitle}>
                Các cập nhật về lịch họp, tài liệu và biểu quyết sẽ xuất hiện ở đây.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const visual = getNotificationVisual(item.loai);
            const isUnread = !isNotificationRead(item);

            return (
              <TouchableOpacity
                style={[styles.notificationCard, isUnread && styles.notificationCardUnread]}
                onPress={() => handlePressNotification(item)}
                activeOpacity={0.7}
              >
                <View style={[styles.iconWrapper, { backgroundColor: visual.bgColor }]}>
                  <Ionicons name={visual.icon as any} size={20} color={visual.iconColor} />
                </View>

                <View style={styles.contentWrapper}>
                  <View style={styles.headerRow}>
                    <Text
                      style={[styles.title, isUnread && styles.titleUnread]}
                      numberOfLines={1}
                    >
                      {getNotificationTitle(item)}
                    </Text>
                    {isUnread && <View style={styles.unreadDot} />}
                  </View>

                  <Text style={styles.bodyText} numberOfLines={2}>
                    {item.noi_dung}
                  </Text>

                  {item.created_at ? (
                    <Text style={styles.timeText}>
                      {formatMeetingDateTime(item.created_at)}
                    </Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: rf(14),
    color: '#64748B',
    marginTop: 12,
  },
  btnReadAll: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  btnReadAllText: {
    fontSize: rf(12),
    fontWeight: '700',
    color: '#AD171C',
  },
  listContent: {
    padding: 16,
    gap: 10,
  },
  notificationCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
    alignItems: 'flex-start',
  },
  notificationCardUnread: {
    backgroundColor: '#FEF5F5',
    borderColor: '#F5C6C8',
  },
  iconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  contentWrapper: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#334155',
    flex: 1,
  },
  titleUnread: {
    fontWeight: '800',
    color: '#0F172A',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#AD171C',
    marginLeft: 6,
  },
  bodyText: {
    fontSize: rf(12),
    color: '#64748B',
    marginTop: 3,
    lineHeight: 17,
  },
  timeText: {
    fontSize: rf(11),
    color: '#94A3B8',
    marginTop: 6,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 14,
  },
  emptySubtitle: {
    fontSize: rf(13),
    color: '#64748B',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
});
