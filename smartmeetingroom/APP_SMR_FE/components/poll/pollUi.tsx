import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { OpinionPoll } from '@/types';
import { formatMeetingDateTime } from '@/utils/date';
import { rf } from '@/utils/responsive';

/** Hạn chót dạng "17:00, 30/11/2026" — không có hạn thì "Không giới hạn". */
export function pollDeadline(p: OpinionPoll): string {
  return p.han_chot ? formatMeetingDateTime(p.han_chot) : 'Không giới hạn';
}

/** Mình dính tới phiếu với tư cách gì (một người có thể vừa tạo vừa được hỏi). */
export function pollRoleText(p: OpinionPoll): string {
  if (p.vai_tro_cua_toi.includes('NGUOI_CHO_Y_KIEN')) return 'Được hỏi ý kiến';
  if (p.vai_tro_cua_toi.includes('NGUOI_THEO_DOI')) return 'Theo dõi';
  if (p.vai_tro_cua_toi.includes('NGUOI_TAO')) return 'Bạn tạo';
  return '';
}

/** Trạng thái lá phiếu của mình. */
export function myVoteState(p: OpinionPoll): { text: string; color: string; bg: string } | null {
  if (!p.duoc_bau) return null;
  if (p.phieu_cua_toi?.trang_thai === 'DA_GUI') return { text: 'Đã gửi ý kiến', color: '#047857', bg: '#D1FAE5' };
  if (!p.dang_mo) return { text: 'Không kịp trả lời', color: '#64748B', bg: '#F1F5F9' };
  if (p.phieu_cua_toi?.trang_thai === 'NHAP') return { text: 'Đang lưu nháp', color: '#B45309', bg: '#FEF3C7' };
  return { text: 'Chưa trả lời', color: '#B91C1C', bg: '#FEE2E2' };
}

export function Chip({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={[s.chipText, { color }]}>{text}</Text>
    </View>
  );
}

/** Hàng chip: đang mở/đã đóng, mật, tư cách, lá phiếu của mình. */
export function PollChips({ poll }: { poll: OpinionPoll }) {
  const vote = myVoteState(poll);
  const role = pollRoleText(poll);
  return (
    <View style={s.chips}>
      {poll.dang_mo ? (
        <Chip text="Đang mở" color="#0E7490" bg="#CFFAFE" />
      ) : (
        <Chip text="Đã đóng" color="#475569" bg="#E2E8F0" />
      )}
      {poll.bi_mat && <Chip text="Biểu quyết mật" color="#6D28D9" bg="#EDE9FE" />}
      {!!role && <Chip text={role} color="#334155" bg="#F1F5F9" />}
      {vote && <Chip text={vote.text} color={vote.color} bg={vote.bg} />}
    </View>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: rf(11), fontWeight: '700' },
});
