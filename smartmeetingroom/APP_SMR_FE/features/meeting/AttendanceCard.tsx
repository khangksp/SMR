import React, { useState } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, TouchableOpacity } from 'react-native';

import { MyPassModal } from './MyPassModal';
import { PassScanModal } from './PassScanModal';
import type { MeetingDetailState } from './useMeetingDetail';

/** Nút QR theo vai, không đổi theo thời điểm: người điều hành quét thẻ, người dự mở thẻ của mình. */
type QrTarget = 'SCAN_PASSES' | 'MY_PASS' | null;
type OpenModal = Exclude<QrTarget, null> | null;

/**
 * Điểm danh dùng chung cho nút QR trên header và các màn quét. (Dòng "Đã điểm danh … · 3/3 có mặt" phía trên
 * thông tin cuộc họp đã bỏ cho gọn: vào họp trực tuyến là tự điểm danh, dự tại phòng thì Thư ký quét thẻ.)
 */
export function useAttendanceActions(ctx: MeetingDetailState) {
  const { meeting, myParticipant, canManageAttendance, triggerHaptic } = ctx;
  const [modal, setModal] = useState<OpenModal>(null);
  const live = meeting?.trang_thai === 'DANG_DIEN_RA';

  // Có từ lúc gửi thư mời tới khi họp xong. Thư ký mở sớm quá thì màn quét báo rõ giờ được quét.
  const hasPass = meeting?.trang_thai === 'DA_LEN_LICH' || live;
  let qrTarget: QrTarget = null;
  if (hasPass) {
    if (canManageAttendance) qrTarget = 'SCAN_PASSES';
    else if (myParticipant) qrTarget = 'MY_PASS';
  }

  const open = (target: Exclude<QrTarget, null>) => {
    triggerHaptic('light');
    setModal(target);
  };

  return { ctx, qrTarget, modal, open, close: () => setModal(null) };
}

type AttendanceActions = ReturnType<typeof useAttendanceActions>;

/** Nút QR trên header: một chạm là vào đúng màn cần dùng, thay cho nút tải lại (vuốt xuống vẫn tải lại được). */
export function AttendanceQrButton({ actions }: { actions: AttendanceActions }) {
  const { qrTarget, open } = actions;
  if (!qrTarget) return null;
  return (
    <TouchableOpacity
      style={s.qrButton}
      onPress={() => open(qrTarget)}
      activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={qrTarget === 'MY_PASS' ? 'Mở thẻ điểm danh' : 'Quét thẻ điểm danh'}
    >
      <MaterialCommunityIcons name={qrTarget === 'MY_PASS' ? 'qrcode' : 'qrcode-scan'} size={19} color="#AD171C" />
    </TouchableOpacity>
  );
}

export function AttendanceModals({ actions }: { actions: AttendanceActions }) {
  const { ctx, modal, close } = actions;
  const { meeting, meetingId, participants, seatingChart, loadMeetingData, triggerHaptic } = ctx;
  return (
    <>
      <PassScanModal
        visible={modal === 'SCAN_PASSES'}
        meetingId={meetingId}
        meetingTitle={meeting?.tieu_de}
        participants={participants}
        seats={seatingChart?.assignments}
        onClose={close}
        onCheckedIn={() => loadMeetingData(false)}
        triggerHaptic={triggerHaptic}
      />
      <MyPassModal visible={modal === 'MY_PASS'} meetingId={meetingId} onClose={close} />
    </>
  );
}

const s = StyleSheet.create({
  qrButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
