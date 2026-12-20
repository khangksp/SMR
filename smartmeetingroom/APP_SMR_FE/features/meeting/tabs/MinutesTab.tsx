import React, { useEffect, useState } from 'react';
import { formatMeetingDateTime } from '@/utils/date';
import { getMinutesStatusBadge } from '@/utils/minutes';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Text, TouchableOpacity, View } from 'react-native';

import { MinutesDocument } from '@/components/minutes/MinutesDocument';
import { getMinutesFull } from '@/services/minutesService';
import { MinutesDocument as Doc } from '@/types';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

/** Tab MINUTES — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function MinutesTab() {
  const ctx = useMeetingDetailContext();
  const router = useRouter();
  const [doc, setDoc] = useState<Doc | null>(null);
  const {
    meetingId,
    minutes,
    isActionLoading,
    isChair,
    isSecretary,
    handleCreateMinutes,
    handleOpenEditMinutesModal,
    handleSubmitMinutesToChair,
    handleChairReviewMinutes,
  } = ctx;

  // Biên bản soạn trên web: lấy toàn văn (Chủ trì, Thư ký luôn xem được; người khác khi đã công bố)
  useEffect(() => {
    if (!minutes?.has_blocks) {
      setDoc(null);
      return;
    }
    let alive = true;
    getMinutesFull(meetingId)
      .then((r) => alive && setDoc(r.document ?? null))
      .catch(() => alive && setDoc(null));
    return () => {
      alive = false;
    };
  }, [meetingId, minutes?.has_blocks, minutes?.trang_thai, minutes?.updated_at]);
  const webMinutes = Boolean(minutes?.has_blocks);

  return (
    <View style={styles.tabSection}>
      {minutes === null ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="newspaper-outline" size={48} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Cuộc họp này chưa có biên bản.</Text>
          {isSecretary ? (
            <TouchableOpacity
              style={styles.btnCreateMinutes}
              onPress={handleCreateMinutes}
              disabled={isActionLoading}
              activeOpacity={0.8}
            >
              <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.btnCreateMinutesText}>Khởi tạo dự thảo biên bản</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.emptyTabSubtext}>
              Thư ký cuộc họp sẽ soạn và nộp biên bản sau khi cuộc họp kết thúc.
            </Text>
          )}
        </View>
      ) : (
        <View style={styles.minutesContainer}>
          {/* Header Thẻ Biên Bản */}
          <View style={styles.minutesHeaderCard}>
            <View style={styles.minutesStatusRow}>
              {(() => {
                const mBadge = getMinutesStatusBadge(minutes.trang_thai);
                return (
                  <View
                    style={[
                      styles.minutesBadge,
                      { backgroundColor: mBadge.bgColor, borderColor: mBadge.borderColor },
                    ]}
                  >
                    <Ionicons name={mBadge.iconName as any} size={14} color={mBadge.color} />
                    <Text style={[styles.minutesBadgeText, { color: mBadge.color }]}>{mBadge.label}</Text>
                  </View>
                );
              })()}
              {minutes.updated_at && (
                <Text style={styles.minutesTimeText}>{formatMeetingDateTime(minutes.updated_at)}</Text>
              )}
            </View>

            {/* Nút thao tác của Thư ký (khi DU_THAO) */}
            {isSecretary && minutes.trang_thai === 'DU_THAO' && (
              <View style={styles.minutesActionRow}>
                {!webMinutes && (
                  <TouchableOpacity
                    style={styles.btnEditMinutes}
                    onPress={handleOpenEditMinutesModal}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="create-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.btnEditMinutesText}>Chỉnh sửa</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.btnSubmitMinutes}
                  onPress={handleSubmitMinutesToChair}
                  activeOpacity={0.8}
                >
                  <Ionicons name="send-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.btnSubmitMinutesText}>Nộp duyệt</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Nút thao tác của Chủ trì (khi CHO_DUYET) */}
            {isChair && minutes.trang_thai === 'CHO_DUYET' && (
              <View style={styles.chairMinutesReviewRow}>
                <TouchableOpacity
                  style={[styles.btnChairReviewMin, { backgroundColor: '#059669', flex: 1 }]}
                  onPress={() => handleChairReviewMinutes(true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark-done-circle-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.btnChairReviewMinText}>Phê duyệt</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.btnChairReviewMin, { backgroundColor: '#DC2626' }]}
                  onPress={() => handleChairReviewMinutes(false)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="close-circle-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.btnChairReviewMinText}>Yêu cầu sửa</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Thông báo chính thức khi Biên bản đã được duyệt */}
            {minutes.trang_thai === 'DA_DUYET' && (
              <View style={styles.minutesApprovedNotice}>
                <Ionicons name="checkmark-circle" size={18} color="#059669" />
                <Text style={styles.minutesApprovedNoticeText}>
                  Biên bản cuộc họp đã được Chủ trì phê duyệt và ban hành chính thức.
                </Text>
              </View>
            )}
          </View>

          {webMinutes && (
            doc?.blocks ? (
              <>
                {(isChair || isSecretary) && doc.ghi_chu_chua_xu_ly > 0 && (
                  <View style={[styles.minutesSectionCard, { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' }]}>
                    <Text style={{ color: '#92400E' }}>
                      Còn {doc.ghi_chu_chua_xu_ly} ghi chú của Chủ trì chưa sửa. Xem và sửa trên trang Soạn biên bản (web).
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  style={[styles.minutesSectionCard, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}
                  onPress={() => router.push({ pathname: '/minutes/[id]', params: { id: String(meetingId) } })}
                  activeOpacity={0.8}
                >
                  <Ionicons name="expand-outline" size={18} color="#AD171C" />
                  <Text style={[styles.minutesSectionTitle, { flex: 1 }]}>Mở toàn màn hình</Text>
                  <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                </TouchableOpacity>
                <MinutesDocument doc={doc} />
              </>
            ) : (
              <View style={styles.minutesSectionCard}>
                <Text style={styles.minutesSectionContent}>
                  {minutes.trang_thai === 'DA_DUYET'
                    ? 'Đang tải biên bản…'
                    : 'Thư ký đang soạn biên bản trên web. Khi Chủ trì duyệt, toàn văn biên bản sẽ hiện ở đây.'}
                </Text>
              </View>
            )
          )}

          {!webMinutes && (
          <>
          {/* Phần 1: Diễn biến / Nội dung chính */}
          <View style={styles.minutesSectionCard}>
            <View style={styles.minutesSectionTitleRow}>
              <Ionicons name="reader-outline" size={17} color="#AD171C" />
              <Text style={styles.minutesSectionTitle}>1. Diễn biến & Nội dung chính</Text>
            </View>
            <Text style={styles.minutesSectionContent}>
              {minutes.noi_dung_chinh || 'Chưa có nội dung diễn biến ghi nhận.'}
            </Text>
          </View>

          {/* Phần 2: Ý kiến thảo luận đóng góp */}
          <View style={styles.minutesSectionCard}>
            <View style={styles.minutesSectionTitleRow}>
              <Ionicons name="chatbubbles-outline" size={17} color="#7C3AED" />
              <Text style={styles.minutesSectionTitle}>2. Ý kiến thảo luận & Góp ý</Text>
            </View>
            <Text style={styles.minutesSectionContent}>
              {minutes.y_kien_thao_luan || 'Chưa có ý kiến thảo luận ghi nhận.'}
            </Text>
          </View>

          {/* Phần 3: Kết luận của Chủ trì cuộc họp */}
          <View style={[styles.minutesSectionCard, { borderColor: '#A7F3D0', backgroundColor: '#F0FDF4' }]}>
            <View style={styles.minutesSectionTitleRow}>
              <Ionicons name="ribbon-outline" size={17} color="#059669" />
              <Text style={[styles.minutesSectionTitle, { color: '#065F46' }]}>3. Kết luận của Chủ trì</Text>
            </View>
            <Text style={[styles.minutesSectionContent, { color: '#064E3B' }]}>
              {minutes.ket_luan_chu_tri || 'Chưa có kết luận chính thức.'}
            </Text>
          </View>
          </>
          )}
        </View>
      )}
    </View>
  );
}
