import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { rf } from '@/utils/responsive';

/** Lý do hay gặp — chạm một cái là xong, vẫn sửa lại được trong ô bên dưới. */
const GOI_Y = ['Trùng lịch họp khác', 'Đi công tác', 'Nghỉ phép', 'Bận việc đột xuất'];

interface DeclineInviteModalProps {
  visible: boolean;
  /** Lý do đã khai trước đó — để sẵn trong ô cho khỏi gõ lại. */
  initialReason?: string | null;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (lyDo: string) => void;
}

/**
 * Khai báo vắng mặt — từ chối lời mời thì phải nêu lý do.
 * Hỏi ngay tại đây thay vì để BE trả lỗi, khỏi phải bấm hai lần mới biết là cần lý do.
 */
export function DeclineInviteModal({
  visible,
  initialReason,
  submitting,
  onClose,
  onSubmit,
}: DeclineInviteModalProps) {
  const [lyDo, setLyDo] = useState('');

  useEffect(() => {
    if (visible) setLyDo(initialReason ?? '');
  }, [visible, initialReason]);

  const trimmed = lyDo.trim();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* ScrollView + keyboardShouldPersistTaps: bàn phím đang mở thì chạm gợi ý vẫn ăn ngay,
          không phải chạm lần đầu chỉ để đóng bàn phím. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: 'rgba(15,23,42,0.45)' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
      >
        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Ionicons name="calendar-outline" size={18} color="#DC2626" />
            <Text style={{ fontSize: rf(16), fontWeight: '700', color: '#0F172A' }}>
              Khai báo vắng mặt
            </Text>
          </View>
          <Text style={{ fontSize: rf(12), color: '#64748B', marginBottom: 12 }}>
            Lý do sẽ hiện trong danh sách vắng mặt để Chủ trì và Thư ký nắm được.
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {GOI_Y.map((g) => (
              <TouchableOpacity
                key={g}
                onPress={() => setLyDo(g)}
                style={{
                  paddingVertical: 5,
                  paddingHorizontal: 11,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: trimmed === g ? '#DC2626' : '#E2E8F0',
                  backgroundColor: trimmed === g ? '#FEF2F2' : '#fff',
                }}
              >
                <Text style={{ fontSize: rf(12), color: trimmed === g ? '#DC2626' : '#475569' }}>
                  {g}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            autoFocus
            multiline
            maxLength={500}
            value={lyDo}
            onChangeText={setLyDo}
            placeholder="Nhập lý do vắng mặt…"
            placeholderTextColor="#94A3B8"
            style={{
              minHeight: 80,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 10,
              padding: 10,
              fontSize: rf(13),
              color: '#0F172A',
              textAlignVertical: 'top',
            }}
          />

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
            <TouchableOpacity onPress={onClose} style={{ paddingVertical: 9, paddingHorizontal: 14 }}>
              <Text style={{ fontSize: rf(13), color: '#475569', fontWeight: '600' }}>Huỷ</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={!trimmed || submitting}
              onPress={() => onSubmit(trimmed)}
              style={{
                paddingVertical: 9,
                paddingHorizontal: 18,
                borderRadius: 10,
                backgroundColor: !trimmed || submitting ? '#FCA5A5' : '#DC2626',
              }}
            >
              <Text style={{ fontSize: rf(13), color: '#fff', fontWeight: '700' }}>
                {submitting ? 'Đang gửi…' : 'Gửi'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}
