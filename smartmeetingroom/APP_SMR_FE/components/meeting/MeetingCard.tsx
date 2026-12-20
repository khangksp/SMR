import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Meeting } from '@/types';
import { formatMeetingDateTime, getMeetingStatusBadge } from '@/utils/date';
import { rf } from '@/utils/responsive';

interface MeetingCardProps {
  meeting: Meeting;
  onPress: (meeting: Meeting) => void;
}

export const MeetingCard: React.FC<MeetingCardProps> = ({ meeting, onPress }) => {
  const badgeInfo = getMeetingStatusBadge(meeting.trang_thai);
  const isLive = meeting.trang_thai === 'DANG_DIEN_RA';
  const hasVoting = meeting.loai_cuoc_hop === 'CO_BIEU_QUYET';

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      style={[
        styles.card,
        isLive && styles.cardLive,
      ]}
      onPress={() => onPress(meeting)}
    >
      {/* Header của Card: Badge trạng thái + Tag biểu quyết nếu có */}
      <View style={styles.cardHeader}>
        <View
          style={[
            styles.badge,
            { backgroundColor: badgeInfo.bgColor, borderColor: badgeInfo.borderColor },
          ]}
        >
          <Ionicons
            name={badgeInfo.iconName as any}
            size={13}
            color={badgeInfo.color}
            style={styles.badgeIcon}
          />
          <Text style={[styles.badgeText, { color: badgeInfo.color }]}>
            {badgeInfo.label}
          </Text>
        </View>

        {hasVoting && (
          <View style={styles.votingTag}>
            <Ionicons name="checkbox-outline" size={12} color="#7C3AED" />
            <Text style={styles.votingTagText}>Có biểu quyết</Text>
          </View>
        )}
      </View>

      {/* Tiêu đề cuộc họp */}
      <Text style={styles.title} numberOfLines={2}>
        {meeting.tieu_de}
      </Text>

      {/* Thông tin chi tiết: Thời gian & Địa điểm */}
      <View style={styles.infoContainer}>
        {/* Thời gian */}
        <View style={styles.infoRow}>
          <Ionicons name="time-outline" size={15} color="#64748B" style={styles.infoIcon} />
          <Text style={styles.infoText}>
            {formatMeetingDateTime(meeting.thoi_gian_bat_dau, meeting.thoi_gian_ket_thuc)}
          </Text>
        </View>

        {/* Địa điểm / Phòng họp */}
        {(meeting.dia_diem || meeting.room?.ten_phong) && (
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={15} color="#64748B" style={styles.infoIcon} />
            <Text style={styles.infoText} numberOfLines={1}>
              {meeting.room?.ten_phong || meeting.dia_diem}
            </Text>
          </View>
        )}
      </View>

      {/* Footer của Card: Nút xem chi tiết */}
      <View style={styles.cardFooter}>
        <Text style={styles.viewDetailText}>Xem chi tiết</Text>
        <Ionicons name="chevron-forward" size={14} color="#AD171C" />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  cardLive: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FFFDFD',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  badgeIcon: {
    marginRight: 4,
  },
  badgeText: {
    fontSize: rf(11),
    fontWeight: '600',
  },
  votingTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F3FF',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#DDD6FE',
    gap: 4,
  },
  votingTagText: {
    fontSize: rf(11),
    color: '#7C3AED',
    fontWeight: '500',
  },
  title: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 22,
    marginBottom: 12,
  },
  infoContainer: {
    gap: 8,
    paddingTop: 4,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoIcon: {
    marginRight: 8,
    width: 16,
  },
  infoText: {
    fontSize: rf(13),
    color: '#475569',
    flex: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 10,
    gap: 4,
  },
  viewDetailText: {
    fontSize: rf(12),
    fontWeight: '600',
    color: '#AD171C',
  },
});
