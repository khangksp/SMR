import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { checkInWithPass } from '@/services/attendanceService';
import type { MeetingParticipant } from '@/types';
import { rf } from '@/utils/responsive';

import { PassAttendanceList } from './PassAttendanceList';

interface Props {
  visible: boolean;
  meetingId: number;
  /** Hiện trên màn quét để Thư ký biết đang điểm danh cho cuộc họp nào (một người có thể có nhiều thư mời). */
  meetingTitle?: string;
  participants: MeetingParticipant[];
  seats?: { user_id: number; vi_tri: string }[];
  onClose: () => void;
  /** Có người vừa được điểm danh → màn hình cha tải lại danh sách/sĩ số. */
  onCheckedIn: () => void;
  triggerHaptic: (t: 'light' | 'medium' | 'success' | 'error') => void;
}

type Result = { kind: 'ok' | 'again' | 'error'; text: string };

/** Thẻ điểm danh trong thư mời có dạng "SMRP.<cuộc họp>.<người>.<chữ ký>" (BE helpers/QRTokenHelper.py). */
const PASS_PREFIX = 'SMRP.';
/** Camera bắn liên tục nhiều khung cùng một mã — cùng thẻ trong khoảng này thì bỏ qua. */
const SAME_PASS_COOLDOWN_MS = 4000;

/**
 * Thư ký/Chủ trì/Hỗ trợ đứng ở cửa quét THẺ ĐIỂM DANH (mã QR riêng trong thư mời) người dự đưa ra.
 * Quét liên tục từng người, không tự đóng; mỗi lần quét hiện tên người vừa được điểm danh.
 */
export function PassScanModal({
  visible,
  meetingId,
  meetingTitle,
  participants,
  seats,
  onClose,
  onCheckedIn,
  triggerHaptic,
}: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const handling = useRef(false);
  const last = useRef<{ data: string; at: number } | null>(null);

  useEffect(() => {
    if (visible) {
      setResult(null);
      setListOpen(false);
      handling.current = false;
      last.current = null;
      if (permission && !permission.granted) requestPermission();
    }
  }, [visible, permission, requestPermission]);

  const onScanned = async ({ data }: { data: string }) => {
    if (handling.current) return;
    const now = Date.now();
    if (last.current && last.current.data === data && now - last.current.at < SAME_PASS_COOLDOWN_MS) return;
    last.current = { data, at: now };

    if (!data.startsWith(PASS_PREFIX)) {
      triggerHaptic('error');
      setResult({ kind: 'error', text: 'Đây không phải thẻ điểm danh trong thư mời.' });
      return;
    }

    handling.current = true;
    setBusy(true);
    try {
      const p = await checkInWithPass(meetingId, data);
      const name = p.user?.ho_va_ten || 'Người dự';
      const seat = p.vi_tri ? ` · ghế ${p.vi_tri}` : '';
      if (p.da_diem_danh_truoc) {
        triggerHaptic('light');
        setResult({ kind: 'again', text: `${name} đã điểm danh trước đó${seat}` });
      } else {
        triggerHaptic('success');
        setResult({ kind: 'ok', text: `${name} — có mặt${seat}` });
        onCheckedIn();
      }
    } catch (e: any) {
      triggerHaptic('error');
      setResult({ kind: 'error', text: e?.message || 'Không điểm danh được, thử quét lại.' });
    } finally {
      setBusy(false);
      handling.current = false;
    }
  };

  // Đếm từ danh sách của cuộc họp: đóng màn quét mở lại vẫn đúng, gồm cả người được điểm danh bằng cách khác.
  const present = participants.filter((p) => p.attendance_status === 'CO_MAT').length;

  const icon =
    result?.kind === 'ok' ? 'checkmark-circle' : result?.kind === 'again' ? 'information-circle' : 'alert-circle';
  const iconColor = result?.kind === 'ok' ? '#4ADE80' : result?.kind === 'again' ? '#93C5FD' : '#FCA5A5';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => (listOpen ? setListOpen(false) : onClose())}
    >
      <View style={s.root}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            // Đang xem danh sách thì không quét, kẻo camera vẫn bắt mã phía sau.
            onBarcodeScanned={listOpen ? undefined : onScanned}
          />
        ) : (
          <View style={s.center}>
            <Ionicons name="camera-outline" size={44} color="#CBD5E1" />
            <Text style={s.permText}>Cần quyền camera để quét thẻ điểm danh.</Text>
            <TouchableOpacity style={s.permBtn} onPress={requestPermission} activeOpacity={0.8}>
              <Text style={s.permBtnText}>Cấp quyền camera</Text>
            </TouchableOpacity>
          </View>
        )}

        {permission?.granted && (
          <View style={s.overlay} pointerEvents="box-none">
            <View style={s.frame} />
            <Text style={s.hint}>Quét mã QR “Thẻ điểm danh” trong thư mời của người dự</Text>
          </View>
        )}

        <View style={s.topBar}>
          {!!meetingTitle && (
            <Text style={s.meetingTitle} numberOfLines={2}>
              {meetingTitle}
            </Text>
          )}
          <TouchableOpacity
            style={s.counter}
            onPress={() => setListOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Xem danh sách đã và chưa điểm danh"
          >
            <Ionicons name="people" size={15} color="#FFFFFF" />
            <Text style={s.counterText}>
              Đã điểm danh {present}/{participants.length} người
            </Text>
            <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {(busy || result) && (
          <View style={s.status}>
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name={icon} size={18} color={iconColor} />
            )}
            <Text style={s.statusText}>{busy ? 'Đang điểm danh…' : result?.text}</Text>
          </View>
        )}

        <TouchableOpacity style={s.close} onPress={onClose} hitSlop={12}>
          <Ionicons name="close" size={26} color="#FFFFFF" />
        </TouchableOpacity>

        {listOpen && (
          <PassAttendanceList participants={participants} seats={seats} onClose={() => setListOpen(false)} />
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  permText: { color: '#E2E8F0', textAlign: 'center', fontSize: rf(14) },
  permBtn: { backgroundColor: '#AD171C', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  permBtnText: { color: '#FFFFFF', fontWeight: '700' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 18 },
  frame: {
    width: 240,
    height: 240,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'transparent',
  },
  hint: { color: '#FFFFFF', fontSize: rf(14), textAlign: 'center', paddingHorizontal: 32 },
  topBar: { position: 'absolute', top: 44, left: 20, right: 64, gap: 8, alignItems: 'flex-start' },
  meetingTitle: {
    color: '#FFFFFF',
    fontSize: rf(14),
    fontWeight: '700',
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    overflow: 'hidden',
  },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  counterText: { color: '#FFFFFF', fontSize: rf(12.5), fontWeight: '600' },
  status: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(15,23,42,0.92)',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  statusText: { color: '#FFFFFF', fontSize: rf(14), flexShrink: 1, textAlign: 'center', fontWeight: '600' },
  close: { position: 'absolute', top: 44, right: 20, padding: 6 },
});
