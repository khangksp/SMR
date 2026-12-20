import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Image, Modal, Text, TouchableOpacity, View } from 'react-native';

import { getMyPass } from '@/services/attendanceService';
import { rf } from '@/utils/responsive';

interface Props {
  visible: boolean;
  meetingId: number;
  onClose: () => void;
}

/**
 * Thẻ điểm danh của chính mình — cùng mã QR gửi kèm thư mời. Lỡ xoá thư thì mở ở đây, đưa Thư ký quét.
 * BE trả sẵn ảnh PNG nên app không cần thư viện vẽ QR (khỏi build lại bản cài).
 */
export function MyPassModal({ visible, meetingId, onClose }: Props) {
  const [png, setPng] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setPng(null);
    setError(null);
    getMyPass(meetingId)
      .then((d) => alive && setPng(d.png_base64))
      .catch((e: any) => alive && setError(e?.message || 'Không tải được thẻ điểm danh.'));
    return () => {
      alive = false;
    };
  }, [visible, meetingId]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(15,23,42,0.55)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 360,
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            padding: 20,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: rf(16), fontWeight: '800', color: '#0F172A' }}>Thẻ điểm danh</Text>
          <Text style={{ fontSize: rf(12.5), color: '#64748B', textAlign: 'center', marginTop: 6, lineHeight: 18 }}>
            Đến phòng họp, đưa mã này cho Thư ký (hoặc người hỗ trợ) quét để điểm danh có mặt.
          </Text>

          <View style={{ width: 240, height: 240, marginTop: 14, alignItems: 'center', justifyContent: 'center' }}>
            {png ? (
              <Image source={{ uri: `data:image/png;base64,${png}` }} style={{ width: 240, height: 240 }} />
            ) : error ? (
              <Text style={{ color: '#DC2626', fontSize: rf(13), textAlign: 'center' }}>{error}</Text>
            ) : (
              <ActivityIndicator color="#AD171C" />
            )}
          </View>

          <Text style={{ fontSize: rf(11.5), color: '#94A3B8', textAlign: 'center', marginTop: 10 }}>
            Mã là của riêng bạn — không chuyển cho người khác.
          </Text>

          <TouchableOpacity
            onPress={onClose}
            style={{
              marginTop: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingVertical: 10,
              paddingHorizontal: 22,
              borderRadius: 10,
              backgroundColor: '#F1F5F9',
            }}
          >
            <Ionicons name="close" size={16} color="#334155" />
            <Text style={{ fontSize: rf(13.5), fontWeight: '700', color: '#334155' }}>Đóng</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
