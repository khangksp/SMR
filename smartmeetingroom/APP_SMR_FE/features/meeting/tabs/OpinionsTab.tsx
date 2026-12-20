import React from 'react';
import { formatMeetingDateTime } from '@/utils/date';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

/** Tab OPINIONS — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function OpinionsTab() {
  const ctx = useMeetingDetailContext();
  const {
    documents,
    opinions,
    setIsAddOpinionModalVisible,
    setNewOpinionContent,
    setSelectedOpinionDocId,
    triggerHaptic,
  } = ctx;

  return (
    <View style={styles.tabSection}>
      <View style={styles.notesHeaderBar}>
        <View style={styles.notesHeaderLeft}>
          <Ionicons name="chatbubble-ellipses-outline" size={17} color="#AD171C" />
          <Text style={styles.notesHeaderTitle}>Ý kiến thảo luận ({opinions.length})</Text>
        </View>

        <TouchableOpacity
          style={[styles.btnAddMeetingNoteBtn, { backgroundColor: '#AD171C' }]}
          onPress={() => {
            triggerHaptic('light');
            setNewOpinionContent('');
            setSelectedOpinionDocId(null);
            setIsAddOpinionModalVisible(true);
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.btnAddMeetingNoteBtnText}>Gửi ý kiến</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.privacyNoticeStrip, { backgroundColor: '#FEF5F5', borderColor: '#F5C6C8' }]}>
        <Ionicons name="megaphone-outline" size={15} color="#AD171C" />
        <Text style={[styles.privacyNoticeText, { color: '#8E1216' }]}>
          Ý kiến đóng góp công khai — Tất cả đại biểu trong cuộc họp đều có thể xem.
        </Text>
      </View>

      {opinions.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="chatbubble-ellipses-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có ý kiến thảo luận nào được gửi.</Text>
          <Text style={styles.emptyTabSubtext}>
            Bạn có thể bấm &quot;Gửi ý kiến&quot; để đóng góp ý kiến chung hoặc gắn với tài liệu cuộc họp.
          </Text>
        </View>
      ) : (
        opinions.map((op) => {
          const attachedDoc = documents.find((d) => d.id === op.document_id);
          return (
            <View key={op.id} style={styles.opinionCard}>
              <View style={styles.opinionHeader}>
                <View style={styles.opinionUserInfo}>
                  <View style={styles.opinionAvatar}>
                    <Text style={styles.opinionAvatarText}>
                      {op.user?.ho_va_ten ? op.user.ho_va_ten.charAt(0).toUpperCase() : 'U'}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.opinionUserName} numberOfLines={2}>
                      {op.user?.ho_va_ten || 'Đại biểu'}
                    </Text>
                    <Text style={styles.opinionUserUnit} numberOfLines={2}>
                      {op.user?.don_vi?.ten_don_vi ? `${op.user.don_vi?.ten_don_vi} • ` : ''}
                      {op.created_at ? formatMeetingDateTime(op.created_at) : ''}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Tài liệu đính kèm nằm dòng riêng: tên file dài (vd "[Hop chuyen mon vien]...") để chung hàng
                  với tên người gửi thì tràn ra ngoài thẻ */}
              {attachedDoc && (
                <View style={styles.opinionDocBadge}>
                  <Ionicons name="document-text-outline" size={11} color="#AD171C" />
                  <Text style={styles.opinionDocBadgeText} numberOfLines={2}>
                    {attachedDoc.tieu_de}
                  </Text>
                </View>
              )}

              <Text style={styles.opinionContentText}>{op.noi_dung}</Text>
            </View>
          );
        })
      )}
    </View>
  );
}
