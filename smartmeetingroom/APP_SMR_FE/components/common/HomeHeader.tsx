import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UserInfo } from '@/types';
import { rf } from '@/utils/responsive';

interface HomeHeaderProps {
  user: UserInfo | null;
  onLogout?: () => void;
  onPressProfile?: () => void;
  onPressNotification?: () => void;
  unreadCount?: number;
  rightAction?: React.ReactNode;
}

export const HomeHeader: React.FC<HomeHeaderProps> = ({ 
  user, 
  onLogout, 
  onPressProfile,
  onPressNotification, 
  unreadCount = 0, 
  rightAction 
}) => {
  const insets = useSafeAreaInsets();

  // Khoảng cách an toàn phía trên (tránh tai thỏ & status bar trên Android/iOS)
  const topPadding = Math.max(insets.top, Platform.OS === 'android' ? 12 : 0) + 8;

  return (
    <View style={[styles.container, { paddingTop: topPadding }]}>
      <View style={styles.contentRow}>
        {/* Thông tin người dùng (Bấm vào để mở Hồ sơ cá nhân) */}
        <TouchableOpacity 
          style={styles.userInfo}
          onPress={onPressProfile}
          activeOpacity={onPressProfile ? 0.7 : 1}
        >
          <View style={styles.avatarWrapper}>
            <Ionicons name="person-circle" size={44} color="#1E293B" />
            {user?.is_active && <View style={styles.activeDot} />}
          </View>
          <View style={styles.userTextContainer}>
            <Text style={styles.welcomeText}>Xin chào,</Text>
            <Text style={styles.userName} numberOfLines={1}>
              {user?.ho_va_ten || 'Người dùng SMR'}
            </Text>
            {user?.don_vi?.ten_don_vi ? (
              <Text style={styles.userUnit} numberOfLines={1}>
                {user.don_vi?.ten_don_vi}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>

        {/* Nút hành động bên phải (Thông báo / Đăng xuất) */}
        <View style={styles.actionsRow}>
          {rightAction}

          {onPressNotification && (
            <TouchableOpacity
              style={styles.btnIcon}
              onPress={onPressNotification}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="notifications-outline" size={20} color="#334155" />
              {unreadCount > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          )}

          {onLogout && (
            <TouchableOpacity
              style={styles.btnLogout}
              onPress={onLogout}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="log-out-outline" size={20} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 12,
    zIndex: 10,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  avatarWrapper: {
    position: 'relative',
    marginRight: 10,
  },
  activeDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  userTextContainer: {
    flex: 1,
  },
  welcomeText: {
    fontSize: rf(11),
    color: '#64748B',
    fontWeight: '500',
  },
  userName: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  userUnit: {
    fontSize: rf(11),
    color: '#94A3B8',
    marginTop: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnIcon: {
    position: 'relative',
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  unreadBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: rf(9),
    fontWeight: '800',
  },
  btnLogout: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
});
