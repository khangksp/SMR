import React, { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  Switch,
  AppState,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Href, useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { AppHeader } from '@/components/common/AppHeader';
import { guideTarget, useGuideScroll, useScreenGuide } from '@/components/guide';
import { UnitPickerModal } from '@/components/common/UnitPickerModal';
import { getMeetings } from '@/services/meetingService';
import { getPolls, needsMyAnswer } from '@/services/pollService';
import { connectSocket, disconnectSocket } from '@/services/socketClient';
import type { Meeting } from '@/types';
import { getSettings, loadSettings, setSetting } from '@/utils/appSettings';
import { getProfileBackend, logoutBackend, UserInfo } from '@/utils/auth';
import { formatMeetingDateTime } from '@/utils/date';
import { registerPushToken, unregisterPushToken } from '@/utils/push';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

export default function ProfileScreen() {
  const router = useRouter();
  // Số nội dung lấy ý kiến đang chờ mình trả lời (dòng "Lấy ý kiến" ở mục Tiện ích)
  const [pendingPolls, setPendingPolls] = useState(0);
  useFocusEffect(
    useCallback(() => {
      getPolls(true)
        .then((list) => setPendingPolls(list.filter(needsMyAnswer).length))
        .catch(() => {});
    }, []),
  );
  const [user, setUser] = useState<UserInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);
  const [unitPickerOpen, setUnitPickerOpen] = useState(false);
  useScreenGuide('profile');
  const guideScroll = useGuideScroll('profile');
  const [meetings, setMeetings] = useState<Meeting[]>([]);

  // Cài đặt lưu trên máy (utils/appSettings.ts) — còn nguyên sau khi thoát app
  const [hapticEnabled, setHapticEnabled] = useState(getSettings().haptic);
  const [realtimeEnabled, setRealtimeEnabled] = useState(getSettings().realtime);
  // Thông báo đẩy = quyền của HỆ ĐIỀU HÀNH (app chỉ xin được, không tự tắt được) + công tắc của app
  // (tắt = gỡ máy này khỏi máy chủ, không nhận push nữa). Công tắc chỉ bật khi cả hai cùng bật.
  const [notifyGranted, setNotifyGranted] = useState<boolean | null>(null);
  const [pushEnabled, setPushEnabled] = useState(getSettings().push);
  const checkPermission = useCallback(() => {
    Notifications.getPermissionsAsync()
      .then((res) => setNotifyGranted(res.granted))
      .catch(() => setNotifyGranted(null));
  }, []);
  // Quay lại từ Cài đặt máy (vừa bật/tắt quyền thông báo) thì cập nhật công tắc ngay
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && checkPermission());
    return () => sub.remove();
  }, [checkPermission]);

  const loadAll = useCallback(async (showSpinner = true) => {
    if (showSpinner) setIsLoading(true);
    try {
      const [u, ms] = await Promise.all([getProfileBackend(), getMeetings().catch(() => [])]);
      setUser(u);
      setMeetings(Array.isArray(ms) ? ms : []);
    } catch (err: any) {
      console.error('[ProfileScreen] Lỗi tải profile:', err.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings().then((st) => {
      setHapticEnabled(st.haptic);
      setRealtimeEnabled(st.realtime);
      setPushEnabled(st.push);
    });
    checkPermission();
    loadAll();
  }, [loadAll, checkPermission]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAll(false);
    checkPermission();
    setRefreshing(false);
  };

  const togglePush = async (on: boolean) => {
    triggerHaptic('light');
    if (!on) {
      setPushEnabled(false);
      await setSetting('push', false);
      unregisterPushToken().catch(() => {});
      return;
    }
    // Bật: cần quyền của hệ điều hành trước
    let granted = !!notifyGranted;
    if (!granted) {
      const res = await Notifications.requestPermissionsAsync();
      granted = res.granted;
      setNotifyGranted(res.granted);
    }
    if (!granted) {
      Alert.alert(
        'Máy đang chặn thông báo',
        'Vào Cài đặt → Ứng dụng → Smart Meeting → Thông báo để cho phép, rồi quay lại bật công tắc này.',
        [
          { text: 'Để sau', style: 'cancel' },
          { text: 'Mở Cài đặt', onPress: () => Linking.openSettings() },
        ],
      );
      return;
    }
    setPushEnabled(true);
    await setSetting('push', true);
    registerPushToken().catch(() => {});
    triggerHaptic('success');
  };
  const pushOn = pushEnabled && notifyGranted === true;

  // Số cuộc họp của tôi theo trạng thái (getMeetings chỉ trả cuộc họp mình tham gia)
  const stats = {
    live: meetings.filter((m) => m.trang_thai === 'DANG_DIEN_RA').length,
    upcoming: meetings.filter((m) => m.trang_thai === 'DA_LEN_LICH' || m.trang_thai === 'DANG_CHUAN_BI_TAI_LIEU').length,
    done: meetings.filter((m) => m.trang_thai === 'DA_KET_THUC').length,
  };
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const handleLogout = () => {
    triggerHaptic('medium');
    Alert.alert(
      'Đăng xuất',
      'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản SMR?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đăng xuất',
          style: 'destructive',
          onPress: async () => {
            triggerHaptic('light');
            await logoutBackend();
            router.replace('/');
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader showBack={false} title="Hồ sơ cá nhân" guide="profile" />
      <UnitPickerModal
        visible={unitPickerOpen}
        currentId={user?.don_vi_id ?? user?.don_vi?.id ?? null}
        onClose={() => setUnitPickerOpen(false)}
        onSaved={(u) => setUser(u)}
      />

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1E293B" />
          <Text style={styles.loadingText}>Đang tải thông tin cá nhân...</Text>
        </View>
      ) : (
        <ScrollView
          {...guideScroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#AD171C" />}
        >
          {/* Card Avatar & Header Info */}
          <View style={styles.userCard} ref={guideTarget('profile.card')} collapsable={false}>
            <View style={styles.avatarLargeBox}>
              <Ionicons name="person" size={44} color="#0F172A" />
              <View style={styles.activeDotBadge} />
            </View>

            <Text style={styles.userNameText}>{user?.ho_va_ten || 'Đại biểu SMR'}</Text>
            <Text style={styles.userEmailText}>{user?.email || 'Chưa cập nhật email'}</Text>

            <View style={styles.badgeGroup}>
              {/* Bấm để chọn/đổi đơn vị (PATCH /auth/me) */}
              <TouchableOpacity
                style={styles.unitBadge}
                onPress={() => setUnitPickerOpen(true)}
                activeOpacity={0.7}
              >
                <Ionicons name="business-outline" size={13} color="#AD171C" />
                <Text style={styles.unitBadgeText}>{user?.don_vi?.ten_don_vi || 'Chọn đơn vị'}</Text>
                <Ionicons name="create-outline" size={12} color="#AD171C" />
              </TouchableOpacity>

              <View style={styles.statusActiveBadge}>
                <Ionicons name="checkmark-circle" size={13} color="#059669" />
                <Text style={styles.statusActiveBadgeText}>
                  {user?.is_active ? 'Tài khoản hoạt động' : 'Tạm khóa'}
                </Text>
              </View>

              {user?.is_guest && (
                <TouchableOpacity
                  style={styles.guestBadge}
                  activeOpacity={0.7}
                  onPress={() =>
                    Alert.alert(
                      'Tài khoản khách',
                      'Email của bạn không thuộc tên miền của trường nên chỉ tham dự được cuộc họp khi có lời mời; ' +
                        'không tạo cuộc họp và không giữ vai trò Chủ trì / Thư ký / Đơn vị tham vấn.',
                    )
                  }
                >
                  <Ionicons name="information-circle-outline" size={13} color="#B45309" />
                  <Text style={styles.guestBadgeText}>Tài khoản khách</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Thống kê cuộc họp của tôi — bấm để mở danh sách */}
          <Text style={styles.sectionHeaderTitle}>CUỘC HỌP CỦA TÔI</Text>
          <TouchableOpacity
            style={styles.statsCard}
            activeOpacity={0.8}
            onPress={() => {
              triggerHaptic('light');
              router.navigate('/home');
            }}
          >
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#AD171C' }]}>{stats.live}</Text>
              <Text style={styles.statLabel}>Đang diễn ra</Text>
            </View>
            <View style={styles.statDividerV} />
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#2563EB' }]}>{stats.upcoming}</Text>
              <Text style={styles.statLabel}>Sắp tới</Text>
            </View>
            <View style={styles.statDividerV} />
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#64748B' }]}>{stats.done}</Text>
              <Text style={styles.statLabel}>Đã kết thúc</Text>
            </View>
          </TouchableOpacity>

          {/* Section: Thông tin tài khoản */}
          <Text style={styles.sectionHeaderTitle}>THÔNG TIN TÀI KHOẢN</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="business-outline" size={18} color="#64748B" />
                <Text style={styles.infoLabel}>Đơn vị công tác</Text>
              </View>
              <TouchableOpacity onPress={() => setUnitPickerOpen(true)} activeOpacity={0.7}>
                <Text style={[styles.infoValue, { color: '#AD171C', fontWeight: '700' }]}>
                  {user?.don_vi?.ten_don_vi || 'Chọn đơn vị'}
                </Text>
              </TouchableOpacity>
            </View>

            {user?.so_dien_thoai ? (
              <>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <View style={styles.infoLeft}>
                    <Ionicons name="call-outline" size={18} color="#64748B" />
                    <Text style={styles.infoLabel}>Số điện thoại</Text>
                  </View>
                  <Text style={styles.infoValue}>{user.so_dien_thoai}</Text>
                </View>
              </>
            ) : null}

            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Image source={require('@/assets/images/google-g.png')} style={styles.googleIcon} />
                <Text style={styles.infoLabel}>Đăng nhập bằng Google</Text>
              </View>
              <Text style={[styles.infoValue, { color: '#059669', fontWeight: '700' }]}>Đã liên kết</Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="calendar-outline" size={18} color="#64748B" />
                <Text style={styles.infoLabel}>Ngày tham gia</Text>
              </View>
              <Text style={styles.infoValue}>
                {user?.created_at ? formatMeetingDateTime(user.created_at) : '—'}
              </Text>
            </View>
          </View>

          {/* Section: Tiện ích — Lấy ý kiến ngoài cuộc họp (tạo phiếu làm trên web), kho tài liệu cá nhân */}
          <Text style={styles.sectionHeaderTitle}>TIỆN ÍCH</Text>
          <View style={styles.infoCard} ref={guideTarget('profile.tools')} collapsable={false}>
            <TouchableOpacity style={styles.infoRow} activeOpacity={0.7} onPress={() => router.push('/polls' as Href)}>
              <View style={styles.infoLeft}>
                <Ionicons name="chatbubbles-outline" size={18} color="#AD171C" />
                <Text style={styles.infoLabel}>Lấy ý kiến</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {pendingPolls > 0 && (
                  <View style={styles.pollBadge}>
                    <Text style={styles.pollBadgeText}>{pendingPolls} chờ trả lời</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
              </View>
            </TouchableOpacity>

            <View style={styles.divider} />

            {/* Kho tài liệu cá nhân — như trang "Tài liệu của tôi" trên web */}
            <TouchableOpacity style={styles.infoRow} activeOpacity={0.7} onPress={() => router.push('/my-documents' as Href)}>
              <View style={styles.infoLeft}>
                <Ionicons name="folder-open-outline" size={18} color="#AD171C" />
                <Text style={styles.infoLabel}>Tài liệu của tôi</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          {/* Section: Cài đặt ứng dụng — lưu trên máy, áp dụng cho cả app */}
          <Text style={styles.sectionHeaderTitle}>CÀI ĐẶT ỨNG DỤNG</Text>
          <View style={styles.infoCard} ref={guideTarget('profile.settings')} collapsable={false}>
            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Ionicons name="phone-portrait-outline" size={18} color="#AD171C" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingTitle}>Rung phản hồi</Text>
                  <Text style={styles.settingDesc}>Rung nhẹ khi chạm nút, ghi âm, điểm danh</Text>
                </View>
              </View>
              <Switch
                value={hapticEnabled}
                onValueChange={(val) => {
                  setHapticEnabled(val);
                  setSetting('haptic', val);
                  if (val) triggerHaptic('success');
                }}
                trackColor={{ false: '#CBD5E1', true: '#D45A5E' }}
                thumbColor={hapticEnabled ? '#AD171C' : '#F1F5F9'}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Ionicons name="notifications-outline" size={18} color="#AD171C" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingTitle}>Thông báo cuộc họp</Text>
                  <Text style={styles.settingDesc}>
                    {notifyGranted === null
                      ? 'Đang kiểm tra quyền…'
                      : notifyGranted === false
                        ? 'Máy đang chặn — bật để cho phép thông báo'
                        : pushEnabled
                          ? 'Thư mời, nhắc lịch, giao việc đẩy về máy này'
                          : 'Đang tắt — máy này không nhận thông báo đẩy'}
                  </Text>
                </View>
              </View>
              <Switch
                value={pushOn}
                onValueChange={togglePush}
                trackColor={{ false: '#CBD5E1', true: '#D45A5E' }}
                thumbColor={pushOn ? '#AD171C' : '#F1F5F9'}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Ionicons name="sync-outline" size={18} color="#AD171C" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingTitle}>Cập nhật tức thì</Text>
                  <Text style={styles.settingDesc}>
                    {realtimeEnabled
                      ? 'Đang bật — điểm danh, phát biểu, biểu quyết tự cập nhật'
                      : 'Đang tắt — kéo xuống để làm mới thủ công, đỡ tốn pin'}
                  </Text>
                </View>
              </View>
              <Switch
                value={realtimeEnabled}
                onValueChange={(val) => {
                  setRealtimeEnabled(val);
                  setSetting('realtime', val);
                  triggerHaptic('light');
                  // Áp dụng ngay: tắt thì ngắt socket, bật thì nối lại
                  if (val) connectSocket().catch(() => {});
                  else disconnectSocket();
                }}
                trackColor={{ false: '#CBD5E1', true: '#D45A5E' }}
                thumbColor={realtimeEnabled ? '#AD171C' : '#F1F5F9'}
              />
            </View>
          </View>

          {/* Section: Thông tin ứng dụng */}
          <Text style={styles.sectionHeaderTitle}>VỀ ỨNG DỤNG</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="cube-outline" size={18} color="#64748B" />
                <Text style={styles.infoLabel}>Phiên bản</Text>
              </View>
              <Text style={styles.infoValue}>Smart Meeting {appVersion}</Text>
            </View>

            <View style={styles.divider} />

            <TouchableOpacity
              style={styles.infoRow}
              activeOpacity={0.7}
              onPress={() =>
                Alert.alert(
                  'Smart Meeting Room',
                  'Hệ thống phòng họp thông minh của Trường Đại học Bình Dương — họp không giấy tờ, ' +
                    'điểm danh, biểu quyết, ghi âm chuyển thành biên bản bằng AI.\n\nTrung tâm Chuyển đổi số.',
                )
              }
            >
              <View style={styles.infoLeft}>
                <Ionicons name="information-circle-outline" size={18} color="#64748B" />
                <Text style={styles.infoLabel}>Giới thiệu</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          {/* Nút Đăng xuất */}
          <TouchableOpacity
            style={styles.btnLogoutCard}
            onPress={handleLogout}
            activeOpacity={0.8}
          >
            <Ionicons name="log-out-outline" size={18} color="#DC2626" />
            <Text style={styles.btnLogoutCardText}>Đăng xuất khỏi tài khoản</Text>
          </TouchableOpacity>
        </ScrollView>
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
    fontSize: rf(13),
    color: '#64748B',
    marginTop: 10,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 12,
  },
  userCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    // Không dùng bóng đổ (elevation): Android vẽ viền bóng chớp lên khi màn trượt mờ lúc vuốt đổi tab
  },
  avatarLargeBox: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    borderWidth: 2,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  activeDotBadge: {
    position: 'absolute',
    bottom: 2,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#10B981',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  userNameText: {
    fontSize: rf(18),
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 4,
  },
  userEmailText: {
    fontSize: rf(13),
    color: '#64748B',
    marginBottom: 12,
  },
  badgeGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  unitBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF5F5',
    borderWidth: 1,
    borderColor: '#F5C6C8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  unitBadgeText: {
    fontSize: rf(11),
    fontWeight: '700',
    color: '#AD171C',
  },
  statusActiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  statusActiveBadgeText: {
    fontSize: rf(11),
    fontWeight: '700',
    color: '#059669',
  },
  guestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  guestBadgeText: { fontSize: rf(11.5), fontWeight: '700', color: '#B45309' },
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 14,
  },
  statBox: { flex: 1, alignItems: 'center', gap: 2 },
  statNumber: { fontSize: rf(22), fontWeight: '800' },
  statLabel: { fontSize: rf(11.5), color: '#64748B', textAlign: 'center' },
  statDividerV: { width: 1, height: 30, backgroundColor: '#E2E8F0' },
  googleIcon: { width: 18, height: 18 },
  sectionHeaderTitle: {
    fontSize: rf(11),
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
    marginTop: 10,
    marginLeft: 4,
  },
  infoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  infoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  infoLabel: {
    fontSize: rf(13),
    color: '#475569',
    fontWeight: '600',
  },
  infoValue: {
    fontSize: rf(13),
    color: '#0F172A',
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  pollBadge: { backgroundColor: '#FEE2E2', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  pollBadgeText: { fontSize: rf(11), fontWeight: '700', color: '#B91C1C' },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    paddingRight: 10,
  },
  settingTitle: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#0F172A',
  },
  settingDesc: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 1,
  },
  btnLogoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 12,
    gap: 8,
  },
  btnLogoutCardText: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#DC2626',
  },
});
