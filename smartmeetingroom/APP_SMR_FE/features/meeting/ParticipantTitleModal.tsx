import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { setParticipantTitle } from '@/services/participantService';
import type { MeetingParticipant } from '@/types';

import { styles } from './styles';

const MAX = 150; // khớp TITLE_MAX ở BE

const SUGGESTIONS = ['Đại diện', 'Trưởng phòng', 'Phó Trưởng phòng', 'Chuyên viên', 'Khách mời'];

interface Props {
  meetingId: number;
  participant: MeetingParticipant | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Đặt chức danh của một người TRONG cuộc họp này (in ở giấy mời, biên bản, danh sách điểm danh). */
export function ParticipantTitleModal({ meetingId, participant, onClose, onSaved }: Props) {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(participant?.chuc_danh ?? '');
  }, [participant]);

  const save = async (next: string) => {
    if (!participant) return;
    setSaving(true);
    try {
      await setParticipantTitle(meetingId, participant.id, next.trim());
      onSaved();
      onClose();
    } catch (e: any) {
      Alert.alert('Không lưu được chức danh', e.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!participant} transparent animationType="fade" onRequestClose={onClose}>
      {/* ScrollView + keyboardShouldPersistTaps (như DeclineInviteModal): bàn phím đang mở thì chạm gợi ý / Lưu
          ăn ngay, và nội dung cuộn lên được khi bàn phím che nửa dưới màn hình. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.6)' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}
      >
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.modalTitle}>Chức danh trong cuộc họp</Text>
              <Text style={styles.modalSubtitle} numberOfLines={1}>
                {participant?.user?.ho_va_ten}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.modalSingleInput}
            placeholder="VD: Đại diện Phòng Đào tạo"
            placeholderTextColor="#94A3B8"
            value={value}
            maxLength={MAX}
            onChangeText={setValue}
          />
          <View style={[styles.seatChipWrap, { marginBottom: 4 }]}>
            {SUGGESTIONS.map((sg) => (
              <TouchableOpacity
                key={sg}
                style={styles.seatChip}
                onPress={() => setValue(sg === 'Đại diện' ? 'Đại diện ' : sg)}
              >
                <Text style={styles.seatChipText}>{sg}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[styles.delegateUnit, { marginTop: 4 }]}>
            In ở giấy mời, biên bản và danh sách điểm danh. Để trống để xoá.
          </Text>
          <View style={styles.modalBtnRow}>
            <TouchableOpacity style={styles.btnModalCancel} onPress={onClose}>
              <Text style={styles.btnModalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.btnModalSubmit} onPress={() => save(value)} disabled={saving}>
              {saving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.btnModalSubmitText}>Lưu</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}
