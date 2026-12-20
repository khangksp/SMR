import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { GuideButton } from '@/components/guide/GuideButton';
import { rf } from '@/utils/responsive';

interface AppHeaderProps {
  title?: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  backgroundColor?: string;
  borderBottom?: boolean;
  /** Có hướng dẫn cho màn này (components/guide/guides.ts) → hiện nút "?" bên phải để xem lại. */
  guide?: string;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  showBack = true,
  onBack,
  rightAction,
  backgroundColor = '#FFFFFF',
  borderBottom = true,
  guide,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleBackPress = () => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    if (onBack) {
      onBack();
    } else {
      // Mở thẳng vào màn này từ link hoặc thông báo thì không có màn trước để quay về.
      if (router.canGoBack()) router.back();
      else router.replace('/home');
    }
  };

  // Tính toán khoảng cách an toàn phía trên (tránh tai thỏ & status bar trên Android/iOS)
  const topPadding = Math.max(insets.top, Platform.OS === 'android' ? 12 : 0) + 8;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor,
          paddingTop: topPadding,
          borderBottomWidth: borderBottom ? 1 : 0,
        },
      ]}
    >
      <View style={styles.contentRow}>
        {/* Nút Quay lại bên trái */}
        {showBack ? (
          <TouchableOpacity
            style={styles.btnIcon}
            onPress={handleBackPress}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="chevron-back" size={22} color="#0F172A" />
          </TouchableOpacity>
        ) : (
          <View style={styles.placeholder} />
        )}

        {/* Tiêu đề ở giữa */}
        <View style={styles.titleContainer}>
          {title ? (
            <Text style={styles.titleText} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text style={styles.subtitleText} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {/* Nút hành động bên phải nếu có */}
        {rightAction || guide ? (
          <View style={styles.rightActionWrapper}>
            {guide ? <GuideButton guide={guide} size={rightAction ? 34 : 38} /> : null}
            {rightAction}
          </View>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderBottomColor: '#E2E8F0',
    zIndex: 10,
  },
  contentRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  btnIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  titleContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  titleText: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
  },
  subtitleText: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 1,
    textAlign: 'center',
  },
  placeholder: {
    width: 38,
    height: 38,
  },
  rightActionWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
