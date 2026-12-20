import React from 'react';
import { RefreshControlProps, SectionList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Meeting } from '@/types';
import { formatTimeOnly, getMeetingStatusBadge } from '@/utils/date';
import { rf } from '@/utils/responsive';

/**
 * Trang chủ kiểu lịch họp: thay vì đổ cả chục thẻ cuộc họp lớn, chỉ hiện cuộc họp SẮP TỚI gom theo
 * ngày (Đang diễn ra → Hôm nay → Ngày mai → ...), mỗi cuộc họp một dòng gọn có giờ, phòng, vai trò của
 * mình và nhãn cần làm ("Chờ bạn phản hồi"). Cuộc họp đã xong nằm ở mục "Đã qua", gom theo tháng.
 */
export type AgendaMode = 'UPCOMING' | 'PAST';

type Section = { key: string; title: string; tone?: 'live' | 'muted'; data: Meeting[] };

const UPCOMING = ['DANG_DIEN_RA', 'DA_LEN_LICH', 'DANG_CHUAN_BI_TAI_LIEU'];
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const ROLE_LABEL: Record<string, string> = { CHU_TRI: 'Chủ trì', THU_KY: 'Thư ký', DON_VI_THAM_VAN: 'Tham vấn' };

export const isUpcoming = (m: Meeting) => UPCOMING.includes(m.trang_thai);
const start = (m: Meeting) => new Date(m.thoi_gian_bat_dau);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dm = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

function dayTitle(d: Date, today: Date) {
  const diff = Math.round((startOfDay(d).getTime() - today.getTime()) / 86400000);
  const label = `${WEEKDAYS[d.getDay()]}, ${dm(d)}${d.getFullYear() !== today.getFullYear() ? `/${d.getFullYear()}` : ''}`;
  if (diff === 0) return `Hôm nay · ${label}`;
  if (diff === 1) return `Ngày mai · ${label}`;
  return label;
}

/** Chia cuộc họp thành nhóm. Đang tìm kiếm (`query`) thì gộp mọi cuộc họp khớp vào một nhóm kết quả. */
export function buildAgenda(meetings: Meeting[], mode: AgendaMode, query = '', now = new Date()): Section[] {
  const q = query.trim().toLowerCase();
  if (q) {
    const hits = meetings
      .filter((m) => [m.tieu_de, m.dia_diem, m.room?.ten_phong].some((s) => s?.toLowerCase().includes(q)))
      .sort((a, b) => start(b).getTime() - start(a).getTime());
    return hits.length ? [{ key: 'search', title: `Kết quả tìm kiếm (${hits.length})`, data: hits }] : [];
  }
  const today = startOfDay(now);
  if (mode === 'PAST') {
    const past = meetings.filter((m) => !isUpcoming(m)).sort((a, b) => start(b).getTime() - start(a).getTime());
    const groups = new Map<string, Meeting[]>();
    past.forEach((m) => {
      const k = `Tháng ${start(m).getMonth() + 1}/${start(m).getFullYear()}`;
      groups.set(k, [...(groups.get(k) ?? []), m]);
    });
    return [...groups].map(([title, data]) => ({ key: title, title, data }));
  }
  const list = meetings.filter(isUpcoming).sort((a, b) => start(a).getTime() - start(b).getTime());
  const sections: Section[] = [];
  const live = list.filter((m) => m.trang_thai === 'DANG_DIEN_RA');
  if (live.length) sections.push({ key: 'live', title: 'Đang diễn ra', tone: 'live', data: live });
  const rest = list.filter((m) => m.trang_thai !== 'DANG_DIEN_RA');
  const groups = new Map<string, Meeting[]>();
  rest
    .filter((m) => start(m) >= today)
    .forEach((m) => {
      const k = dayTitle(start(m), today);
      groups.set(k, [...(groups.get(k) ?? []), m]);
    });
  groups.forEach((data, title) => sections.push({ key: title, title, data }));
  // Lên lịch từ hôm trước mà chưa ai bắt đầu: để cuối, khỏi chen lên đầu
  const stale = rest.filter((m) => start(m) < today);
  if (stale.length) sections.push({ key: 'stale', title: 'Đã qua ngày họp nhưng chưa bắt đầu', tone: 'muted', data: stale });
  return sections;
}

function AgendaRow({ meeting: m, onPress, showDate }: { meeting: Meeting; onPress: (m: Meeting) => void; showDate: boolean }) {
  const badge = getMeetingStatusBadge(m.trang_thai);
  const live = m.trang_thai === 'DANG_DIEN_RA';
  const roles = (m.toi?.vai_tro ?? []).map((r) => ROLE_LABEL[r]).filter(Boolean);
  const manager = (m.toi?.vai_tro ?? []).some((r) => r === 'CHU_TRI' || r === 'THU_KY');
  const invited = m.trang_thai === 'DA_LEN_LICH' || live;
  const needReply = invited && !manager && m.toi?.phan_hoi === 'CHO_PHAN_HOI';
  const declined = m.toi?.phan_hoi === 'TU_CHOI';
  const place = m.room?.ten_phong || m.dia_diem;
  return (
    <TouchableOpacity style={[styles.row, live && styles.rowLive]} onPress={() => onPress(m)} activeOpacity={0.7}>
      <View style={styles.timeCol}>
        <Text style={[styles.time, live && { color: '#DC2626' }]}>{formatTimeOnly(m.thoi_gian_bat_dau)}</Text>
        <Text style={styles.timeSub}>
          {showDate ? dm(start(m)) : m.thoi_gian_ket_thuc ? formatTimeOnly(m.thoi_gian_ket_thuc) : ''}
        </Text>
      </View>
      <View style={[styles.rail, { backgroundColor: badge.color }]} />
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={2}>
          {m.tieu_de}
        </Text>
        {!!place && (
          <View style={styles.meta}>
            <Ionicons name="location-outline" size={12} color="#94A3B8" />
            <Text style={styles.metaText} numberOfLines={1}>
              {place}
            </Text>
          </View>
        )}
        <View style={styles.chips}>
          <View style={[styles.chip, { backgroundColor: badge.bgColor }]}>
            <Text style={[styles.chipText, { color: badge.color }]}>{badge.label}</Text>
          </View>
          {roles.length > 0 && (
            <View style={[styles.chip, styles.chipRole]}>
              <Text style={[styles.chipText, { color: '#AD171C' }]}>{roles.join(' · ')}</Text>
            </View>
          )}
          {needReply && (
            <View style={[styles.chip, styles.chipAct]}>
              <Ionicons name="mail-unread-outline" size={11} color="#C2410C" />
              <Text style={[styles.chipText, { color: '#C2410C' }]}>Chờ bạn phản hồi</Text>
            </View>
          )}
          {declined && (
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: '#64748B' }]}>Đã báo vắng</Text>
            </View>
          )}
        </View>
      </View>
      {live ? (
        <View style={styles.join}>
          <Text style={styles.joinText}>Vào họp</Text>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={16} color="#CBD5E1" />
      )}
    </TouchableOpacity>
  );
}

export function MeetingAgenda({
  meetings,
  mode,
  query,
  onPress,
  header,
  empty,
  refreshControl,
}: {
  meetings: Meeting[];
  mode: AgendaMode;
  query: string;
  onPress: (m: Meeting) => void;
  header?: React.ReactElement | null;
  empty: React.ReactElement;
  refreshControl?: React.ReactElement<RefreshControlProps>;
}) {
  const sections = buildAgenda(meetings, mode, query);
  const showDate = mode === 'PAST' || !!query.trim();
  return (
    <SectionList
      sections={sections}
      keyExtractor={(m) => String(m.id)}
      renderItem={({ item, section }) => (
        <AgendaRow meeting={item} onPress={onPress} showDate={showDate || section.key === 'stale' || section.key === 'live'} />
      )}
      renderSectionHeader={({ section }) => (
        <View style={styles.sectionHead}>
          {section.tone === 'live' && <View style={styles.liveDot} />}
          <Text
            style={[
              styles.sectionTitle,
              section.tone === 'live' && { color: '#DC2626' },
              section.tone === 'muted' && { color: '#94A3B8' },
            ]}
          >
            {section.title}
          </Text>
          <Text style={styles.sectionCount}>{section.data.length}</Text>
        </View>
      )}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 88, flexGrow: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 10, paddingBottom: 6 },
  sectionTitle: { flex: 1, fontSize: rf(13), fontWeight: '700', color: '#334155' },
  sectionCount: { fontSize: rf(12), fontWeight: '600', color: '#94A3B8' },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#DC2626' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 8,
    gap: 10,
  },
  rowLive: { borderColor: '#FECACA', backgroundColor: '#FFFBFB' },
  timeCol: { width: 44, alignItems: 'flex-start' },
  time: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  timeSub: { fontSize: rf(11), color: '#94A3B8', marginTop: 1 },
  rail: { width: 3, alignSelf: 'stretch', borderRadius: 2 },
  body: { flex: 1, gap: 3 },
  title: { fontSize: rf(14), fontWeight: '600', color: '#0F172A' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { flex: 1, fontSize: rf(12), color: '#64748B' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: '#F1F5F9',
  },
  chipRole: { backgroundColor: '#FDECEC' },
  chipAct: { backgroundColor: '#FFF7ED' },
  chipText: { fontSize: rf(11), fontWeight: '600' },
  join: { backgroundColor: '#DC2626', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  joinText: { color: '#FFFFFF', fontSize: rf(12), fontWeight: '700' },
});
