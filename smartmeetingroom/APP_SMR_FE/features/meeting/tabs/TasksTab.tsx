import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { DatePickModal } from '@/components/common/DatePickModal';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getMeetingTasks, updateTaskDeadline } from '@/services/taskService';
import { MeetingTask, RaciRole, TaskStatus } from '@/types';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';
import { deadlineInfo } from '@/utils/taskDeadline';

import { useMeetingDetailContext } from '../MeetingContext';

const STATUS: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  CHUA_LAM: { label: 'Chưa làm', color: '#475569', bg: '#F1F5F9' },
  DANG_LAM: { label: 'Đang làm', color: '#1D4ED8', bg: '#DBEAFE' },
  HOAN_THANH: { label: 'Hoàn thành', color: '#047857', bg: '#D1FAE5' },
};
const RACI_COLOR: Record<RaciRole, string> = { R: '#DC2626', A: '#EA580C', C: '#2563EB', I: '#64748B' };

function grouped(list: MeetingTask['assignees']) {
  const map = new Map<number, { name: string; roles: RaciRole[] }>();
  list.forEach((a) => {
    const g = map.get(a.user_id) ?? { name: a.ho_va_ten ?? `#${a.user_id}`, roles: [] };
    g.roles.push(a.vai_tro);
    map.set(a.user_id, g);
  });
  return [...map.values()];
}

/**
 * Tab CÔNG VIỆC của cuộc họp (việc sinh ra khi Chủ trì duyệt biên bản). Ai cũng thấy việc mình được giao;
 * Chủ trì / Thư ký xem được cả cuộc họp và CHỈNH THỜI HẠN — trừ việc mà chính họ là R/A (không tự gia hạn việc
 * mình phải làm). Đổi hạn thì người thực hiện nhận thông báo kèm lý do.
 */
export function TasksTab() {
  const { meetingId, isChair, isSecretary } = useMeetingDetailContext();
  const isManager = isChair || isSecretary;
  const router = useRouter();
  const [tasks, setTasks] = useState<MeetingTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'mine' | 'all' | null>(null);
  const [editing, setEditing] = useState<MeetingTask | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setTasks(await getMeetingTasks(meetingId));
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Không tải được công việc.');
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent<{ meeting_id: number }>('tasks_updated', (e) => e?.meeting_id === meetingId && load());

  const mine = useMemo(() => tasks.filter((t) => (t.vai_tro_cua_toi ?? []).length > 0), [tasks]);
  // Chủ trì/Thư ký mặc định xem cả cuộc họp (để đôn đốc), người khác chỉ có việc của mình
  const active = scope ?? (isManager ? 'all' : 'mine');
  const shown = isManager && active === 'all' ? tasks : mine;

  const save = async (date: string | null, reason: string) => {
    if (!editing) return;
    setSaving(true);
    try {
      await updateTaskDeadline(editing.id, date, reason);
      triggerHaptic('success');
      setEditing(null);
      Alert.alert(
        date ? 'Đã đổi thời hạn' : 'Đã bỏ thời hạn',
        'Người thực hiện và người chịu trách nhiệm đã được báo.',
      );
      load();
    } catch (err: any) {
      Alert.alert('Không đổi được thời hạn', err.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={st.center}>
        <ActivityIndicator color="#AD171C" />
      </View>
    );
  }

  return (
    <View style={st.wrap}>
      {isManager && (
        <View style={st.scopes}>
          {(
            [
              ['all', `Cả cuộc họp (${tasks.length})`],
              ['mine', `Việc của bạn (${mine.length})`],
            ] as ['all' | 'mine', string][]
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[st.scopeBtn, active === key && st.scopeOn]}
              onPress={() => {
                triggerHaptic('light');
                setScope(key);
              }}
            >
              <Text style={[st.scopeText, active === key && st.scopeTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {shown.length === 0 ? (
        <View style={st.empty}>
          <Ionicons name="checkbox-outline" size={44} color="#CBD5E1" />
          <Text style={st.emptyText}>
            {error ??
              (tasks.length
                ? 'Bạn không được giao việc nào trong cuộc họp này.'
                : 'Chưa có công việc. Các đoạn biên bản có giao người sẽ thành công việc khi Chủ trì duyệt biên bản.')}
          </Text>
        </View>
      ) : (
        shown.map((t) => {
          const dl = deadlineInfo(t);
          const st8 = STATUS[t.trang_thai];
          const myRA = (t.vai_tro_cua_toi ?? []).some((r) => r === 'R' || r === 'A');
          return (
            <View key={t.id} style={[st.card, t.qua_han && st.cardLate]}>
              <View style={st.headRow}>
                <Text style={st.name} numberOfLines={3}>
                  {t.ten_cong_viec}
                </Text>
                <View style={[st.chip, { backgroundColor: st8.bg }]}>
                  <Text style={[st.chipText, { color: st8.color }]}>{st8.label}</Text>
                </View>
              </View>
              <View style={[st.dl, { backgroundColor: dl.bg }]}>
                <Ionicons name="calendar-outline" size={13} color={dl.color} />
                <Text style={[st.dlText, { color: dl.color }]}>{dl.text}</Text>
              </View>
              <View style={st.people}>
                {grouped(t.assignees).map((g) => (
                  <View key={g.name} style={st.person}>
                    {g.roles.map((r) => (
                      <Text key={r} style={[st.role, { color: RACI_COLOR[r], borderColor: RACI_COLOR[r] }]}>
                        {r}
                      </Text>
                    ))}
                    <Text style={st.personName}>{g.name}</Text>
                  </View>
                ))}
              </View>
              <View style={st.actions}>
                {myRA && (
                  <TouchableOpacity
                    style={st.link}
                    onPress={() => router.navigate({ pathname: '/tasks', params: { task: String(t.id) } })}
                  >
                    <Ionicons name="open-outline" size={14} color="#334155" />
                    <Text style={st.linkText}>Mở việc của bạn</Text>
                  </TouchableOpacity>
                )}
                {t.co_the_sua_han ? (
                  <TouchableOpacity
                    style={st.link}
                    onPress={() => {
                      triggerHaptic('light');
                      setEditing(t);
                    }}
                  >
                    <Ionicons name="create-outline" size={14} color="#AD171C" />
                    <Text style={[st.linkText, { color: '#AD171C' }]}>{t.thoi_han ? 'Gia hạn / sửa hạn' : 'Đặt hạn'}</Text>
                  </TouchableOpacity>
                ) : null /* không có quyền sửa hạn (kể cả việc của chính mình) thì không hiện nút */}
              </View>
            </View>
          );
        })
      )}

      <DatePickModal
        visible={!!editing}
        title="Thời hạn công việc"
        subtitle={editing?.ten_cong_viec}
        initial={editing?.thoi_han ?? null}
        saving={saving}
        onClose={() => setEditing(null)}
        onSave={save}
      />
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { gap: 10 },
  center: { paddingVertical: 40, alignItems: 'center' },
  scopes: { flexDirection: 'row', gap: 8 },
  scopeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  scopeOn: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  scopeText: { fontSize: rf(12), fontWeight: '600', color: '#475569' },
  scopeTextOn: { color: '#FFFFFF' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: '#E2E8F0' },
  cardLate: { borderLeftWidth: 4, borderLeftColor: '#DC2626' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: { flex: 1, fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  chip: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: rf(11), fontWeight: '700' },
  dl: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  dlText: { fontSize: rf(12), fontWeight: '600' },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#F8FAFC', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 3 },
  role: { fontSize: rf(10), fontWeight: '800', borderWidth: 1, borderRadius: 4, paddingHorizontal: 3 },
  personName: { fontSize: rf(12), color: '#334155' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  linkText: { fontSize: rf(12), fontWeight: '700', color: '#334155' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 16 },
  emptyText: { fontSize: rf(13), color: '#64748B', textAlign: 'center' },
});
