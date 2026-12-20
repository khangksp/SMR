import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';

import type { Meeting } from '@/types';
import { documentWindow, formatDeadline, formatRemaining } from '@/utils/documentDeadline';
import { rf } from '@/utils/responsive';

/** Đồng hồ cập nhật mỗi 30 giây để "còn x phút" và việc khoá nút đổi đúng lúc. */
export function useNowTick(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function Milestone({ label, at, open, now }: { label: string; at: Date | null; open: boolean; now: number }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: rf(11), color: '#64748B' }}>{label}</Text>
      <Text style={{ fontSize: rf(13), fontWeight: '700', color: '#0F172A', marginTop: 2 }}>
        {at ? formatDeadline(at) : 'Không giới hạn'}
      </Text>
      {at && (
        <Text style={{ fontSize: rf(11.5), marginTop: 2, color: open ? '#2563EB' : '#94A3B8', fontWeight: '600' }}>
          {open ? `Còn ${formatRemaining(at, now)}` : 'Đã hết hạn'}
        </Text>
      )}
    </View>
  );
}

/**
 * Hạn nộp / hạn duyệt tài liệu trước giờ họp (yêu cầu CBHD), giống khung trên web. Gia hạn làm trên
 * web (Chủ trì) — app chỉ hiện và khoá đúng lúc.
 */
export function DocumentDeadlineBox({ meeting, isChair }: { meeting: Meeting; isChair: boolean }) {
  const now = useNowTick();
  const { submitDeadline, reviewDeadline, submitOpen, reviewOpen } = documentWindow(meeting, now);
  const preparing = meeting.trang_thai === 'DANG_CHUAN_BI_TAI_LIEU';
  if (!submitDeadline && !reviewDeadline && !preparing) return null;

  return (
    <View
      style={{
        backgroundColor: '#F8FAFC',
        borderColor: '#E2E8F0',
        borderWidth: 1,
        borderRadius: 12,
        padding: 12,
        marginBottom: 12,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <Ionicons name="time-outline" size={15} color="#0F172A" />
        <Text style={{ fontSize: rf(13), fontWeight: '700', color: '#0F172A' }}>Thời hạn tài liệu</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Milestone label="Hạn nộp" at={submitDeadline} open={submitOpen} now={now} />
        <Milestone label="Hạn duyệt, chốt" at={reviewDeadline} open={reviewOpen} now={now} />
      </View>

      {preparing && !reviewOpen && (
        <View style={{ marginTop: 10, backgroundColor: '#FEF2F2', borderRadius: 8, padding: 10 }}>
          <Text style={{ fontSize: rf(12.5), color: '#B91C1C', fontWeight: '700' }}>
            Đã quá hạn duyệt nhưng tài liệu chưa chốt xong
          </Text>
          <Text style={{ fontSize: rf(12), color: '#B91C1C', marginTop: 2 }}>
            {isChair
              ? 'Cuộc họp chưa thể bắt đầu. Mở web để gia hạn hoặc bỏ hạn (có ghi lý do).'
              : 'Cuộc họp chưa thể bắt đầu cho tới khi Chủ trì gia hạn.'}
          </Text>
        </View>
      )}
      {preparing && reviewOpen && !submitOpen && (
        <Text style={{ fontSize: rf(12), color: '#475569', marginTop: 8 }}>
          Đã hết hạn nộp tài liệu mới; các tài liệu đã nộp vẫn được duyệt tới hạn duyệt.
        </Text>
      )}
    </View>
  );
}
