import React from 'react';
import { formatMeetingDateTime } from '@/utils/date';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

/** Tab NOTES — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function NotesTab() {
  const ctx = useMeetingDetailContext();
  const {
    documents,
    meetingNotes,
    setIsAddNoteModalVisible,
    setNewNoteContent,
    setSelectedNoteDocId,
    triggerHaptic,
    handleDeleteGeneralNote,
  } = ctx;

  return (
    <View style={styles.tabSection}>
      <View style={styles.notesHeaderBar}>
        <View style={styles.notesHeaderLeft}>
          <Ionicons name="lock-closed" size={15} color="#D97706" />
          <Text style={styles.notesHeaderTitle}>Ghi chú cá nhân ({meetingNotes.length})</Text>
        </View>

        <TouchableOpacity
          style={styles.btnAddMeetingNoteBtn}
          onPress={() => {
            triggerHaptic('light');
            setNewNoteContent('');
            setSelectedNoteDocId(null);
            setIsAddNoteModalVisible(true);
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.btnAddMeetingNoteBtnText}>Tạo ghi chú</Text>
        </TouchableOpacity>
      </View>

      {meetingNotes.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="bookmark-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Bạn chưa có ghi chú nào cho cuộc họp này.</Text>
          <Text style={styles.emptyTabSubtext}>
            Ghi chú được lưu riêng tư cho tài khoản của bạn trên cả Web và Điện thoại.
          </Text>
        </View>
      ) : (
        meetingNotes.map((n) => {
          const attachedDoc = documents.find((d) => d.id === n.document_id);
          return (
            <View key={n.id} style={styles.meetingNoteCard}>
              <View style={styles.meetingNoteTop}>
                {attachedDoc ? (
                  <View style={styles.noteDocRefBadge}>
                    <Ionicons name="document-text-outline" size={11} color="#AD171C" />
                    <Text style={styles.noteDocRefBadgeText} numberOfLines={1}>
                      {attachedDoc.tieu_de} {n.page_number ? `(Trang ${n.page_number})` : ''}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.noteGeneralBadge}>
                    <Text style={styles.noteGeneralBadgeText}>Ghi chú chung</Text>
                  </View>
                )}

                <TouchableOpacity
                  onPress={() => handleDeleteGeneralNote(n.id)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="trash-outline" size={16} color="#EF4444" />
                </TouchableOpacity>
              </View>

              <Text style={styles.meetingNoteBody}>{n.noi_dung}</Text>

              {n.created_at && (
                <Text style={styles.meetingNoteTime}>{formatMeetingDateTime(n.created_at)}</Text>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}
