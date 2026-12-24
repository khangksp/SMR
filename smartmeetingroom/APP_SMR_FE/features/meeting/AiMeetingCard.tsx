import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { createAiMinutesDraft, getAiStatus, getAiTranscript } from '@/services/aiMeetingService';
import type { AiMeetingStatus } from '@/types';
import { rf } from '@/utils/responsive';

interface Props {
  meetingId: number;
  isSecretary: boolean;
  /** Bản ghi đổi trạng thái STT → tab gọi lại để con số "đã có chữ" khớp danh sách. */
  reloadToken?: number;
  triggerHaptic: (t: 'light' | 'medium' | 'success' | 'error') => void;
}

/**
 * Thẻ "AI Meeting" trong tab Ghi âm: cho biết bản ghi của cuộc họp đã được AI Meeting chuyển thành
 * chữ tới đâu, xem transcript cả phiên, và (Thư ký) tạo dự thảo biên bản từ AI. Bản thân việc gửi
 * STT là tự động khi tải/ghi âm — thẻ này chỉ hiển thị và cung cấp 2 thao tác trên.
 */
export function AiMeetingCard({ meetingId, isSecretary, reloadToken, triggerHaptic }: Props) {
  const [status, setStatus] = useState<AiMeetingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'transcript' | 'draft' | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await getAiStatus(meetingId));
    } catch (e: any) {
      console.warn('[AI Meeting] Lỗi tải trạng thái:', e?.message);
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load, reloadToken]);

  const showTranscript = async () => {
    setBusy('transcript');
    try {
      const text = await getAiTranscript(meetingId);
      setTranscript(text || 'AI Meeting chưa có nội dung cho cuộc họp này.');
      triggerHaptic('light');
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Không lấy được transcript', e?.message || 'Vui lòng thử lại.');
    } finally {
      setBusy(null);
    }
  };

  const makeDraft = () => {
    Alert.alert(
      'Tạo dự thảo biên bản từ AI?',
      'Hệ thống lấy transcript đã hiệu đính và biên bản .docx do AI Meeting sinh, đổ vào dự thảo biên bản ' +
        '(ghi đè nội dung dự thảo hiện tại). Bạn vẫn sửa lại được trước khi gửi Chủ trì duyệt. Cuộc họp ngắn mất khoảng một phút, họp dài có thể vài phút.',
      [
        { text: 'Huỷ', style: 'cancel' },
        {
          text: 'Tạo dự thảo',
          onPress: async () => {
            setBusy('draft');
            try {
              const res = await createAiMinutesDraft(meetingId);
              triggerHaptic('success');
              Alert.alert(
                'Đã tạo dự thảo biên bản',
                res?.ai_docx_error
                  ? `Đã đổ transcript vào dự thảo, nhưng không lấy được file .docx: ${res.ai_docx_error}`
                  : 'Transcript và file .docx đã được đưa vào tab Biên bản. Kiểm tra rồi gửi Chủ trì duyệt.',
              );
            } catch (e: any) {
              triggerHaptic('error');
              Alert.alert('Không tạo được dự thảo', e?.message || 'Vui lòng thử lại.');
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <View style={s.card}>
        <ActivityIndicator size="small" color="#AD171C" />
      </View>
    );
  }
  if (!status?.enabled) return null; // tích hợp tắt → ẩn hẳn, tab Ghi âm vẫn dùng bình thường

  const counts = status.recording_counts || {};
  const done = counts.HOAN_THANH ?? 0;
  const pending = (counts.CHO_XU_LY ?? 0) + (counts.DANG_XU_LY ?? 0);
  const failed = counts.LOI ?? 0;
  const stt = status.stt_meeting;

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={s.iconBox}>
          <Ionicons name="sparkles" size={16} color="#AD171C" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>AI Meeting</Text>
          <Text style={s.sub}>
            {status.stt_error
              ? 'Không kết nối được máy chủ AI'
              : stt
                ? `${stt.so_luot_noi} lượt nói · ${stt.nguoi_noi.length} người`
                : 'Chưa có lượt nói nào được gửi'}
          </Text>
        </View>
        <Text style={s.code}>{status.ai_meeting_id}</Text>
      </View>

      <View style={s.chips}>
        <Chip icon="checkmark-circle" color="#059669" bg="#ECFDF5" label={`${done} đã có chữ`} />
        {pending > 0 && <Chip icon="time" color="#B45309" bg="#FFFBEB" label={`${pending} đang xử lý`} />}
        {failed > 0 && <Chip icon="alert-circle" color="#B91C1C" bg="#FEF2F2" label={`${failed} lỗi`} />}
      </View>

      {status.stt_error ? <Text style={s.err}>{status.stt_error}</Text> : null}

      <View style={s.actions}>
        <TouchableOpacity style={s.btnGhost} onPress={showTranscript} disabled={busy !== null} activeOpacity={0.8}>
          {busy === 'transcript' ? (
            <ActivityIndicator size="small" color="#334155" />
          ) : (
            <Ionicons name="document-text-outline" size={16} color="#334155" />
          )}
          <Text style={s.btnGhostText}>Xem transcript</Text>
        </TouchableOpacity>
        {isSecretary && (
          <TouchableOpacity style={s.btnPrimary} onPress={makeDraft} disabled={busy !== null} activeOpacity={0.8}>
            {busy === 'draft' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="create-outline" size={16} color="#FFFFFF" />
            )}
            <Text style={s.btnPrimaryText}>Biên bản từ AI</Text>
          </TouchableOpacity>
        )}
      </View>

      <Modal visible={transcript !== null} animationType="slide" onRequestClose={() => setTranscript(null)}>
        <View style={s.modal}>
          <View style={s.modalHead}>
            <Text style={s.modalTitle}>Transcript cuộc họp</Text>
            <TouchableOpacity onPress={() => setTranscript(null)} hitSlop={10}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            <Text style={s.modalText} selectable>
              {transcript}
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Chip({ icon, color, bg, label }: { icon: any; color: string; bg: string; label: string }) {
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={12} color={color} />
      <Text style={[s.chipText, { color }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FDECEC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: rf(12), color: '#64748B', marginTop: 2 },
  code: { fontSize: rf(11), color: '#94A3B8', fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  chipText: { fontSize: rf(11), fontWeight: '700' },
  err: { fontSize: rf(12), color: '#B91C1C', marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btnGhost: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  btnGhostText: { color: '#0F172A', fontWeight: '700', fontSize: rf(13) },
  btnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#AD171C',
  },
  btnPrimaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(13) },
  modal: { flex: 1, backgroundColor: '#FFFFFF', paddingTop: Platform.OS === 'android' ? 24 : 54 },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: rf(16), fontWeight: '700', color: '#0F172A' },
  modalText: { fontSize: rf(14), lineHeight: 22, color: '#1F2937' },
});
