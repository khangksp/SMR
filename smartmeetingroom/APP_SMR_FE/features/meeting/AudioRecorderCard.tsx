import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';

import { uploadRecording } from '@/services/recordingService';
import { rf } from '@/utils/responsive';

interface Props {
  meetingId: number;
  /** Gọi sau khi tải lên thành công để tab tải lại danh sách. */
  onUploaded: () => void;
  triggerHaptic: (t: 'light' | 'medium' | 'success' | 'error') => void;
}

function fmt(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Ghi âm trực tiếp bằng micro điện thoại (expo-audio, AAC/m4a) rồi tải thẳng lên cuộc họp.
 * Thư ký/Chủ trì đặt điện thoại giữa bàn là ghi được — không cần app ghi âm ngoài rồi tải file.
 * Ghi xong hỏi xác nhận trước khi tải để lỡ tay bấm dừng vẫn huỷ được.
 */
export function AudioRecorderCard({ meetingId, onUploaded, triggerHaptic }: Props) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 500);
  const [busy, setBusy] = useState<'starting' | 'uploading' | null>(null);
  const [permission, setPermission] = useState<boolean | null>(null);

  useEffect(() => {
    AudioModule.getRecordingPermissionsAsync().then((p) => setPermission(p.granted)).catch(() => setPermission(false));
  }, []);

  const start = async () => {
    setBusy('starting');
    try {
      const p = await AudioModule.requestRecordingPermissionsAsync();
      setPermission(p.granted);
      if (!p.granted) {
        Alert.alert('Chưa có quyền micro', 'Vào Cài đặt → Ứng dụng → Smart Meeting → Quyền → bật Micro.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      triggerHaptic('medium');
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Không ghi âm được', e?.message || 'Vui lòng thử lại.');
    } finally {
      setBusy(null);
    }
  };

  const stopAndUpload = async () => {
    try {
      await recorder.stop();
    } catch (e: any) {
      Alert.alert('Lỗi', e?.message || 'Không dừng được ghi âm.');
      return;
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    const uri = recorder.uri;
    const durationSec = Math.round((state.durationMillis || 0) / 1000);
    if (!uri) {
      Alert.alert('Lỗi', 'Không tìm thấy file ghi âm.');
      return;
    }
    triggerHaptic('light');
    Alert.alert('Lưu bản ghi âm?', `Thời lượng ${fmt(durationSec * 1000)}. Tải lên cuộc họp này?`, [
      { text: 'Huỷ bản ghi', style: 'destructive' },
      {
        text: 'Lưu',
        onPress: async () => {
          setBusy('uploading');
          try {
            const stamp = new Date();
            const name = `ghi-am-${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(
              stamp.getDate(),
            ).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}.m4a`;
            await uploadRecording(meetingId, { uri, name, mimeType: 'audio/mp4' }, durationSec);
            triggerHaptic('success');
            onUploaded();
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Tải lên thất bại', e?.message || 'File vẫn còn trong máy, thử lại sau.');
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const recording = state.isRecording;

  return (
    <View style={[s.card, recording && s.cardRecording]}>
      <View style={s.row}>
        <View style={[s.dot, recording && s.dotLive]} />
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{recording ? 'Đang ghi âm…' : 'Ghi âm phiên họp'}</Text>
          <Text style={s.sub}>
            {recording
              ? fmt(state.durationMillis || 0)
              : permission === false
                ? 'Chưa có quyền micro — bấm Ghi để cấp quyền'
                : 'Đặt điện thoại giữa bàn rồi bấm Ghi; dừng là tự tải lên'}
          </Text>
        </View>
        {busy === 'uploading' ? (
          <View style={[s.btn, s.btnGhost]}>
            <ActivityIndicator size="small" color="#AD171C" />
            <Text style={[s.btnText, { color: '#AD171C' }]}>Đang tải…</Text>
          </View>
        ) : recording ? (
          <TouchableOpacity style={[s.btn, s.btnStop]} onPress={stopAndUpload} activeOpacity={0.8}>
            <Ionicons name="stop" size={16} color="#FFFFFF" />
            <Text style={s.btnText}>Dừng & lưu</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={[s.btn, s.btnRec]} onPress={start} disabled={busy !== null} activeOpacity={0.8}>
            {busy === 'starting' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="mic" size={16} color="#FFFFFF" />
            )}
            <Text style={s.btnText}>Ghi</Text>
          </TouchableOpacity>
        )}
      </View>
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
  cardRecording: { borderColor: '#F5C6C8', backgroundColor: '#FEF5F5' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#CBD5E1' },
  dotLive: { backgroundColor: '#DC2626' },
  title: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: rf(12), color: '#64748B', marginTop: 2, fontVariant: ['tabular-nums'] },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  btnRec: { backgroundColor: '#AD171C' },
  btnStop: { backgroundColor: '#0F172A' },
  btnGhost: { backgroundColor: '#FDECEC' },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(13) },
});
