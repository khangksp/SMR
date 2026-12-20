import React from 'react';
import { getSpeakingStatusBadge, isSpeakingNow } from '@/utils/speaking';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { MediaStateCard } from '../MediaStateCard';
import { useMeetingDetailContext } from '../MeetingContext';
import { useSpeakingTurnRecorder } from '../useSpeakingTurnRecorder';
import { useInCall } from '../callStore';
import { styles } from '../styles';
import { rf } from '@/utils/responsive';

/** Tab SPEAKING — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function SpeakingTab() {
  const ctx = useMeetingDetailContext();
  const {
    speakingRequests,
    isActionLoading,
    isChair,
    isSecretary,
    mySpeakingRequest,
    handleRegisterSpeaking,
    handleCancelSpeaking,
    handleDecideSpeaking,
    handleMarkSpoken,
    meetingId,
    meeting,
    loadMeetingData,
  } = ctx;

  const inCall = useInCall(meetingId);
  const isModerator = isChair || isSecretary; // duyệt và kết thúc lượt: Chủ trì hoặc Thư ký
  // Chủ trì cho phát biểu → máy tự bật ghi âm đoạn đó và tải lên kèm id lượt, hết lượt thì tự dừng.
  const turnRecorder = useSpeakingTurnRecorder({
    meetingId,
    mySpeakingRequest,
    // đang nghe họp trực tuyến: trang nhúng tự ghi lượt phát biểu bằng chính micro đang nói (không giành micro)
    enabled: meeting?.trang_thai === 'DANG_DIEN_RA' && !inCall,
    onUploaded: () => loadMeetingData(false),
  });

  return (
    <View style={styles.tabSection}>
      <MediaStateCard />
      <View style={styles.speakingActionCard}>
        <View style={styles.speakingActionHeader}>
          <Ionicons name="mic-circle" size={32} color="#AD171C" />
          <View style={{ flex: 1 }}>
            <Text style={styles.speakingActionTitle}>Đăng ký phát biểu</Text>
            <Text style={styles.speakingActionDesc}>
              {mySpeakingRequest
                ? mySpeakingRequest.trang_thai === 'DA_CHAP_NHAN'
                  ? isSpeakingNow(mySpeakingRequest)
                    ? 'Tới lượt bạn phát biểu. Mic đã mở khoá.'
                    : 'Bạn đã được đồng ý phát biểu, đợi tới lượt.'
                  : 'Bạn đang trong hàng chờ duyệt phát biểu...'
                : 'Được Chủ trì hoặc Thư ký đồng ý và tới lượt thì mic mới mở.'}
            </Text>
          </View>
        </View>

        {mySpeakingRequest ? (
          mySpeakingRequest.trang_thai === 'DANG_CHO' ? (
            <TouchableOpacity
              style={styles.btnCancelSpeaking}
              onPress={() => handleCancelSpeaking(mySpeakingRequest.id)}
              disabled={isActionLoading}
            >
              <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
              <Text style={styles.btnCancelSpeakingText}>Hủy yêu cầu phát biểu</Text>
            </TouchableOpacity>
          ) : (
            isSpeakingNow(mySpeakingRequest) ? (
              <>
                <View style={styles.speakingActiveBadge}>
                  <Ionicons name="mic" size={16} color="#059669" />
                  <Text style={styles.speakingActiveBadgeText}>Đang đến lượt bạn phát biểu</Text>
                </View>
                <TurnRecordingNotice recorder={turnRecorder} />
                <TouchableOpacity
                  style={[styles.btnRegisterSpeaking, { marginTop: 10 }]}
                  onPress={() => handleMarkSpoken(mySpeakingRequest.id)}
                  disabled={isActionLoading}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.btnRegisterSpeakingText}>Nói xong, nhường lượt</Text>
                </TouchableOpacity>
              </>
            ) : (
              // Duyệt nhiều người: nói theo thứ tự duyệt — người duyệt sau phải đợi
              <>
                <View style={[styles.speakingActiveBadge, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                  <Ionicons name="hourglass-outline" size={16} color="#1D4ED8" />
                  <Text style={[styles.speakingActiveBadgeText, { color: '#1D4ED8', flex: 1 }]}>
                    {mySpeakingRequest.luot === 2 ? 'Sắp tới lượt bạn. ' : ''}Bạn nói sau{' '}
                    {mySpeakingRequest.cho_nguoi ?? 'người đang phát biểu'}
                    {mySpeakingRequest.luot ? ` (lượt ${mySpeakingRequest.luot})` : ''}. Đợi người đó nói xong, tới lượt
                    máy tự bật ghi âm.
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.btnCancelSpeaking, { marginTop: 10 }]}
                  onPress={() => handleCancelSpeaking(mySpeakingRequest.id)}
                  disabled={isActionLoading}
                >
                  <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                  <Text style={styles.btnCancelSpeakingText}>Rút lượt phát biểu</Text>
                </TouchableOpacity>
              </>
            )
          )
        ) : (
          <TouchableOpacity
            style={styles.btnRegisterSpeaking}
            onPress={handleRegisterSpeaking}
            disabled={isActionLoading}
            activeOpacity={0.8}
          >
            <Ionicons name="hand-left-outline" size={18} color="#FFFFFF" />
            <Text style={styles.btnRegisterSpeakingText}>Đăng ký phát biểu</Text>
          </TouchableOpacity>
        )}
      </View>

      <Text style={styles.speakingQueueTitle}>Hàng chờ phát biểu ({speakingRequests.length})</Text>

      {speakingRequests.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="mic-off-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Hiện chưa có ai đăng ký phát biểu.</Text>
        </View>
      ) : (
        speakingRequests.map((req, idx) => {
          const waitingTurn = req.trang_thai === 'DA_CHAP_NHAN' && !isSpeakingNow(req);
          const spkBadge = waitingTurn
            ? {
                label: `Chờ lượt ${req.luot ?? ''}`.trim(),
                color: '#1D4ED8',
                bgColor: '#EFF6FF',
                borderColor: '#BFDBFE',
                iconName: 'hourglass-outline',
              }
            : getSpeakingStatusBadge(req.trang_thai);
          return (
            <View key={req.id} style={styles.speakingItemCard}>
              <View style={styles.speakingOrderBadge}>
                <Text style={styles.speakingOrderText}>{req.thu_tu || idx + 1}</Text>
              </View>

              <View style={styles.speakingItemInfo}>
                <View style={styles.speakingItemHeader}>
                  <Text style={styles.speakingItemName}>{req.user?.ho_va_ten || 'Thành viên'}</Text>
                  <View
                    style={[
                      styles.speakingStatusBadge,
                      { backgroundColor: spkBadge.bgColor, borderColor: spkBadge.borderColor },
                    ]}
                  >
                    <Ionicons
                      name={spkBadge.iconName as any}
                      size={11}
                      color={spkBadge.color}
                      style={{ marginRight: 3 }}
                    />
                    <Text style={[styles.speakingStatusText, { color: spkBadge.color }]}>
                      {spkBadge.label}
                    </Text>
                  </View>
                </View>
                {req.user?.don_vi?.ten_don_vi ? (
                  <Text style={styles.speakingItemUnit}>{req.user.don_vi?.ten_don_vi}</Text>
                ) : null}
                {waitingTurn && !!req.cho_nguoi && (
                  <Text style={[styles.speakingItemUnit, { color: '#1D4ED8' }]}>Đợi {req.cho_nguoi} nói xong</Text>
                )}

                {isModerator && (
                  <View style={styles.chairSpeakingActionRow}>
                    {req.trang_thai === 'DANG_CHO' && (
                      <>
                        <TouchableOpacity
                          style={[styles.btnChairSpk, { backgroundColor: '#059669', flex: 1 }]}
                          onPress={() => handleDecideSpeaking(req.id, true)}
                        >
                          <Ionicons name="checkmark-circle-outline" size={13} color="#FFFFFF" />
                          <Text style={styles.btnChairSpkText}>Duyệt phát biểu</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.btnChairSpk, { backgroundColor: '#DC2626' }]}
                          onPress={() => handleDecideSpeaking(req.id, false)}
                        >
                          <Ionicons name="close-circle-outline" size={13} color="#FFFFFF" />
                          <Text style={styles.btnChairSpkText}>Từ chối</Text>
                        </TouchableOpacity>
                      </>
                    )}

                    {isSpeakingNow(req) && (
                      <TouchableOpacity
                        style={[styles.btnChairSpk, { backgroundColor: '#AD171C', flex: 1 }]}
                        onPress={() => handleMarkSpoken(req.id)}
                      >
                        <Ionicons name="checkmark-done-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.btnChairSpkText}>Hoàn thành phát biểu</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

/**
 * Báo trạng thái ghi âm theo lượt. Vì máy TỰ bật ghi (không hỏi xác nhận, để không mất nửa đầu câu
 * nói), nên bắt buộc phải nói rõ trên màn hình là đang ghi — người dùng không được phép bị ghi âm
 * mà không biết.
 */
function TurnRecordingNotice({
  recorder,
}: {
  recorder: { phase: string; message: string | null; seconds: number };
}) {
  if (recorder.phase === 'idle') return null;

  const tone =
    recorder.phase === 'error'
      ? { bg: '#FEF2F2', border: '#FECACA', fg: '#B91C1C', icon: 'alert-circle' as const }
      : recorder.phase === 'uploading'
        ? { bg: '#EFF6FF', border: '#BFDBFE', fg: '#1D4ED8', icon: 'cloud-upload' as const }
        : { bg: '#FEF2F2', border: '#FECACA', fg: '#DC2626', icon: 'radio-button-on' as const };

  const label =
    recorder.phase === 'error'
      ? recorder.message || 'Không ghi âm được lượt phát biểu.'
      : recorder.phase === 'uploading'
        ? 'Đang gửi bản ghi lượt phát biểu…'
        : `Đang ghi âm lượt phát biểu của bạn · ${String(Math.floor(recorder.seconds / 60)).padStart(2, '0')}:${String(
            recorder.seconds % 60,
          ).padStart(2, '0')}`;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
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
    </View>
  );
}
