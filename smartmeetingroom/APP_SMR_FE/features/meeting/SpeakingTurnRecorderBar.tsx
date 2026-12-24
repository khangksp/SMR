import { Ionicons } from '@expo/vector-icons';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import { useInCall } from './callStore';
import { useMeetingDetailContext } from './MeetingContext';
import { useSpeakingTurnRecorder } from './useSpeakingTurnRecorder';
import { rf } from '@/utils/responsive';

/**
 * Dải báo ghi âm lượt phát biểu, đặt ở cấp màn hình cuộc họp: ở THẺ NÀO cũng ghi, vì người nói có thể đang mở thẻ
 * Tài liệu để đọc. Máy TỰ bật ghi (không hỏi xác nhận, để không mất nửa đầu câu nói) nên bắt buộc phải nói rõ là
 * đang ghi. Không ghi thì không hiện gì.
 */
export function SpeakingTurnRecorderBar() {
  const { meetingId, meeting, mySpeakingRequest, loadMeetingData } = useMeetingDetailContext();
  const inCall = useInCall(meetingId);
  const { phase, message, seconds, retry } = useSpeakingTurnRecorder({
    meetingId,
    mySpeakingRequest,
    // đang nghe họp trực tuyến: trang nhúng tự ghi lượt phát biểu bằng chính micro đang nói (không giành micro)
    enabled: meeting?.trang_thai === 'DANG_DIEN_RA' && !inCall,
    onUploaded: () => loadMeetingData(false),
  });

  // Rời màn hình là tắt micro và bỏ đoạn đang ghi (xem useSpeakingTurnRecorder) → phải hỏi trước
  const navigation = useNavigation();
  usePreventRemove(phase === 'recording', ({ data }) => {
    Alert.alert('Đang ghi âm lượt phát biểu', 'Rời màn hình này thì phần đang nói không được lưu.', [
      { text: 'Ở lại', style: 'cancel' },
      { text: 'Rời đi', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  if (phase === 'idle') return null;

  const tone =
    phase === 'error'
      ? { bg: '#FEF2F2', border: '#FECACA', fg: '#B91C1C', icon: 'alert-circle' as const }
      : phase === 'uploading'
        ? { bg: '#EFF6FF', border: '#BFDBFE', fg: '#1D4ED8', icon: 'cloud-upload' as const }
        : { bg: '#FEF2F2', border: '#FECACA', fg: '#DC2626', icon: 'radio-button-on' as const };

  const label =
    phase === 'error'
      ? message || 'Không ghi âm được lượt phát biểu.'
      : phase === 'uploading'
        ? 'Đang gửi bản ghi lượt phát biểu…'
        : `Đang ghi âm lượt phát biểu của bạn · ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(
            seconds % 60,
          ).padStart(2, '0')}`;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 10,
        backgroundColor: tone.bg,
        borderWidth: 1,
        borderColor: tone.border,
      }}
    >
      <Ionicons name={tone.icon} size={15} color={tone.fg} />
      <Text style={{ flex: 1, fontSize: rf(12), color: tone.fg, fontWeight: '600' }}>{label}</Text>
      {retry && (
        <TouchableOpacity onPress={retry} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: rf(12), color: tone.fg, fontWeight: '700', textDecorationLine: 'underline' }}>Gửi lại</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
