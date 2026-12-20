import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useSocketEvent } from '@/hooks/useSocketEvent';
import { retranscribe } from '@/services/aiMeetingService';
import { getRecordings, recordingFileEndpoint, uploadRecording } from '@/services/recordingService';
import type { MeetingRecording, TrangThaiSTT } from '@/types';
import { displayFilename, downloadProtectedFile, pickFile } from '@/utils/files';
import { formatTimeOnly } from '@/utils/date';

import { AiMeetingCard } from '../AiMeetingCard';
import { AudioRecorderCard } from '../AudioRecorderCard';
import { useMeetingDetailContext } from '../MeetingContext';
import { RecordingPlayerCard } from '../RecordingPlayerCard';
import { styles } from '../styles';
import { rf } from '@/utils/responsive';

/** Nhãn + màu cho trạng thái chuyển giọng nói thành văn bản của 1 bản ghi. */
const STT_UI: Record<TrangThaiSTT | 'CHUA_GUI', { label: string; color: string; bg: string; icon: any }> = {
  CHO_XU_LY: { label: 'Chờ AI xử lý', color: '#B45309', bg: '#FFFBEB', icon: 'time-outline' },
  DANG_XU_LY: { label: 'AI đang nghe…', color: '#1D4ED8', bg: '#EFF6FF', icon: 'sync-outline' },
  HOAN_THANH: { label: 'Đã có chữ', color: '#059669', bg: '#ECFDF5', icon: 'checkmark-circle-outline' },
  LOI: { label: 'Lỗi STT', color: '#B91C1C', bg: '#FEF2F2', icon: 'alert-circle-outline' },
  TAT: { label: 'Chưa gửi AI', color: '#64748B', bg: '#F1F5F9', icon: 'cloud-offline-outline' },
  CHUA_GUI: { label: 'Chưa gửi AI', color: '#64748B', bg: '#F1F5F9', icon: 'cloud-offline-outline' },
};

function fmtDuration(sec?: number | null) {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Tab GHI ÂM — Thư ký/Chủ trì ghi âm trực tiếp bằng micro điện thoại (AudioRecorderCard) hoặc tải
 * file ghi âm sẵn lên; mọi người nghe lại ngay trong app (tải về cache kèm JWT → RecordingPlayerCard
 * có thanh kéo + tua 10s). Chỉ 1 bản ghi phát tại 1 thời điểm.
 */
export function RecordingsTab() {
  const { meetingId, isSecretary, isChair, currentUser, triggerHaptic } = useMeetingDetailContext();
  const currentUserId = currentUser?.id;
  const [items, setItems] = useState<MeetingRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [active, setActive] = useState<{ id: number; uri: string } | null>(null);
  const [preparingId, setPreparingId] = useState<number | null>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);
  // Đổi mỗi lần BE báo bản ghi có trạng thái STT mới → thẻ AI Meeting tải lại con số cho khớp.
  const [sttVersion, setSttVersion] = useState(0);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const load = useCallback(async () => {
    try {
      const data = await getRecordings(meetingId);
      setItems(Array.isArray(data) ? data : []);
    } catch (e: any) {
      console.warn('[Recordings] Lỗi tải:', e.message);
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load]);

  // BE phát khi AI Meeting xử lý xong 1 bản ghi (services/aiMeeting.py) — không phải tự bấm làm mới.
  useSocketEvent<{ meeting_id: number }>('recording_updated', (data) => {
    if (data?.meeting_id !== meetingId) return;
    setSttVersion((v) => v + 1);
    load();
  });

  const handleResend = async (rec: MeetingRecording) => {
    setResendingId(rec.id);
    try {
      await retranscribe(meetingId, rec.id);
      triggerHaptic('light');
      await load();
      setSttVersion((v) => v + 1);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Không gửi lại được', e?.message || 'Vui lòng thử lại.');
    } finally {
      setResendingId(null);
    }
  };

  const open = async (rec: MeetingRecording) => {
    if (active?.id === rec.id) return;
    setActive(null);
    setPreparingId(rec.id);
    try {
      const uri = await downloadProtectedFile(
        recordingFileEndpoint(meetingId, rec.id),
        displayFilename(rec.file_path, 'ghi-am.m4a'),
      );
      setActive({ id: rec.id, uri });
      triggerHaptic('light');
    } catch (e: any) {
      Alert.alert('Không phát được', e?.message || 'Vui lòng thử lại.');
    } finally {
      setPreparingId(null);
    }
  };

  const handleUpload = async () => {
    let files;
    try {
      files = await pickFile({ type: 'audio/*' });
    } catch (e: any) {
      Alert.alert('Không chọn được file', e?.message || 'Vui lòng thử lại.');
      return;
    }
    if (!files?.[0]) return;
    setUploading(true);
    try {
      await uploadRecording(meetingId, files[0]);
      triggerHaptic('success');
      await load();
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Tải lên thất bại', e.message || 'Vui lòng thử lại.');
    } finally {
      setUploading(false);
    }
  };

  const canManage = isSecretary || isChair;

  return (
    <View style={styles.tabSection}>
      {/* Thẻ AI Meeting (transcript cả phiên, biên bản AI) chỉ dành cho Chủ trì + Thư ký — BE cũng chặn. */}
      {canManage && (
        <AiMeetingCard
          meetingId={meetingId}
          isSecretary={isSecretary}
          reloadToken={sttVersion}
          triggerHaptic={triggerHaptic}
        />
      )}

      {/* Ai cũng ghi/tải bản ghi của CHÍNH MÌNH — bản ghi được gửi sang AI Meeting như lượt nói của
          người tải, nên mỗi người tự ghi thì transcript mới gắn đúng tên người nói. */}
      <AudioRecorderCard meetingId={meetingId} onUploaded={load} triggerHaptic={triggerHaptic} />

      <View style={s.uploadCard}>
        <View style={s.uploadIcon}>
          <Ionicons name="cloud-upload-outline" size={18} color="#334155" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.uploadTitle}>Tải file ghi âm có sẵn</Text>
          <Text style={s.uploadSub}>Đã ghi bằng máy ghi âm hoặc app khác? Chọn file mp3/m4a/wav…</Text>
        </View>
        <TouchableOpacity style={s.uploadBtn} onPress={handleUpload} disabled={uploading} activeOpacity={0.8}>
          {uploading ? (
            <ActivityIndicator size="small" color="#0F172A" />
          ) : (
            <Ionicons name="folder-open-outline" size={16} color="#0F172A" />
          )}
          <Text style={s.uploadBtnText}>Chọn file</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color="#AD171C" style={{ marginVertical: 20 }} />
      ) : items.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="mic-off-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có bản ghi âm nào.</Text>
          <Text style={styles.emptyTabSubtext}>
            Bấm "Ghi" để ghi lượt nói của bạn — AI Meeting sẽ tự chuyển thành văn bản và ghép vào biên bản.
          </Text>
        </View>
      ) : (
        items.map((rec, idx) => {
          const title = `Bản ghi #${items.length - idx} · ${displayFilename(rec.file_path)}`;
          const meta = [formatTimeOnly(rec.created_at), fmtDuration(rec.thoi_luong_giay)].filter(Boolean).join(' · ');
          if (active?.id === rec.id) {
            return (
              <RecordingPlayerCard
                key={rec.id}
                uri={active.uri}
                title={title}
                meta={meta}
                durationHint={rec.thoi_luong_giay}
                onClose={() => setActive(null)}
                triggerHaptic={triggerHaptic}
              />
            );
          }
          const preparing = preparingId === rec.id;
          const sttUi = STT_UI[rec.stt_status ?? 'CHUA_GUI'];
          // Người tải bản ghi, hoặc Thư ký/Chủ trì, được gửi lại sang AI (khớp BE aiMeeting.retranscribe)
          const canResend =
            (canManage || rec.uploaded_by === currentUserId) &&
            rec.stt_status !== 'CHO_XU_LY' &&
            rec.stt_status !== 'DANG_XU_LY' &&
            rec.stt_status !== 'TAT';
          return (
            <TouchableOpacity
              key={rec.id}
              style={styles.agendaCard}
              onPress={() => open(rec)}
              disabled={!!preparingId}
              activeOpacity={0.7}
            >
              <View style={[styles.agendaOrderBox, { backgroundColor: '#FDECEC' }]}>
                {preparing ? (
                  <ActivityIndicator size="small" color="#AD171C" />
                ) : (
                  <Ionicons name="play" size={18} color="#AD171C" />
                )}
              </View>
              <View style={styles.agendaContent}>
                <Text style={styles.agendaTitle} numberOfLines={1}>
                  {title}
                </Text>
                <View style={styles.agendaFooter}>
                  <View style={styles.agendaMeta}>
                    <Ionicons name="time-outline" size={13} color="#64748B" />
                    <Text style={styles.agendaMetaText}>{formatTimeOnly(rec.created_at)}</Text>
                  </View>
                  {rec.thoi_luong_giay ? (
                    <View style={styles.agendaMeta}>
                      <Ionicons name="hourglass-outline" size={13} color="#64748B" />
                      <Text style={styles.agendaMetaText}>{fmtDuration(rec.thoi_luong_giay)}</Text>
                    </View>
                  ) : null}
                  {rec.uploader ? (
                    <View style={styles.agendaMeta}>
                      <Ionicons name="person-outline" size={13} color="#64748B" />
                      <Text style={styles.agendaMetaText} numberOfLines={1}>
                        {rec.uploader.ho_va_ten}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Trạng thái AI Meeting + bản chữ của lượt nói này */}
                <View style={s.sttRow}>
                  <View style={[s.sttChip, { backgroundColor: sttUi.bg }]}>
                    <Ionicons name={sttUi.icon} size={12} color={sttUi.color} />
                    <Text style={[s.sttChipText, { color: sttUi.color }]}>{sttUi.label}</Text>
                  </View>
                  {canResend ? (
                    <TouchableOpacity
                      style={s.resendBtn}
                      onPress={() => handleResend(rec)}
                      disabled={resendingId === rec.id}
                      activeOpacity={0.7}
                    >
                      {resendingId === rec.id ? (
                        <ActivityIndicator size="small" color="#334155" />
                      ) : (
                        <Ionicons name="refresh-outline" size={13} color="#334155" />
                      )}
                      <Text style={s.resendText}>{rec.stt_status === 'HOAN_THANH' ? 'Gửi lại' : 'Gửi AI'}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {rec.stt_status === 'LOI' && rec.stt_error ? (
                  <Text style={s.sttError} numberOfLines={2}>
                    {rec.stt_error}
                  </Text>
                ) : null}
                {rec.transcript ? (
                  <TouchableOpacity activeOpacity={0.7} onPress={() => setExpanded((p) => ({ ...p, [rec.id]: !p[rec.id] }))}>
                    <Text style={s.transcript} numberOfLines={expanded[rec.id] ? undefined : 2}>
                      {rec.transcript}
                    </Text>
                    <Text style={s.transcriptMore}>{expanded[rec.id] ? 'Thu gọn' : 'Xem thêm'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );
}

const s = StyleSheet.create({
  uploadCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
  },
  uploadIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadTitle: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  uploadSub: { fontSize: rf(12), color: '#64748B', marginTop: 2 },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  uploadBtnText: { color: '#0F172A', fontWeight: '700', fontSize: rf(13) },
  sttRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  sttChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  sttChipText: { fontSize: rf(11), fontWeight: '700' },
  resendBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3 },
  resendText: { fontSize: rf(11), fontWeight: '600', color: '#334155' },
  sttError: { fontSize: rf(11), color: '#B91C1C', marginTop: 4 },
  transcript: { fontSize: rf(13), color: '#334155', lineHeight: 19, marginTop: 6 },
  transcriptMore: { fontSize: rf(11), color: '#AD171C', fontWeight: '600', marginTop: 2 },
});
